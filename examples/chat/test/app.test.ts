import { MODELS } from '../src/assistant.ts';
import {
  appOptions,
  COMMANDS,
  completeCommand,
  type Environment,
  EnvironmentContext,
  KEYS_HINT,
  REPLYING_HINT,
  SAVE_FILE,
  SHIFT_KEYS_HINT,
  slashFooter,
} from '../src/chat.ts';
import * as jsx from '../src/root.tsx';
import * as tag from '../src/root.ui.ts';
import { type App, runApp } from '@ttylabs/sigil/app';
import { scrollControl } from '@ttylabs/sigil/components';
import { type Element, scrollBy } from '@ttylabs/sigil/element';
import { enableSelection, provideContext } from '@ttylabs/sigil/renderer';
import { createTestTerminal, ctrl, frame, KEYS, type TestTerminal } from '@ttylabs/sigil/testing';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The chat run by `runApp()` over a test terminal, once for each syntax: the markup is
 * the one thing the twins do not share, and a prop dropped from one of them is what
 * this would catch. The options are the entries' own (`appOptions`), and the assistant
 * is the real simulated one, at a pace of its own for each test, but for the replies a long
 * conversation is built from (see `assistant` below).
 */

const ESC = String.fromCharCode(0x1b);

// a reply streams over the clock, so a test that waits for one is as slow as the machine it
// is run on, which on a loaded Windows runner is several times this one
vi.setConfig({ testTimeout: 20_000 });

/**
 * Whether the assistant says a reply without waiting between its pieces, which is how a long
 * conversation is built for a test that is about reading one (SIG-1451). Off, it is the real
 * simulated assistant, clock and all.
 */
const assistant = vi.hoisted(() => ({ atOnce: false }));

vi.mock('../src/assistant.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/assistant.ts')>();
  return {
    ...real,
    async *streamReply(...[turns, options]: Parameters<typeof real.streamReply>) {
      if (assistant.atOnce) {
        yield* real.pieces(real.replyTo(turns, options.model));
      } else {
        yield* real.streamReply(turns, options);
      }
    },
  };
});

interface Mounted {
  app: App;
  press(...keys: string[]): Promise<void>;
  /** Types a message and Enter, and waits until the assistant has finished its reply. */
  say(text: string): Promise<string>;
  screen(): string;
  rows(): string[];
  settle(): Promise<void>;
  term: TestTerminal;
  type(text: string): Promise<void>;
  /** Waits until the screen satisfies `test`. */
  until(test: (screen: string) => boolean, what: string): Promise<string>;
  /** Waits until nothing is arriving and the screen has stopped changing. */
  idle(): Promise<string>;
}

const mounted: Mounted[] = [];
const dirs: string[] = [];

afterEach(async () => {
  assistant.atOnce = false;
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
  const dir = mkdtempSync(join(tmpdir(), 'sigil-chat-'));
  dirs.push(dir);
  return dir;
}

interface MountOptions extends Partial<Environment> {
  colorLevel?: 0 | 1 | 2 | 3;
  colorScheme?: 'dark' | 'light';
  columns?: number;
  /** Whether the app reports the mouse, which is what `--mouse` hands `runApp()`. */
  mouse?: boolean;
  rows?: number;
}

async function mount(
  root: { App: () => Element; stylesheet: string },
  opts: MountOptions = {}
): Promise<Mounted> {
  const term = createTestTerminal({
    colorLevel: opts.colorLevel ?? 0,
    columns: opts.columns ?? 80,
    rows: opts.rows ?? 30,
  });
  const env: Environment = {
    directory: opts.directory ?? scratch(),
    historyFile: undefined,
    pace: 0,
    ...opts,
  };
  const app = runApp(() => provideContext(EnvironmentContext, env, root.App), {
    ...appOptions,
    colorScheme: opts.colorScheme,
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
    async idle() {
      let before = '';
      let same = 0;
      for (let i = 0; i < 300; i++) {
        await settle();
        const now = screen();
        same = now === before && now.includes(KEYS_HINT) ? same + 1 : 0;
        if (same >= 3) {
          return now;
        }
        before = now;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
      throw new Error(`Timed out waiting for the reply to finish. The screen:\n${screen()}`);
    },
    async press(...keys) {
      for (const key of keys) {
        await term.press(key);
        await settle();
      }
    },
    rows: () => term.viewport,
    async say(text) {
      await it.type(text);
      await it.press(KEYS.enter);
      return it.idle();
    },
    screen,
    settle,
    term,
    async type(text) {
      await it.press(...text);
    },
    async until(test, what) {
      for (let i = 0; i < 300; i++) {
        await settle();
        if (test(screen())) {
          return screen();
        }
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
      throw new Error(`Timed out waiting for ${what}. The screen:\n${screen()}`);
    },
  };
  mounted.push(it);
  await it.until((s) => s.includes(KEYS_HINT), 'the first frame');
  return it;
}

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

/** The first element in a tree with a class. */
function findByClass(root: Element, name: string): Element {
  const stack: Element[] = [root];
  for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
    if (at.classes.includes(name)) {
      return at;
    }
    stack.push(...at.children);
  }
  throw new Error(`No element has the class ${name}`);
}

/** How many messages are built: the boxes of a bubble or of a note, wherever they are in the tree. */
function builtMessages(app: App): number {
  let count = 0;
  const stack: Element[] = [app.view.root];
  for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
    if (at.classes.includes('message') || at.classes.includes('note')) {
      count++;
    }
    stack.push(...at.children);
  }
  return count;
}

/** A bubble as the screen shows it: where its border is, and what is inside. */
interface Bubble {
  /** Rows between the borders whose sides are not both there, which is a bubble cut at its edge. */
  readonly cut: number;
  readonly left: number;
  readonly lines: string[];
  readonly right: number;
  readonly top: number;
}

/** Every bubble whose top and bottom border are both on screen, read off its corners. */
function bubbles(rows: readonly string[]): Bubble[] {
  const found: Bubble[] = [];
  rows.forEach((row, top) => {
    for (const corner of row.matchAll(/╭─*╮/g)) {
      const left = corner.index;
      const right = left + corner[0].length - 1;
      const lines: string[] = [];
      let cut = 0;
      for (const below of rows.slice(top + 1)) {
        if (below[left] === '╰' && below[right] === '╯') {
          found.push({ cut, left, lines, right, top });
          break;
        }
        if (below[left] !== '│' || below[right] !== '│') {
          cut++;
        }
        lines.push(below.slice(left + 1, right).trim());
      }
    }
  });
  return found;
}

/** What a row says, with the scrollbar's column and the space round it taken off. */
function said(row: string | undefined): string {
  return (row ?? '').replace(/[█│]\s*$/, '').trim();
}

/** The words of the newest bubble, as one line: a wrap at the bubble's edge is not a break. */
function newest(rows: readonly string[]): string {
  return (bubbles(rows).at(-1)?.lines ?? []).join(' ');
}

/** The row the prompt is on. */
function promptRow(rows: readonly string[]): number {
  return rows.findLastIndex((row) => row.startsWith(' > ') || row === ' >');
}

for (const [syntax, root] of [
  ['JSX', jsx],
  ['ui tag', tag],
] as const) {
  describe(`the chat, in ${syntax}`, () => {
    it('should draw the header, a note, the prompt and the keys', async () => {
      const chat = await mount(root);

      const rows = chat.rows();
      expect(rows[0]).toContain('chat');
      expect(rows[0]).toContain('sigil-1');
      expect(chat.screen()).toContain('A simulated assistant');
      expect(rows[promptRow(rows)]).toBe(' >');
      expect(rows[promptRow(rows) + 1]).toContain(KEYS_HINT);
    });

    describe('a conversation', () => {
      it('should put your message on the right, as wide as its words, and the reply on the left', async () => {
        const chat = await mount(root, { columns: 80 });
        await chat.say('hi there');

        const [yours, theirs] = bubbles(chat.rows());
        expect(yours?.lines).toEqual(['hi there']);
        // as wide as the words and the room round them: two for the border, two for the padding
        expect((yours?.right as number) - (yours?.left as number) + 1).toBe('hi there'.length + 4);
        // against the right edge: the margin, then the scrollbar's column
        expect(yours?.right).toBe(77);
        // and the reply against the left, one in for the margin
        expect(theirs?.left).toBe(1);
        expect(theirs?.lines.join(' ')).toContain('simulated assistant');
        // under a label that says who it is
        const rows = chat.rows();
        expect(said(rows[(yours?.top as number) - 1])).toBe('you');
        expect(said(rows[(theirs?.top as number) - 1])).toBe('sigil-1');
      });

      it('should wrap a reply at four fifths of the width and no further', async () => {
        const chat = await mount(root, { columns: 80, rows: 40 });
        await chat.say('write me some code');

        const reply = bubbles(chat.rows()).at(-1);
        expect(reply).toBeDefined();
        const width = (reply?.right as number) - (reply?.left as number) + 1;
        expect(width).toBeLessThanOrEqual(0.8 * 80);
        // and is that wide, since the text is longer than a bubble holds
        expect(width).toBeGreaterThan(0.6 * 80);
      });

      it('should draw a reply as Markdown, and its code block folded inside its bubble', async () => {
        const chat = await mount(root, { columns: 60, rows: 50 });
        await chat.say('write me some code');

        const reply = bubbles(chat.rows()).at(-1);
        // bold and the list's bullets are drawn, not written as typed
        const text = (reply?.lines ?? []).join('\n');
        expect(text).toContain('Each call resets the timer');
        expect(text).not.toContain('**');
        // a bullet, which is an asterisk where the terminal cannot be trusted with the glyph
        expect(text).toMatch(/^[•*] Each call resets/m);
        // a code line wider than the bubble is folded to it, and so no row is cut at the edge
        expect(reply?.cut, 'rows with a side missing').toBe(0);
        expect(text).toContain('export function debounce');
      });

      it('should highlight a code block in a reply by the language its fence names', async () => {
        const chat = await mount(root, { colorLevel: 3, columns: 80, rows: 40 });
        await chat.say('write me some code');

        // yellow is a type, which the lexer marks and nothing else here is drawn in: the
        // accent a code block is drawn in without one is cyan. Not the word `Args`, which
        // arrives in pieces and so may be written in two
        expect(chat.term.output).toContain(`${ESC}[33m`);
      });

      it('should show the reply growing, and not all at once', async () => {
        const chat = await mount(root, { pace: 25 });
        await chat.type('hello');
        await chat.press(KEYS.enter);

        const early = await chat.until((s) => s.includes('canned'), 'the first words');
        // the last paragraph, a second away at this pace
        expect(early).not.toContain('Or type /help');
        expect(early, 'the line says a reply is arriving').toContain(REPLYING_HINT);
        const late = await chat.until((s) => s.includes('Or type /help'), 'the rest');
        // a screen is as long as it is whatever is on it, so it is the words that are counted
        expect(late.replaceAll(/\s/g, '').length).toBeGreaterThan(
          early.replaceAll(/\s/g, '').length
        );
        await chat.idle();
        expect(chat.screen()).toContain(KEYS_HINT);
      });

      it('should answer a message sent while a reply is arriving once it has finished', async () => {
        const chat = await mount(root, { pace: 20, rows: 50 });
        await chat.type('hello');
        await chat.press(KEYS.enter);
        await chat.until((s) => s.includes('canned'), 'the first words');
        await chat.type('table');
        await chat.press(KEYS.enter);
        // yours is in the transcript at once, under a reply that has not finished, and the
        // answer to it is not begun: one reply at a time
        expect(bubbles(chat.rows())).toHaveLength(3);
        expect(chat.screen()).not.toContain('thinking...');
        await chat.idle();

        const found = bubbles(chat.rows());
        // yours, the reply to it, then the one sent in the middle and the reply to that
        expect(found.map((b) => b.lines.join(' ').slice(0, 12))).toEqual([
          'hello',
          'Hello! I am ',
          'table',
          'Here is how ',
        ]);
      });

      it('should stop a reply on Escape, say so, and go on to the next message', async () => {
        // a reply that is hundreds of pieces long, so that the end of it is seconds away
        // whatever the machine; the next is the short model's, which is a paragraph
        const chat = await mount(root, { pace: 40, rows: 60 });
        await chat.type('write me some code');
        await chat.press(KEYS.enter);
        await chat.until((s) => s.includes('debounce'), 'the first words');
        await chat.type('/model sigil-mini');
        await chat.press(KEYS.enter);
        await chat.type('hello');
        await chat.press(KEYS.enter);
        await chat.press(KEYS.escape);
        const done = await chat.idle();

        expect(done).toContain('sigil-1 (stopped)');
        // cut, so the end of the code reply is not there
        expect(done).not.toContain('leading edge');
        // and the message after it was answered
        expect(newest(chat.rows())).toContain('canned and I need no network');
      });
    });

    describe('the transcript', () => {
      it('should end at the newest reply, just above the prompt', async () => {
        const chat = await mount(root, { rows: 24 });
        await chat.say('write me some code');
        await chat.say('hello');

        const rows = chat.rows();
        const last = bubbles(rows).at(-1);
        expect(last?.lines.join(' ')).toContain('message to me');
        // the bubble's bottom border is the last row of the box, a margin above the line
        const bottom = (last?.top as number) + (last?.lines.length as number) + 1;
        expect(promptRow(rows) - bottom).toBeLessThanOrEqual(2);
        expect(rows[0]).not.toContain('scrolled up');
      });

      it('should stop following when you scroll up, and follow again at the end', async () => {
        const chat = await mount(root, { pace: 3, rows: 24 });
        await chat.say('write me some code');
        await chat.type('hello');
        await chat.press(KEYS.enter);
        await chat.until((s) => s.includes('canned'), 'the first words');
        await chat.press(KEYS.pageUp);

        const paused = chat.rows();
        expect(paused[0]).toContain('scrolled up: PageDown follows');
        await chat.idle();
        // what was on screen when it was scrolled is still there as the reply fills in
        // below it: the top of the screen, which the reply grew away from, did not move
        expect(chat.rows().slice(1, 6).map(said)).toEqual(paused.slice(1, 6).map(said));
        expect(newest(chat.rows())).not.toContain('message to me');

        for (let i = 0; i < 10 && chat.rows()[0]?.includes('scrolled up'); i++) {
          await chat.press(KEYS.pageDown);
        }
        expect(chat.rows()[0]).not.toContain('scrolled up');
        expect(newest(chat.rows())).toContain('message to me');
      });

      it('should stay where it is when a queued reply starts under a reader who scrolled up', async () => {
        const chat = await mount(root, { pace: 15, rows: 24 });
        await chat.say('write me some code');
        await chat.say('hello');
        await chat.type('hello');
        await chat.press(KEYS.enter);
        await chat.until((s) => s.includes('canned'), 'the first words');
        // one waiting its turn, whose reply starts when this one is done
        await chat.type('table');
        await chat.press(KEYS.enter);
        await chat.press(KEYS.pageUp);
        const paused = chat.rows();
        expect(paused[0]).toContain('scrolled up');
        await chat.idle();

        expect(chat.rows()[0]).toContain('scrolled up');
        expect(chat.rows().slice(1, 6).map(said)).toEqual(paused.slice(1, 6).map(said));
      });

      it('should stop following when the wheel scrolls up over the transcript, and follow again at the end', async () => {
        // the wheel is the box's own (`wireWheel()`), and what the chat owes it is the
        // mouse, which `--mouse` turns on: the reader who scrolls with the wheel by
        // habit pauses the follow the way PageUp does (SIG-856)
        const chat = await mount(root, { mouse: true, rows: 24 });
        await chat.say('write me some code');
        expect(chat.rows()[0]).not.toContain('scrolled up');
        const end = chat.rows().slice(1, 6).map(said);

        await chat.press(wheel('up', 20, 10));
        expect(chat.rows()[0]).toContain('scrolled up: PageDown follows');
        expect(chat.rows().slice(1, 6).map(said), 'the notch moved the transcript').not.toEqual(
          end
        );

        for (let i = 0; i < 20 && chat.rows()[0]?.includes('scrolled up'); i++) {
          await chat.press(wheel('down', 20, 10));
        }
        expect(chat.rows()[0]).not.toContain('scrolled up');
        expect(chat.rows().slice(1, 6).map(said)).toEqual(end);
      });

      it('should stay where the wheel left it while a reply arrives', async () => {
        const chat = await mount(root, { mouse: true, pace: 15, rows: 24 });
        await chat.say('write me some code');
        await chat.type('hello');
        await chat.press(KEYS.enter);
        await chat.until((s) => s.includes('canned'), 'the first words');
        await chat.press(wheel('up', 20, 10));
        const paused = chat.rows();
        expect(paused[0]).toContain('scrolled up');
        await chat.idle();

        expect(chat.rows()[0]).toContain('scrolled up');
        expect(chat.rows().slice(1, 6).map(said)).toEqual(paused.slice(1, 6).map(said));
      });

      it('should copy what a drag selects over OSC 52, and go on scrolling with the wheel', async () => {
        // the mouse is reported, so the terminal no longer selects: the app does, and
        // copies when the button is let go. The wheel is the same session's (SIG-856)
        const chat = await mount(root, { mouse: true, rows: 24 });
        await chat.say('write me some code');
        // back to the message, which a reply this long has scrolled out of sight
        const where = (): number =>
          chat.rows().findIndex((row) => row.includes('write me some code'));
        for (let i = 0; i < 20 && where() < 0; i++) {
          await chat.press(wheel('up', 20, 10));
        }
        const y = where();
        expect(y, 'the wheel brought the message back').toBeGreaterThan(0);
        const x = (chat.rows()[y] ?? '').indexOf('write me some code');

        await chat.press(...drag({ x, y }, { x: x + 'write me some code'.length - 1, y }));
        expect(chat.term.screen.clipboard).toEqual([
          { selection: 'c', text: 'write me some code' },
        ]);

        const before = chat.rows();
        await chat.press(wheel('down', 20, 10));
        expect(chat.rows(), 'the wheel still scrolls after a selection').not.toEqual(before);
        expect(chat.term.screen.clipboard, 'and a notch copies nothing').toHaveLength(1);
      });

      it('should copy a rectangle with alt held, and nothing for a click', async () => {
        const chat = await mount(root, { mouse: true, rows: 24 });
        await chat.say('write me some code');
        for (let i = 0; i < 20 && !chat.rows().some((r) => r.includes('write me some code')); i++) {
          await chat.press(wheel('up', 20, 10));
        }
        const y = chat.rows().findIndex((row) => row.includes('write me some code'));
        const x = (chat.rows()[y] ?? '').indexOf('write me some code');

        await chat.press(`${ESC}[<0;${x + 1};${y + 1}M`, `${ESC}[<0;${x + 1};${y + 1}m`);
        expect(chat.term.screen.clipboard, 'a click selects nothing').toEqual([]);

        // alt is bit 8 of the report: a block of the first four columns over three rows
        await chat.press(
          `${ESC}[<8;${x + 1};${y}M`,
          `${ESC}[<40;${x + 4};${y + 2}M`,
          `${ESC}[<8;${x + 4};${y + 2}m`
        );
        const copied = chat.term.screen.clipboard.at(-1)?.text ?? '';
        expect(copied.split('\n'), 'one column range from every row').toHaveLength(3);
        expect(copied.split('\n')[1]).toBe('writ');
      });

      it('should copy only for the release that ends a drag', async () => {
        const chat = await mount(root, { mouse: true, rows: 24 });
        await chat.say('write me some code');
        for (let i = 0; i < 20 && !chat.rows().some((r) => r.includes('write me some code')); i++) {
          await chat.press(wheel('up', 20, 10));
        }
        const y = chat.rows().findIndex((row) => row.includes('write me some code'));
        const x = (chat.rows()[y] ?? '').indexOf('write me some code');
        await chat.press(...drag({ x, y }, { x: x + 4, y }));
        expect(chat.term.screen.clipboard).toHaveLength(1);

        // a release no press of ours began, and one whose press had shift held
        await chat.press(`${ESC}[<0;${x + 1};${y + 1}m`);
        await chat.press(`${ESC}[<4;${x + 1};${y + 1}M`, `${ESC}[<0;${x + 1};${y + 1}m`);
        expect(chat.term.screen.clipboard, 'the selection is not copied again').toHaveLength(1);
      });

      it('should leave the key hint under the line out of what a drag copies', async () => {
        const chat = await mount(root, { mouse: true, rows: 24 });
        const y = chat.rows().findIndex((row) => row.includes(KEYS_HINT));
        expect(y, 'the hint is drawn').toBeGreaterThan(0);
        const x = (chat.rows()[y] ?? '').indexOf(KEYS_HINT);
        await chat.press(...drag({ x, y }, { x: x + KEYS_HINT.length - 1, y }));
        expect(chat.term.screen.clipboard, 'the hint copies as nothing').toEqual([]);

        // and the one a slash command draws in its place, which is the same element
        await chat.type('/model');
        const slash = chat.rows().findIndex((row) => row.includes('/model [model]'));
        expect(slash, 'the command usage is drawn').toBeGreaterThan(0);
        const sx = (chat.rows()[slash] ?? '').indexOf('/model');
        await chat.press(...drag({ x: sx, y: slash }, { x: sx + 30, y: slash }));
        expect(chat.term.screen.clipboard).toEqual([]);
      });

      it('should leave the header out of what a drag copies', async () => {
        const chat = await mount(root, { mouse: true, rows: 24 });
        await chat.press(...drag({ x: 0, y: 0 }, { x: 30, y: 0 }));
        expect(chat.rows()[0]).toContain('chat');
        expect(chat.term.screen.clipboard, 'the header is chrome, so it copies as nothing').toEqual(
          []
        );
      });

      it('should follow the end again when you send a message', async () => {
        const chat = await mount(root, { rows: 24 });
        await chat.say('write me some code');
        await chat.press(KEYS.pageUp);
        expect(chat.rows()[0]).toContain('scrolled up');
        await chat.say('hello');

        expect(chat.rows()[0]).not.toContain('scrolled up');
        expect(newest(chat.rows())).toContain('message to me');
      });

      it('should hold your bubble against the right edge while a reply streams, on a screen wider than the reply', async () => {
        // wider than any line of the note or the reply, which is the case where the
        // transcript's column used to be as wide as its widest bubble: your bubble sat at
        // that column's edge and slid right with every word the reply added
        const chat = await mount(root, { columns: 160, pace: 5, rows: 40 });
        await chat.type('hello there');
        await chat.press(KEYS.enter);

        const seen = new Set<string>();
        for (let i = 0; i < 300; i++) {
          await chat.settle();
          const [yours, theirs] = bubbles(chat.rows());
          if (yours !== undefined) {
            seen.add(`you ${yours.left}-${yours.right}`);
          }
          if (theirs !== undefined) {
            seen.add(`reply ${theirs.left}-${theirs.right}`);
          }
          if (chat.screen().includes(KEYS_HINT) && newest(chat.rows()).includes('message to me')) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 5));
        }

        // one place for each from the first frame to the last: the reply grew down, not
        // sideways, and your bubble never moved
        expect([...seen].sort()).toEqual(['reply 1-124', 'you 143-157']);
      });

      it('should keep a word longer than the screen inside its bubble, and every bubble on screen', async () => {
        const chat = await mount(root, { columns: 60, rows: 70 });
        const url = `https://example.com/${'a/very/long/path/'.repeat(8)}index.html`;
        await chat.say(url);
        await chat.say('hello');

        const found = bubbles(chat.rows());
        // the words that were sent, broken at the bubble's edge and all of them there
        expect(found[0]?.lines.join('')).toBe(url);
        for (const bubble of found) {
          expect(bubble.cut, 'rows with a side missing').toBe(0);
          expect(bubble.right).toBeLessThan(60);
        }
        // and the reply to what came after it is on screen, and on the left
        expect(found.at(-1)?.left).toBe(1);
      });

      it('should lay the bubbles out again when the window is resized, folding code to the new width', async () => {
        const chat = await mount(root, { columns: 90, rows: 60 });
        await chat.say('write me some code');
        const wide = (bubbles(chat.rows()).at(-1)?.lines ?? []).length;

        chat.term.resize(50, 60);
        await chat.until(
          (s) =>
            bubbles(s.split('\n')).every((b) => b.right - b.left + 1 <= 0.8 * 50) &&
            bubbles(s.split('\n')).length > 0,
          'narrow bubbles'
        );
        const after = bubbles(chat.rows());
        const reply = after.at(-1);
        expect(reply?.cut, 'rows with a side missing').toBe(0);
        expect((reply?.right as number) - (reply?.left as number) + 1).toBeLessThanOrEqual(40);
        // narrower, so taller: the same words took more rows
        expect(reply?.lines.length).toBeGreaterThan(wide);
        // and nothing was lost to the fold
        expect((reply?.lines ?? []).join('')).toContain('timer');
      });
    });

    describe('a long conversation (SIG-857)', () => {
      /**
       * Sends a message and has it answered before this returns, with no wait on the clock:
       * the line and its Enter are one read from the terminal, and the reply is all there by the
       * time the app has drawn. A conversation that is already long is what these tests are
       * about, and typing one a key at a time was most of their time (SIG-1451).
       */
      async function exchange(chat: Mounted, message: string): Promise<void> {
        assistant.atOnce = true;
        await chat.press(message + KEYS.enter);
        assistant.atOnce = false;
        // the line says it is replying for as long as it is, and a window that could not make
        // up its mind about what to build would go on drawing another screen every frame
        const answered = chat.screen();
        expect(chat.rows()[promptRow(chat.rows())], 'the line was sent').toBe(' >');
        expect(answered, 'the reply is finished').toContain(KEYS_HINT);
        for (let i = 0; i < 3; i++) {
          await frame(chat.app);
          expect(chat.screen(), 'the screen is still').toBe(answered);
        }
      }

      /**
       * A conversation of `replies` messages and the short model's answers to them, each
       * message its own words so that a bubble on screen says which it is.
       */
      async function converse(chat: Mounted, replies: number): Promise<void> {
        await exchange(chat, '/model sigil-mini');
        for (let i = 0; i < replies; i++) {
          await exchange(chat, `message ${i}`);
        }
      }

      it('should build only the messages near the view, and not the whole conversation', async () => {
        const chat = await mount(root, { rows: 24 });
        await converse(chat, 40);

        // a note, and a message and its reply forty times over
        const everything = 1 + 2 * 40 + 1;
        expect(builtMessages(chat.app)).toBeGreaterThan(0);
        expect(builtMessages(chat.app), 'messages built').toBeLessThan(everything / 3);
        // and the end of it is what is on screen
        expect(chat.screen()).toContain('message 39');
        expect(newest(chat.rows())).toMatch(/good question|better answer/);
      });

      it('should read back to the first message, and build the ones it reaches', async () => {
        const chat = await mount(root, { rows: 24 });
        await converse(chat, 30);

        for (let i = 0; i < 60 && !chat.screen().includes('message 0'); i++) {
          await chat.press(KEYS.pageUp);
        }
        const top = chat.screen();
        expect(top, 'the first message is reachable').toContain('message 0');
        expect(top).toContain('scrolled up: PageDown follows');
        // and what is not near the top is not built
        expect(builtMessages(chat.app), 'messages built').toBeLessThan(25);
        expect(top).not.toContain('message 29');

        for (let i = 0; i < 80 && chat.rows()[0]?.includes('scrolled up'); i++) {
          await chat.press(KEYS.pageDown);
        }
        expect(chat.rows()[0]).not.toContain('scrolled up');
        expect(chat.screen()).toContain('message 29');
      });

      it('should scroll through a long conversation leaving no message out and no bubble cut', async () => {
        const chat = await mount(root, { rows: 24 });
        await converse(chat, 30);

        const seen = new Set<number>();
        const note = (): void => {
          for (const found of bubbles(chat.rows())) {
            expect(found.cut, 'rows with a side missing').toBe(0);
          }
          for (const row of chat.rows()) {
            for (const word of row.matchAll(/message (\d+)/g)) {
              seen.add(Number(word[1]));
            }
          }
        };
        note();
        for (let i = 0; i < 80 && !seen.has(0); i++) {
          await chat.press(KEYS.pageUp);
          note();
        }
        // every message was on screen at some page of the way up: nothing was left a gap
        expect([...seen].sort((x, y) => x - y)).toEqual(Array.from({ length: 30 }, (_, i) => i));
      });

      it('should finish a reply that is out of the window, and show it whole when it is reached', async () => {
        // the one conversation here that is typed a key at a time and streamed over the
        // clock, so that a long one built the way a reader builds it is still covered
        const chat = await mount(root, { pace: 4, rows: 24 });
        await chat.type('/model sigil-mini');
        await chat.press(KEYS.enter);
        for (let i = 0; i < 14; i++) {
          await chat.say(`message ${i}`);
        }
        await chat.type('one more');
        await chat.press(KEYS.enter);
        // read back a long way, so the reply arriving at the end is not built
        for (let i = 0; i < 12; i++) {
          await chat.press(KEYS.pageUp);
        }
        const before = chat.rows();
        expect(before[0]).toContain('scrolled up');
        await chat.idle();
        expect(chat.rows().slice(1, 6).map(said), 'the reader stays where they were').toEqual(
          before.slice(1, 6).map(said)
        );

        for (let i = 0; i < 80 && chat.rows()[0]?.includes('scrolled up'); i++) {
          await chat.press(KEYS.pageDown);
        }
        const reached = chat.rows();
        expect(reached[0]).not.toContain('scrolled up');
        expect(newest(reached)).toMatch(/answer to it\.|screen is doing:/);
        expect(chat.screen()).toContain('one more');
      });

      it('should build nothing of a conversation that was cleared', async () => {
        const chat = await mount(root, { rows: 24 });
        await converse(chat, 20);
        await chat.say('/clear');

        expect(chat.screen()).toContain('The conversation is cleared.');
        expect(chat.screen()).not.toContain('message 19');
        expect(builtMessages(chat.app)).toBe(1);
        // and the next message starts from the top of what is left
        await chat.say('message again');
        expect(chat.screen()).toContain('message again');
        expect(builtMessages(chat.app)).toBe(3);
      });

      it('should stay on the message the reader was on when a long conversation is made narrower', async () => {
        const chat = await mount(root, { columns: 90, rows: 24 });
        await converse(chat, 30);
        await chat.press(KEYS.pageUp);
        const asked = /message \d+/.exec(chat.rows().slice(1).join('\n'))?.[0];
        expect(asked, 'a message on screen').toBeDefined();

        // every reply is taller by the fold, so the end is further off than the old content
        // says: an offset written before the layout has the new heights is clamped to the old
        // end, which is following again
        chat.term.resize(50, 24);
        await chat.until((s) => s.includes(asked as string), 'the same message');
        await chat.settle();
        expect(chat.rows()[0], 'still reading back').toContain('scrolled up');
      });

      it('should not move what the reader sees when a message above it is built and measured', async () => {
        // replies of code and tables, whose height is not what their source says
        const chat = await mount(root, { columns: 90, rows: 24 });
        for (let i = 0; i < 10; i++) {
          await exchange(chat, i % 2 === 0 ? `show me code ${i}` : `compare table ${i}`);
        }
        await chat.press(KEYS.pageUp);
        // every height kept was for the old width, so the messages that scrolling up builds
        // are guessed at until the layout has seen them
        chat.term.resize(50, 24);
        await chat.until((s) => s.includes('scrolled up'), 'the narrow window');
        await chat.settle();

        const viewport = scrollControl(findByClass(chat.app.view.root, 'transcript'))?.viewport;
        expect(viewport, 'the scroll box').toBeDefined();
        // three rows at a time, a long way: up through messages nothing has measured
        for (let step = 0; step < 100 && (viewport?.scroll?.y ?? 0) > 0; step++) {
          const before = chat.rows().slice(1, 10).map(said);
          const was = viewport?.scroll?.y ?? 0;
          if (viewport) {
            scrollBy(viewport, 0, -3);
          }
          await chat.settle();
          // what was at the top is three rows down, whatever was built above meanwhile: the
          // offset moves by more than that when a message above turned out another height,
          // and the screen does not
          const moved = Math.min(3, was);
          expect(
            chat
              .rows()
              .slice(1 + moved, 10)
              .map(said),
            `step ${step}`
          ).toEqual(before.slice(0, 9 - moved));
        }
        expect(chat.screen(), 'read up to the first message').toContain('show me code 0');
      });

      it('should keep the reader where they are when the window is made narrower', async () => {
        const chat = await mount(root, { columns: 90, rows: 24 });
        await converse(chat, 30);
        for (let i = 0; i < 10; i++) {
          await chat.press(KEYS.pageUp);
        }
        const before = bubbles(chat.rows()).find((b) => /^message \d+/.test(b.lines.join(' ')));
        const which = /^message \d+/.exec(before?.lines.join(' ') ?? '')?.[0];
        expect(which, 'a message to hold on to').toBeDefined();

        chat.term.resize(50, 24);
        await chat.until((s) => s.includes(which as string), 'the message the reader was on');
        expect(chat.rows()[0]).toContain('scrolled up');
        for (const found of bubbles(chat.rows())) {
          expect(found.cut, 'rows with a side missing').toBe(0);
        }
      });
    });

    describe('the colour of a bubble', () => {
      it('should draw each name and its border in its colour, with nothing behind the words', async () => {
        for (const colorScheme of ['dark', 'light'] as const) {
          const chat = await mount(root, { colorLevel: 1, colorScheme });
          await chat.say('hi');

          const output = chat.term.output;
          // a colour in front of a name, and still in force at the top border under it:
          // only cursor moves come between the two, since the frame does not say a colour
          // twice. Cyan, SGR 36, for you, and magenta, 35, for the assistant
          const named = (sgr: number, name: string): RegExp =>
            new RegExp(`${ESC}\\[(?:[0-9;]*;)?${sgr}m${name}(?:[^${ESC}]|${ESC}\\[[0-9]*[A-H])*╭`);
          expect(output, colorScheme).toMatch(named(36, 'you'));
          expect(output, colorScheme).toMatch(named(35, 'sigil-1'));
          // and no background at all, of either intensity
          expect(output, colorScheme).not.toMatch(
            new RegExp(`${ESC}\\[(?:[0-9;]*;)?(?:4[0-7]|10[0-7])m`)
          );
        }
      });

      it('should draw no colour at level 0, where the side and the border say who spoke', async () => {
        const chat = await mount(root, { colorLevel: 0 });
        await chat.say('hi');

        expect(chat.term.output).not.toMatch(new RegExp(`${ESC}\\[[0-9;]*m`));
        const [yours, theirs] = bubbles(chat.rows());
        expect((yours?.left as number) > (theirs?.left as number)).toBe(true);
      });
    });

    describe('the prompt', () => {
      it('should recall what you typed with Up, and not what the assistant said', async () => {
        const chat = await mount(root);
        await chat.say('first message');
        await chat.say('second message');

        await chat.press(KEYS.up);
        expect(chat.rows()[promptRow(chat.rows())]).toContain('> second message');
        await chat.press(KEYS.up);
        expect(chat.rows()[promptRow(chat.rows())]).toContain('> first message');
        await chat.press(KEYS.down, KEYS.down);
        expect(chat.rows()[promptRow(chat.rows())]).toBe(' >');
      });

      it('should keep the history in a file, which another session reads', async () => {
        const file = join(scratch(), 'history');
        const chat = await mount(root, { historyFile: file });
        await chat.say('remember this');
        await chat.say('/help');

        expect(
          readFileSync(file, 'utf-8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as string)
        ).toEqual(['remember this', '/help']);
        const again = await mount(root, { historyFile: file });
        await again.press(KEYS.up);
        expect(again.rows()[promptRow(again.rows())]).toContain('> /help');
      });

      it('should start a new line on Alt-Enter and send both on Enter', async () => {
        const chat = await mount(root);
        await chat.type('first line');
        await chat.press(KEYS.escape + KEYS.enter);
        await chat.type('second line');
        const before = chat.rows();

        expect(before[promptRow(before)]).toContain('> first line');
        expect(before[promptRow(before) + 1]).toContain('... second line');
        await chat.press(KEYS.enter);
        const sent = await chat.idle();

        const [yours] = bubbles(chat.rows());
        expect(yours?.lines).toEqual(['first line', 'second line']);
        expect(sent).not.toContain('... ');
        // and the whole of it is one entry in the history, which Up brings back whole
        await chat.press(KEYS.up);
        expect(chat.rows()[promptRow(chat.rows())]).toContain('> first line');
        expect(chat.rows()[promptRow(chat.rows()) + 1]).toContain('... second line');
      });

      describe('Shift-Enter (SIG-859)', () => {
        /** What a terminal that speaks the Kitty keyboard protocol answers the query with. */
        const GRANTED = `${ESC}[?0u`;
        /** And what it sends for Shift-Enter once it has been asked. */
        const SHIFT_ENTER = `${ESC}[13;2u`;

        it('should ask the terminal for the protocol, and say Alt-Enter until it answers', async () => {
          const chat = await mount(root);

          expect(chat.term.output).toContain(`${ESC}[?u`);
          expect(chat.screen()).toContain(KEYS_HINT);
          expect(chat.screen()).not.toContain(SHIFT_KEYS_HINT);
        });

        it('should say Shift-Enter once the terminal has granted the protocol, and start a new line on it', async () => {
          const chat = await mount(root);
          await chat.press(GRANTED);
          await chat.until((s) => s.includes(SHIFT_KEYS_HINT), 'the footer to name Shift-Enter');
          expect(chat.screen()).not.toContain(KEYS_HINT);

          await chat.type('first line');
          await chat.press(SHIFT_ENTER);
          await chat.type('second line');
          const before = chat.rows();
          expect(before[promptRow(before)]).toContain('> first line');
          expect(before[promptRow(before) + 1]).toContain('... second line');

          await chat.press(KEYS.enter);
          await chat.until(() => bubbles(chat.rows()).length >= 2, 'the reply to start');
          expect(bubbles(chat.rows())[0]?.lines).toEqual(['first line', 'second line']);
        });

        // legacy Alt-Enter, and what a terminal that granted the protocol sends for it
        it.each([
          ['an escape and a return', KEYS.escape + KEYS.enter],
          ['CSI 13;3u', `${ESC}[13;3u`],
        ])(
          'should keep Alt-Enter working where Shift-Enter is heard, as %s',
          async (_name, altEnter) => {
            const chat = await mount(root);
            await chat.press(GRANTED);
            await chat.until((s) => s.includes(SHIFT_KEYS_HINT), 'the footer to name Shift-Enter');

            await chat.type('first line');
            await chat.press(altEnter);
            await chat.type('second line');
            const rows = chat.rows();
            expect(rows[promptRow(rows) + 1]).toContain('... second line');
          }
        );

        it('should send on a plain Enter in a terminal that never answers, as it always did', async () => {
          const chat = await mount(root);
          await chat.say('hello');
          expect(bubbles(chat.rows())[0]?.lines).toEqual(['hello']);
          expect(chat.screen()).toContain(KEYS_HINT);
        });
      });

      it('should not send a trailing blank line, and not send nothing', async () => {
        const chat = await mount(root);
        await chat.type('only line');
        await chat.press(KEYS.escape + KEYS.enter);
        await chat.press(KEYS.enter);
        await chat.idle();
        expect(bubbles(chat.rows())[0]?.lines).toEqual(['only line']);

        await chat.press(KEYS.enter);
        await chat.press(KEYS.escape + KEYS.enter);
        await chat.press(KEYS.enter);
        await chat.settle();
        expect(bubbles(chat.rows())).toHaveLength(2);
      });

      it('should trim a message at both ends, and keep the indentation of a later line', async () => {
        const chat = await mount(root);
        await chat.say('   hello   ');

        const [yours] = bubbles(chat.rows());
        expect(yours?.lines).toEqual(['hello']);
        // as wide as the word, so neither end kept a space the layout would have drawn
        expect((yours?.right as number) - (yours?.left as number) + 1).toBe('hello'.length + 4);

        await chat.type('  if (x) {');
        await chat.press(KEYS.escape + KEYS.enter);
        await chat.type('  return');
        await chat.press(KEYS.escape + KEYS.enter);
        await chat.type('}  ');
        await chat.press(KEYS.enter);
        await chat.idle();
        const code = bubbles(chat.rows()).find((bubble) => bubble.lines[0]?.startsWith('if'));
        // `lines` is trimmed by the helper, so the indentation is read off the screen
        const rows = chat.rows();
        const left = (code?.left as number) + 2;
        expect(rows[(code?.top as number) + 1]?.slice(left)).toMatch(/^if \(x\) \{ /);
        expect(rows[(code?.top as number) + 2]?.slice(left)).toMatch(/^  return /);
      });

      it('should send a slash after a leading space as words, without the space', async () => {
        const chat = await mount(root);
        await chat.say(' /help');

        const [yours] = bubbles(chat.rows());
        expect(yours?.lines).toEqual(['/help']);
        expect((yours?.right as number) - (yours?.left as number) + 1).toBe('/help'.length + 4);
        // a message, so no command ran
        expect(chat.screen()).not.toContain('Esc stops a reply');
      });

      it('should read a command written over several rows as words', async () => {
        const chat = await mount(root);
        await chat.type('/model');
        await chat.press(KEYS.escape + KEYS.enter);
        await chat.type('sigil-mini');
        await chat.press(KEYS.enter);
        await chat.settle();

        // the rows are one line, and a line break is white space to the word split
        expect(chat.rows()[0]).toContain('sigil-mini');
        expect(bubbles(chat.rows())).toHaveLength(0);
      });

      it('should keep a pasted line break in the message as a space, never as a send', async () => {
        const chat = await mount(root);
        await chat.term.paste('one\ntwo');
        await chat.settle();

        expect(bubbles(chat.rows())).toHaveLength(0);
        expect(chat.rows()[promptRow(chat.rows())]).toContain('> one two');
      });
    });

    describe('the commands', () => {
      it('should offer every command on a slash, and say what each does', async () => {
        const chat = await mount(root);
        await chat.type('/');

        const screen = chat.screen();
        for (const command of COMMANDS) {
          expect(screen, `/${command.name}`).toContain(`/${command.name}`);
          expect(screen).toContain(command.desc);
        }
        // and the footer lists them too
        expect(chat.rows()[promptRow(chat.rows()) + 1]).toContain('/clear  /exit');
      });

      it('should complete a command with Tab, and show its usage in the footer', async () => {
        const chat = await mount(root);
        await chat.type('/mo');
        await chat.press(KEYS.tab);

        const rows = chat.rows();
        // a command that takes something is completed with the space that follows it, which
        // is why the models are offered and not the command again
        expect(rows[promptRow(rows)]).toContain('> /model');
        expect(rows[promptRow(rows) + 1]).toContain('/model [model]  Show the models');
        // and the models are offered for it
        for (const model of MODELS) {
          expect(chat.screen()).toContain(model.name);
        }
      });

      it('should not offer anything for a slash that is not at the start of the line', async () => {
        const chat = await mount(root);
        await chat.type('use /cl');

        expect(chat.screen()).not.toContain('Clear the conversation');
        expect(chat.rows()[promptRow(chat.rows()) + 1]).toContain(KEYS_HINT);
      });

      it('should say so for a command that is not one', async () => {
        const chat = await mount(root);
        await chat.type('/nope');
        expect(chat.rows()[promptRow(chat.rows()) + 1]).toContain('Unknown command /nope');
        await chat.press(KEYS.enter);

        expect(chat.screen()).toContain('Unknown command /nope. /help lists them.');
        expect(bubbles(chat.rows())).toHaveLength(0);
      });

      it('should list the commands on /help', async () => {
        const chat = await mount(root);
        await chat.say('/help');

        for (const command of COMMANDS) {
          expect(chat.screen()).toContain(command.desc);
        }
        expect(chat.screen()).toContain('Esc stops a reply');
      });

      it('should switch the model on /model, in the header and in the next reply', async () => {
        const chat = await mount(root);
        await chat.say('/model');
        expect(chat.screen()).toContain('* sigil-1');

        await chat.say('/model sigil-mini');
        expect(chat.rows()[0]).toContain('sigil-mini');
        await chat.say('hello');

        const reply = bubbles(chat.rows()).at(-1);
        // the short model says the first paragraph and no more
        expect(reply?.lines.join(' ')).toContain('canned and I need no network');
        expect(reply?.lines.join(' ')).not.toContain('Try asking for');
        expect(chat.screen()).toContain('sigil-mini');

        await chat.say('/model nonsense');
        expect(chat.screen()).toContain('There is no model called nonsense');
        expect(chat.rows()[0]).toContain('sigil-mini');
      });

      it('should clear the conversation on /clear, and stop a reply that is arriving', async () => {
        // at a pace that would take longer than a wait for the line to be free: a reply that
        // was not stopped is the line saying `Replying.` for seconds
        const chat = await mount(root, { pace: 40 });
        await chat.type('write me some code');
        await chat.press(KEYS.enter);
        await chat.until((s) => s.includes('debounce'), 'the first words');
        // one more waiting its turn, which a conversation that is gone has no use for
        await chat.type('hello');
        await chat.press(KEYS.enter);
        await chat.type('/clear');
        await chat.press(KEYS.enter);
        const cleared = await chat.until((s) => s.includes(KEYS_HINT), 'the line to be free');

        expect(bubbles(chat.rows())).toHaveLength(0);
        expect(cleared).toContain('The conversation is cleared.');
        expect(cleared).not.toContain('write me some code');
        // and nothing that was arriving lands in the new one
        await new Promise((resolve) => setTimeout(resolve, 200));
        await chat.settle();
        expect(chat.screen()).not.toContain('debounce');
        expect(chat.screen()).not.toContain('simulated assistant: my replies');
        expect(bubbles(chat.rows())).toHaveLength(0);
      });

      it('should write the conversation to a Markdown file on /save', async () => {
        const directory = scratch();
        const chat = await mount(root, { directory });
        await chat.say('hello');
        await chat.say('/save');
        expect(chat.screen()).toContain(`Saved 2 messages to ${SAVE_FILE}.`);

        const saved = readFileSync(join(directory, SAVE_FILE), 'utf-8');
        expect(
          saved.startsWith('**You**\n\nhello\n\n---\n\n**Assistant (sigil-1)**\n\nHello!')
        ).toBe(true);
        expect(saved.endsWith('\n')).toBe(true);
        // not what the app said about it
        expect(saved).not.toContain('Saved');

        await chat.say('/save notes.md');
        expect(readFileSync(join(directory, 'notes.md'), 'utf-8')).toBe(saved);
      });

      it('should not write a file for a conversation that has nothing in it', async () => {
        const directory = scratch();
        const chat = await mount(root, { directory });
        await chat.say('/save');

        expect(chat.screen()).toContain('There is nothing to save yet.');
        expect(existsSync(join(directory, SAVE_FILE))).toBe(false);
      });

      it('should say why a file could not be saved, and carry on', async () => {
        const chat = await mount(root, { rows: 50 });
        await chat.say('hello');
        await chat.say('/save no-such-directory/notes.md');

        expect(chat.screen()).toContain('Could not save no-such-directory/notes.md (ENOENT).');
        await chat.say('hello again');
        expect(bubbles(chat.rows())).toHaveLength(4);
      });
    });

    describe('leaving', () => {
      it('should end with 0 on /exit', async () => {
        const chat = await mount(root);
        await chat.type('/exit');
        await chat.press(KEYS.enter);

        expect(await chat.app.exited).toBe(0);
      });

      it('should end with 0 on Ctrl-D at an empty line, and not with text in it', async () => {
        const chat = await mount(root);
        await chat.type('abc');
        await chat.press(KEYS.left, ctrl('d'));
        // deletes under the caret, which is the editor's
        expect(chat.rows()[promptRow(chat.rows())]).toContain('> ab');
        await chat.press(KEYS.backspace, KEYS.backspace);
        await chat.press(KEYS.backspace, ctrl('d'));

        expect(await chat.app.exited).toBe(0);
      });

      it('should end with 130 on Ctrl-C, while a reply is arriving', async () => {
        const chat = await mount(root, { pace: 10 });
        await chat.type('write me some code');
        await chat.press(KEYS.enter);
        await chat.until((s) => s.includes('debounce'), 'the first words');
        await chat.press(ctrl('c'));

        expect(await chat.app.exited).toBe(130);
      });

      it('should give the terminal back', async () => {
        const chat = await mount(root);
        await chat.type('/exit');
        await chat.press(KEYS.enter);
        await chat.app.exited;

        expect(chat.term.screen.alternate, 'the alternate screen was left').toBe(false);
        expect(chat.term.screen.cursorHidden, 'the cursor was shown again').toBe(false);
        expect(chat.term.stdin.rawMode, 'raw mode was put back').toBe(false);
      });
    });
  });
}

describe('completeCommand()', () => {
  it('should be nothing for a line that does not start with a slash', () => {
    const signal = new AbortController().signal;
    expect(completeCommand('hello', 5, signal)).toBeUndefined();
    expect(completeCommand(' /clear', 7, signal)).toBeUndefined();
    expect(completeCommand('', 0, signal)).toBeUndefined();
    // the caret at the start of a message is at the start of a word that is not a command
    expect(completeCommand('hello', 0, signal)).toBeUndefined();
  });

  it('should offer the commands that begin with what is typed, for the word the caret is in', () => {
    const signal = new AbortController().signal;
    const labels = (line: string, cursor = line.length): string[] =>
      (
        completeCommand(line, cursor, signal) as unknown as { items: { label: string }[] }
      ).items.map((item) => item.label);
    expect(labels('/')).toEqual(['/clear', '/exit', '/help', '/model', '/save']);
    expect(labels('/m')).toEqual(['/model']);
    expect(labels('/x')).toEqual([]);
    // the caret in the middle of the word asks about what is before it, and replaces all of it
    expect(labels('/mclear', 2)).toEqual(['/model']);
    expect(completeCommand('/mclear', 2, signal)).toMatchObject({ from: 0, to: 7 });
    // a command that takes something is inserted with the space that follows it
    expect(completeCommand('/m', 2, signal)).toMatchObject({
      items: [{ value: '/model ' }],
    });
    expect(completeCommand('/h', 2, signal)).toMatchObject({ items: [{ value: '/help' }] });
  });

  it('should offer the models for the word after /model, and only there', () => {
    const signal = new AbortController().signal;
    expect(completeCommand('/model ', 7, signal)).toMatchObject({
      from: 7,
      items: [{ label: 'sigil-1' }, { label: 'sigil-mini' }, { label: 'sigil-pro' }],
      to: 7,
    });
    expect(completeCommand('/model sigil-m', 14, signal)).toMatchObject({
      from: 7,
      items: [{ label: 'sigil-mini' }],
      to: 14,
    });
    // the range ends where the word does, past the caret
    expect(completeCommand('/model sigil-mxx', 13, signal)).toMatchObject({ from: 7, to: 16 });
    expect(completeCommand('/model sigil-mini extra', 20, signal)).toBeUndefined();
    expect(completeCommand('/save notes', 11, signal)).toBeUndefined();
    expect(completeCommand('/model', 6, signal)).toMatchObject({ items: [{ label: '/model' }] });
  });
});

describe('slashFooter()', () => {
  it('should say the usage of a command that is named, and what it does', () => {
    expect(slashFooter('/clear')).toBe('/clear  Clear the conversation');
    expect(slashFooter('/model')).toBe('/model [model]  Show the models, or switch to one');
    expect(slashFooter('/save notes.md')).toBe(
      '/save [file]  Write the conversation to a Markdown file'
    );
  });

  it('should list what a word could still be, and say when it is nothing', () => {
    expect(slashFooter('/')).toBe('/clear  /exit  /help  /model  /save');
    expect(slashFooter('/e')).toBe('/exit');
    expect(slashFooter('/zzz')).toBe('Unknown command /zzz. /help lists them.');
  });
});
