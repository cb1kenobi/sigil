/** One item in the trash, as the trash's own record describes it. */
interface TrashItem {
  /**
   * When it was trashed, or nothing where the record does not say in a form
   * that can be read -- the `.trashinfo` a program other than this one wrote.
   */
  readonly deleted?: Date;
  /** Where it came from, absolute: where restoring it puts it. */
  readonly original: string;
  /** Where it is now, inside the trash: what `trash()` resolved with. */
  readonly path: string;
}
/**
 * Moves a file or a directory to the trash.
 *
 * A symbolic link is moved as a link: what it points at is never touched. On
 * Linux the trash is the freedesktop.org one -- `$XDG_DATA_HOME/Trash`, or the
 * trash at the top of the item's own mount -- so pointing `XDG_DATA_HOME`
 * somewhere else points it at another trash, which is how a test keeps out of
 * the user's.
 *
 * The platform is read per call rather than when the module loads, the way
 * `which()` reads it.
 *
 * @param path - What to move, relative to the working directory or absolute.
 * @returns Where it is now, inside the trash -- for a message, or with `path`, as
 *   the item {@link restoreFromTrash} takes back out: an undo. Empty on Windows,
 *   in the rare case the shell recycled the item without saying where, which
 *   leaves {@link listTrash} as the way to find it.
 * @throws If it is not there, or the trash will not take it. Either way nothing
 *   was moved or deleted, and the message says why.
 */
export declare function trash(path: string): Promise<string>;
/**
 * What is in the user's trash, with where each item came from and when it went.
 *
 * On Linux and every other Unix, the freedesktop.org trash: the home trash, and
 * the trash at the top of each mount that has one the user may use, read from
 * their `.trashinfo` files. On Windows, the Recycle Bin of every fixed and
 * removable drive, read from its `$I` records. Items any program put there are
 * listed, not only the ones `trash()` did. Nothing is changed by listing.
 *
 * On macOS it throws, and that is the answer rather than a gap: a program can read
 * the Trash only with Full Disk Access, and where each item came from is kept in
 * Finder's own undocumented records even then. The error's `cause` has the `code`
 * `ENOTSUP`. Restoring an item `trash()` moved needs no list -- see
 * {@link restoreFromTrash}.
 *
 * @returns Newest first; an item whose record does not say when comes last.
 * @throws If the trash cannot be read, rather than answering with less than is
 *   there -- and always on macOS.
 */
export declare function listTrash(): Promise<TrashItem[]>;
/**
 * Moves an item out of the trash, back to where it came from.
 *
 * Refused, with the item left in the trash, while anything at all has the path
 * it came from -- a restore never writes over what is there now -- and the
 * error's `cause` then has the `code` `EEXIST`. The directory it goes back into
 * is made if it has gone. It is one rename, so an item that would have to cross
 * devices to get back stays where it is too. The trash's own record of the item
 * -- the `.trashinfo`, or the `$I` file -- goes with it.
 *
 * The item is an entry from {@link listTrash}, or -- which is how an app offers
 * an undo, and the only way on macOS -- the path `trash()` resolved with and the
 * path it was handed:
 *
 * ```ts
 * const path = await trash(file);
 * await restoreFromTrash({ original: file, path });
 * ```
 *
 * The path has to be in a trash, beside the platform's record of it where the
 * platform keeps one, so that this cannot be used to move an arbitrary file.
 * It is put back at `original` as given, which for a listed item is what the
 * trash recorded.
 *
 * @param item - Where it is in the trash, and where it goes; relative to the
 *   working directory, or absolute.
 * @returns Where it is now: `original`, absolute.
 * @throws If it is not in a trash, something has its original path, or the move
 *   fails. Either way the item is still in the trash, and the message says why.
 */
export declare function restoreFromTrash(item: Pick<TrashItem, "original" | "path">): Promise<string>;
export type { TrashItem };