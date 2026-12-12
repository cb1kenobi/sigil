import { fetchGit } from '../../../src/extensions/install/git.js';
import { installExtension, upgradeExtension } from '../../../src/extensions/install/index.js';
import { parseSource, type ParsedSource } from '../../../src/extensions/install/source.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { whichSync } from '../../../src/which.js';
import { tgz, type Member } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { built, repositoryIn, sigilPkg } from './helpers.js';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A scratch directory that cannot be removed (SIG-1124).
 *
 * Windows answers `EBUSY` for a directory a process has only just let go of, after the retries
 * `rmSync` is given, and the removal is in a `finally`: what it threw replaced the error the
 * install was already failing with. Nothing else can make `rmSync` fail the same way on every
 * platform, so it is replaced here -- by one that refuses the directories this file names and
 * removes everything else, the test directories included, as the real one does.
 */
const refuse = vi.hoisted(() => ({
  /** Every path `rmSync` was asked to remove, refused or not. */
  asked: [] as string[],
  when: (_path: string): boolean => false,
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    rmSync(path: string, options?: Parameters<typeof actual.rmSync>[1]): void {
      refuse.asked.push(String(path));
      if (refuse.when(String(path))) {
        throw Object.assign(new Error(`EBUSY: resource busy or locked, rmdir '${path}'`), {
          code: 'EBUSY',
          path,
        });
      }

      actual.rmSync(path, options);
    },
  };
});

let box: string;
let dir: string;

/** A scratch directory is the one `makeScratch()` makes, which is named for what it is. */
const scratches = (path: string): boolean => basename(path).startsWith('.partial-');

beforeEach(() => {
  box = tempDir('sigil-ext-scratch-');
  dir = join(box, 'extensions');
  refuse.asked = [];
  refuse.when = scratches;
});

afterEach(() => {
  refuse.when = () => false;
});

/** What is in the extensions directory, scratch directories included. */
function left(): string[] {
  return existsSync(dir) ? readdirSync(dir) : [];
}

/** The scratch directories left in the extensions directory. */
function leftovers(): string[] {
  return left().filter((name) => name.startsWith('.partial-'));
}

describe.skipIf(whichSync('git') === undefined)(
  'a git fetch whose scratch repository stays',
  () => {
    /** A parsed `git+file://` source for a repository. */
    function sourceOf(address: string): Extract<ParsedSource, { kind: 'git' }> {
      const parsed = parseSource(address);

      if (parsed.kind !== 'git') {
        throw new Error('not a git source');
      }

      return parsed;
    }

    it('should keep the refusal for a tree larger than the limit, not the removal that failed', async () => {
      const { address } = repositoryIn(box, 'big', {
        ...built('ext', '1.0.0'),
        'blob.bin': 'x'.repeat(2 * 1024 * 1024),
      });
      const error = await fetchGit(sourceOf(address), dir, 1024 * 1024).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(CLIError);
      expect((error as Error).message).toMatch(
        /^Refusing git\+file:\/\/\/.*: its tree is larger than 1 MiB/
      );
      expect((error as Error).message).not.toMatch(/EBUSY/);
      // left for the sweep of `.partial-*`, which removes it once it is an hour old
      expect(leftovers()).toHaveLength(1);
    });

    it('should keep the error of a repository git cannot fetch from, not the removal that failed', async () => {
      const address = `git+file:///${basename(box)}/nothing-here`;
      const error = await fetchGit(sourceOf(address), dir, 1024 * 1024).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(CLIError);
      expect((error as Error).message).not.toMatch(/EBUSY|rmdir/);
      expect((error as Error).message).not.toContain('.partial-');
    });

    it('should remove the scratch repository when nothing refuses', async () => {
      const { address } = repositoryIn(box, 'plain', built('ext', '1.0.0'));

      refuse.when = () => false;
      await expect(fetchGit(sourceOf(address), dir, 1024 * 1024)).resolves.toHaveProperty('commit');

      // the removal was asked for, which holds everywhere. That it then succeeded is not
      // asserted on Windows: a directory a git child has only just let go of can still answer
      // `EBUSY` there after every retry, which is the case this change leaves to the sweep
      expect(refuse.asked.filter(scratches)).toHaveLength(1);
      if (process.platform !== 'win32') {
        expect(leftovers()).toEqual([]);
      }
    });

    it('should succeed when the removal fails after a fetch that worked, and leave the directory', async () => {
      const { address } = repositoryIn(box, 'small', built('ext', '1.0.0'));

      await expect(fetchGit(sourceOf(address), dir, 1024 * 1024)).resolves.toHaveProperty('commit');
      // left for the sweep of `.partial-*`, which removes it once it is an hour old
      expect(leftovers()).toHaveLength(1);
    });
  }
);

describe('an install whose scratch directory stays', () => {
  /** A tarball in the box. */
  function pack(name: string, members: readonly Member[]): string {
    const at = join(box, name);

    mkdirSync(box, { recursive: true });
    writeFileSync(at, tgz(members));

    return at;
  }

  it('should keep the refusal of a package with no manifest, not the removal that failed', async () => {
    const bare = pack('bare.tgz', [{ data: 'x', path: 'package/readme.txt' }]);
    const error = await installExtension(bare, { dir }).catch((e: unknown) => e);

    expect((error as Error).message).toMatch(/^the package has no package.json/);
    expect(leftovers()).toHaveLength(1);
  });

  it('should succeed when the removal fails after an upgrade that found nothing newer', async () => {
    const file = pack('ext.tgz', sigilPkg('ext', '1.0.0'));

    // the same version again is nothing to upgrade to, and the scratch directory is all it made
    refuse.when = () => false;
    await installExtension(file, { dir });
    refuse.when = scratches;
    await expect(upgradeExtension('ext', { dir })).resolves.toMatchObject({ status: 'current' });
    expect(leftovers()).toHaveLength(1);
  });

  it('should succeed when the removal fails after a dry run that worked', async () => {
    const file = pack('ext.tgz', sigilPkg('ext', '1.0.0'));

    refuse.when = () => false;
    await installExtension(file, { dir });
    refuse.when = scratches;
    await expect(upgradeExtension('ext', { dir, dryRun: true })).resolves.toMatchObject({
      status: 'current',
    });
    expect(leftovers()).toHaveLength(1);
  });

  it('should keep the refusal of a dry run, not the removal that failed', async () => {
    const file = pack('ext.tgz', sigilPkg('ext', '1.0.0'));

    refuse.when = () => false;
    await installExtension(file, { dir });
    writeFileSync(file, tgz([{ data: 'x', path: 'package/readme.txt' }]));
    refuse.when = scratches;

    const error = await upgradeExtension('ext', { dir, dryRun: true }).catch((e: unknown) => e);

    expect((error as Error).message).toMatch(/the package has no package.json/);
    expect((error as Error).message).not.toMatch(/EBUSY/);
  });

  it.skipIf(process.platform === 'win32')(
    'should keep the error of a record that cannot be written, not the removal of its directory',
    async () => {
      const file = pack('ext.tgz', sigilPkg('ext', '1.0.0'));

      // the record's own name is a directory, which `rename` cannot replace with a file
      mkdirSync(join(dir, 'ext', 'extension.json'), { recursive: true });
      // the version directory the failed record leaves is refused as well as the scratch one
      refuse.when = (path) => scratches(path) || basename(path) === '1.0.0';

      const error = await installExtension(file, { dir }).catch((e: unknown) => e);

      // the failure is the record's, in whatever words the platform has for a rename onto a directory
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toMatch(/EBUSY/);
      // the version directory could not be removed, and is the next install's to sweep
      expect(existsSync(join(dir, 'ext', '1.0.0'))).toBe(true);
    }
  );
});
