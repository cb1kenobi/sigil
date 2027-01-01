/**
 * The history a REPL keeps: entries in order, and optionally a file they survive in.
 *
 * Not a component and nothing in it draws. It is the half of a REPL that has to be
 * right when two of them run at once, which is a property of a file rather than of
 * a prompt, so it is a module of its own and is tested as one.
 *
 * ```js
 * import { createHistory, replHistoryFile } from '@ttylabs/sigil/components/repl-history';
 *
 * const history = createHistory({ file: replHistoryFile('mycli'), max: 500 });
 * history.add('deploy prod');
 * history.entries; // ['deploy prod'], and the file holds it too
 * ```
 *
 * **The file is append-only, one JSON string a line, and a line is one write.** An
 * entry may hold a line break -- `isContinued()` joins a multiline entry with one --
 * and a JSON string is a line break that cannot be one, so no entry can be read as
 * two. `O_APPEND` puts every write at the end of the file whatever the writers
 * before it did, so two REPLs appending at once interleave whole lines and neither
 * overwrites the other. What is never done is read the file, change it and write it
 * back on every entry, which is the shape that loses one.
 *
 * **Trimming is the only thing that rewrites, and it takes a lock.** The file is cut
 * back to `max` entries when it holds more than a quarter over that -- not on every
 * load, so a file at its cap is not rewritten by every session -- by writing the
 * kept entries to a temporary file and renaming it over the original, so a reader
 * sees the old file or the new one. An append in the middle of that would land in a
 * file about to be replaced, so both take a lock file (`<file>.lock`, created
 * exclusively) for the moment they need it: an append waits for a trim, which is
 * milliseconds, and a trim that cannot get the lock does not happen. A lock older
 * than three seconds belongs to a process that died, or to one that could not delete
 * it, and is taken over -- inside the five seconds a waiter waits, so a lock that
 * stays behind is never one a waiter has already given up on. The lock holds a token
 * its holder made, and nobody deletes a lock without reading that token back first, so
 * a holder that stalled past the three seconds and was taken over does not delete its
 * taker's lock when it wakes (SIG-756). The token is in the lock from the instant the lock
 * has a name, because the lock is made by linking a file that already holds it (SIG-762).
 *
 * **The person running the app may turn the history off, or move it** (SIG-766):
 * `replHistoryFile()` reads `MYCLI_HISTORY` for an app called `mycli`, where empty is no
 * file and anything else is the file. Only there -- `createHistory()` is given a file or
 * none and reads no environment.
 *
 * **A failure is never the REPL's.** A history that cannot be read or written
 * -- no permission, a full disk, a directory in the way -- is reported once to
 * `onError` and the in-memory history carries on, since a prompt that dies because
 * it cannot remember what was typed is worse than one that forgets.
 */

import { writeAtomicSync } from '../config/atomic.js';
import { expand, state } from '../paths.js';
import { sleepSync } from '../util/sleep-sync.js';
import {
  appendFileSync,
  closeSync,
  linkSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export interface HistoryOptions {
  /**
   * The file entries are kept in, shared with every REPL that names it. Without
   * one the history lives in memory and dies with the process.
   */
  file?: string;
  /** How many entries are kept, in memory and in the file. Defaults to 1,000. A floor of one. */
  max?: number;
  /**
   * Called with what a read or a write of the file threw, at most once per kind of
   * failure. Without one a failure is dropped: the history goes on in memory.
   */
  onError?: (error: unknown) => void;
}

export interface History {
  /**
   * Appends an entry, unless it is blank or the same as the one before it.
   *
   * Other writers' entries are read first, so "the one before it" is the last
   * entry in the file and not the last this process wrote.
   *
   * @param line - What was submitted. A multiline entry holds its line breaks.
   * @returns Whether it was kept.
   */
  add(line: string): boolean;
  /** The entries, oldest first. A copy. */
  readonly entries: readonly string[];
  /** The file, if there is one. */
  readonly file: string | undefined;
  /** How many entries are kept at most. */
  readonly max: number;
  /**
   * Rewrites the file now with the newest `max` entries, under the lock.
   *
   * Done for you when a file is loaded that has grown a quarter past its cap, and
   * here for a session that runs long enough to want it. Nothing is rewritten, and
   * nothing is lost, where another process holds the lock: it is asked again later.
   */
  trim(): void;
  /**
   * Reads what other writers have appended since this one last looked, which is
   * how a REPL started a minute ago hears of what a second one ran.
   */
  sync(): void;
}

/** How many entries are kept when nobody says. */
const MAX = 1000;

/**
 * How long a lock may stand before it is taken to be a dead process's, in ms.
 *
 * Three constants are one decision (SIG-742), and the order they hold in is what keeps
 * a lock that cannot be deleted from outlasting every waiter's patience: what a
 * holder does inside the lock plus `RELEASE_WAIT` is under this, and this plus
 * `LOOK_EVERY` is well under `LOCK_WAIT`. It was ten seconds, twice the wait, so a
 * lock left standing by an unlink that kept failing made every waiter give up and
 * write unlocked, beside a trim, before it counted as stale.
 *
 * What is inside the lock is a read, a write to a temporary file, and a rename that
 * is retried for a second at most -- or one append retried for a quarter of one -- so
 * a live holder is not stolen from unless it stalls for about twice its worst case.
 */
const STALE_LOCK = 3000;

/** How long a call that is refused because somebody has the file is retried, in ms. */
const BUSY_WAIT = 2000;

/**
 * How long deleting the lock is retried, in ms.
 *
 * Half of `BUSY_WAIT`, so that a lock whose deletion is refused for the whole of it
 * is released, and its holder has stopped touching it, before `STALE_LOCK` lets
 * another process take it over. Not a safety bound any more -- a holder still
 * retrying reads the token again on every try and leaves a lock that is not its own
 * alone (SIG-756) -- but it is still what bounds how long a release holds the thread.
 */
const RELEASE_WAIT = 1000;

/**
 * How old the staged file may be when it is linked, in ms.
 *
 * A hard link does not touch the file's times, so a lock made from a file staged when the
 * call began would carry the age of the call and not of the lock: a waiter that got it
 * after three seconds would hold a lock that was already stale to the next one, which
 * deletes it by its token while its holder is working. The staged file is touched again
 * when it is older than this, so a lock is at most this much older than the moment it was
 * made, which comes out of the three seconds its holder is promised and is small beside
 * them.
 */
const STAGE_FRESH = 50;

/** How often a waiter looks at whether the lock it waits for is stale, in ms. */
const LOOK_EVERY = 500;

/** How long an append is retried when the file is refused, in ms. */
const APPEND_WAIT = 250;

/**
 * How many bytes of what a reader has consumed it keeps, to check against the file
 * before it reads on from there.
 *
 * `dev:ino` says whether the file is the one that was read and it is not evidence on
 * every file system: it is the 64 bits libuv keeps of a Windows file's ID, and a file
 * rewritten in place keeps its inode everywhere. A shorter file is caught by its size
 * and a longer one that replaced it was not, so what stands behind the inode is the
 * last of the bytes read: if they are not where they were, what is there is another
 * file's (SIG-860).
 */
const TAIL = 64;

/** How long an append waits for the lock once it has failed to get it, and after any success it is `LOCK_WAIT` again. */
const LOCK_RETRY = 250;

/**
 * How long a write waits for the lock, in ms.
 *
 * Long, because what it is waiting for is a trim, which is milliseconds, or a dead
 * process's lock, which is taken over after three: giving up sooner writes an
 * entry into a file that is about to be replaced, which is the loss the lock is for.
 */
const LOCK_WAIT = 5000;

/** What `replHistoryFile()` takes beside a file name. */
export interface ReplHistoryFileOptions {
  /** The file in the app's state directory. Defaults to `history`. */
  file?: string;
  /**
   * The environment variable the person running the app may set to move the history or
   * turn it off, or `false` for an app that gives them no such switch.
   *
   * Defaults to one derived from the name: `mycli` is `MYCLI_HISTORY`. See
   * `replHistoryFile()` for what it may hold. A name is a variable name -- letters, digits
   * and underscores, not starting with a digit -- and anything else throws, since a
   * switch that cannot be set is one nobody finds out is not there.
   */
  env?: string | false;
}

/** What may be the name of an environment variable the app chose. */
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * History variables that another program already reads, which a name must not derive
 * (SIG-781): Node's REPL, `psql`, the `sqlite3` shell and Python's REPL. A person who set
 * one for that program would move or switch off this app's history too, with nothing
 * to say why. Only a `_HISTORY` name can be derived, so shell variables such as
 * `HISTFILE` cannot meet one.
 */
const RESERVED_ENV = new Set([
  'NODE_REPL_HISTORY',
  'PSQL_HISTORY',
  'PYTHON_HISTORY',
  'SQLITE_HISTORY',
]);

/**
 * The environment variable that moves or turns off an app's history.
 *
 * Derived from the name by the one rule that cannot produce anything a shell refuses:
 * accents are folded off (`café` is `CAFE`), every run of anything that is not an ASCII
 * letter or digit becomes one underscore, the ends are trimmed, it is upper-cased by
 * `toUpperCase()` and not the locale, `_HISTORY` is added, and a result that would start
 * with a digit is given an underscore in front. So `my-cli.v2` is `MY_CLI_V2_HISTORY`,
 * `@acme/deploy` is `ACME_DEPLOY_HISTORY` and `7zip` is `_7ZIP_HISTORY`. A name with
 * nothing in it that survives -- `日本語` -- has no derived variable, and the app
 * names one or there is none.
 *
 * The derivation is not unique: `a-b` and `a_b` both give `A_B_HISTORY`, and an app
 * that keeps two files under one name shares one variable between them. A process knows
 * one app's name, so that cannot be caught here; an app that may meet another of the
 * kind gives its own `env`. One that can be caught is refused: a name that derives a
 * variable another program reads -- `node-repl` gives Node's own `NODE_REPL_HISTORY`,
 * and `psql`, `sqlite` and `python` do the same -- throws a `TypeError`, and the
 * way out is `{ env: 'MY_TOOL_HISTORY' }` or `{ env: false }`. A name the app passes as
 * `env` is its own decision and is never refused for being one of those.
 *
 * Handy for an app that wants to say in its own help what the switch is.
 *
 * @param name - The app's name, as passed to `replHistoryFile()`.
 * @param env - What the app chose: a variable name, or `false` for none. Defaults to the derived one.
 * @returns The variable's name, or `undefined` where there is none.
 * @throws {TypeError} When `env` is not a variable name, or the derived name is one
 * another program reads.
 */
export function replHistoryEnv(name: string, env?: string | false): string | undefined {
  if (env === false) {
    return undefined;
  }
  if (env !== undefined) {
    if (typeof env !== 'string' || !ENV_NAME.test(env)) {
      throw new TypeError(
        `Expected the history variable to be a name like MY_APP_HISTORY or false, got ${JSON.stringify(env)}`
      );
    }
    return env;
  }
  const stem = name
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  if (stem === '') {
    return undefined;
  }
  const derived = `${/^[0-9]/.test(stem) ? '_' : ''}${stem}_HISTORY`;
  if (RESERVED_ENV.has(derived)) {
    throw new TypeError(
      `The history variable derived from ${JSON.stringify(name)} is ${derived}, which another program reads: pass { env: 'MY_TOOL_HISTORY' } to name one, or { env: false } for none`
    );
  }
  return derived;
}

/**
 * Where an app's history belongs: its name under the XDG state directory, unless the
 * person running the app has said otherwise (SIG-766).
 *
 * `MYCLI_HISTORY` for an app called `mycli` -- see `replHistoryEnv()` -- is read here
 * and means what `NODE_REPL_HISTORY` means to Node: **unset** is the usual place, **empty**
 * (or blank) is no file at all and the history stays in memory, and **anything else is the
 * file to use**, with a leading `~` expanded and a relative path taken from the working
 * directory at this call. It is read at **this call**, once: a variable changed while the
 * app runs moves nothing. It is read here **only**, so a `historyFile` path an app passes
 * to `repl()` itself is the app's own choice and nothing in the environment changes it.
 *
 * ```js
 * replHistoryFile('mycli');                          // MYCLI_HISTORY
 * replHistoryFile('mycli', { env: 'MY_TOOL_HISTORY' });
 * replHistoryFile('mycli', { env: false });          // no switch
 * replHistoryFile('mycli', 'other');                 // the file `other`, still MYCLI_HISTORY
 * ```
 *
 * A variable names one file, so an app that keeps two files under one name should give
 * each its own `env`: a path in `MYCLI_HISTORY` would otherwise point both at it.
 *
 * @param name - The app's name, which is the directory.
 * @param options - The file in it, defaulting to `history`, or the options.
 * @returns The path, or `undefined` where the platform has no state directory to put it
 *   in, or the person running the app turned the history off.
 */
export function replHistoryFile(
  name: string,
  options: string | ReplHistoryFileOptions = 'history'
): string | undefined {
  const { file = 'history', env } =
    typeof options === 'string' ? { file: options } : (options ?? {});
  const variable = replHistoryEnv(name, env);
  const value = variable === undefined ? undefined : process.env[variable];
  if (value === undefined) {
    return state(name, file);
  }
  return value.trim() === '' ? undefined : resolve(expand(value));
}

/**
 * Reads a file's lines as entries.
 *
 * A line that is not a JSON string is dropped rather than refused: the file is the
 * user's to edit and a hand-written line, or one cut short by a full disk, is not a
 * reason to lose the rest.
 *
 * @param text - The file's text.
 * @returns The entries, in order, with consecutive repeats collapsed.
 */
function parse(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split('\n')) {
    if (raw === '') {
      continue;
    }
    let entry: unknown;
    try {
      entry = JSON.parse(raw);
    } catch {
      continue;
    }
    if (typeof entry === 'string' && entry.trim() !== '' && entry !== out.at(-1)) {
      out.push(entry);
    }
  }
  return out;
}

/**
 * Whether a file system error is somebody else being in the way rather than a fault.
 *
 * `EEXIST` is, everywhere: the lock is held. On Windows so are `EPERM`, `EBUSY` and
 * `EACCES`, which is what creating a file that another process has just unlinked and
 * not yet finished letting go of answers (delete-pending: the name is still there and
 * cannot be opened), and what opening a file for a moment under a virus scanner or a
 * rename answers -- where POSIX says `EEXIST` or nothing at all. `renameWithRetry()`
 * records the same set for its target (SIG-415). Read per call, for the reason that one
 * is, so the Windows half can be tested on the machine it is written on.
 */
function contended(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return (
    code === 'EEXIST' ||
    (process.platform === 'win32' && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES'))
  );
}

/**
 * Runs `fn`, again after a moment while the system says somebody is in the way.
 *
 * By the clock and not by a count: `sleepSync()` for a millisecond is a Windows
 * timer tick -- fifteen -- on some machines, so a count of tries is a different number
 * of seconds from one runner to the next.
 *
 * @param fn - A single file system call, safe to repeat.
 * @param ms - How long to keep trying.
 */
function untilFree(fn: () => void, ms = BUSY_WAIT): void {
  const until = Date.now() + ms;
  for (;;) {
    try {
      fn();
      return;
    } catch (error) {
      if (Date.now() >= until || !contended(error)) {
        throw error;
      }
      sleepSync(1);
    }
  }
}

/**
 * What a lock file holds: who made it, so that nobody deletes one that is not theirs.
 *
 * A process id and a random number, since two histories in one process are two
 * holders. Nothing reads it for anything but equality.
 */
function newToken(): string {
  return `${process.pid}.${Math.random().toString(36).slice(2)}`;
}

/**
 * Deletes the lock if it still holds `token`, and says nothing if it does not.
 *
 * What a holder that was taken over, and a waiter that found a lock stale a moment
 * before somebody else took it, both need: the lock is by then a different one, at
 * the same name, and deleting it is deleting a stranger's. Read on every try, so a
 * retry after a refused unlink does not delete what appeared while it waited. `ENOENT`
 * from either call is thrown like any other and is the caller's to ignore: there is
 * nothing left to delete.
 *
 * This **narrows** the race and does not close it. There is no compare-and-delete in a
 * file system, so a takeover that lands between the read and the unlink -- which has to
 * happen in microseconds, in a lock already past `STALE_LOCK` -- is still lost to it.
 * Before it, any takeover at all was.
 *
 * @param lock - The lock file.
 * @param token - What its owner wrote in it.
 * @param wait - How long a refused read or unlink is retried, in ms.
 */
function release(lock: string, token: string, wait: number): void {
  untilFree(() => {
    if (readFileSync(lock, 'utf8') === token) {
      unlinkSync(lock);
    }
  }, wait);
}

/**
 * Whether the lock is still the one this token was written in (SIG-1545).
 *
 * A lock that is gone or that cannot be read is answered as not owned: the caller is about
 * to replace a file other sessions append to, and not doing so loses nothing.
 *
 * @param lock - The lock file.
 * @param token - What its owner wrote in it.
 */
function owns(lock: string, token: string): boolean {
  let mine = false;
  try {
    // retried for a moment: on Windows a scanner may be holding the file
    untilFree(() => {
      mine = readFileSync(lock, 'utf8') === token;
    }, APPEND_WAIT);
  } catch {
    return false;
  }
  return mine;
}

/**
 * Makes the lock the old way: an exclusive create, then the token written into it.
 *
 * What `linkLock()` falls back to where a hard link is not to be had. The lock is
 * **empty** between the two calls, so a waiter that reads it in that instant reads `''`,
 * which is also what a lock from before SIG-756 holds (SIG-762).
 *
 * @param lock - The lock file.
 * @param token - What to write in it.
 * @returns Whether the lock was made, and so is held. `false` is somebody else holding it.
 */
function createLock(lock: string, token: string): boolean {
  let fd: number;
  try {
    fd = openSync(lock, 'wx', 0o600);
  } catch (error) {
    if (!contended(error)) {
      throw error;
    }
    return false;
  }
  try {
    try {
      writeSync(fd, token);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    // a lock that could not be written is nobody's to recognize: made a moment ago
    // by this call and with nothing in it, so it is removed rather than left to be
    // stale
    try {
      unlinkSync(lock);
    } catch {
      // stale after three seconds, then
    }
    throw error;
  }
  return true;
}

/**
 * Takes the lock by linking a file that already holds the token to its name.
 *
 * A hard link is an exclusive create -- `EEXIST` where the name is taken, on every
 * platform -- that has its content from the first instant, so no waiter ever reads a
 * lock with nothing in it and takes `''` for a token to compare (SIG-762). Anything but
 * `EEXIST` is not an answer about the lock: a file system with no hard links (FAT, some
 * network shares) refuses with `EPERM`, `ENOTSUP` or `EXDEV`, and on Windows `EPERM`,
 * `EBUSY` and `EACCES` are also what a lock mid-delete or under a scanner answers. All of
 * them are handed to `createLock()`, which reads each one correctly for itself, so the
 * worst a link that does not work costs is the empty moment it was written to remove.
 * One that is followed by a create that works is remembered, per lock, for the life of the
 * process (SIG-780), so such a directory pays one failed link and no staged file after.
 *
 * @param lock - The lock file.
 * @param token - What it holds.
 * @param staged - The file holding `token`, in the same directory.
 * @returns Whether the lock was made, and so is held.
 */
function linkLock(lock: string, token: string, staged: string): boolean {
  try {
    linkSync(staged, lock);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') {
      return false;
    }
    const made = createLock(lock, token);
    // refused with what a file system without hard links answers, and then the name was
    // free to create: the link is what was wrong and not the lock, so it is not asked
    // again for this lock (SIG-780). A lock that was held answers the create as it
    // answered the link, and `EBUSY` and `EACCES` are somebody holding it, so neither is
    // evidence about the file system. Nor is `EPERM` on Windows, where a lock mid-delete
    // answers it, and can be gone by the time the create is tried
    if (
      made &&
      code !== undefined &&
      NO_LINKS.has(code) &&
      !(code === 'EPERM' && process.platform === 'win32')
    ) {
      refused.add(resolve(lock));
    }
    return made;
  }
}

/** The errors that say a file system has no hard links, as opposed to a lock somebody is holding. */
const NO_LINKS = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS']);

/**
 * The locks whose directory refused a hard link, for the life of the process (SIG-780).
 *
 * Keyed by the lock's resolved path, which is one per history file. Such a lock is made in
 * place with no staged file, so a mount without hard links pays one failed `link` and not
 * one per appended line.
 */
const refused = new Set<string>();

/** The staged files of calls still running in this process, which a sweep must not touch. */
const inFlight = new Set<string>();

/** What `stage()` makes between the file name and `.tmp`: a process id, a dot, a random number in base 36. */
const TOKEN_NAME = /^\d+\.[a-z0-9]{8,13}$/;

/**
 * Removes the staged files that a dead process left behind (SIG-780).
 *
 * A call waiting for the lock touches its file every `STAGE_FRESH`, so a live one is never
 * as old as `STALE_LOCK`, and a file is removed only when it is. This process's own are
 * skipped by name and not by age, since one whose touch was refused is old and in use.
 * Nothing here is a lock and nothing here throws: a file that cannot be removed is left
 * for the next load.
 *
 * @param file - The history file.
 */
function sweep(file: string): void {
  const dir = dirname(file);
  const prefix = `${basename(file)}.`;
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (
      !name.startsWith(prefix) ||
      !name.endsWith('.tmp') ||
      !TOKEN_NAME.test(name.slice(prefix.length, -'.tmp'.length))
    ) {
      continue;
    }
    const path = join(dir, name);
    if (inFlight.has(resolve(path))) {
      continue;
    }
    try {
      if (Date.now() - statSync(path).mtimeMs > STALE_LOCK) {
        unlinkSync(path);
      }
    } catch {
      // gone already, or refused: the next load looks again
    }
  }
}

/**
 * Writes the token to a file of its own, beside the lock, for `linkLock()` to link.
 *
 * Private to this call -- the name holds the token, which holds a process id and a random
 * number -- and `wx`, so it is not somebody else's file. Not a name a lock is looked for
 * under.
 *
 * @param file - The history file.
 * @param token - What to write.
 * @returns The path of the file written.
 */
function stage(file: string, token: string): string {
  const staged = `${file}.${token}.tmp`;
  const fd = openSync(staged, 'wx', 0o600);
  inFlight.add(resolve(staged));
  try {
    try {
      writeSync(fd, token);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    removeStaged(staged);
    throw error;
  }
  return staged;
}

/** Removes a staged file, and says nothing if it cannot: a stray temporary file is litter and not a lock. */
function removeStaged(staged: string): void {
  inFlight.delete(resolve(staged));
  try {
    untilFree(() => unlinkSync(staged), APPEND_WAIT);
  } catch {
    // left behind, and harmless: nothing reads it
  }
}

/**
 * Runs `fn` holding the file's lock, or says it could not get it.
 *
 * @param file - The history file.
 * @param wait - How long to wait for it, in ms.
 * @param fn - What to do while holding it. It is handed a question: whether the lock is
 *   still this call's, which it stops being once a waiter has found it stale.
 * @returns Whether the lock was held, and so whether `fn` ran.
 */
function locked(file: string, wait: number, fn: (owned: () => boolean) => void): boolean {
  const lock = `${file}.lock`;
  const until = Date.now() + wait;
  const token = newToken();
  /**
   * The file the lock is linked from. It is removed as soon as the lock is had. None where
   * this lock's directory has refused a link: that one is made in place.
   */
  const staged = refused.has(resolve(lock)) ? undefined : stage(file, token);
  let removed = false;
  /** When the staged file's times were last set. */
  let touched = Date.now();
  /** Whether the staged file is old and could not be touched. */
  let aged = false;
  /** When the lock was last looked at for age. A stat per poll is most of what a waiter costs. */
  let looked = 0;
  try {
    for (;;) {
      if (staged !== undefined && Date.now() - touched > STAGE_FRESH) {
        touched = Date.now();
        try {
          const now = new Date();
          utimesSync(staged, now, now);
          aged = false;
        } catch {
          // a staged file that is old and cannot be touched is not linked: a lock that
          // reads older than it is is one the next waiter takes from a holder that has
          // only begun. The lock is made in place instead, which is as young as it is
          aged = true;
        }
      }
      if (aged || staged === undefined ? createLock(lock, token) : linkLock(lock, token, staged)) {
        if (staged !== undefined) {
          removeStaged(staged);
        }
        removed = true;
        try {
          fn(() => owns(lock, token));
        } finally {
          try {
            // retried: on Windows a file another process is opening at that instant
            // cannot be deleted, and a lock left standing is everybody else's wait for it
            // to be stale. And by token: a holder that stalled past `STALE_LOCK` was taken
            // over, and the file at this name is its taker's
            release(lock, token, RELEASE_WAIT);
          } catch {
            // already gone, or somebody else's now: theirs to remove
          }
        }
        return true;
      }
      try {
        // looked at twice a second, not every millisecond: a lock is three seconds from
        // stale at the earliest, and three waiters stat-ing a file the holder is about to
        // delete are what slow the holder down on a file system where every call is a
        // virus-scanned one
        if (Date.now() - looked < LOOK_EVERY) {
          throw new Error('not yet');
        }
        looked = Date.now();
        // the token first and the age second, so that a lock replaced between the two reads
        // as young, and one replaced after is not the one `release()` finds the token of
        let owner: string | undefined;
        try {
          owner = readFileSync(lock, 'utf8');
        } catch (error) {
          // a lock this user may delete but not read -- made by another account in a
          // directory this one owns -- is taken over as it was before there was a token to
          // read: deleting needs the directory and reading needs the file. A refusal that
          // is somebody being in the way is the look being skipped, as ever
          if ((error as NodeJS.ErrnoException).code === 'ENOENT' || contended(error)) {
            throw error;
          }
        }
        if (Date.now() - statSync(lock).mtimeMs > STALE_LOCK) {
          // removed and nothing else, and only if it is still the lock that was found stale:
          // two waiters finding one stale would otherwise both delete, and the second
          // deletes the first's new lock. It was touched first once, which guarded only a
          // waiter that looked in the microseconds between the other's two calls, and a
          // refused unlink then left the lock with a fresh age, so one that could not be
          // deleted was not stale again for another full window (SIG-742)
          if (owner === undefined) {
            unlinkSync(lock);
          } else {
            release(lock, owner, 0);
          }
          continue;
        }
      } catch {
        // gone between the failed create and the stat, or one this user cannot touch.
        // Not a `continue`: a create that is refused for good and a stat that cannot
        // see the lock would then spin with no deadline and no sleep
      }
      if (Date.now() >= until) {
        return false;
      }
      sleepSync(1);
    }
  } finally {
    if (!removed && staged !== undefined) {
      removeStaged(staged);
    }
  }
}

/**
 * Builds a history.
 *
 * @param opts - The file, the cap, and where a failure is reported.
 * @returns The history, already loaded and trimmed.
 */
export function createHistory(opts: HistoryOptions = {}): History {
  const { file } = opts;
  const max = Number.isInteger(opts.max) && (opts.max as number) >= 1 ? (opts.max as number) : MAX;
  let entries: string[] = [];
  /** How much of the file this has read, and which file that was. */
  let offset = 0;
  let identity: string | undefined;
  /** The last bytes read, ending at `offset`: what the file must still hold there. */
  let tail: Buffer = Buffer.alloc(0);
  const reported = new Set<string>();
  /** How long an append waits for the lock, which is nothing once it has not come. */
  let lockWait = LOCK_WAIT;

  function report(kind: string, error: unknown): void {
    if (!reported.has(kind)) {
      reported.add(kind);
      opts.onError?.(error);
    }
  }

  /** Keeps the newest `max`. */
  function cap(): void {
    if (entries.length > max) {
      entries = entries.slice(entries.length - max);
    }
  }

  /** Reads the whole file, and cuts it back if it has grown well past the cap. */
  function load(): void {
    if (file === undefined) {
      return;
    }
    // no file was being read when this started -- not made yet, deleted since, or
    // unreadable -- so what the session holds is not in it and is kept in front of it
    const unread = identity === undefined;
    let raw: Buffer;
    try {
      const at = statSync(file);
      raw = readFileSync(file);
      identity = `${at.dev}:${at.ino}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        report('read', error);
      }
      // what this session holds stays: a file that is gone or cannot be read is
      // no reason to forget what was typed in it
      offset = 0;
      identity = undefined;
      tail = Buffer.alloc(0);
      return;
    }
    // only whole lines are consumed, so a writer caught half way is read next time
    const whole = raw.lastIndexOf(0x0a) + 1;
    offset = whole;
    tail = Buffer.from(raw.subarray(Math.max(0, whole - TAIL), whole));
    const text = raw.toString('utf8', 0, whole);
    const found = parse(text);
    entries = unread ? [...entries] : [];
    for (const line of found) {
      if (entries.at(-1) !== line) {
        entries.push(line);
      }
    }
    const lines = text.split('\n').length - 1;
    if (lines > max + Math.ceil(max / 4)) {
      trim(0);
    }
    cap();
  }

  /**
   * Rewrites the file with the newest `max` entries, if nobody else is in it.
   *
   * @param wait - How long to wait for the lock, in ms. A load does not wait: it is
   *   on the way to a prompt, and the next one will find the file just as long.
   */
  function trim(wait = LOCK_WAIT): void {
    if (file === undefined) {
      return;
    }
    /** Whether the lock was taken over while this was working, so that the file was left alone. */
    let robbed = false;
    try {
      locked(file, wait, (owned) => {
        // read again inside the lock: what was read to decide to trim is stale by
        // however long the lock took to get, and an append lands only outside it
        const kept = parse(readFileSync(file, 'utf8')).slice(-max);
        const text = kept.map((line) => `${JSON.stringify(line)}\n`).join('');
        const written = Buffer.from(text);
        // asked at the last moment, and before every retry: a trim that stalled past
        // `STALE_LOCK` was taken over, and what it read is missing every line appended
        // since, so renaming it into place would erase them (SIG-1545)
        writeAtomicSync(file, text, () => {
          if (!owned()) {
            robbed = true;
            throw new Error('The history lock was taken over');
          }
        });
        const at = statSync(file);
        identity = `${at.dev}:${at.ino}`;
        // what was written and not what is there: a line an appender that gave up on the
        // lock put in since is past this and is read as the next one
        offset = written.length;
        tail = Buffer.from(written.subarray(Math.max(0, written.length - TAIL)));
        entries = kept;
      });
    } catch (error) {
      // a trim that lost its lock is one that did not happen, like one that never got it:
      // nothing is lost and it is asked again later, so there is nothing to report
      if (!robbed) {
        report('trim', error);
      }
    }
  }

  const history: History = {
    add(line: string): boolean {
      if (line.trim() === '') {
        return false;
      }
      history.sync();
      if (entries.at(-1) === line) {
        return false;
      }
      if (file !== undefined) {
        try {
          mkdirSync(dirname(file), { mode: 0o700, recursive: true });
          let wrote = false;
          /** Whether this line landed at the end of exactly what has been read. */
          let direct = false;
          const write = (): void => {
            // a file whose last line was cut short -- hand-edited, or a full disk --
            // has bytes past what was read as whole lines, and appending to them
            // would make this entry the rest of that one. A line break first ends it;
            // when what is past `offset` is whole lines another writer just
            // appended, it is a blank line, which a read skips
            let lead = '';
            let size = 0;
            try {
              size = statSync(file).size;
              lead = size > offset ? '\n' : '';
            } catch {
              // not there yet: nothing to end
            }
            // a short wait: what it rides out is a scanner holding the file for a
            // moment, and a refusal that is for good costs this much on every entry
            untilFree(
              () => appendFileSync(file, `${lead}${JSON.stringify(line)}\n`, { mode: 0o600 }),
              APPEND_WAIT
            );
            wrote = true;
            // nobody wrote between the `sync()` and the lock, so the file is what was
            // read plus this line, and reading it back would learn nothing
            if (lead === '' && size === offset && identity !== undefined) {
              direct = true;
              const appended = Buffer.from(`${JSON.stringify(line)}\n`);
              offset = size + appended.length;
              tail = Buffer.from(Buffer.concat([tail, appended]).subarray(-TAIL));
            }
          };
          // behind a trim, which is the one thing that rewrites; and after the wait
          // anyway, because an entry that may be lost is better than a prompt that
          // hangs on a lock nobody is going to release. A lock that cannot be made at
          // all -- not held, but refused -- is the same answer: the line is written
          let failed: { error: unknown } | undefined;
          const inside = (): void => {
            // what the write threw is the write's, and not the lock's: the lock was had
            try {
              write();
            } catch (error) {
              failed = { error };
            }
          };
          try {
            if (locked(file, lockWait, inside)) {
              lockWait = LOCK_WAIT;
            } else {
              report('lock', new Error(`Could not lock ${file}.lock to append to the history`));
              // the next entry waits for less, a quarter of a second, and not for another
              // five seconds on what did not come in the first -- and a lock that is had
              // again puts the full wait back, so one dead process's lock does not leave
              // the rest of a session appending beside a trim
              lockWait = LOCK_RETRY;
            }
          } catch (error) {
            report('lock', error);
            lockWait = LOCK_RETRY;
          }
          if (failed !== undefined) {
            throw (failed as { error: unknown }).error;
          }
          if (!wrote) {
            write();
          }
          if (direct) {
            entries.push(line);
            cap();
          } else {
            // read back rather than pushed: whatever another writer appended between
            // the `sync()` above and the write is in the file ahead of this line, and
            // this is how the two come out in the order the file has them
            history.sync();
          }
          return true;
        } catch (error) {
          report('write', error);
        }
      }
      entries.push(line);
      cap();
      return true;
    },

    get entries(): readonly string[] {
      return [...entries];
    },

    file,

    max,

    trim: () => trim(),

    sync(): void {
      if (file === undefined) {
        return;
      }
      let at;
      try {
        at = statSync(file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          report('read', error);
        } else {
          // deleted from under this: what is appended next is a new file, read whole,
          // with what the session holds kept in front of it
          identity = undefined;
          offset = 0;
          tail = Buffer.alloc(0);
        }
        return;
      }
      if (`${at.dev}:${at.ino}` !== identity || at.size < offset) {
        // replaced or cut by a trim in another process: what was read is not a
        // prefix of what is there
        load();
        return;
      }
      if (at.size === offset) {
        return;
      }
      let stale = false;
      try {
        const fd = openSync(file, 'r');
        try {
          // from the start of the tail rather than the offset: the inode is not proof
          // that this is the file that was read, and these bytes are
          const from = offset - tail.length;
          const buffer = Buffer.alloc(at.size - from);
          const got = readSync(fd, buffer, 0, buffer.length, from);
          if (got < tail.length || !buffer.subarray(0, tail.length).equals(tail)) {
            // reloaded once the file is closed: a load may trim, which renames over it
            stale = true;
          } else {
            const fresh = buffer.subarray(tail.length, got);
            const whole = fresh.lastIndexOf(0x0a) + 1;
            offset += whole;
            tail = Buffer.from(Buffer.concat([tail, fresh.subarray(0, whole)]).subarray(-TAIL));
            for (const line of parse(fresh.toString('utf8', 0, whole))) {
              if (entries.at(-1) !== line) {
                entries.push(line);
              }
            }
            cap();
          }
        } finally {
          closeSync(fd);
        }
      } catch (error) {
        report('read', error);
      }
      if (stale) {
        load();
      }
    },
  };

  if (file !== undefined) {
    sweep(file);
  }
  load();
  return history;
}
