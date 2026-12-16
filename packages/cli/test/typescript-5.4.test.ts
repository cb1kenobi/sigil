import { removeTempDir, tempDir } from './temp.js';
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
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
