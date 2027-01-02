/**
 * Another program's screen in a box: `TerminalView()` over a real child process.
 *
 *   node demos/components/70-terminal-view.js          <- the child in a box, in a terminal
 *   node demos/components/70-terminal-view.js | cat    <- types to it itself, and prints the screen
 *
 * The child is a few lines of Node that draw the way a full-screen program does:
 * clear the screen, put a title at the top, redraw a progress bar in place with
 * the cursor moved to it and the line erased, and echo what is typed at a prompt
 * it keeps on row five. `taskLog` would show every one of those redraws as another
 * line; the emulator applies them, so the box shows what a terminal would.
 *
 * It runs over pipes, which is all Node has -- so it is a program that draws
 * without a terminal, and the demo asks it to with the environment
 * `spawnInEmulator()` sets. Keys the box is given are encoded and written to its
 * stdin, so what is typed arrives at the child as it would at a terminal; Ctrl-D
 * ends it, and Ctrl-Q ends the demo, being a binding, which is consulted before
 * the focused box and so is not the child's to swallow. The box has the focus from
 * the start, and Ctrl-C is the child's as well: the app's own Ctrl-C quit is turned
 * off, as a terminal hands Ctrl-C to what runs in it. Over pipes there is no line
 * discipline to turn it into a signal, so the child reads the byte and drops the line
 * it was typing, as a shell does.
 *
 * Piped there is nobody to type, so the demo plays the keys through
 * `createTestTerminal()` and prints the screen after each step.
 */
import { runApp, useApp } from '@ttylabs/sigil/app';
import { TerminalView } from '@ttylabs/sigil/components/terminal-view';
import { box, text } from '@ttylabs/sigil/element';
import { onMount } from '@ttylabs/sigil/renderer';
import { createTestTerminal, ctrl, frame, KEYS } from '@ttylabs/sigil/testing';
import { createEmulator, spawnInEmulator } from '@ttylabs/sigil/vt';

const live = process.stdin.isTTY && process.stdout.isTTY;

/** The child: a program that draws with the cursor, written as the one line it is run with. */
const CHILD = String.raw`
const out = (s) => process.stdout.write(s);
let typed = '';
let percent = 0;
out('\x1b[2J\x1b[H\x1b[1;36mbuild watcher\x1b[0m   Ctrl-D quits\r\n');
const draw = () => {
  const filled = Math.round(percent / 10);
  out('\x1b[3;1H\x1b[2K\x1b[32m' + '#'.repeat(filled) + '\x1b[90m' + '.'.repeat(10 - filled) + '\x1b[0m ' + percent + '%');
  out('\x1b[5;1H\x1b[2K> ' + typed);
};
draw();
const timer = setInterval(() => {
  percent = Math.min(100, percent + 25);
  draw();
  if (percent === 100) clearInterval(timer);
}, 30);
process.stdin.on('data', (data) => {
  for (const ch of String(data)) {
    if (ch === '\x03') {
      typed = '';
      out('\x1b[6;1H\x1b[2K^C, the line dropped');
    } else if (ch === '\x04') {
      out('\x1b[7;1H\x1b[33mbye\x1b[0m\r\n');
      process.exit(0);
    } else if (ch === '\r') {
      out('\x1b[6;1H\x1b[2Kyou sent: ' + typed);
      typed = '';
    } else if (ch === '\x7f') {
      typed = typed.slice(0, -1);
    } else {
      typed += ch;
    }
  }
  draw();
});
`;

/** The app: a heading and the child, filling what is left. */
function TerminalDemo(vt, child) {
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
    text('node, run over pipes, in a TerminalView  ·  Ctrl-D ends the child, Ctrl-Q the demo', {
      class: 'sigil-muted',
      height: 1,
    }),
    view
  );
}

/** Starts the child, with the screen it will draw on already the size it is shown at. */
function start(columns, rows) {
  // the box is two cells narrower and three rows shorter than the screen: its border and the heading
  const vt = createEmulator({ cols: columns - 2, rows: rows - 3 });
  const child = spawnInEmulator(vt, process.execPath, ['-e', CHILD]);
  return { child, vt };
}

if (live) {
  const { child, vt } = start(process.stdout.columns ?? 80, process.stdout.rows ?? 24);
  // Ctrl-C belongs to the child, as in any terminal: Ctrl-Q is the way out
  const app = runApp(() => TerminalDemo(vt, child), { mouse: true, quit: false });
  child.exited.then(() => {
    // leave the last screen up for a moment, which is the time to read "bye"
    setTimeout(() => app.exit(0), 700);
  });
  process.exitCode = await app.exited;
  child.kill();
} else {
  const term = createTestTerminal({ colorLevel: 0, columns: 40, rows: 11 });
  const { child, vt } = start(40, 11);
  const app = runApp(() => TerminalDemo(vt, child), {
    console: false,
    detect: false,
    mouse: true,
    quit: false,
    terminal: term.terminal,
  });
  await frame(app);

  /** Waits for the child to have drawn something, which is the only thing it can be waited on for. */
  const until = async (words) => {
    const deadline = Date.now() + 5000;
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

  await until('100%');
  await show('the child redrew its bar in place, and the box shows the result, not the redraws');

  await term.press('h', 'e', 'l', 'l', 'o');
  await until('> hello');
  await show('typed: each key was encoded and written to the child, which echoed it');

  await term.press(KEYS.backspace, KEYS.enter);
  await until('you sent: hell');
  await show('Backspace and Enter reached it too: the child answered on its own row');

  await term.press('o', 'o', 'p', 's', ctrl('c'));
  await until('^C, the line dropped');
  await show('Ctrl-C went to the child rather than ending the demo, and it dropped the line');

  await term.press(ctrl('d'));
  await until('bye');
  await show('Ctrl-D ended it: what a program prints as it exits is on the screen');

  const exit = await child.exited;
  console.log(`the child exited with code ${exit.code}`);
  app.exit(0);
  await app.exited;
}
