import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { CLIError } from '@ttylabs/sigil/error-handler';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What a build says when the cache entry's path is not a directory it can fill.
 *
 * A dangling link makes `mkdir` answer `ENOENT` on every try, so the second `ENOENT` of
 * `place()` (SIG-1159) is not another build's removal (SIG-1184). A file or a link to a file
 * makes `mkdir` answer `EEXIST`, a link to itself answers `ELOOP`, and a link whose target runs
 * through a file answers `ENOTDIR`, before that second `ENOENT` can be asked about (SIG-1191).
 * Each names what is there and how to clear it, and a real double removal still gets the old
 * message. `cache()` is mocked into a directory of this file's own and `fetch` is stubbed, so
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

    expect(failure).toBeInstanceOf(CLIError);
    expect(message).toContain(entry());
    expect(message).toMatch(/is a link to /);
    expect(message).toContain(target);
    expect(message).toMatch(/Remove it \((rm|rmdir) /);
    expect(message).not.toMatch(/removed its cache entry twice/);
    expect(message).not.toMatch(/used\. Run it again\./);
    expect(message).not.toMatch(/ENOENT/);

    // nothing cached, nothing followed, and the link itself is as it was
    expect(lstatSync(entry()).isSymbolicLink()).toBe(true);
    expect(existsSync(join(target, EXE))).toBe(false);
    expect(readdirSync(dirname(entry())).filter((name) => name.includes('.partial-'))).toEqual([]);
  });

  it('should escape a control character in the link target it echoes', async () => {
    const target = join(box, 'bad\u001b[31mtarget');

    dangle(entry(), target);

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

describe('a file or a link mkdir refuses at the cache entry path (SIG-1191)', () => {
  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    seam.renaming = undefined;
    origin();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** The refusal names the path, says a directory has to be there, and says how to remove it. */
  function refusal(error: unknown): string {
    expect(error).toBeInstanceOf(CLIError);
    const message = (error as Error).message;

    expect(message).toContain(entry());
    expect(message).toMatch(/has to be a directory there/);
    expect(message).toMatch(/Remove it \((rm|rmdir) /);
    expect(message).not.toMatch(/removed its cache entry twice/);
    expect(message).not.toMatch(/EEXIST|ELOOP|ENOTDIR/);
    // the obstacle is left as it was, and the download cached nothing
    expect(readdirSync(dirname(entry())).filter((name) => name.includes('.partial-'))).toEqual([]);

    return message;
  }

  it('should name a file at the entry path and how to remove it', async () => {
    mkdirSync(dirname(entry()), { recursive: true });
    writeFileSync(entry(), 'not a runtime');

    const message = refusal(await resolve('node', VERSION, TARGET).catch((error: Error) => error));

    expect(message).toMatch(/is a file,/);
    // on Windows the hint for a file names `del`
    if (process.platform === 'win32') {
      expect(message).toMatch(/, or del /);
    }
    expect(lstatSync(entry()).isFile()).toBe(true);
    expect(readFileSync(entry(), 'utf-8')).toBe('not a runtime');
  });

  // a link to a file, a link through a file, and a link to itself need a privilege on Windows that
  // a directory junction does not. A junction is a directory link, which `mkdir` accepts, so it is
  // not a stand-in for any of the three: the first two point at a file, and a junction to itself
  // would be a directory. All three skip there. The file above runs everywhere, and on Windows it
  // checks that the hint names `del`
  it.skipIf(process.platform === 'win32')(
    'should name a link to a file at the entry path and how to remove it',
    async () => {
      const target = join(box, 'real-file');

      mkdirSync(dirname(entry()), { recursive: true });
      writeFileSync(target, 'kept');
      symlinkSync(target, entry());

      const message = refusal(
        await resolve('node', VERSION, TARGET).catch((error: Error) => error)
      );

      expect(message).toMatch(/is a link to /);
      expect(message).toContain(target);
      expect(lstatSync(entry()).isSymbolicLink()).toBe(true);
      expect(readFileSync(target, 'utf-8')).toBe('kept');
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should name a link through a file at the entry path and how to remove it',
    async () => {
      const file = join(box, 'real-file');
      const target = join(file, 'x');

      mkdirSync(dirname(entry()), { recursive: true });
      writeFileSync(file, 'kept');
      symlinkSync(target, entry());

      const message = refusal(
        await resolve('node', VERSION, TARGET).catch((error: Error) => error)
      );

      expect(message).toMatch(/is a link to /);
      expect(message).toContain(target);
      expect(lstatSync(entry()).isSymbolicLink()).toBe(true);
      expect(readFileSync(file, 'utf-8')).toBe('kept');
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should name a link to itself at the entry path and how to remove it',
    async () => {
      mkdirSync(dirname(entry()), { recursive: true });
      symlinkSync(entry(), entry());

      const message = refusal(
        await resolve('node', VERSION, TARGET).catch((error: Error) => error)
      );

      expect(message).toContain(`is a link to ${entry()}`);
      expect(lstatSync(entry()).isSymbolicLink()).toBe(true);
    }
  );
});
