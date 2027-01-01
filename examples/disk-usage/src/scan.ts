/**
 * The scan, and the tree it builds: every name under the root with what it
 * counts for, directories largest first.
 *
 * A tree is never changed once built. A delete makes a new one that shares every
 * subtree it did not touch, so the tree list keeps the rows it already drew for
 * them and the map is laid out again from the new root -- and a scan that is
 * thrown away half done has changed nothing anybody can see.
 */

import { type Category, CATEGORIES, categoryOf, type Disk, isWithin, type Kind } from './disk.ts';
import { basename, join, relative, sep } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { getHeapStatistics } from 'node:v8';

/** One name under the root, as the scan found it. */
export interface DiskNode {
  /**
   * For a directory that is another one in the tree under a second path: where it
   * was scanned and counted. Its contents are not listed here again.
   */
  readonly also?: string;
  /**
   * What it counts for, in bytes: a file's length, a directory's total. A link
   * counts nothing, nor does a second name of a hard-linked file, whose length is
   * already counted where the first name is.
   */
  readonly bytes: number;
  /** The kind the map colours it by: a file's own, a directory's largest by bytes. */
  readonly category: Category;
  /** A directory's contents, largest first. Absent for anything that is not a directory. */
  readonly children?: readonly DiskNode[];
  /** Regular files at or under it: `1` for a file. */
  readonly files: number;
  readonly kind: Kind;
  /** For a file with more than one name: the key every name shares, `dev:ino`. */
  readonly link?: string;
  /** A directory's bytes by category, in {@link CATEGORIES} order. */
  readonly mix?: readonly number[];
  readonly name: string;
  /** Why it is not all there: a directory on another file system, or one that could not be read. */
  readonly note?: string;
  /** Absolute: the directory it was listed in, joined with its name. */
  readonly path: string;
  /** A file's own length, counted here or not. `0` for anything else. */
  readonly size: number;
}

/** What a scan found. */
export interface Scan {
  /** How many names could not be read. */
  readonly errors: number;
  /**
   * Every file with more than one name that the scan found more than once, by
   * `dev:ino`, its paths in byte order. The first is the one that counts.
   */
  readonly links: ReadonlyMap<string, readonly string[]>;
  readonly root: DiskNode;
}

/** How far a scan has got, which it writes as it goes and the app reads on a timer. */
export interface Progress {
  /** Bytes counted so far, each hard-linked file once. */
  bytes: number;
  dirs: number;
  errors: number;
  files: number;
  /** The directory it read last. */
  where: string;
}

/** A progress with nothing counted yet. */
export function startProgress(): Progress {
  return { bytes: 0, dirs: 0, errors: 0, files: 0, where: '' };
}

/** What {@link scanDisk} is told. */
export interface ScanOptions {
  /**
   * Whether the heap has no room for more of the tree, asked every few thousand
   * names. Defaults to {@link heapIsFull}.
   */
  readonly full?: () => boolean;
  /**
   * How many reads may be in flight at once. A scan is a few million `lstat`s, and
   * one at a time is the time of all of them added up; the disk and the thread
   * pool take many at once, and past a few dozen nothing gets faster.
   */
  readonly parallel?: number;
  /** Written as the scan goes. */
  readonly progress?: Progress;
  /** Ends the scan, which then rejects with the signal's reason. */
  readonly signal?: AbortSignal;
}

/** A path, from the directory it is in and its name. `join()` would normalize every one again. */
function pathIn(dir: string, name: string): string {
  return dir.endsWith(sep) ? dir + name : dir + sep + name;
}

/**
 * A file with one name, which is nearly everything on a disk, in the least that
 * says it: the rest is worked out when it is read. A whole disk is millions of
 * these, and what each one holds is what decides whether they fit in the heap.
 */
class FileNode implements DiskNode {
  readonly bytes: number;
  /** The path of the directory it is in: one string, shared by everything there. */
  readonly #dir: string;
  readonly name: string;

  constructor(dir: string, name: string, bytes: number) {
    this.#dir = dir;
    this.name = name;
    this.bytes = bytes;
  }

  get category(): Category {
    return categoryOf(this.name);
  }

  get files(): number {
    return 1;
  }

  get kind(): Kind {
    return 'file';
  }

  get path(): string {
    return pathIn(this.#dir, this.name);
  }

  get size(): number {
    return this.bytes;
  }
}

/** A node the scan is still filling in, and the same object once it has: there is no second copy. */
type Filling = { -readonly [K in keyof DiskNode]: DiskNode[K] };

/** How full the heap may get before a scan gives up: what is left is for adding the tree up. */
const HEAP_SHARE = 0.85;

/**
 * What V8 counts in the limit it reports for new objects, which a tree that stays
 * cannot have: 96 MB on a 64-bit Node, measured at every limit from 60 MB to 4 GB.
 */
const YOUNG_BYTES = 96 * 1024 * 1024;

/** How many names are read between two looks at the heap. */
const HEAP_EVERY = 4096;

/** How long the tree is added up for before the screen gets a turn. */
const SLICE_MS = 12;

/**
 * Whether the JavaScript heap is nearly at its limit. Going past it is not an
 * error anything can catch: V8 aborts the process where it stands, and the
 * terminal is left on the alternate screen with the mouse reporting.
 *
 * @returns Whether it is.
 */
function heapIsFull(): boolean {
  const { heap_size_limit: limit, used_heap_size: used } = getHeapStatistics();
  return used > (limit - YOUNG_BYTES) * HEAP_SHARE;
}

/** The error code on a file system error, or its message where it has none. */
function codeOf(err: unknown): string {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return typeof code === 'string' ? code : err instanceof Error ? err.message : String(err);
}

/**
 * Reads everything under the disk's root.
 *
 * Asynchronous all the way down, with the reads in flight bounded, so the app
 * draws and takes keys while it runs. A link is listed and never followed, so a
 * link to `/` or a loop of them costs one `lstat`. A directory on another device
 * than the root is listed and not entered, the way `du -x` reads one, so scanning
 * `/` on Linux does not wander into `/proc`, whose `kcore` claims to be 128 TB. A
 * directory that is one already found, under a second path, is listed and not
 * entered either. A name that vanished between the listing and its `lstat` is left
 * out; one that could not be read is kept, with the reason as its note.
 *
 * A fixed number of readers share one queue of directories, and a directory's
 * names are read before the next is listed, so what is waiting is a list of
 * directories rather than a promise for every name on the disk.
 *
 * @param disk - The disk, and the root to scan.
 * @param opts - The progress to write, a signal to stop it, and how many reads at once.
 * @returns What it found.
 * @throws If the tree is too big for the heap, before the heap runs out.
 */
export async function scanDisk(disk: Disk, opts: ScanOptions = {}): Promise<Scan> {
  const { full = heapIsFull, parallel = 48, signal } = opts;
  const progress = opts.progress ?? startProgress();
  /** Every name of each hard-linked file found so far, with the node each is. */
  const linked = new Map<string, { node: Filling; path: string }[]>();
  /** Where each directory was first found, by `dev:ino`. */
  const entered = new Map<string, string>();

  signal?.throwIfAborted();
  const rootInfo = await disk.stat(disk.root);
  const top: Filling = {
    bytes: rootInfo.size,
    category: categoryOf(basename(disk.root)),
    files: rootInfo.kind === 'file' ? 1 : 0,
    kind: rootInfo.kind,
    name: basename(disk.root) || disk.root,
    path: disk.root,
    size: rootInfo.size,
  };
  if (rootInfo.kind === 'file') {
    progress.files++;
    progress.bytes += rootInfo.size;
  }

  /**
   * Every directory to read, in the order found, so nearest the root first: the
   * ones from `next` on are still to be listed. Nothing is taken off the front,
   * which on a long array costs its whole length each time, and the order is what
   * adds the tree up afterwards.
   */
  const dirs: Filling[] = [];
  let next = 0;
  /** Directories listed whose names are not all read yet. */
  const open: { children: DiskNode[]; dir: string; names: string[] }[] = [];
  /** Readers with nothing to do until another finds something. */
  let idle: (() => void)[] = [];
  let busy = 0;
  let reads = 0;
  /** Set once a reader has failed: what the others still have in flight starts nothing more. */
  let stopped = false;

  const wake = (): void => {
    const waiting = idle;
    idle = [];
    for (const resolve of waiting) {
      resolve();
    }
  };

  const enter = (node: Filling, key: string): void => {
    entered.set(key, node.path);
    dirs.push(node);
  };

  const list = async (node: Filling): Promise<void> => {
    const children: DiskNode[] = [];
    node.children = children;
    progress.dirs++;
    progress.where = node.path;
    try {
      const names = await disk.list(node.path);
      if (names.length > 0) {
        open.push({ children, dir: node.path, names });
      }
    } catch (err) {
      node.note = `Could not be read: ${codeOf(err)}`;
      progress.errors++;
    }
  };

  const read = async (children: DiskNode[], dir: string, name: string): Promise<void> => {
    const path = pathIn(dir, name);
    let info;
    try {
      info = await disk.stat(path);
    } catch (err) {
      // gone between the listing and now: nothing to count
      if (!signal?.aborted && codeOf(err) !== 'ENOENT') {
        const note = `Could not be read: ${codeOf(err)}`;
        children.push({ ...nothing('other', name, path), note });
        progress.errors++;
      }
      return;
    }
    // a scan thrown away while this was on its way writes nothing more
    signal?.throwIfAborted();
    const key = `${info.dev}:${info.ino}`;
    if (info.kind === 'file' && info.nlink <= 1) {
      progress.files++;
      progress.bytes += info.size;
      children.push(new FileNode(dir, name, info.size));
      return;
    }
    const node: Filling = nothing(info.kind, name, path);
    children.push(node);
    if (info.kind === 'file') {
      progress.files++;
      node.files = 1;
      node.size = info.size;
      const names = linked.get(key);
      if (names === undefined) {
        linked.set(key, [{ node, path }]);
        progress.bytes += info.size;
      } else {
        names.push({ node, path });
      }
    } else if (info.kind === 'directory') {
      const first = entered.get(key);
      if (info.dev !== rootInfo.dev) {
        node.children = [];
        node.note = 'On another file system, so not scanned';
      } else if (first !== undefined) {
        // one directory with two paths, which a file system is not supposed to
        // have and macOS does: `/Users` is `/System/Volumes/Data/Users` too
        node.also = first;
        node.children = [];
      } else {
        enter(node, key);
      }
    }
  };

  const reader = async (): Promise<void> => {
    for (;;) {
      // a read not yet made when the scan was thrown away is never made
      signal?.throwIfAborted();
      if (stopped) {
        return;
      }
      if (++reads % HEAP_EVERY === 0 && full()) {
        throw new Error(
          `too many files to hold in memory (${progress.files.toLocaleString('en-US')} so far). ` +
            'Scan a smaller directory, or give Node more memory with NODE_OPTIONS=--max-old-space-size=16384'
        );
      }
      const at = open.at(-1);
      if (at === undefined && next === dirs.length) {
        if (busy === 0) {
          wake();
          return;
        }
        await new Promise<void>((resolve) => idle.push(resolve));
        continue;
      }
      busy++;
      try {
        if (at === undefined) {
          await list(dirs[next++] as Filling);
        } else {
          const name = at.names.pop() as string;
          if (at.names.length === 0) {
            open.splice(open.indexOf(at), 1);
          }
          await read(at.children, at.dir, name);
        }
      } finally {
        busy--;
      }
      wake();
    }
  };

  if (rootInfo.kind === 'directory') {
    enter(top, `${rootInfo.dev}:${rootInfo.ino}`);
    try {
      await Promise.all(Array.from({ length: parallel }, reader));
    } catch (err) {
      stopped = true;
      wake();
      throw err;
    }
  }
  signal?.throwIfAborted();

  // the name that counts is the first in byte order rather than the first a
  // scan happened to reach, so two scans of one tree say the same thing
  const links = new Map<string, readonly string[]>();
  for (const [key, names] of linked) {
    names.sort((a, b) => byteOrder(a.path, b.path));
    const { node } = names[0] as { node: Filling };
    node.bytes = node.size;
    if (names.length > 1) {
      for (const name of names) {
        name.node.link = key;
      }
      links.set(
        key,
        names.map((name) => name.path)
      );
    }
  }

  // a directory is found after the one it is in, so from the last back every one
  // is added up before the one above it. In slices, since a few million names
  // sorted in one go is a screen that takes no keys for seconds
  let since = performance.now();
  for (let i = dirs.length - 1; i >= 0; i--) {
    const node = dirs[i] as Filling;
    Object.assign(node, totals(node.children ?? []));
    if (performance.now() - since > SLICE_MS) {
      await nextTurn();
      signal?.throwIfAborted();
      since = performance.now();
    }
  }

  return { errors: progress.errors, links, root: top };
}

/** A node that counts for nothing yet. Every key is here, so that all of them have one shape. */
function nothing(kind: Kind, name: string, path: string): Filling {
  return {
    also: undefined,
    bytes: 0,
    category: categoryOf(name),
    children: undefined,
    files: 0,
    kind,
    link: undefined,
    mix: undefined,
    name,
    note: undefined,
    path,
    size: 0,
  };
}

/** Compares two strings by code unit, which no locale moves. */
function byteOrder(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Largest first, then the most files, then by name, so the order is total. */
function bySize(a: DiskNode, b: DiskNode): number {
  return b.bytes - a.bytes || b.files - a.files || byteOrder(a.name, b.name);
}

/**
 * What a directory counts for, from its contents: the totals added up and the
 * contents sorted.
 *
 * @param children - Its contents, in any order.
 * @returns The parts of its node that its contents decide.
 */
function totals(
  children: readonly DiskNode[]
): Required<Pick<DiskNode, 'bytes' | 'category' | 'children' | 'files' | 'mix'>> {
  const mix = CATEGORIES.map(() => 0);
  let bytes = 0;
  let files = 0;
  for (const child of children) {
    bytes += child.bytes;
    files += child.files;
    if (child.mix === undefined) {
      mix[CATEGORIES.indexOf(child.category)] += child.bytes;
    } else {
      for (const [i, n] of child.mix.entries()) {
        mix[i] += n;
      }
    }
  }
  let most = CATEGORIES.length - 1;
  for (const [i, n] of mix.entries()) {
    if (n > (mix[most] as number)) {
      most = i;
    }
  }
  return {
    bytes,
    category: CATEGORIES[most] as Category,
    children: children.toSorted(bySize),
    files,
    mix,
  };
}

/** The names from the root down to `path`, or `undefined` for a path not under it. */
function stepsTo(root: DiskNode, path: string): string[] | undefined {
  if (!isWithin(path, root.path)) {
    return undefined;
  }
  const rel = relative(root.path, path);
  return rel === '' ? [] : rel.split(sep);
}

/**
 * Finds a node by its path.
 *
 * @param root - The tree.
 * @param path - Absolute.
 * @returns The node, or `undefined` where nothing in the tree has that path.
 */
export function findNode(root: DiskNode, path: string): DiskNode | undefined {
  const steps = stepsTo(root, path);
  if (steps === undefined) {
    return undefined;
  }
  let node: DiskNode | undefined = root;
  for (const name of steps) {
    node = node?.children?.find((child) => child.name === name);
  }
  return node;
}

/**
 * The nodes from the root down to a path, the root first and the node last.
 *
 * @param root - The tree.
 * @param path - Absolute.
 * @returns The chain, or as much of it as exists.
 */
export function chainTo(root: DiskNode, path: string): DiskNode[] {
  const steps = stepsTo(root, path);
  if (steps === undefined) {
    return [];
  }
  const chain = [root];
  let node: DiskNode | undefined = root;
  for (const name of steps) {
    node = node.children?.find((child) => child.name === name);
    if (node === undefined) {
      break;
    }
    chain.push(node);
  }
  return chain;
}

/**
 * The tree with one node changed or removed, and every directory above it added
 * up and sorted again. Everything not above it is the same object it was.
 *
 * @param node - The tree.
 * @param steps - The names down to the node.
 * @param change - The node's replacement, or `undefined` to remove it.
 * @returns The new tree, or the same one where nothing had that path.
 */
function rebuild(
  node: DiskNode,
  steps: readonly string[],
  change: (node: DiskNode) => DiskNode | undefined
): DiskNode | undefined {
  if (steps.length === 0) {
    return change(node);
  }
  const children = node.children ?? [];
  const at = children.findIndex((child) => child.name === steps[0]);
  if (at === -1) {
    return node;
  }
  const was = children[at] as DiskNode;
  const now = rebuild(was, steps.slice(1), change);
  if (now === was) {
    return node;
  }
  const next = now === undefined ? children.toSpliced(at, 1) : children.with(at, now);
  return { ...node, ...totals(next) };
}

/**
 * The scan after `path` was deleted: the node gone, every directory above it
 * smaller by what it counted for, and a hard-linked file that was counted under
 * it counted at its next name instead, since deleting one name of a file frees
 * nothing while another remains.
 *
 * @param scan - What the scan found.
 * @param path - What was deleted. The root itself is never removed.
 * @returns The new scan, or the same one where nothing had that path.
 */
export function removePath(scan: Scan, path: string): Scan {
  const steps = stepsTo(scan.root, path);
  if (steps === undefined || steps.length === 0) {
    return scan;
  }
  let root = rebuild(scan.root, steps, () => undefined) as DiskNode;
  if (root === scan.root) {
    return scan;
  }
  const links = new Map(scan.links);
  for (const [key, paths] of scan.links) {
    const kept = paths.filter((p) => !isWithin(p, path));
    if (kept.length === paths.length) {
      continue;
    }
    if (kept.length === 0) {
      links.delete(key);
      continue;
    }
    links.set(key, kept);
    const next = kept[0] as string;
    if (next !== paths[0]) {
      const at = stepsTo(root, next);
      if (at !== undefined) {
        root = rebuild(root, at, (node) => ({ ...node, bytes: node.size })) as DiskNode;
      }
    }
  }
  return { errors: scan.errors, links, root };
}

/**
 * The path a node is shown as: under the root, with the root's own name first,
 * so `/home/me/work/src/a.ts` scanned from `/home/me/work` is `work/src/a.ts`.
 *
 * @param root - The root.
 * @param path - Absolute.
 * @returns The path to show.
 */
export function shownPath(root: DiskNode, path: string): string {
  const rel = relative(root.path, path);
  return rel === '' ? root.name : join(root.name, rel);
}

/**
 * A directory at or under a node that was counted somewhere else in the tree.
 * Deleting the node would delete what is there, for a size that does not say so.
 *
 * @param node - The node.
 * @returns The first one found, or `undefined` where there is none.
 */
export function countedElsewhere(node: DiskNode): DiskNode | undefined {
  const waiting = [node];
  for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
    if (at.also !== undefined) {
      return at;
    }
    for (const child of at.children ?? []) {
      if (child.children !== undefined) {
        waiting.push(child);
      }
    }
  }
  return undefined;
}
