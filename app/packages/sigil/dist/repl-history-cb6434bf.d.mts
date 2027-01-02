interface HistoryOptions {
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
interface History {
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
/** What `replHistoryFile()` takes beside a file name. */
interface ReplHistoryFileOptions {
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
declare function replHistoryEnv(name: string, env?: string | false): string | undefined;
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
declare function replHistoryFile(name: string, options?: string | ReplHistoryFileOptions): string | undefined;
/**
 * Builds a history.
 *
 * @param opts - The file, the cap, and where a failure is reported.
 * @returns The history, already loaded and trimmed.
 */
declare function createHistory(opts?: HistoryOptions): History;
export { replHistoryEnv as a, createHistory as i, HistoryOptions as n, replHistoryFile as o, ReplHistoryFileOptions as r, History as t };