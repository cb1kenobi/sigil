import { ctrl, runOnTerminal, type Screen } from '@ttylabs/sigil/testing';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * What only the entries can show: both of them, as whole processes over a terminal
 * on stdin and stdout, with the state directory pointed somewhere that is removed.
 *
 * Ctrl-D, which is how a chat is left, reaches the line editor and ends the app with
 * `0`, through the real entry: `runApp()`'s own quit is Ctrl-C alone (SIG-749). The
 * history is the other thing an entry decides: where it is kept is the environment's,
 * and `historyFile` is read from the state directory at the start.
 */

const dir = resolve(import.meta.dirname, '..');
const entries = [
  { file: join(dir, 'dist', 'chat.mjs'), label: 'dist/chat.mjs' },
  { file: join(dir, 'src', 'ui.ts'), label: 'src/ui.ts' },
];

/** The state directory every entry here is run with, and the working directory too. */
const state = mkdtempSync(join(tmpdir(), 'sigil-chat-entry-'));
afterAll(() => {
  rmSync(state, { force: true, maxRetries: 5, recursive: true });
});

/** A bundle that is missing says which command makes it. */
function built(file: string): void {
  if (file.endsWith('.mjs')) {
    expect(
      existsSync(file),
      `${file} is missing: run \`pnpm build\` from the repository root, or \`pnpm --filter @ttylabs/example-chat build\``
    ).toBe(true);
  }
}

describe('the entry', () => {
  for (const { file, label } of entries) {
    it.concurrent(`should answer a message, end on Ctrl-D with 0, and keep what was typed under the state directory: ${label}`, async () => {
      built(file);
      // one directory for each entry, so that the two do not read each other's history
      const home = mkdtempSync(join(state, 'run-'));
      const running = runOnTerminal({
        columns: 100,
        cwd: home,
        env: { XDG_STATE_HOME: home },
        rows: 30,
        run: file,
        stdin: true,
      });
      try {
        await running.waitFor(/Enter send/, { timeout: 20_000 });
        // the short model, which says one paragraph and says it at half the pace
        await running.press(...'/model sigil-mini', '\r');
        await running.waitFor(/Now talking to sigil-mini/, { timeout: 20_000 });
        await running.press(...'hello', '\r');
        // the reply, streamed over the real clock and drawn as it arrives
        await running.waitFor(/network\./, { timeout: 20_000 });
        await running.waitFor(/Enter send/, { timeout: 20_000 });
        await running.press(ctrl('d'));
        const ran = await running;

        expect(ran.err, 'nothing on stderr').toBe('');
        expect(ran.code, 'Ctrl-D is end of input, which is not an interrupt').toBe(0);
        expect(running.screen.alternate, 'the alternate screen was left').toBe(false);

        const history = join(home, 'chat', 'history');
        expect(
          readFileSync(history, 'utf-8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as string)
        ).toEqual(['/model sigil-mini', 'hello']);
      } finally {
        running.kill();
      }
    }, 60_000);

    it.concurrent(`should end with 130 on Ctrl-C while a reply is arriving: ${label}`, async () => {
      built(file);
      const home = mkdtempSync(join(state, 'run-'));
      const running = runOnTerminal({
        columns: 100,
        cwd: home,
        env: { XDG_STATE_HOME: home },
        rows: 30,
        run: file,
        stdin: true,
      });
      try {
        await running.waitFor(/Enter send/, { timeout: 20_000 });
        await running.press(...'write me some code', '\r');
        // the middle of a reply that takes seconds to arrive
        await running.waitFor(/export function/, { timeout: 20_000 });
        await running.press(ctrl('c'));
        const ran = await running;

        expect(ran.code, 'the interrupt').toBe(130);
        expect(ran.err, 'nothing on stderr').toBe('');
        expect(running.screen.alternate, 'the alternate screen was left').toBe(false);
      } finally {
        running.kill();
      }
    }, 60_000);

    it.concurrent(`should save the conversation to the directory it is run in: ${label}`, async () => {
      built(file);
      const home = mkdtempSync(join(state, 'run-'));
      const running = runOnTerminal({
        columns: 100,
        cwd: home,
        env: { XDG_STATE_HOME: home },
        rows: 30,
        run: file,
        stdin: true,
      });
      try {
        await running.waitFor(/Enter send/, { timeout: 20_000 });
        await running.press(...'/model sigil-mini', '\r');
        await running.waitFor(/Now talking to sigil-mini/, { timeout: 20_000 });
        await running.press(...'hello', '\r');
        await running.waitFor(/network\./, { timeout: 20_000 });
        await running.waitFor(/Enter send/, { timeout: 20_000 });
        await running.press(...'/save', '\r');
        await running.waitFor(/Saved 2 messages to chat\.md/, { timeout: 20_000 });
        await running.press(...'/exit', '\r');
        const ran = await running;

        expect(ran.code).toBe(0);
        // the working directory, which is the process's own and not the entry's
        expect(readFileSync(join(home, 'chat.md'), 'utf-8')).toMatch(
          /^\*\*You\*\*\n\nhello\n\n---\n\n\*\*Assistant \(sigil-mini\)\*\*\n\nHello! /
        );
      } finally {
        running.kill();
      }
    }, 60_000);
  }
});

/**
 * Whether `--mouse` reaches `runApp()`, read off what each entry writes to the terminal
 * it was started on: the one line that hands `argv.mouse` over is run by nothing else,
 * since the app tests pass `mouse` by hand (SIG-522, SIG-856).
 *
 * What is asserted is the terminal the entry left, as `Screen.mouse` reads it off the
 * bytes -- the modes on while it ran and none once it had quit -- and not what
 * `runApp()` was given, which a spy would report for an entry that handed the option to
 * something else.
 */
describe('the mouse', () => {
  /** A terminal with no mouse reporting on, which is what an entry owes it on quitting. */
  const quiet = { buttons: false, motion: false, sgr: false };

  /** The mouse modes the terminal was in once the first frame was drawn, and after Ctrl-D. */
  async function started(
    file: string,
    flags: string[]
  ): Promise<{ after: Screen['mouse']; during: Screen['mouse'] }> {
    if (file.endsWith('.mjs')) {
      expect(
        existsSync(file),
        `${file} is missing: run \`pnpm build\` from the repository root, or \`pnpm --filter @ttylabs/example-chat build\``
      ).toBe(true);
    }
    const home = mkdtempSync(join(state, 'run-'));
    const running = runOnTerminal({
      argv: flags,
      columns: 100,
      cwd: home,
      env: { XDG_STATE_HOME: home },
      rows: 30,
      run: file,
      stdin: true,
    });
    try {
      await running.waitFor(/Enter send/, { timeout: 20_000 });
      // read while it runs: the mouse is on before the first frame is drawn
      const { alternate, mouse: during } = running.screen;
      expect(alternate, 'the app drew').toBe(true);
      await running.press(ctrl('d'));
      const ran = await running;
      expect(ran.err, 'nothing on stderr').toBe('');
      expect(ran.code, 'Ctrl-D quits with 0').toBe(0);
      return { after: running.screen.mouse, during };
    } finally {
      running.kill();
    }
  }

  /**
   * What a drag over a word of the line copied, as the terminal model read it off the bytes: the
   * word is typed and not sent, so it is on the screen in a frame of its own, and the drag is
   * what a terminal sends when the mouse is reported, which is only when `--mouse` asked.
   */
  async function dragged(file: string, flags: string[]): Promise<Screen['clipboard']> {
    const home = mkdtempSync(join(state, 'run-'));
    const running = runOnTerminal({
      argv: flags,
      columns: 100,
      cwd: home,
      env: { XDG_STATE_HOME: home },
      rows: 30,
      run: file,
      stdin: true,
    });
    try {
      await running.waitFor(/Enter send/, { timeout: 20_000 });
      await running.press(...'hello world');
      await running.waitFor(/hello world/, { timeout: 20_000 });
      const y = running.screen.viewport.findIndex((row) => row.includes('hello'));
      const x = (running.screen.viewport[y] ?? '').indexOf('hello');
      expect(y, 'the word is drawn').toBeGreaterThan(-1);
      const esc = String.fromCharCode(0x1b);
      await running.press(
        `${esc}[<0;${x + 1};${y + 1}M`,
        `${esc}[<32;${x + 5};${y + 1}M`,
        `${esc}[<0;${x + 5};${y + 1}m`
      );
      // the entry is still alive and answering, which is when the report has been read
      await running.press(ctrl('c'));
      await running;
      return running.screen.clipboard;
    } finally {
      running.kill();
    }
  }

  for (const { file, label } of entries) {
    it.concurrent(`should report the mouse with --mouse and hand it back on quitting: ${label}`, async () => {
      const ran = await started(file, ['--mouse']);
      expect(ran.during, 'button tracking, in the encoding the app reads').toEqual({
        buttons: true,
        motion: false,
        sgr: true,
      });
      expect(ran.after, 'and turned off again').toEqual(quiet);
    }, 60_000);

    it.concurrent(`should leave the terminal selecting text without --mouse: ${label}`, async () => {
      const ran = await started(file, []);
      expect(ran.during, 'no tracking mode and no mouse encoding').toEqual(quiet);
    }, 60_000);

    it.concurrent(`should copy what a drag selects over OSC 52 with --mouse: ${label}`, async () => {
      const copied = await dragged(file, ['--mouse']);
      expect(copied).toEqual([{ selection: 'c', text: 'hello' }]);
    }, 60_000);
  }
});
