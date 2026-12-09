import {
  blocks,
  environment,
  GUIDES,
  misplaced,
  prepare,
  readGuide,
  root,
  run,
  steps,
  TEST_ENV,
  write,
} from './guides.ts';
import { tempDir } from './temp.ts';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * The guides in `packages/sigil/docs/`, read as the programs they claim to be.
 *
 * A guide's examples are the part of the documentation a reader copies, so they
 * are the part that has to be true -- and nothing else in the repository runs
 * them. The parser reference describes behaviour the suite already pins; a
 * guide shows a file and then what a terminal printed for it, and the only way
 * to know that pairing still holds is to write the file and run the command.
 *
 * So each guide is replayed in document order, over the app `sigil new` would
 * have scaffolded, in a directory of its own:
 *
 * - a `js` or `ts` block whose first line is `// <path>` is written to that
 *   path, replacing whatever an earlier block wrote there. oxfmt sorts the
 *   imports inside a markdown code block and a comment travels with the import
 *   under it, so write a block's imports in sorted order or the path comment
 *   moves -- and the block silently stops being a file. The skipped-line
 *   assertion does not notice that, since it collects `$` lines and not blocks;
 *   `should have every path comment on its block's first line` is what does;
 * - a `console` block is a transcript, and every `$` line in it that calls the
 *   app's bin is run from source, with the lines under it as the output it must
 *   print -- stdout, then stderr, since a transcript has no way to say which
 *   stream a line went to;
 * - a `$ npm run build` line builds the app, with the toolchain from source, and
 *   has to exit `0` and print the lines the transcript shows after its `...`.
 *   The table of files above them carries a size per file and is the part that
 *   changes with the runtime, so it is elided and the summary line is the claim:
 *   how many commands were built, and which files were written. A page that
 *   still said `dist/my-cli.mjs` alone after the build began writing
 *   `dist/extension.mjs` too (SIG-994) was found by a reviewer reading it;
 * - a `$ npm test` line runs the app's own vitest over every test file the
 *   guide has written so far, and has to pass, with the lines the transcript
 *   shows in its summary. This is what makes a guide about testing checkable at
 *   all: its examples are tests, and the only way to know a test on the page
 *   still passes is to run it.
 *
 * A `$` line that runs anything else -- `npx`, `npm run check`, the bundle in
 * `dist/` -- is left alone. Those need a network, a package manager or a build,
 * which is the `new.test.ts` reason for doing that half by hand, and the guides
 * show their output as illustration rather than as a claim this can check.
 *
 * The replay itself -- what a step is, the environment it runs in, the app it
 * runs over -- is `guides.ts`, which the website's transcript capture shares.
 *
 * What is deliberately *not* done is type-checking the blocks. Most of a guide
 * is fragments, and the complete files are already proved by running them;
 * what a type-check would add is the inferred `argv` types, which
 * `packages/sigil/test/` pins far more precisely than a guide could.
 *
 * Nor are a guide's links followed here. `packages/sigil/test/markdown-links.test.ts`
 * does that for every markdown file in the repository, the guides among them,
 * since a dead link is a property of the tree rather than of a guide and needs
 * no build to find.
 */

const require = createRequire(import.meta.url);

/**
 * The `$` lines each guide shows and nothing here can run, written down so that
 * one which silently stopped being runnable fails -- and so that a guide added
 * to `GUIDES` has to say what it expects to skip.
 */
const SKIPPED: Readonly<Record<string, readonly string[]>> = {
  'getting-started.md': [
    'npx @ttylabs/cli new my-cli --yes',
    'node dist/my-cli.mjs --help',
    'node dist/my-cli.mjs --version',
  ],
  'testing.md': [],
  'telemetry.md': [],
  'extensions.md': ['npm run check', 'node dist/my-cli.mjs stub hi'],
};

/**
 * How many `$ npm run build` lines each guide shows, written down so that a guide that
 * stopped showing its build, or whose build stopped being replayed, is a failure.
 */
const BUILDS: Readonly<Record<string, number>> = {
  'getting-started.md': 1,
  'testing.md': 0,
  'telemetry.md': 0,
  'extensions.md': 1,
};

/**
 * The guides that show no `$ npm test`, which every other one does. Named rather than
 * inferred, so that a guide which stopped showing its tests is a failure and one that
 * never did is a decision somebody made.
 */
const NO_TESTS: ReadonlySet<string> = new Set(['extensions.md']);

for (const guide of GUIDES) {
  const markdown = readGuide(guide.file);
  const { skipped, steps: all } = steps(guide, markdown);

  describe(`the examples in ${guide.file}`, () => {
    let dir: string;
    let applied = 0;

    beforeAll(() => {
      dir = tempDir('sigil-guides-');
      prepare(dir, guide);
    });

    it('should have found them', () => {
      // a format change that matched nothing would pass every case below
      expect(all.filter((step) => step.kind === 'write').length).toBeGreaterThan(2);
      expect(all.filter((step) => step.kind === 'run').length).toBeGreaterThan(5);
      if (NO_TESTS.has(guide.file)) {
        expect(all.filter((step) => step.kind === 'test')).toEqual([]);
      } else {
        expect(all.filter((step) => step.kind === 'test').length).toBeGreaterThan(0);
      }
      expect(all.filter((step) => step.kind === 'build').length).toBe(BUILDS[guide.file]);
      // and a `$` line that silently stopped being runnable is the same hole
      // from the other side, so what is skipped is written down
      expect(skipped).toEqual(SKIPPED[guide.file]);
    });

    it("should have every path comment on its block's first line", () => {
      expect(misplaced(guide, markdown)).toEqual([]);
    });

    /** Every file written before `index` in the guide, and no later one. */
    const upTo = (index: number): void => {
      // which also holds for a single case picked out with `-t`
      for (; applied < index; applied++) {
        const earlier = all[applied]!;
        if (earlier.kind === 'write') {
          write(dir, earlier);
        }
      }
    };

    all.forEach((step, index) => {
      if (step.kind === 'run') {
        it(`should print what it shows for \`$ ${step.typed}\``, async () => {
          upTo(index);
          const ran = await run(dir, step.argv, environment(all, step.env));
          expect(ran.output).toBe(step.expected);
        });
      } else if (step.kind === 'build') {
        it(`should print what it shows for \`$ ${step.typed}\``, async () => {
          upTo(index);
          const ran = await run(dir, step.argv, environment(all, TEST_ENV));

          // the whole output on failure, since it is what says what the build refused
          expect(ran.code, ran.output).toBe(0);
          // the lines the page shows, in the order it shows them: what they are
          // picked out of opens with a table of sizes. Whole lines rather than a
          // prefix, so that a summary naming one file where the build wrote two
          // is not the line the page shows
          const shown = ran.output.split('\n').filter((line) => step.expected.includes(line));
          expect(shown, ran.output).toEqual(step.expected);
          expect(step.expected.length).toBeGreaterThan(0);
        }, 120_000);
      } else if (step.kind === 'test') {
        it(`should pass the tests it shows for \`$ ${step.typed}\``, async () => {
          upTo(index);
          const ran = await run(dir, step.argv, environment(all, TEST_ENV));

          // the whole output on failure, since it is what says which test failed
          expect(ran.code, ran.output).toBe(0);
          // the summary lines the page shows, in the order it shows them; what
          // they are picked out of carries a start time and a duration
          const shown = ran.output.split('\n').filter((line) => step.expected.includes(line));
          expect(shown, ran.output).toEqual(step.expected);
          expect(step.expected.length).toBeGreaterThan(0);
        }, 120_000);
      }
    });
  });
}

/**
 * Every named import a guide makes from a workspace package, asked of the built
 * package -- the half of `demos.test.ts` that reads rather than runs, and the
 * only check the fragments get, since a fragment is not a program.
 */
describe('the imports in the guides', () => {
  for (const guide of GUIDES) {
    const markdown = readGuide(guide.file);

    it(`should be exported, in ${guide.file}`, async () => {
      let checked = 0;
      for (const { body } of blocks(markdown)) {
        // a static import, or one destructured out of a dynamic import, which
        // is how a guide loads an entry only on the path that needs it
        for (const match of body.matchAll(
          /(?:import|const)\s+\{([^}]*)\}\s*(?:from|=\s*await\s+import\()\s*'(@ttylabs\/[^']+)'/g
        )) {
          const module = (await import(pathToFileURL(require.resolve(match[2]!)).href)) as Record<
            string,
            unknown
          >;
          for (const part of match[1]!.split(',')) {
            const name = part.trim().split(/\s+as\s+/)[0]!;
            if (name) {
              expect(Object.hasOwn(module, name), `${match[2]} exports ${name}`).toBe(true);
              checked++;
            }
          }
        }
      }
      expect(checked).toBeGreaterThan(2);
    });

    it(`should import a component from its own subpath, not the barrel, in ${guide.file}`, () => {
      // the README recommends `@ttylabs/sigil/components/<file>`, since SIG-330,
      // and the website's component pages hold their examples to it -- a guide is
      // what a reader copies from just as much
      const barrel = blocks(markdown).filter(({ body }) =>
        /from\s*'@ttylabs\/sigil\/components'/.test(body)
      );
      expect(barrel.map(({ line }) => `${guide.file}:${line}`)).toEqual([]);
    });
  }
});

/**
 * A guide that is written over an example rather than over a scaffold.
 *
 * `full-screen-apps.md` cannot be replayed the way `getting-started.md` is:
 * its app is JSX, which Node will not run from source, and its transcripts open
 * a full screen that waits for keys. What it can be is an excerpt of an example
 * that `examples.test.ts` already builds, mounts, drives and quits -- so every
 * block of code in it is headed `// <path>` and has to appear in that example's
 * file of the same path. A block that drifts from the code fails here; code
 * that stops working fails there. A block with no heading fails too, because
 * the guide says every file it shows is an excerpt, and an unheaded one is a
 * file nothing checks. Only a `console` block is exempt, since a transcript of a
 * full screen is illustration rather than a file.
 *
 * `ts` and `tsx` are compared line for line rather than byte for byte, because
 * the formatter re-indents a fragment inside a code fence -- a `return (` lifted
 * out of a function body comes back at column zero -- and how far a quoted line
 * is indented is the formatter's to say rather than a difference in what the
 * code is. `json` is compared by value, with the heading taken off first, and
 * the rule is that a block may leave out a top-level key but never part of one:
 * it has to be a non-empty object, and every key it shows holds exactly what
 * the file's does, nested objects and all. So `compilerOptions` is quoted
 * whole and `extends` and `include`, which are about where the example sits in
 * this repository, can be left out. A plain subset was the first rule and it
 * let `{}`, or a block that dropped `jsxImportSource`, pass while the prose
 * above it said otherwise. The heading is a comment, so only a file that
 * allows one -- a `tsconfig.json` -- can be shown this way; a `jsonc` fence is
 * not used because the formatter adds trailing commas to one, which
 * `JSON.parse()` refuses and `@ttylabs/sigil` does not export its JSONC reader.
 */
const EXCERPTED: readonly { example: string; file: string }[] = [
  { example: 'hello', file: 'full-screen-apps.md' },
];

/** Text with each line's indentation taken off, which is what an excerpt is compared as. */
function unindented(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n');
}

/**
 * Whether `excerpt` quotes `source` whole but for top-level keys left out: a
 * non-empty object every key of which holds exactly the file's value.
 */
function quotes(excerpt: unknown, source: unknown): boolean {
  const isObject = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  return (
    isObject(excerpt) &&
    isObject(source) &&
    Object.keys(excerpt).length > 0 &&
    Object.entries(excerpt).every(
      ([key, value]) => Object.hasOwn(source, key) && isDeepStrictEqual(value, source[key])
    )
  );
}

describe('the guides that excerpt an example', () => {
  for (const { example, file } of EXCERPTED) {
    it(`should quote examples/${example} as it is, in ${file}`, () => {
      let checked = 0;
      for (const { body, info } of blocks(readGuide(file))) {
        if (info === 'console') {
          continue;
        }
        const path = /^\/\/ ([\w./-]+)\n/.exec(body)?.[1];
        expect(
          path,
          `${file} shows a ${info || 'plain'} block with no // <path> heading`
        ).toBeDefined();
        const source = readFileSync(join(root, 'examples', example, path!), 'utf-8');
        const excerpt = body.slice(body.indexOf('\n') + 1);
        if (info === 'ts' || info === 'tsx') {
          expect(
            unindented(source).includes(unindented(excerpt)),
            `${file} quotes ${path} as it no longer is`
          ).toBe(true);
        } else if (info === 'json') {
          expect(
            quotes(JSON.parse(excerpt), JSON.parse(source)),
            `${file} quotes ${path} other than whole, or as it no longer is`
          ).toBe(true);
        } else {
          throw new Error(
            `${file} quotes ${path} in a ${info || 'plain'} block, which nothing here compares`
          );
        }
        checked++;
      }
      // a fence or a heading that stopped matching would check nothing
      expect(checked).toBeGreaterThan(6);
    });
  }
});
