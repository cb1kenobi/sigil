/**
 * Asks a real terminal what it does with synchronized output, DECSET 2026 (SIG-1446).
 *
 *   node packages/sigil/scripts/sync-output-probe.mjs
 *   node packages/sigil/scripts/sync-output-probe.mjs --die
 *
 * A program may mark a frame: `ESC [ ? 2026 h` before it and `ESC [ ? 2026 l` after, and
 * a terminal that knows the mode shows nothing until the end marker. Before sigil's
 * renderer writes the two, this answers, per terminal: does it know the mode, does a frame
 * look the same with the markers and without, does it stop a half-drawn frame from
 * showing, and what does it do when the end marker never comes.
 *
 * The first command asks questions and prints a line of results. The second begins a frame
 * and exits without ending it, which is what a killed app would do, so that you can see
 * whether the shell after it still works.
 *
 * It imports nothing but Node, unlike `terminal-probe.mjs`, so that the one file can be
 * copied to a machine with no checkout and no build.
 */
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const { stdin, stdout, env } = process;
const BEGIN = '\x1b[?2026h';
const END = '\x1b[?2026l';
const CLEAR = '\x1b[0m\x1b[2J\x1b[H';
const HIDE_CURSOR = '\x1b[?25l';
const SHOW_CURSOR = '\x1b[?25h';

/** How long the frame with no end marker is left open, in ms. */
const OPEN_FOR = 6000;

/** What puts the terminal back, whatever stage was interrupted. */
function restore() {
  if (stdin.isTTY) {
    stdin.setRawMode(false);
  }
  stdout.write(`${END}\x1b[0m${SHOW_CURSOR}`);
}

/**
 * Writes a query and collects what the terminal answers.
 *
 * @param {string} query
 * @param {RegExp} until - What ends the wait early.
 * @returns {Promise<string>} Everything read, which is empty when nothing answered.
 */
async function ask(query, until) {
  let heard = '';
  const listen = (chunk) => void (heard += chunk.toString('latin1'));
  stdin.setRawMode(true);
  stdin.on('data', listen);
  stdin.resume();
  stdout.write(query);
  const deadline = Date.now() + 2000;
  while (!until.test(heard) && Date.now() < deadline) {
    await sleep(20);
  }
  stdin.off('data', listen);
  stdin.pause();
  stdin.setRawMode(false);
  return heard;
}

/** Asks a question on a line of its own and answers what was typed. */
async function question(text) {
  const lines = createInterface({ input: stdin, output: stdout });
  // readline takes Ctrl-C for itself while a question is open
  lines.on('SIGINT', () => {
    restore();
    process.exit(130);
  });
  try {
    return (await lines.question(text)).trim();
  } finally {
    lines.close();
  }
}

/** Asks until the answer is a yes or a no. */
async function yes(text) {
  for (;;) {
    const answer = (await question(`${text} [y/n] `)).toLowerCase();
    if (/^(y|yes|n|no)$/.test(answer)) {
      return answer.startsWith('y');
    }
  }
}

/** A small picture with color, a wide character and an attribute, to compare by eye. */
function picture() {
  const rows = [];
  for (let y = 0; y < 6; y++) {
    let row = '';
    for (let x = 0; x < 30; x++) {
      row += `\x1b[48;5;${16 + ((x + y * 6) % 200)}m `;
    }
    rows.push(`${row}\x1b[0m  row ${y} \x1b[1mbold\x1b[0m \u6f22`);
  }
  return rows.join('\r\n');
}

/** Redraws the screen in two halves with a gap between them, which a mark should hide. */
async function halves(marked) {
  const rows = Math.min(stdout.rows ?? 24, 24) - 2;
  const width = Math.min(stdout.columns ?? 80, 80) - 1;
  const half = Math.floor(rows / 2);
  const block = (color) => `\x1b[4${color}m${' '.repeat(width)}\x1b[0m\r\n`;
  stdout.write(CLEAR + HIDE_CURSOR);
  for (let i = 0; i < 12; i++) {
    const color = i % 2 === 0 ? 4 : 3;
    stdout.write(`${marked ? BEGIN : ''}\x1b[H${block(color).repeat(half)}`);
    await sleep(80);
    stdout.write(`${block(color).repeat(rows - half)}${marked ? END : ''}`);
    await sleep(250);
  }
  stdout.write(CLEAR + SHOW_CURSOR);
}

/** Begins a frame and never ends it, and counts the time in it. */
async function unended() {
  stdout.write(`${CLEAR}${HIDE_CURSOR}${BEGIN}`);
  const started = Date.now();
  while (Date.now() - started < OPEN_FOR) {
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    stdout.write(`\x1b[H\r\n   \x1b[7m  ${seconds} seconds  \x1b[0m`);
    await sleep(100);
  }
  stdout.write(`${END}${CLEAR}${SHOW_CURSOR}`);
}

/** The terminal's own name for itself, as far as the environment says. */
function name() {
  const parts = [env.TERM_PROGRAM, env.TERM_PROGRAM_VERSION, `TERM=${env.TERM ?? '?'}`];
  if (env.WT_SESSION) {
    parts.push('Windows Terminal');
  }
  if (env.TMUX) {
    parts.push('in tmux');
  }
  if (env.STY) {
    parts.push('in screen');
  }
  if (env.SSH_CONNECTION) {
    parts.push('over ssh');
  }
  parts.push(process.platform);
  return parts.filter(Boolean).join(' ');
}

/** What the terminal said of the mode, from a DECRQM reply. */
const SUPPORT = {
  0: 'unknown to it',
  1: 'supported (set)',
  2: 'supported',
  3: 'always on',
  4: 'always off',
};

async function main() {
  if (!stdin.isTTY || !stdout.isTTY) {
    console.error('This asks a terminal questions, so run it in one, not through a pipe.');
    process.exitCode = 1;
    return;
  }

  if (process.argv.includes('--die')) {
    stdout.write(
      'This begins a frame and exits without ending it.\r\n' +
        'Wait for your prompt, then type: echo hello\r\n' +
        'Note whether the prompt and your typing showed at once, after a pause, or never.\r\n' +
        'If it is stuck, type reset and press Enter, or close the window.\r\n'
    );
    await sleep(1500);
    stdout.write(`${BEGIN}(the frame that never ends)\r\n`);
    return;
  }

  process.on('SIGINT', () => {
    restore();
    process.exit(130);
  });

  const terminal = await question(
    `Detected: ${name()}\nTerminal name and version for the results: `
  );

  // the device attributes are asked after the mode, since every terminal answers those: a
  // reply to them and none about the mode is a terminal that does not know the question
  const reply = await ask('\x1b[?2026$p\x1b[c', /\[\?[\d;]*c/);
  const mode = /\[\?2026;(\d)\$y/.exec(reply)?.[1];
  const support = mode === undefined ? 'no answer' : (SUPPORT[mode] ?? `answered ${mode}`);

  // a marker that is printed and not obeyed moves the cursor, so its column says so
  stdout.write(`${CLEAR}[${BEGIN}ABC${END}]`);
  const at = await ask('\x1b[6n', /\[\d+;\d+R/);
  const column = /\[\d+;(\d+)R/.exec(at)?.[1];
  const clean =
    column === undefined ? 'no answer' : column === '6' ? 'yes' : `no, column ${column}`;

  stdout.write(`${CLEAR}Picture 1, without markers:\r\n\r\n${picture()}\r\n\r\n`);
  stdout.write(`Picture 2, with markers:\r\n\r\n${BEGIN}${picture()}${END}\r\n\r\n`);
  const same = await yes('Do the two pictures look the same?');

  await question(
    '\nNext, the screen changes color 12 times. Watch for a half-and-half screen. Enter: '
  );
  await halves(false);
  const tornWithout = await yes('Did you see half-and-half screens?');
  await question('\nThe same again, with markers. Enter: ');
  await halves(true);
  const tornWith = await yes('Did you see half-and-half screens this time?');

  await question(
    `\nLast, a frame that is not ended for ${OPEN_FOR / 1000} seconds. ` +
      'Note the FIRST number you see. Enter: '
  );
  await unended();
  const first = await question(
    'First number you saw (0.0 if it counted from the start, none if nothing showed): '
  );

  const cells = [
    terminal || name(),
    name(),
    support,
    clean,
    same ? 'yes' : 'no',
    tornWithout ? 'yes' : 'no',
    tornWith ? 'yes' : 'no',
    first || '?',
  ];
  stdout.write(
    '\nCopy these lines into the results:\n\n' +
      '| terminal | detected | mode 2026 | markers invisible | same picture | torn without | torn with | unended frame shown at |\n' +
      '| -- | -- | -- | -- | -- | -- | -- | -- |\n' +
      `| ${cells.join(' | ')} |\n\n` +
      'Then run it again with --die.\n'
  );
}

await main();
