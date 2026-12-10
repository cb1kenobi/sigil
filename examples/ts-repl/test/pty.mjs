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
 *
 * Nothing is typed until the prompt that is to read it is up and reading keys. Between two
 * lines `repl()` gives the terminal back, so for a moment it is cooked, and a key written
 * then is the line discipline's rather than the program's: on Linux a Ctrl-D there is not
 * the byte `0x04` at all but an end-of-file mark in the discipline, which reads back as a
 * NUL once raw mode is set, so the REPL never hears it and the process never exits. What
 * says the prompt is ready is `ESC [ ? 2004 h`, the bracketed paste a router turns on
 * *after* it has set raw mode; the text before it says nothing about the mode.
 */

import { strip } from '@ttylabs/sigil/ansi';

if (typeof Bun === 'undefined') {
  console.error('pty.mjs needs a pty, which Node does not have: run it with bun');
  process.exit(1);
}

const [entry, state, node] = process.argv.slice(2);

/** Written by a router once it is reading keys, and again at the start of every prompt. */
const PASTE_ON = '\x1b[?2004h';
/** Written as a router gives the terminal back, which is a line leaving its prompt. */
const PASTE_OFF = '\x1b[?2004l';
/**
 * How long any one thing may take, so that a hang says where it hung. Four of them and the
 * pause below stay inside the 60 seconds `interrupt.test.ts` gives the whole run, so what
 * ends a stuck run is this, with the screen it was stuck on, and never that test's kill.
 */
const LIMIT = 10_000;

let screen = '';
const child = Bun.spawn([node, entry], {
  cwd: state,
  // an inherited `SIGIL_ACCESSIBLE` would make the entry read lines and never draw a prompt
  env: {
    ...process.env,
    SIGIL_ACCESSIBLE: undefined,
    TERM: 'xterm-256color',
    XDG_STATE_HOME: state,
  },
  terminal: {
    cols: 100,
    data(_terminal, data) {
      screen += Buffer.from(data).toString();
    },
    rows: 30,
  },
});

/** Whether the process is gone, by its exit or by a signal: a signalled one has no exit code. */
function gone() {
  return child.exitCode !== null || child.signalCode !== null;
}

/** Waits for `done()` to be true, and says what was on the screen if it never is. */
async function until(done, what) {
  const start = Date.now();
  while (!done()) {
    if (gone()) {
      throw new Error(
        `exited ${child.exitCode ?? child.signalCode} before ${what}\n${JSON.stringify(screen.slice(-400))}`
      );
    }
    if (Date.now() - start > LIMIT) {
      throw new Error(`no ${what}\n${JSON.stringify(screen.slice(-400))}`);
    }
    await Bun.sleep(25);
  }
}

/** How many times `mark` has been written so far. */
function count(mark) {
  return screen.split(mark).length - 1;
}

/** How many prompts the script has been through: each is one `PASTE_ON`. */
let seen = 0;

/** Waits for the process to end, and says what was on the screen if it does not. */
async function exitedWithin(ms) {
  let timer;
  try {
    await Promise.race([
      child.exited,
      new Promise((_resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(new Error(`still running after Ctrl-D\n${JSON.stringify(screen.slice(-400))}`)),
          ms
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Waits for the next prompt that is reading keys.
 *
 * @returns What was drawn between the prompt before it and this one, without the colour:
 *   `42` is a number and not the colour of one, and what a later prompt drew is not an
 *   answer to this line.
 */
async function nextPrompt() {
  await until(() => count(PASTE_ON) > seen, 'a prompt reading keys');
  return strip(screen.split(PASTE_ON)[seen++]);
}

try {
  await nextPrompt();
  child.terminal.write('await new Promise(() => {})\r');
  // the line has left its prompt, so the terminal is cooked and a Ctrl-C is a signal
  await until(() => count(PASTE_OFF) > 0, 'the line to leave its prompt');
  // long enough for the process to end, as it used to, if nothing is holding it
  await Bun.sleep(1500);
  const aliveWhileWaiting = !gone();
  child.terminal.write('\x03');
  const interrupted = await nextPrompt();
  if (!/Interrupted: the line is abandoned/.test(interrupted)) {
    throw new Error(`no Interrupted before the next prompt\n${JSON.stringify(interrupted)}`);
  }
  child.terminal.write('6 * 7\r');
  const answered = await nextPrompt();
  if (!/\n42\r?\n/.test(answered)) {
    throw new Error(
      `no 42 on a line of its own before the next prompt\n${JSON.stringify(answered)}`
    );
  }
  if (gone()) {
    throw new Error(`exited ${child.exitCode ?? child.signalCode} before Ctrl-D was typed`);
  }
  child.terminal.write('\x04');
  await exitedWithin(LIMIT);
  console.log(JSON.stringify({ aliveWhileWaiting, code: child.exitCode }));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  // not the default `SIGTERM`: a child stuck in a handler for it would keep this script alive
  child.kill('SIGKILL');
}
