/**
 * A shell in a box: `TerminalView()` over a child that has a terminal of its own.
 *
 *   node demos/pty/01-terminal.js          <- your shell, in a box, in a terminal
 *   node demos/pty/01-terminal.js | cat    <- a child that needs a terminal, typed to
 *
 * `spawnInEmulator()` from `@ttylabs/pty` takes the place of the one in
 * `@ttylabs/sigil/vt`, which runs a child over pipes. Here the child reads `isTTY` as
 * true, learns its size from the terminal and hears a resize, and the terminal's line
 * discipline does what a pipe cannot: it echoes what is typed and hands the child a
 * line when Enter is pressed. So it runs the programs that refuse pipes -- a shell, an
 * editor, `top`. The box has the focus from the start, so typing goes to the child.
 * Ctrl-C is the child's too: the app's own Ctrl-C quit is turned off, because a
 * terminal hands Ctrl-C to whatever runs in it -- so `node` in the box is interrupted
 * and the shell carries on. Ctrl-Q ends the demo, being a binding, which is consulted
 * before the focused box.
 *
 * Piped there is nobody to type, so the demo runs a child that refuses to start without
 * a terminal, plays keys to it through `createTestTerminal()`, and prints the screen
 * after each step.
 */
import { spawnInEmulator } from '@ttylabs/pty';
import { runApp, useApp } from '@ttylabs/sigil/app';
import { TerminalView } from '@ttylabs/sigil/components/terminal-view';
import { box, text } from '@ttylabs/sigil/element';
import { onMount } from '@ttylabs/sigil/renderer';
import { createTestTerminal, frame, KEYS } from '@ttylabs/sigil/testing';
import { createEmulator } from '@ttylabs/sigil/vt';

const live = process.stdin.isTTY && process.stdout.isTTY;

/**
 * The child for the piped run: it will not start over pipes, says what its terminal
 * is, and reads lines the way a program that never touches raw mode does -- the
 * terminal echoes them and hands each one over on Enter.
 */
const CHILD = String.raw`
if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error('not a terminal');
  process.exit(1);
}
const size = () => process.stdout.columns + 'x' + process.stdout.rows;
console.log('a terminal, ' + size() + ', TERM=' + process.env.TERM);
process.stdout.on('resize', () => console.log('resized to ' + size()));
process.stdout.write('> ');
process.stdin.on('data', (data) => {
  const line = String(data).trim();
  if (line === 'exit') {
    console.log('bye');
    process.exit(0);
  }
  console.log('read a line: ' + line);
  process.stdout.write('> ');
});
`;

/** The app: a heading and the child, filling what is left. */
function TerminalDemo(vt, child, title) {
  const app = useApp();
  // a binding, so the child cannot swallow the one key that leaves the demo
  app.input.bind('ctrl+q', () => app.exit(0));
  const view = TerminalView({
    emulator: vt,
    onInput: (data) => child.write(data),
    onResize: ({ cols, rows }) => child.resize(cols, rows),
    props: { 'border-style': 'single', 'flex-grow': 1 },
  });
  // the box is the whole point of the app, so it starts with the focus rather than
  // waiting for a Tab -- which, once it is focused, is the child's key anyway
  onMount(() => app.input.focus.focus(view));
  return box(
    { 'flex-direction': 'column', 'flex-grow': 1 },
    text(`${title}  ·  Ctrl-Q quits`, { class: 'sigil-muted', height: 1 }),
    view
  );
}

if (live) {
  // the box is two cells narrower and three rows shorter than the screen: its border and the heading
  const vt = createEmulator({
    cols: (process.stdout.columns ?? 80) - 2,
    rows: (process.stdout.rows ?? 24) - 3,
  });
  const shell =
    process.platform === 'win32'
      ? (process.env.COMSPEC ?? 'cmd.exe')
      : (process.env.SHELL ?? '/bin/sh');
  const child = spawnInEmulator(vt, shell);
  const app = runApp(() => TerminalDemo(vt, child, `${shell}, under a pty, in a TerminalView`), {
    mouse: true,
    // Ctrl-C belongs to the child, as in any terminal: Ctrl-Q is the way out
    quit: false,
  });
  child.exited.then(() => app.exit(0));
  process.exitCode = await app.exited;
  child.kill();
} else {
  const term = createTestTerminal({ colorLevel: 0, columns: 44, rows: 10 });
  const vt = createEmulator({ cols: 42, rows: 7 });
  const child = spawnInEmulator(vt, process.execPath, ['-e', CHILD]);
  const app = runApp(() => TerminalDemo(vt, child, 'node, under a pty'), {
    console: false,
    detect: false,
    quit: false,
    terminal: term.terminal,
  });
  await frame(app);

  /** Waits for the child to have drawn something, which is the only thing it can be waited on for. */
  const until = async (words) => {
    const deadline = Date.now() + 10_000;
    while (!vt.text().join('\n').includes(words)) {
      if (Date.now() > deadline) {
        throw new Error(`The child never drew "${words}": ${JSON.stringify(vt.text())}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await frame(app);
  };

  /** Prints the screen under a heading. */
  const show = async (label) => {
    await frame(app);
    const screen = term.viewport.map((line) => line.trimEnd()).join('\n');
    console.log(`-- ${label}\n${screen}\n`);
  };

  await until('TERM=');
  await show('it started, because it has a terminal, and knows the size of the box');

  await term.press('h', 'i');
  await until('> hi');
  await show('typed: the terminal echoed it, and the child has not read anything yet');

  await term.press(KEYS.enter);
  await until('read a line: hi');
  await show('Enter: the terminal handed the child the line');

  term.resize(40, 10);
  if (process.platform === 'win32') {
    // ConPTY tells a Node child about a resize only while it reads its input raw
    await show('the box narrowed; on Windows a child reading lines is not told');
  } else {
    await until('resized to 38x');
    await show('the box narrowed, and the child heard about it');
  }

  await term.press('e', 'x', 'i', 't', KEYS.enter);
  await until('bye');
  const exit = await child.exited;
  await show(`it exited with code ${exit.code}`);
  app.exit(0);
  await app.exited;
}
