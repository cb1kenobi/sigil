import * as surface from '../src/api/surface.ts';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

/**
 * `documentedSections()` is read once per package and version (SIG-1353).
 *
 * Reading the README and `docs/` costs about 65 ms, and `sigil mcp` answers every
 * `api_lookup` from one process. The spy is the thing counted, and the sabotage is
 * `sectionsOf()` calling `documentedSections()` straight through.
 */
vi.mock('../src/api/surface.ts', async (original) => {
  const real = await original<typeof import('../src/api/surface.ts')>();
  return { ...real, documentedSections: vi.fn(real.documentedSections) };
});

const { lookup } = await import('../src/api/lookup.ts');

const temps: string[] = [];

afterAll(() => {
  for (const dir of temps) {
    rmSync(dir, { force: true, recursive: true });
  }
});

/**
 * A package of four files with the shape `lookup()` reads: an `exports` map, an
 * entry that re-exports from a chunk as the built one does, and a README (SIG-1434).
 *
 * Not `installSigil()`: that copies 674 files, and two copies of them took one case
 * here past its 10 s limit on a Windows runner. Nothing below is about what the
 * runtime holds, and `api-command.test.ts` looks names up in a real copy.
 */
function fixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-api-cache-'));
  temps.push(dir);
  mkdirSync(join(dir, 'dist'));
  const files: [string, string][] = [
    [
      join(dir, 'package.json'),
      JSON.stringify({
        name: '@ttylabs/sigil',
        version: '1.0.0',
        exports: {
          './renderer': { types: './dist/renderer.d.mts', default: './dist/renderer.mjs' },
        },
      }),
    ],
    [
      join(dir, 'dist', 'renderer.d.mts'),
      "export { createResource, type ResourceOptions } from './resource.mjs';\n",
    ],
    [
      join(dir, 'dist', 'resource.d.mts'),
      `interface ResourceOptions {
  lazy?: boolean;
}
declare function createResource<K, V>(key: K, options?: ResourceOptions): V;
export { createResource, type ResourceOptions };
`,
    ],
    [
      join(dir, 'README.md'),
      "# Renderer\n\n```ts\nimport { createResource } from '@ttylabs/sigil/renderer';\n```\n",
    ],
  ];
  for (const [file, content] of files) {
    writeFileSync(file, content, 'utf-8');
  }
  return dir;
}

describe('the documentation of a package', () => {
  it('should be read again with its declarations when the package is replaced in place', () => {
    const copy = fixture();
    const before = lookup(copy, 'createResource')[0]!;
    expect(before.signature).toContain('createResource<K, V>(');

    // an upgrade over the same directory: new declarations, and the manifest says so
    const file = join(copy, 'dist', 'resource.d.mts');
    writeFileSync(
      file,
      readFileSync(file, 'utf-8').replace('createResource<K, V>(', 'createResource<NEWK, V>('),
      'utf-8'
    );
    const manifest = join(copy, 'package.json');
    const parsed = JSON.parse(readFileSync(manifest, 'utf-8')) as Record<string, unknown>;
    writeFileSync(manifest, JSON.stringify({ ...parsed, version: '99.0.0' }), 'utf-8');

    expect(lookup(copy, 'createResource')[0]!.signature).toContain('createResource<NEWK, V>(');
  });

  it('should be read once for a package, however many names are looked up', () => {
    const copy = fixture();
    const read = vi.mocked(surface.documentedSections);
    read.mockClear();

    lookup(copy, 'createResource');
    lookup(copy, 'ResourceOptions');
    lookup(copy, 'createResource', { comments: true });

    expect(read).toHaveBeenCalledTimes(1);
  });

  it('should be read again for another directory, and for another version of one', () => {
    const first = fixture();
    const second = fixture();
    const read = vi.mocked(surface.documentedSections);
    read.mockClear();

    lookup(first, 'createResource');
    lookup(second, 'createResource');
    expect(read).toHaveBeenCalledTimes(2);

    const manifest = join(first, 'package.json');
    const parsed = JSON.parse(readFileSync(manifest, 'utf-8')) as Record<string, unknown>;
    writeFileSync(manifest, JSON.stringify({ ...parsed, version: '8.8.8' }), 'utf-8');
    lookup(first, 'createResource');
    expect(read).toHaveBeenCalledTimes(3);
  });
});
