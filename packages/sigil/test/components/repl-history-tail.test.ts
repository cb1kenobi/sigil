import { createHistory } from '../../src/components/repl-history.js';
import { tempDir } from '../temp.js';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * A reader that finds the bytes it read where it left them reads on, and does not load
 * the file again (SIG-860).
 *
 * A mismatch falls back to a whole read, which is always right, so a tail kept wrongly
 * costs a full read per `sync()` and fails nothing else. What it costs is counted here:
 * `load()` and `trim()` are the only readers of a whole file, so a `sync()` that took
 * only what was appended reads none.
 */

const reads = vi.hoisted(() => ({ whole: 0 }));

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  return {
    ...actual,
    readFileSync: ((...args: Parameters<typeof actual.readFileSync>) => {
      if (String(args[0]).endsWith('history')) {
        reads.whole += 1;
      }
      return actual.readFileSync(...args);
    }) as typeof actual.readFileSync,
  };
});

describe('a history that reads on from where it stopped', () => {
  it('should take only what another writer appended, past the length of the bytes it keeps', () => {
    const file = join(tempDir('sigil-history-tail-'), 'history');
    const a = createHistory({ file, max: 1000 });
    const b = createHistory({ file, max: 1000 });
    // more than the 64 bytes kept, and multi-byte, so the tail starts inside the file
    for (let i = 0; i < 20; i++) {
      a.add(`entry ${i} é`);
    }
    b.sync();
    const loaded = reads.whole;

    // appended by a, so a's tail was moved on by the direct append in add()
    a.add('from a');
    b.sync();
    // appended by b, read by a: the other direction, through sync() alone
    b.add('from b');
    a.sync();

    expect(a.entries.slice(-2)).toEqual(['from a', 'from b']);
    expect(b.entries.slice(-2)).toEqual(['from a', 'from b']);
    // b's own add() syncs first and may read nothing; none of it loads the file
    expect(reads.whole).toBe(loaded);
  });
});
