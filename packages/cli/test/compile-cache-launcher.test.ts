import { appFile, generateLauncher } from '../src/build/launcher.ts';
import { bundleWrites } from '../src/commands/_inspect.ts';
import { linkedFixture } from './copy-fixture.ts';
import { run as spawnNode } from './spawned.ts';
import { tempDir } from './temp.ts';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../src/sigil.ts');
const fixture = resolve(here, 'fixtures', 'buildable');

/** The build's own name for what it writes, which `bin` in the fixture's manifest names. */
const NAME = 'buildable';

/** Every file under a directory, so that "nothing was written" is one assertion. */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

/**
 * What a run is given so that the compile cache is the only thing under test, and so that it
 * writes to a directory the suite removes (SIG-422): the temporary directory is Node's default
 * location, and it is named by `TMPDIR` on POSIX and by `TEMP` and `TMP` on Windows. The suite
 * sets `NODE_DISABLE_COMPILE_CACHE=1` for everything it spawns, so a test about the cache has to
 * take that away; `undefined` removes a variable.
 */
function cacheEnv(tmp: string, more: Record<string, string | undefined> = {}) {
  return {
    NODE_COMPILE_CACHE: undefined,
    NODE_DISABLE_COMPILE_CACHE: undefined,
    TEMP: tmp,
    TMP: tmp,
    TMPDIR: tmp,
    ...more,
  };
}

/**
 * `"compileCache": true` in `sigil.json` (SIG-1347): the executable a build writes is a launcher
 * that turns Node's compile cache on and then imports the bundle, because the cache holds only
 * what is compiled after the call.
 */
describe('a built app with the compile cache on', () => {
  const on = linkedFixture(fixture, 'sigil-cache-on-');
  const off = linkedFixture(fixture, 'sigil-cache-off-');
  const onBin = join(on, 'dist', `${NAME}.mjs`);
  const offBin = join(off, 'dist', `${NAME}.mjs`);

  beforeAll(async () => {
    writeFileSync(join(on, 'sigil.json'), '{ "compileCache": true }\n');
    for (const app of [on, off]) {
      const ran = await spawnNode(cli, app, ['build', '--quiet'], {
        NODE_DISABLE_COMPILE_CACHE: '1',
      });

      expect(ran.code, ran.stderr).toBe(0);
    }
  }, 120_000);

  it('should write the launcher as the executable and the bundle beside it', () => {
    const launcher = readFileSync(onBin, 'utf-8');

    expect(launcher).toMatch(/^#!\/usr\/bin\/env node\n/);
    expect(launcher).toContain('module.enableCompileCache?.()');
    expect(launcher).toContain(`await import("./${appFile(NAME)}")`);
    expect(existsSync(join(on, 'dist', appFile(NAME)))).toBe(true);
    expect(existsSync(join(on, 'dist', `${appFile(NAME)}.map`))).toBe(true);
    // the bit a shebang needs, which is not what the generated entry's mode used to say
    if (process.platform !== 'win32') {
      expect(statSync(onBin).mode & 0o111).not.toBe(0);
    }
  });

  it('should write the cache into the temporary directory, where Node puts it by default', async () => {
    const tmp = tempDir('sigil-cache-default-');
    const ran = await spawnNode(onBin, on, ['--version'], cacheEnv(tmp));

    expect(ran.code, ran.stderr).toBe(0);
    expect(filesUnder(join(tmp, 'node-compile-cache')).length).toBeGreaterThan(0);
  });

  it('should write nothing for the same app built with it off', async () => {
    const tmp = tempDir('sigil-cache-none-');
    const ran = await spawnNode(offBin, off, ['--version'], cacheEnv(tmp));

    expect(ran.code, ran.stderr).toBe(0);
    expect(filesUnder(tmp)).toStrictEqual([]);
  });

  it('should leave the directory to NODE_COMPILE_CACHE where it is set', async () => {
    const tmp = tempDir('sigil-cache-ignored-');
    const chosen = tempDir('sigil-cache-chosen-');
    const ran = await spawnNode(
      onBin,
      on,
      ['--version'],
      cacheEnv(tmp, { NODE_COMPILE_CACHE: chosen })
    );

    expect(ran.code, ran.stderr).toBe(0);
    expect(filesUnder(chosen).length).toBeGreaterThan(0);
    expect(filesUnder(tmp)).toStrictEqual([]);
  });

  it('should write nothing under NODE_DISABLE_COMPILE_CACHE, and still run', async () => {
    const tmp = tempDir('sigil-cache-disabled-');
    const ran = await spawnNode(
      onBin,
      on,
      ['--version'],
      cacheEnv(tmp, { NODE_DISABLE_COMPILE_CACHE: '1' })
    );

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stdout.trim()).not.toBe('');
    expect(filesUnder(tmp)).toStrictEqual([]);
  });

  it('should answer what the app without it answers', async () => {
    const tmp = tempDir('sigil-cache-same-');

    for (const argv of [['--version'], ['--help'], ['greet', '--help'], ['nope']]) {
      const withCache = await spawnNode(onBin, on, argv, cacheEnv(tmp));
      const without = await spawnNode(offBin, off, argv, cacheEnv(tmp));

      expect(withCache.stdout, argv.join(' ')).toBe(without.stdout);
      expect(withCache.stderr, argv.join(' ')).toBe(without.stderr);
      expect(withCache.code, argv.join(' ')).toBe(without.code);
    }
  });
});

describe('a built app with the setting off', () => {
  it('should write no launcher, whether the key is absent or false, and the same files both ways', async () => {
    const app = linkedFixture(fixture, 'sigil-cache-bytes-');
    const bin = join(app, 'dist', `${NAME}.mjs`);
    const env = { NODE_DISABLE_COMPILE_CACHE: '1' };
    const read = () => ({
      bin: readFileSync(bin, 'utf-8'),
      files: readdirSync(join(app, 'dist')).toSorted(),
    });

    expect((await spawnNode(cli, app, ['build', '--quiet'], env)).code).toBe(0);
    const absent = read();

    writeFileSync(join(app, 'sigil.json'), '{ "compileCache": false }\n');
    expect((await spawnNode(cli, app, ['build', '--quiet'], env)).code).toBe(0);

    expect(read()).toStrictEqual(absent);
    expect(absent.bin).not.toContain('enableCompileCache');
    expect(absent.files).not.toContain(appFile(NAME));
  }, 120_000);
});

describe('the launcher', () => {
  it('should name the bundle beside the executable', () => {
    expect(appFile('tool')).toBe('tool.app.mjs');
  });

  it('should import the bundle as a URL reference, so an odd name is not a fragment', () => {
    expect(generateLauncher('a#b?c%d.app.mjs')).toContain(
      'await import("./a%23b%3Fc%25d.app.mjs");'
    );
  });

  it('should call for no directory and not read the status', () => {
    const source = generateLauncher('tool.app.mjs');

    expect(source).toContain('module.enableCompileCache?.();');
    expect(source).not.toMatch(/enableCompileCache\?\.\(\s*[^\s)]/);
    expect(source).not.toMatch(/=\s*module\.enableCompileCache/);
  });
});

describe('what a build with it on is reported to have written', () => {
  it('should list the launcher beside the bundle, as the executable', async () => {
    const app = linkedFixture(fixture, 'sigil-cache-report-');
    writeFileSync(join(app, 'sigil.json'), '{ "compileCache": true }\n');
    const ran = await spawnNode(cli, app, ['build', '--json'], { NODE_DISABLE_COMPILE_CACHE: '1' });

    expect(ran.code, ran.stderr).toBe(0);
    const report = JSON.parse(ran.stdout) as {
      bin: string;
      files: { file: string; loads: string }[];
    };
    const names = report.files.map((file) => basename(file.file));

    expect(basename(report.bin)).toBe(`${NAME}.mjs`);
    expect(names).toContain(`${NAME}.mjs`);
    expect(names).toContain(appFile(NAME));
  }, 120_000);

  it('should say nothing about the setting when the build honors it', async () => {
    const app = linkedFixture(fixture, 'sigil-cache-quiet-');
    writeFileSync(join(app, 'sigil.json'), '{ "compileCache": true }\n');
    const ran = await spawnNode(cli, app, ['build'], { NODE_DISABLE_COMPILE_CACHE: '1' });

    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stderr).not.toContain('compileCache');
  }, 120_000);
});

describe("an executable of the app's own, with it on", () => {
  it('should stay the bundle, because a module that is imported is not the main one', async () => {
    const app = linkedFixture(fixture, 'sigil-cache-bin-');
    // an own executable is refused beside a directory of commands
    rmSync(join(app, 'src', 'commands'), { force: true, recursive: true });
    writeFileSync(
      join(app, 'src', 'index.ts'),
      "export default { name: 'own', version: '1.0.0', commands: { hi: { desc: 'Say hi', run() {} } } };\n"
    );
    writeFileSync(join(app, 'sigil.json'), '{ "compileCache": true }\n');
    writeFileSync(
      join(app, 'src', 'bin.ts'),
      `import { main } from '@ttylabs/sigil';\nif (import.meta.main) {\n  await main({ schema: { name: 'own', version: '1.0.0', run() { console.log('ran'); } } });\n}\n`
    );
    const ran = await spawnNode(cli, app, ['build', '--quiet', '--bin', 'src/bin.ts'], {
      NODE_DISABLE_COMPILE_CACHE: '1',
    });

    expect(ran.code, ran.stderr).toBe(0);
    // and it says so, once, and does not refuse: `sigil.json` is one file for every command
    expect(ran.stderr).toContain(
      'sigil.json: warning: "compileCache" is ignored for a build with --bin'
    );
    expect(ran.stderr.match(/"compileCache" is ignored/g)).toHaveLength(1);

    // and a report that owns the output carries it instead of drawing it
    const json = await spawnNode(cli, app, ['build', '--json', '--bin', 'src/bin.ts'], {
      NODE_DISABLE_COMPILE_CACHE: '1',
    });

    expect(json.code, json.stderr).toBe(0);
    expect(json.stderr).not.toContain('compileCache');
    const { diagnostics } = JSON.parse(json.stdout) as {
      diagnostics: { message: string; severity: string }[];
    };

    expect(diagnostics).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining('"compileCache" is ignored for a build with --bin'),
        severity: 'warning',
      })
    );
    expect(existsSync(join(app, 'dist', appFile(NAME)))).toBe(false);
    expect(readFileSync(join(app, 'dist', `${NAME}.mjs`), 'utf-8')).not.toContain(
      'enableCompileCache'
    );

    // and it still runs, which a launcher would have stopped it doing
    const own = await spawnNode(join(app, 'dist', `${NAME}.mjs`), app, [], {
      NODE_DISABLE_COMPILE_CACHE: '1',
    });

    expect(own.stdout.trim()).toBe('ran');
  }, 120_000);
});

describe('a build with it on that does not finish', () => {
  it('should leave no launcher over an earlier build, which --no-clean keeps', async () => {
    // SIG-1354. The launcher is written after every gate, so a refused build never wrote one --
    // and the launcher an earlier build left stayed, importing the bundle this refusal removed
    const app = linkedFixture(fixture, 'sigil-cache-refused-');
    const env = { NODE_DISABLE_COMPILE_CACHE: '1' };
    writeFileSync(join(app, 'sigil.json'), '{ "compileCache": true }\n');

    expect((await spawnNode(cli, app, ['build', '--quiet'], env)).code).toBe(0);
    expect(existsSync(join(app, 'dist', `${NAME}.mjs`))).toBe(true);

    // a refusal that is only found after the bundle is written
    writeFileSync(
      join(app, 'src', 'commands', 'quiet.js'),
      "import 'a-package-nothing-resolves';\nexport default { run() {} };\n"
    );
    const ran = await spawnNode(cli, app, ['build', '--quiet', '--no-clean'], env);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('a-package-nothing-resolves');
    expect(existsSync(join(app, 'dist', appFile(NAME)))).toBe(false);
    expect(existsSync(join(app, 'dist', `${NAME}.mjs`))).toBe(false);
  }, 120_000);
});

describe('a build with it on that finds a directory at the launcher', () => {
  it('should refuse in the sentence every other file gets, and not with the file system error', async () => {
    const app = linkedFixture(fixture, 'sigil-cache-dir-');
    writeFileSync(join(app, 'sigil.json'), '{ "compileCache": true }\n');
    mkdirSync(join(app, 'dist', `${NAME}.mjs`), { recursive: true });
    const ran = await spawnNode(cli, app, ['build', '--quiet', '--no-clean'], {
      NODE_DISABLE_COMPILE_CACHE: '1',
    });

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('which is a directory');
    expect(ran.stderr).not.toContain('EISDIR');
  }, 120_000);
});

describe('the names a build writes', () => {
  it('should include the bundle only when a launcher moved it', () => {
    expect(bundleWrites('tool')).not.toContain(appFile('tool'));
    expect(bundleWrites('tool', true)).toStrictEqual(
      expect.arrayContaining([appFile('tool'), `${appFile('tool')}.map`])
    );
  });
});
