import {
  LINUX as TARGET,
  VERSION,
  afterRead,
  hookedRead,
  land,
  nodeOrigin,
} from './runtimes-fixture.js';
import { tempDir } from './temp.js';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What the note says when the second look at a replaced entry cannot remove it (SIG-1187).
 *
 * `distrustOnce()` looks again at an entry another build replaced (SIG-1157), and the second look
 * removes an entry that fails its record like any other check does. When that removal is refused
 * -- Windows' `EBUSY` over a directory a scanner holds (SIG-1129) -- the build downloads over it,
 * and the note it prints must not say the first look's `'replaced'` and leave the refusal
 * unmentioned. The moment is made as `runtimes-reuse.test.ts` makes it: a hook after a read lands
 * the other build's files between the check's read and its answer. Every cache directory is under
 * a scratch directory and the real runtime cache is never reached.
 */

const box = tempDir('sigil-second-look-');

/** Whether a removal of this path fails, as it does for a directory a scanner holds. */
const unremovable = vi.hoisted(() => ({ removing: (_path: string): boolean => false }));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    readFileSync: (...args: Parameters<typeof actual.readFileSync>) => hookedRead(actual, args),
    rmSync: (path: string, options?: Parameters<typeof actual.rmSync>[1]) => {
      if (unremovable.removing(String(path))) {
        throw Object.assign(new Error(`EBUSY: resource busy or locked, rmdir '${path}'`), {
          code: 'EBUSY',
        });
      }

      return actual.rmSync(path, options);
    },
  };
});

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { fetchNote, resolve } = await import('../src/build/runtimes.ts');

type Told = [string | undefined, boolean | 'replaced' | undefined];

/** Seeds a verified entry, tampers with it, and has another build replace it with `replacement`. */
async function replaced(
  replacement: string
): Promise<{ again: (told: Told[]) => Promise<string>; landed: () => number }> {
  nodeOrigin('REAL');

  const path = await resolve('node', VERSION, TARGET);

  writeFileSync(path, 'TAMPERED');

  let landed = 0;

  afterRead.current = (read) => {
    if (read === path && landed++ === 0) {
      land(path, replacement);
    }
  };

  return {
    again: (told) =>
      resolve('node', VERSION, TARGET, (_, why, left) => {
        told.push([why, left]);
      }),
    landed: () => landed,
  };
}

describe('a second look whose removal is refused (SIG-1187)', () => {
  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    afterRead.current = undefined;
    unremovable.removing = () => false;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    afterRead.current = undefined;
    unremovable.removing = () => false;
  });

  it('should say the entry could not be removed, not that another build changed it', async () => {
    const { again, landed } = await replaced('NOT-THE-VERIFIED-BYTES');
    const told: Told[] = [];

    unremovable.removing = (path) => path === join(box, 'cache', 'sigil/runtimes/node', VERSION);

    const used = await again(told);

    // the other build landed, so the entry that was refused is the second look's and not the first's
    expect(landed()).toBeGreaterThan(0);
    expect(told).toEqual([['no longer matches its verification record', true]]);
    expect(fetchNote('node', VERSION, told[0]?.[0], undefined, told[0]?.[1])).toMatch(
      /could not be removed, so it was not used/
    );
    // and nothing unverified was used: the download laid the verified bytes over what was left
    expect(readFileSync(used, 'utf-8')).toBe('REAL');
  });

  it('should still say the first look answered, when the second look removed the entry', async () => {
    const { again } = await replaced('NOT-THE-VERIFIED-BYTES');
    const told: Told[] = [];

    const used = await again(told);

    expect(told).toEqual([['was changed by another build while it was being checked', 'replaced']]);
    expect(readFileSync(used, 'utf-8')).toBe('REAL');
  });
});
