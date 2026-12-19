import { isInside } from '@ttylabs/sigil/paths';
import { tmpdir } from 'node:os';
import { isAbsolute } from 'node:path';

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
