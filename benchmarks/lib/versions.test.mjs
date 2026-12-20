import { installedPackage, installedPackageAt, versionOf } from './versions.mjs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

describe('versionOf', () => {
  it('should read the version off the installed package and not off anything typed', () => {
    // the manifest pins tinybench exactly, so the installed version is that
    // pin; had this read a typed string it would not know to follow the lockfile
    expect(versionOf('tinybench')).toStrictEqual({
      package: 'tinybench',
      version: manifest.devDependencies.tinybench,
    });
  });

  it('should find a package that does not export its own package.json', () => {
    // vitest's `exports` map has no `./package.json`; `require.resolve` of it throws
    expect(installedPackage('vitest').name).toBe('vitest');
  });

  it('should say a builtin is the node that ran it', () => {
    expect(versionOf('node:util')).toStrictEqual({
      package: 'node:util',
      version: process.version,
    });
  });

  it('should name the missing package and where to install it', () => {
    expect(() => versionOf('a-package-nobody-installed')).toThrow(
      /Cannot resolve a-package-nobody-installed/
    );
  });
});

describe('versionOf from another install', () => {
  const dirs = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  /** An install with one scoped and one plain package. */
  function install() {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-bench-versions-'));
    dirs.push(dir);
    for (const [where, name, version] of [
      ['@s/scoped', '@s/scoped', '4.5.6'],
      ['plain', 'plain', '1.2.3'],
      ['liar', 'somebody-else', '9.9.9'],
    ]) {
      mkdirSync(join(dir, 'node_modules', ...where.split('/')), { recursive: true });
      writeFileSync(
        join(dir, 'node_modules', ...where.split('/'), 'package.json'),
        JSON.stringify({ name, version })
      );
    }
    return dir;
  }

  it('should read the version out of that install and not out of this one', () => {
    const dir = install();

    expect(versionOf('plain', dir)).toStrictEqual({ package: 'plain', version: '1.2.3' });
    expect(installedPackageAt('@s/scoped', dir)).toStrictEqual({
      name: '@s/scoped',
      version: '4.5.6',
    });
    // tinybench is installed here and not there, and the answer has to say so
    expect(() => versionOf('tinybench', dir)).toThrow(/tinybench is not installed in/);
  });

  it('should refuse a manifest that names another package', () => {
    expect(() => installedPackageAt('liar', install())).toThrow(/is somebody-else, not liar/);
  });
});
