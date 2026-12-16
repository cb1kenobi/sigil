import schema from '../src/index.ts';
import { runCommand } from '@ttylabs/sigil/testing';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// the addon is the real one: what is under test is the command, and that `@node-rs/xxhash` loads
// where the tests run. The packaged binary is tested in `packages/cli/test/package-addon.test.ts`.

let dir: string;
let file: string;

// a file holding `hello`, whose three hashes are what xxhash answers for those five bytes
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'sigil-example-xxhash-'));
  file = join(dir, 'hello.txt');
  writeFileSync(file, 'hello');
});

afterAll(() => {
  rmSync(dir, { force: true, recursive: true });
});

describe('xxhash', () => {
  it('should print the hash and the name of each file, as xxh64 unless told otherwise', async () => {
    const ran = await runCommand({ argv: [file], schema });

    expect(ran.code).toBe(0);
    expect(ran.out).toBe(`26c7827d889f6da3  ${file}\n`);
  });

  it.each([
    ['xxh32', 'fb0077f9'],
    ['xxh64', '26c7827d889f6da3'],
    ['xxh128', 'b5e9c1ad071b3e7fc779cfaa5e523818'],
  ])('should hash with %s, to its full width', async (algorithm, expected) => {
    const ran = await runCommand({ argv: ['--algorithm', algorithm, file], schema });

    expect(ran.out).toBe(`${expected}  ${file}\n`);
  });

  it('should refuse an algorithm it does not have', async () => {
    const ran = await runCommand({ argv: ['--algorithm', 'md5', file], schema });

    expect(ran.code).toBe(2);
    expect(ran.err).toContain('md5');
  });

  it('should describe itself', async () => {
    const ran = await runCommand({ argv: ['--help'], schema });

    expect(ran.code).toBe(0);
    expect(ran.out).toContain('xxhash');
    expect(ran.out).toContain('--algorithm');
  });
});
