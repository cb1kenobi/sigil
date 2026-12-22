import { demos, root } from './demos.ts';
import { blocks, quotesLines, readGuide } from './guides.ts';
import { run } from './spawned.ts';
import { tempDir } from './temp.ts';
import { runApp } from '@ttylabs/sigil/app';
import type { Element } from '@ttylabs/sigil/element';
import { createTestTerminal, ctrl, frame, KEYS } from '@ttylabs/sigil/testing';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The task guides in `packages/sigil/docs/`, and the demos under `demos/guides/` that
 * are their code (SIG-1273).
 *
 * A guide for a task is the part of the documentation a reader copies from, and a
 * snippet nobody runs is the first part to go stale -- the skill's section on async
 * state said there was no such primitive while `createResource()` was already
 * published. So each guide's code is a demo, and what keeps the two one thing is in
 * three halves, none of which is in `guides.test.ts` because that file replays a
 * scaffolded app and these are not one:
 *
 * - `demos.test.ts` runs every demo, so each one still starts and exits the way it
 *   says. The three that are full-screen are on its list of demos that refuse
 *   without a terminal;
 * - a guide's code blocks are excerpts, headed with the demo they are from, and
 *   have to appear in it line for line. A block that drifts from the demo fails
 *   here, and so does a `console` transcript whose output is no longer what the
 *   demo prints;
 * - and this file drives the demos, which is what says they do what the guide says
 *   they do. The screens are mounted on a test terminal, the way
 *   `@ttylabs/sigil/testing` mounts any, and the commands are run as the processes
 *   they are, since each starts its own tour when it is imported.
 */

/** The guides, in the order a reader meets them, and the demo each is written over. */
const GUIDES: readonly { demo: string; file: string }[] = [
  { demo: '01-list-detail.js', file: 'list-and-detail.md' },
  { demo: '02-form-saves.js', file: 'form-that-saves.md' },
  { demo: '03-load-data.js', file: 'load-data.md' },
  { demo: '04-prompt-progress.js', file: 'prompt-and-progress.md' },
  { demo: '05-settings.js', file: 'settings-file.md' },
  { demo: '06-confirm.js', file: 'confirm-destructive.md' },
  { demo: '07-test-a-screen.js', file: 'test-a-screen.md' },
  { demo: '08-update-check.js', file: 'update-check.md' },
];

const GUIDES_DIR = join(demos, 'guides');

describe('the task guides', () => {
  it('should read an excerpt as whole lines, not as the end of one', () => {
    const source = 'export const MODULES = [\n  { name: "a" },\n];\n';

    expect(quotesLines(source, 'export const MODULES = [\n{ name: "a" },\n')).toBe(true);
    // the line the guide dropped `export` from is only the end of the demo's line
    expect(quotesLines(source, 'const MODULES = [\n  { name: "a" },\n')).toBe(false);
    // and the last line has to end where the demo's does
    expect(quotesLines(source, 'export const MODULES = [\n  { name: "a')).toBe(false);
  });

  it('should be one for every demo under demos/guides, and nothing else', () => {
    expect(
      readdirSync(GUIDES_DIR)
        .filter((name) => name.endsWith('.js'))
        .toSorted()
    ).toEqual(GUIDES.map(({ demo }) => demo).toSorted());
  });

  for (const { demo, file } of GUIDES) {
    describe(file, () => {
      const markdown = readGuide(file);

      it('should quote its own demo', () => {
        const headed = blocks(markdown).filter(({ body }) =>
          body.startsWith(`// demos/guides/${demo}\n`)
        );
        // a heading that stopped matching would check nothing below
        expect(headed.length).toBeGreaterThan(0);
      });

      it('should quote every demo it shows as the demo is', () => {
        let checked = 0;
        for (const { body, info, line } of blocks(markdown)) {
          if (info === 'console') {
            continue;
          }
          const path = /^\/\/ (demos\/guides\/[\w.-]+)\n/.exec(body)?.[1];
          expect(
            path,
            `${file}:${line} is a ${info || 'plain'} block with no // demos/guides/<file> heading`
          ).toBeDefined();
          const source = join(root, path!);
          expect(existsSync(source), `${file}:${line} quotes ${path}, which is not there`).toBe(
            true
          );
          const excerpt = body.slice(body.indexOf('\n') + 1);
          expect(excerpt.trim(), `${file}:${line} quotes ${path} and shows none of it`).not.toBe(
            ''
          );
          expect(
            quotesLines(readFileSync(source, 'utf-8'), excerpt),
            `${file}:${line} quotes ${path} as it no longer is`
          ).toBe(true);
          checked++;
        }
        expect(checked).toBeGreaterThan(0);
      });

      // a transcript is what the demo prints, stdout and then stderr as `guides.test.ts` reads
      // one, since a transcript cannot say which stream a line went to
      const consoles = blocks(markdown).filter(({ info }) => info === 'console');
      for (const { body, line } of consoles) {
        const steps: { argv: string[]; expected: string[] }[] = [];
        for (const row of body.replace(/\n$/, '').split('\n')) {
          const typed = /^\$ node (demos\/guides\/\S+)(.*)$/.exec(row);
          if (typed) {
            steps.push({
              argv: [typed[1]!, ...typed[2]!.trim().split(/\s+/).filter(Boolean)],
              expected: [],
            });
          } else {
            expect(steps.length, `${file}:${line} shows output before a command`).toBeGreaterThan(
              0
            );
            steps.at(-1)!.expected.push(row);
          }
        }

        for (const step of steps) {
          it(`should print what it shows for \`$ node ${step.argv.join(' ')}\`, at line ${line}`, async () => {
            const dir = tempDir('sigil-task-guides-');
            const ran = await run(join(root, step.argv[0]!), root, step.argv.slice(1), {
              // the one demo that writes a file is told where
              TOOL_CONFIG: join(dir, 'config.json'),
            });
            const printed = `${ran.stdout}${ran.stderr}`.replace(/\r\n/g, '\n').trimEnd();
            expect(printed).toBe(step.expected.join('\n').trimEnd());
          });
        }
      }
    });
  }
});

/** What a demo that is a screen exports. */
interface Screen {
  App: () => Element;
  stylesheet: string;
}

/**
 * A demo's exports, imported as a module: the three screens export what a test mounts and
 * start themselves only when node was told to run the file, so importing one draws nothing.
 * Imported by URL, so the type-check does not read an untyped `.js` file.
 */
async function load<T>(demo: string): Promise<T> {
  return (await import(pathToFileURL(join(GUIDES_DIR, demo)).href)) as T;
}

/** Lets what a write woke run: an effect runs on the microtask after the write that wakes it. */
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('the list and detail pane', () => {
  it('should show the detail of the row the cursor is on, and give the terminal back on q', async () => {
    const { App, stylesheet } = await load<Screen>('01-list-detail.js');
    const term = createTestTerminal({ columns: 50, rows: 7 });
    const app = runApp(App, { detect: false, sheets: [stylesheet], terminal: term.terminal });

    await frame(app);
    // the list has the focus from the first frame, so the first key is already the list's
    expect(term.viewport[1]).toMatch(/^│[❯>] parser +parser/);

    await term.press(KEYS.down);
    await frame(app);
    expect(term.viewport[1]).toMatch(/^│ {2}parser/);
    expect(term.viewport[2]).toMatch(/^│[❯>] canvas +A grid of cells/);

    await term.press(KEYS.down, KEYS.down);
    await frame(app);
    // the cursor stops at the last row, and the detail pane stays with it
    expect(term.viewport[3]).toMatch(/^│[❯>] layout/);
    expect(term.viewport.join('\n')).toContain('Flexbox, over whole cells.');

    await term.press('q');
    expect(await app.exited).toBe(0);
    expect(term.screen.alternate).toBe(false);
  });
});

describe('the form that saves', () => {
  it('should say what is wrong once a field is left, and save once the form is valid', async () => {
    const { App, stylesheet } = await load<Screen>('02-form-saves.js');
    const term = createTestTerminal({ columns: 44, rows: 16 });
    const app = runApp(App, { detect: false, sheets: [stylesheet], terminal: term.terminal });
    const screen = (): string => term.viewport.join('\n');

    await frame(app);
    // the name field has the focus from the first frame, and nothing is said while it is untouched
    expect(screen()).not.toContain('Enter a name');
    // leaving it empty is what says it is wrong
    await term.press(KEYS.tab);
    await frame(app);
    expect(screen()).toContain('Enter a name');

    // Arriving at a field says nothing about it, so the email is still quiet.
    expect(screen()).not.toContain('Use name@example.com');

    // A frame after every key that moves the focus: what an effect saw is what the focus was when
    // it ran, and a frame timer that fires between two keys of one `press()` runs it at that
    // point (SIG-1362), so a test that presses several and asserts at the end reads a screen
    // that depends on how long the machine took.
    //
    // Going back to the name leaves the email, and leaving is what says it is wrong.
    await term.press(KEYS.shiftTab);
    await frame(app);
    expect(screen()).toContain('Use name@example.com');
    await term.press('Al');
    await frame(app);
    // and the message goes as the value is fixed
    expect(screen()).not.toContain('Enter a name');

    // Once shown, an error follows every key, so a value still wrong still says so
    await term.press(KEYS.tab);
    await frame(app);
    await term.press('x');
    await frame(app);
    // the row the letter is on, since an `x` is also in `example`
    expect(term.viewport).toContainEqual(expect.stringMatching(/^\S x +\S$/));
    expect(screen()).toContain('Use name@example.com');

    // Enter on a form that is not valid is a save the form refuses, and says why everywhere
    await term.press(KEYS.enter);
    await frame(app);
    expect(screen()).toContain('Use name@example.com');
    expect(screen()).not.toContain('Saved');

    await term.press('@b.co');
    await frame(app);
    expect(screen()).not.toContain('Use name@example.com');
    await term.press(KEYS.enter);
    await frame(app);
    expect(screen()).toContain('Saved {"email":"x@b.co","name":"Al"}');

    // a text field takes the letter q, so the way out of a form is Ctrl-C, which is 130
    await term.press(ctrl('c'));
    expect(await app.exited).toBe(130);
    expect(term.screen.alternate).toBe(false);
  });

  it('should say nothing about a field that is typed in and not left', async () => {
    const { App, stylesheet } = await load<Screen>('02-form-saves.js');
    const term = createTestTerminal({ columns: 44, rows: 16 });
    const app = runApp(App, { detect: false, sheets: [stylesheet], terminal: term.terminal });
    const screen = (): string => term.viewport.join('\n');

    await frame(app);
    await term.press('Al');
    await frame(app);
    // the name was left with something in it, so there is nothing to say about it
    await term.press(KEYS.tab);
    await frame(app);
    // and the email is being typed in, which is not leaving it: a half-written address is not an error yet
    await term.press('x');
    await frame(app);
    // the row the letter is on, since an `x` is also in `example`
    expect(term.viewport).toContainEqual(expect.stringMatching(/^\S x +\S$/));
    expect(screen()).not.toContain('Use name@example.com');
    expect(screen()).not.toContain('Enter a name');

    await term.press(ctrl('c'));
    await app.exited;
  });

  it('should say every error at once when a save is tried over an empty form', async () => {
    const { App, stylesheet } = await load<Screen>('02-form-saves.js');
    const term = createTestTerminal({ columns: 44, rows: 16 });
    const app = runApp(App, { detect: false, sheets: [stylesheet], terminal: term.terminal });

    await frame(app);
    await term.press(KEYS.enter);
    await frame(app);
    const screen = term.viewport.join('\n');
    expect(screen).toContain('Enter a name');
    expect(screen).toContain('Use name@example.com');

    await term.press(ctrl('c'));
    await app.exited;
  });
});

describe('the table that loads', () => {
  /** A loader the test settles by hand, so a frame can be read at each stage of a load. */
  function controlled() {
    const asked: { reject: (reason: Error) => void; resolve: (rows: unknown[]) => void }[] = [];
    const load = () =>
      new Promise<unknown[]>((resolve, reject) => {
        asked.push({ reject, resolve });
      });
    return { asked, load };
  }

  const rows = [
    { name: 'parser', version: '2.0.0' },
    { name: 'canvas', version: '2.1.0' },
  ];

  it('should draw a spinner, then the rows, then the error, and recover on a refresh', async () => {
    const { createApp, stylesheet } = await load<
      Screen & { createApp: (load: (signal: AbortSignal) => Promise<unknown[]>) => () => Element }
    >('03-load-data.js');
    const loader = controlled();
    const term = createTestTerminal({ columns: 50, rows: 10 });
    const app = runApp(createApp(loader.load), {
      detect: false,
      sheets: [stylesheet],
      terminal: term.terminal,
    });
    const screen = (): string => term.viewport.join('\n');

    await frame(app);
    // nothing has answered, so the spinner is what is drawn
    expect(loader.asked).toHaveLength(1);
    expect(screen()).toContain('Loading packages');
    expect(screen()).not.toContain('parser');

    loader.asked[0]!.resolve(rows);
    await settled();
    await frame(app);
    expect(screen()).toContain('parser');
    expect(screen()).toContain('2.1.0');
    expect(screen()).not.toContain('Loading packages');
    expect(screen()).toContain('r refreshes, q quits');

    // a refresh holds the rows while the next answer is on its way
    await term.press('r');
    await settled();
    await frame(app);
    expect(loader.asked).toHaveLength(2);
    expect(screen()).toContain('parser');
    expect(screen()).toContain('Loading...');

    loader.asked[1]!.reject(new Error('503 Service Unavailable'));
    await settled();
    await frame(app);
    expect(screen()).toContain('Could not load packages: 503');
    expect(screen()).not.toContain('parser');

    // and the next refresh is what clears it
    await term.press('r');
    await settled();
    await frame(app);
    await settled();
    expect(loader.asked).toHaveLength(3);
    loader.asked[2]!.resolve(rows);
    await settled();
    await frame(app);
    expect(screen()).toContain('parser');
    expect(screen()).not.toContain('Could not load packages');

    await term.press('q');
    expect(await app.exited).toBe(0);
    expect(term.screen.alternate).toBe(false);
  });

  it('should stop the request that a refresh made stale', async () => {
    const { createApp, stylesheet } = await load<
      Screen & { createApp: (load: (signal: AbortSignal) => Promise<unknown[]>) => () => Element }
    >('03-load-data.js');
    const signals: AbortSignal[] = [];
    const term = createTestTerminal({ columns: 50, rows: 10 });
    const app = runApp(
      createApp((signal) => {
        signals.push(signal);
        return new Promise<unknown[]>(() => {});
      }),
      { detect: false, sheets: [stylesheet], terminal: term.terminal }
    );

    await frame(app);
    await settled();
    await term.press('r');
    await settled();
    await frame(app);
    await settled();
    // the first request is no longer wanted, and is told so
    expect(signals).toHaveLength(2);
    expect(signals[0]!.aborted).toBe(true);
    expect(signals[1]!.aborted).toBe(false);

    await term.press('q');
    await app.exited;
  });
});

describe('the command that prompts and shows progress', () => {
  const demo = join(GUIDES_DIR, '04-prompt-progress.js');

  it('should answer its prompt from --set, draw the bar, and end on a summary', async () => {
    const ran = await run(demo, root, ['install', '--set', 'core']);
    expect(ran.code).toBe(0);
    expect(ran.stdout).toContain('Installing 100%');
    expect(ran.stdout).toContain('core: @ttylabs/sigil, @ttylabs/cli');
    expect(ran.stderr).toBe('');
  });

  it('should print the data and nothing else on stdout for --json', async () => {
    const ran = await run(demo, root, ['install', '--set', 'all', '--json']);
    expect(ran.code).toBe(0);
    // the whole of stdout parses, so neither the bar nor the summary is in it
    expect(JSON.parse(ran.stdout)).toEqual({
      installed: ['@ttylabs/sigil', '@ttylabs/cli', '@ttylabs/mcp', '@ttylabs/pty'],
      set: 'all',
    });
  });

  it('should fail with a usage error that names the option when nothing can answer', async () => {
    const ran = await run(demo, root, ['install']);
    expect(ran.code).toBe(2);
    expect(ran.stdout).toBe('');
    expect(ran.stderr).toContain('pass --set <all|core>');
  });

  it('should refuse a value outside the choices of the option that answers', async () => {
    const ran = await run(demo, root, ['install', '--set', 'nope']);
    expect(ran.code).toBe(2);
    expect(ran.stderr).toContain('nope');
  });
});

describe('the settings in a config file', () => {
  const demo = join(GUIDES_DIR, '05-settings.js');

  it('should write a set value to the file and read it back, and refuse a value the schema refuses', async () => {
    const dir = tempDir('sigil-task-guides-settings-');
    const file = join(dir, 'config.json');
    const env = { TOOL_CONFIG: file };

    const before = await run(demo, root, ['settings', 'list', '--json'], env);
    expect(JSON.parse(before.stdout)).toEqual({ editor: { tabWidth: 2, theme: 'light' } });
    // listing writes nothing
    expect(existsSync(file)).toBe(false);

    const set = await run(demo, root, ['settings', 'set', 'editor.tabWidth', '4'], env);
    expect(set.code).toBe(0);
    // the schema coerces the string argv wrote, so the file holds a number
    expect(JSON.parse(readFileSync(file, 'utf-8'))).toEqual({ editor: { tabWidth: 4 } });

    const got = await run(demo, root, ['settings', 'get', 'editor.tabWidth', '--json'], env);
    expect(JSON.parse(got.stdout)).toEqual({ key: 'editor.tabWidth', value: 4 });

    const refused = await run(demo, root, ['settings', 'set', 'editor.theme', 'mauve'], env);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('Invalid value "mauve"');
    // and nothing was written for it
    expect(JSON.parse(readFileSync(file, 'utf-8'))).toEqual({ editor: { tabWidth: 4 } });
  });

  it('should let a variable beat the file, for one run', async () => {
    const dir = tempDir('sigil-task-guides-settings-env-');
    const env = { TOOL_CONFIG: join(dir, 'config.json'), TOOL_TAB_WIDTH: '8' };

    const got = await run(demo, root, ['settings', 'get', 'editor.tabWidth', '--json'], env);
    expect(JSON.parse(got.stdout)).toEqual({ key: 'editor.tabWidth', value: 8 });
  });
});

describe('the confirm before a destructive command', () => {
  const demo = join(GUIDES_DIR, '06-confirm.js');

  it('should go ahead where --yes answers the question', async () => {
    const ran = await run(demo, root, ['clean', '--yes', '--json']);
    expect(ran.code).toBe(0);
    expect(JSON.parse(ran.stdout)).toEqual({
      deleted: ['dist/a.mjs', 'dist/b.mjs', 'dist/c.mjs'],
    });
  });

  it('should fail, and say what to pass, where nothing can answer', async () => {
    const ran = await run(demo, root, ['clean']);
    expect(ran.code).toBe(2);
    expect(ran.stdout).toBe('');
    expect(ran.stderr).toContain('without a terminal; pass --yes');

    const asData = await run(demo, root, ['clean', '--json']);
    expect(asData.code).toBe(2);
    expect(JSON.parse(asData.stderr)).toMatchObject({
      error: { code: 'missing-option', name: 'UsageError' },
    });
  });

  it('should refuse a --no-yes the demo does not declare, as the guide says (SIG-1357)', async () => {
    // an undeclared `no-` is not read as negation, so this is a bare `clean`
    const ran = await run(demo, root, ['clean', '--no-yes']);
    expect(ran.code).toBe(2);
    expect(ran.stderr).toContain('without a terminal; pass --yes');
  });

  it('should decline on --yes=false, with no --no-yes declared, as the guide says (SIG-1357)', async () => {
    const ran = await run(demo, root, ['clean', '--yes=false', '--json']);
    expect(ran.code).toBe(0);
    expect(JSON.parse(ran.stdout)).toEqual({ deleted: [] });
  });

  it('should tell an agent that it is destructive, through the schema command', async () => {
    const ran = await run(demo, root, ['schema', 'clean']);
    expect(ran.code).toBe(0);
    const { commands } = JSON.parse(ran.stdout) as {
      commands: { annotations: Record<string, boolean>; path: string[] }[];
    };
    expect(commands).toHaveLength(1);
    expect(commands[0]!.annotations).toEqual({ destructiveHint: true, idempotentHint: true });
  });
});

describe('the screen that tests itself', () => {
  it('should pass its own assertions', async () => {
    const ran = await run(join(GUIDES_DIR, '07-test-a-screen.js'), root);
    expect(ran.code, ran.stderr).toBe(0);
    expect(ran.stdout).toContain('the list moves the detail pane');
  });
});

describe('the update check', () => {
  it('should fetch nothing and print nothing where stderr is not a terminal', async () => {
    const dir = tempDir('sigil-task-guides-cache-');
    const ran = await run(join(GUIDES_DIR, '08-update-check.js'), root, [], {
      // where a check would write its cache, so that a fetch would be seen as a file
      XDG_CACHE_HOME: dir,
    });
    expect(ran.code).toBe(0);
    expect(ran.stderr).toBe('');
    expect(readdirSync(dir)).toEqual([]);
  });
});
