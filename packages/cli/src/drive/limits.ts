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
 * whatever file wins the lookup then. Neither lookup looks in the working directory,
 * through Windows' first look or an empty or relative `PATH` entry, so a file
 * written into the server's directory does not become `--allow node` (SIG-1407).
 *
 * @param entries - What was typed.
 * @returns The absolute paths, in the order given, each once.
 * @throws Where one is empty or resolves to nothing, which is a typo that would
 *   otherwise refuse every start without saying why.
 */
export function resolveAllow(entries: readonly string[]): string[] {
  const resolved = entries.map((entry) => {
    const found = entry === '' ? undefined : whichSync(entry, { excludeCwd: true });
    if (found === undefined) {
      throw new Error(`--allow ${JSON.stringify(entry)} is not a program that can be found`);
    }
    return found;
  });
  // after resolving, so `node` and its path are one entry; a `Set` keeps first-seen order
  return [...new Set(resolved)];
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
 * file under a name of its own, which the list does not name. So the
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
  const found = whichSync(command, { cwd, excludeCwd: true });
  if (found === undefined) {
    throw new Error(
      `Cannot find ${JSON.stringify(command)} on the server's PATH, or as a path from ${cwd}`
    );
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
 *   `--allow`, the command as the entry that matched it.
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

/**
 * Programs whose whole job is to run what they are handed: `node -e`, `sh -c`,
 * `npx <package>`. A courtesy list for a warning and not a rule -- a program that
 * is not on it can be as open (a test runner runs the files it is pointed at),
 * so nothing may read a name's absence as meaning anything (SIG-1292).
 */
const INTERPRETERS: ReadonlySet<string> = new Set([
  'ash',
  'bash',
  'bun',
  'bunx',
  'busybox',
  'cmd',
  'corepack',
  'csh',
  'dash',
  'deno',
  'env',
  'fish',
  'ksh',
  'mksh',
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
  'tcsh',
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
 * such a link, so `--allow ls` is `ls` and not a shell -- which is why `ash`,
 * Alpine's own shell and a link to it there, has to be on the list by name. `--allow busybox` itself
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
