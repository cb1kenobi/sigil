import { publishedDeclarations } from './published-declarations.js';
import { removeTempDir, tempDir } from './temp.js';
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * The lowest TypeScript the peer range accepts, compiling what an app writes (SIG-1169).
 *
 * `@ttylabs/cli` accepts `typescript >=5.4.0`, and the repository type-checks on one
 * TypeScript, 7.x. That left every version below it to a measurement somebody took once:
 * SIG-1155 found that 5.0 inferred `string[]` where 5.1 and later infer the tuple, and
 * its fix was recorded in `packages/sigil/src/parser/AGENTS.md` as a table of numbers,
 * so the next change to `command()`'s parameter could break the lowest version again with
 * nothing failing. The floor was 5.0.4 until SIG-1154 moved it to 5.4.5: 5.0 does not
 * keep an argument's literal name through a mapped type, so the value a `transform` on an
 * argument is handed is `string | string[]` there. 5.1 and later type it, and the owner chose
 * 5.4 rather than leave a supported version that types less.
 *
 * `typescript-5.4` is a dev-only npm alias of `typescript@5.4.5`, pinned exactly. It is in
 * this package's `devDependencies` and in no `dependencies`, so nothing that ships carries it,
 * and `pinned dependencies` in `cli.test.ts` holds it to an exact version like the rest.
 * `test/typescript-5.4/inference.ts` is a small set of probes written the way an app writes
 * them, importing the **built** package by name -- its `.d.mts` through the `exports` map, which
 * is what an app's compiler reads and the source is not -- and this compiles it with that
 * compiler. The probes assert what `command()` makes of `args` and `options`, and what a
 * `transform`'s parameter is handed (SIG-1154). The same file is compiled by the
 * repository's own `tsc` as part of this package's `type-check`, so a probe that is wrong
 * about the types is wrong on both. It needs a build, like everything else in this package.
 *
 * That compile has `skipLibCheck` on, which is what an app that never turned it off sees and
 * says nothing about the declarations themselves. `the published declarations on the lowest
 * TypeScript` below is the other half (SIG-1355): every entry of every published package,
 * imported by one consumer and compiled with `skipLibCheck` off, so a declaration that names
 * something the lowest compiler does not have fails here. `declarations.test.ts` does the same
 * with TypeScript 7, which has `MapIterator` and every other name a later compiler added, so it
 * could not have found the one SIG-1345 leaked into `CommandRegistry`.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sigil = resolve(here, '../../sigil');
const probes = join(here, 'typescript-5.4');
const require = createRequire(import.meta.url);

/** The alias's manifest, which is where the compiler it names is found. */
const manifest = require.resolve('typescript-5.4/package.json');

/**
 * The compiler's own entry, spawned under this node. `node_modules/.bin/tsc` is an
 * extensionless shim on unix and a `.CMD` on Windows, so it cannot be spawned by name on both.
 */
const tsc = join(dirname(manifest), 'lib', 'tsc.js');

/** What a compile said. */
interface Compiled {
  readonly code: number;
  readonly output: string;
}

/**
 * Runs the 5.4 compiler over a project.
 *
 * @param project - The directory holding the `tsconfig.json`.
 * @returns The exit code and everything it printed.
 */
function compile(project: string): Promise<Compiled> {
  return new Promise((settle) => {
    execFile(
      process.execPath,
      [tsc, '--noEmit', '-p', project],
      { cwd: project, env: { ...process.env, COLUMNS: '200' }, timeout: 110_000 },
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

describe('the lowest TypeScript the peer range accepts', () => {
  let compiled: Compiled;

  beforeAll(async () => {
    compiled = await compile(probes);
  }, 120_000);

  it('should be the compiler the peer range starts at', () => {
    const { version } = JSON.parse(readFileSync(manifest, 'utf-8')) as { version: string };
    const peer = (
      JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf-8')) as {
        peerDependencies: { typescript: string };
      }
    ).peerDependencies.typescript;
    // a compiler that resolved to the repository's own would pass every probe below
    // for the wrong reason, and a peer range that moved would leave this one behind
    expect(peer).toBe(`>=${version.replace(/\.\d+$/, '.0')}`);
    expect(version).toBe('5.4.5');
  });

  it('should infer an argument list, options and their types as the repository does', () => {
    // a compile of nothing passes, so what it compiled is asserted first
    expect(readFileSync(join(probes, 'inference.ts'), 'utf-8')).toContain('expectType');
    expect(compiled.output).toBe('');
    expect(compiled.code).toBe(0);
  });

  it('should report a probe that is wrong, so a clean compile means something', async () => {
    // the sabotage kept as a test: a probe that says `argv.entry` is a `number`, which
    // the compiler has to name. Without it a harness that compiled nothing -- a tsconfig
    // `include` that missed the file -- would be green for the same reason a clean probe is
    const root = tempDir('sigil-typescript-5-4-');
    mkdirSync(join(root, 'node_modules', '@ttylabs'), { recursive: true });
    symlinkSync(sigil, join(root, 'node_modules', '@ttylabs', 'sigil'), 'junction');
    copyFileSync(join(probes, 'tsconfig.json'), join(root, 'tsconfig.json'));
    writeFileSync(join(root, 'package.json'), '{ "name": "probe", "type": "module" }\n');
    writeFileSync(
      join(root, 'inference.ts'),
      [
        "import { command } from '@ttylabs/sigil';",
        'command({',
        "  args: ['<entry>'],",
        '  run: ({ argv }) => {',
        '    const entry: number = argv.entry;',
        '    return entry;',
        '  },',
        '});',
        '',
      ].join('\n')
    );

    const ran = await compile(root);
    await removeTempDir(root);

    expect(ran.code).not.toBe(0);
    expect(ran.output).toContain('inference.ts');
    expect(ran.output).toContain('TS2322');
  }, 120_000);
});

/**
 * The diagnostics a compile printed, one string each.
 *
 * A diagnostic starts at the left margin and its elaboration is indented under it, so a block is
 * a line that does not start with a space and the indented lines after it.
 *
 * @param output - What the compiler printed.
 * @returns One entry per diagnostic, elaboration included.
 */
function diagnostics(output: string): string[] {
  const blocks: string[] = [];
  for (const line of output.split(/\r?\n/u)) {
    if (line === '') continue;
    if (/^\s/u.test(line) && blocks.length > 0) blocks[blocks.length - 1] += `\n${line}`;
    else blocks.push(line);
  }
  return blocks;
}

/**
 * Whether a diagnostic is about `@types/node`, which is not what this reads.
 *
 * `@types/node` is whatever the repository type-checks on, and it uses names TypeScript 5.4 does
 * not have (`IteratorObject`, `BuiltinIteratorReturn`), so it cannot be compiled without
 * `skipLibCheck` by the compiler the peer range starts at -- and is not what an app installs
 * this package for. A declaration of ours that needs `node:fs` still has to find it, so the
 * types are loaded and only their own errors are set aside. (`undici-types`, which they pull in, is
 * not set aside: it compiles on 5.4 today, and a bump that stops it will fail here loudly.)
 *
 * @param diagnostic - One entry of `diagnostics()`.
 * @returns Whether the file it names is under `@types/node`.
 */
function isNodeTypes(diagnostic: string): boolean {
  // anchored on the compiler's `file(line,col): error` form: a path holding a `(` is read whole, and a
  // diagnostic with no location, whose message may quote a path, is never set aside
  const file = /^(.+?)\(\d+,\d+\): error /u.exec(diagnostic)?.[1];
  return file !== undefined && file.split(sep).join('/').includes('/@types/node/');
}

describe('the published declarations on the lowest TypeScript', () => {
  /**
   * A consumer project, written into a fresh directory.
   *
   * @param imports - What `app.ts` imports.
   * @param paths - A `paths` map from specifier to declaration file.
   * @param extra - Further files, by name.
   * @returns The directory.
   */
  function consumer(
    imports: readonly string[],
    paths: Record<string, string[]>,
    extra: Record<string, string> = {}
  ): string {
    const dir = tempDir('sigil-typescript-5-4-declarations-');
    writeFileSync(
      join(dir, 'app.ts'),
      imports.map((specifier, i) => `import * as m${i} from '${specifier}'; void m${i};`).join('\n')
    );
    for (const [name, text] of Object.entries(extra)) writeFileSync(join(dir, name), text);
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          lib: ['esnext'],
          module: 'esnext',
          moduleResolution: 'bundler',
          noEmit: true,
          paths,
          skipLibCheck: false,
          strict: true,
          target: 'esnext',
          types: ['node'],
          typeRoots: [dirname(dirname(require.resolve('@types/node/package.json')))],
        },
        files: ['app.ts', ...Object.keys(extra)],
      })
    );
    return dir;
  }

  it('should compile every published entry with skipLibCheck off', async () => {
    // `MapIterator` is TypeScript 5.6's, and a declaration that names it is a compile error on
    // 5.4 that the 7.x compile of the same entries cannot see (SIG-1345's second round found
    // one by hand). The entries are the ones `declarations.test.ts` compiles, from the same function
    const { paths, specifiers } = publishedDeclarations();
    expect(specifiers.length).toBeGreaterThan(40);
    const dir = consumer(specifiers, paths);

    const ran = await compile(dir);
    await removeTempDir(dir);

    const all = diagnostics(ran.output);
    expect(all.filter((entry) => !isNodeTypes(entry))).toEqual([]);
    // a compiler that never ran exits non-zero with nothing to filter, which is not a clean one
    if (ran.code !== 0) expect(all).not.toEqual([]);
  }, 120_000);

  it('should report a declaration that names a later name, so a clean compile means something', async () => {
    // the sabotage kept as a test: `MapIterator` in a declaration the consumer imports. Without it
    // a compile that read nothing, or that `skipLibCheck` quietly skipped, would be green
    const dir = consumer(
      [],
      {},
      { 'control.d.ts': 'export declare const control: MapIterator<number>;\n' }
    );

    const ran = await compile(dir);
    await removeTempDir(dir);

    const ours = diagnostics(ran.output).filter((entry) => !isNodeTypes(entry));
    expect(ours).toHaveLength(1);
    expect(ours[0]).toContain('control.d.ts');
    expect(ours[0]).toContain('MapIterator');
  }, 120_000);
});
