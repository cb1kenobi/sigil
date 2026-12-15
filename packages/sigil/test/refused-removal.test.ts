import { REMOVAL_LEAK, refusedRemoval } from './refused-removal.js';
import { describe, expect, it } from 'vitest';

/**
 * What a mocked removal throws has to be the error this node gives (SIG-1160).
 *
 * The suites that swallow a removal never read the code, so a mock stuck on
 * node 22's `EBUSY` from `rmdir` kept passing after node 24 started answering
 * `EPERM` from `rm`. This is the shape those mocks share.
 */
const NODE_24 = Number(process.versions.node.split('.')[0]) >= 24;
const DIRECTORY = String.raw`C:\cache\.partial-x`;
const FILE = String.raw`C:\ext\bunfig.toml`;

/** The message node 24 and later give, once the path is no longer written twice. */
function quotedOnce(path: string): string {
  return `EPERM, Permission denied: '${path}'`;
}

/** 24 before 24.22 and 26 before 26.9 write the path and then quote it again. */
function quotedTwice(path: string): string {
  return `EPERM, Permission denied: ${path} '${path}'`;
}

/**
 * The spelling `version` gives, or `undefined` for node 25, which was not
 * measured and is not given one here. 24.22.0 lists the fix and was not run.
 */
function permissionMessage(version: string, path: string): string | undefined {
  const [major = 0, minor = 0] = version.split('.').map(Number);

  if (major === 25) {
    return undefined;
  }

  const twice = (major === 24 && minor < 22) || (major === 26 && minor < 9);

  return twice ? quotedTwice(path) : quotedOnce(path);
}

describe('a removal a mock refuses', () => {
  it('should throw the refusal this node gives for a directory', () => {
    const error = refusedRemoval(DIRECTORY);

    expect(error.message).toMatch(REMOVAL_LEAK);
    // a rename's EPERM is a different error, and the tests that keep one and
    // drop a removal tell them apart by this
    expect('EPERM: operation not permitted, rename').not.toMatch(REMOVAL_LEAK);

    if (NODE_24) {
      expect(error).toMatchObject({ code: 'EPERM', errno: 1, path: DIRECTORY, syscall: 'rm' });
      // node 25 was not measured, and `permissionMessage` names no spelling for it
      const message = permissionMessage(process.versions.node, DIRECTORY);

      if (message !== undefined) {
        expect(error.message).toBe(message);
      }
      expect(error.message).not.toMatch(/EBUSY|rmdir/);

      return;
    }

    expect(error).toMatchObject({ code: 'EBUSY', errno: -4082, path: DIRECTORY, syscall: 'rmdir' });
    expect(error.message).toBe(`EBUSY: resource busy or locked, rmdir '${DIRECTORY}'`);
  });

  it('should throw the refusal this node gives for a file', () => {
    const error = refusedRemoval(FILE, 'unlink');

    expect(error.message).toMatch(REMOVAL_LEAK);
    expect(error.path).toBe(FILE);

    if (NODE_24) {
      expect(error).toMatchObject({ code: 'EPERM', errno: 1, syscall: 'rm' });
      const message = permissionMessage(process.versions.node, FILE);

      if (message !== undefined) {
        expect(error.message).toBe(message);
      }
      expect(error.message).not.toMatch(/EBUSY|unlink/);

      return;
    }

    expect(error).toMatchObject({ code: 'EBUSY', errno: -4082, syscall: 'unlink' });
    expect(error.message).toBe(`EBUSY: resource busy or locked, unlink '${FILE}'`);
  });

  it('should quote the path twice where that was measured, and once from the fix on', () => {
    // measured on macOS: 24.18.0 and 26.8.1 double it; 26.9.0 and 26.14.0 do not
    expect(refusedRemoval(DIRECTORY, 'rmdir', '24.18.0').message).toBe(quotedTwice(DIRECTORY));
    expect(refusedRemoval(DIRECTORY, 'rmdir', '26.8.1').message).toBe(quotedTwice(DIRECTORY));
    expect(refusedRemoval(DIRECTORY, 'rmdir', '26.9.0').message).toBe(quotedOnce(DIRECTORY));
    expect(refusedRemoval(DIRECTORY, 'rmdir', '26.14.0').message).toBe(quotedOnce(DIRECTORY));
    // 24.21 is the last 24 before the fix; 24.22.0 lists it and was not run
    expect(refusedRemoval(DIRECTORY, 'rmdir', '24.21.0').message).toBe(quotedTwice(DIRECTORY));
    expect(refusedRemoval(DIRECTORY, 'rmdir', '24.22.0').message).toBe(quotedOnce(DIRECTORY));
    expect(refusedRemoval(FILE, 'unlink', '24.18.0').message).toBe(quotedTwice(FILE));
    expect(refusedRemoval(FILE, 'unlink', '26.9.0')).toMatchObject({
      code: 'EPERM',
      errno: 1,
      path: FILE,
      syscall: 'rm',
    });
    // a version argument does not change what an older node reports
    expect(refusedRemoval(FILE, 'unlink', '22.23.5').message).toBe(
      `EBUSY: resource busy or locked, unlink '${FILE}'`
    );
  });
});
