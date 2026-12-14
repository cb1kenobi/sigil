import {
  extensionsCommand,
  installExtension,
  upgradeExtension,
} from '../../../src/extensions/install/index.js';
import { withMountLock } from '../../../src/extensions/install/lock.js';
import { runCommand } from '../../../src/testing/command.js';
import { whichSync } from '../../../src/which.js';
import { tgz, type Member } from '../../tar.js';
import { tempDir } from '../../temp.js';
import {
  answer,
  built,
  commit,
  git,
  GIT_TEST_TIMEOUT,
  readRecords,
  repositoryIn,
  sigilPkg,
  sri,
  withoutNpmConfig,
} from './helpers.js';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `extensions upgrade --dry-run` and `--json` (SIG-1057), and an upgrade of a git record against
 * a real repository.
 *
 * The registry is a table of answers, as in `upgrade.test.ts`; git is run for real against a
 * repository made here and reached as `git+file:///...`, which is gated on `git` being on the
 * `PATH` and needs no network.
 */

let box: string;
let dir: string;
let asked: string[];
let routes: Map<string, () => Response>;

beforeEach(() => {
  box = tempDir('sigil-ext-upgrade-options-');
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

/** The first version of a package, which is what an upgrade is from. */
function publishTwo(name: string): void {
  publish(name, { '1.0.0': sigilPkg(name, '1.0.0') });
}

function publishNext(name: string): void {
  publish(name, {
    '1.0.0': sigilPkg(name, '1.0.0'),
    '1.1.0': sigilPkg(name, '1.1.0'),
  });
}

/** What the network was asked for that is a package and not a packument. */
function downloads(): string[] {
  return asked.filter((url) => url.endsWith('.tgz'));
}

/** Every path under the extensions directory, with its bytes: what "writes nothing" is compared by. */
function snapshot(): Record<string, string | null> {
  if (!existsSync(dir)) {
    return {};
  }

  return Object.fromEntries(
    (readdirSync(dir, { recursive: true }) as string[]).sort().map((path) => {
      const at = join(dir, path);

      return [path, statSync(at).isFile() ? readFileSync(at, 'utf-8') : null];
    })
  );
}

describe('extensions upgrade --dry-run, an npm record', () => {
  it('should say what would change, download nothing and write nothing', async () => {
    publishTwo('deploy');
    await installExtension('deploy', { dir });
    publishNext('deploy');

    const before = snapshot();

    asked.length = 0;

    const ran = await run('upgrade', '--dry-run');

    expect(ran.out).toBe('Would upgrade deploy 1.0.0 -> 1.1.0\n');
    expect(ran.err).toBe('');
    expect(ran.code).toBe(0);
    expect(downloads()).toEqual([]);
    expect(snapshot()).toEqual(before);
    expect(readRecords(dir)['deploy']!['version']).toBe('1.0.0');
  });

  it('should say an extension is up to date as it does for a real upgrade', async () => {
    publishTwo('deploy');
    await installExtension('deploy', { dir });

    const ran = await run('upgrade', '--dry-run', 'deploy');

    expect(ran.out).toBe('deploy is up to date (1.0.0).\n');
  });

  it('should not take the mount lock, which a held one would make it wait for', async () => {
    publishTwo('deploy');
    await installExtension('deploy', { dir });
    publishNext('deploy');

    const ran = await withMountLock(dir, 'deploy', () => run('upgrade', '--dry-run', 'deploy'));

    expect(ran.out).toBe('Would upgrade deploy 1.0.0 -> 1.1.0\n');
  });

  it('should answer the same from code, with would-upgrade where upgraded would be', async () => {
    publishTwo('deploy');
    await installExtension('deploy', { dir });
    publishNext('deploy');

    expect(await upgradeExtension('deploy', { dir, dryRun: true })).toEqual({
      from: '1.0.0',
      mount: 'deploy',
      status: 'would-upgrade',
      to: '1.1.0',
    });
  });

  it('should read the .npmrc files as the real upgrade does, for the registry and its token', async () => {
    publishTwo('deploy');
    await installExtension('deploy', { dir });

    // a record an older installer wrote, which names no registry: the configuration decides
    const file = join(dir, 'deploy', 'extension.json');
    const held = JSON.parse(readFileSync(file, 'utf-8'));

    delete held.source.registry;
    writeFileSync(file, JSON.stringify(held));

    const npmrc = join(box, 'user.npmrc');

    writeFileSync(npmrc, 'registry=https://acme.test/npm\n//acme.test/npm/:_authToken=s3cret\n');
    vi.stubEnv('NPM_CONFIG_USERCONFIG', npmrc);

    const sent: [string, string | null][] = [];

    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      sent.push([url, new Headers(init?.headers).get('authorization')]);

      return url === 'https://acme.test/npm/deploy'
        ? answer(
            JSON.stringify({
              'dist-tags': { latest: '1.1.0' },
              name: 'deploy',
              versions: {
                '1.0.0': {
                  dist: { integrity: sri(Buffer.from('a')), tarball: 'https://acme.test/a.tgz' },
                },
                '1.1.0': {
                  dist: { integrity: sri(Buffer.from('b')), tarball: 'https://acme.test/b.tgz' },
                },
              },
            })
          )
        : answer('not found', { status: 404 });
    });

    const ran = await run('upgrade', '--dry-run', 'deploy');

    expect(ran.out).toBe('Would upgrade deploy 1.0.0 -> 1.1.0\n');
    expect(ran.code).toBe(0);
    expect(sent).toEqual([['https://acme.test/npm/deploy', 'Bearer s3cret']]);
  });

  it('should fail for a registry that does not answer, and say it could not check', async () => {
    publishTwo('deploy');
    await installExtension('deploy', { dir });
    routes.delete('https://registry.npmjs.org/deploy');

    const ran = await run('upgrade', '--dry-run');

    expect(ran.err).toMatch(/^Could not upgrade deploy: /);
    expect(ran.err).toMatch(/1 of 1 extensions could not be checked, and each is left as it was\./);
    expect(ran.code).toBe(1);
  });
});

/** Whether a directory can be made unwritable here: Windows has no write bit on one, and root ignores it. */
const CAN_DENY = process.platform !== 'win32' && process.getuid?.() !== 0;

/** Runs `act` with a directory nobody can write to, and puts it back. */
async function withoutWriting<T>(at: string, act: () => Promise<T>): Promise<T> {
  chmodSync(at, 0o555);

  try {
    return await act();
  } finally {
    chmodSync(at, 0o755);
  }
}

describe('extensions upgrade --dry-run, a file record and a URL record', () => {
  const url = 'https://downloads.example/ext.tgz';

  /** A file record installed at its first version, then rewritten as the second. */
  async function fileRecord(first: Member[], second: Member[]): Promise<string> {
    const file = join(box, 'ext.tgz');

    mkdirSync(box, { recursive: true });
    writeFileSync(file, tgz(first));
    await installExtension(file, { dir });
    writeFileSync(file, tgz(second));

    return file;
  }

  it('should read a file and say what version it holds, and write nothing', async () => {
    await fileRecord(sigilPkg('ext', '1.0.0'), sigilPkg('ext', '1.3.0'));

    const before = snapshot();
    const ran = await run('upgrade', '--dry-run', 'ext');

    expect(ran.out).toBe('Would upgrade ext 1.0.0 -> 1.3.0\n');
    expect(ran.code).toBe(0);
    expect(snapshot()).toEqual(before);
    expect(readRecords(dir)['ext']!['version']).toBe('1.0.0');
  });

  it('should say a file is current when it holds the version installed', async () => {
    await fileRecord(sigilPkg('ext', '1.0.0'), sigilPkg('ext', '1.0.0'));

    const ran = await run('upgrade', '--json', '--dry-run', 'ext');

    expect(JSON.parse(ran.out)).toEqual([
      { from: '1.0.0', name: 'ext', status: 'current', to: '1.0.0' },
    ]);
  });

  it('should name a version-less file the way an install does, by its bytes', async () => {
    await fileRecord(sigilPkg('ext'), sigilPkg('ext', undefined, { description: 'changed' }));

    const ran = await run('upgrade', '--json', '--dry-run', 'ext');
    const [result] = JSON.parse(ran.out) as { from: string; status: string; to: string }[];

    expect(result!.status).toBe('would-upgrade');
    expect(result!.to).toMatch(/^sha256-[0-9a-f]{12}$/);
    expect(result!.to).not.toBe(result!.from);

    const real = await upgradeExtension('ext', { dir });

    expect(real.status === 'upgraded' && real.installed.record.version).toBe(result!.to);
  });

  it('should leave a file the real upgrade refuses for what is in it as it refused it, in the same words', async () => {
    await fileRecord(sigilPkg('ext', '1.0.0'), sigilPkg('ext', '../x'));

    const before = snapshot();
    const dry = await run('upgrade', '--dry-run', 'ext');
    const real = await run('upgrade', 'ext');

    expect(dry.err).toMatch(/^Could not upgrade ext: The package's version "..\/x" cannot be used/);
    expect(dry.err.split('\n')[0]).toBe(real.err.split('\n')[0]);
    expect(dry.code).toBe(1);
    expect(snapshot()).toEqual(before);
  });

  it('should hide its scratch directory in what it refuses, as an install does', async () => {
    await fileRecord(sigilPkg('ext', '1.0.0'), [{ data: 'x', path: 'package/readme.md' }]);

    const ran = await run('upgrade', '--dry-run', 'ext');

    expect(ran.err).toMatch(/^Could not upgrade ext: the package has no package\.json/);
    expect(ran.err).not.toContain('.partial');
  });

  it('should fail for a file that is gone, a directory now, and leave what it made nowhere', async () => {
    const file = await fileRecord(sigilPkg('ext', '1.0.0'), sigilPkg('ext', '1.1.0'));
    const before = snapshot();

    rmSync(file);

    const gone = await run('upgrade', '--dry-run', 'ext');

    expect(gone.err).toMatch(/^Could not upgrade ext: Cannot install .*there is no such file/);

    mkdirSync(file);

    const directory = await run('upgrade', '--dry-run', 'ext');

    expect(directory.err).toMatch(/^Could not upgrade ext: .* is a directory now/);
    expect(snapshot()).toEqual(before);
  });

  it('should download a URL into memory and read it, installing and writing nothing', async () => {
    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.0.0'))));
    await installExtension(url, { dir });
    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.2.0'))));

    const before = snapshot();

    asked.length = 0;

    const ran = await run('upgrade', '--dry-run', 'ext');

    expect(ran.out).toBe('Would upgrade ext 1.0.0 -> 1.2.0\n');
    expect(asked).toEqual([url]);
    expect(snapshot()).toEqual(before);
    expect(readRecords(dir)['ext']!['version']).toBe('1.0.0');
  });

  it('should not take the mount lock for a file or a URL, which a held one would make it wait for', async () => {
    await fileRecord(sigilPkg('ext', '1.0.0'), sigilPkg('ext', '1.1.0'));

    const ran = await withMountLock(dir, 'ext', () => run('upgrade', '--dry-run', 'ext'));

    expect(ran.out).toBe('Would upgrade ext 1.0.0 -> 1.1.0\n');
  });

  it('should fail for a package that has renamed itself, even at the version installed, as the real upgrade does', async () => {
    await fileRecord(sigilPkg('ext', '1.0.0'), sigilPkg('other', '1.0.0'));

    const before = snapshot();
    const dry = await run('upgrade', '--dry-run', '--json', 'ext');
    const real = await run('upgrade', '--json', 'ext');
    const [dryResult] = JSON.parse(dry.out) as { reason: string; status: string }[];
    const [realResult] = JSON.parse(real.out) as { reason: string; status: string }[];

    expect(dryResult!.status).toBe('failed');
    expect(dryResult!.reason).toMatch(/is a different extension: remove this one/);
    expect(dryResult).toEqual(realResult);
    expect(dry.code).toBe(1);
    expect(snapshot()).toEqual(before);
  });

  it('should fail for a package that no longer mounts as anything, even at the version installed, as the real upgrade does', async () => {
    await fileRecord(sigilPkg('ext', '1.0.0'), [
      { data: JSON.stringify({ name: 'ext', version: '1.0.0' }), path: 'package/package.json' },
    ]);

    const dry = await run('upgrade', '--dry-run', 'ext');
    const real = await run('upgrade', 'ext');

    expect(dry.err).toMatch(/^Could not upgrade ext: .*no "sigil.extension" and no "bin"/);
    expect(dry.err.split('\n')[0]).toBe(real.err.split('\n')[0]);
    expect(dry.err).not.toContain('.partial');
    expect(dry.code).toBe(1);
  });

  it('should fail for a package whose module is not in the archive, as the real upgrade does', async () => {
    await fileRecord(sigilPkg('ext', '1.0.0'), [
      {
        data: JSON.stringify({
          name: 'ext',
          sigil: { extension: './dist/extension.mjs' },
          version: '1.1.0',
        }),
        path: 'package/package.json',
      },
    ]);

    const dry = await upgradeExtension('ext', { dir, dryRun: true }).catch((error: Error) => error);
    const real = await upgradeExtension('ext', { dir }).catch((error: Error) => error);

    expect(dry).toBeInstanceOf(Error);
    expect((dry as Error).message).toBe((real as Error).message);
  });

  it('should say a URL that has renamed itself failed, and download it to know', async () => {
    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.0.0'))));
    await installExtension(url, { dir });
    routes.set(url, () => answer(tgz(sigilPkg('other', '1.0.0'))));

    const dry = await run('upgrade', '--dry-run', 'ext');

    expect(dry.err).toMatch(/^Could not upgrade ext: "ext" is ext, and .* called other/);
    expect(dry.code).toBe(1);
  });

  it.skipIf(!CAN_DENY)(
    'should say a mount it cannot move the package into is that mount, and leave what is installed',
    async () => {
      await fileRecord(sigilPkg('ext', '1.0.0'), sigilPkg('ext', '1.1.0'));

      const denied = await withoutWriting(join(dir, 'ext'), () => run('upgrade', 'ext'));

      expect(denied.err).toContain(
        `Could not upgrade ext: Cannot write to ${join(dir, 'ext')} (EACCES)`
      );
      expect(denied.err).not.toMatch(/\.partial|rename/);
      expect(denied.code).toBe(1);
      expect(readRecords(dir)['ext']!['version']).toBe('1.0.0');
    }
  );

  it.skipIf(!CAN_DENY)(
    'should say what to do about a store it cannot write to, and not name the scratch directory',
    async () => {
      await fileRecord(sigilPkg('ext', '1.0.0'), sigilPkg('ext', '1.1.0'));

      const denied = await withoutWriting(dir, () => run('upgrade', '--dry-run', '--json', 'ext'));
      const [result] = JSON.parse(denied.out) as { reason: string; status: string }[];

      expect(result!.status).toBe('failed');
      expect(result!.reason).toContain(`Cannot write to the extensions directory ${dir}`);
      expect(result!.reason).toContain('EACCES');
      expect(result!.reason).toMatch(/Make it writable/);
      expect(denied.err + result!.reason).not.toMatch(/\.partial|mkdtemp/);
      expect(denied.code).toBe(1);
    }
  );

  it('should say a URL is current when its archive holds the version installed', async () => {
    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.0.0'))));
    await installExtension(url, { dir });

    const ran = await run('upgrade', '--dry-run', 'ext');

    expect(ran.out).toBe('ext is up to date (1.0.0).\n');
  });

  it('should fail for a URL that does not answer, and leave the install as it was', async () => {
    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.0.0'))));
    await installExtension(url, { dir });
    routes.delete(url);

    const before = snapshot();
    const ran = await run('upgrade', '--dry-run', 'ext');

    expect(ran.err).toMatch(/^Could not upgrade ext: /);
    expect(ran.code).toBe(1);
    expect(snapshot()).toEqual(before);
  });

  it('should name the version the real upgrade then installs', async () => {
    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.0.0'))));
    await installExtension(url, { dir });
    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.2.0'))));

    const dry = await upgradeExtension('ext', { dir, dryRun: true });
    const real = await upgradeExtension('ext', { dir });

    expect([dry.status, real.status]).toEqual(['would-upgrade', 'upgraded']);
    expect(dry.status === 'would-upgrade' && dry.to).toBe(
      real.status === 'upgraded' && real.installed.record.version
    );
  });
});

describe('extensions upgrade --json', () => {
  /** An unusable record, a linked directory and three npm packages: one of each status. */
  async function mixed(): Promise<void> {
    publishTwo('alpha');
    publishTwo('beta');
    publishTwo('gamma');
    await installExtension('alpha', { dir });
    await installExtension('beta', { dir });
    await installExtension('gamma', { dir });

    const at = join(box, 'linked');

    mkdirSync(join(at, 'dist'), { recursive: true });
    writeFileSync(
      join(at, 'package.json'),
      JSON.stringify({
        name: 'linked',
        sigil: { extension: './dist/extension.mjs' },
        version: '2.0.0',
      })
    );
    writeFileSync(join(at, 'dist', 'extension.mjs'), 'export default {};\n');
    await installExtension(at, { dir });

    publishNext('alpha');
    // gamma's registry is gone
    routes.delete('https://registry.npmjs.org/gamma');
  }

  it('should print one result per extension, and nothing else on stdout', async () => {
    await mixed();

    const ran = await run('upgrade', '--json', 'alpha', 'beta', 'linked', 'gamma');

    expect(JSON.parse(ran.out)).toEqual([
      { from: '1.0.0', name: 'alpha', status: 'upgraded', to: '1.1.0' },
      { from: '1.0.0', name: 'beta', status: 'current', to: '1.0.0' },
      {
        from: '2.0.0',
        name: 'linked',
        reason: expect.stringMatching(/^it is linked to .*, which is used where it is/),
        status: 'skipped',
      },
      {
        from: '1.0.0',
        name: 'gamma',
        reason: expect.stringMatching(/no package called gamma/),
        status: 'failed',
      },
    ]);
    // the failure is still a failure: the exit code, and the line a person reads on stderr
    expect(ran.code).toBe(1);
    expect(ran.err).toMatch(/Could not upgrade gamma: /);
    expect(ran.err).toMatch(/1 of 4 extensions could not be upgraded/);
    expect(readRecords(dir)['alpha']!['version']).toBe('1.1.0');
  });

  it('should be every installed extension when none is named, in the order list gives', async () => {
    await mixed();

    const ran = await run('upgrade', '--json');

    expect((JSON.parse(ran.out) as { name: string }[]).map((result) => result.name)).toEqual(
      Object.keys(readRecords(dir))
    );
  });

  it('should say would-upgrade with --dry-run, and change nothing', async () => {
    await mixed();

    const before = snapshot();

    asked.length = 0;

    const ran = await run('upgrade', '--json', '--dry-run', 'alpha', 'beta');

    expect(JSON.parse(ran.out)).toEqual([
      { from: '1.0.0', name: 'alpha', status: 'would-upgrade', to: '1.1.0' },
      { from: '1.0.0', name: 'beta', status: 'current', to: '1.0.0' },
    ]);
    expect(ran.code).toBe(0);
    expect(downloads()).toEqual([]);
    expect(snapshot()).toEqual(before);
  });

  it('should print an empty array, and not a sentence, when nothing is installed', async () => {
    const ran = await run('upgrade', '--json');

    expect(JSON.parse(ran.out)).toEqual([]);
  });

  it('should say a name that is not installed failed, with no version', async () => {
    const ran = await run('upgrade', '--json', 'nope');

    expect(JSON.parse(ran.out)).toEqual([
      { name: 'nope', reason: 'No extension is installed as "nope".', status: 'failed' },
    ]);
    expect(ran.code).toBe(1);
  });

  it('should say an unusable record was skipped, as the table does', async () => {
    mkdirSync(join(dir, 'bad'), { recursive: true });
    writeFileSync(join(dir, 'bad', 'extension.json'), '{');

    const ran = await run('upgrade', '--json');
    const [result] = JSON.parse(ran.out) as { name: string; reason: string; status: string }[];

    expect(result).toMatchObject({ name: 'bad', status: 'skipped' });
    expect(result!.reason).toMatch(/\S/);
    expect(ran.code).toBe(0);
  });

  it('should carry no credential: a URL that had a query is a skip that does not repeat it', async () => {
    const url = 'https://downloads.example/ext.tgz';

    routes.set(`${url}?token=hunter2`, () => answer(tgz(sigilPkg('ext', '1.0.0'))));
    await installExtension(`${url}?token=hunter2`, { dir });

    const ran = await run('upgrade', '--json');

    expect(JSON.parse(ran.out)).toEqual([
      {
        from: '1.0.0',
        name: 'ext',
        reason: expect.stringMatching(/^its address had a query/),
        status: 'skipped',
      },
    ]);
    expect(ran.out).not.toContain('hunter2');
    expect(ran.err).not.toContain('hunter2');
  });

  it('should carry no credential from a record somebody wrote by hand with one in it', async () => {
    const url = 'https://downloads.example/ext.tgz';

    routes.set(url, () => answer(tgz(sigilPkg('ext', '1.0.0'))));
    await installExtension(url, { dir });

    const file = join(dir, 'ext', 'extension.json');
    const written = JSON.parse(readFileSync(file, 'utf-8'));

    written.source.url = 'https://user:hunter2@downloads.example/ext.tgz';
    writeFileSync(file, JSON.stringify(written));

    const ran = await run('upgrade', '--json');

    expect(JSON.parse(ran.out)).toMatchObject([{ name: 'ext', status: 'skipped' }]);
    expect(ran.out).not.toContain('hunter2');
    expect(ran.err).not.toContain('hunter2');
  });

  it('should keep an unusable record where list puts it, among the others', async () => {
    publishTwo('alpha');
    publishTwo('gamma');
    await installExtension('alpha', { dir });
    await installExtension('gamma', { dir });
    mkdirSync(join(dir, 'bad'), { recursive: true });
    writeFileSync(join(dir, 'bad', 'extension.json'), '{');

    const ran = await run('upgrade', '--json', '--dry-run');
    const listed = JSON.parse((await run('list', '--json')).out) as {
      extensions: { mount: string }[];
    };

    expect(listed.extensions.map(({ mount }) => mount)).toEqual(['alpha', 'bad', 'gamma']);
    expect((JSON.parse(ran.out) as { name: string }[]).map(({ name }) => name)).toEqual([
      'alpha',
      'bad',
      'gamma',
    ]);
  });
});

describe('extensions upgrade --dry-run, the answers that come before a version is asked for', () => {
  it('should skip a linked directory, an --integrity install and a query it never kept, as upgrade does', async () => {
    const url = 'https://downloads.example/ext.tgz';
    const bytes = tgz(sigilPkg('pinned', '1.0.0'));
    const at = join(box, 'linked');

    routes.set(url, () => answer(bytes));
    await installExtension(url, { dir, integrity: sri(bytes) });
    routes.set(`${url}?token=x`, () => answer(tgz(sigilPkg('queried', '1.0.0'))));
    await installExtension(`${url}?token=x`, { dir });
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
    asked.length = 0;

    const ran = await run('upgrade', '--json', '--dry-run', 'pinned', 'queried', 'linked');

    expect(
      (JSON.parse(ran.out) as { reason: string; status: string }[]).map(({ reason, status }) => [
        status,
        reason.slice(0, 12),
      ])
    ).toEqual([
      ['skipped', 'it was insta'],
      ['skipped', 'its address '],
      ['skipped', 'it is linked'],
    ]);
    expect(asked).toEqual([]);
  });

  it('should skip an extension whose files are gone', async () => {
    publishTwo('deploy');
    await installExtension('deploy', { dir });
    rmSync(join(dir, 'deploy', '1.0.0'), { recursive: true });

    const ran = await run('upgrade', '--dry-run', 'deploy');

    expect(ran.out).toMatch(/^Skipped deploy: its files .* are missing/);
  });
});

describe('extensions upgrade --dry-run, a GitHub record', () => {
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

  it('should ask GitHub which commit the ref names, and not for the tarball', async () => {
    repository('main', SHA, '1.0.0');
    await installExtension('github:acme/ext#main', { dir });
    repository('main', SHA_NEXT, '1.0.1');

    const before = snapshot();

    asked.length = 0;

    const ran = await run('upgrade', '--dry-run', '--json');

    expect(JSON.parse(ran.out)).toEqual([
      { from: SHA, name: 'ext', status: 'would-upgrade', to: SHA_NEXT },
    ]);
    expect(asked).toEqual(['https://api.github.com/repos/acme/ext/commits/main']);
    expect(snapshot()).toEqual(before);
  });
});

// A case that runs `git` is given `GIT_TEST_TIMEOUT` (`helpers.ts`), where vitest's 10 s is not
// enough on a Windows runner that stalls (SIG-1095), and the same 90 s that `git.test.ts` and
// `scratch-removal.test.ts` have (SIG-1167, SIG-1206). A case here is about fourteen spawns --
// `repositoryIn()`'s four, an install's and an upgrade's -- and took 0.7 s to 1.9 s on the Windows
// jobs of an idle run, when `repositoryIn()` still spent five and a case was fifteen (SIG-1205 took
// one off). On one job the two `--dry-run` cases took 9.9 s and 10.0 s, the second failing, while
// every other file touching the file system ran ten times slower beside them. A dry run spawns no
// more than the upgrade it answers for, so the time was the moment in the run and not the command.
//
// It was 30 s until SIG-1206 read every Windows job of the Test workflow since the describe was
// added (2026-12-10 to 2026-12-14, 753 jobs, 5271 cases). Of those, at least 569 jobs ran it with
// 30 s and none failed: the one failure was at the 10 s it had before SIG-1095. But four jobs ran a
// case for 21.5 s, 20.5 s, 16.0 s and 15.6 s, each passing, which is half to three quarters of the
// budget, and on those jobs `git.test.ts` took 11.8 s to 14.0 s, its usual, so the stall that
// reaches this file is not only the one SIG-1167 measured in `git.test.ts`. Three times 21.5 s is
// 64 s, and 90 s is what the other two files have, so there is one budget for a Windows case that
// runs `git`.
describe.skipIf(whichSync('git') === undefined)(
  'extensions upgrade, a real git repository',
  { timeout: GIT_TEST_TIMEOUT },
  () => {
    /** A repository that commits a built extension, installed from its `git+file:` address. */
    function repository(): { address: string; at: string; first: string } {
      return repositoryIn(box, 'ext-repo', built('ext', '1.0.0'));
    }

    const record = (): Record<string, any> => readRecords(dir)['ext']!;

    it('should move to the commit a branch names now, and install its files', async () => {
      const { address, at, first } = repository();

      await installExtension(`${address}#main`, { dir });

      expect(record().version).toBe(first);

      const second = commit(at, built('ext', '2.0.0'), 'second');
      const ran = await run('upgrade', 'ext');

      expect(ran.out).toBe(`Upgraded ext ${first} -> ${second} (sigil) from ${address}#main\n`);
      expect(ran.code).toBe(0);
      expect(record().version).toBe(second);
      expect(record().path).toBe(second);
      expect(record().source).toEqual({ ref: 'main', type: 'git', url: address });
      expect(
        JSON.parse(readFileSync(join(dir, 'ext', second, 'package.json'), 'utf-8')).version
      ).toBe('2.0.0');
      // the old commit's directory is swept, and nothing of git is left beside it
      expect(readdirSync(join(dir, 'ext')).sort()).toEqual([second, 'extension.json'].sort());
    });

    it('should move to the commit a tag names now', async () => {
      const { address, at, first } = repository();

      git(at, 'tag', 'v1');
      await installExtension(`${address}#v1`, { dir });

      expect(record().version).toBe(first);

      const second = commit(at, built('ext', '1.0.1'), 'a fix');

      git(at, 'tag', '--force', 'v1', second);

      const ran = await run('upgrade', '--json');

      expect(JSON.parse(ran.out)).toEqual([
        { from: first, name: 'ext', status: 'upgraded', to: second },
      ]);
      expect(record().version).toBe(second);
    });

    it('should follow the default branch when no ref was typed', async () => {
      const { address, at, first } = repository();

      await installExtension(address, { dir });

      const second = commit(at, built('ext', '2.0.0'), 'second');

      await run('upgrade', 'ext');

      expect(record().version).toBe(second);
      expect(record().source).toEqual({ type: 'git', url: address });
      expect(existsSync(join(dir, 'ext', first))).toBe(false);
    });

    it('should leave a record pinned to a commit as it is, where the branch has moved on', async () => {
      const { address, at, first } = repository();

      await installExtension(`${address}#${first}`, { dir });
      commit(at, built('ext', '2.0.0'), 'second');

      const before = snapshot();
      const ran = await run('upgrade', '--json');

      expect(JSON.parse(ran.out)).toEqual([
        { from: first, name: 'ext', status: 'current', to: first },
      ]);
      expect(snapshot()).toEqual(before);
    });

    it('should say what a moved branch would do under --dry-run, and write nothing', async () => {
      const { address, at, first } = repository();

      await installExtension(`${address}#main`, { dir });

      const second = commit(at, built('ext', '2.0.0'), 'second');
      const before = snapshot();
      const ran = await run('upgrade', '--dry-run', '--json');

      expect(JSON.parse(ran.out)).toEqual([
        { from: first, name: 'ext', status: 'would-upgrade', to: second },
      ]);
      expect(ran.code).toBe(0);
      expect(snapshot()).toEqual(before);
      expect(record().version).toBe(first);
    });

    it.skipIf(!CAN_DENY)(
      'should say a store it cannot write to is, for a git dry run, and not name the scratch directory',
      async () => {
        const { address, at } = repository();

        await installExtension(`${address}#main`, { dir });
        commit(at, built('ext', '2.0.0'), 'second');

        const denied = await withoutWriting(dir, () =>
          run('upgrade', '--dry-run', '--json', 'ext')
        );
        const [result] = JSON.parse(denied.out) as { reason: string; status: string }[];

        expect(result!.status).toBe('failed');
        expect(result!.reason).toContain(`Cannot write to the extensions directory ${dir}`);
        expect(result!.reason).not.toMatch(/\.partial|mkdtemp/);
      }
    );

    it('should be current under --dry-run when the branch has not moved', async () => {
      const { address, first } = repository();

      await installExtension(`${address}#main`, { dir });

      const ran = await run('upgrade', '--dry-run', 'ext');

      expect(ran.out).toBe(`ext is up to date (${first}).\n`);
    });

    it('should leave the installed version in place when the repository is gone', async () => {
      const { address, at, first } = repository();

      await installExtension(`${address}#main`, { dir });
      git(at, 'update-ref', '-d', 'refs/heads/main');

      const before = snapshot();
      const ran = await run('upgrade', 'ext');

      expect(ran.err).toMatch(/^Could not upgrade ext: /);
      expect(ran.code).toBe(1);
      expect(snapshot()).toEqual(before);
      expect(record().version).toBe(first);
    });
  }
);
