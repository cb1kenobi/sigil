import { mountExtension } from '../../src/extensions/extension.js';
import * as published from '../../src/extensions/index.js';
import {
  type ExtensionRecord,
  inspectExtension,
  installedExtensions,
  programKind,
} from '../../src/extensions/index.js';
import { readRecordValue } from '../../src/extensions/install/store.js';
import { isRootRelative } from '../../src/extensions/installed.js';
import { normalizeDeclaration, readExtension } from '../../src/extensions/manifest.js';
import { isCLIError } from '../../src/util/cli-error.js';
import { sigilPackage, tree } from './fixtures.js';
import { symlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/** What reading an entry says it is, or what it was refused with. */
function read(path: string, extra: object = {}, baseDir?: string) {
  return Object.keys(extra).length
    ? readExtension('mount', { path, ...extra }, baseDir)
    : inspectExtension(path, baseDir);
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

  describe('its shared form (SIG-1013)', () => {
    /** A sigil package whose manifest says `extra`, with the files it names. */
    function shared(prefix: string, extra: object, files: Record<string, string> = {}): string {
      return tree(prefix, {
        'dist/extension.mjs': '',
        'dist/extension.shared.mjs': '',
        'package.json': { name: 'x', sigil: { extension: './dist/extension.mjs' }, ...extra },
        ...files,
      });
    }

    it('should be read beside the module, with the range the host checks its runtime against', () => {
      const dir = shared('shared-read', {
        peerDependencies: { '@ttylabs/sigil': '^1.2.0' },
        sigil: { extension: './dist/extension.mjs', shared: './dist/extension.shared.mjs' },
      });

      expect(read(dir)).toMatchObject({
        kind: 'sigil',
        module: join(dir, 'dist', 'extension.mjs'),
        peer: '^1.2.0',
        shared: join(dir, 'dist', 'extension.shared.mjs'),
      });
    });

    it('should be absent for an extension that names none, whatever its peer range says', () => {
      const dir = shared('shared-none', { peerDependencies: { '@ttylabs/sigil': '^1' } });
      const found = read(dir);

      expect(found.shared).toBeUndefined();
      expect(found.peer).toBe('^1');
    });

    it.each([
      ['a file that is not there', './dist/missing.mjs'],
      ['a directory', './dist'],
      ['a value that is not a path', 3],
      ['an empty path', ''],
    ])('should be left out, with no error, for %s', (_, value) => {
      const dir = shared('shared-bad', {
        sigil: { extension: './dist/extension.mjs', shared: value },
      });

      // an optimisation with a fallback that always exists: a mismatch is a second runtime
      expect(read(dir)).toMatchObject({
        kind: 'sigil',
        module: join(dir, 'dist', 'extension.mjs'),
      });
      expect(read(dir).shared).toBeUndefined();
    });

    it('should be left out for a file that is there but is not in the package', () => {
      // a host shares its runtime with the modules under the package's directory and no others
      const elsewhere = tree('shared-elsewhere', { 'extension.shared.mjs': '' });
      const dir = shared('shared-outside', {
        sigil: {
          extension: './dist/extension.mjs',
          shared: join(elsewhere, 'extension.shared.mjs'),
        },
      });

      expect(read(dir).shared).toBeUndefined();
    });

    it('should be left out when a link puts the file outside the package, which the host names by real path', () => {
      const elsewhere = tree('shared-link-target', {
        'dist/extension.mjs': '',
        'dist/extension.shared.mjs': '',
      });
      const dir = tree('shared-link', {
        'package.json': {
          name: 'x',
          sigil: { extension: './dist/extension.mjs', shared: './dist/extension.shared.mjs' },
        },
      });
      symlinkSync(join(elsewhere, 'dist'), join(dir, 'dist'), 'junction');

      // lexically inside, and really not: the one the host would import is outside its scope
      expect(read(dir).shared).toBeUndefined();
      expect(read(dir)).toMatchObject({ kind: 'sigil' });
    });

    it('should read the peer range of this runtime and no other declaration', () => {
      const dir = shared('shared-peer', {
        dependencies: { '@ttylabs/sigil': '^1' },
        devDependencies: { '@ttylabs/sigil': '^1' },
        peerDependencies: { other: '^1' },
      });
      const none = shared('shared-peer-none', { peerDependencies: { '@ttylabs/sigil': 3 } });

      expect(read(dir).peer).toBeUndefined();
      expect(read(none).peer).toBeUndefined();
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
    it('should name the mount by the key it was under, which beats the package and the file', () => {
      const dir = sigilPackage('declared-name');

      expect(inspectExtension(dir).name).toBe('deploy');
      expect(readExtension('ship', { path: dir }).name).toBe('ship');
    });

    it('should refuse a name in the declaration, which the key is for', () => {
      expect(() => normalizeDeclaration({ name: 'ship', path: 'x' })).toThrow(
        /SIGIL_DECLARATION_TYPE.*the key it is declared under is the name/su
      );
    });

    it('should describe the mount, over the manifest', () => {
      const dir = sigilPackage('declared-desc', { description: 'from the manifest' });

      expect(read(dir).desc).toBe('from the manifest');
      expect(read(dir, { desc: 'from the app' }).desc).toBe('from the app');
    });

    it('should resolve a relative path against the base directory it is given', () => {
      const dir = sigilPackage('relative');
      const parent = join(dir, '..');

      expect(inspectExtension(`./${basename(dir)}`, parent).path).toBe(dir);
    });

    it('should refuse what is not a path or an object with one, as a mistake in the app', () => {
      for (const bad of [
        42,
        null,
        [],
        {},
        { path: '' },
        { path: 'x', desc: 3 },
        { path: 'x', alias: 'a' },
      ]) {
        expect(() => normalizeDeclaration(bad)).toThrow(/SIGIL_DECLARATION_TYPE/u);
      }
    });
  });
});

describe('mountExtension()', () => {
  it('should build a placeholder for a sigil app that loads and reads nothing else', () => {
    const dir = sigilPackage('placeholder', { description: 'Deploy things' });
    const { command } = mountExtension('deploy', dir);

    expect(command).toMatchObject({ desc: 'Deploy things', name: 'deploy' });
    expect(typeof command.load).toBe('function');
    expect(command.passthrough).toBeUndefined();
    expect(command.run).toBeUndefined();
  });

  it('should build a passthrough command that spawns, for a Node program and for an executable', () => {
    const dir = tree('placeholder-spawn', { 'tool.mjs': '' });

    for (const path of [join(dir, 'tool.mjs'), process.execPath]) {
      const { command } = mountExtension('tool', { alias: ['t'], hidden: true, path });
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

    const found = installedExtensions(dir);

    expect(found).toStrictEqual({
      a: { path: join(dir, 'a', '1.4.0') },
      b: { desc: 'Bee', path: join(dir, 'b', '2.0.0') },
    });
    expect(Object.keys(found)).toStrictEqual(['a', 'b']);
  });

  it('should take an absolute path as it is, which is how a link is recorded', () => {
    const target = sigilPackage('linked-target');
    const dir = tree('installed-linked', {
      'dev/extension.json': { format: 1, linked: true, path: target },
    });

    expect(installedExtensions(dir)).toStrictEqual({ dev: { path: target } });
  });

  it('should be empty for a directory that is not there', () => {
    expect(installedExtensions(join(tree('installed-none', {}), 'missing'))).toStrictEqual({});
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

    expect(installedExtensions(dir)).toStrictEqual({ good: { path: join(dir, 'good', 'v1') } });
  });
});

describe('what @ttylabs/sigil/extensions publishes', () => {
  it('should be the mount path, with no extension() to put in commands', () => {
    expect(Object.keys(published).toSorted()).toStrictEqual([
      'ExtensionError',
      'extensionPackageName',
      'inspectExtension',
      'installedExtensions',
      'programKind',
      'skippedExtensions',
    ]);
  });

  it('should hand an installer the rule that decides a kind, and the record it writes', () => {
    const dir = tree('published-kind', { 'tool.mjs': '', 'tool.bat': '' });
    // a record as an installer writes it, typed by the one definition
    const record: ExtensionRecord = {
      format: 1,
      kind: inspectExtension(join(dir, 'tool.mjs')).kind,
      linked: false,
      name: '@acme/tool',
      path: '1.0.0',
      source: { path: dir, type: 'link' },
      version: '1.0.0',
    };

    expect(record.kind).toBe('node');
    expect(programKind(join(dir, 'tool.bat'))).toBeUndefined();
    expect(programKind(process.execPath)).toBe('executable');
  });
});

describe('installedExtensions(), keys', () => {
  it('should skip a directory whose name no mount could have, and keep a key called __proto__', () => {
    const dir = tree('installed-keys', {
      '__proto__/extension.json': { format: 1, path: 'v1' },
      'a b/extension.json': { format: 1, path: 'v1' },
      'ok/extension.json': { format: 1, path: 'v1' },
    });

    const found = installedExtensions(dir);

    expect(Object.keys(found).toSorted()).toStrictEqual(['__proto__', 'ok']);
    expect(Object.getPrototypeOf(found)).toBe(Object.prototype);
  });
});

// SIG-1025: a record path that is relative to a drive or to a root. `resolve()` answers `C:pkg`
// from the working directory of drive C and `\pkg` from the current drive's root, and `join()`
// answers neither: so the two readers of a record would name two directories, and which one
// would depend on where the app was started. Only Windows has either spelling.
describe('a record path relative to a drive or to a root', () => {
  it.each(['C:pkg', 'c:', 'C:1.0.0\\x', '\\pkg', '/pkg', '\\'])(
    'should be read as one on Windows: %j',
    (path) => {
      expect(isRootRelative(path, true)).toBe(true);
    }
  );

  it.each([
    'pkg',
    '1.0.0',
    '.\\pkg',
    '..\\x',
    'C:\\pkg',
    'C:/pkg',
    '\\\\server\\share\\pkg',
    '\\\\server',
    '//pkg',
  ])('should not be read as one on Windows when it is relative or fully absolute: %j', (path) => {
    expect(isRootRelative(path, true)).toBe(false);
  });

  it.each(['C:pkg', '\\pkg', '/pkg'])('should be an ordinary name anywhere else: %j', (path) => {
    expect(isRootRelative(path, false)).toBe(false);
  });

  describe('on Windows', () => {
    const original = Object.getOwnPropertyDescriptor(process, 'platform')!;

    beforeEach(() => {
      Object.defineProperty(process, 'platform', { ...original, value: 'win32' });
    });

    afterEach(() => {
      Object.defineProperty(process, 'platform', original);
    });

    it('should be skipped when a record is read for a mount, and the others still read', () => {
      const dir = tree('installed-drive', {
        'bare/extension.json': { format: 1, path: 'C:pkg' },
        'good/extension.json': { format: 1, path: 'v1' },
        'rooted/extension.json': { format: 1, path: '\\pkg' },
      });

      expect(Object.keys(installedExtensions(dir))).toStrictEqual(['good']);
    });

    it('should be refused by the installer that would list it, with the reason', () => {
      const record = {
        format: 1,
        kind: 'node',
        linked: false,
        name: 'x',
        path: 'C:pkg',
        source: { path: '/x', type: 'link' },
        version: '1.0.0',
      };

      expect(readRecordValue(record)).toBe(
        '"path" is relative to a drive or to a root, which a record never is'
      );
      expect(readRecordValue({ ...record, path: 'C:\\pkg' })).toMatchObject({ path: 'C:\\pkg' });
      expect(readRecordValue({ ...record, path: '1.0.0' })).toMatchObject({ path: '1.0.0' });
    });
  });
});
