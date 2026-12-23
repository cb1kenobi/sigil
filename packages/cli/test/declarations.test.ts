import { publishedDeclarations } from './published-declarations.js';
import { tempDir } from './temp.js';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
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

const require = createRequire(import.meta.url);

/**
 * The compiler's own entry, spawned under this node. `node_modules/.bin/tsc`
 * is an extensionless shim on unix and a `.CMD` on Windows, so it cannot be
 * spawned by name on both. `template.test.ts` resolves it the same way.
 */
const tsc = resolve(dirname(require.resolve('typescript')), 'tsc.js');

/** Where `types: ['node']` is found. The temp project has no `node_modules`. */
const typeRoots = dirname(dirname(require.resolve('@types/node/package.json')));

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
    const { published, paths, specifiers, typed } = publishedDeclarations();
    expect(published.map(({ name }) => name).sort()).toEqual([
      '@ttylabs/cli',
      '@ttylabs/config-xml',
      '@ttylabs/config-yaml',
      '@ttylabs/create-sigil',
      '@ttylabs/highlight-tree-sitter',
      '@ttylabs/mcp',
      '@ttylabs/pty',
      '@ttylabs/screenshot',
      '@ttylabs/sigil',
    ]);

    // `@ttylabs/cli` publishes no declarations: its exports name `package.json`
    // and nothing else, so it contributes no specifier. A package that grows
    // one joins `typed` and fails here until the list says so.
    expect(specifiers.length).toBeGreaterThan(40);
    expect(typed).toEqual([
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
