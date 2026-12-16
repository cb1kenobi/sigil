import * as jsx from '../src/root.tsx';
import * as tag from '../src/root.ui.ts';
import {
  appOptions,
  type Environment,
  EnvironmentContext,
  HELP_MAX_HEIGHT,
  HELP_MAX_WIDTH,
} from '../src/shell.ts';
import { type App, runApp } from '@ttylabs/sigil/app';
import { createHistory } from '@ttylabs/sigil/components';
import type { Element } from '@ttylabs/sigil/element';
import { enableSelection, provideContext } from '@ttylabs/sigil/renderer';
import { createTestTerminal, ctrl, frame, KEYS, type TestTerminal } from '@ttylabs/sigil/testing';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The shell run by `runApp()` over a test terminal, once for each syntax: the
 * markup is the one thing the twins do not share, and a prop dropped from one of
 * them is what this would catch. The options are the entries' own (`appOptions`).
 */

interface Mounted {
  app: App;
  /** Types text as keys, one frame apiece. */
  type(text: string): Promise<void>;
  press(...keys: string[]): Promise<void>;
  /** Types a line and Enter, and waits until the command has finished. */
  submit(text: string): Promise<void>;
  screen(): string;
  rows(): string[];
  settle(): Promise<void>;
  /** Waits until the screen satisfies `test`, which it does by the time a module has loaded. */
  until(test: (screen: string) => boolean, what: string): Promise<string>;
  term: TestTerminal;
}

const mounted: Mounted[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const it of mounted.splice(0)) {
    it.app.exit(0);
    await it.app.exited;
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { force: true, maxRetries: 5, recursive: true });
  }
});

/** A directory that is removed after the test. */
function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sigil-cloud-shell-'));
  dirs.push(dir);
  return dir;
}

async function mount(
  root: { App: () => Element; stylesheet: string },
  opts: Partial<Environment> & { columns?: number; mouse?: boolean; rows?: number } = {}
): Promise<Mounted> {
  const term = createTestTerminal({
    colorLevel: 0,
    columns: opts.columns ?? 100,
    rows: opts.rows ?? 30,
  });
  const env: Environment = { historyFile: undefined, latency: 0, ...opts };
  const app = runApp(() => provideContext(EnvironmentContext, env, root.App), {
    ...appOptions,
    detect: false,
    mouse: opts.mouse ?? false,
    sheets: [root.stylesheet],
    terminal: term.terminal,
  });
  // what `--mouse` does in the entries, which the entry test shows they call
  if (opts.mouse && app.input !== undefined) {
    enableSelection(app.view, app.input, { copyOnRelease: true, keys: false });
  }

  // an effect, the frame it asks for, and an effect that frame wakes are each a
  // turn of their own
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      await frame(app);
    }
  };
  const screen = (): string => term.viewport.join('\n');
  const it: Mounted = {
    app,
    async press(...keys) {
      for (const key of keys) {
        await term.press(key);
        await settle();
      }
    },
    rows: () => term.viewport,
    screen,
    settle,
    async submit(text) {
      await it.type(text);
      await it.press(KEYS.enter);
      // the echo of the line is drawn at once and its exit code lands when the
      // command is done, so wait for the row under which the output goes
      await it.until(
        (s) => s.includes(`cloud> ${text}`) && !s.includes(' ...'),
        `${text} to finish`
      );
    },
    term,
    async type(text) {
      await it.press(...text);
    },
    async until(test, what) {
      for (let i = 0; i < 150; i++) {
        await settle();
        if (test(screen())) {
          return screen();
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`Timed out waiting for ${what}. The screen:\n${screen()}`);
    },
  };
  mounted.push(it);
  await it.until((s) => s.includes('cloud>'), 'the first frame');
  return it;
}

const ESC = String.fromCharCode(0x1b);

/** A wheel notch over a cell, as a terminal reports one in SGR mode. */
function wheel(direction: 'down' | 'up', x: number, y: number): string {
  return `${ESC}[<${direction === 'up' ? 64 : 65};${x};${y}M`;
}

/** A left drag over cells, as a terminal reports one: the press, a move to the end, and the release. */
function drag(from: { x: number; y: number }, to: { x: number; y: number }): string[] {
  return [
    `${ESC}[<0;${from.x + 1};${from.y + 1}M`,
    `${ESC}[<32;${to.x + 1};${to.y + 1}M`,
    `${ESC}[<0;${to.x + 1};${to.y + 1}m`,
  ];
}

/** The text of the pane under the line: every row after the one the prompt is on. */
function pane(rows: readonly string[]): string {
  const at = rows.findLastIndex((row) => row.includes('cloud>'));
  return rows.slice(at + 1).join('\n');
}

for (const [syntax, root] of [
  ['JSX', jsx],
  ['ui tag', tag],
] as const) {
  describe(`the shell, in ${syntax}`, () => {
    it('should draw the header, an empty transcript, the line and a pane that says where to start', async () => {
      const shell = await mount(root);

      const rows = shell.rows();
      expect(rows[0]).toContain('cloud-shell');
      expect(pane(rows)).toContain('Type a command');
      expect(pane(rows)).toContain('F1 full help');
    });

    // SIG-847: what a recording waits on instead of a number of milliseconds
    it('should say it is ready once the command tree has loaded, so that a recording can wait for it', async () => {
      const shell = await mount(root);

      expect(await shell.app.whenReady).toBe(true);
      // and the tree is there when it does: the menu has candidates to offer
      await shell.type('compute instances c');
      await shell.until((s) => s.includes('Create an instance'), 'the menu');
    });

    it('should open the menu above the line, with what each candidate does beside it', async () => {
      const shell = await mount(root);

      await shell.type('compute instances c');
      const screen = await shell.until((s) => s.includes('Create an instance'), 'the menu');

      const rows = screen.split('\n');
      const line = rows.findIndex((row) => row.includes('cloud> compute instances c'));
      const item = rows.findIndex((row) => /\bcreate\b.*Create an instance/.test(row));
      expect(line).toBeGreaterThan(0);
      // above the line, so that the pane below it does not move
      expect(item).toBeGreaterThan(0);
      expect(item).toBeLessThan(line);
      // and the pane is still under it
      expect(pane(rows)).toContain('compute instances');
    });

    it('should complete the word with Tab, and say what the command takes in the pane', async () => {
      const shell = await mount(root);

      await shell.type('compute instances cre');
      await shell.until((s) => s.includes('Create an instance'), 'the menu');
      await shell.press(KEYS.tab);
      await shell.type('web-3 ');

      const screen = await shell.until(
        (s) => pane(s.split('\n')).includes('Create an instance'),
        'the pane'
      );
      expect(screen).toContain('cloud> compute instances create web-3');
      const help = pane(screen.split('\n'));
      expect(help).toContain('compute instances create');
      expect(help).toContain('<name>');
      expect(help).toContain('F1 full help');
    });

    it('should open the menu on the instances the world holds, and complete one with Tab', async () => {
      const shell = await mount(root);

      await shell.type('compute instances describe ba');
      await shell.until((s) => s.includes('batch-1'), 'the menu');
      expect(shell.screen()).not.toContain('web-1');
      // its zone and status are beside it, which is what a source's description is for
      expect(shell.screen()).toContain('europe-west1-b TERMINATED');
      await shell.press(KEYS.tab);

      const screen = await shell.until(
        (s) => s.includes('cloud> compute instances describe batch-1'),
        'the completed name'
      );
      expect(screen).toContain('cloud> compute instances describe batch-1');
    });

    it("should list an option's choices in the pane once the cursor is on its value", async () => {
      const shell = await mount(root);

      await shell.type('compute instances create web-3 --machine-type ');
      const screen = await shell.until(
        (s) => pane(s.split('\n')).includes('choices'),
        'the choices'
      );

      const help = pane(screen.split('\n'));
      expect(help).toContain('--machine-type');
      expect(help).toContain('How big the instance is');
      expect(help).toContain('default e2-medium');
      expect(help).toMatch(/choices\s+e2-micro\s+e2-small\s+e2-medium\s+n2-standard-4/);
    });

    it('should say that an option is required, where it is', async () => {
      const shell = await mount(root);

      await shell.type('compute instances create web-3 --zone ');
      const screen = await shell.until((s) => pane(s.split('\n')).includes('required'), 'the pane');

      expect(pane(screen.split('\n'))).toMatch(/--zone\s+Where to create the instance\s+required/);
      expect(pane(screen.split('\n'))).toMatch(/choices\s+us-central1-a\s+us-central1-b/);
    });

    it('should not move the line as the help changes under it', async () => {
      const shell = await mount(root);
      const at = (): number => shell.rows().findLastIndex((row) => row.includes('cloud>'));
      const first = at();

      await shell.type('compute instances create web-3 --zone ');
      await shell.until((s) => pane(s.split('\n')).includes('required'), 'the pane');

      expect(at()).toBe(first);
    });

    it('should draw a list command as a table and not as text', async () => {
      const shell = await mount(root);

      await shell.submit('compute instances list');

      const rows = shell.rows();
      const head = rows.findIndex((row) => /NAME\s+ZONE\s+MACHINE TYPE\s+INTERNAL IP/.test(row));
      expect(head).toBeGreaterThan(0);
      expect(rows[head + 1]).toMatch(/web-1\s+us-central1-a\s+e2-medium\s+10\.128\.0\.2/);
      expect(rows[head + 3]).toMatch(/batch-1\s+europe-west1-b\s+n2-standard-4\s+10\.132\.0\.2/);
      // the line is echoed above its answer
      expect(rows[head - 1]).toContain('cloud> compute instances list');
    });

    it('should draw describe as a record, and --json as the JSON it asks for', async () => {
      const shell = await mount(root, { rows: 40 });

      await shell.submit('compute instances describe web-1');
      expect(shell.screen()).toMatch(/machineType\s+e2-medium/);

      await shell.submit('compute instances list --json');
      const screen = shell.screen();
      expect(screen).toContain('"machineType": "e2-medium"');
      // the same answer once: JSON on stdout, and no table beside it
      expect(screen.match(/NAME\s+ZONE/g)).toBeNull();
    });

    it('should show what went wrong and the exit code, in the transcript', async () => {
      const shell = await mount(root);

      await shell.submit('compute instances create web-3');

      const screen = shell.screen();
      expect(screen).toMatch(/cloud> compute instances create web-3\s+exit 2/);
      expect(screen).toContain('Missing required options: --zone');
    });

    it('should show an instance it created in the list after', async () => {
      const shell = await mount(root, { rows: 40 });

      await shell.submit('compute instances create web-3 --zone asia-east1-a');
      await shell.submit('compute instances list');

      expect(shell.screen()).toMatch(/web-3\s+asia-east1-a\s+e2-medium/);
    });

    it('should show the full help behind F1, and give the line back on Escape', async () => {
      const shell = await mount(root);

      await shell.type('compute instances ');
      await shell.until((s) => pane(s.split('\n')).includes('compute instances'), 'the pane');
      await shell.press('\u001bOP');
      const open = await shell.until((s) => s.includes('Usage: cloud compute instances'), 'help');

      expect(open).toContain('help: compute instances');
      expect(open).toContain('Create, inspect and stop virtual machine instances');
      await shell.press(KEYS.escape);
      await shell.until(
        (s) => !s.includes('Usage: cloud compute instances'),
        'the dialog to close'
      );
      // the line has the keys again, with what was typed still in it
      await shell.type('list');
      expect(shell.screen()).toContain('cloud> compute instances list');
    });

    describe('the help behind F1', () => {
      /**
       * How wide the dialog is, read off its top border: the row above the one that says
       * `help:`. The border is ASCII where the platform has no Unicode, which is Windows, so
       * both spellings are read.
       */
      const dialogWidth = (rows: readonly string[]): number => {
        const title = rows.findIndex((row) => row.includes('help: compute'));
        return /[╭+][─-]*[╮+]/.exec(rows[title - 1] ?? '')?.[0].length ?? 0;
      };

      /**
       * Opens it on `compute instances create`, which has a usage line that is 54 cells long and
       * 18 rows of help at 80 columns, or on `line`.
       */
      const open = async (
        columns: number,
        rows = 30,
        line = 'compute instances create '
      ): Promise<Mounted> => {
        const shell = await mount(root, { columns, rows });
        await shell.type(line);
        // the pane is what holds the place the help is about
        await shell.until((s) => pane(s.split('\n')).includes('compute'), 'the pane');
        await shell.press('\u001bOP');
        await shell.until((s) => s.includes(`help: ${line.trim()}`), 'help');
        return shell;
      };

      for (const columns of [44, 60, 80]) {
        it(`should be as wide as a terminal of ${columns} columns, and wrap what it says to fit`, async () => {
          const shell = await open(columns);

          expect(dialogWidth(shell.rows())).toBe(columns);
          // the usage and the zone's choices, each of which is longer than a narrow dialog and
          // is wrapped inside it rather than cut at its edge (SIG-755)
          const text = shell
            .rows()
            .map((row) => row.replaceAll(/[│|█╭╮╰╯+─]/g, ' ').replaceAll(/\s+/g, ' '))
            .join(' ');
          expect(text).toContain('[options] <name>');
          await shell.press(KEYS.pageDown, KEYS.pageDown, KEYS.pageDown);
          const scrolled = shell
            .screen()
            .replaceAll(/[│|█╭╮╰╯+─]/g, ' ')
            .replaceAll(/\s+/g, ' ');
          // a row cut at the edge of a 60 column dialog ends in `(choic`, so the word that
          // follows it is what says the row was wrapped and not cut
          expect(scrolled).toContain('(choices: e2-micro');
          expect(scrolled).toContain('asia-east1-a)');
        });
      }

      it('should stop growing at the widest it is drawn, on a wide terminal', async () => {
        const shell = await open(HELP_MAX_WIDTH + 60);

        expect(dialogWidth(shell.rows())).toBe(HELP_MAX_WIDTH);
      });

      /** How tall the dialog is, read off its borders: the row that says `help:` is the second. */
      const dialogHeight = (rows: readonly string[]): number => {
        const title = rows.findIndex((row) => row.includes('help: compute'));
        const bottom = rows.findIndex((row, i) => i > title && /[╰+][─-]*[╯+]/.test(row));
        return bottom - title + 2;
      };

      for (const rows of [16, 20]) {
        it(`should fit a terminal of ${rows} rows, with its Close button on the screen`, async () => {
          const shell = await open(80, rows);

          expect(dialogHeight(shell.rows())).toBe(rows);
          expect(shell.rows()[rows - 2]).toContain('Close');
        });
      }

      it('should stop at the most it is drawn when the help is longer than that', async () => {
        // narrow enough that the help wraps to more than HELP_MAX_HEIGHT rows
        const shell = await open(36, 74, 'compute instances ');

        expect(dialogHeight(shell.rows())).toBe(HELP_MAX_HEIGHT + 5);
      });

      it('should use more rows on a taller terminal, up to what the help needs', async () => {
        const short = dialogHeight((await open(80, 16)).rows());
        const tall = dialogHeight((await open(80, 22)).rows());
        const taller = dialogHeight((await open(80, 34)).rows());
        const tallest = dialogHeight((await open(80, 34 + 40)).rows());

        expect(tall).toBeGreaterThan(short);
        expect(taller).toBeGreaterThan(tall);
        // the whole of it, and no more however tall the terminal is: the help is 18 rows, and the
        // dialog is those and five rows of its own, which is under the most it is drawn
        expect(taller).toBe(23);
        expect(tallest).toBe(taller);
        expect(tallest).toBeLessThanOrEqual(HELP_MAX_HEIGHT + 5);
      });

      it('should be only as tall as a short help is, however many rows the terminal has', async () => {
        // `compute` has a screen of help that is shorter than the scroll box could be (SIG-878)
        const short = await open(80, 24, 'compute ');
        const tall = await open(80, 74, 'compute ');
        const long = await open(80, 74);

        expect(dialogHeight(short.rows())).toBeLessThan(20);
        expect(dialogHeight(tall.rows())).toBe(dialogHeight(short.rows()));
        expect(dialogHeight(tall.rows())).toBeLessThan(dialogHeight(long.rows()));
        // no blank rows between the last of the help and the buttons: the row above the blank one
        // that the dialog leaves there has words in it
        const rows = tall.rows();
        const close = rows.findIndex((row) => row.includes('Close'));
        expect(rows[close - 1]?.replaceAll(/[│|\s]/g, '')).toBe('');
        expect(rows[close - 2]?.replaceAll(/[│|█\s]/g, '')).not.toBe('');
      });

      describe('when the terminal is resized under it (SIG-879)', () => {
        it('should keep the Close button on the screen as the terminal shrinks', async () => {
          const shell = await open(80, 40);
          expect(dialogHeight(shell.rows())).toBe(23);

          shell.term.resize(80, 16);
          await shell.until((s) => dialogHeight(s.split('\n')) === 16, 'the dialog to shrink');

          expect(shell.rows()[16 - 2]).toContain('Close');
        });

        it('should grow with the terminal, up to the most it is drawn', async () => {
          const shell = await open(80, 16);
          expect(dialogHeight(shell.rows())).toBe(16);

          shell.term.resize(80, 20);
          await shell.until((s) => dialogHeight(s.split('\n')) === 20, 'the dialog to grow');
          expect(shell.rows()[20 - 2]).toContain('Close');
          // and stops at the help, which is shorter than the most it is drawn
          shell.term.resize(80, 74);
          await shell.until((s) => dialogHeight(s.split('\n')) === 23, 'the dialog to stop');
        });

        it('should follow the width too, and wrap the help to it', async () => {
          const shell = await open(80);

          shell.term.resize(60, 30);
          await shell.until((s) => dialogWidth(s.split('\n')) === 60, 'the dialog to narrow');
          shell.term.resize(HELP_MAX_WIDTH + 60, 30);
          await shell.until(
            (s) => dialogWidth(s.split('\n')) === HELP_MAX_WIDTH,
            'the dialog to widen'
          );
        });

        it('should keep the help where it was scrolled to', async () => {
          const shell = await open(80, 16);
          await shell.press(KEYS.pageDown, KEYS.pageDown);
          expect(shell.screen()).not.toContain('Usage: cloud compute instances create');

          shell.term.resize(80, 18);
          await shell.until((s) => dialogHeight(s.split('\n')) === 18, 'the dialog to grow');

          expect(shell.screen()).not.toContain('Usage: cloud compute instances create');
        });

        it('should be the same dialog after a resize, not one closed and drawn again (SIG-892)', async () => {
          const shell = await open(80, 24);
          const dialog = (): Element | undefined =>
            shell.app.view.root.children.find((child) =>
              child.classes.includes('sigil-modal-backdrop')
            );
          const before = dialog();
          expect(before).toBeDefined();
          shell.term.resize(70, 18);
          await shell.until((s) => dialogHeight(s.split('\n')) === 18, 'the dialog to shrink');
          shell.term.resize(60, 30);
          await shell.until((s) => dialogWidth(s.split('\n')) === 60, 'the dialog to narrow');

          // the very backdrop it opened with: a dialog closed and opened again is another element
          expect(dialog()).toBe(before);
        });

        it('should keep the keys where they were: the help still scrolls after a resize', async () => {
          const shell = await open(80, 16);
          shell.term.resize(80, 18);
          await shell.until((s) => dialogHeight(s.split('\n')) === 18, 'the dialog to grow');

          await shell.press(KEYS.pageDown, KEYS.pageDown);
          expect(shell.screen()).not.toContain('Usage: cloud compute instances create');
        });

        it('should wrap the help to the width it was resized to', async () => {
          /**
           * The help's words in order, read between the dialog's title and its bottom border:
           * wrapping again moves where a line breaks and nothing else, while a help left at its
           * old width is cut at the dialog's edge and loses the words past it.
           */
          const words = (rows: readonly string[]): string[] => {
            const title = rows.findIndex((row) => row.includes('help: compute'));
            const bottom = rows.findIndex((row, i) => i > title && /[╰+][─-]*[╯+]/.test(row));
            return rows
              .slice(title + 1, bottom)
              .join(' ')
              .replaceAll(/[│|█]/g, ' ')
              .split(/\s+/)
              .filter(Boolean);
          };
          // tall enough that the whole help is on screen at both widths, with nothing to scroll
          const shell = await open(80, 40);
          const wide = shell.rows();
          shell.term.resize(44, 40);
          await shell.until((s) => dialogWidth(s.split('\n')) === 44, 'the dialog to narrow');
          const narrow = shell.rows();

          expect(words(narrow)).toStrictEqual(words(wide));
          // and it really did wrap: the 54-cell usage line does not fit in 44 columns
          expect(dialogHeight(narrow)).toBeGreaterThan(dialogHeight(wide));
        });

        it('should not come back after it is closed', async () => {
          const shell = await open(80, 24);
          await shell.press(KEYS.escape);
          await shell.until((s) => !s.includes('help: compute'), 'the dialog to close');

          shell.term.resize(80, 30);
          await shell.settle();
          await shell.settle();

          expect(shell.screen()).not.toContain('help: compute');
          // and the line still has the keys
          await shell.type('list');
          expect(shell.screen()).toContain('cloud> compute instances create list');
        });
      });
    });

    it('should scroll the transcript with the wheel under --mouse, and pause following', async () => {
      const shell = await mount(root, { mouse: true, rows: 24 });
      for (let i = 0; i < 4; i++) {
        await shell.submit('config list');
      }
      await shell.submit('storage buckets list');
      const end = shell.rows().slice(1, 6);
      expect(shell.screen()).toMatch(/acme-assets\s+US/);

      await shell.press(wheel('up', 20, 5), wheel('up', 20, 5));
      const read = shell.rows().slice(1, 6);
      expect(read, 'the notches moved the transcript').not.toEqual(end);
      // paused, so output arriving while the reader is up does not pull them down
      await shell.submit('config list');
      expect(
        shell
          .rows()
          .slice(1, 6)
          .map((row) => row.slice(0, -1))
      ).toEqual(read.map((row) => row.slice(0, -1)));

      for (let i = 0; i < 20 && !/acme-assets\s+US/.test(shell.screen()); i++) {
        await shell.press(wheel('down', 20, 5));
      }
      expect(shell.screen(), 'the end again').toMatch(/acme-assets\s+US/);
    });

    describe('selecting under --mouse', () => {
      /** Where a word is on the screen, as the cell its first letter is in. */
      const find = (shell: Mounted, word: string): { x: number; y: number } => {
        const y = shell.rows().findIndex((row) => row.includes(word));
        return { x: (shell.rows()[y] ?? '').indexOf(word), y };
      };

      it('should copy what a drag selects over OSC 52, and go on scrolling with the wheel', async () => {
        // the mouse is reported, so the terminal no longer selects: the app does, and
        // copies when the button is let go (SIG-856)
        const shell = await mount(root, { mouse: true, rows: 24 });
        for (let i = 0; i < 4; i++) {
          await shell.submit('config list');
        }
        await shell.submit('storage buckets list');
        const at = find(shell, 'acme-assets');
        expect(at.y, 'the bucket is on the screen').toBeGreaterThan(0);

        await shell.press(...drag(at, { x: at.x + 'acme-assets'.length - 1, y: at.y }));
        expect(shell.term.screen.clipboard).toEqual([{ selection: 'c', text: 'acme-assets' }]);

        const before = shell.rows();
        await shell.press(wheel('up', 20, 5), wheel('up', 20, 5));
        expect(shell.rows(), 'the wheel still scrolls after a selection').not.toEqual(before);
        expect(shell.term.screen.clipboard, 'and a notch copies nothing').toHaveLength(1);
      });

      it('should copy a rectangle with alt held, and nothing for a click', async () => {
        const shell = await mount(root, { mouse: true, rows: 24 });
        await shell.submit('storage buckets list');
        const at = find(shell, 'acme-assets');

        await shell.press(
          `${ESC}[<0;${at.x + 1};${at.y + 1}M`,
          `${ESC}[<0;${at.x + 1};${at.y + 1}m`
        );
        expect(shell.term.screen.clipboard, 'a click selects nothing').toEqual([]);

        // alt is bit 8 of the report: the first four columns of the row and the one above it
        await shell.press(
          `${ESC}[<8;${at.x + 1};${at.y}M`,
          `${ESC}[<40;${at.x + 4};${at.y + 1}M`,
          `${ESC}[<8;${at.x + 4};${at.y + 1}m`
        );
        const copied = shell.term.screen.clipboard.at(-1)?.text.split('\n');
        expect(copied, 'two rows of four columns').toHaveLength(2);
        expect(copied?.at(-1)).toBe('acme');
      });

      it('should copy only for the release that ends a drag', async () => {
        const shell = await mount(root, { mouse: true, rows: 24 });
        await shell.submit('storage buckets list');
        const at = find(shell, 'acme-assets');
        const { x, y } = at;
        await shell.press(...drag(at, { x: x + 4, y }));
        expect(shell.term.screen.clipboard).toHaveLength(1);

        // a release no press of ours began, and one whose press had shift held
        await shell.press(`${ESC}[<0;${x + 1};${y + 1}m`);
        await shell.press(`${ESC}[<4;${x + 1};${y + 1}M`, `${ESC}[<0;${x + 1};${y + 1}m`);
        expect(shell.term.screen.clipboard, 'the selection is not copied again').toHaveLength(1);
      });

      it('should copy what a drag selects over the help behind F1 (SIG-876)', async () => {
        const shell = await mount(root, { mouse: true, rows: 30 });
        await shell.type('compute instances ');
        await shell.until((s) => pane(s.split('\n')).includes('compute instances'), 'the pane');
        await shell.press('\u001bOP');
        await shell.until((s) => s.includes('Create, inspect and stop'), 'the dialog');

        // inside the dialog, which is a Modal: its backdrop used to end the move and the release
        const at = find(shell, 'Create, inspect');
        await shell.press(...drag(at, { x: at.x + 5, y: at.y }));
        expect(shell.term.screen.clipboard).toEqual([{ selection: 'c', text: 'Create' }]);
      });

      it('should leave the header and the help pane out of what a drag copies', async () => {
        const shell = await mount(root, { mouse: true, rows: 24 });
        await shell.press(...drag({ x: 0, y: 0 }, { x: 30, y: 0 }));
        expect(shell.rows()[0]).toContain('cloud-shell');
        // the pane under the line says where to start, and is a hint rather than output
        const hint = find(shell, 'Type a command');
        expect(hint.y, 'the pane is drawn').toBeGreaterThan(0);
        await shell.press(...drag(hint, { x: hint.x + 12, y: hint.y }));
        expect(shell.term.screen.clipboard, 'chrome copies as nothing').toEqual([]);
      });
    });

    it('should type a `q` into the line, where it is a letter', async () => {
      const shell = await mount(root);

      await shell.type('q');

      expect(shell.screen()).toContain('cloud> q');
    });

    it('should follow the transcript to the newest output, and scroll back with PageUp', async () => {
      const shell = await mount(root, { rows: 24 });

      for (let i = 0; i < 4; i++) {
        await shell.submit('config list');
      }
      await shell.submit('storage buckets list');
      const bottom = shell.screen();
      expect(bottom).toMatch(/acme-assets\s+US/);
      // the first of them has scrolled off
      const commands = bottom.split('\n').filter((row) => row.includes('cloud> config list'));
      expect(commands.length).toBeLessThan(4);

      await shell.press(KEYS.pageUp);
      await shell.press(KEYS.pageUp);

      expect(
        shell
          .screen()
          .split('\n')
          .filter((row) => row.includes('cloud> config list')).length
      ).toBeGreaterThan(commands.length);
      // paused, so output arriving while the reader is up does not pull them down
      const history = shell.screen();
      await shell.submit('config list');
      // without the last column, which is the scrollbar's thumb and moves as the content grows
      const rows = (screen: string): string[] =>
        screen
          .split('\n')
          .slice(0, 12)
          .map((row) => row.slice(0, -1));
      expect(rows(shell.screen())).toEqual(rows(history));
      await shell.press(KEYS.pageDown, KEYS.pageDown, KEYS.pageDown);
      expect(shell.screen()).toMatch(/acme-assets\s+US/);
    });

    it('should save what was typed under the history file, and recall it in the next session', async () => {
      const file = join(scratch(), 'cloud-shell', 'history');
      const first = await mount(root, { historyFile: file });
      await first.submit('config list');
      first.app.exit(0);
      await first.app.exited;
      mounted.splice(mounted.indexOf(first), 1);

      expect(JSON.parse(readFileSync(file, 'utf-8').trim().split('\n').at(-1) as string)).toBe(
        'config list'
      );
      expect(createHistory({ file }).entries).toEqual(['config list']);

      const second = await mount(root, { historyFile: file });
      await second.press(KEYS.up);
      expect(second.screen()).toContain('cloud> config list');
    });

    it('should start, and say so in the transcript, when the history file cannot be read', async () => {
      // a directory where the file should be: a read of it fails on every platform
      const file = join(scratch(), 'history');
      mkdirSync(file);

      const shell = await mount(root, { historyFile: file });

      expect(shell.screen()).toContain('history:');
      await shell.submit('config list');
      expect(shell.screen()).toMatch(/project\s+acme-demo/);
    });

    it('should list the lines of the session with `history`', async () => {
      const shell = await mount(root);

      await shell.submit('config list');
      await shell.submit('history');

      const rows = shell.rows();
      expect(rows.some((row) => /^ 1\s+config list\s/.test(row))).toBe(true);
      expect(rows.some((row) => /^ 2\s+history\s/.test(row))).toBe(true);
    });

    it('should end with 0 on `exit`, and on Ctrl-D at an empty line', async () => {
      const typed = await mount(root);
      await typed.type('exit');
      await typed.press(KEYS.enter);
      expect(await typed.app.exited).toBe(0);

      const eof = await mount(root);
      await eof.press(ctrl('d'));
      expect(await eof.app.exited).toBe(0);
      expect(eof.term.screen.alternate).toBe(false);
    });

    it('should end with 130 on Ctrl-C, which is the runner’s', async () => {
      const shell = await mount(root);

      await shell.press(ctrl('c'));

      expect(await shell.app.exited).toBe(130);
    });
  });
}
