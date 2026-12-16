import { tempDir } from './temp.js';
import { existsSync, lstatSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/** PROBE (SIG-1199): what `rmSync(junction, { recursive: true, force: true })` does to a target. */

const box = tempDir('sigil-junction-rm-');

describe('rmSync() on a junction (SIG-1199)', () => {
  it('should report whether a junction target survives rmSync()', () => {
    // the first line of a probe that removes things: it may only ever touch the OS temp directory
    expect(resolve(box).startsWith(resolve(tmpdir()) + sep)).toBe(true);

    const target = join(box, 'outside');
    const cache = join(box, 'cache');

    mkdirSync(join(target, 'nested'), { recursive: true });
    mkdirSync(cache, { recursive: true });
    writeFileSync(join(target, 'precious'), 'x');
    writeFileSync(join(target, 'nested', 'deep'), 'y');

    const at = join(cache, '1.2.3');

    symlinkSync(target, at, 'junction');

    const kind = lstatSync(at);
    const before = {
      isDirectory: kind.isDirectory(),
      isSymbolicLink: kind.isSymbolicLink(),
    };

    rmSync(at, { force: true, recursive: true });

    const dangling = join(cache, '1.2.4');
    const gone = join(box, 'gone');

    mkdirSync(gone);
    symlinkSync(gone, dangling, 'junction');
    rmSync(gone, { recursive: true });

    const danglingBefore = lstatSync(dangling).isSymbolicLink();
    let danglingError = 'none';

    try {
      rmSync(dangling, { force: true, recursive: true });
    } catch (error) {
      danglingError = String((error as NodeJS.ErrnoException).code);
    }

    const result = {
      platform: process.platform,
      before,
      junctionGone: !existsSync(at),
      targetSurvives: existsSync(target),
      fileSurvives: existsSync(join(target, 'precious')),
      nestedSurvives: existsSync(join(target, 'nested', 'deep')),
      danglingBefore,
      danglingError,
      danglingGone: (() => {
        try {
          lstatSync(dangling);
          return false;
        } catch {
          return true;
        }
      })(),
    };

    if (process.platform === 'win32') {
      throw new Error(`PROBE ${JSON.stringify(result)}`);
    }

    expect(result.targetSurvives).toBe(true);
  });
});
