import { installedExtensions } from '../../../src/extensions/index.js';
import {
  installDependencies,
  installScripts,
} from '../../../src/extensions/install/dependencies.js';
import {
  extensionsCommand,
  installExtension,
  uninstallExtension,
} from '../../../src/extensions/install/index.js';
import { runCommand } from '../../../src/testing/command.js';
import { whichSync } from '../../../src/which.js';
import { tempDir } from '../../temp.js';
import { readRecords, sigilPkg, tgz, writeStub, type Member } from './helpers.js';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Installing a package whose dependencies are not inside it.
 *
 * The package manager is a stub on a `PATH` built here: nothing touches the
 * network or the real npm cache, and what is asserted is what the installer asked
 * of it and what it did with the answer. One test at the end runs the real `npm`,
 * against a tarball the package carries, with its cache and its configuration in
 * the scratch directory.
 */

let box: string;
let dir: string;
let log: string;

beforeEach(() => {
  box = tempDir('sigil-ext-deps-');
  dir = join(box, 'extensions');
  log = join(box, 'stub.log');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The stub's body: records how it was run, then does what the environment says. */
const STUB = `
const { appendFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const env = process.env;
appendFileSync(env.STUB_LOG, JSON.stringify({
  argv: process.argv.slice(2),
  cwd: process.cwd(),
  config: ['.npmrc', '.pnpmfile.cjs', '.pnpmfile.mjs', '.yarnrc', '.yarnrc.yml', 'bunfig.toml', 'pnpm-workspace.yaml'].filter((file) => existsSync(join(process.cwd(), file))),
  nodeDefault: env.NoDefaultCurrentDirectoryInExePath,
  registry: Object.fromEntries(Object.entries(env).filter(([key]) => /^(npm|pnpm|bun)_config_registry$/i.test(key))),
}) + '\\n');
if (env.STUB_SAY) process.stderr.write(env.STUB_SAY.replace('<cwd>', process.cwd()) + '\\n');
if (env.STUB_WAIT) { const until = Date.now() + 30000; while (!existsSync(env.STUB_WAIT) && Date.now() < until) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); } }
if (env.STUB_EXIT && env.STUB_EXIT !== '0') process.exit(Number(env.STUB_EXIT));
if (env.STUB_LAYOUT === 'outside') {
  mkdirSync('node_modules');
  symlinkSync(env.STUB_TARGET, join('node_modules', 'left'), 'dir');
  process.exit(0);
}
if (env.STUB_EXTRA) {
  // a link the manifest does not name, which is what an optional dependency or a workspace is
  mkdirSync(join('node_modules', 'left'), { recursive: true });
  writeFileSync(join('node_modules', 'left', 'package.json'), '{"name":"left"}');
  mkdirSync(join('node_modules', 'left', 'node_modules'), { recursive: true });
  symlinkSync(env.STUB_TARGET === 'none' ? join(process.cwd(), 'nowhere') : env.STUB_TARGET, join('node_modules', 'left', 'node_modules', 'extra'), 'dir');
  process.exit(0);
}
if (env.STUB_LAYOUT === 'pnpm') {
  const real = join('node_modules', '.pnpm', 'left', 'node_modules', 'left');
  mkdirSync(real, { recursive: true });
  writeFileSync(join(real, 'package.json'), '{"name":"left"}');
  symlinkSync(join('.pnpm', 'left', 'node_modules', 'left'), join('node_modules', 'left'), 'dir');
  process.exit(0);
}
const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
for (const name of Object.keys(manifest.dependencies ?? {})) {
  const at = join('node_modules', name);
  mkdirSync(at, { recursive: true });
  const dep = { name, version: '1.0.0', ...JSON.parse(env.STUB_DEP ?? '{}') };
  writeFileSync(join(at, 'package.json'), JSON.stringify(dep));
  if (env.STUB_GYP) writeFileSync(join(at, 'binding.gyp'), '{}');
}
`;

/**
 * Puts a package manager called `name` on a `PATH` of its own, which is that
 * directory and nothing else. A `.cmd` on Windows, where that is what a manager
 * is and what `which()` finds.
 */
function manager(name: string, env: Record<string, string> = {}): string {
  const bin = join(box, `bin-${name}`);
  const body = join(bin, 'stub.cjs');

  mkdirSync(bin, { recursive: true });
  writeFileSync(body, STUB);

  if (process.platform === 'win32') {
    writeFileSync(join(bin, `${name}.cmd`), `@"${process.execPath}" "${body}" %*\r\n`);
  } else {
    writeStub(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${body}" "$@"\n`);
  }

  vi.stubEnv('STUB_LOG', log);

  for (const [key, value] of Object.entries(env)) {
    vi.stubEnv(key, value);
  }

  return bin;
}

/** Makes these directories the whole of `PATH`. */
function onPath(...bins: string[]): void {
  vi.stubEnv('PATH', bins.join(delimiter));
}

/** What the stub was asked, one entry per run. */
function runs(): {
  argv: string[];
  config: string[];
  cwd: string;
  nodeDefault?: string;
  registry: Record<string, string>;
}[] {
  return existsSync(log)
    ? readFileSync(log, 'utf-8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    : [];
}

/** A tarball in the box, holding an extension that depends on `left`. */
function pack(extra: Manifest = {}, files: readonly Member[] = []): string {
  const at = join(box, 'ext.tgz');

  writeFileSync(
    at,
    tgz([...sigilPkg('ext', '1.0.0', { dependencies: { left: '^1' }, ...extra }), ...files])
  );

  return at;
}

type Manifest = Record<string, unknown>;

/** What is in the store besides a mount, which should be nothing an install left behind. */
function leftovers(): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.startsWith('.')) : [];
}

describe('a package whose dependencies are not inside it', () => {
  it('should install them with a package manager, in the package, and keep them there', async () => {
    onPath(manager('npm'));

    const installed = await installExtension(pack(), { dir });
    const [ran] = runs();

    expect(runs()).toHaveLength(1);
    expect(existsSync(join(installed.dir, 'node_modules', 'left', 'package.json'))).toBe(true);
    // in the scratch directory the install is made in, and not where it ended up
    expect(ran?.cwd).not.toBe(installed.dir);
    expect(readRecords(dir).ext?.path).toBeDefined();
    expect(installed.warnings).toBeUndefined();
    expect(leftovers()).toEqual([]);
    expect(Object.keys(installedExtensions(dir))).toEqual(['ext']);
  });

  it('should ask for production dependencies only, with no install script and no lockfile', async () => {
    onPath(manager('npm'));

    await installExtension(pack(), { dir });

    expect(runs()[0]?.argv).toEqual(
      expect.arrayContaining([
        'install',
        '--omit=dev',
        '--ignore-scripts',
        '--no-package-lock',
        '--legacy-peer-deps',
      ])
    );
  });

  it.each([
    [
      'pnpm',
      [
        '--prod',
        '--ignore-scripts',
        '--ignore-workspace',
        '--no-lockfile',
        '--ignore-pnpmfile',
        '--config.auto-install-peers=false',
        '--config.manage-package-manager-versions=false',
      ],
    ],
    ['bun', ['--production', '--omit=peer', '--ignore-scripts', '--no-save']],
    ['yarn', ['--production', '--ignore-scripts', '--no-lockfile']],
  ])('should use %s when it is the one there is, with its own spelling', async (name, flags) => {
    onPath(manager(name));

    await installExtension(pack(), { dir });

    expect(runs()[0]?.argv).toEqual(expect.arrayContaining(['install', ...flags]));
  });

  it('should prefer npm, then pnpm, then bun, then yarn', async () => {
    const bins = {
      bun: manager('bun'),
      npm: manager('npm'),
      pnpm: manager('pnpm'),
      yarn: manager('yarn'),
    };
    // the four share one stub and ask for different things, so the flags say who ran
    const ran = (version: string, ...names: (keyof typeof bins)[]): Promise<unknown> => {
      onPath(...names.map((name) => bins[name]));

      return installExtension(pack({ version }), { dir });
    };

    await ran('1.0.0', 'yarn', 'bun', 'pnpm', 'npm');
    await ran('1.0.1', 'yarn', 'bun', 'pnpm');
    await ran('1.0.2', 'yarn', 'bun');
    await ran('1.0.3', 'yarn');

    expect(
      runs().map(({ argv }) =>
        argv.find((arg) => /^--(?:omit=dev|prod|no-save|non-interactive)$/.test(arg))
      )
    ).toEqual(['--omit=dev', '--prod', '--no-save', '--non-interactive']);
  });

  it('should say which package manager to install when there is none, and install nothing', async () => {
    onPath(join(box, 'nothing-here'));

    await expect(installExtension(pack(), { dir })).rejects.toThrow(
      /needs a package manager, and none is on PATH. Install npm/
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it('should show what the package manager said when it fails, and install nothing', async () => {
    onPath(
      manager('npm', { STUB_EXIT: '1', STUB_SAY: 'npm error 404 left is not in the registry' })
    );

    const failure = installExtension(pack(), { dir });

    await expect(failure).rejects.toThrow(
      /npm could not install the package's dependencies \(exit 1\)/
    );
    await expect(failure).rejects.toThrow(/ {2}npm error 404 left is not in the registry/);
    await expect(failure).rejects.toThrow(/Nothing was installed\./);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('should leave the scratch directory out of what it says', async () => {
    onPath(
      manager('npm', {
        STUB_EXIT: '1',
        STUB_SAY: 'cannot write <cwd>',
      })
    );

    const thrown = await installExtension(pack(), { dir }).catch((error: unknown) => error);

    expect((thrown as Error).message).toContain('cannot write the package\n');
    expect((thrown as Error).message).not.toContain('.partial-');
  });

  it('should name what it will not run: a dependency with an install script, or a binding.gyp', async () => {
    onPath(manager('npm', { STUB_DEP: JSON.stringify({ scripts: { postinstall: 'node x.js' } }) }));

    const installed = await installExtension(pack(), { dir });

    expect(installed.warnings).toEqual([
      'install scripts are never run, and this dependency declares one: left@1.0.0. The extension may not load.',
    ]);

    vi.unstubAllEnvs();
    onPath(manager('npm', { STUB_GYP: '1' }));

    const native = await installExtension(pack({ version: '1.0.1' }), { dir });

    expect(native.warnings?.[0]).toMatch(/this dependency declares one: left@1\.0\.0/);
  });

  it('should say nothing about a binding.gyp the package says is not to be built', async () => {
    onPath(manager('npm', { STUB_DEP: JSON.stringify({ gypfile: false }), STUB_GYP: '1' }));

    expect((await installExtension(pack(), { dir })).warnings).toBeUndefined();
  });

  it('should not run the package manager when everything is already inside', async () => {
    onPath(join(box, 'nothing-here'));

    await installExtension(
      pack({}, [{ data: '{"name":"left"}', path: 'package/node_modules/left/package.json' }]),
      { dir }
    );

    expect(runs()).toEqual([]);
    expect(readRecords(dir).ext).toBeDefined();
  });

  it('should not run it for a package with no dependencies, which is a built extension', async () => {
    onPath(join(box, 'nothing-here'));

    await installExtension(
      (() => {
        const at = join(box, 'built.tgz');

        writeFileSync(at, tgz(sigilPkg('built', '1.0.0')));

        return at;
      })(),
      { dir }
    );

    expect(runs()).toEqual([]);
  });

  it('should refuse a dependency whose name is a path, before anything is run', async () => {
    onPath(manager('npm'));

    await expect(
      installExtension(pack({ dependencies: { '../x': '1' } }), { dir })
    ).rejects.toThrow(/depends on \.\.\/x, which is not a name a package can have/);
    expect(runs()).toEqual([]);
  });

  it('should refuse a bad --name before it spends minutes on the dependencies', async () => {
    onPath(manager('npm'));

    await expect(installExtension(pack(), { dir, name: '../x' })).rejects.toThrow();
    expect(runs()).toEqual([]);
  });

  it('should delete the configuration a package carries, which is the publisher’s and not the user’s', async () => {
    onPath(manager('npm'));

    const files = [
      '.npmrc',
      '.pnpmfile.cjs',
      '.pnpmfile.mjs',
      '.yarnrc',
      '.yarnrc.yml',
      'bunfig.toml',
      'pnpm-workspace.yaml',
    ];

    await installExtension(
      pack(
        {},
        files.map((file) => ({ data: 'x\n', path: `package/${file}` }))
      ),
      { dir }
    );

    expect(runs()[0]?.config).toEqual([]);
  });

  it('should not let cmd.exe look for a program in the package first', async () => {
    // some environments already set it, which would make this pass for nothing
    vi.stubEnv('NoDefaultCurrentDirectoryInExePath', undefined);
    onPath(manager('npm'));

    await installExtension(pack(), { dir });

    expect(runs()[0]?.nodeDefault).toBe('1');
  });

  // not on Windows, where the manager is a `cmd.exe` and its child, and ending that tree
  // (`taskkill`) has not been seen to work: the test would be the first to find out
  it.skipIf(process.platform === 'win32')(
    'should stop a package manager that takes too long, and say so, with what it printed',
    async () => {
      // the stub waits 30 s for a file that never comes; it is given a second
      onPath(manager('npm', { STUB_SAY: 'npm warn still going', STUB_WAIT: join(box, 'never') }));
      mkdirSync(join(box, 'slow'));
      writeFileSync(join(box, 'slow', 'package.json'), '{}');

      const started = Date.now();

      await expect(
        installDependencies(join(box, 'slow'), { dependencies: { left: '1' } }, { timeout: 1000 })
      ).rejects.toThrow(
        /npm took longer than 1 seconds[\s\S]*npm warn still going[\s\S]*Nothing was installed/
      );
      // the exit was waited for, which a kill of the manager itself gives at once
      expect(Date.now() - started).toBeLessThan(5000);
    }
  );

  it('should refuse a name another extension holds before it runs the package manager', async () => {
    onPath(manager('npm'));
    await installExtension(
      (() => {
        const at = join(box, 'other.tgz');

        writeFileSync(at, tgz(sigilPkg('other', '1.0.0')));

        return at;
      })(),
      { dir, name: 'ext' }
    );

    await expect(installExtension(pack(), { dir })).rejects.toThrow(/"ext" is already installed/);
    expect(runs()).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')(
    'should refuse a dependency that came out as a link to outside the package',
    async () => {
      // `file:../x` is how npm writes one: node_modules/x -> ../../x
      const outside = join(box, 'outside');

      mkdirSync(outside);
      writeFileSync(join(outside, 'package.json'), '{"name":"left"}');
      onPath(manager('npm', { STUB_LAYOUT: 'outside', STUB_TARGET: outside }));

      await expect(installExtension(pack(), { dir })).rejects.toThrow(
        /depends on left through a link to somewhere outside itself/
      );
      expect(readdirSync(dir)).toEqual([]);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should refuse a link anywhere in node_modules that leads outside, or leads nowhere',
    async () => {
      const outside = join(box, 'outside');

      mkdirSync(outside);

      for (const target of [outside, 'none']) {
        vi.unstubAllEnvs();
        onPath(manager('npm', { STUB_EXTRA: '1', STUB_TARGET: target }));

        await expect(installExtension(pack(), { dir })).rejects.toThrow(
          /node_modules\/left\/node_modules\/extra in the package's node_modules is a link to somewhere outside it/
        );
      }

      expect(readdirSync(dir)).toEqual([]);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should accept a link that stays inside, which is pnpm’s layout',
    async () => {
      onPath(manager('npm', { STUB_LAYOUT: 'pnpm' }));

      const installed = await installExtension(pack(), { dir });

      expect(existsSync(join(installed.dir, 'node_modules', 'left', 'package.json'))).toBe(true);
    }
  );

  it('should not hold the mount’s lock while the package manager runs', async () => {
    // a waiter waits for a rename and a write, never for somebody else's install
    onPath(manager('npm'));
    await installExtension(pack({ version: '1.0.0' }), { dir });

    const release = join(box, 'release');

    vi.stubEnv('STUB_WAIT', release);

    const slow = installExtension(pack({ version: '1.1.0' }), { dir });

    // the second install is inside its package manager once the stub has logged twice
    for (let i = 0; i < 400 && runs().length < 2; i++) {
      await new Promise((done) => setTimeout(done, 25));
    }

    expect(runs()).toHaveLength(2);

    // the same mount, changed while it runs, which is a wait of 45 s if the lock were held
    await uninstallExtension('ext', { dir });
    writeFileSync(release, 'go');
    await slow;

    expect(readRecords(dir).ext?.version).toBe('1.1.0');
  });
});

describe('the registry an install was given', () => {
  const ACME = 'https://acme.test/npm';

  it('should tell the package manager the registry that was named, in both spellings it is read by', async () => {
    onPath(manager('npm'));

    await installExtension(pack(), { dir, registry: ACME });

    expect(runs()[0]?.registry).toEqual({
      npm_config_registry: `${ACME}/`,
      pnpm_config_registry: `${ACME}/`,
    });
  });

  it('should pass on what `--registry` was given', async () => {
    onPath(manager('npm'));

    const ran = await runCommand({
      argv: ['extensions', 'install', pack(), '--registry', ACME],
      schema: { commands: { extensions: extensionsCommand({ dir }) }, name: 'host' },
    });

    expect(ran.code).toBe(0);
    expect(runs()[0]?.registry.npm_config_registry).toBe(`${ACME}/`);
  });

  it('should replace the registry the environment holds, whatever its name, and not leave two', async () => {
    onPath(manager('npm'));
    vi.stubEnv('npm_config_registry', 'https://env.test/lower');
    vi.stubEnv('NPM_CONFIG_REGISTRY', 'https://env.test/upper');
    vi.stubEnv('PNPM_CONFIG_REGISTRY', 'https://env.test/pnpm');
    // bun reads this one, and it beat the explicit registry while it was left in place
    vi.stubEnv('BUN_CONFIG_REGISTRY', 'https://env.test/bun');

    await installExtension(pack(), { dir, registry: ACME });

    // the case of what is left is the platform's: Windows has one variable per name
    expect(
      Object.entries(runs()[0]?.registry ?? {}).map(([key, value]) => [key.toLowerCase(), value])
    ).toEqual(
      expect.arrayContaining([
        ['npm_config_registry', `${ACME}/`],
        ['pnpm_config_registry', `${ACME}/`],
      ])
    );
    expect(Object.keys(runs()[0]?.registry ?? {})).toHaveLength(2);
  });

  it('should leave the environment alone when no registry was given, because the manager reads it', async () => {
    onPath(manager('npm'));
    vi.stubEnv('NPM_CONFIG_REGISTRY', undefined);
    vi.stubEnv('PNPM_CONFIG_REGISTRY', undefined);
    vi.stubEnv('npm_config_registry', 'https://env.test/lower');
    vi.stubEnv('pnpm_config_registry', 'https://env.test/pnpm');

    await installExtension(pack(), { dir });

    expect(runs()[0]?.registry).toEqual({
      npm_config_registry: 'https://env.test/lower',
      pnpm_config_registry: 'https://env.test/pnpm',
    });
  });

  it('should hand a path with a shell metacharacter in it over whole', async () => {
    onPath(manager('npm'));

    await installExtension(pack(), { dir, registry: 'https://acme.test/a&b;c%25d' });

    expect(runs()[0]?.registry.npm_config_registry).toBe('https://acme.test/a&b;c%25d/');
  });

  it('should refuse one that is not a registry before it runs the package manager', async () => {
    onPath(manager('npm'));

    await expect(
      installExtension(pack(), { dir, registry: 'http://acme.test/npm' })
    ).rejects.toThrow(/the registry option \(--registry\) is an http:\/\/ URL/);
    expect(runs()).toEqual([]);
    expect(leftovers()).toEqual([]);
  });

  it('should not read it for a package with no dependencies to install', async () => {
    onPath(manager('npm'));

    const none = join(box, 'none.tgz');

    writeFileSync(none, tgz(sigilPkg('none', '1.0.0')));

    await installExtension(none, { dir, registry: 'http://acme.test/npm' });

    expect(runs()).toEqual([]);
    expect(Object.keys(readRecords(dir))).toEqual(['none']);
  });
});

describe('the extensions install command', () => {
  it('should print what it will not run on stderr, and the answer on stdout', async () => {
    onPath(
      manager('npm', { STUB_DEP: JSON.stringify({ scripts: { install: 'node-gyp rebuild' } }) })
    );

    const ran = await runCommand({
      argv: ['extensions', 'install', pack()],
      schema: { commands: { extensions: extensionsCommand({ dir }) }, name: 'host' },
    });

    expect(ran.err).toBe(
      'warning: install scripts are never run, and this dependency declares one: left@1.0.0. The extension may not load.\n'
    );
    expect(ran.out).toMatch(/^Installed ext 1\.0\.0/);
    expect(ran.code).toBe(0);
  });
});

describe('installScripts()', () => {
  /** Writes `node_modules/<path>/package.json`. */
  function put(at: string, manifest: Manifest, extra: Record<string, string> = {}): void {
    mkdirSync(join(box, 'pkg', 'node_modules', at), { recursive: true });
    writeFileSync(join(box, 'pkg', 'node_modules', at, 'package.json'), JSON.stringify(manifest));

    for (const [name, text] of Object.entries(extra)) {
      writeFileSync(join(box, 'pkg', 'node_modules', at, name), text);
    }
  }

  it('should find the three script names, a binding.gyp, and a scoped package', () => {
    put('a', { name: 'a', scripts: { preinstall: 'x' }, version: '1.0.0' });
    put('b', { name: 'b', scripts: { install: 'x' }, version: '2.0.0' });
    put('c', { name: 'c', scripts: { postinstall: 'x' }, version: '3.0.0' });
    put('d', { name: 'd', version: '4.0.0' }, { 'binding.gyp': '{}' });
    put('@s/e', { name: '@s/e', scripts: { postinstall: 'x' } });
    put('f', { name: 'f', scripts: { test: 'x', prepare: 'x' }, version: '1.0.0' });

    expect(installScripts(join(box, 'pkg'))).toEqual([
      '@s/e',
      'a@1.0.0',
      'b@2.0.0',
      'c@3.0.0',
      'd@4.0.0',
    ]);
  });

  it('should look inside a nested node_modules, and inside pnpm’s store', () => {
    put('a/node_modules/deep', { name: 'deep', scripts: { install: 'x' }, version: '1.0.0' });
    put('.pnpm/p@1/node_modules/p', { name: 'p', scripts: { install: 'x' }, version: '1.0.0' });

    expect(installScripts(join(box, 'pkg'))).toEqual(['deep@1.0.0', 'p@1.0.0']);
  });

  it.skipIf(process.platform === 'win32')(
    'should read a package once, however many links lead to it',
    () => {
      put('.pnpm/p@1/node_modules/p', { name: 'p', scripts: { install: 'x' }, version: '1.0.0' });
      symlinkSync(
        join(box, 'pkg', 'node_modules', '.pnpm', 'p@1', 'node_modules', 'p'),
        join(box, 'pkg', 'node_modules', 'p')
      );

      expect(installScripts(join(box, 'pkg'))).toEqual(['p@1.0.0']);
    }
  );

  it('should be empty when there is no node_modules', () => {
    mkdirSync(join(box, 'pkg'));

    expect(installScripts(join(box, 'pkg'))).toEqual([]);
  });
});

describe('the real npm', () => {
  const npm = whichSync('npm');

  it.skipIf(npm === undefined)(
    'should install a dependency the package carries as a tarball, offline, into its own node_modules',
    async () => {
      const left = tgz([
        {
          data: JSON.stringify({
            name: 'left',
            scripts: { postinstall: 'node x.js' },
            version: '1.2.3',
          }),
          path: 'package/package.json',
        },
        { data: 'module.exports = 1;\n', path: 'package/index.js' },
      ]);

      // npm's cache and configuration are this test's, and nothing is asked of a registry
      const scratch = join(box, 'npm');

      mkdirSync(scratch);
      writeFileSync(join(scratch, 'userrc'), '');
      writeFileSync(join(scratch, 'globalrc'), '');
      vi.stubEnv('npm_config_cache', join(scratch, 'cache'));
      vi.stubEnv('npm_config_userconfig', join(scratch, 'userrc'));
      vi.stubEnv('npm_config_globalconfig', join(scratch, 'globalrc'));
      vi.stubEnv('npm_config_offline', 'true');
      vi.stubEnv('npm_config_update_notifier', 'false');

      const installed = await installExtension(
        pack({ dependencies: { left: 'file:./vendor/left-1.2.3.tgz' } }, [
          { data: left, path: 'package/vendor/left-1.2.3.tgz' },
        ]),
        { dir }
      );

      expect(
        JSON.parse(
          readFileSync(join(installed.dir, 'node_modules', 'left', 'package.json'), 'utf-8')
        ).version
      ).toBe('1.2.3');
      // the script was not run, and the extension is told so
      expect(installed.warnings?.[0]).toMatch(/left@1\.2\.3/);
      expect(existsSync(join(installed.dir, 'package-lock.json'))).toBe(false);
      expect(leftovers()).toEqual([]);
    },
    60_000
  );
});
