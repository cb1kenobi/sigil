import { installedExtensions } from '../../../src/extensions/index.js';
import { extensionsCommand } from '../../../src/extensions/install/index.js';
import { runCommand } from '../../../src/testing/command.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { answer, readRecords, sigilPkg, sri, withoutNpmConfig } from './helpers.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The `extensions` commands an app mounts, driven through the real `main()`
 * and reading back what a user would see: stdout, stderr, the exit code.
 */

let box: string;
let dir: string;

beforeEach(() => {
  box = tempDir('sigil-ext-command-');
  dir = join(box, 'extensions');
  withoutNpmConfig();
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

/** A `.tgz` in the box. */
function pack(name: string, members = sigilPkg(name, '1.0.0')): string {
  const at = join(box, `${name}.tgz`);

  writeFileSync(at, tgz(members));

  return at;
}

describe('extensionsCommand()', () => {
  it('should be one command with install, link, list and uninstall under it', async () => {
    const ran = await run('--help');

    expect(ran.out).toMatch(/install/);
    expect(ran.out).toMatch(/uninstall/);
    expect(ran.out).toMatch(/list/);
    expect(ran.out).toMatch(/link/);
    expect(ran.code).toBe(0);
  });

  it('should fit the --dry-run description of upgrade on one help line at 80 columns', async () => {
    const ran = await run('upgrade', '--help');
    const lines = ran.out.split('\n');

    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(80);
    const at = lines.findIndex((line) => line.includes('--dry-run'));

    // the next line is the next option: a description that wrapped has an indented second line
    expect(lines[at]).toContain('change nothing');
    expect(lines[at + 1]).toContain('--format');
  });

  it('should install, and say what it installed', async () => {
    const ran = await run('install', pack('deploy'));

    expect(ran.out).toBe(`Installed deploy 1.0.0 (sigil) from ${pack('deploy')}\n`);
    expect(ran.err).toBe('');
    expect(ran.code).toBe(0);
    expect(Object.keys(readRecords(dir))).toEqual(['deploy']);
  });

  it('should take --name and --force', async () => {
    await run('install', pack('deploy'));

    const taken = await run(
      'install',
      pack('other', sigilPkg('other', '1.0.0')),
      '--name',
      'deploy'
    );

    expect(taken.err).toMatch(/"deploy" is already installed, as deploy/);
    expect(taken.code).toBe(1);

    const forced = await run(
      'install',
      pack('other', sigilPkg('other', '1.0.0')),
      '--name',
      'deploy',
      '--force'
    );

    expect(forced.out).toMatch(/Installed deploy 1.0.0/);
    expect(readRecords(dir).deploy!.name).toBe('other');
  });

  it('should say what an install replaced, and where that had come from', async () => {
    const first = pack('deploy');

    await run('install', first);

    const next = pack('next', sigilPkg('deploy', '2.0.0'));
    const ran = await run('install', next);

    expect(ran.out).toBe(
      `Installed deploy 2.0.0 (sigil) from ${next}\nIt replaced deploy 1.0.0, from ${first}\n`
    );
  });

  it('should say it for a URL over a link, and for a link over a URL, without a query', async () => {
    const at = join(box, 'work');

    mkdirSync(join(at, 'dist'), { recursive: true });
    writeFileSync(
      join(at, 'package.json'),
      JSON.stringify({ name: 'ext', sigil: { extension: './dist/e.mjs' }, version: '0.1.0' })
    );
    writeFileSync(join(at, 'dist', 'e.mjs'), 'export default {};\n');
    vi.stubGlobal('fetch', async () => answer(tgz(sigilPkg('ext', '1.0.0'))));

    const linked = await run('link', at);

    expect(linked.out).toBe(`Linked ext 0.1.0 (sigil) from ${at} (linked)\n`);

    const url = await run('install', 'https://downloads.example/ext.tgz?sig=hunter2');

    expect(url.out).toBe(
      `Installed ext 1.0.0 (sigil) from https://downloads.example/ext.tgz?… (unverified)\nIt replaced ext 0.1.0, from ${at} (linked)\n`
    );

    const relinked = await run('link', at);

    expect(relinked.out).toBe(
      `Linked ext 0.1.0 (sigil) from ${at} (linked)\nIt replaced ext 1.0.0, from https://downloads.example/ext.tgz?… (unverified)\n`
    );
  });

  it('should redact and escape what a record that was edited says it replaced', async () => {
    await run('install', pack('deploy'));

    const file = join(dir, 'deploy', 'extension.json');
    const held = JSON.parse(readFileSync(file, 'utf-8'));

    held.name = 'other\u001b[2J';
    held.source = { type: 'git', url: 'git+https://me:hunter2@git.example/a.git' };
    writeFileSync(file, JSON.stringify(held));

    const ran = await run('install', pack('next', sigilPkg('deploy', '2.0.0')), '--force');

    expect(ran.out).toContain(
      'It replaced other\\x1B[2J 1.0.0, from git+https://…@git.example/a.git\n'
    );
    expect(ran.out).not.toContain('hunter2');
    expect(ran.out).not.toContain('\u001b');
  });

  it.each([
    [{ type: 'url' }, '?'],
    [{ type: 'git', url: 5 }, '?'],
    [{ type: 'npm' }, 'npm ?'],
    [{ path: {}, type: 'link' }, '? (linked)'],
    [{ type: 'file' }, '?'],
  ])('should report a replaced record whose source is %o', async (source, shown) => {
    await run('install', pack('deploy'));

    const file = join(dir, 'deploy', 'extension.json');

    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf-8')), source }));

    const listed = await run('list');
    const ran = await run('install', pack('next', sigilPkg('deploy', '2.0.0')));

    expect(listed.code).toBe(0);
    expect(ran.out).toContain(`It replaced deploy 1.0.0, from ${shown}`);
    expect(ran.code).toBe(0);
  });

  it('should check a download against --integrity', async () => {
    const file = pack('deploy');
    const ok = await run('install', file, '--integrity', sri(readFileSync(file)));

    expect(ok.code).toBe(0);

    const bad = await run('install', file, '--integrity', sri(Buffer.from('x')));

    expect(bad.err).toMatch(/does not match the sha512 digest it was given/);
    expect(bad.code).toBe(1);
  });

  it('should warn on stderr that a URL install was not verified, and not for one that was', async () => {
    const bytes = tgz(sigilPkg('ext', '1.0.0'));

    vi.stubGlobal('fetch', async () => answer(bytes));

    const unverified = await run('install', 'https://downloads.example/ext.tgz');

    expect(unverified.code).toBe(0);
    expect(unverified.err).toBe(
      'warning: nothing verified this download. Pass --integrity sha512-<base64> to check it against a digest you trust.\n'
    );
    expect(unverified.out).toMatch(/\(unverified\)/);

    const verified = await run(
      'install',
      'https://downloads.example/ext.tgz',
      '--integrity',
      sri(bytes),
      '--force'
    );

    expect(verified.err).toBe('');
  });

  it('should print an address without its query, and refuse one with credentials', async () => {
    const bytes = tgz(sigilPkg('ext', '1.0.0'));

    vi.stubGlobal('fetch', async () => answer(bytes));

    const signed = await run('install', 'https://downloads.example/ext.tgz?sig=hunter2');

    expect(signed.out).toBe(
      'Installed ext 1.0.0 (sigil) from https://downloads.example/ext.tgz?… (unverified)\n'
    );
    expect(signed.err).not.toContain('hunter2');
    expect((await run('list')).out).not.toContain('hunter2');
    expect((await run('list', '--json')).out).not.toContain('hunter2');

    const refused = await run('install', 'https://user:hunter2@downloads.example/ext.tgz');

    expect(refused.code).toBe(1);
    expect(refused.err).toMatch(/credentials/);
    expect(refused.out + refused.err).not.toContain('hunter2');
  });

  it('should not warn for a npm install, which is always verified', async () => {
    const bytes = tgz(sigilPkg('thing', '1.0.0'));

    vi.stubGlobal('fetch', async (url: string) =>
      url === 'https://registry.npmjs.org/thing'
        ? answer(
            JSON.stringify({
              'dist-tags': { latest: '1.0.0' },
              versions: {
                '1.0.0': {
                  dist: { integrity: sri(bytes), tarball: 'https://registry.npmjs.org/thing.tgz' },
                },
              },
            })
          )
        : answer(bytes)
    );

    const ran = await run('install', 'thing');

    expect(ran.err).toBe('');
    expect(ran.out).toBe('Installed thing 1.0.0 (sigil) from npm thing\n');
  });

  describe('--registry', () => {
    /** Serves `name` from `registry` only, recording every address asked. */
    function serve(registry: string, name: string): string[] {
      const asked: string[] = [];
      const bytes = tgz(sigilPkg(name, '1.0.0'));
      const tarball = `https://files.acme.test/${name.replace(/^@.*\//, '')}-1.0.0.tgz`;

      vi.stubGlobal('fetch', async (url: string) => {
        asked.push(url);

        if (url === `${registry}/${encodeURIComponent(name)}`) {
          return answer(
            JSON.stringify({
              'dist-tags': { latest: '1.0.0' },
              versions: { '1.0.0': { dist: { integrity: sri(bytes), tarball } } },
            })
          );
        }

        return url === tarball ? answer(bytes) : answer('not found', { status: 404 });
      });

      return asked;
    }

    it('should ask the registry it was given, path included', async () => {
      const asked = serve('https://acme.test/npm', 'thing');
      const ran = await run('install', 'thing', '--registry', 'https://acme.test/npm/');

      expect(ran.err).toBe('');
      expect(ran.out).toBe(
        'Installed thing 1.0.0 (sigil) from npm thing (https://acme.test/npm)\n'
      );
      expect(asked[0]).toBe('https://acme.test/npm/thing');
    });

    it('should take --registry=<url> and outrank the environment, a scoped variable too', async () => {
      vi.stubEnv('npm_config_registry', 'https://mirror.test');
      vi.stubEnv('npm_config_@acme:registry', 'https://scoped.test');

      // a scoped package, so that the scope's variable is the one that applies
      const asked = serve('https://given.test', '@acme/thing');
      const ran = await run('install', '@acme/thing', '--registry=https://given.test');

      expect(ran.code).toBe(0);
      expect(asked[0]).toBe('https://given.test/%40acme%2Fthing');
    });

    it('should be read when the flag comes before the source', async () => {
      const asked = serve('https://given.test', 'thing');
      const ran = await run('install', '--registry', 'https://given.test', 'thing');

      expect(ran.code).toBe(0);
      expect(asked[0]).toBe('https://given.test/thing');
    });

    it('should refuse a bad value in one line, name the flag and never print the value', async () => {
      const asked = serve('https://given.test', 'thing');

      for (const value of ['http://acme.test', 'https://user:hunter2@acme.test', 'nope', '']) {
        const ran = await run('install', 'thing', `--registry=${value}`);

        expect(ran.code).toBe(1);
        expect(ran.err).toMatch(/^Error: The npm registry in the registry option \(--registry\) /m);
        expect(ran.err).not.toContain('hunter2');
        expect(ran.err).not.toContain('acme.test');
      }

      expect(asked).toEqual([]);
    });

    it('should need a value, like every option that takes one', async () => {
      const ran = await run('install', 'thing', '--registry');

      expect(ran.code).toBe(2);
      expect(ran.err).toMatch(/Missing value for option --registry/);
    });

    it('should accept and ignore a bad value for a file or a URL, which no registry is asked about', async () => {
      const file = await run('install', pack('deploy'), '--registry', 'http://bad.test');

      expect(file.err).toBe('');
      expect(file.code).toBe(0);

      const asked: string[] = [];

      vi.stubGlobal('fetch', async (url: string) => {
        asked.push(url);

        return answer(tgz(sigilPkg('ext', '1.0.0')));
      });

      const url = await run('install', 'https://downloads.test/ext.tgz', '--registry', 'nope');

      expect(url.code).toBe(0);
      expect(asked).toEqual(['https://downloads.test/ext.tgz']);
    });

    it('should be in the help', async () => {
      const ran = await run('install', '--help');

      expect(ran.out).toMatch(/--registry \[url\]/);
      // the one place a person reads the ranking, which is not npm's; help wraps it
      expect(ran.out.replace(/\s+/g, ' ')).toMatch(
        /outranks npm_config_registry, and for the package itself a scope/
      );
      expect(ran.out.replace(/\s+/g, ' ')).toMatch(/dependencies still follow its own setting/);
    });
  });

  it('should say a refusal in one line and exit 1', async () => {
    const ran = await run('install', join(box, 'nope.tgz'));

    expect(ran.code).toBe(1);
    expect(ran.err).toMatch(/no such file or directory/);
    expect(ran.err).not.toMatch(/at .*\.ts:\d+/);
  });

  it('should link a directory', async () => {
    const at = join(box, 'dev');

    mkdirSync(at);
    writeFileSync(
      join(at, 'package.json'),
      JSON.stringify({ bin: 'cli.js', name: 'dev', version: '0.1.0' })
    );
    writeFileSync(join(at, 'cli.js'), '');

    const ran = await run('link', at);

    expect(ran.out).toBe(`Linked dev 0.1.0 (node) from ${at} (linked)\n`);
    expect(readRecords(dir).dev!.linked).toBe(true);
  });

  it('should uninstall', async () => {
    await run('install', pack('deploy'));

    const ran = await run('uninstall', 'deploy');

    expect(ran.out).toBe('Removed deploy.\n');
    expect(existsSync(join(dir, 'deploy'))).toBe(false);

    const again = await run('uninstall', 'deploy');

    expect(again.err).toMatch(/No extension is installed as "deploy"/);
    expect(again.code).toBe(1);
  });

  describe('list', () => {
    it('should say there are none when the directory is not there', async () => {
      const ran = await run('list');

      expect(ran.out).toBe('No extensions are installed.\n');
      expect(ran.code).toBe(0);
    });

    it('should show each record: mount, package, version, kind and source', async () => {
      await run('install', pack('deploy', sigilPkg('@acme/deploy', '1.4.0')));

      const at = join(box, 'dev');

      mkdirSync(at);
      writeFileSync(
        join(at, 'package.json'),
        JSON.stringify({ bin: 'cli.js', name: 'dev', version: '0.1.0' })
      );
      writeFileSync(join(at, 'cli.js'), '');
      await run('link', at);

      const ran = await run('list');
      const lines = ran.out.trimEnd().split('\n');

      expect(lines[0]).toMatch(/^NAME\s+PACKAGE\s+VERSION\s+KIND\s+SOURCE$/);
      expect(lines[1]).toMatch(/^deploy\s+@acme\/deploy\s+1\.4\.0\s+sigil\s+.*deploy\.tgz$/);
      expect(lines[2]).toMatch(/^dev\s+dev\s+0\.1\.0\s+node\s+.* \(linked\)$/);
    });

    it('should list as data with --json, and print no table beside it', async () => {
      await run('install', pack('deploy', sigilPkg('@acme/deploy', '1.4.0')));

      const ran = await run('list', '--json');

      expect(JSON.parse(ran.out)).toEqual({
        extensions: [
          {
            kind: 'sigil',
            linked: false,
            mount: 'deploy',
            package: '@acme/deploy',
            source: pack('deploy'),
            version: '1.4.0',
          },
        ],
      });
    });

    it('should report what it cannot use and why, rather than leaving it out', async () => {
      await run('install', pack('good'));

      mkdirSync(join(dir, 'broken'));
      writeFileSync(join(dir, 'broken', 'extension.json'), '{ nope');

      mkdirSync(join(dir, 'oldformat'));
      writeFileSync(join(dir, 'oldformat', 'extension.json'), JSON.stringify({ format: 2 }));

      const ran = await run('list');

      expect(ran.out).toMatch(/^good\s/m);
      expect(ran.out).toMatch(/Not usable:/);
      expect(ran.out).toMatch(/broken: its extension.json is unusable: it is not valid JSON/);
      expect(ran.out).toMatch(
        /oldformat: its extension.json is unusable: its format is 2, and only 1 is read/
      );
    });

    it('should report what the mount left out, installed or declared by the app', async () => {
      await run('install', pack('deploy'));
      await run('install', pack('fine'));

      const ran = await runCommand({
        argv: ['extensions', 'list', '--json'],
        schema: {
          commands: {
            // the app's own command takes the name, so the installed one is skipped
            deploy: { desc: 'The app’s own', run: () => undefined },
            extensions: extensionsCommand({ dir }),
          },
          extensions: { ...installedExtensions(dir), gone: join(box, 'not-there') },
          name: 'host',
        },
      });
      const { extensions } = JSON.parse(ran.out) as {
        extensions: { mount: string; problem?: string; source: string }[];
      };
      const by = Object.fromEntries(extensions.map((row) => [row.mount, row]));

      expect(ran.code).toBe(0);
      // a sound record, and the reason the mount gave for leaving it out
      expect(by.deploy?.problem).toMatch(/deploy/);
      expect(by.fine?.problem).toBeUndefined();
      // and one with no record at all, which is the app's own declaration
      expect(by.gone?.problem).toMatch(/not found/);
      expect(by.gone?.source).toBe(join(box, 'not-there'));

      const human = await runCommand({
        argv: ['extensions', 'list'],
        schema: {
          commands: {
            deploy: { desc: 'The app’s own', run: () => undefined },
            extensions: extensionsCommand({ dir }),
          },
          extensions: installedExtensions(dir),
          name: 'host',
        },
      });

      expect(human.out).toMatch(/Not usable:\n {2}deploy: /);
    });

    it('should report a record whose files are gone', async () => {
      await run('install', pack('deploy'));

      const { rmSync } = await import('node:fs');

      rmSync(join(dir, 'deploy', '1.0.0'), { force: true, recursive: true });

      const ran = await run('list');

      expect(ran.out).toMatch(/deploy: its files .* is missing/);
    });

    it('should say a linked directory that moved away is missing', async () => {
      const at = join(box, 'dev');

      mkdirSync(at);
      writeFileSync(
        join(at, 'package.json'),
        JSON.stringify({ bin: 'cli.js', name: 'dev', version: '0.1.0' })
      );
      writeFileSync(join(at, 'cli.js'), '');
      await run('link', at);

      const { rmSync } = await import('node:fs');

      rmSync(at, { force: true, recursive: true });

      expect((await run('list')).out).toMatch(/dev: the linked directory .* is missing/);
    });

    it('should not print a token a record already holds, as an older installer wrote it', async () => {
      mkdirSync(join(dir, 'old'), { recursive: true });
      writeFileSync(
        join(dir, 'old', 'extension.json'),
        JSON.stringify({
          format: 1,
          kind: 'node',
          linked: false,
          name: 'old',
          path: 'x',
          source: { type: 'url', url: 'https://user:hunter2@x.example/a.tgz?sig=hunter2' },
          version: '1.0.0',
        })
      );

      const ran = await run('list');

      expect(ran.out).toContain('https://…@x.example/a.tgz?… (unverified)');
      expect(ran.out).not.toContain('hunter2');
      expect((await run('list', '--json')).out).not.toContain('hunter2');
    });

    it('should escape what a record holds before it reaches the terminal', async () => {
      mkdirSync(join(dir, 'odd'), { recursive: true });
      writeFileSync(
        join(dir, 'odd', 'extension.json'),
        JSON.stringify({
          format: 1,
          kind: 'node',
          linked: false,
          name: 'odd\u001b[31m',
          path: 'x',
          source: { type: 'url', url: 'https://x.example/\u001b[31m' },
          version: '1\u001b[0m',
        })
      );

      const ran = await run('list');

      expect(ran.out).not.toContain('\u001b');
    });
  });
});
