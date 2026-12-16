import { removeScratch } from '../../../src/extensions/install/remove-scratch.js';
import { refusedRemoval } from '../../refused-removal.js';
import { tempDir } from '../../temp.js';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * How often a removal is retried, and who may ask for it not to be (SIG-1161).
 *
 * A refused removal that is retried five times is about 2.1 s of blocking on Windows with node 24
 * and later when the holder stays, and `rmSync` is replaced here with a function that says what
 * it was asked for: no platform makes its retries visible any other way.
 */
const asked = vi.hoisted(() => ({
  options: [] as ({ maxRetries?: number | undefined } | undefined)[],
  refuse: false,
}));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    rmSync(path: string, options?: Parameters<typeof actual.rmSync>[1]): void {
      asked.options.push(options);

      if (asked.refuse) {
        throw refusedRemoval(String(path));
      }

      actual.rmSync(path, options);
    },
  };
});

const box = tempDir('sigil-ext-retry-');
let dir: string;
let count = 0;

beforeEach(() => {
  asked.options = [];
  asked.refuse = false;
  dir = join(box, `scratch-${++count}`);
  mkdirSync(dir);
});

describe('removeScratch() retries', () => {
  it('should retry a refusal five times unless it is told not to (SIG-1161)', () => {
    expect(removeScratch(dir)).toBe(false);
    expect(asked.options.map((one) => one?.maxRetries)).toEqual([5]);
    expect(existsSync(dir)).toBe(false);
  });

  it('should ask for no retries when it is told not to, and still remove the directory (SIG-1161)', () => {
    expect(removeScratch(dir, { retry: false })).toBe(false);
    expect(asked.options.map((one) => one?.maxRetries)).toEqual([0]);
    expect(existsSync(dir)).toBe(false);
  });

  it('should still swallow a refusal and say so when it does not retry (SIG-1161)', () => {
    asked.refuse = true;

    expect(removeScratch(dir, { retry: false })).toBe(true);
    expect(removeScratch(dir)).toBe(true);
    expect(existsSync(dir)).toBe(true);
  });
});
