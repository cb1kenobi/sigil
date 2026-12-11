import { installExtension } from '../../../src/extensions/install/index.js';
import { makeScratch, scratchAdvice } from '../../../src/extensions/install/store.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { sigilPkg } from './helpers.js';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

/**
 * What a store that cannot be written is told to do about it (SIG-1080).
 *
 * `makeScratch()` used to say "make it writable" whatever `mkdir` had thrown, which is advice
 * that cannot work when a file sits where the directory should be. The codes a real directory
 * can be made to give are driven for real; the ones it cannot on every platform (`EROFS`,
 * `EPERM`, `ENOTDIR`, which Windows reports differently) are asked of `scratchAdvice()`, which
 * is pure for that reason.
 */

let box: string;

beforeEach(() => {
  box = tempDir('sigil-ext-scratch-');
});

/** Whether a directory can be made unwritable here: Windows has no write bit on one, and root ignores it. */
const CAN_DENY = process.platform !== 'win32' && process.getuid?.() !== 0;

/** What `makeScratch()` threw for `dir`. */
function refused(dir: string): CLIError {
  try {
    makeScratch(dir);
  } catch (error) {
    return error as CLIError;
  }

  throw new Error('makeScratch() did not throw');
}

describe('scratchAdvice()', () => {
  it.each([
    ['EACCES', /Make it writable/],
    ['EPERM', /Make it writable/],
    ['EEXIST', /A file is where that directory/],
    ['ENOTDIR', /A file is where that directory/],
    ['EROFS', /read-only file system/],
    ['ENOSPC', /Check that it can be created.*room on its disk/],
    [undefined, /Check that it can be created/],
  ])('should give the advice that fits %s', (code, advice) => {
    expect(scratchAdvice(code)).toMatch(advice);
  });

  it.each(['EEXIST', 'ENOTDIR', 'EROFS', 'ENOSPC'])(
    'should not tell a person to make the directory writable for %s, where that cannot help',
    (code) => {
      expect(scratchAdvice(code)).not.toMatch(/writable/);
    }
  );
});

describe('makeScratch()', () => {
  it('should say a file is in the way, and not that the directory is unwritable, when the directory is a file', () => {
    const dir = join(box, 'extensions');

    writeFileSync(dir, 'a file where the extensions directory should be');

    const thrown = refused(dir);

    expect(thrown).toBeInstanceOf(CLIError);
    expect(thrown.message).toContain(`extensions directory ${dir} (EEXIST)`);
    expect(thrown.message).toContain('A file is where that directory');
    expect(thrown.message).not.toMatch(/Make it writable|\.partial/);
  });

  it.skipIf(!CAN_DENY)('should tell a person to make it writable when it is not', () => {
    const dir = join(box, 'extensions');

    mkdirSync(dir);
    chmodSync(dir, 0o555);

    try {
      const thrown = refused(dir);

      expect(thrown.message).toContain('(EACCES)');
      expect(thrown.message).toContain('Make it writable');
      expect(thrown.message).not.toMatch(/A file is where|\.partial/);
    } finally {
      chmodSync(dir, 0o755);
    }
  });

  it('should give an install the same answer, whatever it was asked to install', async () => {
    const dir = join(box, 'extensions');
    const file = join(box, 'ext.tgz');

    writeFileSync(dir, 'a file');
    writeFileSync(file, tgz(sigilPkg('ext', '1.0.0')));

    const thrown = await installExtension(file, { dir }).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(CLIError);
    expect((thrown as Error).message).toContain('A file is where that directory');
  });
});
