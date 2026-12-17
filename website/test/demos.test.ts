import { demoEntry, demos, demosIn } from '../src/lib/demo-data.ts';
import {
  demoHref,
  demoName,
  demoRepoPath,
  demoTitle,
  FOLDERS,
  isDemoPath,
  needsTerminal,
  plainSentence,
  parseHeader,
  runCommand,
} from '../src/lib/demos.ts';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const DEMOS = join(import.meta.dirname, '../../demos');

/** What a page is made of, from the words of a header comment. */
describe('a demo header', () => {
  it('should take the first paragraph for the sentence, and keep what it lists to type', () => {
    const header = parseHeader(`
import { x } from '@ttylabs/sigil';

/**
 * A table of three columns,
 * drawn in place.
 *
 * It wraps at the width of the terminal.
 *
 *   node demos/components/03-table.js
 *   FORCE_COLOR=1 node demos/components/03-table.js  <- with colour
 */
`);

    assert.equal(header.sentence, 'A table of three columns, drawn in place.');
    assert.equal(header.prose, 'It wraps at the width of the terminal.');
    assert.deepEqual(header.commands, [
      'node demos/components/03-table.js',
      'FORCE_COLOR=1 node demos/components/03-table.js  <- with colour',
    ]);
  });

  it('should read as commands a line with a quoted or an empty variable, and one that is not node', () => {
    const header = parseHeader(`/**
 * It runs.
 *
 *   EDITOR='code --wait' node demos/a/b.js
 *   PORT= node demos/a/b.js   # an empty variable is unset
 *   claude mcp add ops -- node "$PWD/demos/a/b.js" mcp
 */`);

    assert.equal(header.prose, '');
    assert.equal(header.commands.length, 3);
  });

  it('should be read from a header that follows the imports', () => {
    assert.equal(
      parseHeader("import 'x';\n/** It does a thing. */\n").sentence,
      'It does a thing.'
    );
  });

  it('should refuse a file with no header, naming what to write', () => {
    assert.throws(() => parseHeader("console.log('hi');\n"), /no header comment/u);
  });

  it('should refuse a header that says nothing', () => {
    assert.throws(() => parseHeader('/**\n *\n */\n'), /says nothing/u);
  });

  it('should name the demos that need a terminal by the line they print without one', () => {
    assert.equal(needsTerminal('element/04-mouse needs a terminal'), true);
    assert.equal(
      needsTerminal('Cannot prompt for "Name" because the input is not a terminal'),
      true
    );
    assert.equal(
      needsTerminal('Cannot run an app because stdin or the output is not a terminal: it needs'),
      true
    );
    // a demo that reports the fact is not one that refuses over it
    assert.equal(
      needsTerminal('Nothing was probed: stdin is not a terminal, so nobody would answer'),
      false
    );
    assert.equal(needsTerminal('a table of three columns'), false);
  });

  it('should address a demo by its folder and its name, without the number', () => {
    assert.equal(demoName('04-prompts.js'), '04-prompts');
    assert.equal(demoTitle('04-prompts'), 'prompts');
    assert.equal(demoHref('components', '04-prompts'), '/examples/components/04-prompts');
    assert.equal(demoRepoPath('components', '04-prompts'), 'demos/components/04-prompts.js');
    assert.equal(runCommand('components', '04-prompts'), 'node demos/components/04-prompts.js');
  });
});

/** The pages against the files they are made of. */
describe('the demos on the Examples pages', () => {
  it('should have a section for every directory of demos and none for a directory without', () => {
    const directories = readdirSync(DEMOS, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
      .filter((entry) => readdirSync(join(DEMOS, entry.name)).some((file) => file.endsWith('.js')))
      .map((entry) => entry.name);

    assert.deepEqual(
      FOLDERS.map((folder) => folder.slug).toSorted(),
      directories.toSorted(),
      'a directory of demos is a section: add it to FOLDERS in src/lib/demos.ts, in the order it belongs'
    );
  });

  it('should list every demo file, and the command modules a demo loads are not demos', () => {
    const files = FOLDERS.flatMap((folder) =>
      readdirSync(join(DEMOS, folder.slug))
        .filter((file) => file.endsWith('.js'))
        .map((file) => `${folder.slug}/${demoName(file)}`)
    );

    assert.deepEqual(
      demos()
        .map((demo) => `${demo.folder}/${demo.name}`)
        .toSorted(),
      files.toSorted()
    );
  });

  it('should say what each one is in a sentence of its own', () => {
    const seen = new Map<string, string>();
    for (const demo of demos()) {
      const at = `${demo.folder}/${demo.name}`;
      assert.match(demo.sentence, /[.!?:)]$/u, `${at}: the header's first paragraph is a sentence`);
      assert.ok(demo.commands.length > 0, `${at}: its header lists how to run it`);
      assert.ok(
        demo.commands.some((command) => command.includes(`${demo.folder}/${demo.name}.js`)),
        `${at}: the command it lists runs it`
      );
      assert.equal(
        seen.get(demo.sentence),
        undefined,
        `${at} says what ${seen.get(demo.sentence)} says`
      );
      seen.set(demo.sentence, at);
    }
  });

  it('should keep a folder in the order its files are numbered', () => {
    for (const folder of FOLDERS) {
      const names = demosIn(folder.slug).map((demo) => demo.name);
      assert.deepEqual(names, names.toSorted(), folder.slug);
    }
    assert.equal(demoEntry('components', '04-prompts')?.folder, 'components');
    assert.equal(demoEntry('components', 'nope'), undefined);
  });
});

describe('which files are demos', () => {
  it('should be a js file directly in a folder, and not what a demo loads from beside it', () => {
    assert.equal(isDemoPath('demos/parser/01-hello.js'), true);
    assert.equal(isDemoPath('demos/parser/commands/build.js'), false);
    assert.equal(isDemoPath('demos/extensions/greeter/index.js'), false);
    assert.equal(isDemoPath('demos/README.md'), false);
  });
});

describe('a sentence for a description', () => {
  it('should lose the backticks the header wrote it with', () => {
    assert.equal(
      plainSentence('The mouse: `:hover` from a hit test.'),
      'The mouse: :hover from a hit test.'
    );
  });
});

describe('a header paragraph that is aligned', () => {
  it('should be a code block, which Markdown would otherwise run into one line', () => {
    const header = parseHeader(`/**
 * Dispatch.
 *
 * What it prints:
 *
 *   re-routing     a -> b
 *   executing      b
 */`);

    assert.equal(
      header.prose,
      'What it prints:\n\n```\nre-routing     a -> b\nexecuting      b\n```'
    );
  });
});
