import { F as InternalArgument, L as InternalCommand, i as AppOptions, it as Schema, z as InternalOption } from "./types-72169566.mjs";
import { i as AutocompleteRangeSource } from "./autocomplete-d4fc89a0.mjs";
import { o as ReplOptions } from "./repl-2cd0fcc2.mjs";
/** One part of a usage line, and whether the cursor is on it. */
interface UsagePart {
  readonly current: boolean;
  readonly text: string;
}
/** What the footer says about the command a line is in. */
interface Usage {
  /** The usage line, without the program's name: a REPL's lines do not start with it. */
  readonly parts: readonly UsagePart[];
  /** The command's description, on one line. */
  readonly desc?: string;
  /** The option or argument the cursor is on, and what it is for. */
  readonly detail?: {
    readonly desc?: string;
    readonly label: string;
  };
}
/** What `commandLine()` is given. */
interface CommandLineOptions extends Pick<AppOptions, "importModule" | "locale" | "settings"> {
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
interface CommandLineSession {
  /** Ends the session, once the command that asked returns. */
  exit(): void;
  /** The lines entered so far, oldest first. */
  history(): readonly string[];
}
/**
 * Where a line's cursor is, read against the command tree: what a footer or a
 * help pane draws.
 */
interface CommandLinePlace {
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
interface CommandLineOutput {
  /** Where a rendered error goes. Defaults to `process.stderr`. */
  readonly stderr?: {
    write(text: string): unknown;
  };
  /** Where help, `--version` and a command's `writeOut()` go. Defaults to `process.stdout`. */
  readonly stdout?: {
    write(text: string): unknown;
  };
}
/** What a line came to: the exit code, and what the command that ran returned. */
interface CommandLineResult {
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
interface CommandLine {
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
declare function commandLine(opts: CommandLineOptions): Promise<CommandLine>;
interface CommandReplOptions extends Omit<ReplOptions, "onSubmit">, Pick<AppOptions, "importModule" | "locale" | "settings"> {
  /**
   * The app's schema. It is not written to: the REPL's own commands go on a copy,
   * and each line is a fresh `main()` over that copy.
   */
  schema: Schema;
}
/** How a session ended. */
interface CommandReplResult {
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
declare function commandRepl(opts: CommandReplOptions): Promise<CommandReplResult>;
export { CommandLineResult as a, CommandReplResult as c, Usage as d, UsagePart as f, CommandLinePlace as i, commandLine as l, CommandLineOptions as n, CommandLineSession as o, CommandLineOutput as r, CommandReplOptions as s, CommandLine as t, commandRepl as u };