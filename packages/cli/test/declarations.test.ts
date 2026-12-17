import { tempDir } from './temp.js';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Every published declaration, compiled with `skipLibCheck` off (SIG-1233).
 *
 * The declaration build strips a declaration whose doc comment contains
 * `@internal`. A public signature that still names it then refers to a name
 * that is not in the `.d.mts`, and an app compiling without `skipLibCheck`
 * fails from inside the package. One `tsc` over every `types` entry of every
 * published package is what finds that. Importing each entry in its own
 * compiler run is what timed out on CI's macOS runners.
 *
 * It lives here, with the other checks that read every package's `dist/`,
 * rather than in `packages/sigil/test/dist.test.ts`. That file reads one
 * package, and `pnpm --filter @ttylabs/sigil test` builds only that package.
 * A test there that opened another package's `dist/` failed a checkout where
 * nothing was wrong with `@ttylabs/sigil`. The control-character check moved
 * for the same reason. `the shipped declarations` in `dist.test.ts` keeps the
 * checks that read `@ttylabs/sigil`'s `dist/` alone.
 *
 * The default timeout is 10s. This is one compiler run; 60s is the room the
 * entry-import tests already take when the runner is loaded.
 */
const DECLARATIONS_TEST = 60_000;

const here = dirname(fileURLToPath(import.meta.url));
const packagesDir = resolve(here, '../..');
const require = createRequire(import.meta.url);

/**
 * The compiler's own entry, spawned under this node. `node_modules/.bin/tsc`
 * is an extensionless shim on unix and a `.CMD` on Windows, so it cannot be
 * spawned by name on both. `template.test.ts` resolves it the same way.
 */
const tsc = resolve(dirname(require.resolve('typescript')), 'tsc.js');

/** Where `types: ['node']` is found. The temp project has no `node_modules`. */
const typeRoots = dirname(dirname(require.resolve('@types/node/package.json')));

/**
 * Every declaration path an `exports` value names, under `types`.
 *
 * The map nests: a condition holds another, an array is a fallback list, and
 * `types` is the condition this check reads. A string condition is a runtime
 * path and names no declaration.
 */
function typeTargets(value: unknown): string[] {
  const found: string[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry);
      return;
    }
    if (!node || typeof node !== 'object') return;
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (key === 'types' && typeof child === 'string') found.push(child);
      else visit(child);
    }
  };
  visit(value);
  return [...new Set(found)];
}

describe('the published declarations', () => {
  it('should not name a member it omitted', { timeout: DECLARATIONS_TEST }, () => {
    // the other half of stripping: `declare class State<T> implements Producer`
    // survives the strip with the members `Producer` needs gone, and an app that
    // compiles without `skipLibCheck` fails TS2420 over a package it did nothing
    // wrong with. An `@internal` tag on a type a public signature still names is
    // the same failure one step over: the declaration is gone and the name is
    // not (SIG-1233). So every types entry of every published package is
    // compiled with the check on, which finds that and any later declaration
    // that refers to a removed member. One compiler run: importing each entry
    // on its own timed out on CI's macOS runners.
    const published = readdirSync(packagesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const dir = join(packagesDir, entry.name);
        const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
          exports?: unknown;
          name: string;
          private?: boolean;
        };
        return { dir, manifest, name: manifest.name };
      })
      .filter(({ manifest }) => manifest.private !== true);
    expect(published.map(({ name }) => name).sort()).toEqual([
      '@ttylabs/cli',
      '@ttylabs/config-xml',
      '@ttylabs/config-yaml',
      '@ttylabs/highlight-tree-sitter',
      '@ttylabs/mcp',
      '@ttylabs/pty',
      '@ttylabs/screenshot',
      '@ttylabs/sigil',
    ]);

    const paths: Record<string, string[]> = {};
    const specifiers: string[] = [];
    const typed: string[] = [];
    for (const { dir, manifest, name } of published) {
      const exports = manifest.exports;
      if (!exports || typeof exports !== 'object' || Array.isArray(exports)) continue;
      let contributed = false;
      for (const [key, value] of Object.entries(exports)) {
        if (key !== '.' && !key.startsWith('./')) continue;
        const targets = typeTargets(value);
        if (targets.length === 0) continue;
        // `paths` uses the first file that exists, so a second declaration for
        // the same specifier would be compiled as if it were not there
        expect(targets, `${name} ${key}`).toHaveLength(1);
        const file = join(dir, targets[0]);
        expect(existsSync(file), `${file} is missing; run \`pnpm build\``).toBe(true);
        const specifier = key === '.' ? name : `${name}/${key.slice(2)}`;
        expect(paths[specifier], specifier).toBeUndefined();
        paths[specifier] = [file];
        specifiers.push(specifier);
        contributed = true;
      }
      if (contributed) typed.push(name);
    }
    specifiers.sort();
    // `@ttylabs/cli` publishes no declarations: its exports name `package.json`
    // and nothing else, so it contributes no specifier. A package that grows
    // one joins `typed` and fails here until the list says so.
    expect(specifiers.length).toBeGreaterThan(40);
    expect(typed.sort()).toEqual([
      '@ttylabs/config-xml',
      '@ttylabs/config-yaml',
      '@ttylabs/highlight-tree-sitter',
      '@ttylabs/mcp',
      '@ttylabs/pty',
      '@ttylabs/screenshot',
      '@ttylabs/sigil',
    ]);

    const dir = tempDir('sigil-declarations-');
    writeFileSync(
      join(dir, 'app.ts'),
      specifiers
        .map((specifier, i) => `import * as m${i} from '${specifier}'; void m${i};`)
        .join('\n')
    );
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          module: 'esnext',
          moduleResolution: 'bundler',
          noEmit: true,
          paths,
          skipLibCheck: false,
          strict: true,
          types: ['node'],
          typeRoots: [typeRoots],
        },
        files: ['app.ts'],
      })
    );

    let output = '';
    try {
      execFileSync(process.execPath, [tsc, '-p', join(dir, 'tsconfig.json')], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      // the compiler reports on stdout, so anything on stderr or a bare non-zero exit
      // is a `tsc` that never ran -- which an empty stdout alone would read as clean
      const { stdout, stderr, status } = err as {
        stdout?: string;
        stderr?: string;
        status?: number;
      };
      output = `exit ${status}\n${stdout ?? ''}${stderr ?? ''}`;
    }

    expect(output).toBe('');
  });
});
