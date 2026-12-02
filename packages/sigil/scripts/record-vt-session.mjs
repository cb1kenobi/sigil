/**
 * Records what a program writes to a pty of a fixed size, as JSON.
 *
 *   bun scripts/record-vt-session.mjs COLS ROWS OUT.json [STEP...] -- COMMAND [ARG...]
 *
 * Each step is `wait:SECONDS`, which reads for that long, or `send:TEXT`, which types
 * the text and reads for 0.4 s. The text takes `\xHH`, `\uHHHH`, `\n`, `\r`, `\t`,
 * `\e` and `\\`, so `send:\x1b` is Escape and `send:\x18` is Ctrl-X. The program
 * is read for `WARM` seconds (0.6 by default) before the first step and for half a
 * second after the last, and then killed.
 *
 * Run under Bun because Node has no pty: `Bun.spawn()` with a `terminal` gives the
 * child one of the stated size, which is the whole of what this needs. POSIX only,
 * like Bun's pty. Run by hand; nothing in the suite needs it. What it writes is
 * pasted into `test/vt/sessions.ts`.
 */

import { writeFileSync } from 'node:fs';

if (typeof Bun === 'undefined') {
  console.error('record-vt-session needs a pty, which Node does not have: run it with bun');
  process.exit(1);
}

const args = process.argv.slice(2);
const split = args.indexOf('--');
if (args.length < 4 || split < 3 || split === args.length - 1) {
  console.error(
    'usage: bun scripts/record-vt-session.mjs COLS ROWS OUT.json [STEP...] -- COMMAND [ARG...]'
  );
  process.exit(2);
}
const cols = Number(args[0]);
const rows = Number(args[1]);
const out = args[2];
const steps = args.slice(3, split);
const command = args.slice(split + 1);

/**
 * Turns a step's text into the bytes typed: each escape is the one byte or character
 * it names, and everything else is typed as UTF-8.
 */
function keys(text) {
  const unescaped = text.replace(/\\(x[\da-fA-F]{2}|u[\da-fA-F]{4}|.)/g, (_, esc) => {
    switch (esc[0]) {
      case 'x':
      case 'u':
        return String.fromCharCode(Number.parseInt(esc.slice(1), 16));
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      case 'e':
        return '\x1b';
      default:
        return esc;
    }
  });
  return Buffer.from(unescaped, 'utf8');
}

const chunks = [];
let alive = true;
const child = Bun.spawn(command, {
  env: {
    ...process.env,
    COLUMNS: String(cols),
    LANG: 'en_US.UTF-8',
    LINES: String(rows),
    TERM: 'xterm-256color',
  },
  terminal: {
    cols,
    rows,
    data(_terminal, data) {
      chunks.push(Buffer.from(data));
    },
  },
});
child.exited.then(() => {
  alive = false;
});

const read = (seconds) => Bun.sleep(seconds * 1000);

await read(Number(process.env.WARM ?? '0.6'));
for (const step of steps) {
  if (!alive) {
    break;
  }
  const at = step.indexOf(':');
  const kind = step.slice(0, at);
  const arg = step.slice(at + 1);
  if (kind === 'wait') {
    await read(Number(arg));
  } else if (kind === 'send') {
    child.terminal.write(keys(arg));
    await read(0.4);
  } else {
    console.error(`unknown step: ${step}`);
  }
}
await read(0.5);
child.kill(9);
await child.exited;
child.terminal.close();

const bytes = Buffer.concat(chunks);
writeFileSync(out, JSON.stringify({ cols, rows, command, steps, text: bytes.toString('utf8') }));
console.log(out, bytes.length, 'bytes');
