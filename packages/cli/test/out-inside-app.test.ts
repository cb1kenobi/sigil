import { displayPath, landsAt } from '../src/build/index.ts';
import { assertCleanable, clean } from '../src/commands/_inspect.ts';
import { run } from '../src/index.ts';
import { linkedFixture } from './copy-fixture.ts';
import { tempDir } from './temp.ts';
import { physicalPath } from '@ttylabs/sigil/config';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

// the real one, wrapped so one test can make it fail for one path: no file system
// here resolves a path `existsSync()` follows and `realpath` does not
vi.mock('@ttylabs/sigil/config', async (original) => {
  const real = await original<typeof import('@ttylabs/sigil/config')>();
  return { ...real, physicalPath: vi.fn(real.physicalPath) };
});

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/**
 * The third half of the clean guard (SIG-1399): an output directory that
 * `sigil.json` named has to be inside the app to be emptied. A cloned
 * repository's `"out": "../Documents"` made a plain `sigil build` delete it,
 * with no dependency installed and before any of the repository's code ran.
 *
 * Every directory here is under the OS temp directory, so a regression removes
 * a temp directory's contents and nothing else.
 */

/** A directory outside the app, holding a file that a clean would take. */
function victim(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'keep.txt');
  writeFileSync(file, 'keep');
  return file;
}

/** An app and, beside it, a directory somebody cares about. */
function makeApp(): { app: string; base: string; reads: string[] } {
  const base = tempDir('sigil-out-inside-');
  const app = join(base, 'app');
  mkdirSync(join(app, 'src'), { recursive: true });
  const entry = join(app, 'src', 'index.js');
  writeFileSync(entry, 'export default {};\n');
  writeFileSync(join(app, 'package.json'), '{}');
  return { app, base, reads: [entry, join(app, 'package.json')] };
}

/** A junction, which Windows makes without privileges and Node treats as a link. */
function link(target: string, at: string): void {
  symlinkSync(target, at, 'junction');
}

describe('an output directory sigil.json named', () => {
  function emptied(app: string, reads: string[], out: string): void {
    clean(out, { clean: true, fromFile: 'build.out', reads, root: app }, []);
  }

  it('should refuse a sibling of the app, which was emptied', () => {
    const { app, base, reads } = makeApp();
    const keep = victim(join(base, 'Documents'));
    const out = join(base, 'Documents');

    expect(() => emptied(app, reads, out)).toThrow(`Refusing to empty ${displayPath(out)}`);
    expect(() => emptied(app, reads, out)).toThrow('"build.out" in sigil.json');
    expect(existsSync(keep)).toBe(true);
  });

  it('should refuse a sibling that does not exist yet, as check asks it', () => {
    const { app, base, reads } = makeApp();

    expect(() => emptied(app, reads, join(base, 'dist'))).toThrow('outside the app');
  });

  it('should refuse a directory reached through a link inside the app', () => {
    const { app, base, reads } = makeApp();
    const keep = victim(join(base, 'elsewhere', 'sub'));
    link(join(base, 'elsewhere'), join(app, 'link'));

    expect(() => emptied(app, reads, join(app, 'link', 'sub'))).toThrow(
      `on disk and outside the app`
    );
    expect(existsSync(keep)).toBe(true);
  });

  it('should refuse a link outside the app, which removing would delete', () => {
    const { app, base, reads } = makeApp();
    mkdirSync(join(app, 'dist'));
    link(join(app, 'dist'), join(base, 'shortcut'));

    expect(() => emptied(app, reads, join(base, 'shortcut'))).toThrow('outside the app');
    expect(lstatSync(join(base, 'shortcut')).isSymbolicLink()).toBe(true);
  });

  it('should still remove a dist that is itself a link, leaving what it points at', () => {
    const { app, base, reads } = makeApp();
    const keep = victim(join(base, 'elsewhere'));
    link(join(base, 'elsewhere'), join(app, 'dist'));

    emptied(app, reads, join(app, 'dist'));

    expect(existsSync(join(app, 'dist'))).toBe(false);
    expect(existsSync(keep)).toBe(true);
  });

  it('should allow a directory inside an app that is reached through a link', () => {
    const { app, base, reads } = makeApp();
    link(app, join(base, 'alias'));
    mkdirSync(join(app, 'dist'));

    emptied(join(base, 'alias'), reads, join(app, 'dist'));

    expect(existsSync(join(app, 'dist'))).toBe(false);
  });

  it('should remove the real path it checked', () => {
    const { app, reads } = makeApp();
    mkdirSync(join(app, 'real', 'out'), { recursive: true });
    link(join(app, 'real'), join(app, 'link'));
    const out = join(app, 'link', 'out');

    expect(assertCleanable(out, { clean: true, fromFile: 'build.out', reads, root: app })).toBe(
      landsAt(join(app, 'real', 'out'))
    );
  });

  it('should refuse a directory that is there and cannot be resolved', () => {
    const { app, base, reads } = makeApp();
    const keep = victim(join(base, 'elsewhere', 'sub'));
    link(join(base, 'elsewhere'), join(app, 'link'));
    const out = join(app, 'link', 'sub');
    const real = vi.mocked(physicalPath).getMockImplementation();
    vi.mocked(physicalPath).mockImplementation((path) => {
      if (path === out) {
        throw new Error('ELOOP');
      }
      return real!(path);
    });

    try {
      expect(() => emptied(app, reads, out)).toThrow('cannot be resolved to a real path');
      expect(existsSync(keep)).toBe(true);
    } finally {
      vi.mocked(physicalPath).mockImplementation(real!);
    }
  });

  it('should leave a path under a file to the build, which has nothing to remove', () => {
    const { app, reads } = makeApp();
    writeFileSync(join(app, 'afile'), '');

    expect(() => emptied(app, reads, join(app, 'afile', 'out'))).not.toThrow();
  });

  it('should still refuse the app and its parents with their own message', () => {
    const { app, base, reads } = makeApp();

    for (const out of [app, base]) {
      expect(() => emptied(app, reads, out), out).toThrow('holds the app itself');
    }
  });

  it('should hold nothing that a flag named, or that is not being emptied', () => {
    const { app, base, reads } = makeApp();
    const out = join(base, 'sibling');

    expect(() => assertCleanable(out, { clean: true, reads, root: app })).not.toThrow();
    expect(() =>
      assertCleanable(out, { clean: false, fromFile: 'build.out', reads, root: app })
    ).not.toThrow();
  });
});

/** Runs the CLI with both streams captured. */
async function sigil(...argv: string[]): Promise<string> {
  const chunks: string[] = [];
  const spies = (['stdout', 'stderr'] as const).map((stream) =>
    vi.spyOn(process[stream], 'write').mockImplementation(((chunk: string | Uint8Array) => {
      chunks.push(chunk.toString());
      return true;
    }) as typeof process.stdout.write)
  );
  try {
    await run(argv);
  } finally {
    for (const spy of spies) {
      spy.mockRestore();
    }
  }
  return chunks.join('');
}

describe('sigil over a sigil.json that sends the output outside the app', () => {
  afterEach(() => {
    process.exitCode = undefined;
  });

  /** A copy of an app that builds, its `sigil.json`, and a directory beside it. */
  function setup(config: object): { app: string; keep: string; outside: string } {
    const app = linkedFixture(join(fixtures, 'buildable'), 'sigil-out-inside-cmd-');
    const outside = tempDir('sigil-out-inside-victim-');
    const keep = victim(outside);
    const text = JSON.stringify(config).replaceAll('OUTSIDE', () =>
      JSON.stringify(relative(app, outside)).slice(1, -1)
    );
    writeFileSync(join(app, 'sigil.json'), text);
    return { app, keep, outside };
  }

  it('should make sigil build refuse, and empty nothing', async () => {
    const { app, keep } = setup({ build: { out: 'OUTSIDE' } });

    const said = await sigil('build', app);

    expect(said).toContain('"build.out" in sigil.json may only name a directory inside the app');
    expect(said).toContain('such as --out ./dist.');
    expect(process.exitCode).toBeTruthy();
    expect(readFileSync(keep, 'utf-8')).toBe('keep');
  }, 60_000);

  it('should make sigil package refuse before it asks for a runtime', async () => {
    const { app, keep } = setup({ package: { out: 'OUTSIDE', runtime: 'bun' } });

    const said = await sigil('package', app);

    expect(said).toContain('"package.out" in sigil.json may only name a directory inside the app');
    expect(process.exitCode).toBeTruthy();
    expect(existsSync(keep)).toBe(true);
  }, 60_000);

  it('should make sigil check report both keys, which it passed', async () => {
    const { app, keep } = setup({ build: { out: 'OUTSIDE' }, package: { out: 'OUTSIDE' } });

    const said = await sigil('check', app);

    expect(said).toContain('"build.out" in sigil.json');
    expect(said).toContain('"package.out" in sigil.json');
    expect(process.exitCode).toBe(1);
    expect(existsSync(keep)).toBe(true);
  }, 60_000);

  it('should make sigil check report a components outside the app', async () => {
    const { app } = setup({ components: 'OUTSIDE' });

    const said = await sigil('check', app);

    expect(said).toContain('"components" must name a directory inside the app');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should make sigil check report a components that links out of the app', async () => {
    const { app, outside } = setup({ components: 'linked' });
    link(outside, join(app, 'linked'));

    const said = await sigil('check', app);

    expect(said).toContain('"components" in sigil.json must name a directory inside the app');
    expect(process.exitCode).toBe(1);
  }, 60_000);

  it('should build where a typed --out says, over the file', async () => {
    const { app, outside } = setup({ build: { out: 'OUTSIDE' } });
    const flagged = tempDir('sigil-out-inside-flag-');

    await sigil('build', app, '--out', flagged);

    expect(process.exitCode).toBeFalsy();
    expect(existsSync(join(flagged, 'buildable.mjs'))).toBe(true);
    expect(existsSync(join(outside, 'keep.txt'))).toBe(true);
  }, 60_000);

  it('should build into the file’s outside directory under --no-clean, removing nothing', async () => {
    const { app, keep, outside } = setup({ build: { out: 'OUTSIDE' } });

    await sigil('build', app, '--no-clean');

    expect(process.exitCode).toBeFalsy();
    expect(existsSync(join(outside, 'buildable.mjs'))).toBe(true);
    expect(existsSync(keep)).toBe(true);
  }, 60_000);
});
