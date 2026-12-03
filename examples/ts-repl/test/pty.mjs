/**
 * Drives the entry over a real pty, which only Bun can give a child, and prints what it saw.
 *
 *   bun test/pty.mjs ENTRY STATE_DIR NODE
 *
 * It is run by `interrupt.test.ts` and by nothing else. The entry's streams are a real
 * terminal's, so Ctrl-C is the byte the line discipline turns into `SIGINT` and not a
 * byte on a pipe -- which is what `runOnTerminal()` cannot say, and is the whole of the
 * claim: once `repl()` has given the terminal back, Ctrl-C reaches the process as a
 * signal.
 */

if (typeof Bun === 'undefined') {
  console.error('pty.mjs needs a pty, which Node does not have: run it with bun');
  process.exit(1);
}

const [entry, state, node] = process.argv.slice(2);
let screen = '';
const child = Bun.spawn([node, entry], {
  cwd: state,
  env: { ...process.env, TERM: 'xterm-256color', XDG_STATE_HOME: state },
  terminal: {
    cols: 100,
    data(_terminal, data) {
      screen += Buffer.from(data).toString();
    },
    rows: 30,
  },
});

/** Waits for the pattern to be on the screen, and says what was there if it never is. */
async function waitFor(pattern) {
  const start = Date.now();
  while (!pattern.test(screen)) {
    if (child.exitCode !== null) {
      throw new Error(
        `exited ${child.exitCode} before ${pattern}\n${JSON.stringify(screen.slice(-400))}`
      );
    }
    if (Date.now() - start > 20_000) {
      throw new Error(`no ${pattern}\n${JSON.stringify(screen.slice(-400))}`);
    }
    await Bun.sleep(25);
  }
}

try {
  await waitFor(/TypeScript on Node/);
  child.terminal.write('await new Promise(() => {})\r');
  // long enough for the process to end, as it used to, if nothing is holding it
  await Bun.sleep(1500);
  const aliveWhileWaiting = child.exitCode === null;
  child.terminal.write('\x03');
  await waitFor(/Interrupted: the line is abandoned/);
  child.terminal.write('6 * 7\r');
  await waitFor(/42/);
  child.terminal.write('\x04');
  await child.exited;
  console.log(JSON.stringify({ aliveWhileWaiting, code: child.exitCode }));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  child.kill();
}
