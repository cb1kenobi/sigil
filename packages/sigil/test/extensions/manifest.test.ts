import { extension, installedExtensions } from '../../src/extensions/index.js';
import { programKind, readExtension } from '../../src/extensions/manifest.js';
import { isCLIError } from '../../src/util/cli-error.js';
import { sigilPackage, tree } from './fixtures.js';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** What reading an entry says it is, or what it was refused with. */
function read(path: string, extra: object = {}, baseDir?: string) {
  return readExtension({ path, ...extra }, baseDir);
}

describe('what an extension is, from what is on disk', () => {
  describe('a sigil app', () => {
    it('should be a package whose manifest has a sigil key, and be named for the package with its scope off', () => {
      const dir = sigilPackage('sigil-kind', { description: 'Deploy things' });

      expect(read(dir)).toMatchObject({
        desc: 'Deploy things',
        kind: 'sigil',
        module: join(dir, 'extension.mjs'),
        name: 'deploy',
        path: dir,
      });
    });

    it('should win over a bin, because the key is how a package says it is one', () => {
      const dir = tree('sigil-over-bin', {
        'bin.js': '',
        'extension.mjs': 'export default {};',
        'package.json': { bin: './bin.js', name: 'both', sigil: { extension: './extension.mjs' } },
      });

      expect(read(dir).kind).toBe('sigil');
    });

    it('should be refused when the key does not name a module that is there', () => {
      const missing = tree('sigil-missing', {
        'package.json': { name: 'x', sigil: { extension: './nope.mjs' } },
      });
      const malformed = tree('sigil-malformed', { 'package.json': { name: 'x', sigil: true } });

      expect(() => read(missing)).toThrow(/"sigil.extension" module .* which is not a file/u);
      expect(() => read(malformed)).toThrow(/does not name a module/u);
    });
  });

  describe('a Node program', () => {
    it('should be the package bin, as a string', () => {
      const dir = tree('bin-string', {
        'cli.mjs': '',
        'package.json': { bin: './cli.mjs', name: '@acme/lint' },
      });

      expect(read(dir)).toMatchObject({
        kind: 'node',
        name: 'lint',
        program: join(dir, 'cli.mjs'),
      });
    });

    it('should be the bin entry named for the package, or the only one', () => {
      const named = tree('bin-named', {
        'a.js': '',
        'b.js': '',
        'package.json': { bin: { other: './a.js', tool: './b.js' }, name: '@acme/tool' },
      });
      const only = tree('bin-only', {
        'a.js': '',
        'package.json': { bin: { other: './a.js' }, name: 'tool' },
      });

      expect(read(named).program).toBe(join(named, 'b.js'));
      expect(read(only).program).toBe(join(only, 'a.js'));
    });

    it('should be refused where the bin is ambiguous, rather than pick the first', () => {
      const dir = tree('bin-ambiguous', {
        'a.js': '',
        'b.js': '',
        'package.json': { bin: { a: './a.js', b: './b.js' }, name: 'tool' },
      });

      expect(() => read(dir)).toThrow(/2 entries in its "bin" and none is named for the package/u);
    });

    it('should be a bare file with a Node extension, named for the file', () => {
      const dir = tree('bare-file', { 'lint.mts': '', 'tool.cjs': '' });

      expect(read(join(dir, 'lint.mts'))).toMatchObject({ kind: 'node', name: 'lint' });
      expect(read(join(dir, 'tool.cjs'))).toMatchObject({ kind: 'node', name: 'tool' });
    });

    it('should not be a declaration file', () => {
      expect(programKind('types.d.ts')).toBe('executable');
    });
  });

  describe('an executable', () => {
    it('should be anything else, named for the file without .exe', () => {
      const dir = tree('executable', { 'tool.exe': '', tool2: '' });

      expect(read(join(dir, 'tool.exe'))).toMatchObject({ kind: 'executable', name: 'tool' });
      expect(read(join(dir, 'tool2'))).toMatchObject({ kind: 'executable', name: 'tool2' });
    });

    it('should be the interpreter this is running under, which every machine has', () => {
      expect(read(process.execPath).kind).toBe('executable');
    });
  });

  describe('what is refused', () => {
    it('should refuse a .cmd or a .bat, which Windows cannot start without a shell', () => {
      const dir = tree('shell-scripts', { 'a.CMD': '', 'b.bat': '' });

      expect(() => read(join(dir, 'a.CMD'))).toThrow(/cannot start without a shell/u);
      expect(() => read(join(dir, 'b.bat'))).toThrow(/cannot start without a shell/u);
      expect(programKind('x.cmd')).toBeUndefined();
    });

    it('should refuse a bin that is a .cmd for the same reason', () => {
      const dir = tree('bin-cmd', {
        'package.json': { bin: './tool.cmd', name: 'tool' },
        'tool.cmd': '',
      });

      expect(() => read(dir)).toThrow(/cannot start without a shell/u);
    });

    it('should refuse a path that is not there, a directory with no manifest, and a manifest with nothing to run', () => {
      const dir = tree('refused', {
        'empty/package.json': { name: 'empty' },
        'nomanifest/readme.md': '',
        'notjson/package.json': '{',
      });

      expect(() => read(join(dir, 'gone'))).toThrow(/was not found/u);
      expect(() => read(join(dir, 'nomanifest'))).toThrow(/has no package.json/u);
      expect(() => read(join(dir, 'notjson'))).toThrow(/package.json that is not JSON/u);
      expect(() => read(join(dir, 'empty'))).toThrow(/no "sigil.extension" and no "bin"/u);
    });

    it('should say so as a CLIError, which is what a person reads when argv names it', () => {
      try {
        read('nowhere-at-all');
        expect.unreachable();
      } catch (err) {
        expect(isCLIError(err)).toBe(true);
        expect((err as { code?: string }).code).toBe('extension-unusable');
      }
    });

    it('should refuse a name no route could have, and say how to name it', () => {
      const dir = tree('bad-name', { 'a b.mjs': '' });

      expect(() => read(join(dir, 'a b.mjs'))).toThrow(/cannot be mounted as "a b".*"name"/su);
      expect(read(join(dir, 'a b.mjs'), { name: 'ab' }).name).toBe('ab');
    });

    it('should not echo a control character in a path into the message', () => {
      const failure = (): Error => {
        try {
          read('x\u001B[31mred');
        } catch (err) {
          return err as Error;
        }
        throw new Error('expected read() to throw');
      };

      expect(failure().message).toContain('x');
      expect(failure().message).not.toContain('\u001B');
    });
  });

  describe('a declaration', () => {
    it('should name the mount, and its name beats the package and the file', () => {
      const dir = sigilPackage('declared-name');

      expect(read(dir, { name: 'ship' }).name).toBe('ship');
    });

    it('should describe the mount, over the manifest', () => {
      const dir = sigilPackage('declared-desc', { description: 'from the manifest' });

      expect(read(dir).desc).toBe('from the manifest');
      expect(read(dir, { desc: 'from the app' }).desc).toBe('from the app');
    });

    it('should resolve a relative path against the base directory it is given', () => {
      const dir = sigilPackage('relative');
      const parent = join(dir, '..');

      expect(readExtension({ path: dir.slice(parent.length + 1) }, parent).path).toBe(dir);
    });

    it('should refuse what is not a path or an object with one, as a mistake in the app', () => {
      for (const bad of [42, null, [], {}, { path: '' }, { path: 'x', name: 3 }]) {
        expect(() => extension(bad as never)).toThrow(/SIGIL_DECLARATION_TYPE/u);
      }
    });
  });
});

describe('extension()', () => {
  it('should build a placeholder for a sigil app that loads and reads nothing else', () => {
    const dir = sigilPackage('placeholder', { description: 'Deploy things' });
    const command = extension(dir);

    expect(command).toMatchObject({ desc: 'Deploy things', name: 'deploy' });
    expect(typeof command.load).toBe('function');
    expect(command.passthrough).toBeUndefined();
    expect(command.run).toBeUndefined();
  });

  it('should build a passthrough command that spawns, for a Node program and for an executable', () => {
    const dir = tree('placeholder-spawn', { 'tool.mjs': '' });

    for (const path of [join(dir, 'tool.mjs'), process.execPath]) {
      const command = extension({ alias: ['t'], hidden: true, path });
      expect(command.passthrough).toBe(true);
      expect(typeof command.run).toBe('function');
      expect(command.load).toBeUndefined();
      expect(command.alias).toStrictEqual(['t']);
      expect(command.hidden).toBe(true);
    }
  });
});

describe('installedExtensions()', () => {
  it('should read one record per extension, in the order of the mount names', () => {
    const dir = tree('installed', {
      'b/2.0.0/package.json': {},
      'b/extension.json': { desc: 'Bee', format: 1, path: '2.0.0' },
      'a/extension.json': { format: 1, path: '1.4.0' },
    });

    expect(installedExtensions(dir)).toStrictEqual([
      { name: 'a', path: join(dir, 'a', '1.4.0') },
      { desc: 'Bee', name: 'b', path: join(dir, 'b', '2.0.0') },
    ]);
  });

  it('should take an absolute path as it is, which is how a link is recorded', () => {
    const target = sigilPackage('linked-target');
    const dir = tree('installed-linked', {
      'dev/extension.json': { format: 1, linked: true, path: target },
    });

    expect(installedExtensions(dir)).toStrictEqual([{ name: 'dev', path: target }]);
  });

  it('should be empty for a directory that is not there', () => {
    expect(installedExtensions(join(tree('installed-none', {}), 'missing'))).toStrictEqual([]);
  });

  it('should skip what is not a record it reads, rather than stop', () => {
    const dir = tree('installed-bad', {
      '.staging/extension.json': { format: 1, path: 'x' },
      'badjson/extension.json': '{',
      'file-not-dir': '',
      'future/extension.json': { format: 2, path: 'x' },
      'good/extension.json': { format: 1, path: 'v1' },
      'nopath/extension.json': { format: 1 },
      'norecord/readme.md': '',
    });

    expect(installedExtensions(dir)).toStrictEqual([
      { name: 'good', path: join(dir, 'good', 'v1') },
    ]);
  });
});
