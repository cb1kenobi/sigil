import { ExtensionError } from '../../src/extensions/error.js';
import {
  extensionPackageName,
  inspectExtension,
  installedExtensions,
} from '../../src/extensions/index.js';
import { readExtension } from '../../src/extensions/manifest.js';
import { main } from '../../src/index.js';
import { recorded, sigilPackage, tree } from './fixtures.js';
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** What reading a declaration threw, which a test then reads the message of. */
function refusal(value: string, baseDir?: string): Error {
  try {
    readExtension('mount', { path: value }, baseDir);
  } catch (error) {
    return error as Error;
  }
  throw new Error(`expected ${value} to be refused`);
}

/** An app directory with one sigil extension installed as a dependency, under `name`. */
function app(prefix: string, name: string, files: Record<string, string | object> = {}): string {
  return tree(prefix, {
    [`node_modules/${name}/extension.mjs`]:
      "export default { name: 'program', commands: { hello: { run() {} } } };\n",
    [`node_modules/${name}/package.json`]: {
      description: 'From node_modules',
      name,
      sigil: { extension: './extension.mjs' },
      version: '1.0.0',
    },
    ...files,
  });
}

describe('a package name in extensions', () => {
  it('should be found in the node_modules of the base directory', () => {
    const dir = app('name', 'cli-auth');

    expect(readExtension('auth', { path: 'cli-auth' }, dir)).toMatchObject({
      desc: 'From node_modules',
      kind: 'sigil',
      name: 'auth',
      path: realpathSync(join(dir, 'node_modules', 'cli-auth')),
    });
  });

  it('should be found when it is scoped', () => {
    const dir = app('scoped', '@acme/cli-auth');

    expect(inspectExtension('@acme/cli-auth', dir)).toMatchObject({
      kind: 'sigil',
      name: 'cli-auth',
      path: realpathSync(join(dir, 'node_modules', '@acme', 'cli-auth')),
    });
  });

  it('should be found from a directory below the one that has node_modules', () => {
    const dir = app('ancestor', 'cli-auth', { 'dist/chunks/.keep': '' });

    expect(inspectExtension('cli-auth', join(dir, 'dist', 'chunks')).kind).toBe('sigil');
  });

  it('should prefer the nearest node_modules, as require() does', () => {
    const dir = app('nearest', 'cli-auth', {
      'inner/node_modules/cli-auth/bin.mjs': '',
      'inner/node_modules/cli-auth/package.json': { bin: './bin.mjs', name: 'cli-auth' },
    });

    expect(inspectExtension('cli-auth', join(dir, 'inner')).kind).toBe('node');
    expect(inspectExtension('cli-auth', dir).kind).toBe('sigil');
  });

  it('should be read from a package whose exports leave out its package.json', () => {
    const dir = tree('exports', {
      'node_modules/closed/bin.mjs': '',
      'node_modules/closed/package.json': {
        bin: './bin.mjs',
        exports: { '.': './bin.mjs' },
        name: 'closed',
      },
    });

    expect(inspectExtension('closed', dir)).toMatchObject({ kind: 'node', name: 'closed' });
  });

  it('should be the real directory when node_modules links to it, the way a package manager does', () => {
    const store = sigilPackage('linked', { name: 'linked' });
    const dir = tree('link', { 'node_modules/.keep': '' });
    symlinkSync(store, join(dir, 'node_modules', 'linked'), 'junction');

    expect(inspectExtension('linked', dir).path).toBe(realpathSync(store));
  });

  it('should be refused, naming where it looked, when it is not installed', () => {
    const dir = tree('missing', { 'node_modules/.keep': '' });
    const err = refusal('not-installed', dir);

    expect(err).toBeInstanceOf(ExtensionError);
    expect(err.message).toContain('is a package name and is not in any node_modules from');
    expect(err.message).toContain(dir);
  });

  it('should be refused when a file is called that, because node_modules holds packages', () => {
    const dir = tree('file', { 'node_modules/cli-auth': '' });

    expect(refusal('cli-auth', dir)).toBeInstanceOf(ExtensionError);
  });

  it('should be refused with a version, since the version mounted is the one installed', () => {
    const dir = app('version', 'cli-auth');

    expect(refusal('cli-auth@1.0.0', dir).message).toContain('has a version in it');
  });

  it('should be refused as a URL, which a mount does not fetch', () => {
    expect(refusal('https://example.com/ext.tgz').message).toContain('is a URL');
  });

  it.each([
    'https://user:hunter2@example.com/ext.tgz',
    'https://example.com/ext.tgz?sig=hunter2',
    'ext@https://user:hunter2@example.com/ext.tgz',
    // the WHATWG parser reads each of these as an authority (SIG-1067)
    'https:user:hunter2@example.com/ext.tgz',
    'https:/user:hunter2@example.com/ext.tgz',
    'https:\\\\user:hunter2@example.com/ext.tgz',
    'wss:user:hunter2@example.com/ext.tgz',
    'ftp:user:hunter2@example.com/ext.tgz?sig=hunter2',
  ])('should not echo a secret in a URL it refuses: %s', (value) => {
    const err = refusal(value);

    expect(err).toBeInstanceOf(ExtensionError);
    expect(err.message).not.toContain('hunter2');
  });

  it('should show a path with a # or a ? in it whole, since only an address is redacted', () => {
    const dir = tree('hash', {});

    expect(refusal(join(dir, 'a#b?c')).message).toContain(`a#b?c`);
  });

  it('should be refused when it is neither a path nor a name, saying how to write each', () => {
    // a slash in a name that is not scoped: what a relative path looks like with no ./ on it
    const err = refusal('extensions/greeter');

    expect(err).toBeInstanceOf(ExtensionError);
    expect(err.message).toContain('neither a path nor a package name');
    expect(err.message).toContain('./name');
  });

  it.each([
    '~user',
    'ftp://example.com/x',
    'git+http://example.com/o/r.git',
    'git://example.com/o/r.git',
    'x@github:o/r',
  ])('should say why %j is refused without talking about installing (SIG-1024)', (declared) => {
    const err = refusal(declared);

    expect(err.message).toContain('neither a path nor a package name (');
    expect(err.message).not.toMatch(/install/i);
  });

  it('should leave a path a path, which never looks in node_modules', () => {
    const dir = sigilPackage('paths', { name: 'by-path' });
    // beside it, a package of the same name as the directory: a path must not reach it
    const decoy = tree('decoy', {
      [`node_modules/${basename(dir)}/bin.mjs`]: '',
      [`node_modules/${basename(dir)}/package.json`]: { bin: './bin.mjs', name: 'decoy' },
    });

    expect(inspectExtension(dir, decoy).path).toBe(dir);
    expect(inspectExtension(`../${basename(dir)}`, join(dirname(dir), 'x')).path).toBe(dir);
    expect(inspectExtension(basename(dir), decoy)).toMatchObject({ kind: 'node', name: 'decoy' });
    expect(() => inspectExtension(`./${basename(dir)}`, decoy)).toThrow(ExtensionError);
  });

  it('should read a file: URL as the path it names', () => {
    const dir = sigilPackage('file-url');

    expect(inspectExtension(pathToFileURL(dir).href).path).toBe(dir);
  });

  it('should be mounted, listed from its manifest without importing it, and run when argv names it', async () => {
    const imports = `sigilPackageNames${process.pid}`;
    const dir = tree('end-to-end', {
      'node_modules/@acme/cli-auth/extension.mjs': `(globalThis.${imports} ??= []).push('imported');
        export default { commands: { hello: { run() { console.log('hello from the package'); } } } };`,
      'node_modules/@acme/cli-auth/package.json': {
        description: 'From node_modules',
        name: '@acme/cli-auth',
        sigil: { extension: './extension.mjs' },
      },
    });
    const schema = { baseDir: dir, extensions: { auth: '@acme/cli-auth' }, name: 'host' };
    const help: string[] = [];

    await main({
      argv: ['--help'],
      schema,
      settings: { errorHandler: false },
      stdout: { write: (text) => help.push(text) },
    });

    expect(help.join('')).toMatch(/^ {2}auth +From node_modules$/mu);
    expect(recorded(imports)).toStrictEqual([]);

    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await main({ argv: ['auth', 'hello'], schema, settings: { errorHandler: false } });
      expect(spy).toHaveBeenCalledWith('hello from the package');
    } finally {
      spy.mockRestore();
    }
    expect(recorded(imports)).toStrictEqual(['imported']);
  });
});

describe('a package name, in the places that read one', () => {
  it('should not be looked for inside a directory that is itself a node_modules', () => {
    const dir = app('nested', 'cli-auth', {
      'node_modules/node_modules/cli-auth/bin.mjs': '',
      'node_modules/node_modules/cli-auth/package.json': { bin: './bin.mjs', name: 'cli-auth' },
    });

    // from inside node_modules, the package beside it is the one found: never node_modules/node_modules
    expect(inspectExtension('cli-auth', join(dir, 'node_modules')).kind).toBe('sigil');
  });

  it('should be an absolute path from installedExtensions() given a relative directory, which is a path and not a name', () => {
    const dir = tree('installed-relative', {
      'store/deploy/extension.json': { format: 1, path: 'pkg' },
      'store/deploy/pkg/bin.mjs': '',
      'store/deploy/pkg/package.json': { bin: './bin.mjs', name: 'pkg' },
    });
    // relative to the working directory, which a test cannot change from a worker
    const store = join(relative(process.cwd(), dir), 'store');

    const found = installedExtensions(store);
    const deploy = found.deploy as { path: string };

    expect(deploy.path).toBe(join(dir, 'store', 'deploy', 'pkg'));
    expect(inspectExtension(deploy.path).kind).toBe('node');
  });
});

describe('a package name, found the way require() finds one', () => {
  it('should be looked for from the real path of a base directory that is a link', () => {
    const real = tree('real-base', {
      'app/.keep': '',
      'node_modules/cli-auth/extension.mjs': 'export default {};',
      'node_modules/cli-auth/package.json': {
        name: 'cli-auth',
        sigil: { extension: './extension.mjs' },
      },
    });
    const links = tree('link-base', {
      'node_modules/cli-auth/bin.mjs': '',
      'node_modules/cli-auth/package.json': { bin: './bin.mjs', name: 'cli-auth' },
    });
    symlinkSync(join(real, 'app'), join(links, 'app'), 'junction');

    // the link's own parent holds a different package of that name; the target's parent is the one
    expect(inspectExtension('cli-auth', join(links, 'app')).kind).toBe('sigil');
  });

  // a file symlink needs a privilege on Windows that a junction does not
  it.skipIf(process.platform === 'win32')(
    'should refuse an entry that is there and cannot be read, and not use a parent copy',
    () => {
      const dir = tree('loop', {
        'app/node_modules/.keep': '',
        'node_modules/cli-auth/bin.mjs': '',
        'node_modules/cli-auth/package.json': { bin: './bin.mjs', name: 'cli-auth' },
      });
      // a link that points at itself: stat() says ELOOP, and the copy above must not answer
      const entry = join(dir, 'app', 'node_modules', 'cli-auth');
      symlinkSync(entry, entry);

      expect(refusal('cli-auth', join(dir, 'app')).message).toContain('which cannot be read');
    }
  );

  it('should say why http:// and a git source are not read', () => {
    expect(refusal('http://example.com/ext.tgz').message).toContain('only https URLs');
    expect(refusal('git+https://github.com/acme/ext.git').message).toContain('git sources');
    // `extensions install` reads these as a repository, and a mount still reads only what is on disk
    expect(refusal('github:acme/ext').message).toContain('git sources');
    expect(refusal('git@example.com:acme/ext.git').message).toContain('git sources');
  });
});

// SIG-1042: `sigil build` resolves a package name when it builds, and asks this instead of deciding
describe('extensionPackageName()', () => {
  it.each([
    ['sigil-1042-nope', 'sigil-1042-nope'],
    ['@acme/sigil-1042-nope', '@acme/sigil-1042-nope'],
    ['npm:sigil-1042-nope', 'sigil-1042-nope'],
    ['./sigil-1042-nope', undefined],
    ['/opt/sigil-1042-nope', undefined],
    ['~/sigil-1042-nope', undefined],
    ['sigil-1042-nope@1.0.0', undefined],
    ['sigil-1042-nope.tgz', undefined],
    ['acme/sigil-1042-nope', undefined],
    ['github:acme/sigil-1042-nope', undefined],
    ['https://example.com/sigil-1042-nope.tgz', undefined],
    ['http://example.com/sigil-1042-nope.tgz', undefined],
    ['file:///sigil-1042-nope', undefined],
    ['file:./sigil-1042-nope', undefined],
    ['~acme', undefined],
    ['', undefined],
    [' sigil-1042-nope', undefined],
  ])('should read %j as the package %j', (declared, name) => {
    expect(extensionPackageName(declared)).toBe(name);
  });

  // the rule has one definition, and this is what keeps it so: whatever `locate()` looks for as a
  // package this calls one, and whatever it refuses or reads as a path this does not
  it.each([
    'sigil-1042-nope',
    '@acme/sigil-1042-nope',
    'npm:sigil-1042-nope',
    './sigil-1042-nope',
    'sigil-1042-nope@1.0.0',
    'sigil-1042-nope.tgz',
    'acme/sigil-1042-nope',
    'github:acme/sigil-1042-nope',
    'https://example.com/sigil-1042-nope.tgz',
    '~acme',
  ])('should agree with what a mount looks for in node_modules: %s', (declared) => {
    const dir = tree('agree', { 'keep.txt': '' });
    const looksForPackage = refusal(declared, dir).message.includes(
      'is a package name and is not in any node_modules'
    );

    expect(extensionPackageName(declared) !== undefined).toBe(looksForPackage);
  });
});

describe('a package name, found in the places only require() reads', () => {
  /** `NODE_PATH` as the shell would write it: directories joined with the platform's delimiter. */
  function nodePath(...dirs: string[]): void {
    vi.stubEnv('NODE_PATH', dirs.join(delimiter));
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should be found in NODE_PATH when no node_modules above the base directory has it', () => {
    const dir = tree('node-path-app', { 'node_modules/.keep': '' });

    expect(() => inspectExtension('@acme/cli-auth', dir)).toThrow(ExtensionError);

    const real = tree('node-path-real', {
      'modules/@acme/cli-auth/bin.mjs': '',
      'modules/@acme/cli-auth/package.json': { bin: './bin.mjs', name: '@acme/cli-auth' },
    });
    nodePath(join(real, 'modules'));

    expect(inspectExtension('@acme/cli-auth', dir)).toMatchObject({
      kind: 'node',
      path: realpathSync(join(real, 'modules', '@acme', 'cli-auth')),
    });
  });

  it('should come after the node_modules walk, as it does for require()', () => {
    const dir = app('node-path-order', 'cli-auth');
    const elsewhere = tree('node-path-elsewhere', {
      'modules/cli-auth/bin.mjs': '',
      'modules/cli-auth/package.json': { bin: './bin.mjs', name: 'cli-auth' },
    });
    nodePath(join(elsewhere, 'modules'));

    expect(inspectExtension('cli-auth', dir).kind).toBe('sigil');
  });

  it('should read each entry in order, skipping an empty one and one that holds nothing', () => {
    const dir = tree('node-path-list', { 'node_modules/.keep': '' });
    const empty = tree('node-path-empty', { '.keep': '' });
    const holder = tree('node-path-holder', {
      'cli-auth/bin.mjs': '',
      'cli-auth/package.json': { bin: './bin.mjs', name: 'cli-auth' },
    });
    nodePath(empty, '', holder);

    expect(inspectExtension('cli-auth', dir).path).toBe(realpathSync(join(holder, 'cli-auth')));
  });

  it('should still be refused, as a package that is not installed, when NODE_PATH has nothing', () => {
    const dir = tree('node-path-none', { 'node_modules/.keep': '' });
    nodePath(tree('node-path-nothing', { '.keep': '' }), '');

    expect(refusal('cli-auth', dir).message).toContain('is not in any node_modules from');
  });
});

describe("a package name under Yarn Plug'n'Play", () => {
  /**
   * Yarn's runtime answers to `process.versions.pnp` and to a `pnpapi` module, neither of which
   * a test run has. `pnpapi` is written as a package under the base directory's own
   * `node_modules`, which is where `createRequire()` looks for any module, so the code under
   * test asks for it the way it would of Yarn and nothing is stubbed in the source.
   */
  function withPnp<T>(run: () => T): T {
    Object.defineProperty(process.versions, 'pnp', { configurable: true, value: '3' });
    try {
      return run();
    } finally {
      delete (process.versions as Record<string, unknown>)['pnp'];
    }
  }

  /** An app with no `node_modules` for the package, a `pnpapi` that answers `answers`. */
  function pnpApp(prefix: string, body: string): { asked: string; dir: string; store: string } {
    const asked = `sigilPnp${prefix.replaceAll(/\W/gu, '')}${process.pid}`;
    const store = sigilPackage(`${prefix}-store`, { name: 'cli-auth' });
    const dir = tree(`${prefix}-app`, {
      'node_modules/pnpapi/index.js': `module.exports = { resolveToUnqualified(request, issuer) {
        (globalThis.${asked} ??= []).push([request, issuer]);
        ${body.replaceAll('STORE', JSON.stringify(store))}
      } };`,
      'node_modules/pnpapi/package.json': { main: './index.js', name: 'pnpapi' },
    });
    return { asked, dir, store };
  }

  it('should be the directory Yarn answers with, asked of the base directory as an issuer', () => {
    const { asked, dir, store } = pnpApp('pnp-found', 'return STORE;');

    const found = withPnp(() => inspectExtension('cli-auth', dir));

    expect(found.path).toBe(realpathSync(store));
    expect(recorded(asked)).toStrictEqual([['cli-auth', `${realpathSync(dir)}${sep}`]]);
  });

  it('should not be asked of Yarn when Yarn is not what is running', () => {
    const { asked, dir } = pnpApp('pnp-absent', 'return STORE;');

    expect(refusal('cli-auth', dir).message).not.toContain("Yarn Plug'n'Play");
    expect(recorded(asked)).toStrictEqual([]);
  });

  it('should say what Yarn said when it refuses the name', () => {
    const { dir } = pnpApp(
      'pnp-refused',
      "throw new Error('cli-auth tried to access nothing\\n\\nRequired by: ' + issuer);"
    );

    const err = withPnp(() => refusal('cli-auth', dir));

    expect(err).toBeInstanceOf(ExtensionError);
    // the first paragraph is the reason, and the rest names the issuer
    expect(err.message).toContain("(Yarn Plug'n'Play: cli-auth tried to access nothing)");
    expect(err.message).not.toContain('Required by');
  });

  it('should fall back to node_modules when Yarn does not cover the directory', () => {
    const { dir } = pnpApp('pnp-fallback', 'return null;');
    const holder = join(dir, 'node_modules', 'cli-auth');
    mkdirSync(holder, { recursive: true });
    writeFileSync(join(holder, 'bin.mjs'), '');
    writeFileSync(
      join(holder, 'package.json'),
      JSON.stringify({ bin: './bin.mjs', name: 'cli-auth' })
    );

    expect(withPnp(() => inspectExtension('cli-auth', dir))).toMatchObject({
      kind: 'node',
      path: realpathSync(holder),
    });
  });

  it('should go on to node_modules when Yarn refuses a name that the walk can find', () => {
    const { dir } = pnpApp('pnp-throws', "throw new Error('not declared');");
    const holder = join(dir, 'node_modules', 'cli-auth');
    mkdirSync(holder, { recursive: true });
    writeFileSync(join(holder, 'bin.mjs'), '');
    writeFileSync(
      join(holder, 'package.json'),
      JSON.stringify({ bin: './bin.mjs', name: 'cli-auth' })
    );

    expect(withPnp(() => inspectExtension('cli-auth', dir)).path).toBe(realpathSync(holder));
  });

  it('should say nothing of Yarn when its module cannot be loaded for the base directory', () => {
    const dir = tree('pnp-outside', { 'node_modules/.keep': '' });

    const err = withPnp(() => refusal('cli-auth', dir));

    expect(err.message).toContain('is not in any node_modules from');
    expect(err.message).not.toContain("Yarn Plug'n'Play");
  });

  it('should not take a file for a package, as Yarn answers outside the tree it covers', () => {
    const { dir } = pnpApp('pnp-file', "return require('node:path').join(__dirname, 'index.js');");

    expect(withPnp(() => refusal('cli-auth', dir)).message).toContain(
      'is not in any node_modules from'
    );
  });

  // a link that points at itself needs a privilege on Windows that a junction does not give
  it.skipIf(process.platform === 'win32')(
    'should stop at what Yarn names when it cannot be read, as the walk does',
    () => {
      const holder = tree('pnp-loop', { '.keep': '' });
      const loop = join(holder, 'cli-auth');
      symlinkSync(loop, loop);
      const { dir } = pnpApp('pnp-unreadable', `return ${JSON.stringify(loop)};`);

      const err = withPnp(() => refusal('cli-auth', dir));

      expect(err).toBeInstanceOf(ExtensionError);
      expect(err.message).toContain('which cannot be read');
    }
  );

  it('should leave a path a path, which Yarn is never asked about', () => {
    const { asked, dir, store } = pnpApp('pnp-path', 'return STORE;');

    expect(withPnp(() => inspectExtension(store, dir).path)).toBe(store);
    expect(recorded(asked)).toStrictEqual([]);
  });
});
