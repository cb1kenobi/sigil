import {
  LINUX as TARGET,
  VERSION,
  afterRead,
  failing,
  hookedRead,
  land,
} from './runtimes-fixture.js';
import { tempDir } from './temp.js';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * An entry another build replaced while this one was checking it is used, not fetched
 * (SIG-1157).
 *
 * `distrust()` answers `left: 'replaced'` when the record or the executable it judged was
 * renamed in by another build while it hashed (SIG-1148). That says the entry it judged is gone,
 * not that what is there is bad -- and it is very likely the runtime the other build has just
 * verified. These tests are that moment: a hook after every `readFileSync` lands the other
 * build's files exactly when the check has read the bytes it will judge and not yet answered,
 * for the reason `runtimes-integrity.test.ts` does. The origin is a stub that counts what it
 * is asked, because "one download, not two" is a count of requests; every cache directory is
 * under a scratch directory and the real runtime cache is never reached.
 */

const box = tempDir('sigil-reuse-');

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    readFileSync: (...args: Parameters<typeof actual.readFileSync>) => hookedRead(actual, args),
  };
});

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { bunTargetRuntime, resolve } = await import('../src/build/runtimes.ts');

const resolveNode = (): Promise<string> => resolve('node', VERSION, TARGET);

describe('an entry another build replaced while it was being checked (SIG-1157)', () => {
  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    afterRead.current = undefined;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should use the entry another build put there, and download nothing', async () => {
    const { downloads, path, urls } = await failing('node', resolveNode);
    let landed = 0;

    afterRead.current = (read) => {
      if (read === path && landed++ === 0) {
        land(path, 'REAL');
      }
    };

    const said: unknown[] = [];
    const used = await resolve('node', VERSION, TARGET, (...told) => said.push(told));

    expect(landed).toBeGreaterThan(0);
    expect(used).toBe(path);
    expect(readFileSync(used, 'utf-8')).toBe('REAL');
    // no "fetching it again" line, and no request: the one download is the other build's
    expect(said).toEqual([]);
    expect(urls.length).toBe(downloads);
    expect(existsSync(join(dirname(path), 'sigil-verified.json'))).toBe(true);
  });

  it('should still download when what the other build put there fails its record', async () => {
    const { downloads, path, urls } = await failing('node', resolveNode);
    let landed = 0;

    afterRead.current = (read) => {
      if (read === path && landed++ === 0) {
        land(path, 'NOT-THE-VERIFIED-BYTES');
      }
    };

    const said: [string | undefined, boolean | 'replaced' | undefined][] = [];
    const used = await resolve('node', VERSION, TARGET, (_, why, left) => said.push([why, left]));

    // told what the entry it judged was, not what the second look found
    expect(said).toEqual([['was changed by another build while it was being checked', 'replaced']]);
    expect(urls.length).toBeGreaterThan(downloads);
    expect(readFileSync(used, 'utf-8')).toBe('REAL');
  });

  it('should look once more and no more, when the entry is replaced again', async () => {
    const { downloads, path, urls } = await failing('node', resolveNode);
    let hashed = 0;

    // another build lands in every window it is given: the check that follows a replacement is
    // replaced too, and a loop would be asked for a third look
    afterRead.current = (read) => {
      if (read === path) {
        hashed++;
        land(path, 'NOT-THE-VERIFIED-BYTES');
      }
    };

    const said: [string | undefined, boolean | 'replaced' | undefined][] = [];
    const used = await resolve('node', VERSION, TARGET, (_, why, left) => said.push([why, left]));

    afterRead.current = undefined;

    expect(hashed).toBe(2);
    expect(said).toEqual([['was changed by another build while it was being checked', 'replaced']]);
    expect(urls.length).toBeGreaterThan(downloads);
    expect(readFileSync(used, 'utf-8')).toBe('REAL');
  });

  // POSIX only, as `runtimes-target.test.ts` is: the fixture archive names the host's executable
  it.skipIf(process.platform === 'win32')('should use it for a Bun cross target too', async () => {
    const { downloads, path, urls } = await failing('bun', () => bunTargetRuntime(VERSION, TARGET));
    let landed = 0;

    afterRead.current = (read) => {
      if (read === path && landed++ === 0) {
        land(path, 'REAL');
      }
    };

    const said: unknown[] = [];
    const used = await bunTargetRuntime(VERSION, TARGET, (...told) => said.push(told));

    expect(used).toBe(path);
    expect(readFileSync(used, 'utf-8')).toBe('REAL');
    expect(said).toEqual([]);
    expect(urls.length).toBe(downloads);
  });
});
