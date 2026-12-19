/**
 * What `sigil mcp` may be told to refuse: a working directory outside one
 * directory, and a command outside a list (SIG-1288).
 *
 * Both are off by default, and neither is a sandbox -- see "What `app_start`
 * may run" in `packages/cli/AGENTS.md` for what each does and does not promise.
 */

import type { StartOptions } from './session.ts';
import { whichSync } from '@ttylabs/sigil/which';
import { lstatSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

/** What a server was started with. */
export interface Limits {
  /** The commands that may be started, as the absolute paths `resolveAllow()` read them to. Unset is any. */
  readonly allow?: readonly string[];
  /** The directory a session's working directory must be, or be inside, as the disk spells it. */
  readonly cwd?: string;
}

/**
 * Reads the directory `--cwd` names, once, as the server starts.
 *
 * @param dir - What was typed, relative to where the server was started.
 * @returns The directory, resolved through every symlink and spelled as the disk
 *   spells it.
 * @throws Where it is not there.
 */
export async function resolveRoot(dir: string): Promise<string> {
  try {
    // an empty one is the working directory to `resolve()`, which is not what was typed
    if (dir !== '') {
      const real = onDisk(resolve(dir));
      if (statSync(real).isDirectory()) {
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
 * A path as the disk spells it: every link resolved, every 8.3 name made long and
 * every name in the case it is stored in, which is the one thing that makes two
 * spellings of one file the same string. `realpath.native()` is the call that does
 * it -- `realpath()` is node's own walk and hands back each name as it was typed.
 * No case rule is written here, which is the point: NTFS and APFS each have theirs,
 * and neither is `toLowerCase()`.
 *
 * @param path - A path that exists.
 * @returns The real path.
 * @throws Where it is not there.
 */
function onDisk(path: string): string {
  return realpathSync.native(path);
}

/**
 * Whether a path is a directory or inside one. Both are `onDisk()` paths, so
 * there is no link or `..` left and the spelling of one name is one string, and
 * a prefix that stops at a separator is the whole of the question: `..foo` and
 * `rootbeer` are not inside `root`, and a case rule is not asked.
 *
 * @param root - The directory.
 * @param path - The path.
 * @returns Whether it is inside.
 */
function inside(root: string, path: string): boolean {
  // the root of a drive already ends with one
  return path === root || path.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);
}

/**
 * What names a file for `--allow`: the file as the disk spells it.
 *
 * A link is another name and is refused, and so is a hard link, which is the same
 * file under a name of its own (busybox acts on the name it is run by). So the
 * file's identity (`dev` and `ino`) is not what is compared: it calls every hard
 * link the same, a hard link **to a symlink** included -- which shares the
 * symlink's `ino`, and can sit beside a different target. A symbolic link is named
 * by where it is, because `onDisk()` would see through it: the directory it is in
 * as the disk spells it, and its own name as it was written. That is a case rule
 * not asked, and the price is that a link spelled in another case than the entry
 * is refused.
 *
 * @param path - A path.
 * @returns A key, or `undefined` where the path cannot be read.
 */
function nameOf(path: string): string | undefined {
  try {
    if (lstatSync(path).isSymbolicLink()) {
      return `link:${join(onDisk(dirname(path)), basename(path))}`;
    }
    return `file:${onDisk(path)}`;
  } catch {
    return undefined;
  }
}

/**
 * Whether two paths are one program for `--allow`.
 *
 * @param entry - An entry, as `resolveAllow()` read it.
 * @param found - What the command resolved to.
 * @returns Whether they are.
 */
function same(entry: string, found: string): boolean {
  if (entry === found) {
    return true;
  }
  const name = nameOf(entry);
  return name !== undefined && name === nameOf(found);
}

/**
 * Which program an `--allow` list lets a command be.
 *
 * The command is resolved the way a shell would -- `whichSync()` against the
 * server's own `PATH`, a path against `cwd` -- and compared with the entries,
 * which were resolved the same way when the server started, so `node` and
 * `/usr/local/bin/node` are one entry where `PATH` says they are, and two
 * spellings of one name are one entry as the file system reads them. What is
 * returned, and started, is the **entry** that matched and not the client's
 * spelling of it: a spelling can go through a directory link the client made, and
 * a link changed between the check and the spawn would start another file. The
 * `PATH` a client puts in `env` does not change which program that is either (it
 * is still the environment the program runs in).
 *
 * @param entries - What `resolveAllow()` read.
 * @param command - What the client asked to run.
 * @param cwd - Where it will run, which a relative path resolves against.
 * @returns The entry to start.
 * @throws Where the command is not there, or is not on the list.
 */
function allowed(entries: readonly string[], command: string, cwd: string): string {
  const found = whichSync(command, { cwd });
  if (found === undefined) {
    throw new Error(`Cannot find ${JSON.stringify(command)}, in ${cwd} or on the server's PATH`);
  }
  const entry = entries.find((one) => same(one, found));
  if (entry === undefined) {
    throw new Error(
      `${JSON.stringify(command)} (${found}) is not one of the commands this server runs: ${entries.join(', ')}`
    );
  }
  return entry;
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
      real = onDisk(cwd);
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
