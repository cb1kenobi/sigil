import { isInside } from '@ttylabs/sigil/paths';
import { tmpdir } from 'node:os';
import { basename, isAbsolute } from 'node:path';
import { promisify } from 'node:util';

/**
 * Whether a process environment sends sigil's cache somewhere a test may write.
 *
 * The runtime cache (`<cache>/sigil/runtimes`) is read from `XDG_CACHE_HOME`, or on a machine
 * that does not set it from the platform's own directory -- `~/Library/Caches` on macOS -- which
 * is the developer's real one. A spawned `sigil package` that is handed an environment without
 * the variable resolves a Bun there, marks it used, and fetches into it when it is not there.
 * That was the suite doing to a developer's machine what no probe is allowed to (SIG-1298).
 *
 * Lexical, like `isInside()`: a directory spelled through `realpath` (`/private/var/...` for
 * `/var/...` on macOS, a long name for `RUNNER~1` on Windows) is reported as outside. Stub the
 * path `tempDir()` returned, and not a resolved copy of it.
 *
 * Only the variable is asked, and a missing one fails: the fallback is a directory the test did
 * not choose, and it differs by platform, so the one answer that is safe everywhere is the
 * variable naming a directory under the temporary one.
 *
 * @param env - An environment a child would be given, or this process's own.
 * @param base - The directory a cache has to be inside. Defaults to the one now, so a suite that
 *   points `TMPDIR` elsewhere for a while passes the one it read before.
 * @returns Why the environment is not safe, or `undefined` when it is.
 */
export function unsafeCache(
  env: Readonly<Record<string, string | undefined>>,
  base: string = tmpdir()
): string | undefined {
  const cache = env.XDG_CACHE_HOME;

  if (!cache) {
    return `XDG_CACHE_HOME is not set, so sigil's cache is the platform's own, which is the developer's real one.`;
  }

  if (!isAbsolute(cache) || !isInside(base, cache)) {
    return `XDG_CACHE_HOME is ${cache}, which is not an absolute path inside ${base}.`;
  }

  return undefined;
}

/**
 * The temporary directory as it was when this module loaded, which is what a cache is measured
 * against: `package-addon.test.ts` points `TMPDIR` at a directory of its own for a while, and a
 * guard asking `tmpdir()` at each call would measure against that one.
 */
export const TEMP: string = tmpdir();

/** The `node:child_process` functions that start a program without a shell, and that this guards. */
const STARTERS = ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'fork'] as const;

/**
 * Whether a program is one that can resolve a runtime: this node, or a `bun`.
 *
 * `sigil package` and `sigil build` are node running the toolchain's entry, and they are the
 * only things here that read `<cache>/sigil/runtimes`. A built app or a compiled binary has its
 * runtime inside it, and `git`, `tar`, `sh` and `codesign` have no idea what a runtime is, so a
 * check that refused them would be noise and would be turned off.
 */
function resolvesRuntime(file: string): boolean {
  if (file === process.execPath) {
    return true;
  }

  const name = basename(file)
    .replace(/\.(exe|cmd|bat)$/i, '')
    .toLowerCase();

  return name === 'node' || name === 'bun';
}

/**
 * The options a `child_process` call was given, which sit after the file and an optional list.
 * `execFile(file, args, options, callback)` and `spawn(file, options)` both read as the first
 * argument after the file that is an object and not a list.
 */
function optionsOf(rest: readonly unknown[]): { env?: NodeJS.ProcessEnv; shell?: unknown } {
  const found = rest.find((one) => typeof one === 'object' && one !== null && !Array.isArray(one));

  return (found ?? {}) as { env?: NodeJS.ProcessEnv; shell?: unknown };
}

/**
 * `node:child_process` with a refusal in front of every call that starts a program able to
 * resolve a runtime, when the environment it would be given sends sigil's cache somewhere a test
 * may not write (SIG-1301).
 *
 * The check is on **the environment the child gets**, at the moment it is spawned: `options.env`,
 * or this process's own when there is none, which is what a child inherits. That is the one place
 * that sees both what `beforeEach` could not -- a test that builds an environment from nothing,
 * and one that stubs `XDG_CACHE_HOME` somewhere real, spawns and puts it back -- and the throw
 * happens before the child exists, so nothing has been written.
 *
 * A call with `shell` set is not looked at: its program is a line of shell and not a file, so
 * there is nothing to say which program it runs.
 *
 * @param real - The module as node has it.
 * @param base - The directory a cache has to be inside.
 * @returns The same module, with the starters wrapped, and as its `default` too.
 */
export function guardSpawns<T extends typeof import('node:child_process')>(
  real: T,
  base: string = TEMP
): T {
  const guarded: Record<string, unknown> = { ...real };

  for (const name of STARTERS) {
    const original = real[name] as (...args: unknown[]) => unknown;

    const check = (file: unknown, rest: readonly unknown[]): void => {
      const options = optionsOf(rest);

      if (typeof file !== 'string' || options.shell || !resolvesRuntime(file)) {
        return;
      }

      const why = unsafeCache(options.env ?? process.env, base);

      if (why) {
        throw new Error(
          `Refusing to start ${file}: ${why}\n  A child that can resolve a runtime may not be given the real runtime cache. Put XDG_CACHE_HOME, set to a tempDir(), in the env it is spawned with.`
        );
      }
    };

    const wrapped = function (this: unknown, file: unknown, ...rest: unknown[]): unknown {
      check(name === 'fork' ? process.execPath : file, rest);
      return original.call(this, file, ...rest);
    };

    // `promisify(execFile)` resolves to a function of its own that calls the original, which
    // would be a way past the check
    const custom = Object.getOwnPropertyDescriptor(original, promisify.custom);

    if (custom) {
      Object.defineProperty(wrapped, promisify.custom, {
        ...custom,
        value: function (this: unknown, file: unknown, ...rest: unknown[]): unknown {
          // a rejection and not a throw, as the real one always answers with a promise
          try {
            check(file, rest);
          } catch (error) {
            return Promise.reject(error);
          }
          return (custom.value as (...args: unknown[]) => unknown).call(this, file, ...rest);
        },
      });
    }

    guarded[name] = wrapped;
  }

  guarded.default = guarded;

  return guarded as T;
}
