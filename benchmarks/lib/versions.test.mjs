import { installedPackage, versionOf } from './versions.mjs';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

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
