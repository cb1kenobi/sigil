import { dist } from '../static-graph.js';
import { tempDir } from '../temp.js';
import { sigilPackage } from './fixtures.js';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * SIG-1349: what a `main()` loads depends on whether the schema lists extensions.
 *
 * Proved from a spawned node over the built package, because a test file runs under
 * vite, which loads whatever is imported and says nothing about what node would. The
 * child records every module it resolves, and the chunks that carry the mount are
 * found by what they hold -- `dist/` names them by hash.
 */

/** A string only `extension.ts` writes, and one only `manifest.ts` does. */
const MOUNT = 'bundledExtension';
const MANIFEST = 'was not found at';

/** Runs `main()` over a schema in a child, and answers with every dist chunk it loaded. */
function chunksLoaded(extensions: string | undefined): string[] {
  // `extensions` is the source text of the value, so that an empty object can be asked about
  const dir = tempDir('sigil-lazy-mount-');
  const script = join(dir, 'probe.mjs');
  writeFileSync(
    script,
    `
import { registerHooks } from 'node:module';
const urls = [];
registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    urls.push(resolved.url);
    return resolved;
  },
});
const { main } = await import(${JSON.stringify(pathToFileURL(join(dist, 'index.mjs')).href)});
const schema = { name: 'app', commands: { go: { run() {} } } };
${extensions === undefined ? '' : `schema.extensions = ${extensions};`}
await main({ argv: ['go'], schema, stdout: { write() {} }, stderr: { write() {} } });
process.stdout.write(JSON.stringify(urls));
`
  );

  const ran = spawnSync(process.execPath, [script], { encoding: 'utf-8' });
  expect(ran.status, ran.stderr).toBe(0);

  const distUrl = pathToFileURL(dist).href;
  return (JSON.parse(ran.stdout) as string[]).filter((url) => url.startsWith(distUrl));
}

/** The loaded chunks that contain `text`. */
function carrying(urls: string[], text: string): string[] {
  return urls.filter((url) => readFileSync(new URL(url), 'utf8').includes(text));
}

describe('the extension machinery', () => {
  it('should not be loaded by a main() whose schema lists no extensions', () => {
    const urls = chunksLoaded(undefined);

    // the other half first: the probe really did load the parser, so an empty answer
    // below is a statement about the mount and not about a probe that saw nothing
    expect(urls.length).toBeGreaterThan(5);
    expect(carrying(urls, MOUNT)).toEqual([]);
    expect(carrying(urls, MANIFEST)).toEqual([]);
  });

  it('should not be loaded by a main() whose schema lists an empty extensions object', () => {
    const urls = chunksLoaded('{}');

    expect(urls.length).toBeGreaterThan(5);
    expect(carrying(urls, MOUNT)).toEqual([]);
    expect(carrying(urls, MANIFEST)).toEqual([]);
  });

  it('should be loaded by a main() whose schema lists one', () => {
    const urls = chunksLoaded(`{ ext: ${JSON.stringify(sigilPackage('lazy-mount-present'))} }`);

    expect(carrying(urls, MOUNT)).not.toEqual([]);
    expect(carrying(urls, MANIFEST)).not.toEqual([]);
  });
});
