import { lineCount, parseLine } from '../src/go-to-line.ts';
import { App, stylesheet } from '../src/root.tsx';
import { createWorkspace, WorkspaceContext } from '../src/workspace.ts';
import { type App as RunningApp, runApp } from '@ttylabs/sigil/app';
import { provideContext } from '@ttylabs/sigil/renderer';
import {
  createTestTerminal,
  ctrl,
  frame,
  KEYS,
  pressEscape,
  type TestTerminal,
} from '@ttylabs/sigil/testing';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * "Go to line" (SIG-519): a palette command bound to Ctrl-G that asks for a line
 * number and writes the document's `caret`, which the text area follows and the
 * footer reads as `Ln x, Col y`.
 */

const made: string[] = [];
afterAll(() => {
  // `maxRetries` for Windows, where a file only just closed can answer EBUSY
  for (const dir of made.splice(0)) {
    rmSync(dir, { force: true, maxRetries: 5, recursive: true });
  }
});

describe('parseLine()', () => {
  it('should read a whole number of one or more, with space around it', () => {
    expect(parseLine('12', 40)).toBe(12);
    expect(parseLine(' 7 ', 40)).toBe(7);
    expect(parseLine('1', 1)).toBe(1);
  });

  it('should make a line past the last the last, however long the number', () => {
    expect(parseLine('41', 40)).toBe(40);
    expect(parseLine('9'.repeat(400), 40)).toBe(40);
  });

  it('should refuse what is not a line number', () => {
    for (const typed of ['', ' ', '0', '-3', '+3', '1.5', '1e3', '12:5', 'x', '0x10']) {
      expect(parseLine(typed, 40), typed).toBeUndefined();
    }
  });
});

describe('lineCount()', () => {
  it('should count the lines the text area does, a trailing break starting an empty one', () => {
    expect(lineCount('')).toBe(1);
    expect(lineCount('one')).toBe(1);
    expect(lineCount('one\ntwo')).toBe(2);
    expect(lineCount('one\ntwo\n')).toBe(3);
  });
});

/** Forty lines, each saying which it is, so the screen shows which are in view. */
const FORTY = Array.from({ length: 40 }, (_, i) => `row ${i + 1} here`).join('\n');

describe('Go to line', () => {
  let app: RunningApp | undefined;
  let term: TestTerminal;
  let startedAt = Date.now();

  beforeEach(() => {
    startedAt = Date.now();
    // the borders come from `unicodeSupported()`, and a Windows runner says ASCII
    vi.stubEnv('TERM', 'xterm-256color');
    vi.stubEnv('WT_SESSION', '1');
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    app?.exit(0);
    await app?.exited;
    app = undefined;
  });

  const screen = (): string => term.viewport.join('\n');

  /** Paints frames until the screen shows `what`, or fails saying what it showed. */
  const until = async (what: string): Promise<void> => {
    // counted from the start of the test, and inside its 5 s limit, so that a wait that
    // never ends fails with the screen and not as a bare timeout (SIG-1348)
    const deadline = startedAt + 4000;
    while (!screen().includes(what)) {
      if (Date.now() > deadline) {
        throw new Error(`The screen never showed ${what} 4000 ms into the test:\n${screen()}`);
      }
      await frame(app as RunningApp);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };

  /** Presses keys, one read each, and paints the frame after the last. */
  const press = async (...keys: string[]): Promise<void> => {
    for (const key of keys) {
      if (key === KEYS.escape) {
        await pressEscape(term);
      } else {
        await term.press(key);
      }
    }
    await frame(app as RunningApp);
  };

  /** Mounts the editor over a directory holding `a.txt`, and opens it. */
  const mount = async (opened = true): Promise<void> => {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-editor-goto-'));
    made.push(dir);
    writeFileSync(join(dir, 'a.txt'), FORTY);
    term = createTestTerminal({ columns: 120, rows: 30 });
    app = runApp(() => provideContext(WorkspaceContext, createWorkspace(dir), App), {
      detect: false,
      sheets: [stylesheet],
      terminal: term.terminal,
    });
    await until('a.txt');
    if (opened) {
      // the tree has the focus: Home, the first row under the root, and Enter
      await press(KEYS.home, KEYS.down, KEYS.enter);
      await until('Ln 1, Col 1');
    }
  };

  it('should move the caret to the line Ctrl-G is given, and the footer with it', async () => {
    await mount();
    // the file opens at its top, and the thirty-fifth line is below the fold
    expect(screen()).not.toContain('row 35 here');
    // off the first column, so landing on it is the move's doing
    await press(KEYS.end);
    await until('Ln 1, Col 11');
    await press(ctrl('g'));
    await until('Go to line');
    expect(screen()).toContain('Line 1 to 40; the caret is on line 1.');
    // typing goes to the dialog's field, not the area, and Enter is Go
    await press('3', '5', KEYS.enter);
    await until('Ln 35, Col 1');
    expect(screen()).not.toContain('Go to line');
    // scrolled into view, and the caret really is at the start of the line: the
    // next key is typed there, which only the area's own caret decides
    expect(screen()).toContain('row 35 here');
    await press('X');
    await until('Xrow 35 here');
    expect(screen()).toContain('Ln 35, Col 2');
  });

  it('should run from the palette, where Ctrl-G is listed beside it', async () => {
    await mount();
    await press(ctrl('p'));
    await until('Command palette');
    await press(...'go to line');
    // the row says its key, as the palette's rows do
    const row = (): string | undefined =>
      term.viewport.find((line) => line.includes('Go to line') && line.includes('ctrl-g'));
    for (let i = 0; i < 200 && row() === undefined; i++) {
      await frame(app as RunningApp);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(row()).toBeDefined();
    await press(KEYS.enter);
    await until('Line 1 to 40');
    await press('1', '2', KEYS.enter);
    await until('Ln 12, Col 1');
    // the focus came back to the area, so the next key types into the file
    await press('Y');
    await until('Yrow 12 here');
  });

  it('should go to the last line for a number past it, and refuse one that is not a line', async () => {
    await mount();
    await press(ctrl('g'));
    await until('Go to line');
    // Go refuses while the field holds no line number, so Enter leaves it open
    await press('x', KEYS.enter);
    expect(screen()).toContain('Go to line');
    expect(screen()).toContain('Ln 1, Col 1');
    await press(KEYS.backspace, '9', '9', KEYS.enter);
    await until('Ln 40, Col 1');
    expect(screen()).toContain('row 40 here');
  });

  it('should leave the caret where it was when the dialog is dismissed', async () => {
    await mount();
    await press(KEYS.down, KEYS.down, KEYS.right);
    await until('Ln 3, Col 2');
    await press(ctrl('g'));
    await until('the caret is on line 3.');
    await press('2', '0', KEYS.escape);
    for (let i = 0; i < 200 && screen().includes('Go to line'); i++) {
      await frame(app as RunningApp);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(screen()).not.toContain('Go to line');
    expect(screen()).toContain('Ln 3, Col 2');
    // and the area still has the focus
    await press('Z');
    await until('rZow 3 here');
  });

  it('should give the area the focus when Ctrl-G comes from the tree', async () => {
    await mount();
    // Escape is back to the tree, which the dialog would hand the focus back to
    await press(KEYS.escape, ctrl('g'));
    await until('Go to line');
    await press('5', KEYS.enter);
    await until('Ln 5, Col 1');
    await press('W');
    await until('Wrow 5 here');
  });

  it('should say so, and ask nothing, with no file open', async () => {
    await mount(false);
    await press(ctrl('g'));
    await until('Open a file to go to a line in it');
    expect(screen()).not.toContain('Go to line');
  });
});
