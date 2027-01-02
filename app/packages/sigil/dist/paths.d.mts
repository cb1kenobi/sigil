import nodePath from "node:path";
/**
 * The user's cache directory, which is `XDG_CACHE_HOME` or the platform's own, with any segments
 * joined onto it.
 */
export declare function cache(...paths: string[]): string | undefined;
/**
 * The user's config directory: `XDG_CONFIG_HOME`, or the platform's own.
 *
 * Named for the variable it reads rather than called `config()`, which is what
 * it was. `@ttylabs/sigil/config` is a module about config *files*, and
 * `paths.config()` beside it is a prose collision rather than a code one -- two
 * things called the same word, one of which is a directory and the other a
 * layered merge. Renamed rather than explained, and renamed to the spelling
 * that makes the pair below obvious: this reads `XDG_CONFIG_HOME` and
 * `configDirs()` reads `XDG_CONFIG_DIRS`, so each function is named for its own
 * variable.
 */
export declare function configHome(...paths: string[]): string | undefined;
/**
 * The config search path, which is `configHome()` first and then each directory of
 * `XDG_CONFIG_DIRS`.
 */
export declare function configDirs(): string[] | undefined;
/**
 * The user's data directory, which is `XDG_DATA_HOME` or the platform's own, with any segments
 * joined onto it.
 */
export declare function data(...paths: string[]): string | undefined;
/** The data search path, which is `data()` first and then each directory of `XDG_DATA_DIRS`. */
export declare function dataDirs(): string[] | undefined;
/**
 * Resolves a path into an absolute path.
 *
 * @param segments - The path segments to join and resolvePath.
 * @returns the expanded path.
 */
export declare function expand(...segments: string[]): string;
/** The user's home directory, with any segments joined onto it. */
export declare function home(...paths: string[]): string | undefined;
/**
 * The user's runtime directory, `XDG_RUNTIME_DIR`, which has no platform fallback and so is
 * `undefined` where it is unset.
 */
export declare function runtime(...paths: string[]): string | undefined;
/**
 * The user's state directory, which is `XDG_STATE_HOME` or the platform's own, with any segments
 * joined onto it.
 */
export declare function state(...paths: string[]): string | undefined;
/** The operating system's temporary directory, with any segments joined onto it. */
export declare function tmp(...paths: string[]): string | undefined;
/**
 * Reads one candidate base directory -- an XDG environment variable, a segment
 * of one of the `_DIRS` lists, or an entry from the table above -- and answers
 * with it only if it survives.
 *
 * The spec says a base directory must be absolute and that a relative one is to
 * be ignored, so `XDG_CACHE_HOME=./.cache` falls back instead of putting a
 * cache in whatever directory the app was started from. `~` is expanded before
 * that is asked, which is what makes the whole module agree on one spelling:
 * the table's own entries are written `~/...`, `XDG_CONFIG_DIRS` has always
 * expanded its segments, and only the environment variables read here were
 * taken literally -- so `XDG_CACHE_HOME=~/.cache` reached `mkdir` as a
 * directory named `~`, which is the defect the table entries were fixed for one
 * round earlier.
 *
 * The absoluteness is `node:path`'s, so it is the running platform's: a
 * drive-relative `C:foo` is not absolute on Windows and neither is a bare
 * `C:\foo` anywhere else, and each is right for the platform it is asked on.
 *
 * Exported because it has a second reader, which is what this file's own
 * entries keep insisting on: `src/completion/installer.ts` reads
 * `XDG_DATA_HOME` and `ZDOTDIR` and needs this rule rather than a three-line
 * copy of it -- the rule being the XDG spec's for *any* base directory rather
 * than anything about caches or configs. It deliberately does **not** fall back
 * to the platform table, which is `resolvePath()`'s half: a caller that wants
 * "the data directory" wants `data()`, and a caller that wants "this variable,
 * read properly" wants this.
 *
 * @param value - The variable's value, or nothing where it is unset.
 * @returns The directory, or nothing where the value named none that counts.
 */
export declare function baseDir(value: string | undefined): string | undefined;
/** The part of `node:path` that `isInside()` reads, so a caller can ask with the other platform's. */
export type InsideRules = Pick<typeof nodePath, "isAbsolute" | "relative" | "resolve" | "sep">;
/**
 * Whether a path lies strictly inside a directory, by path arithmetic alone.
 *
 * The one definition of a question that was written out in several places --
 * `sigil build`'s bundle unwind, runtime cache and clean guard, the extension
 * installer's archive reader and link guard, `sigil reference`'s publish
 * warning and the file picker's confinement -- and each copy answered for a
 * directory asked about itself, and for a child called `..foo`, in its own way.
 * It is for input that came from somebody else's data, where a `..` is how a
 * write lands outside the directory it was meant for.
 *
 * **Strictly** inside: the directory is not inside itself, because most callers
 * ask about a file or a subdirectory below it. A caller that wants the directory
 * counted too says so beside the call, by comparing the two itself rather than
 * through a second path rule here.
 *
 * Asked of `relative()` rather than of a string prefix. A prefix needs a
 * separator appended, so that `dist-old` is not read as inside `dist`, and the
 * root is the one directory `resolve()` already ends in one. A prefix is also
 * case-sensitive where Windows is not, so `c:\users\me\app\x` was outside
 * `C:\Users\me\app`; `win32.relative()` compares the way that filesystem does.
 * What `relative()` answers is the way down from `dir` to `target`, and `target`
 * is inside when that is not empty (the directory itself), does not climb
 * (`..` as a whole segment, so a child called `..foo` is a child), and is not
 * absolute (another drive).
 *
 * Lexical rather than through `realpath`: a symlink somebody put inside the
 * directory is a layout they chose, and what this guards against is a path that
 * *says* it goes elsewhere.
 *
 * The path module is a parameter so both platforms' semantics can be asked on
 * one machine; everything that is not a test takes the host's.
 *
 * @param dir - The directory.
 * @param target - The path, relative to the working directory or absolute.
 * @param path - The path semantics to ask with.
 * @returns Whether `target` resolves to something under `dir`.
 */
export declare function isInside(dir: string, target: string, path?: InsideRules): boolean;