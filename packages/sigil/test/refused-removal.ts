/**
 * The error `rmSync` throws when a removal is refused, on this node (SIG-1160).
 *
 * A directory was measured on Windows (SIG-1131): node 22 answers `EBUSY` from
 * `rmdir` (errno -4082), and node 24 and later answer `EPERM` from `rm` (errno
 * 1), because `rmSync` moved into C++. A file was not measured. It is inferred
 * to be the same code and errno, `unlink` before 24 -- what node 22's `rmSync`
 * calls for a file -- and `rm` from then, when the C++ path reports `rm` for
 * both.
 *
 * The message from 24 on was read on macOS, where a refused removal is
 * `EACCES` and the words are assembled by the same C++ path. It writes the
 * path and then quotes it again (`Permission denied: <path> '<path>'`) on
 * 24.18.0 and 26.8.1. 26.9.0, 26.10.0 and 26.14.0 quote it once. That second
 * copy is nodejs/node#61233, released in 26.9.0 and listed in 24.22.0, which
 * was not run here. Node 25 was not measured, and a version this file does not
 * name is not a claim about what that node says.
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
 * node 24's carries `Permission denied` and not those, once or twice. A
 * rename's `EPERM: operation not permitted` matches neither, which is what the
 * tests that keep a rename and drop a removal are holding apart.
 */
export const REMOVAL_LEAK: RegExp = NODE_24 ? /Permission denied/u : /EBUSY|rmdir|unlink/u;

/** Major and minor of a node version. A missing part is `0`. */
function nodeParts(version: string): { major: number; minor: number } {
  const [major, minor] = version.split('.');

  return { major: Number(major) || 0, minor: Number(minor) || 0 };
}

/**
 * Whether `version` writes the path into the `rm` message and then quotes it
 * again.
 *
 * 24 before 24.22, and 26 before 26.9. Measured: 24.18.0 and 26.8.1 double it;
 * 26.9.0 and later do not. 24.22.0 lists the fix and was not run. Anything
 * else, node 25 included, returns false and is not a claim.
 */
function pathQuotedTwice(version: string): boolean {
  const { major, minor } = nodeParts(version);

  if (major === 24) {
    return minor < 22;
  }

  if (major === 26) {
    return minor < 9;
  }

  return false;
}

/** The `EPERM` message this `version` gives for `path`. */
function permissionDenied(path: string, version: string): string {
  if (pathQuotedTwice(version)) {
    return `EPERM, Permission denied: ${path} '${path}'`;
  }

  return `EPERM, Permission denied: '${path}'`;
}

/**
 * The refusal `rmSync` gives for `path` on `version`.
 *
 * @param path - The path the message and `path` name, as the call was given it.
 * @param call - What node 22 reports. A directory is `rmdir` and a file is
 *   `unlink`, the file half inferred rather than measured. Node 24 and later
 *   report `rm` for both, and this is ignored.
 * @param version - Defaults to the node that is running. A test passes one to
 *   pin a spelling this process is not.
 */
export function refusedRemoval(
  path: string,
  call: RemovalCall = 'rmdir',
  version: string = process.versions.node
): RemovalRefusal {
  if (nodeParts(version).major < 24) {
    return Object.assign(new Error(`EBUSY: resource busy or locked, ${call} '${path}'`), {
      code: 'EBUSY' as const,
      errno: -4082,
      path,
      syscall: call,
    });
  }

  return Object.assign(new Error(permissionDenied(path, version)), {
    code: 'EPERM' as const,
    errno: 1,
    path,
    syscall: 'rm' as const,
  });
}
