/**
 * Runs a packaged full-screen app on a pty, types at it, and says what it did, as JSON on stdout:
 *
 *   bun aot-drive.mjs BINARY COLUMNS ROWS ENTERED KEYED QUIT  ->  {"code":0,...}
 *
 * For `package-aot.test.ts` (SIG-1389). Run under Bun because Node has no pty: `Bun.spawn()` with a
 * `terminal` gives the child one for stdin, stdout and stderr, which is what a person's terminal is
 * and what `runApp()` needs before it will take the screen. POSIX only, like Bun's pty.
 *
 * What the binary drew is read off a screen model rather than off the bytes, because a full-screen
 * app's second frame is a **diff**: pressing Enter on `hello` changes `0 presses` to `1 presses`
 * by writing one character, so the bytes never hold the words. Every wait is for something on that
 * screen, with a deadline, and never for a time.
 *
 * ENTERED is what the first frame holds, KEYED what the screen holds once Enter has been pressed,
 * and QUIT is the key that ends the app.
 */

import { Screen } from '@ttylabs/sigil/testing';

if (typeof Bun === 'undefined') {
  console.error('aot-drive needs a pty, which Node does not have: run it with bun');
  process.exit(1);
}

const [binary, columns, rows, entered, keyed, quit] = process.argv.slice(2);

if (!binary || !columns || !rows || !entered || !keyed || !quit) {
  console.error('usage: bun aot-drive.mjs BINARY COLUMNS ROWS ENTERED KEYED QUIT');
  process.exit(2);
}

const screen = new Screen(Number(columns), Number(rows));
const decoder = new TextDecoder();

const child = Bun.spawn([binary], {
  env: { ...process.env, TERM: 'xterm-256color' },
  terminal: {
    cols: Number(columns),
    rows: Number(rows),
    data(_terminal, data) {
      screen.write(decoder.decode(data, { stream: true }));
    },
  },
});

const shown = () => [...screen.viewport, ...screen.written].join('\n');

/** Resolves once the screen shows `text`, and says so when it does not within the deadline. */
async function until(text, what) {
  const deadline = Date.now() + 20_000;

  while (!shown().includes(text)) {
    if (child.exitCode !== null || Date.now() > deadline) {
      throw new Error(`${what}: the screen never showed "${text}"\n${shown()}`);
    }

    await Bun.sleep(20);
  }
}

const report = {};

try {
  await until(entered, 'first frame');
  report.drew = true;
  report.alternate = screen.alternate;

  child.terminal.write('\r');
  await until(keyed, 'after Enter');
  report.counted = true;

  child.terminal.write(quit);
  report.code = await Promise.race([
    child.exited,
    Bun.sleep(10_000).then(() => {
      throw new Error(`the app did not exit after ${JSON.stringify(quit)}\n${shown()}`);
    }),
  ]);
  report.alternateAfter = screen.alternate;
  report.cursorHiddenAfter = screen.cursorHidden;
} catch (error) {
  report.error = String(error?.message ?? error);
  child.kill();
}

process.stdout.write(`${JSON.stringify(report)}\n`);
