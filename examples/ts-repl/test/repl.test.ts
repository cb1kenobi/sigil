import { startRepl, type TsReplOptions } from '../src/repl.ts';
import { createSession } from '../src/session.ts';
import { createTestTerminal, ctrl, KEYS, tick, type TestTerminal } from '@ttylabs/sigil/testing';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

describe('a line that is waiting', () => {
  /** An interrupt source a test fires by hand, and how many listeners it has. */
  function keyboard() {
    const listeners = new Set<() => void>();
    return {
      interrupts(listener: () => void) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      press() {
        for (const listener of listeners) {
          listener();
        }
      },
      get listening() {
        return listeners.size;
      },
    };
  }

  it('should abandon an await that never settles on Ctrl-C and return to the prompt', async () => {
    const keys = keyboard();
    const run = await start({ banner: false, interrupts: keys.interrupts });

    await run.term.press(...'await new Promise(() => {})', KEYS.enter);
    await vi.waitFor(() => expect(keys.listening).toBe(1));
    keys.press();
    await vi.waitFor(() => expect(run.errors).toHaveLength(1));

    expect(run.errors[0]).toMatch(/^Interrupted: the line is abandoned/);
    expect(keys.listening, 'what was subscribed for the line is given back').toBe(0);
    // the session is still there, and the prompt takes the next line
    await line(run, '1 + 1');
    expect(run.out).toEqual(['2']);
  });

  it('should not report what an abandoned line rejects with afterwards', async () => {
    const keys = keyboard();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const run = await start({ banner: false, interrupts: keys.interrupts });
      await line(run, 'var later: (() => void) | undefined');
      await run.term.press(
        ...'await new Promise((_, no) => { later = () => no(new Error("late")) })',
        KEYS.enter
      );
      await vi.waitFor(() => expect(keys.listening).toBe(1));
      keys.press();
      await vi.waitFor(() => expect(run.errors).toHaveLength(1));

      await line(run, 'later()');
      await tick(20);

      expect(run.errors).toHaveLength(1);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('should not save a line that was abandoned, which a replay would wait on for ever', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'sigil-ts-repl-abandon-'));
    try {
      const keys = keyboard();
      const run = await start({ banner: false, cwd, interrupts: keys.interrupts });
      await line(run, 'const a = 1');
      await run.term.press(...'await new Promise(() => {})', KEYS.enter);
      await vi.waitFor(() => expect(keys.listening).toBe(1));
      keys.press();
      await vi.waitFor(() => expect(run.errors).toHaveLength(1));
      await line(run, '.save s.ts');

      expect(readFileSync(join(cwd, 's.ts'), 'utf-8')).toBe('const a = 1\n');
    } finally {
      rmSync(cwd, { force: true, maxRetries: 5, recursive: true });
    }
  });

  it('should still print what an await came to, and listen for nothing once it has', async () => {
    const keys = keyboard();
    const run = await start({ banner: false, interrupts: keys.interrupts });

    await line(run, 'await Promise.resolve(7)');

    expect(run.out).toEqual(['7']);
    expect(keys.listening).toBe(0);
  });
});

describe('.save and .load', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { force: true, maxRetries: 5, recursive: true });
    }
  });

  /** A directory of its own for a test's files. */
  function folder(): string {
    const dir = mkdtempSync(join(tmpdir(), 'sigil-ts-repl-files-'));
    dirs.push(dir);
    return dir;
  }

  it('should save what the session was given, as it was entered, and no command', async () => {
    const cwd = folder();
    const run = await start({ banner: false, cwd });

    await line(run, 'const n: number = 1');
    await run.term.press(...'function f(a: number) {', KEYS.enter);
    await tick();
    await run.term.press(...'  return a + n', KEYS.enter);
    await tick();
    await run.term.press('}', KEYS.enter);
    await vi.waitFor(() => expect(run.out).toHaveLength(2));
    await line(run, 'nope');
    await line(run, '.help');
    await line(run, '.save session.ts');

    expect(run.out.at(-1)).toBe('Session saved on: session.ts');
    expect(readFileSync(join(cwd, 'session.ts'), 'utf-8')).toBe(
      'const n: number = 1\nfunction f(a: number) {\n  return a + n\n}\nnope\n'
    );
  });

  it('should load a file into the session, a held line at a time, and print each result', async () => {
    const cwd = folder();
    writeFileSync(
      join(cwd, 'in.ts'),
      [
        'const n: number = 41',
        '',
        'function f(a: number): number {',
        '',
        '  return a + n',
        '}',
        'f(1)',
      ].join('\r\n')
    );
    const run = await start({ banner: false, cwd });

    await line(run, '.load in.ts');
    await vi.waitFor(() => expect(run.out).toHaveLength(3));
    await line(run, 'n');

    expect(run.out).toEqual(['undefined', 'undefined', '42', '41']);
    expect(run.errors).toEqual([]);
  });

  it('should go on past a line that throws, and save what was loaded', async () => {
    const cwd = folder();
    writeFileSync(join(cwd, 'in.ts'), 'nope\nconst ok = 1\nok\n');
    const run = await start({ banner: false, cwd });

    await line(run, '.load in.ts');
    await vi.waitFor(() => expect(run.out).toHaveLength(2));
    await line(run, '.save out.ts');

    expect(run.errors).toEqual(['Uncaught ReferenceError: nope is not defined']);
    expect(readFileSync(join(cwd, 'out.ts'), 'utf-8')).toBe('nope\nconst ok = 1\nok\n');
  });

  it('should round-trip: what .save wrote, .load restores in a session of its own', async () => {
    const cwd = folder();
    const first = await start({ banner: false, cwd });
    await line(first, 'const kept: string = "yes"');
    await line(first, 'const both = await Promise.resolve(kept + "!")');
    await line(first, '.save s.ts');

    const second = await start({ banner: false, cwd, session: createSession() });
    await line(second, '.load s.ts');
    await vi.waitFor(() => expect(second.out).toHaveLength(2));
    await line(second, 'both');

    expect(second.out.at(-1)).toBe("'yes!'");
  });

  it('should forget what .clear forgot, so the file replays to the state it left', async () => {
    const cwd = folder();
    const run = await start({ banner: false, cwd });

    await line(run, 'const gone = 1');
    await line(run, '.clear');
    await line(run, 'const stays = 2');
    await line(run, '.save s.ts');

    expect(readFileSync(join(cwd, 's.ts'), 'utf-8')).toBe('const stays = 2\n');
  });

  it('should stop a load that is interrupted, and run none of the rest', async () => {
    const cwd = folder();
    writeFileSync(join(cwd, 'in.ts'), 'await new Promise(() => {})\nconst after = 1\n');
    const listeners = new Set<() => void>();
    const run = await start({
      banner: false,
      cwd,
      interrupts(listener) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    });

    await run.term.press(...'.load in.ts', KEYS.enter);
    // the load's own, and the line's that it is waiting on
    await vi.waitFor(() => expect(listeners.size).toBe(2));
    for (const listener of listeners) {
      listener();
    }
    await vi.waitFor(() => expect(run.errors).toHaveLength(1));
    await line(run, 'typeof after');

    expect(run.out).toEqual(["'undefined'"]);
    expect(listeners.size, 'the load gave its listener back').toBe(0);
  });

  it('should stop a load that is interrupted between two lines, and still be a prompt (SIG-1248)', async () => {
    const cwd = folder();
    writeFileSync(join(cwd, 'in.ts'), 'const before = 1\nconst after = 2\n');
    const listeners = new Set<() => void>();
    const run = await start({
      banner: false,
      cwd,
      interrupts(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
          // a line has just ended and the next has not begun: the one moment that only the
          // load is listening, and where a signal with nobody to hear it ends the process
          if (listeners.size === 1) {
            for (const other of listeners) {
              other();
            }
          }
        };
      },
    });

    await line(run, '.load in.ts');
    await line(run, 'typeof before + typeof after');

    expect(run.errors).toEqual(['Interrupted by SIGINT: the rest of the file is not loaded.']);
    expect(run.out).toEqual(['undefined', "'numberundefined'"]);
    expect(listeners.size, 'the load gave its listener back').toBe(0);
  });

  it('should hear a signal on the turn it arrives, however quick the lines of a load are (SIG-1248)', async () => {
    const cwd = folder();
    writeFileSync(join(cwd, 'in.ts'), 'const a = 1\nconst b = 2\nconst c = 3\nconst d = 4\n');
    const listeners = new Set<() => void>();
    let delivered = false;
    const run = await start({
      banner: false,
      cwd,
      interrupts(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
          // a signal is an event on a turn of the loop and not a call: it arrives after the
          // first line, and a load of quick lines is microtasks until something yields
          if (!delivered && listeners.size === 1) {
            delivered = true;
            setImmediate(() => {
              for (const other of listeners) {
                other();
              }
            });
          }
        };
      },
    });

    await line(run, '.load in.ts');
    await line(run, 'typeof a + typeof b + typeof c + typeof d');

    expect(run.errors).toEqual(['Interrupted by SIGINT: the rest of the file is not loaded.']);
    expect(run.out[run.out.length - 1]).toBe("'numberundefinedundefinedundefined'");
  });

  it('should say what is wrong with a name rather than throw', async () => {
    const cwd = folder();
    const run = await start({ banner: false, cwd });

    await line(run, '.load');
    await line(run, '.save');
    await line(run, '.load missing.ts');
    await line(run, '.load .');
    await line(run, '.save no-such-dir/out.ts');

    expect(run.errors).toHaveLength(5);
    expect(run.errors[0]).toBe('.load needs a file name.');
    expect(run.errors[1]).toBe('.save needs a file name.');
    expect(run.errors[2]).toMatch(/^Cannot load missing\.ts: ENOENT/);
    expect(run.errors[3]).toMatch(/^Cannot load \S+: not a file\.$/);
    expect(run.errors[4]).toMatch(/^Cannot save no-such-dir[\\/]out\.ts: ENOENT/);
  });
});
