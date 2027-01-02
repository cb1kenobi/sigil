import { t as AccessibleOptions } from "./accessible-ba6a1e95.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
import nodePath from "node:path";
interface PathOptions extends PromptOptions, AccessibleOptions {
  /**
   * Candidates and answers are directories only. Defaults to `false`.
   *
   * Narrows the list and nothing else: what is typed is still what is answered,
   * so a path that is not a directory can be typed and accepted. Checking what
   * the file system says about an answer is `validate`'s job, because whether a
   * path has to exist is the app's rule -- a prompt for where to *write* wants
   * the opposite.
   */
  directory?: boolean;
  /**
   * Which files are offered, by extension, with or without the dot. Directories
   * are always offered, because the way to a file is through one.
   *
   * Compared case-insensitively, and a multi-part extension such as `.tar.gz`
   * works because it is a suffix test.
   */
  extensions?: readonly string[];
  /** Offer dotfiles. Defaults to `false`; a segment that starts with `.` asks for them. */
  hidden?: boolean;
  /** What the field starts with. */
  initial?: string;
  /**
   * An answer to start from: the field opens holding it, as it does `initial`,
   * which it beats. An answer is absolute when `root` was given, and a field that
   * starts with an absolute path completes from there like any other.
   */
  value?: string;
  /** Shown dimmed when nothing has been typed. */
  placeholder?: string;
  /**
   * Where a relative path starts. Defaults to the working directory.
   *
   * Also changes the answer: given a `root`, a relative answer is resolved
   * against it and comes back absolute. Without one the answer is the path as it
   * was typed, so a caller that wants a relative path gets one.
   */
  root?: string;
  /** How many rows the list may take. Defaults to what the terminal has left. */
  rows?: number;
  /**
   * Checks the answer. Return a string to reject it with that message, or
   * anything falsy to accept. Receives the answer in the form it will be
   * returned in -- `~` expanded, resolved against `root` if one was given.
   */
  validate?: (value: string) => string | undefined | false | Promise<string | undefined | false>;
}
/** What the file system holds in a directory, as much of it as this needs. */
interface PathEntry {
  /** Whether it is a directory, or a link to one. */
  readonly dir: boolean;
  /** The file name, with no separator. */
  readonly name: string;
}
/** The part of `node:path` this reads, so a test can hand it the other platform's. */
type PathFlavour = Pick<typeof nodePath, "isAbsolute" | "resolve" | "sep">;
/** What is filtered out of a directory's entries. */
interface PathFilter {
  readonly directory?: boolean;
  readonly extensions?: readonly string[];
  readonly hidden?: boolean;
}
/**
 * A name as the file system compares it: lower case on Windows, where case does
 * not tell two names apart, and as it is everywhere else.
 *
 * Exported for the file picker, which asks the same question of an entry it
 * lands on and had its own `caseless()` saying what `isWindows()` says.
 *
 * @param text - The name, or part of one.
 * @param flavour - Whose file system this is.
 * @returns It, folded where the file system folds it.
 */
declare function pathFoldCase(text: string, flavour?: PathFlavour): string;
/**
 * The entries of a directory that the typed segment, and the options, leave in.
 *
 * Directories first and then by code unit, rather than by `localeCompare()`:
 * the order a list is in should not depend on the machine's language, and
 * a prompt that answered differently under `tr-TR` would be the same defect the
 * parser's destinations were fixed for.
 *
 * @param entries - What the directory holds.
 * @param segment - What has been typed after the last separator.
 * @param filter - The options that narrow the list.
 * @param flavour - Whose file system this is, which decides whether case matters.
 * @returns The candidates, in the order they are listed.
 */
declare function candidatesOf(entries: readonly PathEntry[], segment: string, filter?: PathFilter, flavour?: PathFlavour): PathEntry[];
/**
 * `candidatesOf()` remembered for the last directory state it was asked about.
 *
 * A prompt asks for its list several times per key -- once to act on it and once
 * per draw, and a draw happens before and after the directory's read lands -- and
 * each ask is a filter and a sort over every entry. At 200,000 entries three of
 * them are about a quarter of a second, which is every arrow key (SIG-364). So
 * the answer is kept and handed back while nothing it depends on has moved: the
 * entries array, by identity, which is what changes when the directory is read or
 * a different one is asked about; the typed segment; and each field of the filter
 * that `candidatesOf()` reads, `extensions` by identity. A filter object built
 * afresh per ask is fine, and a fresh `extensions` array per ask is a miss every
 * time, which is correct and merely slow.
 *
 * One slot rather than one per directory: a state is asked about several times in
 * a row and then left, and the entries cache already keeps what a directory read.
 * What it hands back is shared between asks, so it is `readonly` and is not to be
 * changed.
 *
 * @param flavour - Whose file system this is, as `candidatesOf()` takes it.
 * @returns A function answering as `candidatesOf()` does, given a directory's
 *   entries or `undefined` for one not read yet.
 */
declare function candidateCache(flavour?: PathFlavour): (entries: readonly PathEntry[] | undefined, segment: string, filter?: PathFilter) => readonly PathEntry[];
/**
 * A directory's entries, read once and kept for the life of whoever asked.
 *
 * What `path()` and `filePicker()` both stand on: the first read of a directory
 * is the only one, however many keystrokes land in it, and a read that fails is
 * cached as empty rather than raised. A directory created after it was read is
 * not seen, which is the price.
 *
 * `get()` answers from what has landed and never waits, which is what lets a key
 * that only edits draw at once; `load()` is the one that waits, and only the keys
 * that act on the list are meant to await it.
 */
interface EntryCache {
  /** The entries of a directory that has been read, or `undefined` before then. */
  get(dir: string): PathEntry[] | undefined;
  /** Whether the directory has been read. */
  has(dir: string): boolean;
  /** Reads the directory unless it already has been, and resolves when it has. */
  load(dir: string): Promise<void>;
}
/** Makes a cache with nothing read. One per prompt. */
declare function entryCache(): EntryCache;
/**
 * Asks for a path, completing it against the file system as it is typed.
 *
 * Tab completes to the longest prefix the directory's candidates share, and to
 * the whole name when there is only one -- with a separator on the end of a
 * directory, so typing carries on into it. Up and Down walk the list, through a
 * position with nothing highlighted, which is how Enter goes back to meaning
 * "what I typed". Enter on a highlighted file takes it; on a highlighted
 * directory it fills it in and goes on, since a directory is a place to go on
 * from more often than an answer.
 *
 * @param opts - What to ask, what to offer, and how to check the answer.
 * @returns The path.
 */
declare function path(opts: PathOptions): Promise<string>;
export { PathOptions as a, entryCache as c, PathFlavour as i, path as l, PathEntry as n, candidateCache as o, PathFilter as r, candidatesOf as s, EntryCache as t, pathFoldCase as u };