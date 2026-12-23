import { endClients, hello, McpClient } from './drive-client.ts';
import {
  blocks,
  environment,
  GUIDES,
  mismatch,
  misplaced,
  prepare,
  quotesLines,
  readGuide,
  root,
  run,
  steps,
  TEST_ENV,
  withoutManifestKeys,
  write,
} from './guides.ts';
import { IMPORT_BLOCK_HEADING } from './import-block.ts';
import { NESTED_VITEST_CACHE } from './own-suite.ts';
import { tempDir } from './temp.ts';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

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
 *   has to exit `0` and print the lines the transcript shows after its `...`,
 *   with nothing after them. The table of files above them carries a size per
 *   file and is the part that changes with the runtime, so it is elided and the
 *   summary line is the claim: how many commands were built, and which files
 *   were written. A page that still said `dist/my-cli.mjs` alone after the build
 *   began writing `dist/extension.mjs` too (SIG-994) was found by a reviewer
 *   reading it. The app has the compiler and the Node typings linked in, so the
 *   build type-checks it as the page says it does (SIG-1029);
 * - a `$ npm run check` line is `sigil check`, and has to print what the page
 *   shows, whole, over the app with the keys the guide names left out of its
 *   manifest;
 * - a `$ node dist/my-cli.mjs` line runs the bundle the build wrote, and has to
 *   print what the page shows, whole;
 * - a `$ npx sigil reference --skill` line writes the app's agent skill, and an `md`
 *   block with `title="<path>"` has to quote whole lines of what it wrote, each on its
 *   own, since a page may show rows that are not next to each other;
 * - a `$ npm test` line runs the app's own vitest over every test file the
 *   guide has written so far, and has to pass, with the lines the transcript
 *   shows in its summary. This is what makes a guide about testing checkable at
 *   all: its examples are tests, and the only way to know a test on the page
 *   still passes is to run it.
 *
 * What a transcript leaves out it says with `...`, and only there: see
 * `mismatch()`. A line that moved, or one the page does not show where it says the
 * output ends, is a failure.
 *
 * A `$` line that runs anything else -- another `npx`, or one a guide marks as an
 * illustration -- is left alone. Those need a network or a package manager,
 * which is the `new.test.ts` reason for doing that half by hand, or name a
 * path on the reader's machine, and the guides show their output as
 * illustration rather than as a claim this can check.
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
  'getting-started.md': ['npm create @ttylabs/sigil@latest my-cli -- --yes'],
  'testing.md': [],
  'telemetry.md': [],
  'extensions.md': ['node dist/my-cli.mjs stub hi'],
  'agent-friendly.md': [],
};

/**
 * How many `$ my-cli` lines a guide shows, where it is too few for the floor every other
 * guide is held to, so that one which stopped being replayed still fails.
 */
const FEW_RUNS: Readonly<Record<string, number>> = { 'agent-friendly.md': 5 };

/**
 * How many `$ npx sigil reference --skill` lines each guide shows, and how many files it
 * quotes lines of.
 */
const REFERENCES: Readonly<Record<string, number>> = { 'agent-friendly.md': 1 };
const QUOTES: Readonly<Record<string, number>> = { 'agent-friendly.md': 1 };

/**
 * How many `$ npm run check` and `$ node dist/…` lines each guide shows, written down so
 * that a guide whose lines stopped being replayed -- or stopped being shown -- is a failure.
 */
const CHECKS: Readonly<Record<string, number>> = {
  'getting-started.md': 0,
  'testing.md': 0,
  'telemetry.md': 0,
  'extensions.md': 1,
  'agent-friendly.md': 0,
};
const BINS: Readonly<Record<string, number>> = {
  'getting-started.md': 2,
  'testing.md': 0,
  'telemetry.md': 0,
  'extensions.md': 0,
  'agent-friendly.md': 0,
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
  'agent-friendly.md': 0,
};

/**
 * The guides that show no `$ npm test`, which every other one does. Named rather than
 * inferred, so that a guide which stopped showing its tests is a failure and one that
 * never did is a decision somebody made.
 */
const NO_TESTS: ReadonlySet<string> = new Set(['agent-friendly.md', 'extensions.md']);

/**
 * What a case, and the hook that installs the app, are given, where vitest's default is
 * 10 s. A guide's `$ my-cli ...` step starts a node process, and `prepare()` copies the
 * installed runtime, several hundred files, into a fresh directory: both are well under a second
 * on an idle runner, and the hook outran its 10 s limit on the node 26 Windows job
 * under load (SIG-1088), passing on the rerun. It is the 120 s the build, bin, check and
 * test steps below already carry one by one, so the plain steps and the hook stop being
 * the ones left on the default.
 */
const SPAWNED_CASE = 120_000;

for (const guide of GUIDES) {
  const markdown = readGuide(guide.file);
  const { skipped, steps: all } = steps(guide, markdown);

  describe(`the examples in ${guide.file}`, { timeout: SPAWNED_CASE }, () => {
    let dir: string;
    let applied = 0;

    // a `describe` option does not reach a hook, which keeps `hookTimeout`
    beforeAll(() => {
      dir = tempDir('sigil-guides-');
      prepare(dir, guide);
    }, SPAWNED_CASE);

    it('should have found them', () => {
      // a format change that matched nothing would pass every case below
      expect(all.filter((step) => step.kind === 'write').length).toBeGreaterThan(2);
      const runs = all.filter((step) => step.kind === 'run').length;
      const few = FEW_RUNS[guide.file];
      if (few === undefined) {
        expect(runs).toBeGreaterThan(5);
      } else {
        expect(runs).toBe(few);
      }
      if (NO_TESTS.has(guide.file)) {
        expect(all.filter((step) => step.kind === 'test')).toEqual([]);
      } else {
        expect(all.filter((step) => step.kind === 'test').length).toBeGreaterThan(0);
      }
      expect(all.filter((step) => step.kind === 'build').length).toBe(BUILDS[guide.file]);
      expect(all.filter((step) => step.kind === 'check').length).toBe(CHECKS[guide.file]);
      expect(all.filter((step) => step.kind === 'bin').length).toBe(BINS[guide.file]);
      expect(all.filter((step) => step.kind === 'reference').length).toBe(
        REFERENCES[guide.file] ?? 0
      );
      expect(all.filter((step) => step.kind === 'quote').length).toBe(QUOTES[guide.file] ?? 0);
      // and an exit code declared for a line the guide no longer runs is held to nothing
      const typed = new Set(all.flatMap((step) => (step.kind === 'run' ? [step.typed] : [])));
      expect(Object.keys(guide.exits ?? {}).filter((line) => !typed.has(line))).toEqual([]);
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
          if (guide.exits) {
            expect(ran.code, ran.output).toBe(guide.exits[step.typed] ?? 0);
          }
        });
      } else if (step.kind === 'quote') {
        it(`should quote ${step.path} as it is written`, () => {
          upTo(index);
          // the file is what an earlier step's toolchain wrote, so this case cannot be
          // picked out alone with `-t`
          expect(existsSync(join(dir, step.path)), `${step.path} was not written`).toBe(true);
          const source = readFileSync(join(dir, step.path), 'utf-8').replace(/\r\n/g, '\n');
          // line by line, since a page shows rows of a table that are not next to each
          // other in it
          for (const line of step.body.replace(/\n$/, '').split('\n')) {
            expect(quotesLines(source, line), `${step.path} has no line ${line}`).toBe(true);
          }
        });
      } else if (step.kind === 'reference') {
        it(`should print what it shows for \`$ ${step.typed}\``, async () => {
          upTo(index);
          const ran = await run(dir, step.argv, environment(all, TEST_ENV));
          expect(ran.code, ran.output).toBe(0);
          expect(ran.output).toBe(step.expected);
        }, 120_000);
      } else if (step.kind === 'build') {
        it(`should print what it shows for \`$ ${step.typed}\``, async () => {
          upTo(index);
          const ran = await run(dir, step.argv, environment(all, TEST_ENV));

          // the whole output on failure, since it is what says what the build refused
          expect(ran.code, ran.output).toBe(0);
          // the page says the build type-checks, and a build that could not find a
          // compiler says it did not instead of failing
          expect(ran.output).not.toContain('Not type-checked');
          // the lines the page shows, in the order it shows them, and the last of
          // them last: what they follow is a table of sizes. Whole lines rather than
          // a prefix, so that a summary naming one file where the build wrote two is
          // not the line the page shows
          expect(mismatch(ran.output, step.expected, { end: true }), ran.output).toBeUndefined();
        }, 120_000);
      } else if (step.kind === 'bin') {
        it(`should print what it shows for \`$ ${step.typed}\``, async () => {
          upTo(index);
          // the bundle is what an earlier step built, and a case picked out with `-t`
          // has not run it
          if (!existsSync(join(dir, step.argv[0]!))) {
            const build = all.slice(0, index).findLast((earlier) => earlier.kind === 'build');
            expect(build, 'no build before it, so there is no bundle to run').toBeDefined();
            const built = await run(dir, build!.argv, environment(all, TEST_ENV));
            expect(built.code, built.output).toBe(0);
          }
          const ran = await run(dir, step.argv, environment(all, step.env));
          expect(ran.code, ran.output).toBe(0);
          expect(ran.output).toBe(step.expected);
        }, 120_000);
      } else if (step.kind === 'check') {
        it(`should print what it shows for \`$ ${step.typed}\``, async () => {
          upTo(index);
          const ran = await withoutManifestKeys(dir, guide.checkWithout ?? [], () =>
            run(dir, step.argv, environment(all, TEST_ENV))
          );
          // a warning is not a failure, so what it printed is not all of the claim
          expect(ran.code, ran.output).toBe(0);
          expect(ran.output).toBe(step.expected);
        }, 120_000);
      } else if (step.kind === 'test') {
        it(`should pass the tests it shows for \`$ ${step.typed}\``, async () => {
          upTo(index);
          // the cache stays in this temp app. Without the variable, vitest writes it at
          // the workspace root above `TMPDIR` (SIG-1179).
          const ran = await run(
            dir,
            step.argv,
            environment(all, { ...TEST_ENV, ...NESTED_VITEST_CACHE })
          );

          // the whole output on failure, since it is what says which test failed
          expect(ran.code, ran.output).toBe(0);
          // the summary lines the page shows, in the order it shows them; they are
          // followed by a start time and a duration, which the page leaves out
          expect(mismatch(ran.output, step.expected, { end: false }), ran.output).toBeUndefined();
        }, 120_000);
      }
    });
  });
}

/** A tool call in a session transcript: the tool, spaces, and its arguments as JSON. */
const CALL = /^(app_[a-z]+) +(\{.*\})$/;

/** How long a wait in the session is given: the app's first screen waits for node to start. */
const BOOT = 30_000;

/** What the lines under a call are indented by: the column its arguments start in. */
const ANSWER = ' '.repeat(13);

/**
 * The `sigil mcp` session `agent-friendly.md` shows, run against `examples/hello` as
 * the page says it was: the calls are sent as written to the server, and what the page
 * shows under each has to be what it answered. The one thing that differs on every
 * machine is the program's pid, which is read as the page's.
 *
 * Not on Windows, where ConPTY redraws the screen itself and where the cursor was last
 * is its to say; `drive.test.ts` covers the server there.
 */
describe.skipIf(process.platform === 'win32')('the session in agent-friendly.md', () => {
  afterEach(endClients);

  it('should answer what the page shows', async () => {
    const sessions = blocks(readGuide('agent-friendly.md')).filter(
      ({ body, info }) => info === 'text' && body.startsWith('app_')
    );
    expect(sessions).toHaveLength(1);

    const calls: { args: Record<string, unknown>; name: string; shown: string[] }[] = [];
    for (const line of sessions[0]!.body.replace(/\n$/, '').split('\n')) {
      const call = CALL.exec(line);
      if (call) {
        calls.push({ args: JSON.parse(call[2]!), name: call[1]!, shown: [] });
      } else {
        // a line that is neither a call nor under one is a line nothing checks
        expect(line.startsWith(ANSWER), line).toBe(true);
        calls.at(-1)!.shown.push(line.slice(ANSWER.length));
      }
    }
    expect(calls.map((call) => call.name)).toEqual([
      'app_start',
      'app_wait',
      'app_wait',
      'app_keys',
    ]);

    expect(existsSync(hello), `${hello} is not built; run pnpm build`).toBe(true);
    const client = new McpClient([], {}, dirname(dirname(hello)));
    await client.initialize();

    for (const { args, name, shown } of calls) {
      // the page's `node` is the one running this, and a wait is given as long as a
      // loaded machine takes to start it, which `drive.test.ts` gives it too
      const sent = {
        ...args,
        ...(args.command === 'node' ? { command: process.execPath } : {}),
        ...(name === 'app_wait' ? { timeout_ms: BOOT } : {}),
      };
      let answer = await client.text(name, sent);
      if (name === 'app_keys') {
        // the keys' answer waits for quiet, which a loaded machine can give it before
        // the app has drawn: wait for what the page shows, then read the screen
        const keys = answer.replace(/\r\n/g, '\n').split('\n');
        const status = shown.find((line) => line.includes('presses'))!;
        await client.text('app_wait', {
          session: args.session,
          text: status.replace(/│/g, '').trim(),
          timeout_ms: BOOT,
        });
        answer = await client.text('app_screen', { session: args.session });
        // and what the keys themselves answered is a screen in the shape the page shows,
        // whichever frame it caught: the box's top edge first, as many lines as the screen
        // read after it, and a status line of the same size and state
        const screen = answer.replace(/\r\n/g, '\n').split('\n');
        const fields = (line: string) => [line.split(' | ')[0], line.split(' | ').at(-1)];
        expect(keys[0], 'the app_keys answer').toBe(shown[0]);
        expect(keys, 'the app_keys answer').toHaveLength(screen.length);
        expect(fields(keys.at(-1)!), 'the app_keys answer').toEqual(fields(shown.at(-1)!));
      }
      if (shown.length > 0) {
        const read = answer.replace(process.execPath, 'node').replace(/\(pid \d+\)/, '(pid 4121)');
        expect(mismatch(read, shown, { end: true }), read).toBeUndefined();
      }
    }
  }, 120_000);
});

/**
 * What a transcript's `...` says, and what it does not: `mismatch()` is what stops a page
 * showing a summary where the build no longer prints one.
 */
describe('a transcript comparison', () => {
  const output = ['table', '  dist/a.mjs  1 kB', 'a (src/index.ts): 1 command'].join('\n');

  it('should accept the lines a transcript shows after what it leaves out', () => {
    expect(mismatch(output, ['...', 'a (src/index.ts): 1 command'], { end: true })).toBeUndefined();
  });

  it('should refuse a summary that is no longer the last line', () => {
    expect(
      mismatch(
        `${output}\nNot type-checked: no typescript`,
        ['...', 'a (src/index.ts): 1 command'],
        {
          end: true,
        }
      )
    ).toBe('a (src/index.ts): 1 command');
  });

  it('should accept a trailing line the transcript says it leaves out', () => {
    expect(
      mismatch(`${output}\nStart at  00:00`, ['...', 'a (src/index.ts): 1 command', '...'], {
        end: true,
      })
    ).toBeUndefined();
    expect(
      mismatch(`${output}\nStart at  00:00`, ['...', 'a (src/index.ts): 1 command'], {
        end: false,
      })
    ).toBeUndefined();
  });

  it('should refuse a line between two the transcript shows one after the other', () => {
    const shown = ['Test Files  1 passed (1)', '      Tests  2 passed (2)'];
    const between = [
      'Test Files  1 passed (1)',
      '   Snapshots  1 written',
      '      Tests  2 passed (2)',
    ];
    expect(mismatch(shown.join('\n'), shown, { end: true })).toBeUndefined();
    expect(mismatch(between.join('\n'), shown, { end: true })).toBe('Test Files  1 passed (1)');
  });

  it('should keep the blocks a transcript separates with what it leaves out in order', () => {
    expect(mismatch('a\nb\nc\nd', ['a', '...', 'd'], { end: true })).toBeUndefined();
    expect(mismatch('a\nb\nc\nd', ['...', 'c', '...', 'b', '...'], { end: true })).toBe('b');
  });

  it('should refuse a transcript that shows no line', () => {
    expect(mismatch('anything', [], { end: true })).toBeDefined();
    expect(mismatch('anything', ['...', ''], { end: true })).toBeDefined();
  });

  it('should refuse a transcript that starts where the output does not', () => {
    expect(mismatch('x\na', ['a'], { end: true })).toBe('a');
  });
});

/**
 * The app the guides are replayed over has the compiler, and so the build says what it
 * found: a build that could not find one printed a note and went on, which is what a page
 * saying the build type-checks was never held to (SIG-1029).
 */
describe('the build the guides are replayed over', () => {
  it('should type-check the app', async () => {
    const dir = tempDir('sigil-guides-typecheck-');
    prepare(dir, GUIDES[0]!);
    write(dir, {
      body: "export const total: number = 'not a number';\n",
      kind: 'write',
      path: 'src/broken.ts',
    });
    const ran = await run(
      dir,
      [join(root, 'packages/cli/src/sigil.ts'), 'build'],
      environment([], TEST_ENV)
    );
    expect(ran.code, ran.output).toBe(1);
    expect(ran.output).toContain('src/broken.ts');
    expect(ran.output).toContain('TS2322');
  }, 120_000);
});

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
        // the canonical import block is the guide's own, held by `import-block.test.ts`
        if (body.startsWith(`${IMPORT_BLOCK_HEADING}\n`)) {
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
          expect(quotesLines(source, excerpt), `${file} quotes ${path} as it no longer is`).toBe(
            true
          );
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
