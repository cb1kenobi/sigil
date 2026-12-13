import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What a build says when the cache entry's path holds a link that leads nowhere (SIG-1184).
 *
 * A dangling link at the entry path makes `mkdir` answer `ENOENT` on every try, so the second
 * `ENOENT` of `place()` (SIG-1159) is not another build's removal and "run it again" cannot help.
 * The message names what is there and how to clear it, and a real double removal still gets the
 * old one. `cache()` is mocked into a directory of this file's own and `fetch` is stubbed, so
 * nothing here reads or writes the user's real runtime cache or the network.
 */

const box = tempDir('sigil-broken-link-');

const VERSION = '9.9.9';
const TARGET = { arch: 'x64', platform: 'linux' } as const;
const EXE = process.platform === 'win32' ? 'node.exe' : 'node';
const RECORD = 'sigil-verified.json';

const seam = vi.hoisted(() => ({ renaming: undefined as ((to: string) => void) | undefined }));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      seam.renaming?.(String(to));

      return actual.renameSync(from, to);
    },
  };
});

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { resolve } = await import('../src/build/runtimes.ts');

const entry = (): string => join(box, 'cache', 'sigil/runtimes', 'node', VERSION);

/** A link whose target is not there. A junction on Windows, which needs no privilege. */
function dangle(at: string, target: string): void {
  mkdirSync(dirname(at), { recursive: true });
  symlinkSync(target, at, 'junction');
}

function origin(): void {
  const bytes = tgz([{ data: 'REAL', path: `./node-v9.9.9-x/bin/${EXE}` }]);
  const digest = createHash('sha256').update(bytes).digest('hex');

  const names = ['darwin', 'linux', 'win'].flatMap((os) =>
    ['x64', 'arm64'].flatMap((arch) =>
      ['tar.gz', 'zip'].map((ext) => `node-v${VERSION}-${os}-${arch}.${ext}`)
    )
  );

  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(
      url.endsWith('/SHASUMS256.txt')
        ? new Response(`${names.map((name) => `${digest}  ${name}`).join('\n')}\n`)
        : new Response(new Uint8Array(bytes))
    )
  );
}

describe('a broken link at the cache entry path (SIG-1184)', () => {
  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    seam.renaming = undefined;
    origin();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should name the link and how to clear it, not a removal that never happened', async () => {
    const target = join(box, 'nowhere');

    dangle(entry(), target);

    const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);
    const message = (failure as Error).message;

    expect(failure).toBeInstanceOf(Error);
    expect(message).toContain(entry());
    expect(message).toMatch(/is a link to /);
    expect(message).toContain(target);
    expect(message).toMatch(/Remove it \((rm|rmdir) /);
    expect(message).not.toMatch(/removed its cache entry twice/);
    expect(message).not.toMatch(/Run it again/);
    expect(message).not.toMatch(/ENOENT/);

    // nothing cached, nothing followed, and the link itself is as it was
    expect(lstatSync(entry()).isSymbolicLink()).toBe(true);
    expect(existsSync(join(target, EXE))).toBe(false);
    expect(readdirSync(dirname(entry())).filter((name) => name.includes('.partial-'))).toEqual([]);
  });

  it('should escape a control character in the link target it echoes', async () => {
    // not a name every filesystem takes, so only where one does
    const target = join(box, 'bad\u001b[31mtarget');

    try {
      dangle(entry(), target);
    } catch {
      return;
    }

    const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);
    const message = (failure as Error).message;

    expect(message).toContain('is a link to ');
    // the ESC byte itself never reaches a terminal
    expect(message).not.toContain('\u001b');
  });

  it('should still say another build removed the entry twice when nothing is at its path', async () => {
    seam.renaming = (to) => {
      if (to === join(entry(), RECORD)) {
        rmSync(entry(), { force: true, recursive: true });
      }
    };

    const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

    expect((failure as Error).message).toMatch(/another build removed its cache entry twice/);
    expect((failure as Error).message).not.toMatch(/is a link/);
  });
});
