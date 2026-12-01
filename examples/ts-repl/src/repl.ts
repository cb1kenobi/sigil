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
}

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
    ...rest
  } = options;
  const level = rest.colorLevel ?? rest.terminal?.colorLevel ?? ansi.level;
  const width = rest.terminal?.width ?? process.stdout.columns ?? 80;
  const typing = rest.terminal !== undefined || (process.stdin.isTTY && process.stdout.isTTY);

  if (banner ?? typing) {
    writeOut(`TypeScript on Node ${process.version}: types are stripped, not checked. Try .help`);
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
      const word = /^\s*\.([A-Za-z]+)\s*$/.exec(line)?.[1];
      if (word !== undefined || /^\s*\.[A-Za-z]/.test(line)) {
        if (word === 'exit') {
          exit();
        } else if (word === 'help') {
          writeOut(HELP);
        } else if (word === 'clear') {
          session.reset();
          writeOut('Cleared: every binding is forgotten.');
        } else {
          writeErr(`Invalid REPL keyword: ${line.trim()}. Type .help for the commands.`);
        }
        return;
      }
      try {
        writeOut(format((await session.run(line)).value, level, width));
      } catch (error) {
        writeErr(error instanceof TypeScriptError ? error.message : formatError(error, level));
      }
    },
  });
}
