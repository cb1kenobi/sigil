import { lockPath, withMountLock } from '../../../src/extensions/install/lock.js';
import { tempDir } from '../../temp.js';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/** A write that fails after the lock's name was made. */
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    writeSync(): never {
      throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
    },
  };
});

describe('a lock whose token cannot be written', () => {
  it('should not leave the lock it made and could not use', async () => {
    const dir = join(tempDir('sigil-ext-lock-write-'), 'extensions');

    // the directory is made by the caller, as it is by an install
    (await import('node:fs')).mkdirSync(dir, { recursive: true });
    await expect(withMountLock(dir, 'deploy', () => 'never')).rejects.toMatchObject({
      code: 'ENOSPC',
    });
    expect(existsSync(lockPath(dir, 'deploy'))).toBe(false);
  });
});
