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

describe('a removal a mock refuses', () => {
  it('should throw the refusal this node gives for a directory', () => {
    const error = refusedRemoval(DIRECTORY);

    expect(error.message).toMatch(REMOVAL_LEAK);
    // a rename's EPERM is a different error, and the tests that keep one and
    // drop a removal tell them apart by this
    expect('EPERM: operation not permitted, rename').not.toMatch(REMOVAL_LEAK);

    if (NODE_24) {
      expect(error).toMatchObject({ code: 'EPERM', errno: 1, path: DIRECTORY, syscall: 'rm' });
      expect(error.message).toBe(`EPERM, Permission denied: '${DIRECTORY}'`);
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
      expect(error.message).toBe(`EPERM, Permission denied: '${FILE}'`);
      expect(error.message).not.toMatch(/EBUSY|unlink/);

      return;
    }

    expect(error).toMatchObject({ code: 'EBUSY', errno: -4082, syscall: 'unlink' });
    expect(error.message).toBe(`EBUSY: resource busy or locked, unlink '${FILE}'`);
  });
});
