/**
 * An app's own commands as a REPL (SIG-713): `repl()` over a schema, completed
 * from the parser's registries, with the usage of the command being typed in the
 * footer.
 *
 * ```js
 * import { commandRepl } from '@ttylabs/sigil/components/command-repl';
 * import { replHistoryFile } from '@ttylabs/sigil/components/repl-history';
 *
 * const { exitCode } = await commandRepl({ schema, historyFile: replHistoryFile('mycli') });
 * ```
 *
 * A submitted line is split the way a shell would (`splitWords()`) and handed to
 * `main()`, which renders an error and sets an exit code rather than rejecting --
 * so a typo prints `Unexpected argument` and the prompt comes back. Tab and the
 * popup complete subcommands and the aliases they publish, option spellings
 * across the whole chain, and an option's or an argument's `choices` once the
 * cursor is on its value. `help`, `exit` (`quit`) and `history` are real commands
 * on a copy of the schema, so they complete and show their usage like the rest,
 * and the app's own command of any of those names wins.
 *
 * This module is the facade, and it reaches the parser only through
 * `await import()`: the walk, the module loading and the built-in commands are
 * `completion/command-line.ts`, and the run is `main()`. So importing it from the
 * components entry costs the components nothing, which `dist.test.ts` holds.
 *
 * `AGENTS.md` has the reasons under "An app's own commands as a REPL".
 */

import type { Completion, Pending, Usage } from '../completion/command-line.js';
import { splitWords } from '../completion/words.js';
import { box, type Element, paragraph, text as textNode, type TextRun } from '../element/index.js';
import { errorExitCode } from '../error-handler.js';
import { loadCatalog } from '../i18n/index.js';
import { State } from '../signals/index.js';
import { terminal as defaultTerminal } from '../terminal/index.js';
import type { AppOptions, InternalCommand, Schema } from '../types.js';
import { errorMessage } from '../util/error-message.js';
import { programName } from '../util/program-name.js';
import type { AutocompleteRange } from './autocomplete.js';
import { rankBy } from './fuzzy.js';
import { createHistory } from './repl-history.js';
import { repl, type ReplContext, type ReplFooter, type ReplOptions } from './repl.js';

export interface CommandReplOptions
  extends Omit<ReplOptions, 'onSubmit'>, Pick<AppOptions, 'importModule' | 'locale' | 'settings'> {
  /**
   * The app's schema. It is not written to: the REPL's own commands go on a copy,
   * and each line is a fresh `main()` over that copy.
   */
  schema: Schema;
}

/** How a session ended. */
export interface CommandReplResult {
  /**
   * The exit code the last command left, `0` where none ran. `process.exitCode`
   * is put back to what it was before the session, so a failed command in the
   * middle of one does not become the process's: what the session exits with is
   * the caller's to say, and this is what it has to say it with.
   */
  exitCode: number;
}

/**
 * Reads lines and runs each one as a command of the schema, until the user ends
 * the session -- `exit`, Ctrl-D, or Ctrl-C twice.
 *
 * Where nobody is typing -- `echo 'deploy prod' | mycli repl` -- each line is run
 * with no editing, popup or footer, which is `repl()`'s own rule.
 *
 * A command that calls `process.exit()` ends the process, and with it the REPL:
 * nothing here intercepts it.
 *
 * @param opts - The schema, and how to read lines.
 * @returns The last command's exit code, once the session is over.
 * @throws The signal's reason, if it aborts.
 */
export async function commandRepl(opts: CommandReplOptions): Promise<CommandReplResult> {
  const { importModule, locale, schema, settings, ...options } = opts;
  if (!schema || typeof schema !== 'object') {
    throw new TypeError('Expected commandRepl() to be given a schema');
  }
  const terminal = options.terminal ?? defaultTerminal;
  const report = (error: unknown): void => {
    if (options.onError !== undefined) {
      options.onError(error);
    } else {
      terminal.writeErr(`${errorMessage(error)}\n`);
    }
  };

  // the one the line editor walks, and the one `history` lists
  const history =
    options.history ??
    createHistory({ file: options.historyFile, max: options.historySize, onError: report });

  /** The running line's context, which is how `exit` reaches the session. */
  let context: ReplContext | undefined;
  let exitCode = 0;

  const [{ openCommandLine, withReplCommands }, { main }] = await Promise.all([
    import('../completion/command-line.js'),
    import('../index.js'),
  ]);

  const session = {
    exit: (): void => context?.exit(),
    history: (): readonly string[] => history.entries,
  };
  const replSchema = withReplCommands(schema, session);

  // what `main()` does first, done once here too: the REPL's own commands are
  // described in the app's locale, and the tree they are read from is built
  // before any `main()` has loaded a catalog
  await loadCatalog(schema.locales, process.env, locale, schema.defaultLocale);
  const line = await openCommandLine({ importModule, schema: replSchema, session });

  // bumped when a module the footer was waiting on lands, which is what the
  // footer reads to be drawn again with no key behind it
  const revision = new State(0);
  let waiting: { child: InternalCommand; control: AbortController } | undefined;

  function wait(pending: Pending | undefined): void {
    if (pending?.child === waiting?.child) {
      return;
    }
    waiting?.control.abort();
    waiting = undefined;
    if (pending === undefined) {
      return;
    }
    const control = new AbortController();
    waiting = { child: pending.child, control };
    line.wait(pending, control.signal).then(
      () => {
        if (!control.signal.aborted) {
          revision.set(revision.get() + 1);
        }
      },
      () => undefined
    );
  }

  function footer(text: string, cursor: number): ReplFooter {
    revision.get();
    const { pending, usage } = line.usage(text, cursor);
    wait(pending);
    return usage === undefined ? undefined : usageView(usage);
  }

  function completer(
    text: string,
    cursor: number,
    signal: AbortSignal
  ): AutocompleteRange | undefined | Promise<AutocompleteRange | undefined> {
    const answer = line.complete(text, cursor, signal);
    return answer instanceof Promise ? answer.then(ranked) : ranked(answer);
  }

  try {
    await repl({
      completer,
      footer,
      // a quote left open, or a backslash at the end, is a line to go on with,
      // as it is in a shell
      isContinued: (text) => splitWords(text).open !== undefined,
      prompt: `${programName(schema.name)}> `,
      ...withoutUndefined(options),
      history,
      async onSubmit(text, ctx) {
        context = ctx;
        const saved = process.exitCode;
        process.exitCode = undefined;
        let threw = false;
        try {
          await main({
            argv: splitWords(text).words.map((word) => word.value),
            importModule,
            locale,
            schema: replSchema,
            settings,
          });
        } catch (error) {
          // `errorHandler: false`: the error is the REPL's to report, which it
          // does by writing the message and going on
          threw = true;
          exitCode = codeOf(process.exitCode) || errorExitCode(error);
          throw error;
        } finally {
          if (!threw) {
            exitCode = codeOf(process.exitCode);
          }
          process.exitCode = saved;
          context = undefined;
        }
      },
    });
  } finally {
    waiting?.control.abort();
  }

  return { exitCode };
}

/**
 * The candidates, best first, the way `wordCompleter()` ranks a word list.
 *
 * @param completion - What the line offers at the cursor.
 * @returns The range for the popup.
 */
function ranked(completion: Completion | undefined): AutocompleteRange | undefined {
  if (completion === undefined) {
    return undefined;
  }
  return {
    from: completion.from,
    items: rankBy(completion.typed, completion.items, (item) => item.match).map(({ item }) => item),
    to: completion.to,
  };
}

/**
 * The footer: the usage line with the part under the cursor picked out, the
 * command's description, and the option or argument the cursor is on.
 *
 * @param usage - What the line is in.
 * @returns The element.
 */
function usageView(usage: Usage): Element {
  const runs: (TextRun | string)[] = [];
  for (const [i, part] of usage.parts.entries()) {
    if (i > 0) {
      runs.push(' ');
    }
    runs.push(
      part.current ? { class: 'sigil-repl-usage-current sigil-accent', text: part.text } : part.text
    );
  }
  const rows: Element[] = [paragraph(runs, { class: 'sigil-repl-usage' })];
  if (usage.desc !== undefined) {
    rows.push(textNode(usage.desc, { class: 'sigil-repl-usage-desc sigil-muted' }));
  }
  if (usage.detail !== undefined) {
    const { desc, label } = usage.detail;
    rows.push(
      paragraph(
        [
          { class: 'sigil-repl-usage-label sigil-accent', text: label },
          ...(desc === undefined ? [] : [' ', { class: 'sigil-muted', text: desc }]),
        ],
        { class: 'sigil-repl-usage-detail' }
      )
    );
  }
  return box({ class: 'sigil-repl-usage-box', 'flex-direction': 'column' }, ...rows);
}

/**
 * An exit code as a number.
 *
 * @param code - `process.exitCode`, which may be a string or nothing.
 * @returns The number, or `0`.
 */
function codeOf(code: number | string | null | undefined): number {
  const value = Number(code ?? 0);
  return Number.isInteger(value) ? value : 1;
}

/**
 * The options a caller set, so that one it left `undefined` does not replace
 * the REPL's own completer, footer, continuation or prompt.
 *
 * @param options - The caller's options.
 * @returns Those with a value.
 */
function withoutUndefined<T extends object>(options: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(options).filter(([, value]) => value !== undefined)
  ) as Partial<T>;
}
