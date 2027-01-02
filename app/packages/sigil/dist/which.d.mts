/** Where to look, when the environment is not the answer. */
export interface WhichOptions {
  /**
   * What a relative `PATH` entry, and a relative name, resolve against.
   * Defaults to the working directory.
   */
  readonly cwd?: string;
  /**
   * Leaves the working directory out: the look Windows gives it first, and every
   * `PATH` entry that is empty or relative. For a caller that **runs** what it
   * finds, where a `git` in a cloned repository would otherwise be the one run.
   * A name that is a path, as `./git` is, still resolves against `cwd`.
   */
  readonly excludeCwd?: boolean;
  /** The search path. Defaults to `PATH`. */
  readonly path?: string;
  /** The Windows extension list. Defaults to `PATHEXT`. */
  readonly pathExt?: string;
}
/**
 * Every path that could be the answer, in the order to try them.
 *
 * Pure, and the whole of the platform argument: the sync and async walks below
 * differ only in how they ask whether a file is there. A generator rather than
 * an array so that the common case -- the first candidate in the first
 * directory -- does no work for the ninety entries after it.
 *
 * @param name - What was asked for.
 * @param opts - Where to look.
 * @yields Each candidate path.
 */
export declare function candidates(name: string, opts?: WhichOptions): Generator<string>;
/**
 * Resolves an executable name against `PATH`, synchronously.
 *
 * @param name - The name, or a path.
 * @param opts - Where to look.
 * @returns The first match, or `undefined`.
 */
export declare function whichSync(name: string, opts?: WhichOptions): string | undefined;
/**
 * Resolves an executable name against `PATH`.
 *
 * @param name - The name, or a path.
 * @param opts - Where to look.
 * @returns The first match, or `undefined`.
 */
export declare function which(name: string, opts?: WhichOptions): Promise<string | undefined>;
/**
 * Every match, which is what `which -a` is for.
 *
 * Deduplicated, because a `PATH` that names one directory twice -- which is
 * what a shell profile sourced twice produces -- is not two installations, and
 * a caller counting the answers would be told there were.
 *
 * @param name - The name, or a path.
 * @param opts - Where to look.
 * @returns Every match, in `PATH` order.
 */
export declare function whichAllSync(name: string, opts?: WhichOptions): string[];
/**
 * Every match, which is what `which -a` is for.
 *
 * @param name - The name, or a path.
 * @param opts - Where to look.
 * @returns Every match, in `PATH` order.
 */
export declare function whichAll(name: string, opts?: WhichOptions): Promise<string[]>;
/**
 * Where a program that ships with Windows is, under `%SystemRoot%\System32`.
 *
 * For running one without a lookup: Windows looks for a bare name in the working
 * directory before `System32`'s turn on `PATH`, so a `tar.exe` dropped there
 * would be the one run.
 *
 * @param program - The file, or a path under `System32`, one part to an argument.
 * @returns Its absolute path.
 */
export declare function system32(...program: string[]): string;
/**
 * Windows's command interpreter, by its path. Node would look for a bare `cmd.exe` on the
 * `PATH` it is given, and in a worker thread, where `process.env` is a copy that is not
 * case-insensitive, it does not even find `ComSpec` (found by the Windows jobs, whose test
 * `PATH` holds the stubs and nothing else).
 *
 * @returns Its path.
 */
export declare function comspec(): string;
/**
 * Whether there is known to be no process with this number, which `process.kill(pid, 0)` asks
 * without sending anything: `ESRCH` is none, and anything else (`EPERM` is somebody else's
 * process, and Windows has its own refusals for one it will not open) is one that may be there.
 * A number that has been given out again is somebody else's and reads as there, which errs
 * toward the process still running.
 */
export declare function processIsGone(pid: number): boolean;