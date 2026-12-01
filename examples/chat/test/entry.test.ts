import { ctrl, runOnTerminal } from '@ttylabs/sigil/testing';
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
        await running.waitFor(/need no network/, { timeout: 20_000 });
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
        await running.waitFor(/need no network/, { timeout: 20_000 });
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
