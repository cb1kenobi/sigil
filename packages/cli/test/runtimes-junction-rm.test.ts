import { tempDir } from './temp.js';
import { existsSync, lstatSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * What `rmSync(link, { recursive: true, force: true })` does to a link in the runtime cache
 * (SIG-1199).
 *
 * SIG-1182 measured it on macOS: the link goes and its target stays. On Windows the link is a
 * junction, and the sweep's two `rmSync()` calls on a cache entry (a stale `.partial-*` and a
 * stale version directory) are the same call. This is that measurement, kept as a test so that
 * the Windows runners keep saying it: nothing here touches the real runtime cache, only a
 * directory under the OS temp directory.
 */

const box = tempDir('sigil-junction-rm-');

/** A directory outside the cache with a file in it and one a level down, and a cache beside it. */
function setup(): { cache: string; target: string } {
  // the first line of anything that removes things: it may only ever touch the OS temp directory
  expect(resolve(box).startsWith(resolve(tmpdir()) + sep)).toBe(true);

  const target = join(box, 'outside');
  const cache = join(box, 'cache');

  mkdirSync(join(target, 'nested'), { recursive: true });
  mkdirSync(cache, { recursive: true });
  writeFileSync(join(target, 'precious'), "not the cache's");
  writeFileSync(join(target, 'nested', 'deep'), 'also not the cache');

  return { cache, target };
}

describe('rmSync() on a junction in a cache (SIG-1199)', () => {
  it('should remove a junction and leave the directory it points at, and everything in it', () => {
    const { cache, target } = setup();
    const at = join(cache, '1.2.3');

    // `junction` so Windows makes one without privilege; elsewhere it is an ordinary symlink
    symlinkSync(target, at, 'junction');

    rmSync(at, { force: true, recursive: true });

    expect(existsSync(at)).toBe(false);
    expect(lstatSyncOrNull(at)).toBeNull();
    expect(existsSync(target)).toBe(true);
    expect(existsSync(join(target, 'precious'))).toBe(true);
    expect(existsSync(join(target, 'nested', 'deep'))).toBe(true);
  });

  it('should remove a junction whose target is gone, without throwing', () => {
    const { cache } = setup();
    const gone = join(box, 'gone');
    const at = join(cache, '1.2.4');

    mkdirSync(gone);
    symlinkSync(gone, at, 'junction');
    rmSync(gone, { recursive: true });

    expect(lstatSync(at).isSymbolicLink()).toBe(true);
    expect(() => rmSync(at, { force: true, recursive: true })).not.toThrow();
    expect(lstatSyncOrNull(at)).toBeNull();
  });

  it('should report a junction as a link and not a directory, which is what the sweep skips on', () => {
    const { cache, target } = setup();
    const at = join(cache, '1.2.5');

    symlinkSync(target, at, 'junction');

    const kind = lstatSync(at);

    expect(kind.isSymbolicLink()).toBe(true);
    expect(kind.isDirectory()).toBe(false);
  });
});

function lstatSyncOrNull(path: string): ReturnType<typeof lstatSync> | null {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}
