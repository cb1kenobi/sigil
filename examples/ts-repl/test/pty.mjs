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

if (typeof Bun === 'undefined') {
  console.error('pty.mjs needs a pty, which Node does not have: run it with bun');
  process.exit(1);
}

const [entry, state, node] = process.argv.slice(2);

/** Written by a router once it is reading keys, and again at the start of every prompt. */
const PASTE_ON = '\x1b[?2004h';
/**
 * How long any one thing may take, so that a hang says where it hung. Four of them and the
 * pause below stay inside the 60 seconds `interrupt.test.ts` gives the whole run, so what
 * ends a stuck run is this, with the screen it was stuck on, and never that test's kill.
 */
const LIMIT = 10_000;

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

/** Waits for `done()` to be true, and says what was on the screen if it never is. */
async function until(done, what) {
  const start = Date.now();
  while (!done()) {
    if (child.exitCode !== null) {
      throw new Error(
        `exited ${child.exitCode} before ${what}\n${JSON.stringify(screen.slice(-400))}`
      );
    }
    if (Date.now() - start > LIMIT) {
      throw new Error(`no ${what}\n${JSON.stringify(screen.slice(-400))}`);
    }
    await Bun.sleep(25);
  }
}

/** How many prompts have been up so far: one per `PASTE_ON`. */
function prompts() {
  return screen.split(PASTE_ON).length - 1;
}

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
 * Waits for the next prompt that is reading keys, and says where the screen was when it came.
 *
 * @returns What was drawn after the one before it, up to and including this one.
 */
async function nextPrompt() {
  const from = screen.length;
  await until(() => prompts() > seen, 'a prompt reading keys');
  seen++;
  return screen.slice(from);
}

/** What a screen says, without the colour: `42` is a number and not the colour of one. */
function plain(text) {
  return text.replace(/\p{Cc}\[[0-9;?]*[A-Za-z]/gu, '');
}

try {
  await nextPrompt();
  child.terminal.write('await new Promise(() => {})\r');
  // long enough for the process to end, as it used to, if nothing is holding it
  await Bun.sleep(1500);
  const aliveWhileWaiting = child.exitCode === null;
  child.terminal.write('\x03');
  const interrupted = await nextPrompt();
  if (!/Interrupted: the line is abandoned/.test(plain(interrupted))) {
    throw new Error(`no Interrupted before the next prompt\n${JSON.stringify(interrupted)}`);
  }
  child.terminal.write('6 * 7\r');
  const answered = await nextPrompt();
  if (!/\b42\b/.test(plain(answered))) {
    throw new Error(`no 42 before the next prompt\n${JSON.stringify(answered)}`);
  }
  child.terminal.write('\x04');
  await exitedWithin(LIMIT);
  console.log(JSON.stringify({ aliveWhileWaiting, code: child.exitCode }));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  child.kill();
}
