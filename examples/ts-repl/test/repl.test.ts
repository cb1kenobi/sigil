import { startRepl, type TsReplOptions } from '../src/repl.ts';
import { createSession } from '../src/session.ts';
import { createTestTerminal, ctrl, KEYS, tick, type TestTerminal } from '@ttylabs/sigil/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ESC = String.fromCharCode(0x1b);

/** Every session a test started, so one that failed half way cannot outlive it. */
const open: { abort(): void; done: Promise<void> }[] = [];
afterEach(async () => {
  for (const session of open.splice(0)) {
    session.abort();
    await session.done.catch(() => undefined);
  }
});

interface Run {
  done: Promise<void>;
  errors: string[];
  out: string[];
  term: TestTerminal;
}

/** Starts the REPL over a test terminal, with its output collected. */
async function start(
  options: TsReplOptions = {},
  term = createTestTerminal({ columns: 70, rows: 14 })
): Promise<Run> {
  const out: string[] = [];
  const errors: string[] = [];
  const control = new AbortController();
  const done = startRepl({
    // an answer with no key behind it is drawn by a frame the renderer paces
    frameMs: 0,
    historyFile: undefined,
    session: createSession(),
    signal: control.signal,
    terminal: term.terminal,
    writeErr: (text) => void errors.push(text),
    writeOut: (text) => void out.push(text),
    ...options,
  });
  open.push({ abort: () => control.abort(), done });
  done.catch(() => undefined);
  await tick();
  return { done, errors, out, term };
}

/** What the screen shows, trailing blanks and blank rows dropped. */
function screen(term: TestTerminal): string[] {
  return term.lines.map((line) => line.trimEnd()).filter((line) => line !== '');
}

/** The rows that are a prompt's line: the lines already run, and the one being typed last. */
function prompts(term: TestTerminal): string[] {
  return screen(term).filter((row) => row.startsWith('> ') || /^\((?:forward )?search:/.test(row));
}

/** Types a line and runs it, and waits for what it printed. */
async function line(run: Run, text: string): Promise<void> {
  const before = run.out.length + run.errors.length;
  await run.term.press(...text, KEYS.enter);
  await vi.waitFor(() => expect(run.out.length + run.errors.length).toBeGreaterThan(before), {
    interval: 2,
    timeout: 2000,
  });
}

describe('the TypeScript REPL', () => {
  it('should say what it is once, when somebody is typing', async () => {
    const { out } = await start();

    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/^TypeScript on Node v\d+.*types are stripped, not checked/);
  });

  it('should not say it when asked not to', async () => {
    const { out } = await start({ banner: false });

    expect(out).toEqual([]);
  });

  it('should run a line and print the value, and keep what it declared', async () => {
    const run = await start({ banner: false });

    await line(run, 'const answer: number = 41');
    await line(run, 'answer + 1');

    expect(run.out).toEqual(['undefined', '42']);
  });

  it('should print an object the way node does, and an error as Uncaught', async () => {
    const run = await start({ banner: false });

    await line(run, '({ a: 1, b: [1, 2] })');
    await line(run, 'nope');

    expect(run.out).toEqual(['{ a: 1, b: [ 1, 2 ] }']);
    expect(run.errors).toEqual(['Uncaught ReferenceError: nope is not defined']);
  });

  it('should say what an enum cannot be, and go on', async () => {
    const run = await start({ banner: false });

    await line(run, 'enum Color { Red }');
    await line(run, '1 + 1');

    expect(run.errors[0]).toMatch(/enum is not supported.*nothing is compiled/);
    expect(run.out).toEqual(['2']);
  });

  it('should hold a line that is not finished, and run it whole', async () => {
    const run = await start({ banner: false });

    await run.term.press(...'function twice(n: number) {', KEYS.enter);
    await tick();
    await run.term.press(...'  return n * 2', KEYS.enter);
    await tick();
    await run.term.press('}', KEYS.enter);
    await vi.waitFor(() => expect(run.out).toHaveLength(1));
    await line(run, 'twice(21)');

    expect(run.out).toEqual(['undefined', '42']);
  });

  it('should answer the dot commands, and leave on .exit', async () => {
    const run = await start({ banner: false });

    await line(run, '.help');
    await line(run, '.bogus');
    await run.term.press(...'.exit', KEYS.enter);
    await run.done;

    expect(run.out[0]).toContain('.exit');
    expect(run.errors[0]).toMatch(/Invalid REPL keyword: \.bogus/);
  });

  it('should leave on Ctrl-D, as node does', async () => {
    const run = await start({ banner: false });

    await run.term.press(ctrl('d'));

    await run.done;
  });

  describe('the footer', () => {
    it('should say what the name under the caret is, from the running program', async () => {
      const run = await start({ banner: false });
      await line(run, 'const port: number = 8080');

      await run.term.press(...'port');

      expect(screen(run.term).at(-1)).toBe('port: number');
    });

    it('should follow the caret from one name to another', async () => {
      const run = await start({ banner: false });
      await line(run, 'const s = "abc"');

      await run.term.press(...'s.length + Math.max');
      expect(screen(run.term).at(-1)).toBe('Math.max: function max, 2 parameters');

      await run.term.press(...Array.from({ length: 15 }, () => KEYS.left));
      expect(screen(run.term).at(-1)).toBe('s.length: number');
    });

    it('should say what to do where there is nothing under the caret', async () => {
      const run = await start({ banner: false });

      expect(screen(run.term).at(-1)).toMatch(/^Tab completes/);
    });
  });

  describe('completion', () => {
    it('should offer the properties of what is before the dot, with what each is', async () => {
      const run = await start({ banner: false });

      await run.term.press(...'console.wa');
      await vi.waitFor(() => expect(screen(run.term).join('\n')).toContain('warn'));

      expect(screen(run.term).join('\n')).toMatch(/warn\s+function/);
    });

    it('should complete a name on Tab, as far as the choices agree', async () => {
      const run = await start({ banner: false });
      await line(run, 'const reportCount = 3');

      await run.term.press(...'reportC', KEYS.tab);

      expect(prompts(run.term).at(-1)).toBe('> reportCount');
    });

    it('should offer a name declared above an await', async () => {
      const run = await start({ banner: false });
      await line(run, 'const fetched = await Promise.resolve(1)');

      await run.term.press(...'fetch');
      await vi.waitFor(() => expect(screen(run.term).join('\n')).toContain('fetched'));
    });
  });

  describe('highlighting', () => {
    /** A coloured terminal, which is what a highlighter's work is visible on. */
    const coloured = (): TestTerminal =>
      createTestTerminal({ colorLevel: 1, columns: 70, rows: 14 });

    it('should draw a string as a string while the line is typed', async () => {
      const plain = await start({ banner: false }, coloured());
      await plain.term.press(...'const n = 1');
      const marked = await start({ banner: false }, coloured());
      await marked.term.press(...'const s = "abc"');

      // a string is green and nothing else the first line holds is
      expect(plain.term.output).not.toContain(`${ESC}[32m`);
      expect(marked.term.output).toContain(`${ESC}[32m`);
    });

    it('should leave the submitted line coloured in the scrollback', async () => {
      const run = await start({ banner: false }, coloured());
      await run.term.press(...'const s = "abc"');
      const typing = run.term.output.length;

      await line(run, '');
      // the line as it stays is drawn once more when the region is given up, in the
      // colours it had while it was typed
      expect(run.term.output.slice(typing)).toContain(`${ESC}[32m`);
    });
  });

  describe('searching the history', () => {
    it('should search back with Ctrl-R and forward with Ctrl-S', async () => {
      const run = await start({ banner: false });
      for (const text of ['1 + 1', '2 + 2', '1 + 3']) {
        await line(run, text);
      }

      await run.term.press(ctrl('r'), ...'1 +');
      expect(prompts(run.term).at(-1)).toBe('(search: 1 +) 1 + 3');
      await run.term.press(ctrl('r'));
      expect(prompts(run.term).at(-1)).toBe('(search: 1 +) 1 + 1');
      await run.term.press(ctrl('s'));
      expect(prompts(run.term).at(-1)).toBe('(forward search: 1 +) 1 + 3');
    });
  });
});
