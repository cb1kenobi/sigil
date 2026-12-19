/**
 * What `sigil mcp` may be told to refuse: a working directory outside one
 * directory, and a command outside a list (SIG-1288).
 *
 * Both are off by default, and neither is a sandbox -- see "What `app_start`
 * may run" in `packages/cli/AGENTS.md` for what each does and does not promise.
 */

import type { StartOptions } from './session.ts';
import { whichSync } from '@ttylabs/sigil/which';
import { realpathSync } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';

/** What a server was started with. */
export interface Limits {
  /** The commands that may be started, as the absolute paths `resolveAllow()` read them to. Unset is any. */
  readonly allow?: readonly string[];
  /** The directory a session's working directory must be, or be inside, as `realpath()` spells it. */
  readonly cwd?: string;
}

/**
 * Reads the directory `--cwd` names, once, as the server starts.
 *
 * @param dir - What was typed, relative to where the server was started.
 * @returns The directory, resolved through every symlink.
 * @throws Where it is not there.
 */
export async function resolveRoot(dir: string): Promise<string> {
  try {
    // an empty one is the working directory to `resolve()`, which is not what was typed
    if (dir !== '') {
      const real = await realpath(resolve(dir));
      if ((await stat(real)).isDirectory()) {
        return real;
      }
    }
  } catch {
    // said below
  }
  throw new Error(`--cwd ${JSON.stringify(dir)} is not a directory that exists`);
}

/**
 * Reads what `--allow` names, once, as the server starts: each entry resolved the
 * way a shell would, against the server's own `PATH` and working directory.
 *
 * Once rather than at every start, because an entry that is looked up again means
 * whatever file wins the lookup then -- and a `PATH` with an empty or a relative
 * entry, or Windows, which searches the working directory first, would let a file
 * written into the server's directory become `--allow node`.
 *
 * @param entries - What was typed.
 * @returns The absolute paths, in the order given.
 * @throws Where one is empty or resolves to nothing, which is a typo that would
 *   otherwise refuse every start without saying why.
 */
export function resolveAllow(entries: readonly string[]): string[] {
  return entries.map((entry) => {
    const found = entry === '' ? undefined : whichSync(entry);
    if (found === undefined) {
      throw new Error(`--allow ${JSON.stringify(entry)} is not a program that can be found`);
    }
    return found;
  });
}

/**
 * Whether a path is a directory or inside one. Both are real paths, so there is
 * no symlink or `..` left for the answer to be wrong about.
 *
 * @param root - The directory.
 * @param path - The path.
 * @returns Whether it is inside.
 */
function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  // `..foo` is a name; `..` and `../x` are the parent. Another Windows drive has
  // no relative path at all and `relative()` answers with the absolute one
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** A path as it is compared: Windows reads two spellings of one name as one. */
function canonical(path: string): string {
  return process.platform === 'win32' ? path.toLowerCase() : path;
}

/**
 * Which program an `--allow` list lets a command be.
 *
 * The command is resolved the way a shell would -- `whichSync()` against the
 * server's own `PATH`, a path against `cwd` -- and compared with the entries,
 * which were resolved the same way when the server started, so `node` and
 * `/usr/local/bin/node` are one entry where `PATH` says they are. The path
 * compared is the path returned, and it is what is started, so the `PATH` a
 * client puts in `env` does not change which program that is (it is still the
 * environment the program runs in).
 *
 * @param entries - What `resolveAllow()` read.
 * @param command - What the client asked to run.
 * @param cwd - Where it will run, which a relative path resolves against.
 * @returns The absolute path to start.
 * @throws Where the command is not there, or is not on the list.
 */
function allowed(entries: readonly string[], command: string, cwd: string): string {
  const found = whichSync(command, { cwd });
  if (found === undefined) {
    throw new Error(`Cannot find ${JSON.stringify(command)}, in ${cwd} or on the server's PATH`);
  }
  const want = canonical(found);
  if (!entries.some((entry) => canonical(entry) === want)) {
    throw new Error(
      `${JSON.stringify(command)} (${found}) is not one of the commands this server runs: ${entries.join(', ')}`
    );
  }
  return found;
}

/**
 * Holds a start to the limits.
 *
 * @param limits - What the server was started with.
 * @param opts - What the client asked for.
 * @returns What to start: the same, with the working directory settled and, under
 *   `--allow`, the command as the path it resolved to.
 * @throws Where it is outside what is allowed, naming what is.
 */
export async function limit(limits: Limits, opts: StartOptions): Promise<StartOptions> {
  // a relative directory is relative to the one sessions are held to, where there is one
  let cwd = resolve(limits.cwd ?? process.cwd(), opts.cwd ?? '.');
  if (limits.cwd !== undefined) {
    let real: string;
    try {
      real = await realpath(cwd);
    } catch {
      throw new Error(`The working directory ${JSON.stringify(cwd)} does not exist`);
    }
    if (!inside(limits.cwd, real)) {
      throw new Error(
        `The working directory ${JSON.stringify(opts.cwd ?? '.')} is ${real}, which is outside ${limits.cwd}: this server runs programs in that directory or inside it`
      );
    }
    // what was checked is what is used, so a link changed since is not followed
    cwd = real;
  }
  const command =
    limits.allow === undefined ? opts.command : allowed(limits.allow, opts.command, cwd);
  return { ...opts, command, cwd };
}

/**
 * What a server says about what it runs, to the agent: its instructions and the
 * description of `app_start` both end with it.
 *
 * @param limits - What the server was started with.
 * @returns A sentence.
 */
export function describeLimits(limits: Limits): string {
  const parts: string[] = [];
  if (limits.cwd !== undefined) {
    parts.push(
      `Programs run in ${limits.cwd} or inside it, and cwd is relative to it (its default)`
    );
  }
  if (limits.allow !== undefined) {
    parts.push(`only these commands may be started: ${limits.allow.join(', ')}`);
  }
  if (parts.length === 0) {
    return "app_start runs any program the server's user can run, in any directory they can reach.";
  }
  const text = parts.join('; ');
  return `${text[0]!.toUpperCase()}${text.slice(1)}. Anything else is refused.`;
}

/**
 * Programs whose whole job is to run what they are handed: `node -e`, `sh -c`,
 * `npx <package>`. A courtesy list for a warning and not a rule -- a program that
 * is not on it can be as open (a test runner runs the files it is pointed at),
 * so nothing may read a name's absence as meaning anything (SIG-1292).
 */
const INTERPRETERS: ReadonlySet<string> = new Set([
  'bash',
  'bun',
  'bunx',
  'busybox',
  'cmd',
  'corepack',
  'dash',
  'deno',
  'env',
  'fish',
  'ksh',
  'node',
  'nodejs',
  'npm',
  'npx',
  'perl',
  'php',
  'pnpm',
  'pnpx',
  'powershell',
  'pwsh',
  'py',
  'ruby',
  'sh',
  'ts-node',
  'tsx',
  'yarn',
  'zsh',
]);

/** `python`, `python3`, `python3.12`, `python3.13t`, `pythonw` and `pypy3`. */
const PYTHON = /^(?:python|pythonw|pypy)\d*(?:\.\d+)*t?$/;

/** What a program is called, without the folder and without the extension Windows adds. */
function programName(path: string): string {
  return basename(path)
    .toLowerCase()
    .replace(/\.(?:bat|cmd|com|exe)$/, '');
}

/**
 * What to tell the person starting the server when `--allow` names an
 * interpreter, which is where the flag is most plainly not what it seems to:
 * `--allow node` starts `node -e '<anything>'`.
 *
 * The program's arguments and environment are the client's whichever program it
 * is (`NODE_OPTIONS` and `LD_PRELOAD` run code before a program's own first line)
 * and the flag deliberately does not restrict either -- see "What `app_start`
 * may run" in `packages/cli/AGENTS.md` -- so this is the only thing it says
 * about them, once, where the person who typed the entry is looking.
 *
 * An entry is named by its own file name and by what a link resolves to, since
 * `--allow` asks for a link by its own path and `runner -> node` is `node`. A
 * wrapper script is not read: a name that is not here claims nothing. A link to
 * `busybox` is the one target not named: BusyBox acts as the name it was started
 * under, which the client cannot change, and on Alpine nearly every command is
 * such a link, so `--allow ls` is `ls` and not a shell. `--allow busybox` itself
 * still warns, and `/bin/sh` still warns by its own name.
 *
 * @param allow - What `resolveAllow()` read.
 * @returns A line for stderr, or `undefined` where nothing on the list is one.
 */
export function interpreterWarning(allow: readonly string[]): string | undefined {
  const names = allow.flatMap((entry) => {
    try {
      const target = programName(realpathSync(entry));
      return target === 'busybox' ? [programName(entry)] : [programName(entry), target];
    } catch {
      return [programName(entry)];
    }
  });
  const found = [...new Set(names.filter((name) => INTERPRETERS.has(name) || PYTHON.test(name)))];
  if (found.length === 0) {
    return undefined;
  }
  return `sigil mcp: --allow ${found.join(', ')} lets a client run whatever it passes as arguments or sets in env (node -e, sh -c, NODE_OPTIONS). --allow says which program starts and not what it does: it is not a sandbox.`;
}
