import { writeExecutable } from '../../sigil/test/executable.ts';
import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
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
const VERSION = '9.9.9';
const EXE = process.platform === 'win32' ? 'node.exe' : 'node';
const TARGET = { arch: 'x64', platform: 'linux' } as const;
const BUN = process.platform === 'win32' ? 'bun.exe' : 'bun';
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

/** Serves a Node archive for `VERSION`, and Bun's npm document and package, for any download. */
function origin(bunName = BUN): void {
  const node = tgz([{ data: 'REAL', path: `./node-v9.9.9-x/bin/${EXE}` }]);
  const bun = tgz([{ data: 'REAL', path: `./package/bin/${bunName}` }]);
  const nodeDigest = createHash('sha256').update(node).digest('hex');
  const integrity = createHash('sha512').update(bun).digest('base64');

  const names = ['darwin', 'linux', 'win'].flatMap((os) =>
    ['x64', 'arm64'].flatMap((arch) =>
      ['tar.gz', 'zip'].map((ext) => `node-v${VERSION}-${os}-${arch}.${ext}`)
    )
  );

  vi.stubGlobal('fetch', (url: string) => {
    if (url.endsWith('/SHASUMS256.txt')) {
      return Promise.resolve(
        new Response(`${names.map((name) => `${nodeDigest}  ${name}`).join('\n')}\n`)
      );
    }

    if (url.startsWith('https://registry.npmjs.org/@oven%2f')) {
      return Promise.resolve(Response.json({ dist: { integrity: `sha512-${integrity}` } }));
    }

    return Promise.resolve(new Response(new Uint8Array(url.includes('nodejs.org') ? node : bun)));
  });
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
    origin();

    const path = await resolve('bun', VERSION, TARGET);

    expect(existsSync(path)).toBe(true);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(recent)).toBe(true);
  });

  it('should sweep both when a Bun runtime for another target is downloaded', COLD, async () => {
    const node = entry(runtimes('node'), '9.9.1', 90);
    const bun = entry(runtimes('bun'), '9.9.1', 90);
    const recent = entry(runtimes('bun'), '9.9.2', 5);
    origin('bun');

    const path = await bunTargetRuntime(VERSION, TARGET);

    expect(existsSync(path)).toBe(true);
    expect(existsSync(node)).toBe(false);
    expect(existsSync(bun)).toBe(false);
    expect(existsSync(recent)).toBe(true);
  });

  it('should remove an unused bun entry when a node runtime is downloaded', COLD, async () => {
    const old = entry(runtimes('bun'), '9.9.1', 90);
    const recent = entry(runtimes('bun'), '9.9.2', 5);
    origin();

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
      origin();

      await resolve('node', VERSION, TARGET);

      expect(existsSync(unmarked)).toBe(true);
      expect(Date.now() - statSync(join(unmarked, MARKER)).mtimeMs).toBeLessThan(60_000);
    }
  );

  it('should not follow a link where the other directory belongs', COLD, async () => {
    const outside = join(box, 'outside');
    const kept = entry(outside, '9.9.1', 90);
    mkdirSync(runtimes(), { recursive: true });
    symlinkSync(outside, runtimes('bun'), 'junction');
    origin();

    await resolve('node', VERSION, TARGET);

    expect(existsSync(kept)).toBe(true);
  });

  it('should not sweep the other directory when nothing is downloaded', COLD, async () => {
    const old = entry(runtimes('node'), '9.9.1', 90);
    const at = entry(runtimes('bun'), '9.9.2', 1);
    const exe = join(at, BUN);
    writeExecutable(exe, 'REAL');
    writeFileSync(
      join(at, 'sigil-verified.json'),
      JSON.stringify({
        binary: `sha256:${createHash('sha256').update('REAL').digest('hex')}`,
        runtime: 'bun',
        version: '9.9.2',
      })
    );
    vi.stubGlobal('fetch', () => Promise.reject(new Error('the cache should have answered')));

    expect(await resolve('bun', '9.9.2', TARGET)).toBe(exe);
    expect(existsSync(old)).toBe(true);
  });
});
