/**
 * A REPL: a prompt line that comes back, over a fixed word list.
 *
 *   node demos/components/68-repl.js          <- a prompt, in a terminal
 *   node demos/components/68-repl.js | cat    <- plays the keys itself, and prints the screen
 *
 * One `repl()` over `wordCompleter()`, wrapped so that only the first word is completed
 * -- `deploy deploy` is nothing to suggest, and `wordCompleter()` itself stays a plain
 * word list, which is right where words may repeat. Tab completes the way bash does:
 * `d` offers `deploy` and `destroy` in the popup and Tab leaves it alone, `dep` and Tab
 * is `deploy`, and the dim text after the caret is only ever what Tab would insert -- so
 * there is none after `de`, where the two disagree. Down moves into the popup and Tab
 * then takes the row it is on; Right (or End) takes the dim text; Escape puts the popup
 * away. Up and Down walk the lines already run, Ctrl-R searches them, and the history is
 * a file under the XDG state directory -- here a temporary one -- that a second REPL
 * reads and appends to without losing a line. The footer is a function of the line: it
 * says what a `deploy` line wants.
 *
 * The commands check their own arguments, by hand -- a parser's errors are what
 * `commandRepl()` will bring -- and **throw** when one is missing or wrong: `deploy` alone
 * is `missing <env>`, `deploy mars` names the environments there are, `destroy prod`
 * wants `--force`, and `rollback abc` wants a number. A command that throws is the Repl's
 * own case, and what it does is write the message to stderr and draw the prompt again.
 *
 * Ctrl-C clears the line and a second one on an empty line leaves, as does Ctrl-D,
 * which is what `node` does. What `console.log()` prints while the line is up goes
 * above it, and `status` below logs from a timer to show it.
 *
 * Piped there is nobody to type, so the demo plays the keys through
 * `createTestTerminal()` and prints the screen after each step, which is also what
 * a test of your own REPL would do. Piped *input* is the other no-terminal case, and
 * is not this one: `echo 'status' | node my-repl.js` reads lines with no editing
 * and no prompt, and `repl.test.ts` pins it.
 */
import { repl, wordCompleter } from '@ttylabs/sigil/components/repl';
import { createTestTerminal, ctrl, KEYS, tick } from '@ttylabs/sigil/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const WORDS = [
  { hint: 'ship a build', label: 'deploy' },
  { hint: 'tear it down', label: 'destroy' },
  { hint: 'what is running', label: 'status' },
  { hint: 'go back one', label: 'rollback' },
  { hint: 'leave', label: 'quit' },
];

/**
 * Completes the command name and nothing after it.
 *
 * `wordCompleter()` completes whichever word the caret is in, which is right for a list
 * of tags and wrong for a command line, where what follows a command is an argument.
 * So it is asked only while the caret is in the first word.
 */
const word = wordCompleter(WORDS);
const commandName = (line, cursor, signal) =>
  /^\s*\S*$/.test(line.slice(0, cursor)) ? word(line, cursor, signal) : undefined;

/** The environments there are. */
const ENVS = ['dev', 'staging', 'prod'];

/** What each command wants after it, for the footer. */
const USAGE = {
  deploy: 'deploy <dev|staging|prod> [--dry-run]',
  destroy: 'destroy <dev|staging|prod> --force',
  rollback: 'rollback [steps]',
};

/**
 * Checks an environment argument, by hand.
 *
 * What a schema's parser would say is `commandRepl()`'s to say; this is a REPL with no
 * parser behind it, so the demo's commands check their own arguments and **throw**.
 * Throwing is what a failing command does here: `repl()` writes the message to stderr
 * and the prompt comes back, which is the behaviour being shown.
 *
 * @param {string} command
 * @param {string | undefined} env
 */
function checkEnv(command, env) {
  if (env === undefined) {
    throw new Error(`${command}: missing <env>`);
  }
  if (!ENVS.includes(env)) {
    throw new Error(`${command}: unknown env "${env}" (dev, staging or prod)`);
  }
}

/** The footer: the usage of the command the line starts with. */
const footer = (line) => USAGE[line.trim().split(/\s+/)[0]];

/**
 * Where a command writes: the console, which is the terminal's own in a terminal.
 * The piped run points it at the faked terminal instead, so that what a command
 * prints is on the screen that is shown rather than in between the screens.
 */
let print = (text) => console.log(text);

/**
 * Runs a line. A command with a missing or bad argument throws, and `quit` ends the session; `status` logs from a timer, which lands
 * above the prompt that is up by then -- `console.log()` while a line is up is
 * written above it, which is what this shows, and why the piped run's own
 * output goes through `process.stdout` and not the console it would be caught by.
 */
function onSubmit(line, { exit }) {
  const [command, ...args] = line.trim().split(/\s+/);
  const operands = args.filter((arg) => !arg.startsWith('--'));
  if (command === 'deploy') {
    checkEnv(command, operands[0]);
  } else if (command === 'destroy') {
    checkEnv(command, operands[0]);
    if (!args.includes('--force')) {
      throw new Error('destroy: --force is required');
    }
  } else if (command === 'rollback' && operands[0] !== undefined && !/^\d+$/.test(operands[0])) {
    throw new Error(`rollback: steps must be a number, not "${operands[0]}"`);
  }

  if (command === 'quit') {
    exit();
  } else if (command === 'status') {
    setTimeout(() => console.log('  (a task finished)'), 20);
    print('2 services running');
  } else if (command in USAGE) {
    print(`ran: ${line}`);
  } else {
    print(`unknown command: ${command}`);
  }
}

/**
 * Prints the bottom of the screen as it is now: the last ten rows, which is where the
 * prompt and what the last line did are, and keeps a growing session readable.
 *
 * @param {string} title
 * @param {import('@ttylabs/sigil/testing').TestTerminal} ui
 */
function show(title, ui) {
  // not `console.log()`: the REPL has the console while its line is up, and would
  // draw what is printed onto the very screen being printed
  process.stdout.write(`\n-- ${title}\n`);
  for (const line of ui.lines.slice(-10)) {
    process.stdout.write(`${line.trimEnd()}\n`);
  }
}

const dir = mkdtempSync(join(tmpdir(), 'sigil-repl-demo-'));
const historyFile = join(dir, 'history');

try {
  const options = {
    completer: commandName,
    footer,
    historyFile,
    onSubmit,
    prompt: 'ops> ',
  };

  if (process.stdin.isTTY && process.stdout.isTTY) {
    await repl({ ...options, help: true });
  } else {
    process.stdout.write('No terminal, so the keys are played through createTestTerminal().\n');

    const ui = createTestTerminal({ columns: 56, rows: 16 });
    print = (text) => void ui.terminal.write(`${text}\n`);
    const session = repl({ ...options, frameMs: 0, terminal: ui.terminal });
    await tick();
    show('opened', ui);

    await ui.press('d', 'e', KEYS.tab);
    show('"de" and Tab: deploy and destroy both begin with it, so the popup stays', ui);

    await ui.press('p');
    show('"dep": one word begins with it, and the dim text is what Tab would add', ui);

    await ui.press(KEYS.tab, ' ');
    show('Tab completed "deploy", and nothing is offered after a command', ui);

    await ui.press('p', 'r', 'o', 'd');
    show('the footer reads the line', ui);

    await ui.press(KEYS.enter);
    show('run: the line stays in the scrollback and the prompt comes back', ui);

    // a command that throws: the Repl writes its message to stderr -- the faked
    // terminal's, which is on this screen -- and the prompt comes back
    await ui.press(...'deploy', KEYS.enter);
    show('"deploy" alone: the command threw "missing <env>", and the prompt is back', ui);

    await ui.press(...'deploy mars', KEYS.enter);
    show('"deploy mars": an environment it does not know, and the ones it does', ui);

    await ui.press(...'destroy prod', KEYS.enter);
    show('"destroy prod": --force is required', ui);

    await ui.press(...'rollback abc', KEYS.enter);
    show('"rollback abc": steps must be a number', ui);

    await ui.press('s', 't', KEYS.down, KEYS.tab, KEYS.enter);
    await new Promise((resolve) => setTimeout(resolve, 60));
    show('"st", Down, Tab took the highlighted row; a timer logged above the prompt', ui);

    await ui.press(ctrl('r'), 'd', 'e', 'p');
    show('Ctrl-R, "dep": the newest line holding it', ui);

    await ui.press(KEYS.enter);
    show('Enter puts it in the line without running it', ui);

    await ui.press(ctrl('c'));
    await ui.press(ctrl('c'));
    show('Ctrl-C cleared the line; a second, on an empty one, says how to leave', ui);

    await ui.press(ctrl('d'));
    await session;
    show('Ctrl-D: the session is over', ui);
  }
} finally {
  rmSync(dir, { force: true, recursive: true });
}
