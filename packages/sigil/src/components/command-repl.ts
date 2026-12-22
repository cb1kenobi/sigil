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

import type { Completion, LinePlace, Pending, Usage } from '../completion/command-line.js';
import { splitWords } from '../completion/words.js';
import { box, type Element, paragraph, text as textNode, type TextRun } from '../element/index.js';
import { errorExitCode } from '../error-handler.js';
import { currentFeatures } from '../features/slot.js';
import { loadCatalog } from '../i18n/index.js';
import { State } from '../signals/index.js';
import { terminal as defaultTerminal } from '../terminal/index.js';
import type {
  AfterRunHook,
  AppOptions,
  InternalArgument,
  InternalCommand,
  InternalOption,
  Schema,
} from '../types.js';
import { errorMessage } from '../util/error-message.js';
import { assertExitCode } from '../util/exit-code.js';
import { programName } from '../util/program-name.js';
import { refusedHooks } from '../util/refused-hooks.js';
import type { AutocompleteRange, AutocompleteRangeSource } from './autocomplete.js';
import { rankBy } from './fuzzy.js';
import { createHistory } from './repl-history.js';
import { repl, type ReplContext, type ReplFooter, type ReplOptions } from './repl.js';

export type { Usage, UsagePart } from '../completion/command-line.js';

/** What `commandLine()` is given. */
export interface CommandLineOptions extends Pick<
  AppOptions,
  'importModule' | 'locale' | 'settings'
> {
  /**
   * The app's schema. It is not written to: the REPL's own commands, where there
   * are any, go on a copy, and each line is a fresh `main()` over that copy.
   */
  schema: Schema;
  /**
   * Adds `exit` (with `quit`) and `history [count]` as commands, acting on this
   * session: `exit` calls `exit()`, and `history` lists what `history()` hands
   * back. They are added only under names the app left free. Without it, a line
   * runs the app's commands and the parser's `help` and nothing else.
   */
  session?: CommandLineSession;
}

/** What the REPL's own commands act on. */
export interface CommandLineSession {
  /** Ends the session, once the command that asked returns. */
  exit(): void;
  /** The lines entered so far, oldest first. */
  history(): readonly string[];
}

/**
 * Where a line's cursor is, read against the command tree: what a footer or a
 * help pane draws.
 */
export interface CommandLinePlace {
  /** The positional argument the cursor is on, if it is on one. */
  readonly argument?: InternalArgument;
  /**
   * The commands the line reaches, innermost first and the root last, which is
   * what `helpView({ contexts })` from `@ttylabs/sigil/help` describes. With the
   * command the cursor's word names, once it names one, so it follows the line
   * as a command is typed.
   */
  readonly contexts: readonly InternalCommand[];
  /** The option the cursor is on, or is giving a value to. */
  readonly option?: InternalOption;
  /** The usage line for the innermost command, where there is one to show. */
  readonly usage?: Usage;
  /** Whether the cursor is on the option's value rather than on its spelling. */
  readonly value: boolean;
}

/** Where a run's output goes. */
export interface CommandLineOutput {
  /** Where a rendered error goes. Defaults to `process.stderr`. */
  readonly stderr?: { write(text: string): unknown };
  /** Where help, `--version` and a command's `writeOut()` go. Defaults to `process.stdout`. */
  readonly stdout?: { write(text: string): unknown };
}

/** What a line came to: the exit code, and what the command that ran returned. */
export interface CommandLineResult {
  /**
   * The exit code the line left: what `process.exitCode` said when `main()` returned, or
   * where other lines were running, the one its own `main()` set -- a rendered error's,
   * help's or the completion installer's (SIG-772).
   */
  readonly exitCode: number;
  /**
   * The name of the output format the line selected -- `json` for `--json` -- or
   * `undefined`. Where there is one, `main()` wrote the serialized `value` to the
   * run's `stdout`, or reported to `stderr` why it could not (`exitCode` is then
   * non-zero), so a host that draws `value` as well shows the answer twice:
   * `format === undefined` is the test for a host that presents it.
   */
  readonly format?: string;
  /**
   * What the command's `run()` returned, which is the `value` of `main()`'s own
   * `RunResult` and is read through `afterRun` for the reason `format` is.
   * `undefined` where no command ran -- `--help`, `--version`, a
   * namespace, a parse error -- where the command threw, and where it returned
   * nothing, since a hook cannot tell those two apart either. Returned whether or
   * not a format was selected, so `format` is what says it was already written.
   */
  readonly value?: unknown;
}

/** An app's commands as a line to type, complete, describe and run. */
export interface CommandLine {
  /**
   * `Repl`'s completer: subcommands and the aliases they publish, options once a
   * `-` is typed, and `choices` at a value. A command's module is imported once a
   * line names it and has rested there, and nothing beside it is.
   */
  readonly completer: AutocompleteRangeSource;
  /**
   * Where the cursor is. Call it in an effect -- a footer, a help pane -- and it is
   * called again when a module the line was waiting on lands, so what it says
   * follows the tree as it is read.
   *
   * @param line - The line.
   * @param cursor - Where the cursor is in it.
   * @returns The place.
   */
  at(line: string, cursor: number): CommandLinePlace;
  /**
   * Stops waiting on any module a place asked for. It says nothing about the session
   * or about `process.exitCode`: that is {@link CommandLine.end}. The object stays
   * usable.
   */
  dispose(): void;
  /**
   * Says the session is over and what the process exits with, for a host that ends
   * the app while a line is still running -- a Ctrl-C, say, which is `130`. A line
   * that was running when this was called writes `code` to `process.exitCode` when it
   * finishes, in place of putting back what it found, whatever it did meanwhile: a
   * command that fails after the interrupt has `main()` write its own code, and this
   * is the later write. A line that was not running is not touched, so a host that
   * ends the session with nothing running sets the process's code itself. It stops
   * waiting on any module a place asked for, as `dispose()` does, and the object
   * stays usable.
   *
   * Where two lines run at once, the one that decides is the overlap: an `end()` while
   * any of them ran makes the last to finish write `code`.
   *
   * @param code - The exit code the process is to leave with, an integer, which is what
   * `app.exit()` accepts too, so `app.exited` is always one this takes.
   * @throws {TypeError} When `code` is not an integer.
   */
  end(code: number): void;
  /**
   * The exit code the last line to finish left, `0` before any has run -- the code
   * that line's result carries, and it is there for a line that rejected too, where
   * `run()` has no code to resolve with: a command
   * that sets `process.exitCode = 3` and then throws under `errorHandler: false`
   * left a 3, and the rejection alone would say 1.
   */
  readonly lastExitCode: number;
  /**
   * Whether a line is not finished: a quote left open, or a backslash at the end,
   * as a shell reads it. `Repl`'s `isContinued`.
   */
  isContinued(line: string): boolean;
  /**
   * Splits a line the way a shell would and runs it through `main()`.
   *
   * `process.exitCode` is cleared before and put back after, so one line's failure
   * is not the next line's. Where lines overlap it is put back once, by the last to
   * finish, and they share it while they run (SIG-768). It is not put back by a line that was still running when
   * `end()` was called: it writes the code `end()` was given instead, so a Ctrl-C that
   * ended the app while the command went on stays the process's exit whatever the
   * command did. A code a host sets while a line runs and the session goes on is not
   * told apart from the line's own, and is put back over. The code it resolves with is
   * the line's own beside what the command returned (SIG-751): what `process.exitCode`
   * said when `main()` returned, except that where other lines ran meanwhile it is the one
   * its `main()` set for it, so a line that fails while others run keeps its code (SIG-772). Rejects only where `main()` does, which is where
   * `errorHandler` is `false` or a handler of the app's throws.
   *
   * @param line - The line.
   * @param output - Where the run's output goes, for a host that captures it.
   * @returns The exit code the line left, and what its command returned.
   */
  run(line: string, output?: CommandLineOutput): Promise<CommandLineResult>;
}

/**
 * The pieces `commandRepl()` is built from, for an app that places `Repl()` in a
 * layout of its own (SIG-747): a completer, where the cursor is, and a run.
 *
 * ```js
 * const line = await commandLine({ schema });
 * Repl({
 *   completer: line.completer,
 *   footer: (text, cursor) => describe(line.at(text, cursor)),
 *   isContinued: line.isContinued,
 *   onSubmit: async (text) => {
 *     const { format, value } = await line.run(text, { stdout, stderr });
 *     if (format === undefined && value !== undefined) {
 *       present(value);
 *     }
 *   },
 * });
 * ```
 *
 * The tree a line is read against is built once, through `parse()`'s own root, and
 * grows as lines name commands; each run is a fresh `main()`.
 *
 * @param opts - The schema, and how to run it.
 * @returns The line.
 */
export async function commandLine(opts: CommandLineOptions): Promise<CommandLine> {
  const { importModule, locale, schema, session, settings } = opts ?? ({} as CommandLineOptions);
  if (!schema || typeof schema !== 'object') {
    throw new TypeError('Expected a schema');
  }

  const [{ hosted, openCommandLine, withReplCommands }, { main }, { withExitReport }] =
    await Promise.all([
      import('../completion/command-line.js'),
      import('../index.js'),
      import('../run-output.js'),
    ]);

  const replSchema = session === undefined ? schema : withReplCommands(schema, session);

  // what `main()` does first, done once here too: the REPL's own commands are
  // described in the app's locale, and the tree they are read from is built
  // before any `main()` has loaded a catalog
  await loadCatalog(schema.locales, process.env, locale, schema.defaultLocale);
  const reader = await openCommandLine({ importModule, schema: replSchema, session });

  // bumped when a module a place was waiting on lands, which is what `at()` reads
  // so that an effect calling it runs again with no key behind it
  const revision = new State(0);
  let waiting: { child: InternalCommand; control: AbortController } | undefined;
  let last = 0;
  /** How many times `end()` has been called, so a line can tell its session ended while it ran. */
  let endings = 0;
  /** What the latest `end()` was given. */
  let ended = 0;
  /** How many lines are running, so that the process's code is saved and put back once, around all of them. */
  let running = 0;
  /** The process's code as the first of the running lines found it. */
  let saved: typeof process.exitCode;
  /** The value of `endings` when the first of the running lines started. */
  let startedAt = 0;
  /** A count of line starts and of codes reported, so a code can be placed before or after a line began. */
  let tick = 0;
  /** The latest code any line's `main()` set, when, and whose it was. */
  let latest: { at: number; code: number; line: number } | undefined;

  function stopWaiting(): void {
    waiting?.control.abort();
    waiting = undefined;
  }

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
    reader.wait(pending, control.signal).then(
      () => {
        if (!control.signal.aborted) {
          revision.set(revision.get() + 1);
        }
      },
      () => undefined
    );
  }

  return {
    at(line: string, cursor: number): CommandLinePlace {
      revision.get();
      const place: LinePlace = reader.place(line, cursor);
      wait(place.pending);
      return {
        argument: place.argument,
        contexts: place.chain,
        option: place.option,
        usage: place.usage,
        value: place.value,
      };
    },
    completer(
      text: string,
      cursor: number,
      signal: AbortSignal
    ): AutocompleteRange | undefined | Promise<AutocompleteRange | undefined> {
      const answer = reader.complete(text, cursor, signal);
      return answer instanceof Promise ? answer.then(ranked) : ranked(answer);
    },
    dispose: stopWaiting,
    end(code: number): void {
      assertExitCode(code);
      endings++;
      ended = code;
      stopWaiting();
    },
    isContinued: (text: string): boolean => splitWords(text).open !== undefined,
    get lastExitCode(): number {
      return last;
    },
    async run(line: string, output: CommandLineOutput = {}): Promise<CommandLineResult> {
      // the outermost line saves the app's code and puts it back, so that two lines
      // running at once restore it once and in the right order (SIG-768)
      if (running++ === 0) {
        saved = process.exitCode;
        startedAt = endings;
      }
      /** What the schema's `afterRun` hook was handed, for the run this call makes. */
      const ran: { format?: string; value?: unknown } = {};
      const id = ++tick;
      /** The last code `main()` set for this call -- its error handler's, help's or installer's -- if it set one. */
      let reported: number | undefined;
      /** The value of `tick` when it did, so a later touch of the shared code by another line shows. */
      let stamp = 0;
      /** Set once the line is over, so what work it left behind reports is not taken for its own. */
      let over = false;
      /**
       * The code this line left (SIG-772). Where its own `main()` set one and another line
       * is running, or has started, reported or finished since -- each of which touches the
       * shared code -- that one, because the process's no longer says. Where this line is
       * alone, the process's code is the later word, so a command that nested a `main()`,
       * handled its failure and set a code of its own is read as it always was. And where
       * `main()` set none, the process's, which is not read as this line's when it is what
       * another line's `main()` wrote after this one began; a command that wrote the very
       * value another line reported meanwhile is not told apart from it.
       */
      const left = (): number => {
        if (reported !== undefined && (tick !== stamp || running > 1)) {
          return reported;
        }
        const shared = codeOf(process.exitCode);
        return latest !== undefined &&
          latest.line !== id &&
          latest.at > id &&
          latest.code === shared
          ? 0
          : shared;
      };
      process.exitCode = undefined;
      try {
        await withExitReport(
          (code) => {
            latest = { at: ++tick, code, line: id };
            // work a line left behind after it finished still writes the shared code, which
            // is the line's no longer: it is another line's to see, and never this one's
            if (!over) {
              reported = code;
              stamp = tick;
            }
          },
          () =>
            main({
              argv: splitWords(line).words.map((word) => word.value),
              // what the app this runs in decided, for a line that is a `main()` of its own and is
              // handed none of the app's config or function -- the answer the completer follows
              ...decided(),
              importModule,
              locale,
              schema: hosted(withValueCapture(replSchema, ran)),
              settings,
              stderr: output.stderr,
              stdout: output.stdout,
            })
        );
        // what this call's own `main()` set, where it set one, and never what another line
        // left in the process's: the code is the line's even when a line that ends just
        // after it clears the shared one first (SIG-772). Where `main()` set none -- a
        // command wrote `process.exitCode` itself, or an app's own handler did -- the
        // process's is all there is to read, and it is the shared one
        last = left();
        return { exitCode: last, format: ran.format, value: ran.value };
      } catch (error) {
        // read before the `finally` puts the process's back, which is the one
        // moment the code this line left is still there to read
        last = left();
        throw error;
      } finally {
        over = true;
        // this line's write to the shared code is over, and what is there afterwards, equal
        // or not, is somebody else's
        tick++;
        if (latest?.line === id) {
          latest = undefined;
        }
        // a session ended while a line ran has a host that has said what the
        // process exits with, and this is the later write than the line's own
        if (--running === 0) {
          // nothing is left to read a record of what was reported, orphans' included
          latest = undefined;
          process.exitCode = endings === startedAt ? saved : ended;
        } else {
          // a line still running began with the code cleared, and must not read this
          // one's failure as its own
          process.exitCode = undefined;
        }
      }
    },
  };
}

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
 * It is `repl()` over {@link commandLine}: the completer, the footer from `at()`'s
 * usage, the continuation, and `run()` for each line.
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

  const line = await commandLine({
    importModule,
    locale,
    schema,
    session: {
      exit: (): void => context?.exit(),
      history: (): readonly string[] => history.entries,
    },
    settings,
  });

  try {
    await repl({
      completer: line.completer,
      footer: (text: string, cursor: number): ReplFooter => {
        const { usage } = line.at(text, cursor);
        return usage === undefined ? undefined : usageView(usage);
      },
      isContinued: line.isContinued,
      prompt: `${programName(schema.name)}> `,
      ...withoutUndefined(options),
      history,
      async onSubmit(text, ctx) {
        context = ctx;
        try {
          ({ exitCode } = await line.run(text));
        } catch (error) {
          // `errorHandler: false`: the error is the REPL's to report, which it
          // does by writing the message and going on
          exitCode = line.lastExitCode || errorExitCode(error);
          throw error;
        } finally {
          context = undefined;
        }
      },
    });
  } finally {
    line.dispose();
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
 * A copy of the schema whose `afterRun` hook also records what the command
 * returned, which is how a run learns the value and the format: `main()`'s
 * `RunResult` carries the value and has no word for a format having been
 * written, where the hook is handed `result.value` as `run()` returned it and
 * the state that says which format argv selected. The app's own hook, if it has
 * one, is called after, so wrapping it changes nothing it sees -- and a copy per
 * run rather than a slot on the line, so that two runs at once each read their own.
 *
 * The hook is the schema's, which fires once for the command that ran, whichever
 * command that was, and not at all where none did: `--help`, a namespace and a
 * parse error leave `ran` as it was.
 *
 * @param schema - The schema the line runs.
 * @param ran - Where to record what the run came to.
 * @returns The schema to hand `main()`.
 */
function withValueCapture(schema: Schema, ran: { format?: string; value?: unknown }): Schema {
  const { hooks } = schema;
  // refused where `main()` reads the hook, and not this function's to hide: a
  // spread turns `hooks: 5` and `hooks: []` into `{}` (SIG-949)
  if (refusedHooks(hooks)) {
    return schema;
  }
  const own = hooks?.afterRun;
  if (own !== undefined && typeof own !== 'function') {
    return schema;
  }
  const afterRun: AfterRunHook = async (data) => {
    try {
      // `collectHooks()` fires one function once, however many places declare it, and
      // this wrapper is a different function: where a command declares the app's hook
      // too, that source has fired it already
      if (!data.state.contexts.some((context) => context.hooks?.afterRun === own)) {
        await own?.(data);
      }
    } finally {
      // written last, so that a nested `main()` over this schema that was not awaited and
      // finished while the app's hook ran does not leave its value as the outer one's. And
      // overwritten rather than only set, so that a command that ran a nested `main()` and
      // then failed does not keep the inner value
      ran.value = data.result.ok ? data.result.value : undefined;
      ran.format = data.result.ok ? data.state.format : undefined;
    }
  };
  return { ...schema, hooks: { ...schema.hooks, afterRun } };
}

/**
 * What the app the REPL runs in has decided about its features, as an option for the `main()`
 * a line is: that run reads the environment itself, and the app's config and function are not
 * its to be handed.
 *
 * @returns `decideFeatures`, or nothing where no run's features are in force.
 */
function decided(): { decideFeatures?: () => Record<string, boolean> } {
  const held = currentFeatures();
  if (!held) {
    return {};
  }
  const answers = Object.fromEntries(held.list().map((it) => [it.name, it.value]));
  return { decideFeatures: () => answers };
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
