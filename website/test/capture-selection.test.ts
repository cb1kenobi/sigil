import { parseSelection, plan, SelectionError, store } from '../scripts/lib/capture-selection.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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

const NAMES = {
  cli: ['add', 'new'],
  components: ['badge', 'gauge'],
  demos: ['demos/components/53-settled-answers.js', 'demos/style/03-animation.js'],
  guides: ['getting-started.md', 'testing.md'],
  playback: ['confirm-destructive'],
};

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
 * `capture-transcripts.ts` captured every kind on every run, and a run for six renamed components
 * rewrote three recordings that depend on the clock (SIG-1271, SIG-1386). It takes a kind, or a
 * kind and a name, now.
 */
describe('the arguments of the capture script', () => {
  it('should capture every kind whole when there are none', () => {
    assert.deepEqual(parseSelection([], NAMES), {
      cli: 'all',
      components: 'all',
      demos: 'all',
      guides: 'all',
      home: 'all',
      playback: 'all',
    });
  });

  it('should capture a kind named alone whole, and capture nothing else', () => {
    assert.deepEqual(parseSelection(['home'], NAMES), { home: 'all' });
    assert.deepEqual(parseSelection(['components'], NAMES), { components: 'all' });
  });

  it('should capture the names given, and no others of that kind', () => {
    assert.deepEqual(parseSelection(['components:gauge', 'components:badge'], NAMES), {
      components: ['gauge', 'badge'],
    });
  });

  it('should read a guide with or without its extension', () => {
    assert.deepEqual(parseSelection(['guides:testing', 'guides:testing.md'], NAMES), {
      guides: ['testing.md'],
    });
  });

  it('should read a demo as the pages list it, or as a path from the repository root', () => {
    assert.deepEqual(
      parseSelection(
        ['demos:components/53-settled-answers', 'demos:demos/components/53-settled-answers.js'],
        NAMES
      ),
      { demos: ['demos/components/53-settled-answers.js'] }
    );
  });

  it('should mean the whole kind when it is named whole and by name', () => {
    assert.deepEqual(parseSelection(['components:badge', 'components'], NAMES), {
      components: 'all',
    });
    assert.deepEqual(parseSelection(['components', 'components:badge'], NAMES), {
      components: 'all',
    });
  });

  it('should refuse a kind it does not have, and list the kinds', () => {
    assert.throws(
      () => parseSelection(['component:badge'], NAMES),
      (error: unknown) =>
        error instanceof SelectionError && /guides, home, components, demos/u.test(error.message)
    );
  });

  it('should refuse a name its kind does not have, and list the ones it does', () => {
    assert.throws(
      () => parseSelection(['components:badg'], NAMES),
      (error: unknown) =>
        error instanceof SelectionError &&
        error.message.includes('components:badge') &&
        error.message.includes('components:gauge')
    );
    assert.throws(
      () => parseSelection(['demos:style/03-animaton'], NAMES),
      (error: unknown) =>
        error instanceof SelectionError && error.message.includes('demos:style/03-animation')
    );
  });

  it('should refuse a name for the one kind that has none, and an empty one', () => {
    assert.throws(() => parseSelection(['home:screens'], NAMES), SelectionError);
    assert.throws(() => parseSelection(['guides:'], NAMES), SelectionError);
  });

  it('should refuse one bad argument among good ones rather than capture the good ones', () => {
    assert.throws(() => parseSelection(['components:badge', 'nothing'], NAMES), SelectionError);
  });

  it('should exit 2 with a list, and write nothing, for an unknown kind', () => {
    const ran = spawnSync(process.execPath, [SCRIPT, 'nothing'], { encoding: 'utf-8' });

    assert.equal(ran.status, 2);
    assert.match(ran.stderr, /unknown kind "nothing"/u);
    assert.match(ran.stderr, /guides, home, components, demos/u);
    assert.equal(ran.stdout, '');
  });

  it('should exit 2 and list the names for an unknown name', () => {
    const ran = spawnSync(process.execPath, [SCRIPT, 'components:nothing'], { encoding: 'utf-8' });

    assert.equal(ran.status, 2);
    assert.match(ran.stderr, /^ {2}components:text$/mu);
    assert.equal(ran.stdout, '');
  });
});

describe('what a run does for each kind', () => {
  it('should do nothing for a kind that was not asked for', () => {
    const selection = parseSelection(['components:badge'], NAMES);

    for (const kind of ['guides', 'home', 'demos', 'cli', 'playback'] as const) {
      assert.equal(plan(selection, kind).run, false, kind);
    }
  });

  it('should replace the directories of a whole kind, and only of a whole kind', () => {
    assert.deepEqual(plan(parseSelection([], NAMES), 'components'), {
      names: undefined,
      run: true,
      whole: true,
    });
    assert.deepEqual(plan(parseSelection(['components:badge'], NAMES), 'components'), {
      names: ['badge'],
      run: true,
      whole: false,
    });
    assert.deepEqual(plan(parseSelection(['demos:style/03-animation'], NAMES), 'demos'), {
      names: ['demos/style/03-animation.js'],
      run: true,
      whole: false,
    });
  });

  it('should be what the script asks, and the only thing it asks', () => {
    const source = readFileSync(SCRIPT, 'utf-8');

    // a literal here is a swap that nothing above would notice: a named run replacing a directory
    assert.equal(source.match(/\bstore\(/gu)?.length, 4);
    assert.equal(source.match(/\.whole\b/gu)?.length, 4);
    assert.doesNotMatch(source, /=== 'all'|\bstore\([^)]*\b(?:true|false)\)/u);
  });
});

describe('storing what a narrowed run captured', () => {
  let root: string;
  let components: string;
  let sessions: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'sigil-capture-selection-'));
    components = join(root, 'components');
    sessions = join(root, 'sessions');
    mkdirSync(join(components, 'nested'), { recursive: true });
    mkdirSync(sessions);
    writeFileSync(join(components, 'badge.json'), 'badge as committed\n');
    writeFileSync(join(components, 'gauge.json'), 'gauge as committed\n');
    writeFileSync(join(components, 'gone.json'), 'a component that has gone\n');
    writeFileSync(join(components, 'nested', 'deep.json'), 'deep\n');
    writeFileSync(join(sessions, '08-scroll.cast'), 'a recording that depends on the clock\n');
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
  });

  it('should replace the files it captured and leave every other file byte for byte', async () => {
    const before = snapshot(root);

    await store([{ dir: components, files: { 'badge.json': 'badge again\n' } }], false);

    assert.deepEqual(snapshot(root), {
      ...before,
      [join('components', 'badge.json')]: 'badge again\n',
    });
  });

  it('should not remove a file the run did not capture, even one nothing captures any more', async () => {
    await store([{ dir: components, files: { 'badge.json': 'badge again\n' } }], false);

    assert.equal(existsSync(join(components, 'gone.json')), true);
    assert.equal(existsSync(join(components, 'nested', 'deep.json')), true);
  });

  it('should leave a directory it was not given alone, and make one it was', async () => {
    const recordings = join(root, 'recordings');
    await store(
      [
        { dir: components, files: { 'nested/new.json': 'new\n' } },
        { dir: recordings, files: { 'style/03-animation.cast': 'cast\n' } },
      ],
      false
    );

    assert.equal(
      readFileSync(join(sessions, '08-scroll.cast'), 'utf-8'),
      'a recording that depends on the clock\n'
    );
    assert.equal(readFileSync(join(components, 'nested', 'new.json'), 'utf-8'), 'new\n');
    assert.equal(readFileSync(join(recordings, 'style', '03-animation.cast'), 'utf-8'), 'cast\n');
  });

  it('should leave no staging directory beside a directory it wrote into', async () => {
    await store([{ dir: components, files: { 'badge.json': 'badge again\n' } }], false);

    assert.deepEqual(readdirSync(root).sort(), ['components', 'sessions']);
  });

  it('should still replace the whole directory for a whole kind, so that a gone one goes', async () => {
    await store([{ dir: components, files: { 'badge.json': 'badge again\n' } }], true);

    assert.deepEqual(snapshot(components), { 'badge.json': 'badge again\n' });
    assert.equal(
      readFileSync(join(sessions, '08-scroll.cast'), 'utf-8'),
      'a recording that depends on the clock\n'
    );
  });
});
