import { linkedFixture } from './copy-fixture.ts';
import { run } from './spawned.ts';
import { tempDir } from './temp.ts';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const host = resolve(here, 'fixtures', 'shared-runtime-host.mjs');
const cli = resolve(here, '../src/sigil.ts');

/** The version of `@ttylabs/sigil` the host runs, which a peer range is asked about. */
const VERSION = (
  JSON.parse(readFileSync(resolve(here, '..', '..', 'sigil', 'package.json'), 'utf-8')) as {
    version: string;
  }
).version;

/** Whether `bun` is on this machine, for the one case that needs a runtime without `registerHooks()`. */
const bun = spawnSync('bun', ['--version'], { stdio: 'ignore' }).status === 0;

/** What the host fixture reported. */
interface Report {
  form: string | undefined;
  outside: Record<string, string>;
  /** What the self-contained form's own import of the runtime found, when it has one. */
  own: string | undefined;
  same: boolean | undefined;
}

interface Options {
  /** The shared form's source; imports the runtime and leaves it where the host can see. */
  shared?: string;
  /** The extension's `peerDependencies["@ttylabs/sigil"]`. */
  peer?: string | null;
  /** Whether the manifest names a shared form at all. */
  names?: boolean;
  /** Gives the extension a copy of the runtime of its own, which `extension.mjs` imports. */
  own?: boolean;
}

/**
 * Writes an extension that ships both forms, by hand, in a directory with no
 * `node_modules` anywhere above it: whatever the shared form's `@ttylabs/sigil` resolves to,
 * it was not found beside the extension.
 *
 * @returns The extension's directory.
 */
function extension({
  names = true,
  own = false,
  peer = `^${VERSION}`,
  shared = `import * as runtime from '@ttylabs/sigil';\nglobalThis.__form = 'shared';\nglobalThis.__runtime = runtime;\nexport default { desc: 'An extension', run() { console.log('ran ' + globalThis.__form); } };\n`,
}: Options = {}): string {
  const dir = tempDir('sigil-shared-runtime-');
  mkdirSync(join(dir, 'dist'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'shared-runtime-ext',
      version: '1.0.0',
      type: 'module',
      ...(peer !== null && { peerDependencies: { '@ttylabs/sigil': peer } }),
      sigil: {
        extension: './dist/extension.mjs',
        ...(names && { shared: './dist/extension.shared.mjs' }),
      },
    })
  );
  if (own) {
    const copy = join(dir, 'node_modules', '@ttylabs', 'sigil');
    mkdirSync(copy, { recursive: true });
    writeFileSync(
      join(copy, 'package.json'),
      JSON.stringify({ exports: './index.mjs', name: '@ttylabs/sigil', type: 'module' })
    );
    writeFileSync(join(copy, 'index.mjs'), `export const marker = 'the extension\u2019s own';\n`);
  }

  writeFileSync(
    join(dir, 'dist', 'extension.mjs'),
    `${own ? "import { marker } from '@ttylabs/sigil';\nglobalThis.__own = marker;\n" : ''}globalThis.__form = 'self';\nexport default { desc: 'An extension', run() { console.log('ran ' + globalThis.__form); } };\n`
  );
  writeFileSync(join(dir, 'dist', 'extension.shared.mjs'), shared);
  return dir;
}

/** Runs the host over an extension and reads back what it measured. */
async function mount(
  dir: string,
  env: Record<string, string> = {},
  exec: { bun?: boolean } = {}
): Promise<{ code: number | null; report: Report; stderr: string; stdout: string }> {
  const ran = exec.bun
    ? await new Promise<Awaited<ReturnType<typeof run>>>((settle) => {
        const child = spawnSync('bun', [host, 'ext'], {
          cwd: dirname(host),
          encoding: 'utf-8',
          env: { ...process.env, EXT_DIR: dir, ...env },
        });
        settle({
          code: child.status,
          signal: null,
          stderr: child.stderr,
          stdout: child.stdout,
        });
      })
    : await run(host, dirname(host), ['ext'], { EXT_DIR: dir, ...env });
  const last = ran.stdout.trim().split('\n').at(-1)!;
  return {
    code: ran.code,
    report: ran.code === 0 ? (JSON.parse(last) as Report) : ({} as Report),
    stderr: ran.stderr,
    stdout: ran.stdout,
  };
}

/**
 * An extension mounted from disk shares its host's runtime (SIG-1049).
 *
 * `sigil build` writes `extension.shared.mjs` beside the self-contained module, and SIG-1013
 * made a host that *bundles* the extension use it. What is claimed here is the other half,
 * **measured in a spawned host** rather than assumed: the extension's `@ttylabs/sigil`
 * is the host's module object and not a second copy, from a directory that has no
 * `node_modules` to find one in -- so the only thing that can have answered the import is
 * the host.
 */
describe('an extension mounted from disk', () => {
  it('should load its shared form as the host’s own runtime when the range is satisfied', async () => {
    const { code, report, stderr, stdout } = await mount(extension());

    expect({ code, stderr }).toStrictEqual({ code: 0, stderr: '' });
    expect(stdout).toContain('ran shared');
    expect(report.form).toBe('shared');
    expect(report.same).toBe(true);
  });

  it.each([
    ['a range the host does not satisfy', '^999.0.0'],
    ['a workspace range, which is not read', 'workspace:*'],
    ['a range that is not one', 'latest'],
  ])('should load the self-contained form for %s', async (_, peer) => {
    const { code, report, stderr, stdout } = await mount(extension({ peer }));

    expect({ code, stderr }).toStrictEqual({ code: 0, stderr: '' });
    expect(stdout).toContain('ran self');
    expect(report.form).toBe('self');
    expect(report.same).toBeUndefined();
  });

  it('should share through a link, where the module is named by its real path', async () => {
    const link = join(tempDir('sigil-shared-runtime-link-'), 'ext');
    symlinkSync(extension(), link, 'junction');

    const { code, report } = await mount(link);

    expect(code).toBe(0);
    expect(report.form).toBe('shared');
    expect(report.same).toBe(true);
  });

  it('should load the self-contained form when there is no range', async () => {
    const { code, report } = await mount(extension({ peer: null }));

    expect(code).toBe(0);
    expect(report.form).toBe('self');
  });

  it('should load the self-contained form when the manifest names no shared form', async () => {
    const { code, report } = await mount(extension({ names: false }));

    expect(code).toBe(0);
    expect(report.form).toBe('self');
  });

  it('should fall back to the self-contained form when the shared one cannot be loaded', async () => {
    // a subpath this runtime does not have: an import error at link time, which is what an
    // extension that asks more of the runtime than its range promised comes to
    const { code, report, stderr, stdout } = await mount(
      extension({
        shared: `import '@ttylabs/sigil/a-subpath-nothing-exports';\nglobalThis.__form = 'shared';\nexport default {};\n`,
      })
    );

    expect({ code, stderr }).toStrictEqual({ code: 0, stderr: '' });
    expect(stdout).toContain('ran self');
    expect(report.form).toBe('self');
  });

  it('should leave a fallback its own copy of the runtime, not the host\u2019s', async () => {
    const { code, report } = await mount(
      extension({ own: true, shared: `throw new TypeError('not written for this runtime');\n` })
    );

    expect(code).toBe(0);
    expect(report.form).toBe('self');
    expect(report.own).toBe('the extension\u2019s own');
  });

  it('should fall back to the self-contained form when the shared one throws as it loads', async () => {
    const { code, report, stderr } = await mount(
      extension({ shared: `throw new TypeError('not a runtime this was written for');\n` })
    );

    expect({ code, stderr }).toStrictEqual({ code: 0, stderr: '' });
    expect(report.form).toBe('self');
  });

  it('should leave every importer outside the extension’s own files alone', async () => {
    const dir = extension();
    const elsewhere = tempDir('sigil-shared-runtime-outside-');
    const outside = join(elsewhere, 'outside.mjs');
    writeFileSync(outside, `import '@ttylabs/sigil';\n`);

    // an extension's own dependency is not the extension: it asks as its manifest says
    const dep = join(dir, 'node_modules', 'dep', 'index.mjs');
    mkdirSync(dirname(dep), { recursive: true });
    writeFileSync(join(dirname(dep), 'package.json'), '{"name":"dep","type":"module"}');
    writeFileSync(dep, `import '@ttylabs/sigil';\n`);

    const { code, report } = await mount(dir, { OUTSIDE: [outside, dep].join('\n') });

    expect(code).toBe(0);
    expect(report.same).toBe(true);
    expect(report.outside).toStrictEqual({
      [outside]: 'ERR_MODULE_NOT_FOUND',
      [dep]: 'ERR_MODULE_NOT_FOUND',
    });
  });

  it.skipIf(!bun)(
    'should fall back to the self-contained form where there is no module.registerHooks()',
    async () => {
      const { code, report } = await mount(extension(), {}, { bun: true });

      expect(code).toBe(0);
      expect(report.form).toBe('self');
    }
  );
});

/**
 * A built host has no runtime of its own to give: `sigil build` bundles `@ttylabs/sigil` into
 * the app's chunks and tree-shakes it, so nothing answers to a subpath. The shared form is
 * therefore not used, and the extension is mounted as it always was.
 */
describe('an extension mounted from disk by a built host', () => {
  it('should load the self-contained form, because the host has no package to share', async () => {
    const app = linkedFixture(
      resolve(here, 'fixtures', 'extension-lang-host'),
      'sigil-built-host-'
    );
    const built = await run(cli, app, ['build', '--quiet']);
    expect(built.code, built.stderr).toBe(0);

    const { code, stderr, stdout } = await run(
      join(app, 'dist', 'extension-lang-host.mjs'),
      app,
      ['ext'],
      {
        EXT_DIR: extension(),
      }
    );

    expect({ code, stderr }).toStrictEqual({ code: 0, stderr: '' });
    expect(stdout).toBe('ran self\n');
  }, 120_000);
});
