import {
  extensionsCommand,
  installExtension,
  upgradeExtension,
} from '../../../src/extensions/install/index.js';
import { withMountLock } from '../../../src/extensions/install/lock.js';
import { runCommand } from '../../../src/testing/command.js';
import { tgz, type Member } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { answer, pkg, readRecords, sigilPkg, sri, withoutNpmConfig } from './helpers.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `extensions upgrade`, with no network: `fetch` is a table of answers, as in `remote.test.ts`,
 * and the packages are real tarballs, so an upgrade goes through the real reader, the real store
 * and the real lock.
 */

let box: string;
let dir: string;
let asked: string[];
let routes: Map<string, () => Response>;

beforeEach(() => {
  box = tempDir('sigil-ext-upgrade-');
  dir = join(box, 'extensions');
  asked = [];
  routes = new Map();
  withoutNpmConfig();

  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);

    const route = routes.get(url);

    return route ? route() : answer('not found', { status: 404 });
  });
});

afterEach(() => {
  expect(process.exitCode, 'a run left an exit code on the worker').toBeUndefined();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Runs `host extensions <argv>`. */
function run(...argv: string[]): ReturnType<typeof runCommand> {
  return runCommand({
    argv: ['extensions', ...argv],
    schema: { commands: { extensions: extensionsCommand({ dir }) }, name: 'host' },
  });
}

/** What the registry serves for a package: every version, and `latest` as the last. */
function publish(name: string, versions: Record<string, Member[]>): void {
  const listed: Record<string, object> = {};

  for (const [v, members] of Object.entries(versions)) {
    const bytes = tgz(members);
    const tarball = `https://registry.npmjs.org/${name}/-/${name}-${v}.tgz`;

    listed[v] = { dist: { integrity: sri(bytes), tarball } };
    routes.set(tarball, () => answer(bytes));
  }

  routes.set(`https://registry.npmjs.org/${encodeURIComponent(name)}`, () =>
    answer(
      JSON.stringify({
        'dist-tags': { latest: Object.keys(versions).at(-1) },
        name,
        versions: listed,
      })
    )
  );
}

/** What is asked of the network that is not a registry's packument. */
function downloads(): string[] {
  return asked.filter((url) => url.endsWith('.tgz'));
}

function record(mount: string): Record<string, any> {
  return readRecords(dir)[mount]!;
}

describe('extensions upgrade, an npm record', () => {
  it('should resolve the recorded spec again, and stay inside the range it was installed with', async () => {
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy@^1', { dir });

    publish('deploy', {
      '1.0.0': sigilPkg('deploy', '1.0.0'),
      '1.1.0': sigilPkg('deploy', '1.1.0'),
      '2.0.0': sigilPkg('deploy', '2.0.0'),
    });

    const ran = await run('upgrade');

    expect(ran.out).toBe('Upgraded deploy 1.0.0 -> 1.1.0 (sigil) from npm deploy@^1\n');
    expect(ran.err).toBe('');
    expect(ran.code).toBe(0);
    expect(record('deploy').version).toBe('1.1.0');
    expect(record('deploy').source.spec).toBe('deploy@^1');
    // the old version is swept: the record names the new one
    expect(readdirSync(join(dir, 'deploy')).sort()).toEqual(['1.1.0', 'extension.json']);
  });

  it('should ask the registry the record names, and not the one the environment names now', async () => {
    const registry = 'https://acme.test/npm';
    const serve = (versions: string[]): void => {
      const listed: Record<string, object> = {};

      for (const v of versions) {
        const bytes = tgz(sigilPkg('deploy', v));
        const tarball = `${registry}/deploy/-/deploy-${v}.tgz`;

        listed[v] = { dist: { integrity: sri(bytes), tarball } };
        routes.set(tarball, () => answer(bytes));
      }

      routes.set(`${registry}/deploy`, () =>
        answer(
          JSON.stringify({
            'dist-tags': { latest: versions.at(-1) },
            name: 'deploy',
            versions: listed,
          })
        )
      );
    };

    serve(['1.0.0']);
    await installExtension('deploy', { dir, registry });
    expect(record('deploy').source.registry).toBe(registry);

    serve(['1.0.0', '1.1.0']);
    // a public package of the same name, which is what today's configuration would find
    publish('deploy', { '9.0.0': sigilPkg('deploy', '9.0.0') });
    vi.stubEnv('npm_config_registry', 'https://registry.npmjs.org');
    asked.length = 0;

    const ran = await run('upgrade', 'deploy');

    expect(ran.err).toBe('');
    expect(ran.code).toBe(0);
    expect(record('deploy').version).toBe('1.1.0');
    expect(record('deploy').source.registry).toBe(registry);
    expect(asked.every((url) => url.startsWith(`${registry}/`))).toBe(true);
  });

  it('should refuse a record whose registry is not one, without saying what it holds', async () => {
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy', { dir });

    const file = join(dir, 'deploy', 'extension.json');
    const held = JSON.parse(readFileSync(file, 'utf-8'));

    held.source.registry = 'http://me:hunter2@acme.test/npm';
    writeFileSync(file, JSON.stringify(held));
    asked.length = 0;

    const ran = await run('upgrade', 'deploy');

    expect(ran.code).toBe(1);
    expect(ran.err).toContain("this extension's record");
    expect(ran.err).not.toContain('hunter2');
    expect(asked).toEqual([]);
    expect(record('deploy').version).toBe('1.0.0');
  });

  it('should say a package is up to date, and download nothing and write nothing', async () => {
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy', { dir });

    const before = readFileSync(join(dir, 'deploy', 'extension.json'), 'utf-8');

    asked.length = 0;

    const ran = await run('upgrade', 'deploy');

    expect(ran.out).toBe('deploy is up to date (1.0.0).\n');
    expect(ran.code).toBe(0);
    expect(downloads()).toEqual([]);
    expect(readFileSync(join(dir, 'deploy', 'extension.json'), 'utf-8')).toBe(before);
  });

  it('should upgrade the mount an extension was given with --name, not the package name', async () => {
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy', { dir, name: 'ship' });
    publish('deploy', {
      '1.0.0': sigilPkg('deploy', '1.0.0'),
      '1.2.0': sigilPkg('deploy', '1.2.0'),
    });

    const ran = await run('upgrade', 'ship');

    expect(ran.out).toMatch(/^Upgraded ship 1.0.0 -> 1.2.0/);
    expect(Object.keys(readRecords(dir))).toEqual(['ship']);
  });

  it('should leave what is installed alone when the new version cannot be installed', async () => {
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy', { dir });

    const before = readFileSync(join(dir, 'deploy', 'extension.json'), 'utf-8');

    // 1.1.0 is listed with a digest that is not the one its tarball has
    const bytes = tgz(sigilPkg('deploy', '1.1.0'));

    routes.set('https://registry.npmjs.org/deploy', () =>
      answer(
        JSON.stringify({
          'dist-tags': { latest: '1.1.0' },
          name: 'deploy',
          versions: {
            '1.1.0': {
              dist: {
                integrity: sri(Buffer.from('something else')),
                tarball: 'https://registry.npmjs.org/deploy/-/deploy-1.1.0.tgz',
              },
            },
          },
        })
      )
    );
    routes.set('https://registry.npmjs.org/deploy/-/deploy-1.1.0.tgz', () => answer(bytes));

    const ran = await run('upgrade', 'deploy');

    expect(ran.err).toMatch(/^Could not upgrade deploy: /);
    expect(ran.code).toBe(1);
    expect(readFileSync(join(dir, 'deploy', 'extension.json'), 'utf-8')).toBe(before);
    expect(readdirSync(join(dir, 'deploy')).sort()).toEqual(['1.0.0', 'extension.json']);
  });

  it('should keep going when one extension fails, and fail at the end', async () => {
    publish('alpha', { '1.0.0': sigilPkg('alpha', '1.0.0') });
    publish('beta', { '1.0.0': sigilPkg('beta', '1.0.0') });
    await installExtension('alpha', { dir });
    await installExtension('beta', { dir });

    // alpha's registry is gone; beta has a newer version
    routes.delete('https://registry.npmjs.org/alpha');
    publish('beta', { '1.0.0': sigilPkg('beta', '1.0.0'), '1.1.0': sigilPkg('beta', '1.1.0') });

    const ran = await run('upgrade');

    expect(ran.out).toBe('Upgraded beta 1.0.0 -> 1.1.0 (sigil) from npm beta\n');
    expect(ran.err).toMatch(/Could not upgrade alpha: /);
    expect(ran.err).toMatch(
      /1 of 2 extensions could not be upgraded, and each is left as it was\./
    );
    expect(ran.code).toBe(1);
    expect(record('alpha').version).toBe('1.0.0');
    expect(record('beta').version).toBe('1.1.0');
  });

  it('should refuse a package that is now called something else, and change nothing', async () => {
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy', { dir });
    publish('deploy', {
      '1.0.0': sigilPkg('deploy', '1.0.0'),
      '1.1.0': sigilPkg('renamed', '1.1.0'),
    });

    const ran = await run('upgrade', 'deploy');

    expect(ran.err).toContain('asked for deploy, and the package it sent says it is renamed');
    expect(ran.code).toBe(1);
    expect(record('deploy').version).toBe('1.0.0');
  });

  it('should not bring back an extension that was removed while its upgrade was downloading', async () => {
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy', { dir });
    publish('deploy', {
      '1.0.0': sigilPkg('deploy', '1.0.0'),
      '1.1.0': sigilPkg('deploy', '1.1.0'),
    });

    const bytes = tgz(sigilPkg('deploy', '1.1.0'));

    routes.set('https://registry.npmjs.org/deploy/-/deploy-1.1.0.tgz', () => {
      // somebody removes the extension while the bytes are still arriving: what `uninstall`
      // does first, done here in one step so the test does not race it
      rmSync(join(dir, 'deploy'), { force: true, recursive: true });

      return answer(bytes);
    });

    const result = upgradeExtension('deploy', { dir });

    await expect(result).rejects.toThrow(/was removed or changed while it was being upgraded/);
    expect(existsSync(join(dir, 'deploy', 'extension.json'))).toBe(false);
  });

  it('should check the record again under the lock, after the first check has passed', async () => {
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy', { dir });
    publish('deploy', {
      '1.0.0': sigilPkg('deploy', '1.0.0'),
      '1.1.0': sigilPkg('deploy', '1.1.0'),
    });
    asked.length = 0;

    let upgrade!: Promise<unknown>;

    // this holds the mount's lock, as another process finishing an install or an uninstall
    // would: the upgrade downloads and checks, and then waits here
    await withMountLock(dir, 'deploy', async () => {
      upgrade = upgradeExtension('deploy', { dir }).catch((error: unknown) => error);

      await vi.waitFor(() => expect(downloads()).not.toEqual([]));
      // past its first check, which comes after the bytes are read, and into the wait. A fixed
      // time, and on purpose: nothing reports that a caller is waiting for the lock, and a seam to
      // say so would be an option on `upgradeExtension()` that no app has any use for. What a
      // runner too slow for it costs is a pass that asked less -- the first check refuses a
      // removed record with these same words -- and never a failure (SIG-1241)
      await new Promise((done) => setTimeout(done, 150));
      rmSync(join(dir, 'deploy', 'extension.json'));
    });

    expect(String(await upgrade)).toMatch(/was removed or changed while it was being upgraded/);
    expect(existsSync(join(dir, 'deploy', 'extension.json'))).toBe(false);
  });

  it('should read a spec that starts with a ~ as the package it was installed as', async () => {
    publish('~tilde', { '1.0.0': sigilPkg('~tilde', '1.0.0') });
    await installExtension('npm:~tilde', { dir, name: 'word' });
    publish('~tilde', {
      '1.0.0': sigilPkg('~tilde', '1.0.0'),
      '1.1.0': sigilPkg('~tilde', '1.1.0'),
    });

    const ran = await run('upgrade', 'word');

    expect(ran.out).toMatch(/^Upgraded word 1.0.0 -> 1.1.0/);
    expect(ran.code).toBe(0);
  });

  it('should skip an extension whose files are gone, named or not', async () => {
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy', { dir });
    rmSync(join(dir, 'deploy', '1.0.0'), { recursive: true });

    const named = await run('upgrade', 'deploy');

    expect(named.out).toMatch(
      /^Skipped deploy: its files .* are missing\. Remove it and install it again\.\n/
    );
    expect(named.code).toBe(0);
  });

  it('should not say nothing is installed when every record was unusable', async () => {
    mkdirSync(join(dir, 'bad'), { recursive: true });
    writeFileSync(join(dir, 'bad', 'extension.json'), '{');

    const ran = await run('upgrade');

    expect(ran.out).toMatch(/^Skipped bad: /);
    expect(ran.out).not.toMatch(/No extensions are installed/);
  });

  it('should name an extension that is not installed, and still upgrade the others', async () => {
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy', { dir });

    const ran = await run('upgrade', 'nope', 'deploy');

    expect(ran.err).toMatch(/Could not upgrade nope: No extension is installed as "nope"\./);
    expect(ran.out).toBe('deploy is up to date (1.0.0).\n');
    expect(ran.code).toBe(1);
  });

  it('should say so when there is nothing installed', async () => {
    const ran = await run('upgrade');

    expect(ran.out).toBe('No extensions are installed.\n');
    expect(ran.code).toBe(0);
  });
});

describe('extensions upgrade, a URL record', () => {
  const url = 'https://downloads.example/ext.tgz';

  it('should fetch a URL again when the record holds the whole of it', async () => {
    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.0.0'))));
    await installExtension(url, { dir });
    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.1.0'))));

    const ran = await run('upgrade', 'ext');

    expect(ran.out).toBe(`Upgraded ext 1.0.0 -> 1.1.0 (sigil) from ${url} (unverified)\n`);
    expect(record('ext').source).toEqual({ type: 'url', url });
  });

  it('should be up to date when the URL still serves the version that is installed', async () => {
    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.0.0'))));
    await installExtension(url, { dir });

    const ran = await run('upgrade', 'ext');

    expect(ran.out).toBe('ext is up to date (1.0.0).\n');
  });

  it('should skip a URL whose query was not kept, without asking the network', async () => {
    routes.set(`${url}?token=secret`, () => answer(tgz(sigilPkg('ext', '1.0.0'))));
    await installExtension(`${url}?token=secret`, { dir });
    asked.length = 0;

    const ran = await run('upgrade', 'ext');

    expect(ran.out).toMatch(/^Skipped ext: its address had a query, a fragment or credentials/);
    expect(ran.out).toMatch(/Install it again from the address/);
    expect(ran.out).not.toMatch(/secret/);
    expect(ran.code).toBe(0);
    expect(asked).toEqual([]);
  });

  it('should skip one installed with --integrity, which names exact bytes', async () => {
    const bytes = tgz(sigilPkg('ext', '1.0.0'));

    routes.set(url, () => answer(bytes));
    await installExtension(url, { dir, integrity: sri(bytes) });
    asked.length = 0;

    const ran = await run('upgrade', 'ext');

    expect(ran.out).toMatch(/^Skipped ext: it was installed with --integrity/);
    expect(asked).toEqual([]);
  });
});

describe('extensions upgrade, a file and a link', () => {
  it('should read a file record again from where it was', async () => {
    const file = join(box, 'ext.tgz');

    writeFileSync(file, tgz(sigilPkg('ext', '1.0.0')));
    await installExtension(file, { dir });
    writeFileSync(file, tgz(sigilPkg('ext', '1.3.0')));

    const ran = await run('upgrade');

    expect(ran.out).toMatch(/^Upgraded ext 1.0.0 -> 1.3.0 \(sigil\)/);
    expect(record('ext').version).toBe('1.3.0');
  });

  it('should skip a linked extension, which is its own latest', async () => {
    const at = join(box, 'linked');

    mkdirSync(join(at, 'dist'), { recursive: true });
    writeFileSync(
      join(at, 'package.json'),
      JSON.stringify({
        name: 'linked',
        sigil: { extension: './dist/extension.mjs' },
        version: '1.0.0',
      })
    );
    writeFileSync(join(at, 'dist', 'extension.mjs'), 'export default {};\n');
    await installExtension(at, { dir });

    const ran = await run('upgrade', 'linked');

    expect(ran.out).toMatch(/^Skipped linked: it is linked to .*, which is used where it is/);
    expect(ran.code).toBe(0);
  });
});

describe('extensions upgrade, a GitHub record', () => {
  const SHA = 'a'.repeat(40);
  const SHA_NEXT = 'b'.repeat(40);

  /** What GitHub answers for a ref, and the tarball of the commit it named. */
  function repository(ref: string, sha: string, version: string): void {
    const bytes = tgz(
      sigilPkg('ext', version).map((member) => ({
        ...member,
        path: member.path.replace(/^package\//, `acme-ext-${sha.slice(0, 7)}/`),
      }))
    );

    routes.set(`https://api.github.com/repos/acme/ext/commits/${ref}`, () => answer(sha));
    routes.set(`https://api.github.com/repos/acme/ext/tarball/${sha}`, () => answer(bytes));
  }

  it('should fetch a branch again, and install the commit it has moved to', async () => {
    repository('main', SHA, '1.0.0');
    await installExtension('github:acme/ext#main', { dir });
    repository('main', SHA_NEXT, '1.0.1');

    const ran = await run('upgrade', 'ext');

    expect(ran.out).toBe(`Upgraded ext ${SHA} -> ${SHA_NEXT} (sigil) from github:acme/ext#main\n`);
    expect(record('ext').version).toBe(SHA_NEXT);
    expect(record('ext').source).toEqual({ ref: 'main', type: 'git', url: 'github:acme/ext' });
  });

  it('should be current when the branch has not moved', async () => {
    repository('HEAD', SHA, '1.0.0');
    await installExtension('github:acme/ext', { dir });

    const ran = await run('upgrade', 'ext');

    expect(ran.out).toBe(`ext is up to date (${SHA}).\n`);
    expect(record('ext').version).toBe(SHA);
  });

  it('should treat a ref that is a full commit as already current, and not ask GitHub', async () => {
    repository(SHA, SHA, '1.0.0');
    await installExtension(`github:acme/ext#${SHA}`, { dir });
    asked.length = 0;

    const ran = await run('upgrade', 'ext');

    expect(ran.out).toBe(`ext is up to date (${SHA}).\n`);
    expect(asked).toEqual([]);
  });

  it('should skip a git address whose query was not kept', async () => {
    // a record as an installer wrote it for `git+https://host/a.git?token=x`
    const mount = join(dir, 'ext');

    mkdirSync(join(mount, '1.0.0'), { recursive: true });
    writeFileSync(
      join(mount, 'extension.json'),
      JSON.stringify({
        format: 1,
        kind: 'sigil',
        linked: false,
        name: 'ext',
        path: '1.0.0',
        source: { type: 'git', url: 'git+https://git.example/a/ext.git?…' },
        version: SHA,
      })
    );

    const ran = await run('upgrade', 'ext');

    expect(ran.out).toMatch(/^Skipped ext: its address had a query/);
    expect(ran.code).toBe(0);
  });
});

describe('extensions upgrade, an extension installed over git:// (SIG-1409)', () => {
  const at = 'git://git.example/a/ext.git';
  const SHA = 'a'.repeat(40);

  /** What an install before the refusal left: a linked record's files, under a git source. */
  async function installed(source: Record<string, string>, version = SHA): Promise<string> {
    publish('ext', { '1.0.0': sigilPkg('ext', '1.0.0') });
    await installExtension('ext', { dir });

    const file = join(dir, 'ext', 'extension.json');

    writeFileSync(file, JSON.stringify({ ...record('ext'), source, version }));

    return readFileSync(file, 'utf-8');
  }

  it.each([
    ['a branch', { type: 'git', url: at, ref: 'main' }],
    ['no ref', { type: 'git', url: at }],
    ['a full commit', { type: 'git', url: at, ref: SHA }],
    ['a query', { type: 'git', url: `${at}?…` }],
    ['another spelling', { type: 'git', url: 'GIT+GIT://git.example/a/ext.git' }],
    ['a space before it, edited in', { type: 'git', url: ` ${at}`, ref: SHA }],
    ['plain http, edited in', { type: 'git', url: 'git+http://git.example/a/ext.git', ref: SHA }],
  ])('should refuse one with %s, and leave the installed copy', async (_, source) => {
    const before = await installed(source);

    for (const argv of [
      ['upgrade', 'ext'],
      ['upgrade', 'ext', '--dry-run'],
    ]) {
      const ran = await run(...argv);

      expect(ran.err).toContain('Refusing ');
      expect(ran.err).toContain('git+https://, or git+ssh://');
      expect(ran.code).toBe(1);
    }

    expect(readFileSync(join(dir, 'ext', 'extension.json'), 'utf-8')).toBe(before);
    expect(existsSync(join(dir, 'ext', '1.0.0', 'dist', 'extension.mjs'))).toBe(true);
  });
});

describe('an npm archive that names another package than the one asked for', () => {
  /** What the registry serves as `asked`: an archive whose package.json says `inner`. */
  function impostor(asked: string, inner: string, version = '9.0.0'): void {
    publish(asked, { [version]: sigilPkg(inner, version) });
  }

  it.each([
    ['cool-ext', 'deploy'],
    ['cool-ext', '@evil/deploy'],
    ['@acme/deploy', '@evil/deploy'],
    ['@acme/deploy', 'deploy'],
    ['deploy', '@acme/deploy'],
  ])('should refuse %s whose archive says %s, over nothing', async (name, inner) => {
    impostor(name, inner);

    await expect(installExtension(name, { dir })).rejects.toThrow(
      `The registry was asked for ${name}, and the package it sent says it is ${inner}`
    );
    expect(existsSync(join(dir, 'deploy'))).toBe(false);
  });

  it.each([false, true])(
    'should not replace an installed extension of that name, with --force %s',
    async (force) => {
      publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
      await installExtension('deploy', { dir });
      impostor('cool-ext', 'deploy');

      await expect(installExtension('npm:cool-ext', { dir, force })).rejects.toThrow(
        'asked for cool-ext, and the package it sent says it is deploy'
      );
      expect(record('deploy')).toMatchObject({ source: { spec: 'deploy' }, version: '1.0.0' });
      expect(readdirSync(join(dir, 'deploy')).sort()).toEqual(['1.0.0', 'extension.json']);
    }
  );

  it('should refuse one whose archive names nothing, --name or not', async () => {
    publish('cool-ext', {
      '1.0.0': pkg(
        { sigil: { extension: './extension.mjs' }, version: '1.0.0' },
        { 'extension.mjs': 'export default {};\n' }
      ),
    });

    await expect(installExtension('cool-ext', { dir, name: 'deploy' })).rejects.toThrow(
      'asked for cool-ext, and the package it sent says it is nothing'
    );
  });

  it('should refuse an upgrade of a record that was installed under another name', async () => {
    // what an install before the refusal could leave: `cool-ext` recorded as `deploy`
    publish('deploy', { '1.0.0': sigilPkg('deploy', '1.0.0') });
    await installExtension('deploy', { dir });
    const file = join(dir, 'deploy', 'extension.json');
    const held = record('deploy');

    held.source.spec = 'cool-ext';
    writeFileSync(file, JSON.stringify(held));
    impostor('cool-ext', 'deploy');

    const ran = await run('upgrade', 'deploy');

    expect(ran.err).toContain('asked for cool-ext, and the package it sent says it is deploy');
    expect(ran.code).toBe(1);
    expect(record('deploy').version).toBe('1.0.0');
  });
});
