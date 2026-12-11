import { installedExtensions } from '../../../src/extensions/index.js';
import {
  installExtension,
  linkExtension,
  uninstallExtension,
} from '../../../src/extensions/install/index.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { tgz, type Member } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { answer, pkg, readRecords, sigilPkg, sri } from './helpers.js';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Installing from sources that are on this machine: a `.tgz`, a `file:` URL, a
 * directory. No network in anything here -- `fetch` is stubbed in the file next
 * to this one, for the sources that need it.
 *
 * Every claim about the store is made through `readRecords()`, which lists the
 * directory and parses `extension.json` itself, so a test that passes is a test
 * that the record is what `installedExtensions()` reads and not that the installer
 * agrees with its own reader.
 */

let box: string;
let dir: string;

beforeEach(() => {
  box = tempDir('sigil-ext-install-');
  dir = join(box, 'extensions');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Writes a tarball into the box and returns its path. */
function pack(name: string, members: readonly Member[]): string {
  const at = join(box, name);

  writeFileSync(at, tgz(members));

  return at;
}

/** The entries of a directory that are not hidden, sorted. */
function names(at: string): string[] {
  return readdirSync(at).sort();
}

/** What is in the store, which should be only what an install meant to leave. */
function listing(): string[] {
  return existsSync(dir) ? readdirSync(dir).sort() : [];
}

describe('installExtension() from a .tgz', () => {
  it('should extract it under <mount>/<version> and write the record installedExtensions() reads', async () => {
    const file = pack(
      'deploy-1.4.0.tgz',
      sigilPkg('@acme/deploy', '1.4.0', { description: 'Deploy things' })
    );

    const installed = await installExtension(file, { dir });

    expect(installed.mount).toBe('deploy');
    expect(installed.dir).toBe(join(dir, 'deploy', '1.4.0'));
    expect(readRecords(dir)).toEqual({
      deploy: {
        desc: 'Deploy things',
        format: 1,
        kind: 'sigil',
        linked: false,
        name: '@acme/deploy',
        path: '1.4.0',
        source: { path: file, type: 'file' },
        version: '1.4.0',
      },
    });
    expect(installed.record).toEqual(readRecords(dir).deploy);
    // and what the mount reads back from it, which is the point of the record
    expect(installedExtensions(dir)).toEqual({
      deploy: { desc: 'Deploy things', path: join(dir, 'deploy', '1.4.0') },
    });
    expect(names(join(dir, 'deploy'))).toEqual(['1.4.0', 'extension.json']);
    expect(readFileSync(join(dir, 'deploy', '1.4.0', 'dist', 'extension.mjs'), 'utf-8')).toContain(
      'an extension'
    );
  });

  it('should install the same thing from a file: URL', async () => {
    const file = pack('deploy.tgz', sigilPkg('deploy', '2.0.0'));

    const installed = await installExtension(pathToFileURL(file).href, { dir });

    expect(installed.mount).toBe('deploy');
    // the record names the file, as a path, whichever way it was spelled
    expect(readRecords(dir).deploy!.source).toEqual({ path: file, type: 'file' });
  });

  it('should install a package that has no wrapping directory', async () => {
    const file = pack(
      'flat.tgz',
      pkg({ name: 'flat', version: '1.0.0', sigil: { extension: './e.mjs' } }, { 'e.mjs': 'x' }, '')
    );

    await installExtension(file, { dir });

    expect(existsSync(join(dir, 'flat', '1.0.0', 'e.mjs'))).toBe(true);
  });

  it('should name a version directory by content hash when the package has no version', async () => {
    const file = pack('nover.tgz', sigilPkg('nover'));

    const installed = await installExtension(file, { dir });
    const { version, path } = installed.record;

    expect(version).toMatch(/^sha256-[0-9a-f]{12}$/);
    expect(path).toBe(version);

    // the same bytes are the same name
    await uninstallExtension('nover', { dir });
    expect((await installExtension(file, { dir })).record.version).toBe(version);
  });

  it('should refuse a version that cannot name a directory, and leave nothing', async () => {
    for (const version of ['../x', 'a/b', '.', '', 'x\u0000y', 'nul', 'COM1.x', 'extension.json']) {
      const file = pack('bad.tgz', sigilPkg('bad', version));

      await expect(installExtension(file, { dir }), JSON.stringify(version)).rejects.toThrow(
        /cannot be used to name a directory/
      );
    }

    expect(listing()).toEqual([]);
  });

  it('should refuse a name that cannot be a mount, naming --name as the way out', async () => {
    for (const name of ['@acme/..', '@acme/.hidden', '@acme/con', '@acme/a b', '@acme/a\\b']) {
      const file = pack('odd.tgz', sigilPkg(name, '1.0.0'));

      await expect(installExtension(file, { dir }), name).rejects.toThrow(
        /cannot be the name of an extension.*--name/
      );
    }

    expect(listing()).toEqual([]);
  });

  it('should take --name as the mount, and the package as given', async () => {
    const file = pack('deploy.tgz', sigilPkg('@acme/deploy', '1.0.0'));

    await installExtension(file, { dir, name: 'ship' });

    expect(Object.keys(readRecords(dir))).toEqual(['ship']);
    expect(readRecords(dir).ship!.name).toBe('@acme/deploy');
  });

  it('should need --name for a package that has no name', async () => {
    const file = pack(
      'anon.tgz',
      pkg({ version: '1.0.0', sigil: { extension: './e.mjs' } }, { 'e.mjs': 'x' })
    );

    await expect(installExtension(file, { dir })).rejects.toThrow(
      /Say what to call it with --name/
    );

    await installExtension(file, { dir, name: 'anon' });
    expect(readRecords(dir).anon!.name).toBe('anon');
  });

  it('should refuse something that is not there, and something that is not an archive', async () => {
    await expect(installExtension(join(box, 'nope.tgz'), { dir })).rejects.toThrow(
      /no such file or directory/
    );

    const junk = join(box, 'junk.tgz');

    writeFileSync(junk, 'not a tarball '.repeat(200));
    await expect(installExtension(junk, { dir })).rejects.toThrow(/not a tar archive/);
    expect(listing()).toEqual([]);
  });

  it('should leave nothing behind when the archive is refused', async () => {
    const file = pack('evil.tgz', [
      ...sigilPkg('evil', '1.0.0'),
      { data: '/etc/passwd', path: 'package/dist/link', type: '2' },
    ]);

    await expect(installExtension(file, { dir })).rejects.toThrow(/symbolic link/);
    expect(listing()).toEqual([]);
  });

  it('should leave nothing behind when the package is refused after it was extracted', async () => {
    const file = pack('nobin.tgz', pkg({ name: 'nobin', version: '1.0.0' }));

    await expect(installExtension(file, { dir })).rejects.toThrow(
      /no "sigil.extension" and no "bin"/
    );
    // no mount, and no scratch directory either
    expect(listing()).toEqual([]);
  });

  it('should name the package and not the scratch directory it was unpacked in', async () => {
    const file = pack('nobin.tgz', pkg({ name: 'nobin', version: '1.0.0' }));
    const bare = pack('bare.tgz', [{ data: 'x', path: 'package/readme.txt' }]);

    await expect(installExtension(bare, { dir })).rejects.toThrow(
      /^the package has no package.json/
    );
    await expect(installExtension(file, { dir })).rejects.not.toThrow(/\.partial-/);
    await expect(installExtension(bare, { dir })).rejects.not.toThrow(/\.partial-/);
  });

  it('should name the extensions directory, and not a scratch one, when it cannot be made', async () => {
    const file = pack('ext.tgz', sigilPkg('ext', '1.0.0'));
    const blocker = join(box, 'blocker');

    writeFileSync(blocker, "a file where the directory's parent should be");

    const thrown = await installExtension(file, { dir: join(blocker, 'extensions') }).catch(
      (error: unknown) => error
    );

    expect(thrown).toBeInstanceOf(CLIError);
    expect((thrown as Error).message).toContain('Cannot write to the extensions directory');
    expect((thrown as Error).message).toContain(join(blocker, 'extensions'));
    expect((thrown as Error).message).not.toMatch(/\.partial|mkdtemp/);
  });

  it('should name the package, and not the scratch directory, when a file cannot be written into it', async () => {
    const file = pack('clash.tgz', [
      ...sigilPkg('clash', '1.0.0'),
      { data: 'file', path: 'package/a' },
      { data: 'x', path: 'package/a/b' },
    ]);

    const thrown = await installExtension(file, { dir }).catch((error: unknown) => error);

    expect((thrown as Error).message).toMatch(/^Could not extract "package\/a\/b": .*the package/);
    expect((thrown as Error).message).not.toContain('.partial');
    expect(listing()).toEqual([]);
  });

  it('should install what a macOS tar packed, AppleDouble files and all', async () => {
    const file = pack('mac.tgz', [
      { data: 'meta', path: '._package' },
      ...sigilPkg('mac', '1.0.0'),
      { data: 'meta', path: 'package/._package.json' },
    ]);

    expect((await installExtension(file, { dir })).record.name).toBe('mac');
  });
});

describe('what kind it is', () => {
  it('should be node for a bin that is a script, and executable for one that is not', async () => {
    await installExtension(
      pack(
        'n.tgz',
        pkg({ bin: './cli.mjs', name: 'n', version: '1.0.0' }, { 'cli.mjs': 'console.log(1)' })
      ),
      { dir }
    );
    await installExtension(
      pack(
        'e.tgz',
        pkg({ bin: { e: 'bin/e' }, name: 'e', version: '1.0.0' }, { 'bin/e': '#!/bin/sh\n' })
      ),
      { dir }
    );
    await installExtension(
      pack(
        'o.tgz',
        pkg(
          { bin: { a: 'a.js', o: 'o.js' }, name: 'o', version: '1.0.0' },
          { 'a.js': '', 'o.js': '' }
        )
      ),
      { dir }
    );

    const kinds = Object.fromEntries(
      Object.entries(readRecords(dir)).map(([mount, record]) => [mount, record.kind])
    );

    expect(kinds).toEqual({ e: 'executable', n: 'node', o: 'node' });
  });

  it('should count a bin in a directory whose name begins with two dots as inside', async () => {
    // `..bin` is a name, not the way up out of the package
    await installExtension(
      pack(
        'dots.tgz',
        pkg({ bin: './..bin/cli.js', name: 'dots', version: '1.0.0' }, { '..bin/cli.js': '' })
      ),
      { dir }
    );

    expect(readRecords(dir).dots!.kind).toBe('node');
  });

  it('should refuse several bins when none is named for the package', async () => {
    await expect(
      installExtension(
        pack(
          'x.tgz',
          pkg(
            { bin: { a: 'a.js', b: 'b.js' }, name: 'x', version: '1.0.0' },
            { 'a.js': '', 'b.js': '' }
          )
        ),
        { dir }
      )
    ).rejects.toThrow(/none is named for the package/);
  });

  it('should prefer sigil.extension over a bin', async () => {
    await installExtension(
      pack(
        'both.tgz',
        pkg(
          { bin: './cli.mjs', name: 'both', sigil: { extension: './ext.mjs' }, version: '1.0.0' },
          { 'cli.mjs': '', 'ext.mjs': '' }
        )
      ),
      { dir }
    );

    expect(readRecords(dir).both!.kind).toBe('sigil');
  });

  it('should refuse a .cmd or a .bat, since a shell would change the arguments', async () => {
    for (const bin of ['./tool.cmd', './tool.BAT']) {
      await expect(
        installExtension(
          pack('c.tgz', pkg({ bin, name: 'c', version: '1.0.0' }, { [bin.slice(2)]: '' })),
          { dir }
        )
      ).rejects.toThrow(/cannot start without a shell/);
    }
  });

  it('should refuse a manifest that names a file the package does not hold', async () => {
    await expect(
      installExtension(
        pack('m.tgz', pkg({ name: 'm', sigil: { extension: './gone.mjs' }, version: '1.0.0' })),
        { dir }
      )
    ).rejects.toThrow(/"sigil.extension" module as .*gone\.mjs, which is not a file/);
  });

  it('should refuse a manifest that names a file outside the package', async () => {
    // a file that is there, so it is the place and not the absence that is refused
    await expect(
      installExtension(pack('m.tgz', pkg({ bin: process.execPath, name: 'm', version: '1.0.0' })), {
        dir,
      })
    ).rejects.toThrow(/not inside the package/);
    await expect(
      installExtension(pack('m.tgz', pkg({ bin: '../outside.js', name: 'm', version: '1.0.0' })), {
        dir,
      })
    ).rejects.toThrow(/which is not a file/);
    expect(listing()).toEqual([]);
  });
});

// a package whose dependencies are not inside it is `dependencies.test.ts`'s, which gives
// it a package manager of its own: a test here that reached `PATH` would run the real one
describe('dependencies', () => {
  it('should accept one whose dependencies it carries', async () => {
    const file = pack('d.tgz', [
      ...sigilPkg('d', '1.0.0', { dependencies: { left: '^1', '@s/scoped': '^1' } }),
      { data: '{"name":"left"}', path: 'package/node_modules/left/package.json' },
      { data: '{"name":"@s/scoped"}', path: 'package/node_modules/@s/scoped/package.json' },
    ]);

    await installExtension(file, { dir });
    expect(readRecords(dir).d).toBeDefined();
  });

  it('should refuse a dependency whose name is a path', async () => {
    const file = pack('d.tgz', sigilPkg('d', '1.0.0', { dependencies: { '../x': '1' } }));

    await expect(installExtension(file, { dir })).rejects.toThrow(
      /depends on \.\.\/x, which is not a name/
    );
  });
});

describe('the name a mount is taken by', () => {
  it('should replace the same package without --force, which is an upgrade', async () => {
    await installExtension(pack('a.tgz', sigilPkg('deploy', '1.0.0')), { dir });
    await installExtension(pack('b.tgz', sigilPkg('deploy', '1.1.0')), { dir });

    expect(readRecords(dir).deploy!.version).toBe('1.1.0');
  });

  it('should refuse a different package under a taken name, and keep the first', async () => {
    await installExtension(pack('a.tgz', sigilPkg('deploy', '1.0.0')), { dir });

    await expect(
      installExtension(pack('b.tgz', sigilPkg('@evil/deploy', '9.0.0')), { dir })
    ).rejects.toThrow(/"deploy" is already installed, as deploy.*--force.*--name/);

    expect(readRecords(dir).deploy!.name).toBe('deploy');
    expect(names(join(dir, 'deploy'))).toEqual(['1.0.0', 'extension.json']);
  });

  it('should replace a different package with --force, and remove what it had', async () => {
    await installExtension(pack('a.tgz', sigilPkg('deploy', '1.0.0')), { dir });
    await installExtension(pack('b.tgz', sigilPkg('@evil/deploy', '9.0.0')), { dir, force: true });

    expect(readRecords(dir).deploy).toMatchObject({ name: '@evil/deploy', path: '9.0.0' });
    expect(names(join(dir, 'deploy'))).toEqual(['9.0.0', 'extension.json']);
  });

  it("should replace a record that cannot be read, which is the installer's own file", async () => {
    mkdirSync(join(dir, 'deploy'), { recursive: true });
    writeFileSync(join(dir, 'deploy', 'extension.json'), '{ not json');

    await installExtension(pack('a.tgz', sigilPkg('deploy', '1.0.0')), { dir });

    expect(readRecords(dir).deploy!.version).toBe('1.0.0');
  });
});

describe('an upgrade', () => {
  it('should extract beside the old version, move the record, then remove the old one', async () => {
    await installExtension(pack('a.tgz', sigilPkg('deploy', '1.0.0')), { dir });
    await installExtension(pack('b.tgz', sigilPkg('deploy', '1.1.0')), { dir });

    expect(names(join(dir, 'deploy'))).toEqual(['1.1.0', 'extension.json']);
  });

  it('should extract a reinstall of the current version beside it', async () => {
    await installExtension(pack('a.tgz', sigilPkg('deploy', '1.0.0')), { dir });

    const again = await installExtension(pack('b.tgz', sigilPkg('deploy', '1.0.0')), { dir });

    expect(again.record.path).toBe('1.0.0.1');
    expect(names(join(dir, 'deploy'))).toEqual(['1.0.0.1', 'extension.json']);
  });

  it('should sweep a version an earlier upgrade could not delete', async () => {
    // what Windows leaves when an executable in the old version was running
    await installExtension(pack('a.tgz', sigilPkg('deploy', '1.0.0')), { dir });
    mkdirSync(join(dir, 'deploy', '0.9.0'), { recursive: true });
    writeFileSync(join(dir, 'deploy', '0.9.0', 'stuck.exe'), 'x');

    await installExtension(pack('b.tgz', sigilPkg('deploy', '1.1.0')), { dir });

    expect(names(join(dir, 'deploy'))).toEqual(['1.1.0', 'extension.json']);
  });

  it('should leave the other mounts alone', async () => {
    await installExtension(pack('a.tgz', sigilPkg('a', '1.0.0')), { dir });
    await installExtension(pack('b.tgz', sigilPkg('b', '1.0.0')), { dir });
    await installExtension(pack('a2.tgz', sigilPkg('a', '2.0.0')), { dir });

    expect(Object.keys(readRecords(dir))).toEqual(['a', 'b']);
    expect(readRecords(dir).b!.version).toBe('1.0.0');
  });
});

describe('the scratch directory', () => {
  it('should sweep an hour-old one from an interrupted install and leave a fresh one', async () => {
    mkdirSync(join(dir, '.partial-old'), { recursive: true });
    mkdirSync(join(dir, '.partial-new'), { recursive: true });

    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);

    utimesSync(join(dir, '.partial-old'), old, old);

    await installExtension(pack('a.tgz', sigilPkg('a', '1.0.0')), { dir });

    expect(listing()).toEqual(['.partial-new', 'a']);
  });
});

describe('linking a directory', () => {
  /** A package directory somebody is writing. */
  function source(name = '@acme/dev', version = '0.1.0'): string {
    const at = join(box, 'src', name.replace(/\W/g, '_'));

    mkdirSync(join(at, 'dist'), { recursive: true });
    writeFileSync(
      join(at, 'package.json'),
      JSON.stringify({ name, sigil: { extension: './dist/e.mjs' }, version })
    );
    writeFileSync(join(at, 'dist', 'e.mjs'), 'export default {};');

    return at;
  }

  it('should record the absolute path and copy nothing', async () => {
    const at = source();
    const linked = await linkExtension(at, { dir });

    expect(linked.dir).toBe(at);
    expect(readRecords(dir)).toEqual({
      dev: {
        format: 1,
        kind: 'sigil',
        linked: true,
        name: '@acme/dev',
        path: at,
        source: { path: at, type: 'link' },
        version: '0.1.0',
      },
    });
    // the mount holds the record and nothing else: no copy, no symbolic link
    expect(names(join(dir, 'dev'))).toEqual(['extension.json']);
  });

  it('should be what installExtension() does with a directory, by path or by file: URL', async () => {
    const at = source('plain', '1.0.0');
    const url = source('viaurl', '1.0.0');

    expect((await installExtension(at, { dir })).record.linked).toBe(true);
    expect((await installExtension(pathToFileURL(url).href, { dir })).record).toMatchObject({
      linked: true,
      path: url,
    });
  });

  it('should refuse an integrity for a directory, which has nothing to verify', async () => {
    await expect(
      installExtension(source(), { dir, integrity: sri(Buffer.from('x')) })
    ).rejects.toThrow(/is a directory, which is used where it is/);
  });

  it('should refuse a file, and a directory that is not a package', async () => {
    await expect(linkExtension(join(box, 'nope'), { dir })).rejects.toThrow(
      /no such file or directory/
    );

    mkdirSync(join(box, 'empty'));
    await expect(linkExtension(join(box, 'empty'), { dir })).rejects.toThrow(/has no package.json/);

    writeFileSync(join(box, 'file.txt'), 'x');
    await expect(linkExtension(join(box, 'file.txt'), { dir })).rejects.toThrow(
      /is a file, and a link is a directory/
    );
  });

  it('should take --name, and refuse a different package under a taken name', async () => {
    await linkExtension(source('@acme/one'), { dir, name: 'shared' });

    await expect(linkExtension(source('@acme/two'), { dir, name: 'shared' })).rejects.toThrow(
      /already installed, as @acme\/one/
    );
  });

  it('should replace an install with a link and sweep the installed copy', async () => {
    await installExtension(pack('a.tgz', sigilPkg('@acme/dev', '1.0.0')), { dir });
    await linkExtension(source(), { dir });

    expect(readRecords(dir).dev!.linked).toBe(true);
    expect(names(join(dir, 'dev'))).toEqual(['extension.json']);
  });

  it('should record "unknown" for a package with no version', async () => {
    const at = join(box, 'nover');

    mkdirSync(at);
    writeFileSync(join(at, 'package.json'), JSON.stringify({ bin: 'cli.js', name: 'nover' }));
    writeFileSync(join(at, 'cli.js'), '');

    expect((await linkExtension(at, { dir })).record.version).toBe('unknown');
  });
});

describe('linking a directory that is in the store', () => {
  it('should refuse, because the store would clean it out', async () => {
    const inside = join(dir, 'inside', '1.0.0');

    mkdirSync(inside, { recursive: true });
    writeFileSync(join(inside, 'package.json'), JSON.stringify({ bin: 'cli.js', name: 'inside' }));
    writeFileSync(join(inside, 'cli.js'), '');

    await expect(linkExtension(inside, { dir, name: 'inside' })).rejects.toThrow(
      /is inside the directory "inside"/
    );
    expect(existsSync(join(inside, 'cli.js'))).toBe(true);
  });
});

describe('linking the directory the store keeps a mount in', () => {
  it('should refuse the mount directory itself, which is swept as well as what is under it', async () => {
    const mount = join(dir, 'itself');

    mkdirSync(mount, { recursive: true });
    writeFileSync(join(mount, 'package.json'), JSON.stringify({ bin: 'cli.js', name: 'itself' }));
    writeFileSync(join(mount, 'cli.js'), '');

    await expect(linkExtension(mount, { dir, name: 'itself' })).rejects.toThrow(
      /is inside the directory "itself"/
    );
    expect(existsSync(join(mount, 'cli.js'))).toBe(true);
  });
});

describe('a source that is neither a file nor a directory', () => {
  it.skipIf(process.platform === 'win32')('should be refused without being read', async () => {
    await expect(installExtension('/dev/null', { dir })).rejects.toThrow(
      /neither a file nor a directory/
    );
  });
});

describe('uninstallExtension()', () => {
  it('should remove an install, record and all', async () => {
    await installExtension(pack('a.tgz', sigilPkg('a', '1.0.0')), { dir });
    await uninstallExtension('a', { dir });

    expect(listing()).toEqual([]);
  });

  it('should remove a link without touching the directory it names', async () => {
    const at = join(box, 'linked');

    mkdirSync(at);
    writeFileSync(join(at, 'package.json'), JSON.stringify({ bin: 'cli.js', name: 'linked' }));
    writeFileSync(join(at, 'cli.js'), 'keep me');

    await linkExtension(at, { dir });
    await uninstallExtension('linked', { dir });

    expect(listing()).toEqual([]);
    expect(readFileSync(join(at, 'cli.js'), 'utf-8')).toBe('keep me');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'should say so when the record cannot be removed, and keep the extension installed',
    async () => {
      await installExtension(pack('a.tgz', sigilPkg('a', '1.0.0')), { dir });

      // a directory nothing can be removed from: what a locked file is on Windows
      chmodSync(join(dir, 'a'), 0o555);

      try {
        await expect(uninstallExtension('a', { dir })).rejects.toThrow(/Could not remove "a"/);
      } finally {
        chmodSync(join(dir, 'a'), 0o700);
      }

      expect(Object.keys(readRecords(dir))).toEqual(['a']);
    }
  );

  it('should refuse a name nothing is installed under, and a name that is not one', async () => {
    await expect(uninstallExtension('ghost', { dir })).rejects.toThrow(
      /No extension is installed as "ghost"/
    );
    await expect(uninstallExtension('..', { dir })).rejects.toThrow(
      /cannot be the name of an extension/
    );
    await expect(uninstallExtension('a/b', { dir })).rejects.toThrow(
      /cannot be the name of an extension/
    );
  });

  it("should not remove a directory that has no record, which is not the installer's", async () => {
    mkdirSync(join(dir, 'foreign'), { recursive: true });
    writeFileSync(join(dir, 'foreign', 'keep.txt'), 'x');

    await expect(uninstallExtension('foreign', { dir })).rejects.toThrow(
      /No extension is installed/
    );
    expect(existsSync(join(dir, 'foreign', 'keep.txt'))).toBe(true);
  });
});

describe('an integrity on a file', () => {
  it('should install when it matches, and record it', async () => {
    const members = sigilPkg('a', '1.0.0');
    const file = pack('a.tgz', members);
    const digest = sri(readFileSync(file));

    await installExtension(file, { dir, integrity: digest });

    expect(readRecords(dir).a!.source).toEqual({ integrity: digest, path: file, type: 'file' });
  });

  it('should refuse a mismatch before parsing anything, and say both digests', async () => {
    const file = pack('a.tgz', sigilPkg('a', '1.0.0'));
    const wrong = sri(Buffer.from('something else'));

    await expect(installExtension(file, { dir, integrity: wrong })).rejects.toThrow(
      new RegExp(`expected ${wrong.replace(/[+/]/g, '\\$&')}[\\s\\S]*got +sha512-`)
    );
    expect(listing()).toEqual([]);
  });

  it('should refuse an integrity it cannot read', async () => {
    await expect(
      installExtension(pack('a.tgz', sigilPkg('a', '1.0.0')), { dir, integrity: 'sha1-AAAA' })
    ).rejects.toThrow(/not an integrity this can check/);
  });
});

describe('a refusal is a CLIError, and what it quotes is escaped', () => {
  it('should not put a control character from the archive on the terminal', async () => {
    const file = pack('esc.tgz', [{ data: 'x', path: 'package/\u001b[31mred' }]);

    try {
      await installExtension(file, { dir });
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).not.toContain('\u001b');
      expect((error as Error).name).toBe('CLIError');
    }
  });
});

describe('a stubbed fetch is never reached by a local install', () => {
  it('should not touch the network for a file or a directory', async () => {
    const fetch = vi.fn(async () => answer('no', { status: 500 }));

    vi.stubGlobal('fetch', fetch);
    await installExtension(pack('a.tgz', sigilPkg('a', '1.0.0')), { dir });
    expect(fetch).not.toHaveBeenCalled();
  });
});
