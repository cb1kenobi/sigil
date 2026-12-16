import { writeExecutable } from '../../sigil/test/executable.ts';
import { LINUX as TARGET, VERSION, hostsOrigin, runtimeName, sha256 } from './runtimes-fixture.js';
import { tempDir } from './temp.js';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A download sweeps `node/` and `bun/` both, so an app that moved from one runtime to the other
 * does not keep the old one's runtimes for ever (SIG-1181).
 *
 * `cache()` is mocked into a directory of this file's own and `fetch` is stubbed, as in
 * `runtimes-sweep.test.ts`: nothing here reads or writes the user's real runtime cache, and
 * nothing is the network. Entries are written by hand with the last use each test wants.
 */

const box = tempDir('sigil-sweep-hosts-');

const DAY = 24 * 60 * 60 * 1000;
const BUN = runtimeName('bun');
const MARKER = '.sigil-used';

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { bunTargetRuntime, resolve } = await import('../src/build/runtimes.ts');

const runtimes = (...more: string[]): string => join(box, 'cache', 'sigil/runtimes', ...more);

/** A cache entry in `under`, last used `used` days ago. */
function entry(under: string, version: string, used: number): string {
  const at = join(under, version);

  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, MARKER), '');

  const when = new Date(Date.now() - used * DAY);
  utimesSync(join(at, MARKER), when, when);
  utimesSync(at, when, when);

  return at;
}

describe('a download sweeps the other host runtime too (SIG-1181)', () => {
  const COLD = { timeout: 30_000 };

  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should remove an unused node entry when a bun runtime is downloaded', COLD, async () => {
    const old = entry(runtimes('node'), '9.9.1', 90);
    const recent = entry(runtimes('node'), '9.9.2', 5);
    hostsOrigin(BUN);

    const path = await resolve('bun', VERSION, TARGET);

    expect(existsSync(path)).toBe(true);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(recent)).toBe(true);
  });

  it('should sweep both when a Bun runtime for another target is downloaded', COLD, async () => {
    const node = entry(runtimes('node'), '9.9.1', 90);
    const bun = entry(runtimes('bun'), '9.9.1', 90);
    const recent = entry(runtimes('bun'), '9.9.2', 5);
    hostsOrigin('bun');

    const path = await bunTargetRuntime(VERSION, TARGET);

    expect(existsSync(path)).toBe(true);
    expect(existsSync(node)).toBe(false);
    expect(existsSync(bun)).toBe(false);
    expect(existsSync(recent)).toBe(true);
  });

  it('should remove an unused bun entry when a node runtime is downloaded', COLD, async () => {
    const old = entry(runtimes('bun'), '9.9.1', 90);
    const recent = entry(runtimes('bun'), '9.9.2', 5);
    hostsOrigin(BUN);

    const path = await resolve('node', VERSION, TARGET);

    expect(existsSync(path)).toBe(true);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(recent)).toBe(true);
  });

  it(
    'should keep an entry with no marker in the other directory and start its clock',
    COLD,
    async () => {
      const unmarked = join(runtimes('bun'), '9.9.1');
      mkdirSync(unmarked, { recursive: true });
      hostsOrigin(BUN);

      await resolve('node', VERSION, TARGET);

      expect(existsSync(unmarked)).toBe(true);
      expect(Date.now() - statSync(join(unmarked, MARKER)).mtimeMs).toBeLessThan(60_000);
    }
  );

  it('should sweep a linked other directory through the link', COLD, async () => {
    expect(box.startsWith(tmpdir())).toBe(true);

    const elsewhere = join(box, 'elsewhere');
    const old = entry(elsewhere, '9.9.1', 90);
    const recent = entry(elsewhere, '9.9.2', 5);
    mkdirSync(runtimes(), { recursive: true });
    symlinkSync(elsewhere, runtimes('bun'), 'junction');
    hostsOrigin(BUN);

    await resolve('node', VERSION, TARGET);

    expect(lstatSync(runtimes('bun')).isSymbolicLink()).toBe(true);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(recent)).toBe(true);
  });

  it('should sweep a linked Bun target directory through the link', COLD, async () => {
    expect(box.startsWith(tmpdir())).toBe(true);

    const elsewhere = join(box, 'elsewhere');
    const old = entry(elsewhere, '9.9.1', 90);
    const recent = entry(elsewhere, '9.9.2', 5);
    mkdirSync(runtimes('bun-targets'), { recursive: true });
    symlinkSync(elsewhere, runtimes('bun-targets', 'bun-darwin-arm64'), 'junction');
    hostsOrigin(BUN);

    await resolve('node', VERSION, TARGET);

    expect(existsSync(old)).toBe(false);
    expect(existsSync(recent)).toBe(true);
  });

  it('should still not follow a link below the directory it sweeps', COLD, async () => {
    expect(box.startsWith(tmpdir())).toBe(true);

    const outside = join(box, 'outside');
    const kept = entry(outside, '9.9.1', 90);
    mkdirSync(runtimes('bun'), { recursive: true });
    symlinkSync(kept, runtimes('bun', '9.9.1'), 'junction');
    hostsOrigin(BUN);

    await resolve('node', VERSION, TARGET);

    expect(lstatSync(runtimes('bun', '9.9.1')).isSymbolicLink()).toBe(true);
    expect(existsSync(kept)).toBe(true);
    expect(existsSync(join(kept, MARKER))).toBe(true);
  });

  it('should download into a linked directory, through the link', COLD, async () => {
    expect(box.startsWith(tmpdir())).toBe(true);

    const elsewhere = join(box, 'elsewhere');
    const old = entry(elsewhere, '9.9.1', 90);
    mkdirSync(runtimes(), { recursive: true });
    symlinkSync(elsewhere, runtimes('node'), 'junction');
    hostsOrigin(BUN);

    const path = await resolve('node', VERSION, TARGET);

    expect(lstatSync(runtimes('node')).isSymbolicLink()).toBe(true);
    expect(existsSync(path)).toBe(true);
    expect(existsSync(join(elsewhere, VERSION))).toBe(true);
    expect(existsSync(old)).toBe(false);
  });

  it('should download into a linked Bun target directory, through the link', COLD, async () => {
    expect(box.startsWith(tmpdir())).toBe(true);

    const elsewhere = join(box, 'elsewhere');
    const old = entry(elsewhere, '9.9.1', 90);
    mkdirSync(runtimes('bun-targets'), { recursive: true });
    symlinkSync(elsewhere, runtimes('bun-targets', 'bun-linux-x64'), 'junction');
    hostsOrigin('bun');

    const path = await bunTargetRuntime(VERSION, TARGET);

    expect(lstatSync(runtimes('bun-targets', 'bun-linux-x64')).isSymbolicLink()).toBe(true);
    expect(existsSync(path)).toBe(true);
    expect(existsSync(join(elsewhere, VERSION))).toBe(true);
    expect(existsSync(old)).toBe(false);
  });

  it('should not sweep the other directory when nothing is downloaded', COLD, async () => {
    const old = entry(runtimes('node'), '9.9.1', 90);
    const at = entry(runtimes('bun'), '9.9.2', 1);
    const exe = join(at, BUN);
    writeExecutable(exe, 'REAL');
    writeFileSync(
      join(at, 'sigil-verified.json'),
      JSON.stringify({
        binary: `sha256:${sha256(Buffer.from('REAL'))}`,
        runtime: 'bun',
        version: '9.9.2',
      })
    );
    vi.stubGlobal('fetch', () => Promise.reject(new Error('the cache should have answered')));

    expect(await resolve('bun', '9.9.2', TARGET)).toBe(exe);
    expect(existsSync(old)).toBe(true);
  });
});
