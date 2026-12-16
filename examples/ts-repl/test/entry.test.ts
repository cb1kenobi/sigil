import { ctrl, runOnTerminal } from '@ttylabs/sigil/testing';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

/**
 * What only the entry can show: the whole process, over a terminal on stdin and stdout
 * and over a pipe, with the state directory pointed somewhere that is removed.
 *
 * The experimental warnings are the first of those. `stripTypeScriptTypes()` and the
 * dynamic `import()` a script is given each warn once on stderr, and a warning in the
 * middle of a prompt is the thing a REPL cannot have: `stderr` is asserted empty over a
 * session that uses both.
 */

const dir = resolve(import.meta.dirname, '..');
const entry = join(dir, 'src', 'index.ts');

/** The state directory every run here keeps its history in. */
const state = mkdtempSync(join(tmpdir(), 'sigil-ts-repl-entry-'));
afterAll(() => {
  rmSync(state, { force: true, maxRetries: 5, recursive: true });
});

describe('the entry over a terminal', () => {
  it('should run lines, complete, say what is under the caret, and end on Ctrl-D', async () => {
    const home = mkdtempSync(join(state, 'run-'));
    const running = runOnTerminal({
      columns: 100,
      cwd: home,
      env: { XDG_STATE_HOME: home },
      rows: 30,
      run: entry,
      stdin: true,
    });
    try {
      await running.waitFor(/TypeScript on Node v\d+/, { timeout: 20_000 });
      await running.press(...'const answer: number = 41', '\r');
      await running.waitFor(/undefined/, { timeout: 20_000 });

      // the footer is the running program's: the name under the caret
      await running.press(...'answer');
      await running.waitFor(/answer: number/, { timeout: 20_000 });
      await running.press(...' + 1', '\r');
      await running.waitFor(/^42$/m, { timeout: 20_000 });

      // a top-level await, and the dynamic import a script is given, which warns the
      // first time and must not here
      await running.press(...'(await import("node:path")).sep.length', '\r');
      await running.waitFor(/^1$/m, { timeout: 20_000 });

      await running.press(ctrl('d'));
      const ran = await running;

      expect(ran.err, 'nothing on stderr: no experimental warning reached the screen').toBe('');
      expect(ran.code, 'Ctrl-D is end of input').toBe(0);
      expect(running.screen.alternate, 'it is inline: there is no alternate screen').toBe(false);
      const history = readFileSync(join(home, 'ts-repl', 'history'), 'utf-8')
        .trim()
        .split('\n');
      expect(history.map((entry) => JSON.parse(entry) as string)).toContain(
        'const answer: number = 41'
      );
    } finally {
      running.kill();
    }
  }, 60_000);
});

describe('the entry over a terminal, with a line that is waiting', () => {
  // a signal sent to a child is how a kernel delivers Ctrl-C to one in cooked mode; Windows ends
  // a child it signals, and what a real terminal does is `interrupt.test.ts`'s
  it.skipIf(process.platform === 'win32')(
    'should abandon an await that never settles on SIGINT, and still be a prompt',
    async () => {
      const home = mkdtempSync(join(state, 'wait-'));
      const running = runOnTerminal({
        columns: 100,
        cwd: home,
        env: { XDG_STATE_HOME: home },
        rows: 30,
        run: entry,
        stdin: true,
      });
      try {
        await running.waitFor(/TypeScript on Node v\d+/, { timeout: 20_000 });
        await running.press(...'const kept = 5', '\r');
        await running.waitFor(/undefined/, { timeout: 20_000 });

        // nothing else is left to keep the process alive while this runs: it used to end with
        // Node's unsettled top-level await, exit 13, a moment after it began
        await running.press(...'await new Promise(() => {})', '\r');
        await new Promise((done) => setTimeout(done, 1500));
        running.kill('SIGINT');

        await running.press(...'kept + 1', '\r');
        await running.waitFor(/^6$/m, { timeout: 20_000 });

        await running.press(ctrl('d'));
        const ran = await running;
        expect(ran.code, 'the REPL was still there to be left').toBe(0);
        expect(ran.err).toMatch(/^Interrupted: the line is abandoned/);
      } finally {
        running.kill();
      }
    },
    60_000
  );
});

describe('the entry with Ctrl-C reaching a line that is running', () => {
  it.skipIf(process.platform === 'win32')(
    'should stop a synchronous loop in a loaded file, and run none of the rest of it',
    async () => {
      const home = mkdtempSync(join(state, 'loop-'));
      // the file says when it is looping, which is what the signal is waiting for: a fixed delay
      // was a guess at when a loaded runner would have loaded it (SIG-1172). It says so from the
      // line that loops, and not from the one before it: a load runs a line at a time, and a
      // signal between two of them lands where no script is running to stop (SIG-1248)
      const started = join(home, 'started');
      writeFileSync(
        join(home, 'loop.ts'),
        `process.getBuiltinModule('node:fs').writeFileSync(${JSON.stringify(started)}, ''); for (;;) {}\nconsole.log("AFTER-LOOP")\n`
      );
      const running = runOnTerminal({
        columns: 100,
        cwd: home,
        env: { XDG_STATE_HOME: home },
        rows: 30,
        run: entry,
        stdin: true,
      });
      try {
        await running.waitFor(/TypeScript on Node v\d+/, { timeout: 20_000 });
        await running.press(...'.load loop.ts', '\r');
        await vi.waitFor(() => expect(existsSync(started)).toBe(true), {
          interval: 25,
          timeout: 20_000,
        });
        running.kill('SIGINT');
        await running.press(...'6 * 7', '\r');
        await running.waitFor(/^42$/m, { timeout: 20_000 });

        await running.press(ctrl('d'));
        const ran = await running;
        expect(ran.err).toMatch(/Script execution was interrupted by `SIGINT`/);
        expect(ran.out).not.toContain('AFTER-LOOP');
      } finally {
        running.kill();
      }
    },
    60_000
  );
});

describe('the entry over a pipe', () => {
  /** Runs the entry with `input` on stdin and no terminal at either end. */
  function pipe(input: string, args: string[] = []) {
    const home = mkdtempSync(join(state, 'pipe-'));
    return spawnSync(process.execPath, [entry, ...args], {
      cwd: home,
      encoding: 'utf-8',
      env: { ...process.env, XDG_STATE_HOME: home },
      input,
      timeout: 30_000,
    });
  }

  it('should read lines and print what they came to, with no prompt and no banner', () => {
    const ran = pipe(
      [
        'const x: number = 41',
        'x + 1',
        'function f(a: number) {',
        '  return a * 2',
        '}',
        'f(21)',
        'const r = await Promise.resolve({ a: 1 })',
        'r',
        '.help',
      ].join('\n')
    );

    expect(ran.stderr).toBe('');
    expect(ran.status).toBe(0);
    const lines = ran.stdout.split('\n');
    expect(lines.slice(0, 6)).toEqual([
      'undefined',
      '42',
      'undefined',
      '42',
      'undefined',
      '{ a: 1 }',
    ]);
    expect(ran.stdout).not.toContain('TypeScript on Node');
    expect(ran.stdout).toContain('.exit');
  });

  it('should print a promise that never settles and carry on, where waiting would end the process', () => {
    const ran = pipe('new Promise(() => {})\n({ then() {} })\n2 + 2\n');

    // what `util.inspect()` says of a promise differs between Node versions (22 adds its
    // async id symbols), so what is asked is that it is a pending promise, then a thenable,
    // and that the line after them ran
    expect(ran.stdout).toMatch(
      /^Promise \{\s*<pending>[^]*\}\n\{ then: \[Function: then\] \}\n4\n$/
    );
    expect(ran.stderr).toBe('');
    expect(ran.status).toBe(0);
  });

  it('should say what a line did wrong on stderr and go on', () => {
    const ran = pipe('nope\nenum E { A }\n1 + 1\n');

    expect(ran.stdout).toBe('2\n');
    expect(ran.stderr).toMatch(/^Uncaught ReferenceError: nope is not defined\n/);
    expect(ran.stderr).toMatch(/enum is not supported/);
    expect(ran.status).toBe(0);
  });

  it.skipIf(process.platform === 'win32')(
    "should be ended by SIGINT, which is not the REPL's to hear without a terminal",
    async () => {
      const home = mkdtempSync(join(state, 'pipe-int-'));
      const child = spawn(process.execPath, [entry], {
        cwd: home,
        env: { ...process.env, XDG_STATE_HOME: home },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const ended = new Promise<string | null>((done) =>
        child.on('exit', (_code, signal) => done(signal))
      );
      try {
        // stdin stays open, so what ends it is the signal and not the end of input
        child.stdin.write('await new Promise(() => {})\n');
        await new Promise((done) => setTimeout(done, 1500));
        child.kill('SIGINT');
        expect(await ended).toBe('SIGINT');
      } finally {
        child.kill('SIGKILL');
      }
    },
    30_000
  );

  it('should print the version of the package for --version', () => {
    const version = (
      JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as { version: string }
    ).version;
    const ran = pipe('', ['--version']);

    expect(ran.stdout).toBe(`${version}\n`);
    expect(ran.stderr).toBe('');
  });
});
