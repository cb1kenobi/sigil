/**
 * The REPL: `Repl`'s options, filled in from a session.
 *
 * Everything here is glue. The line editor, the history, the popup, the footer slot,
 * the highlighting and Ctrl-C, Ctrl-D, Ctrl-R and Ctrl-S are `repl()`'s, and what a
 * line means is `createSession()`'s: this is the part that says which of the one
 * answers the other's questions.
 */

import { isContinued } from './scan.ts';
import { createSession, DOT_COMMANDS, type Session, type Suggestion } from './session.ts';
import { TypeScriptError } from './strip.ts';
import { ansi } from '@ttylabs/sigil/ansi';
import { highlightCode } from '@ttylabs/sigil/components/highlight';
import { repl, type ReplOptions } from '@ttylabs/sigil/components/repl';
import { replHistoryFile } from '@ttylabs/sigil/components/repl-history';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inspect, types } from 'node:util';

/** What `startRepl()` takes: everything `repl()` does, and where the output goes. */
export interface TsReplOptions extends Partial<Omit<ReplOptions, 'onSubmit'>> {
  /** Whether to say what this is before the first prompt. Defaults to whether anyone is typing. */
  banner?: boolean;
  /** The session the lines run in. Defaults to a new one. */
  session?: Session;
  /** Where a result goes. Defaults to `console.log`, which is the real one while a command runs. */
  writeOut?: (text: string) => void;
  /** Where an error goes. Defaults to `console.error`. */
  writeErr?: (text: string) => void;
  /**
   * Subscribes to the key that abandons a line that is waiting, and returns what undoes it.
   * Defaults to `SIGINT`, which is what Ctrl-C is once `repl()` has given the terminal back.
   */
  interrupts?: (listener: () => void) => () => void;
  /** Where `.load` and `.save` resolve a relative name from. Defaults to the working directory. */
  cwd?: string;
}

/** What `.load` says when `SIGINT` arrived between two of its lines and not inside one. */
const INTERRUPTED_LOAD = 'Interrupted by SIGINT: the rest of the file is not loaded.';

/** What a line that was abandoned rejects with. */
class Interrupted extends Error {}

/** Ctrl-C, as a process hears it while the terminal is not in raw mode. */
function onSigint(listener: () => void): () => void {
  process.on('SIGINT', listener);
  return () => void process.off('SIGINT', listener);
}

/**
 * Waits for `work`, or for an interrupt, whichever comes first.
 *
 * A line that is waiting on an `await` has the terminal given back to it and nothing is
 * reading stdin, so the key that ends it is a signal and not a key event. The work is not
 * stopped -- a promise cannot be -- only no longer waited for, and a rejection it makes
 * afterwards is handled here so that it is not an unhandled one.
 *
 * @param work - What the line came to.
 * @param interrupts - Where an interrupt is heard.
 * @param hold - Whether to keep the process alive meanwhile: a signal handler does not, so a
 *   promise that never settles would otherwise end it, with Node's exit 13.
 * @returns What `work` resolved with.
 * @throws `Interrupted`, or what `work` rejected with.
 */
function interruptible<T>(
  work: Promise<T>,
  interrupts: (listener: () => void) => () => void,
  hold: boolean
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = hold ? setInterval(() => {}, 2 ** 30) : undefined;
    const off = interrupts(() => {
      settle();
      reject(new Interrupted('interrupted'));
    });
    function settle(): void {
      off();
      clearInterval(timer);
    }
    work.then(
      (value) => {
        settle();
        resolve(value);
      },
      (error: unknown) => {
        settle();
        reject(error);
      }
    );
  });
}

/** The REPL's commands that take a file, and the name they were given. */
const FILE_COMMAND = /^\s*\.(load|save)(?:[ \t]+([^\n]*?))?[ \t]*$/;

/** What `.help` says. */
const HELP = [
  ...DOT_COMMANDS.map((command) => `${command.label.padEnd(8)} ${command.hint}`),
  '',
  'Types are stripped, not checked. Tab completes; Ctrl-R and Ctrl-S search the history.',
].join('\n');

/**
 * What a value looks like when it is printed, as `node` prints one.
 *
 * @param value - What a line came to.
 * @param level - How much colour the terminal has.
 * @param width - How wide it is.
 */
export function format(value: unknown, level: number, width = 80): string {
  return inspect(value, {
    breakLength: Math.max(40, Math.min(width, 100)),
    colors: level > 0,
    depth: 2,
    maxArrayLength: 100,
    maxStringLength: 10_000,
  });
}

/**
 * What an error is said as: `Uncaught` and its name and message, never a stack.
 *
 * `isNativeError()` and not `instanceof`, since an error thrown by the program was made
 * by the context's own `Error`.
 */
export function formatError(error: unknown, level: number): string {
  const text = types.isNativeError(error)
    ? `${error.name}: ${error.message}`
    : `Uncaught ${inspect(error, { colors: false, depth: 1 })}`;
  const styled = level > 0 ? ansi.red(text) : text;
  return types.isNativeError(error) ? `Uncaught ${styled}` : styled;
}

/** The suggestion as a choice the popup lists: its word, and what it is dimmed after it. */
function choice(suggestion: Suggestion): { hint: string; label: string } {
  return { hint: suggestion.hint, label: suggestion.label };
}

/**
 * Runs the REPL until it is left.
 *
 * @param options - `repl()`'s options, which win, and where the output goes.
 * @returns When the session ends.
 */
export async function startRepl(options: TsReplOptions = {}): Promise<void> {
  const {
    banner,
    session = createSession(),
    writeErr = (text) => console.error(text),
    writeOut = (text) => console.log(text),
    interrupts = onSigint,
    cwd = process.cwd(),
    ...rest
  } = options;
  const level = rest.colorLevel ?? rest.terminal?.colorLevel ?? ansi.level;
  const width = rest.terminal?.width ?? process.stdout.columns ?? 80;
  const typing = rest.terminal !== undefined || (process.stdin.isTTY && process.stdout.isTTY);

  if (banner ?? typing) {
    writeOut(`TypeScript on Node ${process.version}: types are stripped, not checked. Try .help`);
  }

  /** Every line this session ran, as it was entered and not as it was stripped. */
  const entered: string[] = [];

  /** Runs one line and prints what it came to; says whether it was abandoned. */
  async function run(line: string): Promise<boolean> {
    entered.push(line);
    try {
      // nobody typing means a pipe, where Ctrl-C is not the REPL's to hear: the default
      // `SIGINT` ends the process, and a listener would turn that into one abandoned line
      const { value } = await interruptible(
        session.run(line),
        typing ? interrupts : () => () => {},
        typing
      );
      writeOut(format(value, level, width));
    } catch (error) {
      if (error instanceof Interrupted) {
        // a line that was given up is not one to replay
        entered.pop();
        writeErr('Interrupted: the line is abandoned, and what it was waiting on is not stopped.');
        return true;
      }
      writeErr(error instanceof TypeScriptError ? error.message : formatError(error, level));
      // `breakOnSigint` stopped a synchronous script: Ctrl-C, which a load does not go on past
      return (error as { code?: unknown } | null)?.code === 'ERR_SCRIPT_EXECUTION_INTERRUPTED';
    }
    return false;
  }

  /** `.save`: writes what this session was given, one entry after another. */
  function save(name: string): void {
    if (name === '') {
      writeErr('.save needs a file name.');
      return;
    }
    const path = resolve(cwd, name);
    try {
      writeFileSync(path, entered.map((line) => `${line}\n`).join(''));
      writeOut(`Session saved on: ${name}`);
    } catch (error) {
      writeErr(`Cannot save ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * `.load`: runs a file a line at a time, through the path typed input takes.
   *
   * A line that leaves a bracket or a template open is joined with the ones after it, as
   * Enter would hold it, so a file written by `.save` loads as it was entered.
   */
  async function load(name: string): Promise<void> {
    if (name === '') {
      writeErr('.load needs a file name.');
      return;
    }
    let text: string;
    try {
      const path = resolve(cwd, name);
      if (!statSync(path).isFile()) {
        writeErr(`Cannot load ${name}: not a file.`);
        return;
      }
      text = readFileSync(path, 'utf-8');
    } catch (error) {
      writeErr(`Cannot load ${name}: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    // A line listens for `SIGINT` only while it runs, and between two lines of a file the
    // terminal is cooked and nothing is listening: a signal there has no handler and ends the
    // process, `Ctrl-C` ending the whole REPL and not the load (SIG-1248). So the load listens
    // for the whole of it, and what it hears between lines it takes at the next one. While a
    // synchronous script runs `breakOnSigint` disables this listener and stops the script itself.
    let interrupted = false;
    const off = typing
      ? interrupts(() => {
          interrupted = true;
        })
      : () => {};
    try {
      let held: string[] = [];
      for (const row of text.replace(/\r\n?/g, '\n').split('\n')) {
        const line = [...held, row].join('\n');
        if (line.trim() === '') {
          held = [];
          continue;
        }
        if (isContinued(line)) {
          held = [...held, row];
          continue;
        }
        held = [];
        // a signal is heard on a turn of the event loop, and a file of lines that print at once
        // is microtasks from the first to the last: without this it is heard when the load is over
        await new Promise<void>((done) => setImmediate(done));
        if (interrupted) {
          writeErr(INTERRUPTED_LOAD);
          return;
        }
        if (await run(line)) {
          return;
        }
      }
      if (held.length > 0) {
        await new Promise<void>((done) => setImmediate(done));
        if (interrupted) {
          writeErr(INTERRUPTED_LOAD);
          return;
        }
        await run(held.join('\n'));
      }
    } finally {
      off();
    }
  }

  await repl({
    completer: (line, cursor) => {
      const found = session.complete(line, cursor);
      return found === undefined
        ? undefined
        : { from: found.from, items: found.items.map(choice), to: found.to };
    },
    footer: (line, cursor) => {
      const found = session.describeAt(line, cursor);
      return found === undefined
        ? 'Tab completes, Enter runs, .help lists the commands'
        : `${found.expression}: ${found.description}`;
    },
    highlight: highlightCode,
    historyFile: replHistoryFile('ts-repl'),
    isContinued,
    lang: 'ts',
    ...rest,
    async onSubmit(line, { exit }) {
      const file = FILE_COMMAND.exec(line);
      const word = /^\s*\.([A-Za-z]+)\s*$/.exec(line)?.[1];
      if (file !== null) {
        if (file[1] === 'save') {
          save(file[2] ?? '');
        } else {
          await load(file[2] ?? '');
        }
      } else if (word !== undefined || /^\s*\.[A-Za-z]/.test(line)) {
        if (word === 'exit') {
          exit();
        } else if (word === 'help') {
          writeOut(HELP);
        } else if (word === 'clear') {
          session.reset();
          entered.length = 0;
          writeOut('Cleared: every binding is forgotten.');
        } else {
          writeErr(`Invalid REPL keyword: ${line.trim()}. Type .help for the commands.`);
        }
      } else {
        await run(line);
      }
    },
  });
}
