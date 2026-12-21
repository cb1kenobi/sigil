import * as surface from '../src/api/surface.ts';
import { installSigil } from './installed-sigil.ts';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

/** A copy of the runtime, installed under a directory of its own. */
function installed(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-api-cache-'));
  temps.push(dir);
  return installSigil(join(dir, 'node_modules'));
}

describe('the documentation of a package', () => {
  it('should be read once for a package, however many names are looked up', () => {
    const copy = installed();
    const read = vi.mocked(surface.documentedSections);
    read.mockClear();

    lookup(copy, 'createResource');
    lookup(copy, 'ResourceOptions');
    lookup(copy, 'createResource', { comments: true });

    expect(read).toHaveBeenCalledTimes(1);
  });

  it('should be read again for another directory, and for another version of one', () => {
    const first = installed();
    const second = installed();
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
