import { replacing, stagingOf } from '../scripts/lib/swap.ts';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

const SCRIPT = join(import.meta.dirname, '../scripts/capture-transcripts.ts');

/** Every file under a directory, by relative name, with its text. */
function snapshot(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);
      files[relative(dir, path)] = readFileSync(path, 'utf-8');
    }
  }
  return files;
}

/**
 * `scripts/capture-transcripts.ts` used to empty `src/transcripts/components/` and then run every
 * capture, and a run that stopped between the two -- a machine that crashed on 2026-12-21 -- left
 * 84 tracked files deleted (SIG-1363). It writes beside a directory now and swaps it in once the
 * whole of it is there.
 */
describe('replacing a capture directory', () => {
  let root: string;
  let target: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'sigil-capture-swap-'));
    target = join(root, 'components');
    mkdirSync(join(target, 'nested'), { recursive: true });
    writeFileSync(join(target, 'kept.json'), 'committed\n');
    writeFileSync(join(target, 'gone.json'), 'a component that has gone\n');
    writeFileSync(join(target, 'nested', 'deep.json'), 'deep\n');
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
  });

  it('should leave the committed files byte for byte when a capture throws partway', async () => {
    const before = snapshot(target);

    await assert.rejects(
      replacing([target], ([staged]) => {
        writeFileSync(join(staged, 'kept.json'), 'rewritten\n');
        throw new Error('the third capture failed');
      }),
      /the third capture failed/u
    );

    assert.deepEqual(snapshot(target), before);
    assert.deepEqual(readdirSync(root), ['components'], 'the staging directory is removed');
  });

  it('should leave the committed files when a capture rejects after an await', async () => {
    const before = snapshot(target);

    await assert.rejects(
      replacing([target], async ([staged]) => {
        writeFileSync(join(staged, 'kept.json'), 'rewritten\n');
        await Promise.resolve();
        throw new Error('rejected');
      }),
      /rejected/u
    );

    assert.deepEqual(snapshot(target), before);
    assert.deepEqual(readdirSync(root), ['components']);
  });

  it('should hold what was written and nothing that was there once it succeeds', async () => {
    await replacing([target], ([staged]) => {
      writeFileSync(join(staged, 'kept.json'), 'rewritten\n');
    });

    assert.deepEqual(snapshot(target), { 'kept.json': 'rewritten\n' });
    assert.deepEqual(readdirSync(root), ['components']);
  });

  it('should write the committed bytes back when a run changed nothing', async () => {
    // the script's own rule from SIG-1358: it reads a file before the swap and hands the same
    // bytes to `fill`, so what is on disk afterwards is what was there before
    const before = snapshot(target);
    const text = readFileSync(join(target, 'kept.json'), 'utf-8');

    await replacing([target], ([staged]) => {
      writeFileSync(join(staged, 'kept.json'), text);
      writeFileSync(join(staged, 'gone.json'), readFileSync(join(target, 'gone.json'), 'utf-8'));
      mkdirSync(join(staged, 'nested'));
      writeFileSync(join(staged, 'nested', 'deep.json'), 'deep\n');
    });

    assert.deepEqual(snapshot(target), before);
  });

  it('should create a target that did not exist', async () => {
    const fresh = join(root, 'public', 'sessions');

    await replacing([fresh], ([staged]) => {
      writeFileSync(join(staged, 'a.cast'), 'cast\n');
    });

    assert.deepEqual(snapshot(fresh), { 'a.cast': 'cast\n' });
  });

  it('should leave both of two targets when the second one is the one that fails', async () => {
    const other = join(root, 'sessions');
    mkdirSync(other);
    writeFileSync(join(other, 'a.cast'), 'cast\n');
    const before = [snapshot(target), snapshot(other)];

    await assert.rejects(
      replacing([target, other], ([first, second]) => {
        writeFileSync(join(first, 'kept.json'), 'rewritten\n');
        writeFileSync(join(second, 'a.cast'), 'rewritten\n');
        throw new Error('stopped');
      }),
      /stopped/u
    );

    assert.deepEqual([snapshot(target), snapshot(other)], before);
    assert.deepEqual(readdirSync(root).toSorted(), ['components', 'sessions']);
  });

  it('should put back every target already swapped when a later rename fails', async () => {
    const other = join(root, 'sessions');
    mkdirSync(other);
    writeFileSync(join(other, 'a.cast'), 'cast\n');
    const before = [snapshot(target), snapshot(other)];

    await assert.rejects(
      // the second staging directory is gone by the time it is renamed, which fails after the
      // first target has been swapped and the second moved aside
      replacing([target, other], ([first, second]) => {
        writeFileSync(join(first, 'kept.json'), 'rewritten\n');
        rmSync(second, { recursive: true });
      }),
      { code: 'ENOENT' }
    );

    assert.deepEqual([snapshot(target), snapshot(other)], before);
    assert.deepEqual(readdirSync(root).toSorted(), ['components', 'sessions']);
  });

  it('should leave two swapped targets with no staging or old directory beside them', async () => {
    const other = join(root, 'sessions');
    mkdirSync(other);
    writeFileSync(join(other, 'a.cast'), 'cast\n');

    await replacing([target, other], ([first, second]) => {
      writeFileSync(join(first, 'kept.json'), 'rewritten\n');
      writeFileSync(join(second, 'b.cast'), 'rewritten\n');
    });

    assert.deepEqual(snapshot(target), { 'kept.json': 'rewritten\n' });
    assert.deepEqual(snapshot(other), { 'b.cast': 'rewritten\n' });
    assert.deepEqual(readdirSync(root).toSorted(), ['components', 'sessions']);
  });

  it('should discard what a killed run left in the staging directory', async () => {
    const stale = stagingOf(target);
    mkdirSync(stale);
    mkdirSync(`${stale}.old`);
    writeFileSync(join(stale, 'stale.json'), 'from a run that was killed\n');

    await replacing([target], ([staged]) => {
      assert.deepEqual(readdirSync(staged), []);
      writeFileSync(join(staged, 'kept.json'), 'rewritten\n');
    });

    assert.deepEqual(snapshot(target), { 'kept.json': 'rewritten\n' });
    assert.equal(existsSync(stale), false);
    assert.deepEqual(readdirSync(root), ['components'], 'and its .old twin');
  });
});

describe('the capture script', () => {
  it('should not empty a transcript directory itself', () => {
    const source = readFileSync(SCRIPT, 'utf-8');
    const removals = source.match(/\brmSync\(/gu) ?? [];

    // the one in `finally`, that removes the scratch app a guide ran in; a directory that is
    // emptied before its captures are made is the defect SIG-1363 was written for
    assert.equal(removals.length, 1, 'a target is replaced through scripts/lib/swap.ts');
    assert.match(source, /rmSync\(dir, /u);
  });
});
