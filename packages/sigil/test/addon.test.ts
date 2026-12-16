import { extractAddon, loadAddon } from '../src/internal/addon.js';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * What a binary runs to load an addon it carries (SIG-1246). The bytes here are not a real addon:
 * `dlopen` is the one thing replaced, and what is under test is the file -- where it goes, when it is
 * written again, and that nothing half-written is ever under its name.
 */

const BYTES = Uint8Array.from({ length: 4096 }, (_, i) => (i * 7 + 3) % 256);
const HASH = createHash('sha256').update(BYTES).digest('hex');

/** The file an addon of these bytes is written to in a directory. */
const FILE = (dir: string): string => join(dir, `thing-${HASH.slice(0, 16)}.node`);

describe('extractAddon', () => {
  it('should write the addon to a file named by a hash of its bytes, once', () => {
    const dir = tempDir('sigil-addon-');
    const bytes = vi.fn(() => BYTES);

    const file = extractAddon('thing', HASH, BYTES.length, bytes, { dir });
    expect(file).toBe(FILE(dir));
    expect(readFileSync(file)).toEqual(Buffer.from(BYTES));
    expect(readdirSync(dir)).toEqual([`thing-${HASH.slice(0, 16)}.node`]);

    // a second start reuses it, and never reads the binary's own copy
    const before = statSync(file);
    expect(extractAddon('thing', HASH, BYTES.length, bytes, { dir })).toBe(file);
    expect(bytes).toHaveBeenCalledTimes(1);
    expect(statSync(file).mtimeMs).toBe(before.mtimeMs);
    expect(statSync(file).ino).toBe(before.ino);
  });

  it('should accept the binary handing it an ArrayBuffer, which is what getRawAsset() returns', () => {
    const dir = tempDir('sigil-addon-');
    const buffer = BYTES.buffer.slice(BYTES.byteOffset, BYTES.byteOffset + BYTES.byteLength);

    const file = extractAddon('thing', HASH, BYTES.length, () => buffer as ArrayBuffer, { dir });
    expect(readFileSync(file)).toEqual(Buffer.from(BYTES));
  });

  it('should write a truncated file again, and not load it', () => {
    const dir = tempDir('sigil-addon-');
    writeFileSync(FILE(dir), BYTES.subarray(0, 1000));

    const file = extractAddon('thing', HASH, BYTES.length, () => BYTES, { dir });
    expect(readFileSync(file)).toEqual(Buffer.from(BYTES));
  });

  it('should write a file of the right size and the wrong bytes again', () => {
    // what Bun's own extraction loads, because it checks the size and nothing else
    const dir = tempDir('sigil-addon-');
    const corrupt = Uint8Array.from(BYTES);
    corrupt[2000] = (corrupt[2000]! + 1) % 256;
    writeFileSync(FILE(dir), corrupt);

    const file = extractAddon('thing', HASH, BYTES.length, () => BYTES, { dir });
    expect(readFileSync(file)).toEqual(Buffer.from(BYTES));
  });

  it('should write an empty file again', () => {
    const dir = tempDir('sigil-addon-');
    writeFileSync(FILE(dir), '');

    expect(readFileSync(extractAddon('thing', HASH, BYTES.length, () => BYTES, { dir }))).toEqual(
      Buffer.from(BYTES)
    );
  });

  it('should make the directory, and leave no temporary file behind', () => {
    const dir = join(tempDir('sigil-addon-'), 'a', 'b');

    extractAddon('thing', HASH, BYTES.length, () => BYTES, { dir });
    expect(readdirSync(dir)).toEqual([`thing-${HASH.slice(0, 16)}.node`]);
  });

  it('should say where it could not write, and leave nothing at the name', () => {
    // a directory that cannot be made, because a file is where it would go
    const dir = tempDir('sigil-addon-');
    writeFileSync(join(dir, 'file'), 'x');

    expect(() =>
      extractAddon('thing', HASH, BYTES.length, () => BYTES, { dir: join(dir, 'file', 'sub') })
    ).toThrow(/could not be written to/);
    expect(readdirSync(dir)).toEqual(['file']);
  });

  it('should refuse a copy that does not match the hash, and write nothing', () => {
    const dir = tempDir('sigil-addon-');
    const other = Uint8Array.from(BYTES).reverse();

    expect(() => extractAddon('thing', HASH, BYTES.length, () => other, { dir })).toThrow(
      /not the one it was built with/
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it('should accept a second instance that wrote the file while this one was writing', () => {
    // the rename would be refused on Windows because the other instance has the file loaded; here
    // the other instance is a `bytes()` that puts the file there, and the answer is the same file
    const dir = tempDir('sigil-addon-');
    const file = extractAddon(
      'thing',
      HASH,
      BYTES.length,
      () => {
        writeFileSync(FILE(dir), BYTES);
        return BYTES;
      },
      { dir }
    );

    expect(file).toBe(FILE(dir));
    expect(readFileSync(file)).toEqual(Buffer.from(BYTES));
    expect(readdirSync(dir)).toEqual([`thing-${HASH.slice(0, 16)}.node`]);
  });

  it('should name a path in the message with no control character in it', () => {
    const dir = tempDir('sigil-addon-');
    writeFileSync(join(dir, 'file'), 'x');

    let message = '';
    try {
      extractAddon('th\u001B]0;PWNED\u0007ing', HASH, BYTES.length, () => BYTES, {
        dir: join(dir, 'file', 'sub'),
      });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('th\\x1B]0;PWNED\\x07ing');
    expect(message).not.toContain('\u001B');
  });
});

describe('loadAddon', () => {
  it('should load the file it wrote, and answer what loading it exported', () => {
    const dir = tempDir('sigil-addon-');
    const dlopen = vi.fn((module: { exports: unknown }, _file: string) => {
      module.exports = { loaded: true };
    });

    const exports = loadAddon('thing', HASH, BYTES.length, () => BYTES, { dir, dlopen });
    expect(exports).toEqual({ loaded: true });
    expect(dlopen).toHaveBeenCalledTimes(1);
    expect(dlopen.mock.calls[0]?.[1]).toBe(FILE(dir));
  });

  it('should write the file under the cache directory when it is not told where', () => {
    // `XDG_CACHE_HOME` is read on every platform, and the rest are what the platform's own cache
    // directory is made of, so none of them can send the file to the real one
    const dlopen = vi.fn();
    const dir = tempDir('sigil-addon-home-');

    vi.stubEnv('HOME', dir);
    vi.stubEnv('USERPROFILE', dir);
    vi.stubEnv('LOCALAPPDATA', dir);
    vi.stubEnv('XDG_CACHE_HOME', dir);
    try {
      expect(() => loadAddon('thing', HASH, BYTES.length, () => BYTES, { dlopen })).not.toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
    expect(dlopen).toHaveBeenCalledTimes(1);
    expect(dlopen.mock.calls[0]?.[1]).toBe(join(dir, 'sigil', 'addons', basename(FILE(dir))));
  });
});
