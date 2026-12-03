import { posix } from 'node:path';

/** A name in a directory: a directory, or a file with a size and perhaps what is in it. */
export type Node =
  | { readonly kind: 'directory'; readonly children: Map<string, Node> }
  | { readonly kind: 'file'; readonly size: number; readonly data: Uint8Array | undefined };

/** What a file is given: its text or bytes, or only a size, for a file nobody reads. */
export type Content = string | Uint8Array | number;

/** An error the way `node:fs` throws one, which is what the apps look at. */
function fsError(code: string, path: string, message = code): Error & { code: string } {
  return Object.assign(new Error(`${code}: ${message}, ${path}`), { code });
}

/**
 * A file system in memory, over absolute POSIX paths.
 *
 * The recordings of the file manager and the disk usage visualizer run over this
 * rather than over a directory on disk, for two reasons that are each enough. What
 * they draw is a path -- the header of the one and the root of the other print the
 * whole of it -- and a directory made under the temp directory has a path that is
 * this machine's. And the visualizer is about sizes, which on a real disk means
 * writing gigabytes to draw a screen, and here is a number.
 *
 * Both apps reach the disk through a context that a test replaces, which is what
 * this is put behind. Paths are POSIX ones and not `node:path`'s, so what a
 * recording prints is the same on every platform the suite runs on.
 */
export class MemoryFs {
  readonly root: Node = { children: new Map(), kind: 'directory' };

  /**
   * @param files - Absolute paths and what is in them. A directory is made by a
   *   path under it, and an empty one by a path ending in `/`.
   */
  constructor(files: Readonly<Record<string, Content>>) {
    for (const [path, content] of Object.entries(files)) {
      if (path.endsWith('/')) {
        this.mkdir(path);
      } else {
        this.write(path, content);
      }
    }
  }

  /** Makes a directory and every one above it. */
  mkdir(path: string): Node & { kind: 'directory' } {
    let node: Node = this.root;
    for (const part of posix.normalize(path).split('/').filter(Boolean)) {
      if (node.kind !== 'directory') {
        throw fsError('ENOTDIR', path);
      }
      let next = node.children.get(part);
      if (next === undefined) {
        next = { children: new Map(), kind: 'directory' };
        node.children.set(part, next);
      }
      node = next;
    }
    if (node.kind !== 'directory') {
      throw fsError('ENOTDIR', path);
    }
    return node;
  }

  /** Writes a file, making the directories above it. */
  write(path: string, content: Content): void {
    const data =
      typeof content === 'number'
        ? undefined
        : typeof content === 'string'
          ? new TextEncoder().encode(content)
          : content;
    const size = typeof content === 'number' ? content : (data?.length ?? 0);
    this.mkdir(posix.dirname(path)).children.set(posix.basename(path), {
      data,
      kind: 'file',
      size,
    });
  }

  /** What is at `path`, or `undefined`. */
  get(path: string): Node | undefined {
    let node: Node | undefined = this.root;
    for (const part of posix.normalize(path).split('/').filter(Boolean)) {
      node = node.kind === 'directory' ? node.children.get(part) : undefined;
      if (node === undefined) {
        return undefined;
      }
    }
    return node;
  }

  /** The directory at `path`. @throws ENOENT or ENOTDIR. */
  directory(path: string): Node & { kind: 'directory' } {
    const node = this.get(path);
    if (node === undefined) {
      throw fsError('ENOENT', path, 'no such file or directory');
    }
    if (node.kind !== 'directory') {
      throw fsError('ENOTDIR', path, 'not a directory');
    }
    return node;
  }

  /** The names in a directory. */
  names(path: string): string[] {
    return [...this.directory(path).children.keys()];
  }

  /** What a file holds, from the start. */
  read(path: string, limit: number): Uint8Array {
    const node = this.get(path);
    if (node === undefined) {
      throw fsError('ENOENT', path, 'no such file or directory');
    }
    if (node.kind !== 'file') {
      throw fsError('EISDIR', path, 'is a directory');
    }
    return (node.data ?? new Uint8Array()).subarray(0, limit);
  }

  /** Whether something has the path. */
  taken(path: string): boolean {
    return this.get(path) !== undefined;
  }

  /** A deep copy of a node. */
  #clone(node: Node): Node {
    return node.kind === 'file'
      ? { ...node }
      : {
          children: new Map([...node.children].map(([name, child]) => [name, this.#clone(child)])),
          kind: 'directory',
        };
  }

  /** Copies to a path nothing has. */
  copy(from: string, to: string): void {
    const node = this.get(from);
    if (node === undefined) {
      throw fsError('ENOENT', from, 'no such file or directory');
    }
    if (this.taken(to)) {
      throw fsError('EEXIST', to, 'file already exists');
    }
    this.mkdir(posix.dirname(to)).children.set(posix.basename(to), this.#clone(node));
  }

  /** Moves to a path nothing has. */
  move(from: string, to: string): void {
    const node = this.get(from);
    if (node === undefined) {
      throw fsError('ENOENT', from, 'no such file or directory');
    }
    if (this.taken(to)) {
      throw fsError('EEXIST', to, 'file already exists');
    }
    this.mkdir(posix.dirname(to)).children.set(posix.basename(to), node);
    this.directory(posix.dirname(from)).children.delete(posix.basename(from));
  }

  /** Removes a file or a directory and what is in it. */
  remove(path: string): void {
    if (!this.taken(path)) {
      throw fsError('ENOENT', path, 'no such file or directory');
    }
    this.directory(posix.dirname(path)).children.delete(posix.basename(path));
  }

  /** Moves to the trash directory, which is made for it, and says where it went. */
  trash(path: string, bin: string): string {
    const name = posix.basename(path);
    let to = posix.join(bin, name);
    for (let n = 2; this.taken(to); n++) {
      to = posix.join(bin, `${name} ${n}`);
    }
    this.move(path, to);
    return to;
  }

  /** Puts a trashed item back. @throws An `EEXIST` in `cause` while something has the path. */
  restore(item: { readonly original: string; readonly path: string }): string {
    if (this.taken(item.original)) {
      throw Object.assign(new Error(`${item.original} is taken`), {
        cause: fsError('EEXIST', item.original),
      });
    }
    this.move(item.path, item.original);
    return item.original;
  }
}
