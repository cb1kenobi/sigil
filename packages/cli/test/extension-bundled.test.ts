import { binaryName, canBuildSea, hostTarget, label } from '../src/build/compile.ts';
import { copyFixture, linkedFixture } from './copy-fixture.ts';
import { run } from './spawned.ts';
import { tempDir } from './temp.ts';
import { whichSync } from '@ttylabs/sigil/which';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
    copyFixture(extension, ext);
    return { app, ext };
  }

  it.each([
    [
      'a relative path beside `baseDir: import.meta.dirname`',
      "{ ext: './ext' }",
      'An app another one mounts',
    ],
    [
      'the `path` of an object entry',
      "{ ext: { path: './ext', desc: 'The host says' } }",
      'The host says',
    ],
  ])(
    'should be mounted by a built app once the directory is gone: %s',
    async (_, extensions, desc) => {
      const { app, ext } = host(extensions);
      const built = await run(cli, app, ['build', '--quiet']);
      expect(built.code, built.stderr).toBe(0);
      // a relative path it bundles is not a warning: it means what it meant from source
      expect(built.stderr).not.toContain('relative path');

      // and the bundle holds nothing of this machine's layout: the module is a chunk of it
      // the path as written and as a string literal spells it, which a Windows backslash is not
      const entry = readFileSync(join(app, 'dist', 'extension-host.mjs'), 'utf-8');
      expect(entry).not.toContain(ext);
      expect(entry).not.toContain(JSON.stringify(ext).slice(1, -1));

      rmSync(ext, { force: true, recursive: true });
      expect(existsSync(ext)).toBe(false);

      const bin = join(app, 'dist', 'extension-host.mjs');
      const ran = await run(bin, app, ['ext', 'hello', '--loud']);
      expect(ran.stderr).toBe('');
      expect(ran.stdout).toBe('HELLO\n');

      // help lists it without importing it, from what the manifest said at build time
      const help = await run(bin, app, ['--help']);
      expect(help.stdout).toMatch(new RegExp(`^ {2}ext +${desc}$`, 'mu'));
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

  // SIG-1042: a package name is found in node_modules when the app is built, as the runtime finds
  // it, and what is found goes into the app. Deleting node_modules' copy is what proves it: a
  // mount made at run time would be gone with it
  it.each([
    ['a package name', 'greeter-ext', "'greeter-ext'"],
    ['a scoped name', '@acme/greeter-ext', "{ path: '@acme/greeter-ext', desc: 'Scoped' }"],
  ])(
    'should be mounted by a built app once node_modules is gone: %s',
    async (_, name, declared) => {
      const { app } = host('{}');
      writeFileSync(
        join(app, 'index.js'),
        `export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  extensions: { ext: ${declared} },
  name: 'exthost',
};
`
      );
      const installed = join(app, 'node_modules', ...name.split('/'));
      mkdirSync(installed, { recursive: true });
      copyFixture(extension, installed);

      const checked = await run(cli, app, ['check']);
      expect(checked.code, checked.stderr).toBe(0);
      expect(checked.stderr).not.toContain('not bundled');

      const built = await run(cli, app, ['build', '--quiet']);
      expect(built.code, built.stderr).toBe(0);
      expect(built.stderr).not.toContain('not bundled');
      // the bundle holds nothing of this machine's layout
      const entry = readFileSync(join(app, 'dist', 'extension-host.mjs'), 'utf-8');
      expect(entry).not.toContain(installed);
      expect(entry).not.toContain(JSON.stringify(installed).slice(1, -1));

      rmSync(installed, { force: true, recursive: true });
      expect(existsSync(installed)).toBe(false);

      const bin = join(app, 'dist', 'extension-host.mjs');
      const ran = await run(bin, app, ['ext', 'hello', '--loud']);
      expect(ran.stderr).toBe('');
      expect(ran.stdout).toBe('HELLO\n');
      expect((await run(bin, app, ['own'])).stdout).toBe('own\n');
    },
    120_000
  );

  it("should be mounted from a command's own package name, found from the directory its module is in", async () => {
    const { app } = host('{}');
    writeFileSync(
      join(app, 'index.js'),
      "export default { baseDir: import.meta.dirname, commands: './commands', name: 'exthost' };\n"
    );
    writeFileSync(
      join(app, 'commands', 'mounts.js'),
      "export default { desc: 'a command that mounts one', extensions: { ext: 'greeter-ext' } };\n"
    );
    const installed = join(app, 'node_modules', 'greeter-ext');
    mkdirSync(installed, { recursive: true });
    copyFixture(extension, installed);

    const built = await run(cli, app, ['build', '--quiet']);
    expect(built.code, built.stderr).toBe(0);
    expect(built.stderr).not.toContain('not bundled');

    rmSync(installed, { force: true, recursive: true });

    const ran = await run(join(app, 'dist', 'extension-host.mjs'), app, ['mounts', 'ext', 'hello']);
    expect(ran.stderr).toBe('');
    expect(ran.stdout).toBe('hello\n');
  }, 120_000);

  // SIG-1033: a command declares `extensions` too, and the build read only the schema's. A
  // command module is a chunk of the bundle with no directory, so the relative path that worked
  // from its file is resolved when the app is built, against the directory the module is in
  it("should be mounted from a command's own extensions, and an inline command's, once the directory is gone", async () => {
    const { app, ext } = host('{}');
    writeFileSync(
      join(app, 'index.js'),
      `export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'An app that mounts another',
  name: 'exthost',
};
`
    );
    writeFileSync(
      join(app, 'commands', 'mounts.js'),
      `export default {
  desc: 'a command that mounts one',
  extensions: { ext: '../ext' },
  commands: { inner: { desc: 'an inline command that mounts one', extensions: { deeper: '../ext' } } },
};
`
    );

    // said by nothing: it is bundled, so it means what it meant from source
    const checked = await run(cli, app, ['check']);
    expect(checked.code, checked.stderr).toBe(0);
    expect(checked.stderr).not.toContain('relative path');

    const built = await run(cli, app, ['build', '--quiet']);
    expect(built.code, built.stderr).toBe(0);
    expect(built.stderr).not.toContain('relative path');
    expect(readFileSync(join(app, 'dist', 'extension-host.mjs'), 'utf-8')).not.toContain(ext);

    rmSync(ext, { force: true, recursive: true });
    expect(existsSync(ext)).toBe(false);

    const bin = join(app, 'dist', 'extension-host.mjs');
    const own = await run(bin, app, ['mounts', 'ext', 'hello', '--loud']);
    expect(own.stderr).toBe('');
    expect(own.stdout).toBe('HELLO\n');

    const inline = await run(bin, app, ['mounts', 'inner', 'deeper', 'hello']);
    expect(inline.stderr).toBe('');
    expect(inline.stdout).toBe('hello\n');

    // help lists it without importing it, from what the manifest said at build time
    const help = await run(bin, app, ['mounts', '--help']);
    expect(help.stdout).toMatch(/^ {2}ext +An app another one mounts$/mu);
    // and the host's own commands are untouched
    expect((await run(bin, app, ['own'])).stdout).toBe('own\n');
  }, 120_000);

  it("should warn about a relative path in a command's extensions that is not bundled", async () => {
    const { app } = host('{}');
    writeFileSync(
      join(app, 'index.js'),
      "export default { baseDir: import.meta.dirname, commands: './commands', name: 'exthost' };\n"
    );
    writeFileSync(
      join(app, 'commands', 'mounts.js'),
      "export default { desc: 'mounts a program', extensions: { tool: '../tool.mjs' } };\n"
    );
    writeFileSync(join(app, 'tool.mjs'), 'console.log("hi");\n');

    const checked = await run(cli, app, ['check']);
    expect(checked.stderr).toContain('the "tool" extension is the relative path "../tool.mjs"');
    expect(checked.stderr).toContain("the directory the command's module is in");
    expect(checked.stderr).toMatch(/mounts\.js:1:/);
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

  // an executable of the app's own calls `main()` with its own schema, so there is no entry
  // to bundle into, and saying nothing would be a build that exits 0 over an app that fails
  it("should not be called bundled, and should still warn, for an executable of the app's own", async () => {
    const { app, ext } = host('{}');
    writeFileSync(
      join(app, 'index.js'),
      `export default {
  baseDir: import.meta.dirname,
  commands: { own: { desc: 'own', run: () => console.log('own') } },
  extensions: { ext: './ext', gone: './not-there', abs: '/nowhere/at/all' },
  name: 'exthost',
};
`
    );
    writeFileSync(
      join(app, 'bin.js'),
      `import { main } from '@ttylabs/sigil';
import schema from './index.js';
await main({ schema });
`
    );

    const built = await run(cli, app, ['build', '--quiet', '--bin', 'bin.js']);
    expect(built.code, built.stderr).toBe(0);
    expect(built.stderr).toContain('the "ext" extension is the relative path "./ext"');
    // one warning for each relative entry, none of which claims a bundle there is not
    expect(built.stderr.match(/the "gone" extension/gu)).toHaveLength(1);
    expect(built.stderr).not.toContain('not bundled, because');
    expect(built.stderr).not.toContain('the build bundles it');
    expect(built.stderr).toContain('Nothing is bundled under `--bin`');

    // and what the warning says is true
    rmSync(ext, { force: true, recursive: true });
    const ran = await run(join(app, 'dist', 'extension-host.mjs'), app, ['ext', 'hello']);
    expect(ran.code).not.toBe(0);
    expect(ran.stderr).toContain('The "ext" extension cannot be used');
  }, 120_000);

  // `sigil check --bin` is `sigil build --bin`'s view of the app (SIG-1043): the same pass, so
  // it says what the build will, and without the flag it reports the generated entry's build
  it('should be checked as the build of an executable of its own would see it, under check --bin', async () => {
    const { app } = host('{}');
    writeFileSync(
      join(app, 'index.js'),
      `export default {
  baseDir: import.meta.dirname,
  commands: { own: { desc: 'own', run: () => console.log('own') } },
  extensions: { ext: './ext' },
  name: 'exthost',
};
`
    );

    const without = await run(cli, app, ['check']);
    expect(without.code, without.stderr).toBe(0);
    expect(without.stderr).not.toContain('relative path');
    expect(without.stderr).not.toContain('Nothing is bundled under `--bin`');

    const under = await run(cli, app, ['check', '--bin', 'bin.js']);
    expect(under.code, under.stderr).toBe(0);
    expect(under.stderr).toContain('the "ext" extension is the relative path "./ext"');
    expect(under.stderr).toContain('Nothing is bundled under `--bin`');
  }, 120_000);

  // The packaged binary is the case SIG-1012 was about, and what SIG-998 finished. A literal
  // path is bundled, so it needs nothing on disk. One the app computes is a mount made when
  // the binary runs, and is loaded off disk by `importModule()`: with `import()` in a Bun
  // binary, and with `require()` in a Node single executable, where `import()` of a file
  // fails with `ERR_UNKNOWN_BUILTIN_MODULE` on Node 25.9 and later. Both runtimes are run
  // where the machine can build one, which is every job on Node 26 for the second.
  describe.each([
    ['bun', hasBun],
    ['node', canBuildSea()],
  ] as const)('packaged with %s', (runtime, available) => {
    /** The host, packaged for this machine, and where its computed extension is on disk. */
    async function packaged(): Promise<{ binary: string; computed: string }> {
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

      // every cache a runtime writes goes under a directory of this test's own
      const cache = tempDir('sigil-bundled-cache-');
      const env = {
        BUN_INSTALL_CACHE_DIR: join(cache, 'bun'),
        XDG_CACHE_HOME: join(cache, 'xdg'),
      };
      const out = join(app, 'out');
      const built = await execute(
        process.execPath,
        [cli, 'package', app, '--runtime', runtime, '--target', label(hostTarget()), '--out', out],
        env
      );
      expect(built.code, built.stderr).toBe(0);

      // where the computed one is on disk, which is the whole of what a computed path is
      const computed = join(tempDir('sigil-bundled-computed-'), 'ext');
      copyFixture(ext, computed);
      rmSync(ext, { force: true, recursive: true });

      return { binary: join(out, binaryName('extension-host', hostTarget())), computed };
    }

    it.skipIf(!available)(
      'should mount a literal one from the binary and a computed one from disk',
      async () => {
        const { binary, computed } = await packaged();

        const bundled = await execute(binary, ['literal', 'hello', '--loud']);
        expect(bundled.stderr).toBe('');
        expect(bundled.stdout).toBe('HELLO\n');

        // it was refused here until SIG-998: "a packaged binary cannot import a file
        // outside itself". It is a file outside the binary, which the extension was
        // built to be, with a chunk beside it that it imports
        const found = await execute(binary, ['computed', 'hello', '--loud'], {
          EXTHOST_COMPUTED: computed,
        });
        expect(found.stderr).toBe('');
        expect(found.stdout).toBe('HELLO\n');
        expect(found.code).toBe(0);

        // help lists it, and its own tree is part of the host's
        const help = await execute(binary, ['computed', '--help'], { EXTHOST_COMPUTED: computed });
        expect(help.stdout).toMatch(/^ {2}hello +say hello$/mu);
      },
      240_000
    );

    it.skipIf(!available)(
      'should say what a module with a top-level await is, in the runtime that cannot load it',
      async () => {
        const { binary } = await packaged();

        // hand-written rather than built: `sigil build` writes an extension with no
        // top-level await on purpose (SIG-994), which is what this one is not
        const awaits = join(tempDir('sigil-bundled-awaits-'), 'ext');
        mkdirSync(awaits);
        writeFileSync(
          join(awaits, 'package.json'),
          JSON.stringify({
            name: 'awaits',
            sigil: { extension: './extension.mjs' },
            type: 'module',
          })
        );
        writeFileSync(
          join(awaits, 'extension.mjs'),
          "await Promise.resolve();\nexport default { commands: { hi: { run() { console.log('hi'); } } } };\n"
        );

        const ran = await execute(binary, ['computed', 'hi'], { EXTHOST_COMPUTED: awaits });

        if (runtime === 'bun') {
          // Bun loads it, a top-level await included
          expect(ran.stderr).toBe('');
          expect(ran.stdout).toBe('hi\n');
          return;
        }

        expect(ran.code).toBe(1);
        expect(ran.stdout).toBe('');
        // the extension, the file and the reason, as a message and not a stack
        expect(ran.stderr).toContain('The "computed" extension could not be loaded from');
        expect(ran.stderr).toContain('extension.mjs');
        expect(ran.stderr).toContain('top-level `await`');
        expect(ran.stderr).toContain('a packaged binary cannot load a module that has one');
        expect(ran.stderr).not.toMatch(/^\s+at /mu);
      },
      240_000
    );
  });
});
