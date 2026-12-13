import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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

/** Runs after every `readFileSync` has read its file and before it returns. */
let afterRead: ((path: string) => void) | undefined;

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    readFileSync: (...args: Parameters<typeof actual.readFileSync>) => {
      const read = (actual.readFileSync as (...every: unknown[]) => unknown)(...args);

      afterRead?.(String(args[0]));

      return read;
    },
  };
});

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { bunTargetRuntime, resolve } = await import('../src/build/runtimes.ts');

const VERSION = '9.9.9';
const TARGET = { arch: 'x64', platform: 'linux' } as const;
const NAME = (runtime: string): string =>
  process.platform === 'win32' ? `${runtime}.exe` : runtime;

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
const sha512 = (bytes: Buffer): string => createHash('sha512').update(bytes).digest('base64');

/** A real `.tar.gz` holding one executable where the runtime's archive puts it. */
function archive(runtime: 'bun' | 'node', content: string): Buffer {
  const inside = runtime === 'node' ? 'node-v9.9.9-x/bin' : 'package/bin';

  return tgz([{ data: content, path: `./${inside}/${NAME(runtime)}` }]);
}

/** Stubs `fetch` as the origin of `runtime` and records every request. */
function origin(runtime: 'bun' | 'node', content: string): string[] {
  const bytes = archive(runtime, content);
  const urls: string[] = [];

  vi.stubGlobal('fetch', (url: string) => {
    urls.push(url);

    if (url.endsWith('/SHASUMS256.txt')) {
      const names = ['darwin', 'linux', 'win'].flatMap((os) =>
        ['x64', 'arm64'].flatMap((arch) =>
          ['tar.gz', 'zip'].map((ext) => `node-v${VERSION}-${os}-${arch}.${ext}`)
        )
      );

      return Promise.resolve(
        new Response(`${names.map((name) => `${sha256(bytes)}  ${name}`).join('\n')}\n`)
      );
    }

    if (url.startsWith('https://registry.npmjs.org/@oven%2f')) {
      return Promise.resolve(Response.json({ dist: { integrity: `sha512-${sha512(bytes)}` } }));
    }

    return Promise.resolve(new Response(new Uint8Array(bytes)));
  });

  return urls;
}

/**
 * What another build's download does to the entry: a record and an executable each written beside
 * it and renamed in, the record with the **same text**, as it is when two builds fetch one version.
 */
function land(path: string, content: string): void {
  const record = join(dirname(path), 'sigil-verified.json');
  const text = readFileSync(record, 'utf-8');

  writeFileSync(join(dirname(path), 'record.other'), text);
  renameSync(join(dirname(path), 'record.other'), record);
  writeFileSync(join(dirname(path), 'exe.other'), content);
  renameSync(join(dirname(path), 'exe.other'), path);
}

/** A cached runtime that fails its check: the executable is not what its record says. */
async function failing(
  runtime: 'bun' | 'node',
  fetched: () => Promise<string>
): Promise<{ downloads: number; path: string; urls: string[] }> {
  const urls = origin(runtime, 'REAL');
  const path = await fetched();

  writeFileSync(path, 'TAMPERED');

  return { downloads: urls.length, path, urls };
}

const resolveNode = (): Promise<string> => resolve('node', VERSION, TARGET);

describe('an entry another build replaced while it was being checked (SIG-1157)', () => {
  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    afterRead = undefined;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should use the entry another build put there, and download nothing', async () => {
    const { downloads, path, urls } = await failing('node', resolveNode);
    let landed = 0;

    afterRead = (read) => {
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

    afterRead = (read) => {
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
    afterRead = (read) => {
      if (read === path) {
        hashed++;
        land(path, 'NOT-THE-VERIFIED-BYTES');
      }
    };

    const said: [string | undefined, boolean | 'replaced' | undefined][] = [];
    const used = await resolve('node', VERSION, TARGET, (_, why, left) => said.push([why, left]));

    afterRead = undefined;

    expect(hashed).toBe(2);
    expect(said).toEqual([['was changed by another build while it was being checked', 'replaced']]);
    expect(urls.length).toBeGreaterThan(downloads);
    expect(readFileSync(used, 'utf-8')).toBe('REAL');
  });

  it('should not look again when the entry is gone', async () => {
    const { downloads, path, urls } = await failing('node', resolveNode);
    let hashed = 0;

    afterRead = (read) => {
      if (read === path) {
        hashed++;
        rmSync(dirname(path), { force: true, recursive: true });
      }
    };

    const said: unknown[] = [];
    await resolve('node', VERSION, TARGET, (...told) => said.push(told));

    afterRead = undefined;

    expect(hashed).toBe(1);
    expect(said).toHaveLength(1);
    expect(urls.length).toBeGreaterThan(downloads);
  });

  // POSIX only, as `runtimes-target.test.ts` is: the fixture archive names the host's executable
  it.skipIf(process.platform === 'win32')('should use it for a Bun cross target too', async () => {
    const { downloads, path, urls } = await failing('bun', () => bunTargetRuntime(VERSION, TARGET));
    let landed = 0;

    afterRead = (read) => {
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
