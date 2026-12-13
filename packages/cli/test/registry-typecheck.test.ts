import { DEFAULT_REGISTRY, loadRegistry, planAdd, readConfig } from '../src/registry/index.js';
import { scaffold } from '../src/scaffold/index.js';
import { removeTempDir, tempDir } from './temp.js';
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * Every component `sigil add` can copy, compiled the way the app that copies it
 * compiles it (SIG-1119).
 *
 * `registry.test.ts` holds an entry to what this package ships, and the package's
 * own `tsc` holds the source it is generated from to the repository's tsconfig --
 * where `noImplicitAny` was off until SIG-1121, which is exactly what let `menubar.ts` ship a
 * parameter with no type: `Array.isArray()` narrows a `readonly` array to
 * `any[]`, nothing in the source said so, and the ejected copy failed TS7006 under
 * the `strict` that `sigil new` writes. Neither check could see it, because the
 * question is what the *app's* compiler makes of a file the app now owns.
 *
 * So the app here is the one `sigil new` writes as far as that question goes: its
 * `tsconfig.json` and its `sigil.json`, which are taken from `scaffold()` rather
 * than spelled out a second time; the files laid where `planAdd()` says they
 * land; and `@ttylabs/sigil` resolved through the built package's `exports` map
 * and its `.d.mts`, because that is what an app imports and the source is not
 * what it sees. One `tsc` over all of them, since a compile of sixty-five files is
 * about as long as a compile of one.
 *
 * `skipLibCheck` is the scaffold's own, which is `true`: this is about the ejected
 * file, and whether a declaration checks under `skipLibCheck: false` is another question.
 * It needs a build, like everything else in this package.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sigil = resolve(here, '../../sigil');
const require = createRequire(import.meta.url);

/**
 * The compiler's own entry, spawned under this node. `node_modules/.bin/tsc` is
 * an extensionless shim on unix and a `.CMD` on Windows, so it cannot be spawned
 * by name on both -- see `template.test.ts`, which resolves it the same way.
 */
const tsc = resolve(dirname(require.resolve('typescript')), 'tsc.js');

/** What a compile said. */
interface Compiled {
  readonly code: number;
  readonly output: string;
}

/**
 * Makes an app the way `sigil new` leaves one, minus what a compile does not read.
 *
 * @param prefix - What the directory's name starts with.
 * @returns The app root.
 */
function appRoot(prefix: string): string {
  const root = tempDir(prefix);
  const files = new Map(
    scaffold({
      language: 'ts',
      layout: 'multi',
      linter: 'none',
      manager: 'npm',
      name: 'probe',
      version: (
        JSON.parse(readFileSync(join(sigil, 'package.json'), 'utf-8')) as { version: string }
      ).version,
      // what the manifest has to name and a compile never reads
      versions: { '@types/node': '26.6.2', typescript: '7.0.2', vitest: '5.0.3' },
    }).map((file) => [file.path, file.contents])
  );

  for (const name of ['tsconfig.json', 'sigil.json']) {
    writeFileSync(join(root, name), files.get(name) as string);
  }
  writeFileSync(join(root, 'package.json'), '{ "name": "probe", "type": "module" }\n');

  // the app's dependencies, as an install links them: the built runtime, which
  // is read through its `exports` map, and the node types its tsconfig names.
  // `junction` is what a directory link is on Windows without the privilege
  // for a symlink, and is ignored elsewhere
  mkdirSync(join(root, 'node_modules', '@ttylabs'), { recursive: true });
  mkdirSync(join(root, 'node_modules', '@types'), { recursive: true });
  symlinkSync(sigil, join(root, 'node_modules', '@ttylabs', 'sigil'), 'junction');
  symlinkSync(
    dirname(require.resolve('@types/node/package.json')),
    join(root, 'node_modules', '@types', 'node'),
    'junction'
  );
  return root;
}

/**
 * Runs the app's `tsc`, which is the command its `type-check` script runs.
 *
 * @param root - The app root.
 * @returns The exit code and everything it printed.
 */
function compile(root: string): Promise<Compiled> {
  return new Promise((settle) => {
    execFile(
      process.execPath,
      [tsc, '--noEmit', '-p', root],
      { cwd: root, env: { ...process.env, COLUMNS: '200' }, timeout: 110_000 },
      (error, stdout, stderr) => {
        const code = (error as { code?: number } | null)?.code;
        settle({
          code: error === null ? 0 : typeof code === 'number' ? code : 1,
          output: `${stdout}${stderr}`.trim(),
        });
      }
    );
  });
}

describe('the registry, as an app compiles it', () => {
  let root: string;
  let names: string[];
  let landed: string[];
  let compiled: Compiled;

  beforeAll(async () => {
    // removed when the file ends, like every directory `tempDir()` makes: the
    // `afterAll` in `test/setup.ts` runs for this file too, and `rm()` takes the two
    // links away rather than what they point at. The probe below is removed early only
    // because it is a second app nothing else reads
    root = appRoot('sigil-registry-types-');
    const registry = loadRegistry(root, DEFAULT_REGISTRY);
    names = Object.keys(registry.manifest.entries);

    // where `sigil add` puts them: the directory `sigil.json` names, and the
    // plan's own source and destination for every file
    const target = join(root, readConfig(root).components);
    const plan = planAdd(registry, names, target, root);
    landed = plan.files.map((file) => file.shown);
    for (const file of plan.files) {
      mkdirSync(dirname(file.to), { recursive: true });
      copyFileSync(file.from, file.to);
    }

    compiled = await compile(root);
  }, 120_000);

  it('should have copied every entry into the app', () => {
    // a compile of nothing passes, so what it compiled is asserted first
    expect(names.length).toBeGreaterThan(50);
    expect(landed.length).toBeGreaterThanOrEqual(names.length);
  });

  it('should compile under the strict tsconfig that `sigil new` writes', () => {
    const { compilerOptions } = JSON.parse(readFileSync(join(root, 'tsconfig.json'), 'utf-8')) as {
      compilerOptions: { strict?: boolean };
    };
    // the claim is about `noImplicitAny`, which `strict` is what turns on
    expect(compilerOptions.strict).toBe(true);
  });

  it('should type-check every entry with no error', () => {
    expect(compiled.output).toBe('');
    expect(compiled.code).toBe(0);
  });

  it('should report an implicit `any` in an entry, so a clean compile means something', async () => {
    // the sabotage kept as a test: the same app with one more file holding the
    // defect, and the compiler has to name it. Without this a harness that
    // compiled nothing -- a tsconfig `include` that missed `src/` -- would be
    // green for the same reason a clean registry is
    const probe = appRoot('sigil-registry-types-probe-');
    const components = join(probe, readConfig(probe).components);
    mkdirSync(components, { recursive: true });
    writeFileSync(
      join(components, 'implicit.ts'),
      'export const first = (list: readonly string[]) => list.find((item) => item !== undefined);\n' +
        'export const keep = (value) => value;\n'
    );

    const ran = await compile(probe);
    await removeTempDir(probe);

    expect(ran.code).not.toBe(0);
    expect(ran.output).toContain('TS7006');
    expect(ran.output).toContain('implicit.ts');
  }, 120_000);
});
