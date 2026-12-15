/**
 * The error `rmSync` throws when a removal is refused, on this node (SIG-1160).
 *
 * Measured on Windows (SIG-1131): node 22 answers `EBUSY` from `rmdir` for a
 * directory (errno -4082) and from `unlink` for a file, and node 24 and later
 * answer `EPERM` from `rm` (errno 1), because `rmSync` moved into C++. The
 * message from 24 on is the one that measurement recorded, `EPERM, Permission
 * denied: '<path>'`, which names neither the call nor a busy resource. Node
 * 24.0 through 26.9 write the path into the message and then quote it again;
 * nothing here reads that spelling, and the recorded words are the ones a
 * swallowed removal must not leave behind.
 *
 * `removeScratch()` swallows whatever was thrown and returns only whether it
 * threw. A mock that still threw the node 22 shape on a later node would keep
 * passing those tests while describing an error the platform no longer makes.
 */

const NODE_24 = Number(process.versions.node.split('.')[0]) >= 24;

/** What node 22 calls the removal. Node 24 and later report `rm` for both. */
export type RemovalCall = 'rmdir' | 'unlink';

/** The refusal, with the fields Node sets on an `ErrnoException`. */
export interface RemovalRefusal extends Error {
  code: 'EBUSY' | 'EPERM';
  errno: number;
  path: string;
  syscall: 'rm' | RemovalCall;
}

/**
 * Words of {@link refusedRemoval} that must not show up in an error the removal
 * was not allowed to replace. Node 22's message carries `EBUSY` and the call;
 * node 24's carries `Permission denied` and not those. A rename's `EPERM:
 * operation not permitted` matches neither, which is what the tests that keep
 * a rename and drop a removal are holding apart.
 */
export const REMOVAL_LEAK: RegExp = NODE_24 ? /Permission denied/u : /EBUSY|rmdir|unlink/u;

/**
 * The refusal `rmSync` gives for `path` on this node.
 *
 * @param path - The path the message and `path` name, as the call was given it.
 * @param call - What node 22 reports. A directory is `rmdir` and a file is
 *   `unlink`. Node 24 and later report `rm` for both, and this is ignored.
 */
export function refusedRemoval(path: string, call: RemovalCall = 'rmdir'): RemovalRefusal {
  if (!NODE_24) {
    return Object.assign(new Error(`EBUSY: resource busy or locked, ${call} '${path}'`), {
      code: 'EBUSY' as const,
      errno: -4082,
      path,
      syscall: call,
    });
  }

  return Object.assign(new Error(`EPERM, Permission denied: '${path}'`), {
    code: 'EPERM' as const,
    errno: 1,
    path,
    syscall: 'rm' as const,
  });
}
