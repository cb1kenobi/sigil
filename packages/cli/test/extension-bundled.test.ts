import { binaryName, hostTarget, label } from '../src/build/compile.ts';
import { linkedFixture } from './copy-fixture.ts';
import { run } from './spawned.ts';
import { tempDir } from './temp.ts';
import { whichSync } from '@ttylabs/sigil/which';
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../src/sigil.ts');

/** Whether Bun is installed, which is what compiles a binary for this host without a download. */
const hasBun = Boolean(whichSync('bun'));

/** Runs a program with nothing on stdin and reads what it printed. */
function execute(
  file: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = {}
): Promise<{ code: number; stderr: string; stdout: string }> {
  return new Promise((settle) => {
    execFile(
      file,
      [...args],
      { env: { ...process.env, ...env }, timeout: 60_000 },
      (error, stdout, stderr) => {
        settle({
          code: error === null ? 0 : typeof error.code === 'number' ? error.code : 1,
          stderr,
          stdout,
        });
      }
    );
  });
}

/**
 * A sigil extension declared with a literal path, bundled by `sigil build` (SIG-1012).
 *
 * A packaged binary could not mount a sigil extension at all, and a built app could
 * mount one only from a directory that exists where it runs. What is claimed here is
 * what the author's literal path buys: the module is in the app, so it works with the
 * directory **gone**. Every case below deletes the extension after the build, because
 * a bundle that quietly read it from disk would pass anything else.
 */
describe('a sigil extension declared with a literal path', () => {
  /** The extension, built, and a copy of its directory to put where a host expects it. */
  let extension: string;

  beforeAll(async () => {
    extension = linkedFixture(resolve(here, 'fixtures', 'extension-app'), 'sigil-bundled-ext-');
    const built = await run(cli, extension, ['build', '--quiet'], {}, []);
    expect(built.code, built.stderr).toBe(0);
  }, 120_000);

  /** A host whose schema mounts `extensions`, with the extension copied beside it as `ext/`. */
  function host(extensions: string): { app: string; ext: string } {
    const app = linkedFixture(resolve(here, 'fixtures', 'extension-host'), 'sigil-bundled-host-');
    const source = `export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'An app that mounts another',
  extensions: ${extensions},
  name: 'exthost',
};
`;
    writeFileSync(join(app, 'index.js'), source);

    const ext = join(app, 'ext');
    mkdirSync(ext);
    cpSync(extension, ext, {
      filter: (path) => !path.split(/[\\/]/u).includes('node_modules'),
      recursive: true,
    });
    return { app, ext };
  }

  it.each([
    ['a relative path beside `baseDir: import.meta.dirname`', "{ ext: './ext' }"],
    ['the `path` of an object entry', "{ ext: { path: './ext', desc: 'The host says' } }"],
  ])(
    'should be mounted by a built app once the directory is gone: %s',
    async (_, extensions) => {
      const { app, ext } = host(extensions);
      const built = await run(cli, app, ['build', '--quiet']);
      expect(built.code, built.stderr).toBe(0);
      // a relative path it bundles is not a warning: it means what it meant from source
      expect(built.stderr).not.toContain('relative path');

      rmSync(ext, { force: true, recursive: true });
      expect(existsSync(ext)).toBe(false);

      const bin = join(app, 'dist', 'extension-host.mjs');
      const ran = await run(bin, app, ['ext', 'hello', '--loud']);
      expect(ran.stderr).toBe('');
      expect(ran.stdout).toBe('HELLO\n');

      // help lists it without importing it, from what the manifest said at build time
      const help = await run(bin, app, ['--help']);
      expect(help.stdout).toMatch(/^ {2}ext +(An app another one mounts|The host says)$/mu);
      // the extension's own tree is a part of the host's
      expect((await run(bin, app, ['ext', '--help'])).stdout).toMatch(/^ {2}hello +say hello$/mu);
      // and the host's own commands are untouched
      expect((await run(bin, app, ['own'])).stdout).toBe('own\n');
    },
    120_000
  );

  it('should be mounted from an absolute path, which is the other literal', async () => {
    const { app, ext } = host('{}');
    writeFileSync(
      join(app, 'index.js'),
      `export default {
  commands: './commands',
  extensions: { ext: ${JSON.stringify(ext)} },
  name: 'exthost',
};
`
    );
    const built = await run(cli, app, ['build', '--quiet']);
    expect(built.code, built.stderr).toBe(0);

    rmSync(ext, { force: true, recursive: true });

    const ran = await run(join(app, 'dist', 'extension-host.mjs'), app, ['ext', 'hello']);
    expect(ran.stderr).toBe('');
    expect(ran.stdout).toBe('hello\n');
  }, 120_000);

  it('should stay a mount made when the app runs for a relative path with no `baseDir`', async () => {
    const { app, ext } = host('{}');
    writeFileSync(
      join(app, 'index.js'),
      `export default {
  commands: './commands',
  extensions: { ext: './ext' },
  name: 'exthost',
};
`
    );

    // said, with the way out
    const checked = await run(cli, app, ['check']);
    expect(checked.stderr).toContain('the "ext" extension is the relative path "./ext"');
    expect(checked.stderr).toContain('baseDir: import.meta.dirname');

    // and still a mount: the working directory is where it is looked for, as from source
    const built = await run(cli, app, ['build', '--quiet']);
    expect(built.code, built.stderr).toBe(0);
    expect((await run(join(app, 'dist', 'extension-host.mjs'), app, ['ext', 'hello'])).stdout).toBe(
      'hello\n'
    );

    rmSync(ext, { force: true, recursive: true });
    const gone = await run(join(app, 'dist', 'extension-host.mjs'), app, ['ext', 'hello']);
    expect(gone.code).not.toBe(0);
    expect(gone.stderr).toContain('The "ext" extension cannot be used');
  }, 120_000);

  // the packaged binary is the case the ticket is about: it has no module loader for
  // a file outside itself, so what is not in it cannot be mounted
  it.skipIf(!hasBun)(
    'should be mounted by a packaged binary, and a computed one still is not',
    async () => {
      const { app, ext } = host('{}');
      writeFileSync(
        join(app, 'index.js'),
        `import { resolve } from 'node:path';
export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  extensions: {
    // the literal is bundled, and the computed one is a mount made when the binary runs
    computed: resolve(process.env.EXTHOST_COMPUTED ?? 'nowhere'),
    literal: './ext',
  },
  name: 'exthost',
};
`
      );

      const cache = tempDir('sigil-bundled-cache-');
      const env = {
        BUN_INSTALL_CACHE_DIR: join(cache, 'bun'),
        XDG_CACHE_HOME: join(cache, 'xdg'),
      };
      const out = join(app, 'out');
      const packaged = await execute(
        process.execPath,
        [cli, 'package', app, '--runtime', 'bun', '--target', label(hostTarget()), '--out', out],
        env
      );
      expect(packaged.code, packaged.stderr).toBe(0);

      // where the computed one is on disk, which is the whole of what a computed path is
      const computed = join(tempDir('sigil-bundled-computed-'), 'ext');
      cpSync(ext, computed, { recursive: true });

      rmSync(ext, { force: true, recursive: true });

      const binary = join(out, binaryName('extension-host', hostTarget()));
      const bundled = await execute(binary, ['literal', 'hello', '--loud']);
      expect(bundled.stderr).toBe('');
      expect(bundled.stdout).toBe('HELLO\n');

      const refused = await execute(binary, ['computed', 'hello'], { EXTHOST_COMPUTED: computed });
      expect(refused.code).not.toBe(0);
      // what is true of it, and what to do: not "mount it as a Node program", which a
      // host cannot do for an extension whose manifest decides what it is
      expect(refused.stderr).toContain('The "computed" extension');
      expect(refused.stderr).toContain('literal path');
      expect(refused.stderr).toContain('is bundled by `sigil build`');
      expect(refused.stderr).not.toContain('Mount it as a Node program');
    },
    240_000
  );
});
