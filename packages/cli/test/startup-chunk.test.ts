import { isRuntimeImportWarning, isRuntimeParser } from '../src/build/startup-chunk.ts';
import { copyFixture, linkedFixture } from './copy-fixture.ts';
import { run as spawnNode } from './spawned.ts';
import { tempDir } from './temp.js';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../src/sigil.ts');
const fixture = resolve(here, 'fixtures', 'startup-app');
/** The chunk the build names `startup`, by its hash: the app's own entry is called `startup-app.mjs`. */
const STARTUP = /^startup-[\w-]{8}\.mjs$/;
const runtimeRoot = resolve(here, '..', '..', 'sigil');

/** A preload that records every module node loads from a file, one URL per line. */
const recorder = `import { registerHooks } from 'node:module';
import { appendFileSync } from 'node:fs';
registerHooks({
  load(url, context, next) {
    if (!url.startsWith('node:')) {
      appendFileSync(process.env.RECORD_TO, url + '\\n');
    }
    return next(url, context);
  },
});
`;

/** The names of the files a recorder wrote down. */
function loadedFiles(record: string): string[] {
  return readFileSync(record, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((url) => basename(fileURLToPath(url)));
}

/**
 * What a built app reads before it has said anything (SIG-1380).
 *
 * Node pays for a module per file it opens -- resolving, `stat`ing, reading and linking --
 * and not per byte, and `main()` loads thirty-odd small modules on every run, so a built
 * app's `--version` read 24 files until the build was told to keep them together. Proved
 * from a spawned node that records every module it loads, because a test file runs under
 * vite and says nothing about what node would read.
 */
describe('the files a built app reads for a run that prints one line', () => {
  const app = linkedFixture(fixture, 'sigil-startup-chunk-');
  const out = join(app, 'dist');
  const built = join(out, 'startup-app.mjs');
  const probe = join(tempDir('sigil-startup-probe-'), 'record.mjs');

  let buildOutput = '';

  beforeAll(async () => {
    const ran = await spawnNode(cli, app, ['build', '--out', out]);

    expect(ran.code, ran.stderr).toBe(0);
    expect(existsSync(built)).toBe(true);
    buildOutput = ran.stdout + ran.stderr;
    writeFileSync(probe, recorder);
  }, 60_000);

  /** Every file node loaded for a run, by name relative to the build. */
  async function loaded(args: string[]): Promise<{ files: string[]; stdout: string }> {
    const record = join(tempDir('sigil-startup-record-'), 'urls.txt');
    writeFileSync(record, '');
    const ran = await spawnNode(built, app, args, { RECORD_TO: record, NO_COLOR: '1' }, [
      '--import',
      pathToFileURL(probe).href,
    ]);

    expect(ran.stderr).toBe('');
    expect(ran.code).toBe(0);
    return { files: loadedFiles(record), stdout: ran.stdout };
  }

  it('should read the entry and one chunk of the runtime for --version, and print the version', async () => {
    const { files, stdout } = await loaded(['--version']);

    expect(stdout).toBe('2.3.4\n');
    // the entry, the runtime's start-up chunk, and the small file that re-exports the
    // parser out of it: three, where it was twenty-four
    expect(files.filter((file) => STARTUP.test(file))).toHaveLength(1);
    expect(files).toHaveLength(3);
  });

  it('should read no more than a command module and its group for a command', async () => {
    const { files, stdout } = await loaded(['db', 'migrate']);

    expect(stdout).toBe('migrated\n');
    expect(files.filter((file) => STARTUP.test(file))).toHaveLength(1);
    // the entry, the start-up chunk and its facade, and the command's own chunk
    expect(files).toHaveLength(4);
  });

  it('should not warn about the runtime modules it put in one chunk', () => {
    expect(buildOutput).not.toContain('INEFFECTIVE_DYNAMIC_IMPORT');
  });

  it('should not read what only a help screen or a completion needs', async () => {
    const { files } = await loaded(['--version']);
    const names = files.join(' ');

    // the theme and the help screen are the chunks a `--help` loads, and the completion entries
    // are a chunk of their own: dynamic imports of the parser's, which the group leaves alone
    expect(names).not.toMatch(/\btheme-/);
    expect(names).not.toMatch(/\bhelp-/);
    expect(names).not.toMatch(/\bcompletion-/);
  });

  it('should still load the help screen when a run asks for it', async () => {
    const { files, stdout } = await loaded(['--help']);

    expect(stdout).toContain('Usage: startup-app');
    expect(files.some((file) => file.startsWith('help-'))).toBe(true);
  });
});

describe('an app with a second copy of the runtime in a dependency', () => {
  const app = linkedFixture(fixture, 'sigil-startup-copies-');
  const lib = join(app, 'node_modules', 'second');
  const startupBytes = (): number => {
    const chunks = join(app, 'dist', 'chunks');
    const [file] = readdirSync(chunks).filter((name) => STARTUP.test(name));
    return statSync(join(chunks, file!)).size;
  };
  let alone = 0;

  beforeAll(async () => {
    const first = await spawnNode(cli, app, ['build']);
    expect(first.code, first.stderr).toBe(0);
    alone = startupBytes();

    const copy = join(lib, 'node_modules', '@ttylabs', 'sigil');
    mkdirSync(copy, { recursive: true });
    copyFileSync(join(runtimeRoot, 'package.json'), join(copy, 'package.json'));
    copyFixture(join(runtimeRoot, 'dist'), join(copy, 'dist'));
    writeFileSync(
      join(lib, 'package.json'),
      '{ "name": "second", "type": "module", "main": "index.js" }'
    );
    writeFileSync(
      join(lib, 'index.js'),
      "import { main } from '@ttylabs/sigil';\nexport const run = () => main;\n"
    );
    writeFileSync(
      join(app, 'src', 'commands', 'hello.js'),
      "import { run } from 'second';\nexport default { desc: 'Uses a library', run };\n"
    );
    const second = await spawnNode(cli, app, ['build']);
    expect(second.code, second.stderr).toBe(0);
  }, 60_000);

  it("should put only the app's own parser in the start-up chunk", () => {
    expect(startupBytes()).toBeLessThan(alone * 1.2);
  });
});

describe('a build of an executable of its own', () => {
  const app = linkedFixture(fixture, 'sigil-startup-bin-');

  beforeAll(async () => {
    // --bin refuses a routed directory, and this app is only its own entry
    rmSync(join(app, 'src', 'commands'), { recursive: true });
    writeFileSync(join(app, 'src', 'index.js'), "export default { name: 'own', commands: {} };\n");
    writeFileSync(
      join(app, 'bin.js'),
      "if (process.argv[2] !== '--ping') {\n  const { main } = await import('@ttylabs/sigil');\n  await main({ schema: { name: 'own' } });\n}\n"
    );
    const ran = await spawnNode(cli, app, ['build', '--bin', 'bin.js']);
    expect(ran.code, ran.stderr).toBe(0);
  }, 60_000);

  it('should not group the parser into what every run loads', () => {
    const chunks = readdirSync(join(app, 'dist', 'chunks'));
    expect(chunks.filter((name) => STARTUP.test(name))).toEqual([]);
  });
});

describe('what a host reads when it imports an extension', () => {
  const app = linkedFixture(fixture, 'sigil-startup-extension-');
  const manifest = join(app, 'package.json');
  const record = join(tempDir('sigil-startup-extension-record-'), 'urls.txt');
  const probe = join(tempDir('sigil-startup-extension-probe-'), 'record.mjs');

  beforeAll(async () => {
    writeFileSync(
      manifest,
      JSON.stringify({
        ...(JSON.parse(readFileSync(manifest, 'utf8')) as object),
        sigil: { extension: './dist/extension.mjs' },
      })
    );
    const ran = await spawnNode(cli, app, ['build']);

    expect(ran.code, ran.stderr).toBe(0);
    writeFileSync(probe, recorder);
    writeFileSync(record, '');
  }, 60_000);

  it('should not load the parser with the extension', async () => {
    const host = join(tempDir('sigil-startup-host-'), 'host.mjs');
    writeFileSync(
      host,
      'await import((await import("node:url")).pathToFileURL(process.argv[2]).href);\n'
    );
    const ran = await spawnNode(
      host,
      app,
      [join(app, 'dist', 'extension.mjs')],
      { RECORD_TO: record },
      ['--import', pathToFileURL(probe).href]
    );

    expect(ran.stderr).toBe('');
    expect(ran.code).toBe(0);
    const files = loadedFiles(record);
    expect(files).toContain('extension.mjs');
    expect(files.filter((file) => STARTUP.test(file) || file.startsWith('parse-'))).toEqual([]);
  });
});

describe('the chunk the build groups on', () => {
  const dist = join('app', 'node_modules', '@ttylabs', 'sigil', 'dist');

  it("should recognize the parser of the app's own runtime", () => {
    expect(isRuntimeParser(join(dist, 'parse-1a2b3c4d.mjs'), dist)).toBe(true);
  });

  it.each([
    ['a different chunk of the runtime', join(dist, 'help-1a2b3c4d.mjs')],
    ['a name that only starts like it', join(dist, 'parse-ffe770ea-extra.mjs')],
    ['a source file', join(dist, 'parse.mjs')],
    [
      'a second copy of the runtime',
      join('app', 'node_modules', 'lib', 'dist', 'parse-1a2b3c4d.mjs'),
    ],
  ])('should not recognize %s', (_what, id) => {
    expect(isRuntimeParser(id, dist)).toBe(false);
  });

  it('should recognize nothing where the runtime was not resolved', () => {
    expect(isRuntimeParser(join(dist, 'parse-1a2b3c4d.mjs'), undefined)).toBe(false);
  });
});

describe('the warning about an import that moves nothing', () => {
  const dist = join('app', 'node_modules', '@ttylabs', 'sigil', 'dist');
  const runtime = join(dist, 'settings-1a2b3c4d.mjs');
  const parser = join(dist, 'parse-1a2b3c4d.mjs');
  const own = join('app', 'dist', 'lazy.mjs');

  it('should be dropped where every file is the runtime', () => {
    expect(isRuntimeImportWarning({ id: runtime, ids: [parser] }, dist)).toBe(true);
  });

  it.each([
    ['an importer is the app', { id: runtime, ids: [parser, own] }],
    ['the module is the app', { id: own, ids: [parser] }],
    ['no importer is named', { id: runtime, ids: [] }],
    ['no module is named', { ids: [parser] }],
  ])('should be said where %s', (_what, log) => {
    expect(isRuntimeImportWarning(log, dist)).toBe(false);
  });
});
