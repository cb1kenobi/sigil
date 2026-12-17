import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The package as an app gets it, which no other test here reads: the others import
 * `src/`, and a bundle that dropped an import, left one unresolvable or never found
 * `web-tree-sitter.wasm` would pass all of them. A process of its own is the only
 * thing that can say, because the parser's runtime starts once per process and the
 * `runtime` option is the first start's.
 */
const dist = join(import.meta.dirname, '..', 'dist', 'index.mjs');
const runtime = createRequire(import.meta.url).resolve('web-tree-sitter/web-tree-sitter.wasm');

/** Runs `body` in a fresh node with the built package imported as `built`. */
function run(body: string): unknown {
  const script = `import * as built from ${JSON.stringify(pathToFileURL(dist).href)};
    import { readFileSync } from 'node:fs';
    const out = await (async () => { ${body} })();
    process.stdout.write(JSON.stringify(out));`;
  return JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: '' },
      // the runtime says why it aborted on stderr, which the one test that feeds it garbage provokes
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  );
}

describe('the built package', () => {
  it('should have been built, which `pnpm test` does first', () => {
    // a skip here would be a check that passes by looking at nothing
    expect(existsSync(dist), `${dist} is missing; run \`pnpm build\``).toBe(true);
  });

  it('should export what its README says and nothing else', () => {
    expect(run('return Object.keys(built).sort();')).toStrictEqual([
      'BUILT_IN_LANGUAGES',
      'CAPTURE_TOKENS',
      'ERASE',
      'tokenForCapture',
      'treeSitterHighlighter',
    ]);
  });

  it('should highlight from the bundle, finding the runtime beside the module', () => {
    expect(
      run(`
        const highlight = await built.treeSitterHighlighter({ languages: ['typescript'] });
        return highlight('const a = 1;', 'ts');
      `)
    ).toStrictEqual([
      { end: 5, start: 0, token: 'keyword' },
      { end: 11, start: 10, token: 'number' },
    ]);
  });

  it('should take the runtime as a path, and as bytes', () => {
    const expected = [{ end: 3, start: 1, token: 'number' }];
    const body = (runtimeArgument: string): string => `
      const highlight = await built.treeSitterHighlighter({
        languages: ['json'],
        runtime: ${runtimeArgument},
      });
      return highlight('[12]', 'json');
    `;

    expect(run(body(JSON.stringify(runtime)))).toStrictEqual(expected);
    expect(run(body(`new Uint8Array(readFileSync(${JSON.stringify(runtime)}))`))).toStrictEqual(
      expected
    );
  });

  it('should refuse a runtime that is not one, and be able to try again', () => {
    expect(
      run(`
        const bad = await built.treeSitterHighlighter({ languages: [], runtime: new Uint8Array([1, 2]) })
          .then(() => 'started', (error) => 'refused');
        const good = await built.treeSitterHighlighter({ languages: ['json'] });
        return [bad, good('[1]', 'json').length];
      `)
    ).toStrictEqual(['refused', 1]);
  });
});
