import { App as JsxApp } from '../src/root.tsx';
import { App as UiApp } from '../src/root.ui.ts';
import {
  exitMounted,
  ignoresCase,
  mount,
  PICTURE,
  removeTempDirs,
  tempDir,
  write,
} from './fixture.ts';
import type { Element } from '@ttylabs/sigil/element';
import { KEYS } from '@ttylabs/sigil/testing';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The manager run by `runApp()` over a test terminal, opened in a directory each
 * test makes for itself -- the real file system, through `FilesContext`, which is
 * what `src/ui.ts` provides with the working directory. Every copy, move, rename
 * and delete here happens inside that directory, and the assertions are on the
 * disk as well as on the screen.
 */

afterAll(removeTempDirs);

// the borders and the list's pointer are drawn from the environment, and a
// Windows runner says ASCII: these say what a terminal that draws box characters
// is, so the screens below are the same on every runner -- the settings
// example's answer to the same thing
beforeEach(() => {
  vi.stubEnv('TERM', 'xterm-256color');
  vi.stubEnv('WT_SESSION', '1');
});
afterEach(() => {
  exitMounted();
  vi.unstubAllEnvs();
});

/**
 * `work/`, the directory the manager opens in: two directories, a dot file, a
 * text file, a picture and some bytes.
 */
function workspace(): { root: string; work: string } {
  const root = tempDir();
  write(root, {
    work: {
      '.cache': { 'state.json': '{}' },
      '.env': 'SECRET=1',
      'a.txt': 'alpha\nbeta\n',
      'data.bin': new Uint8Array([0, 1, 2, 3]),
      docs: { 'guide.md': '# Guide\n\nSome *words* here.\n', 'notes.txt': 'hello' },
      'logo.png': PICTURE,
      src: { 'main.ts': 'export const answer = 42;\n' },
    },
  });
  return { root, work: join(root, 'work') };
}

const LONG = 30_000;

for (const [syntax, App] of [
  ['jsx', JsxApp],
  ['ui', UiApp],
] as const) {
  describe(`the file manager (${syntax})`, () => {
    it(
      'should show the directory above, the one it is in, and a preview of the selection',
      async () => {
        const { root, work } = workspace();
        const m = await mount(App, work);
        const screen = m.screen();

        // the parent column holds `work`, the column beside it the listing --
        // directories first, the dot file left out -- and the preview the first
        // row's own listing
        expect(screen).toContain(basename(root).slice(0, 8));
        expect(screen).toMatch(/❯ docs\/ /);
        expect(screen).toMatch(/src\//);
        expect(screen).toMatch(/a\.txt +11 B/);
        expect(screen).not.toContain('.env');
        expect(screen).toMatch(/docs · 2 items/);
        expect(screen).toMatch(/guide\.md/);
        expect(screen).toContain('1/5');
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should go into a directory with l and back out with h, the cursor where it was',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work);
        await m.press('j', 'l');
        expect(m.screen()).toMatch(/❯ main\.ts/);
        expect(m.screen()).toMatch(/─ src ─/u);
        expect(m.screen()).toMatch(/export const answer = 42;/);

        await m.press('h');
        // back on the directory it came out of, not on the first row
        expect(m.screen()).toMatch(/❯ src\//);
        expect(m.screen()).toContain('2/5');

        // and the arrows and Enter do what h, j and l do
        await m.press(KEYS.up, KEYS.enter);
        expect(m.screen()).toMatch(/❯ guide\.md/);
        await m.press(KEYS.down, KEYS.left, KEYS.right);
        // coming back into a directory puts the cursor where it was left
        expect(m.screen()).toMatch(/❯ notes\.txt/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should preview text with line numbers, Markdown rendered, and a binary file as a note',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work);
        await m.press('j', 'j');
        expect(m.screen()).toMatch(/1 alpha/);
        expect(m.screen()).toMatch(/2 beta/);

        await m.press('j');
        expect(m.screen()).toMatch(/A binary file, 4 B/);

        await m.press('k', 'k', 'k', 'l');
        // the heading without its #, the emphasis without its stars
        expect(m.screen()).toMatch(/│ Guide /u);
        expect(m.screen()).toMatch(/Some words here\./);
        expect(m.screen()).not.toMatch(/\*words\*/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should colour the tokens of a source file in the preview, behind its line numbers',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work, { colorLevel: 3 });
        await m.press('j', 'l');
        expect(m.screen()).toMatch(/1 export const answer = 42;/);
        // a keyword in a colour of its own, which is what the highlighter is for
        const esc = String.fromCharCode(0x1b);
        expect(m.term.output).toMatch(new RegExp(`${esc}\\[(?:3[1-6]|9[1-6])mexport${esc}\\[39m`));
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should draw a picture in half blocks where there is colour to draw it with',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work, { colorLevel: 3 });
        await m.press('G');
        expect(m.screen()).toMatch(/logo\.png · 4x2 PNG/);
        // two pixels a cell down, so a 4x2 picture is a row of four cells
        expect(m.screen()).toMatch(/[▀▄█]{4}/u);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should show dot files on . and narrow the column to a filter on /',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work);
        await m.press('.');
        expect(m.screen()).toMatch(/\.env/);
        expect(m.screen()).toContain('Hidden files: shown');
        await m.press('.');
        expect(m.screen()).not.toMatch(/\.env/);

        // into a dot directory and then hiding them: the column above still shows
        // the directory the manager is in, since that is where it is
        await m.press('.', 'g', 'l', '.');
        expect(m.screen()).toMatch(/─ \.cache ─/u);
        expect(m.screen()).toMatch(/❯ \.cache\//);
        expect(m.screen()).not.toMatch(/\.env/);
        await m.press('h');

        await m.press('/');
        await m.type('TXT');
        // a capital makes the filter match case, and nothing here is upper case
        expect(m.screen()).toMatch(/Nothing here matches "TXT"/);
        await m.press(KEYS.backspace, KEYS.backspace, KEYS.backspace);
        await m.type('txt');
        expect(m.screen()).toMatch(/❯ a\.txt/);
        expect(m.screen()).not.toMatch(/docs\//);
        expect(m.screen()).toContain('filter "txt"');

        // Enter keeps the filter and gives the list its keys back
        await m.press(KEYS.enter, 'l');
        expect(m.screen()).toContain('1/1');
        // Escape takes it away, and the cursor stays on the row it was on
        await m.press('/');
        await m.escape();
        expect(m.screen()).toMatch(/docs\//);
        expect(m.screen()).toContain('3/5');
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should take a filter typed in the same read as the / that opened it',
      async () => {
        // pasted, or typed fast: the bar is shown and its field focused before
        // the rest of the read is routed, or the letters go to the list
        const { work } = workspace();
        const m = await mount(App, work);
        await m.press('/txt');
        expect(m.screen()).toContain('filter "txt"');
        expect(m.screen()).toMatch(/❯ a\.txt/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should forget a filter on leaving the directory it was typed in',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work);
        await m.press('/');
        await m.type('src');
        await m.press(KEYS.enter, 'l', 'h');
        expect(m.screen()).toContain('2/5');
        expect(m.screen()).not.toContain('filter "');
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should copy a file into another directory once the confirm says so',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work);
        await m.press('j', 'j', 'y');
        expect(m.screen()).toContain('Copying a.txt: p pastes it');

        await m.press('k', 'k', 'l', 'p');
        expect(m.screen()).toMatch(/Copy a\.txt into/);
        // Escape answers no: nothing copied
        await m.escape();
        expect(existsSync(join(work, 'docs', 'a.txt'))).toBe(false);

        // the confirm starts on Copy, so Enter copies
        await m.press('p', KEYS.enter);
        expect(readFileSync(join(work, 'docs', 'a.txt'), 'utf8')).toBe('alpha\nbeta\n');
        expect(readFileSync(join(work, 'a.txt'), 'utf8')).toBe('alpha\nbeta\n');
        expect(m.screen()).toMatch(/❯ a\.txt/);
        expect(m.screen()).toMatch(/Copied a\.txt/);

        // pasted again, the name is taken, so the copy is a copy of its own
        await m.press('p', KEYS.enter);
        expect(readdirSync(join(work, 'docs')).sort()).toStrictEqual([
          'a copy.txt',
          'a.txt',
          'guide.md',
          'notes.txt',
        ]);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should move a directory, and refuse to move it into itself',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work);
        await m.press('x', 'l', 'p');
        // `docs` cut, pasted inside `docs`
        expect(m.screen()).toMatch(/Cannot move docs into itself/);
        expect(existsSync(join(work, 'docs', 'guide.md'))).toBe(true);

        await m.press('h', 'j', 'l', 'p', KEYS.enter);
        expect(existsSync(join(work, 'docs'))).toBe(false);
        expect(readFileSync(join(work, 'src', 'docs', 'guide.md'), 'utf8')).toMatch(/# Guide/);
        expect(m.screen()).toMatch(/❯ docs\//);

        // a move empties what was held, so a second paste has nothing
        await m.press('p');
        expect(m.screen()).toMatch(/Nothing to paste/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should not write over a file that appeared while the confirm was open',
      async () => {
        // `rename()` replaces a file on POSIX without a word, so a move asks
        // again whether its name is free once the confirm is answered
        const { work } = workspace();
        const m = await mount(App, work);
        await m.press('j', 'j', 'x', 'g', 'l', 'p');
        expect(m.screen()).toMatch(/Move a\.txt into/);
        write(join(work, 'docs'), { 'a.txt': 'theirs' });
        await m.press(KEYS.enter);
        expect(m.screen()).toMatch(/a\.txt is already taken here/);
        expect(readFileSync(join(work, 'docs', 'a.txt'), 'utf8')).toBe('theirs');
        expect(readFileSync(join(work, 'a.txt'), 'utf8')).toBe('alpha\nbeta\n');
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should rename in a dialog, refuse a name that is taken, and keep everything on Escape',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work);
        await m.press('j', 'j', 'r');
        expect(m.screen()).toMatch(/Rename a\.txt/);
        await m.escape();
        expect(existsSync(join(work, 'a.txt'))).toBe(true);

        await m.press('r');
        // the field starts on the name, so its letters go before anything typed
        for (let i = 0; i < 'a.txt'.length; i++) {
          await m.press(KEYS.backspace);
        }
        await m.type('data.bin');
        await m.press(KEYS.enter);
        expect(m.screen()).toMatch(/data\.bin is already taken/);
        expect(readFileSync(join(work, 'data.bin'))).toHaveLength(4);

        await m.press('r');
        await m.type('-renamed');
        await m.press(KEYS.enter);
        expect(existsSync(join(work, 'a.txt'))).toBe(false);
        expect(readFileSync(join(work, 'a.txt-renamed'), 'utf8')).toBe('alpha\nbeta\n');
        expect(m.screen()).toMatch(/❯ a\.txt-renamed/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should delete only once the confirm is answered yes, which it does not start on',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work);
        // the confirm starts on No, so Enter keeps it, and so does Escape
        await m.press('d');
        expect(m.screen()).toMatch(/Delete the directory docs and everything in/);
        await m.press(KEYS.enter);
        expect(existsSync(join(work, 'docs'))).toBe(true);
        await m.press('d');
        await m.escape();
        expect(existsSync(join(work, 'docs'))).toBe(true);

        await m.press('d', KEYS.tab, KEYS.enter);
        expect(existsSync(join(work, 'docs'))).toBe(false);
        // the cursor goes to the row that came after
        expect(m.screen()).toMatch(/❯ src\//);
        expect(m.screen()).toMatch(/Deleted docs/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should move to the trash on t, after a confirm that starts on Yes',
      async () => {
        const { work } = workspace();
        const trashed: string[] = [];
        const m = await mount(App, work, {
          wrap: (files) => ({
            ...files,
            trash: async (path) => {
              trashed.push(path);
              return files.trash(path);
            },
          }),
        });
        await m.press('t');
        expect(m.screen()).toMatch(/Move the directory docs and everything in it/);
        await m.escape();
        expect(existsSync(join(work, 'docs'))).toBe(true);
        expect(trashed).toStrictEqual([]);

        // Enter takes the button it starts on, which for a trash is Yes
        await m.press('t', KEYS.enter);
        expect(existsSync(join(work, 'docs'))).toBe(false);
        expect(trashed).toStrictEqual([join(work, 'docs')]);
        expect(m.screen()).toMatch(/❯ src\//);
        expect(m.screen()).toMatch(/Moved docs to the trash/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should take the last trash back on u, and list u only while there is one to take back',
      async () => {
        const { work } = workspace();
        // wide enough for the footer to reach `u` beside a toast
        const m = await mount(App, work, { columns: 160 });
        await m.press('u');
        expect(m.screen()).toMatch(/Nothing to take back/);
        expect(m.screen()).not.toMatch(/undo trash/);

        await m.press('t', KEYS.enter);
        expect(existsSync(join(work, 'docs'))).toBe(false);
        expect(m.screen()).toMatch(/Moved docs to the trash: u takes it back/);
        expect(m.screen()).toMatch(/u undo trash/);

        await m.press('u');
        expect(readFileSync(join(work, 'docs', 'guide.md'), 'utf8')).toMatch(/^# Guide/);
        // back in the directory on screen, with the cursor on it
        expect(m.screen()).toMatch(/❯ docs\//);
        expect(m.screen()).toMatch(/Took docs back from the trash/);
        expect(m.screen()).not.toMatch(/undo trash/);

        // one step: the trash it took back is not taken back twice
        await m.press('u');
        expect(m.screen()).toMatch(/Nothing to take back/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should leave the entry in the trash and keep u when something has its name again',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work, { columns: 160 });
        await m.press('t', KEYS.enter);
        mkdirSync(join(work, 'docs'));

        await m.press('u');
        expect(m.screen()).toMatch(/Could not take docs back from the trash:/);
        // what took the name is left alone, and the trashed one is still to come
        expect(existsSync(join(work, 'docs', 'guide.md'))).toBe(false);
        expect(m.screen()).toMatch(/u undo trash/);

        rmSync(join(work, 'docs'), { recursive: true });
        await m.press('u');
        expect(existsSync(join(work, 'docs', 'guide.md'))).toBe(true);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should take back the trash confirmed just before u, and find nothing for a second u',
      async () => {
        const { work } = workspace();
        // the second trash is held until the test lets it go, the way PowerShell
        // takes a second on Windows
        let hold: Promise<void> | undefined;
        let started!: () => void;
        const asked = new Promise<void>((resolve) => {
          started = resolve;
        });
        const m = await mount(App, work, {
          columns: 160,
          wrap: (files) => ({
            ...files,
            trash: async (path) => {
              if (hold) {
                started();
                await hold;
              }
              return files.trash(path);
            },
          }),
        });
        await m.press('t', KEYS.enter);
        expect(existsSync(join(work, 'docs'))).toBe(false);

        let release!: () => void;
        hold = new Promise<void>((resolve) => {
          release = resolve;
        });
        // the cursor moved to src; trash it, and press u twice while that trash
        // is still on its way
        await m.press('t');
        await m.term.press(KEYS.enter);
        await asked;
        await m.term.press('u');
        await m.term.press('u');
        release();
        await m.settle();

        // src came back, docs stayed in the trash, and the second u found nothing
        expect(existsSync(join(work, 'src', 'main.ts'))).toBe(true);
        expect(existsSync(join(work, 'docs'))).toBe(false);
        expect(m.screen()).toMatch(/Took src back from the trash/);
        expect(m.screen()).toMatch(/Nothing to take back/);
        expect(m.screen()).not.toMatch(/Could not take/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should offer no undo for a trash that did not say where it went',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work, {
          // Windows, recycling an item without handing back the new one
          wrap: (files) => ({
            ...files,
            trash: async (path) => {
              await files.trash(path);
              return '';
            },
          }),
        });
        await m.press('t', KEYS.enter);
        expect(existsSync(join(work, 'docs'))).toBe(false);
        expect(m.screen()).not.toMatch(/u takes it back|undo trash/);
        await m.press('u');
        expect(m.screen()).toMatch(/Nothing to take back/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should leave the entry and say why when the trash will not take it',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work, {
          wrap: (files) => ({
            ...files,
            trash: async (path) => {
              throw new Error(`Could not move ${path} to the trash: it is the top of a mount`, {
                cause: new Error('it is the top of a mount'),
              });
            },
          }),
        });
        await m.press('t', KEYS.enter);
        // the reason, under the entry's own name rather than its whole path
        expect(m.screen()).toMatch(/Could not move docs to the trash: it is/);
        expect(existsSync(join(work, 'docs'))).toBe(true);
        expect(m.screen()).toMatch(/❯ docs\//);
        m.app.exit(0);
      },
      LONG
    );

    it.skipIf(process.platform === 'win32')(
      'should draw a control character in a name as a replacement, not drop it',
      async () => {
        // a name somebody else chose can hold an escape. A text element drops it
        // silently, which draws a name that is not the one on disk; Windows does
        // not allow one in a name at all
        const { work } = workspace();
        write(work, { 'bad\u001b[31mname.txt': 'x' });
        const m = await mount(App, work);
        await m.press('j', 'j', 'j');
        expect(m.screen()).toMatch(/❯ bad\uFFFD\[31mname\.txt/u);
        expect(m.screen()).toMatch(/─ bad\uFFFD\[31mname\.txt · 1 B/u);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should say nothing of a directory read that failed after the manager had moved on',
      async () => {
        // `docs` fails, slowly; `h` is pressed before it does, and the error
        // is about a directory nobody is going to any more
        const { work } = workspace();
        const docs = join(work, 'docs');
        const m = await mount(App, work, {
          wrap: (files) => ({
            ...files,
            list: async (dir) => {
              if (dir === docs) {
                await new Promise((resolve) => setTimeout(resolve, 100));
                throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
              }
              return files.list(dir);
            },
          }),
        });
        await m.term.press('l', 'h');
        await m.settle();
        await new Promise((resolve) => setTimeout(resolve, 150));
        await m.settle();
        expect(m.screen()).not.toMatch(/permission denied/);
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should drop the answer of a directory read that was overtaken',
      async () => {
        // `docs` answers late, after `h` has sent the manager up: showing it would
        // put the manager in a directory it was told it had left. Its second
        // listing is the slow one, the directory above it, which is read after the
        // read has had its chance to notice it was overtaken -- so what drops the
        // answer is the resource and not the loader looking at its signal
        const { root, work } = workspace();
        let above = 0;
        let reached = false;
        const m = await mount(App, work, {
          wrap: (files) => ({
            ...files,
            list: async (dir) => {
              const entries = await files.list(dir);
              if (dir === work && ++above === 2) {
                reached = true;
                await new Promise((resolve) => setTimeout(resolve, 100));
              }
              return entries;
            },
          }),
        });
        await m.term.press('l');
        // until the `docs` read is at its slow listing, which is not at the key but
        // a frame after it: pressed together the two keys would be one change
        for (let waited = 0; !reached && waited < 2000; waited += 5) {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        expect(reached).toBe(true);
        await m.term.press('h');
        await m.settle();
        await new Promise((resolve) => setTimeout(resolve, 150));
        await m.settle();
        expect(m.screen()).not.toMatch(/─ docs ─/u);
        expect(m.screen()).toMatch(/❯ work\//);
        expect(m.screen()).toContain(basename(root).slice(0, 8));
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should stop reading a file once the cursor has left it',
      async () => {
        // holding `j` down asks for a preview per row: the read of a file the
        // cursor has moved off is told to stop, rather than running to its end
        const { work } = workspace();
        const slow = join(work, 'a.txt');
        let signal: AbortSignal | undefined;
        const m = await mount(App, work, {
          wrap: (files) => ({
            ...files,
            read: async (path, limit, given) => {
              if (path === slow) {
                signal = given;
                await new Promise((_, reject) => {
                  given?.addEventListener('abort', () => reject(given.reason), { once: true });
                });
              }
              return files.read(path, limit, given);
            },
          }),
        });
        // `term.press()` rather than `press()`, which waits for every read to end
        // and this one is held open
        await m.term.press('j', 'j');
        for (let waited = 0; signal === undefined && waited < 2000; waited += 5) {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        expect(signal).toBeDefined();
        expect(signal?.aborted).toBe(false);
        await m.term.press('j');
        await m.settle();
        expect(signal?.aborted).toBe(true);
        expect(m.screen()).toMatch(/─ data\.bin · 4 B/u);
        m.app.exit(0);
      },
      LONG
    );

    it.skipIf(!ignoresCase())(
      'should take a start spelled in another case as the directory spells it',
      async () => {
        const { work } = workspace();
        const m = await mount(App, join(work, 'A.TXT'));
        expect(m.screen()).toMatch(/❯ a\.txt/);
        m.app.exit(0);
        const n = await mount(App, join(work, 'DOCS'));
        expect(n.screen()).toMatch(/❯ docs\//);
        expect(n.screen()).toMatch(/─ docs ─/u);
        n.app.exit(0);
      },
      LONG
    );

    it(
      'should open beside a file named as where to start, with the file selected',
      async () => {
        const { work } = workspace();
        const m = await mount(App, join(work, 'logo.png'));
        expect(m.screen()).toMatch(/❯ logo\.png/);
        expect(m.screen()).toContain('5/5');
        m.app.exit(0);
      },
      LONG
    );

    it(
      'should light the column the focus is in, from the sheet',
      async () => {
        const { work } = workspace();
        const m = await mount(App, work);

        // which panels `.sigil-panel:focus-within` matches, by their column's
        // class: asked of the cascade, since the test terminal is at colour
        // level 0 and a border colour does not survive to the screen there
        const lit = (): string[] => {
          const out: string[] = [];
          const walk = (element: Element): void => {
            if (
              element.classes.includes('sigil-panel') &&
              m.app.cascade
                .match(element)
                .some(({ rule }) =>
                  rule.selectors.some(({ source }) => source === '.sigil-panel:focus-within')
                )
            ) {
              out.push(element.classes.filter((name) => !name.startsWith('sigil-')).join('.'));
            }
            element.children.forEach(walk);
          };
          walk(m.app.view.root);
          return out;
        };

        expect(lit()).toEqual(['current']);
        // a file's l hands the focus to its preview, and h hands it back
        await m.press('j', 'j', 'l');
        expect(lit()).toEqual(['preview']);
        await m.press('h');
        expect(lit()).toEqual(['current']);
        // the filter bar is under no column, so none is lit while it has the focus
        await m.press('/');
        expect(lit()).toEqual([]);
        m.app.exit(0);
      },
      LONG
    );

    it(
      "should hand a file's l to its preview, and say a directory it cannot open is not there",
      async () => {
        const { work } = workspace();
        const m = await mount(App, work);
        await m.press('j', 'j', 'l');
        // a file has no inside, so l hands the focus to its preview, and h there
        // hands it back rather than going up a directory
        expect(m.screen()).toMatch(/h back/);
        await m.press('h');
        expect(m.screen()).toMatch(/❯ a\.txt/);
        expect(m.screen()).toContain('3/5');
        m.app.exit(0);

        const lost = await mount(App, join(work, 'missing'));
        expect(lost.screen()).toMatch(/It is not there any/);
        expect(lost.screen()).toMatch(/│ It is not there any more +│/u);
        lost.app.exit(0);
      },
      LONG
    );
  });
}
