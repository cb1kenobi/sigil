/**
 * The freedesktop.org trash, written out from the spec rather than handed to
 * `gio`, which a server or a container does not have.
 *
 * spec: https://specifications.freedesktop.org/trash-spec/latest/
 *
 * A trash is a directory holding `files/` and `info/`: the item goes into
 * `files/` under a name that is free, and `info/<that name>.trashinfo` says where
 * it came from and when. The home trash is `$XDG_DATA_HOME/Trash`, and it is the
 * one used for anything on the same device. Anything on another device goes to
 * that device's own trash at the top of its mount -- `.Trash/$uid` where the
 * administrator made a sticky `.Trash`, or `.Trash-$uid` otherwise -- because a
 * trash is a `rename()`, and a `rename()` across devices is a copy and a delete.
 * Where neither can be used, the item stays where it is and this throws.
 */

import { __ } from '../i18n/index.js';
import { exists, moveBack, type TrashItem } from './item.js';
import { lstat, mkdir, open, readdir, readFile, realpath, rename, unlink } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path';

/** What {@link trashFreedesktop} is told: the parts of the environment it reads. */
export interface FreedesktopOptions {
  /** `$XDG_DATA_HOME`, already read, where the home trash lives. Absolute. */
  readonly dataHome: string;
  /**
   * The device a path is on, as a string. `lstat()`'s `dev` by default; a test
   * replaces it to make one directory another device, since it cannot mount one.
   */
  readonly device?: (path: string) => Promise<string>;
  /** When the item was trashed. Now, by default. */
  readonly now?: Date;
  /** The user's id, which names a trash at the top of a mount. `process.getuid()` by default. */
  readonly uid?: number;
}

/** Where an item went: the item itself, and the `.trashinfo` that describes it. */
export interface Trashed {
  /** The `.trashinfo` file. */
  readonly info: string;
  /** Where the item is now, inside the trash's `files/`. */
  readonly path: string;
}

/**
 * Moves a file or a directory into the freedesktop trash for the device it is on.
 *
 * @param path - Absolute. What a symbolic link points at is never touched: the link is what moves.
 * @param opts - The environment.
 * @returns Where it went.
 * @throws If the item cannot be read, or no trash on its device can be used --
 *   it is never copied, and never deleted.
 */
export async function trashFreedesktop(path: string, opts: FreedesktopOptions): Promise<Trashed> {
  const device = opts.device ?? lstatDevice;
  // the link, never what it points at: `lstat()` throws for a path that is not
  // there, which is the error a caller should see
  await lstat(path);
  // the parent's links resolved, so the walk up to the mount follows the real
  // directories and the path written down is one the item can go back to
  const parent = await realpath(dirname(path));
  const item = join(parent, basename(path));
  const dev = await device(item);
  // a file is on the device of the directory it is listed in; only the root of
  // a mount is not, and moving that is unmounting it
  if ((await device(parent)) !== dev) {
    throw new Error(__`it is the top of a mount`);
  }

  const home = join(opts.dataHome, 'Trash');
  if ((await device(await nearest(home))) === dev) {
    await mkdir(join(home, 'files'), { mode: 0o700, recursive: true });
    await mkdir(join(home, 'info'), { mode: 0o700, recursive: true });
    if ((await lstat(home)).isSymbolicLink() || !(await realDirs(home))) {
      throw new Error(__`its trash at ${home} holds a link where a directory should be`);
    }
    // the home trash records an absolute path: the spec allows a relative one
    // only from `$XDG_DATA_HOME`, and a file under it is the rare case
    return move(item, home, item, opts.now);
  }

  const uid = opts.uid ?? process.getuid?.();
  if (uid === undefined) {
    throw new Error(__`it is on another device, and there is no user id to name a trash there`);
  }
  const top = await mountOf(parent, dev, device);
  const trash = await topTrash(top, uid);
  if (trash === undefined) {
    throw new Error(__`it is on another device, whose trash at ${top} cannot be used`);
  }
  // relative to the top of the mount, which is what the spec asks of a trash
  // there: the mount can be somewhere else next time
  return move(item, trash, relative(top, item), opts.now);
}

/** `lstat()`'s device, as a string so that a 64-bit one survives. */
async function lstatDevice(path: string): Promise<string> {
  return String((await lstat(path, { bigint: true })).dev);
}

/**
 * The closest directory at or above `path` that exists: the home trash, before
 * anything has been trashed, is not there yet, and the device it will be on is
 * the device of what it will be made in.
 */
async function nearest(path: string): Promise<string> {
  let dir = path;
  for (;;) {
    try {
      await lstat(dir);
      return dir;
    } catch {
      const up = dirname(dir);
      if (up === dir) {
        return dir;
      }
      dir = up;
    }
  }
}

/**
 * The top of the mount `dir` is on: the highest directory above it on the same
 * device. Read by walking up rather than from `/proc/mounts`, which is Linux's
 * alone and lists a bind mount under a name the walk would never reach.
 */
async function mountOf(
  dir: string,
  dev: string,
  device: (path: string) => Promise<string>
): Promise<string> {
  let top = dir;
  for (;;) {
    const up = dirname(top);
    if (up === top || (await device(up)) !== dev) {
      return top;
    }
    top = up;
  }
}

/**
 * The sticky bit, written out because `fs.constants` does not export `S_ISVTX`:
 * `mode & constants.S_ISVTX` is `mode & undefined`, which is `0`, so every
 * `.Trash` failed it -- which is how the first run of the tests found it.
 */
const STICKY = 0o1000;

/**
 * The trash at the top of a mount the user may use, made if it has to be, or
 * nothing.
 *
 * The spec's two methods in its order. `$top/.Trash/$uid` where an administrator
 * made `.Trash`, which must be a real directory with the sticky bit -- a link or a
 * directory anyone can rename things out of is one somebody else controls, and
 * the spec says it must not be used. Then `$top/.Trash-$uid`, made here if it is
 * not there, which must be a real directory and the user's own.
 */
async function topTrash(top: string, uid: number): Promise<string | undefined> {
  if (await sharedUsable(top, uid)) {
    const own = await ownDir(join(top, '.Trash', String(uid)), uid);
    if (own) {
      return own;
    }
  }
  return ownDir(join(top, `.Trash-${uid}`), uid);
}

/**
 * Whether the administrator's `$top/.Trash` may hold the user's trash: a real
 * directory, with the sticky bit, made by someone {@link trusted}. Asked the same
 * way by a trash, which then makes `$uid` in it, and by a listing, which makes
 * nothing.
 */
async function sharedUsable(top: string, uid: number): Promise<boolean> {
  const info = await lstat(join(top, '.Trash')).catch(() => undefined);
  return (
    info?.isDirectory() === true &&
    (info.mode & STICKY) !== 0 &&
    (await trusted(top, info.uid, uid))
  );
}

/**
 * Whether a `.Trash` was made by someone the user can trust with what goes in it.
 * The sticky bit stops other users renaming what is inside, but never the
 * directory's owner -- so on a mount whose top anyone can write, a `.Trash`
 * another user made is one they can empty by renaming `$uid` out of it, and only
 * root's or the user's own is used. Where the top is not writable by everyone,
 * whoever made `.Trash` already had the say over the mount, and an owner that
 * reads as somebody else -- root squashed to `nobody` over NFS -- is accepted, as
 * the spec accepts it: there the shared `.Trash` is often the only place a user
 * can make a trash at all.
 */
async function trusted(top: string, owner: number, uid: number): Promise<boolean> {
  if (owner === 0 || owner === uid) {
    return true;
  }
  const info = await lstat(top).catch(() => undefined);
  return info !== undefined && (info.mode & 0o002) === 0;
}

/**
 * A trash directory that is the user's, with its `files/` and `info/`, made where
 * it is missing. Nothing for one that is a link, not a directory, someone else's,
 * or cannot be made -- a read-only mount, a directory the user cannot write.
 */
async function ownDir(dir: string, uid: number): Promise<string | undefined> {
  try {
    await mkdir(dir, { mode: 0o700 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
      return;
    }
  }
  if (!(await owned(dir, uid))) {
    return;
  }
  try {
    await mkdir(join(dir, 'files'), { mode: 0o700, recursive: true });
    await mkdir(join(dir, 'info'), { mode: 0o700, recursive: true });
  } catch {
    return;
  }
  return (await realDirs(dir)) ? dir : undefined;
}

/** Whether a directory is one, rather than a link to one, and the user's own. */
async function owned(dir: string, uid: number): Promise<boolean> {
  const info = await lstat(dir).catch(() => undefined);
  return info?.isDirectory() === true && info.uid === uid;
}

/**
 * Whether a trash's `files/` and `info/` are directories rather than links to
 * one: `mkdir()` and `rename()` follow a link in the middle of a path, so a
 * `files` that points somewhere else -- somewhere a cleaner empties -- would take
 * the item there and report it trashed.
 */
async function realDirs(trash: string): Promise<boolean> {
  for (const sub of ['files', 'info']) {
    const info = await lstat(join(trash, sub)).catch(() => undefined);
    if (!info?.isDirectory()) {
      return false;
    }
  }
  return true;
}

/**
 * Reserves a name in a trash, writes the `.trashinfo`, then moves the item in.
 *
 * The info file is made first, exclusively, because that is what reserves the
 * name: the spec has two programs trashing at once agree through it. A name whose
 * `files/` entry is taken anyway -- left behind by a program that died between
 * the two steps -- is skipped like one whose info file is.
 */
async function move(
  item: string,
  trash: string,
  recorded: string,
  now = new Date()
): Promise<Trashed> {
  const name = basename(item);
  const body = `[Trash Info]\nPath=${encodePath(recorded)}\nDeletionDate=${deletionDate(now)}\n`;
  for (let n = 1; ; n++) {
    const candidate = trashName(name, n);
    const info = join(trash, 'info', `${candidate}.trashinfo`);
    const to = join(trash, 'files', candidate);
    let handle;
    try {
      handle = await open(info, 'wx', 0o600);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
        continue;
      }
      throw err;
    }
    try {
      await handle.writeFile(body);
    } finally {
      await handle.close();
    }
    try {
      if (await exists(to)) {
        // not ours to remove, and not ours to write over: the next name
        await unlink(info);
        continue;
      }
      await rename(item, to);
    } catch (err) {
      await unlink(info).catch(() => {});
      throw err;
    }
    return { info, path: to };
  }
}

/**
 * The name an item takes in a trash: its own, then `name.2.ext`, `name.3.ext`.
 * The number goes before the extension so the copy still opens with what the
 * original did, and a dot file -- whose dot is not an extension -- gets it at the
 * end.
 *
 * @param name - The item's own name.
 * @param n - Which try this is, from 1.
 * @returns The name.
 */
export function trashName(name: string, n: number): string {
  if (n === 1) {
    return name;
  }
  const ext = extname(name);
  return `${name.slice(0, name.length - ext.length)}.${n}${ext}`;
}

/**
 * A path as a `.trashinfo` writes it: escaped as in a URL (RFC 2396), so a
 * newline in a name cannot end the line and a `%` cannot be read as an escape.
 * Each segment is escaped and the separators kept, which is what
 * `encodeURIComponent()` does with its unreserved set -- the RFC's exactly.
 *
 * @param path - Absolute, or relative to the top of a mount.
 * @returns The value of `Path=`.
 */
export function encodePath(path: string): string {
  return path.split(sep).map(encodeURIComponent).join('/');
}

/**
 * When, as a `.trashinfo` writes it: `YYYY-MM-DDThh:mm:ss`, in local time and
 * with no zone, which is the spec's own format and what every file manager reads.
 *
 * @param date - The moment.
 * @returns The value of `DeletionDate=`.
 */
export function deletionDate(date: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return (
    `${String(date.getFullYear()).padStart(4, '0')}-${two(date.getMonth() + 1)}-` +
    `${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}:` +
    `${two(date.getSeconds())}`
  );
}

/** What {@link listFreedesktop} is told: the parts of the environment it reads. */
export interface ListOptions {
  /** `$XDG_DATA_HOME`, already read, where the home trash lives. Absolute. */
  readonly dataHome: string;
  /**
   * The tops of the mounts to look for a trash at. Read from `/proc/self/mounts`
   * by default; a test replaces it, since it cannot mount anything.
   */
  readonly mounts?: () => Promise<string[]>;
  /** The user's id, which names a trash at the top of a mount. `process.getuid()` by default. */
  readonly uid?: number;
}

/**
 * Everything in the user's freedesktop trashes: the home trash, and the trash at
 * the top of every mount that has one the user may use.
 *
 * Nothing is made, a trash that is not there is simply not read, and the checks
 * are the ones `trashFreedesktop()` makes before it uses a trash -- a link where
 * a directory should be, a shared `.Trash` without the sticky bit or made by
 * someone the user cannot trust, a `.Trash-$uid` that is not theirs -- so a trash
 * this would not put an item in is not one it reads either. An entry in `info/`
 * with no item in `files/`, or whose `Path=` cannot be read, is left out, as the
 * spec says: the item is what is in the trash, and the record only describes it.
 *
 * @param opts - The environment.
 * @returns Newest first.
 */
export async function listFreedesktop(opts: ListOptions): Promise<TrashItem[]> {
  const trashes: { base: string; dir: string }[] = [];
  const home = join(opts.dataHome, 'Trash');
  const homeInfo = await lstat(home).catch(() => undefined);
  if (homeInfo?.isDirectory() && (await realDirs(home))) {
    // a relative `Path=` in the home trash is relative to `$XDG_DATA_HOME`
    trashes.push({ base: opts.dataHome, dir: home });
  }
  const uid = opts.uid ?? process.getuid?.();
  if (uid !== undefined) {
    const tops = await (opts.mounts ?? procMounts)();
    const found = await Promise.all(
      tops.map(async (top) => {
        const dirs: { base: string; dir: string }[] = [];
        const own = join(top, '.Trash', String(uid));
        if ((await sharedUsable(top, uid)) && (await existing(own, uid))) {
          dirs.push({ base: top, dir: own });
        }
        const mine = join(top, `.Trash-${uid}`);
        if (await existing(mine, uid)) {
          dirs.push({ base: top, dir: mine });
        }
        return dirs;
      })
    );
    trashes.push(...found.flat());
  }
  // one trash reached by two paths -- a bind mount, or a mount under the home
  // trash's own -- is read once
  const seen = new Set<string>();
  const items: TrashItem[] = [];
  for (const trash of trashes) {
    const { dev, ino } = await lstat(trash.dir, { bigint: true });
    if (seen.has(`${dev}:${ino}`)) {
      continue;
    }
    seen.add(`${dev}:${ino}`);
    items.push(...(await readTrash(trash.dir, trash.base)));
  }
  return items.sort(newestFirst);
}

/** A trash at the top of a mount that is there already, and the user's. */
async function existing(dir: string, uid: number): Promise<boolean> {
  return (await owned(dir, uid)) && (await realDirs(dir));
}

/**
 * Newest first, an item whose record gives no date last, and the path between
 * two that tie, so that the order is the same on every call.
 */
export function newestFirst(a: TrashItem, b: TrashItem): number {
  const at = a.deleted?.getTime() ?? -Infinity;
  const bt = b.deleted?.getTime() ?? -Infinity;
  if (at !== bt) {
    return at < bt ? 1 : -1;
  }
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/** The items in one trash. */
async function readTrash(dir: string, base: string): Promise<TrashItem[]> {
  const items: TrashItem[] = [];
  for (const file of await readdir(join(dir, 'info'))) {
    const name = file.endsWith('.trashinfo') ? file.slice(0, -'.trashinfo'.length) : '';
    if (name === '') {
      continue;
    }
    const path = join(dir, 'files', name);
    if (!(await exists(path))) {
      continue;
    }
    let text: string;
    try {
      text = await readFile(join(dir, 'info', file), 'utf8');
    } catch (err) {
      // restored or emptied between the listing and the read
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        continue;
      }
      throw err;
    }
    const record = parseTrashInfo(text);
    if (record === undefined) {
      continue;
    }
    items.push({
      deleted: record.deleted,
      original: isAbsolute(record.path) ? record.path : join(base, record.path),
      path,
    });
  }
  return items;
}

/**
 * A `.trashinfo`, read: its `Path=`, URL-decoded, and its `DeletionDate=`.
 *
 * Only the keys in the `[Trash Info]` group are read, the first of each, and a
 * key in another group is not this one. A record whose `Path=` is missing or
 * holds an escape that does not decode is nothing, since there is nowhere to put
 * the item back; one whose date is missing or unreadable keeps its path and has
 * no date.
 *
 * @param text - The file's contents.
 * @returns The path as recorded -- absolute, or relative to the directory the
 *   trash is in -- and when, or nothing.
 */
export function parseTrashInfo(text: string): { deleted?: Date; path: string } | undefined {
  let group = '';
  let path: string | undefined;
  let date: string | undefined;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (line.startsWith('[')) {
      group = line;
      continue;
    }
    if (group !== '[Trash Info]') {
      continue;
    }
    if (path === undefined && line.startsWith('Path=')) {
      path = line.slice('Path='.length);
    } else if (date === undefined && line.startsWith('DeletionDate=')) {
      date = line.slice('DeletionDate='.length);
    }
  }
  if (path === undefined || path === '') {
    return;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return;
  }
  const deleted = date === undefined ? undefined : readDeletionDate(date);
  return deleted === undefined ? { path: decoded } : { deleted, path: decoded };
}

/**
 * `DeletionDate=` read back: `YYYY-MM-DDThh:mm:ss`, in local time, which is what
 * {@link deletionDate} writes. Anything after the seconds -- a fraction, a zone
 * some program added -- is not read. A day the calendar does not have is
 * nothing rather than the day `Date` would roll it over to.
 *
 * Built with `setFullYear()` rather than `new Date(y, ...)`, which maps a year of
 * 0 to 99 onto 1900 to 1999.
 */
export function readDeletionDate(text: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(text);
  if (!m) {
    return;
  }
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) {
    return;
  }
  const date = new Date(0);
  date.setFullYear(y, mo - 1, d);
  date.setHours(h, mi, s, 0);
  return date.getMonth() === mo - 1 && date.getDate() === d ? date : undefined;
}

/**
 * File systems that no user keeps a trash on: the kernel's own views and the
 * automounter, whose top a `lstat()` would mount.
 */
const PSEUDO = new Set([
  'autofs',
  'binfmt_misc',
  'bpf',
  'cgroup',
  'cgroup2',
  'configfs',
  'debugfs',
  'devpts',
  'devtmpfs',
  'efivarfs',
  'fusectl',
  'hugetlbfs',
  'mqueue',
  'nsfs',
  'proc',
  'pstore',
  'rpc_pipefs',
  'securityfs',
  'selinuxfs',
  'sysfs',
  'tracefs',
]);

/**
 * File systems a listing does not look for a trash on, because their top is
 * on another machine: a `lstat()` of a hard-mounted share whose server has gone
 * waits for it to come back -- for ever, by default -- and one such mount would
 * keep `listTrash()` from ever answering, for a trash the user almost never
 * has there. The types are the ones `/proc/self/mounts` reports for NFS, SMB
 * and the other network and cluster file systems, and for the FUSE clients of
 * the same -- `fuse.<name>`, as the kernel spells a FUSE mount's subtype.
 *
 * Only the listing skips them. `trashFreedesktop()` still uses a share's own
 * trash for an item on it, since asking to trash that item is the share being
 * there, and an item listed nowhere can still be restored with the paths
 * `trash()` handed back.
 */
const NETWORK = new Set([
  'afs',
  'ceph',
  'cifs',
  'coda',
  'davfs',
  'fuse.davfs2',
  'fuse.gcsfuse',
  'fuse.glusterfs',
  'fuse.rclone',
  'fuse.s3fs',
  'fuse.sshfs',
  'glusterfs',
  'gpfs',
  'lustre',
  'ncpfs',
  'nfs',
  'nfs4',
  'smb3',
  'smbfs',
]);

/**
 * The tops of the mounts, from `/proc/self/mounts`. Nothing where there is no
 * such file -- a BSD without `procfs` -- in which case only the home trash is
 * read: the walk up from an item that `trashFreedesktop()` uses finds one mount,
 * and there is no portable way to ask for all of them.
 */
async function procMounts(): Promise<string[]> {
  let text: string;
  try {
    text = await readFile('/proc/self/mounts', 'utf8');
  } catch {
    return [];
  }
  return mountTops(text);
}

/**
 * The tops of the mounts a listing looks for a trash at, read from the text of
 * `/proc/self/mounts`: every mount point once, less the kernel's own file
 * systems ({@link PSEUDO}) and the network ones ({@link NETWORK}).
 *
 * @param text - One mount a line: the source, the mount point, the type, and
 *   more, separated by spaces.
 * @returns The mount points, in the order they were listed.
 */
export function mountTops(text: string): string[] {
  const tops = new Set<string>();
  for (const line of text.split('\n')) {
    const [, at, type] = line.split(' ');
    if (at && type && !PSEUDO.has(type) && !NETWORK.has(type)) {
      // the kernel escapes a space, a tab, a newline and a backslash as three
      // octal digits
      tops.add(at.replace(/\\([0-7]{3})/g, (_, o: string) => String.fromCharCode(parseInt(o, 8))));
    }
  }
  return [...tops];
}

/**
 * Moves an item out of a freedesktop trash to where it came from, then removes
 * its `.trashinfo`.
 *
 * The item has to be in a trash's `files/` with its record beside it in `info/`,
 * which is what tells a trashed item from any other path. The record goes after
 * the move, never before: a move that fails leaves both, and the trash as it was.
 * A record that will not go once the item has moved is left -- an orphan the spec
 * says to ignore -- rather than reporting a failure for a restore that happened.
 *
 * @param path - Where the item is, in a trash's `files/`. Absolute.
 * @param original - Where it goes. Absolute.
 * @throws If it is not in a trash, or something is at `original` (`code` is
 *   `EEXIST`), or the move fails. The item stays in the trash.
 */
export async function restoreFreedesktop(path: string, original: string): Promise<void> {
  const files = dirname(path);
  const info = join(dirname(files), 'info', `${basename(path)}.trashinfo`);
  if (basename(files) !== 'files' || !(await exists(info))) {
    throw new Error(__`the trash has no record of it`);
  }
  await moveBack(path, original);
  await unlink(info).catch(() => {});
}
