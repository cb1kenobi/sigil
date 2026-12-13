import { ESC } from './ansi/codes.js';
import { supportsColor } from './ansi/color-support.js';
import debug from './debug/index.js';
import { assertSerialized, formatFor, type SerializedError } from './format.js';
import { __ } from './i18n/index.js';
import { isStreamGone, runCrashes, runStream, setRunExitCode, writeTo } from './output.js';
import type { ErrorContext, ErrorHandlerOptions } from './types.js';
import { isCLIError } from './util/cli-error.js';
import { errorMessage, readString } from './util/error-message.js';
import { escapeControls } from './util/escape-controls.js';
import { safeLog as safeLogTo } from './util/safe-log.js';
import { isSystemError } from './util/system-error.js';
import { trimTrailingNewlines } from './util/trim-trailing-newlines.js';

export type { ErrorContext, ErrorHandler, ErrorHandlerOptions, ErrorRenderer } from './types.js';
// published here, and written in a leaf module so that a layer below this one
// -- the signals graph -- can ask it without importing the error handler
export { errorMessage } from './util/error-message.js';
// and the one spelling of a value a message echoes, which the parser's own
// messages use and `sigil add` imports from here rather than copying
export { escapeControls } from './util/escape-controls.js';
// and the one reader of a coded message's layout -- its code, its sentence, the owner path
// line and the guide's -- which the toolchain and the tests ask rather than each
// carrying a pattern of its own (SIG-913)
export { type DiagnosticParts, splitDiagnostic } from './util/diagnostic.js';
// and the refusal of a parse another copy of sigil built, which a prompt asks before it
// reads one and which an ejected prompt imports from here (SIG-1116)
export { assertOwnParse } from './util/foreign-internal.js';
// and the errors a failure is reported with on purpose: the base class every one
// extends, and the subclass for what the user typed, which a custom handler or a
// `beforeError` hook asks `instanceof` of
export { CLIError, type CLIErrorOptions } from './util/cli-error.js';
export { UsageError, type UsageErrorCode } from './util/usage-error.js';
// and the question that decides whether a failure is a report without being a
// `CLIError`, which `@ttylabs/cli` asks of what a bundle failed with
export { isSystemError } from './util/system-error.js';

const { log } = debug('sigil:error');

/**
 * The exit code used when the error does not name one of its own.
 */
const defaultExitCode = 1;

/**
 * Logs a value without letting the logger throw from inside the error path.
 *
 * @param value - The value to log.
 */
function safeLog(value: unknown): void {
  safeLogTo(log, value);
}

/**
 * The message, and nothing else.
 *
 * The form every error takes when no output format was selected, and the one
 * the format-aware renderer falls back to -- which is why it is its own
 * function rather than a branch inside `renderError()`: a fallback that could
 * re-enter the thing it is a fallback for is not one.
 *
 * @param err - The thrown value.
 * @returns The text to write to stderr.
 */
function errorLine(err: unknown): string {
  return __`Error: ${errorMessage(err)}`;
}

/**
 * What a system error says, as one line.
 *
 * Node's message quotes the path the person gave -- `ENOENT: no such file or
 * directory, open 'x.json'` -- and a path is the file system's and theirs, never
 * the program's, so it is escaped whole with `escapeControls()`: a directory named
 * with a retitle sequence in it must not put one on this terminal, and a newline
 * in a name belongs to the name. A `CLIError`'s message is the author's text and
 * keeps its styling; this one is not.
 *
 * @param err - The system error.
 * @returns The text to write to stderr.
 */
function systemErrorLine(err: Error): string {
  return __`Error: ${escapeControls(errorMessage(err))}`;
}

/**
 * What a crash says when it may not say what it was.
 *
 * Written for the person running a built app, who cannot do anything with
 * `Cannot read properties of undefined` and should not be shown a path on the
 * author's machine: it names no error and no frame, and tells them how to get
 * the rest. `DEBUG=sigil:error` is the route that already existed, since the
 * handler logs the whole error before it renders it.
 *
 * @returns The sentence, translated.
 */
function genericCrashMessage(): string {
  return __`Something went wrong. Run it again with DEBUG=sigil:error set to see what happened.`;
}

/**
 * The line a crash is printed as when it may not say what it was.
 *
 * @returns `Error: ` and the generic sentence, translated.
 */
function genericCrashLine(): string {
  return __`Error: ${genericCrashMessage()}`;
}

/**
 * What the default effect error handler prints for an error, if not its message
 * (SIG-905).
 *
 * The same rule `humanText()` applies, asked by an error that did not come through
 * `main()`'s own path: an effect threw. A `CLIError` and a system error are
 * reports and keep their message, and a crash in a call that prints crashes as
 * one generic line is that line, with the whole error logged to `DEBUG=sigil:error`
 * as `errorHandler()` logs it. Read from the slot the effect captured, so a nested call
 * that says otherwise is answered for.
 *
 * @param err - What the effect threw.
 * @param crashes - The slot's `crashes`, which the effect captured with the slot
 * rather than reading from the running call (SIG-906).
 * @returns The line, or `undefined` for the message to be printed whole.
 */
export function effectCrashLine(
  err: unknown,
  crashes: 'message' | 'stack' | undefined
): string | undefined {
  if (isCLIError(err) || isSystemError(err) || crashes !== 'message') {
    return undefined;
  }
  safeLog(err);
  return genericCrashLine();
}

/**
 * What a crash prints, as the context resolved it.
 *
 * `crashes` on the context is what `main()` resolved from the call's settings and
 * the schema's, the state's own settings are the second place to look, and the
 * running `main()` call's is the third -- for a renderer that was handed neither,
 * as `runApp()` is when it reports a failed frame. None of them says:
 * `'stack'`, which is what a program run from source is owed -- and `sigil
 * build` is what bakes `'message'` into one that is not.
 *
 * @param ctx - What the error path knows.
 * @returns How to print a crash.
 */
function crashMode(ctx: ErrorContext | undefined): 'message' | 'stack' {
  return ctx?.crashes ?? ctx?.state?.settings?.crashes ?? runCrashes() ?? 'stack';
}

/**
 * The frames that are somebody else's, which are dimmed so the app's own stand out.
 *
 * `node:` is Node's own and `node_modules` is a dependency's -- which includes
 * this package, whose frames are never the app author's to fix.
 */
const foreignFrame = /node:|node_modules/;

/**
 * An error with its stack, laid out for a person at a terminal.
 *
 * The error's own text -- name, message, however many lines -- in bold red, then
 * one line per frame, dimmed when the frame is inside Node or a dependency, and
 * then the `cause` chain beneath a `Caused by:` heading. The chain is bounded and
 * cycle-safe, because a cause can point back at the thing it caused.
 *
 * Only an `Error` that has a stack string gets any of this: a thrown string or a
 * plain object has nothing to lay out and is the one-line form.
 *
 * @param err - What was thrown.
 * @param ctx - What the error path knows, for the color decision.
 * @returns The text to write to stderr.
 */
function styledStack(err: unknown, ctx: ErrorContext | undefined): string {
  // two styles and a color decision, written out rather than built from the
  // styler: the styler's module and its strip table are the bulk of a build of
  // `index.mjs`, and every app's error path would pay for them to print a stack
  // that only a source run ever prints
  const styled = supportsColor({ stream: ctx?.stderr ?? process.stderr }) > 0;
  const ansi = {
    bold: (text: string): string => (styled ? `${ESC}[1m${text}${ESC}[22m` : text),
    dim: (text: string): string => (styled ? `${ESC}[2m${text}${ESC}[22m` : text),
    heading: (text: string): string => (styled ? `${ESC}[1;31m${text}${ESC}[22;39m` : text),
  };
  const seen = new Set<unknown>();
  const blocks: string[] = [];
  let current: unknown = err;

  while (current instanceof Error && !seen.has(current) && blocks.length < 5) {
    seen.add(current);
    const stack = current.stack;
    const text = typeof stack === 'string' && stack ? stack : errorLine(current);
    // where the error's own message sits in the stack, by line: those lines are
    // the program's text and keep their styling, as an app's own message always
    // has. Every other line is the file system's -- a frame, or the path a
    // `SyntaxError` opens with -- and is escaped, since a directory somebody named
    // with an escape sequence in it must not put one on this terminal
    const message = current.message;
    const found = message ? text.indexOf(message) : 0;
    const first = found < 0 ? -1 : text.slice(0, found).split('\n').length - 1;
    const last = found < 0 ? -1 : first + message.split('\n').length - 1;
    const lines: string[] = [];

    for (const [i, line] of text.split('\n').entries()) {
      const own = i >= first && i <= last;
      const shown = own ? line : escapeControls(line);
      if (/^\s+at /.test(line) && !own) {
        lines.push(foreignFrame.test(shown) ? ansi.dim(shown) : shown);
      } else {
        lines.push(ansi.heading(shown));
      }
    }

    blocks.push(`${blocks.length ? ansi.bold('Caused by:') + '\n' : ''}${lines.join('\n')}`);
    current = current.cause;
  }

  // a cause that is not an Error -- a string, say -- is still said, in one line
  if (blocks.length && current !== undefined && !(current instanceof Error)) {
    blocks.push(`${ansi.bold('Caused by:')}\n${escapeControls(errorMessage(current))}`);
  }

  return blocks.join('\n');
}

/**
 * What a thrown value is printed as, which is the one place the three kinds of
 * failure part.
 *
 * A `CLIError` is a failure somebody reported on purpose, so its message is the
 * whole of what is printed. So is a Node system error -- `ENOENT`, `EACCES` --
 * which is the environment refusing what the person asked for, with the message
 * escaped because it quotes their path. Anything else is a crash and is printed
 * by how the program runs: its stack from source, a generic line when built. A
 * thrown string or object has no stack to show and is the plain line from source.
 *
 * @param err - The thrown value.
 * @param ctx - What the error path knows.
 * @returns The text to write to stderr.
 */
function humanText(err: unknown, ctx: ErrorContext | undefined): string {
  if (isCLIError(err)) {
    return errorLine(err);
  }

  if (isSystemError(err)) {
    return systemErrorLine(err);
  }

  if (crashMode(ctx) === 'message') {
    return genericCrashLine();
  }

  if (!(err instanceof Error)) {
    return errorLine(err);
  }

  // a `stack` or a `cause` that is a getter of somebody's own can throw, and this
  // is the error path, where the only thing worse than a bad error is a second one
  // hiding it: the one line is always there to fall back to
  try {
    return styledStack(err, ctx);
  } catch (stackErr) {
    safeLog(stackErr);
    return errorLine(err);
  }
}

/**
 * What a serialized error says about itself.
 *
 * Built from the same `errorMessage()` the human form prints, so the two
 * cannot come to disagree about what the error said. `name` is included
 * whenever the thrown value has one, which is uniform for every `Error` there
 * is and absent for a thrown string -- and it is the half a script can branch
 * on, because **a message is translated and a name is not**.
 *
 * @param err - The thrown value.
 * @returns The payload.
 */
function errorPayload(err: unknown, ctx?: ErrorContext): SerializedError {
  const system = isSystemError(err);

  // a crash that may not say what it was says nothing a script could key on, either
  if (!isCLIError(err) && !system && crashMode(ctx) === 'message') {
    return { error: { message: genericCrashMessage() } };
  }

  const name = err !== null && typeof err === 'object' ? readString(err, 'name') : undefined;
  // a system error's `code` is the one a script can key on, as a `CLIError`'s is
  const code = isCLIError(err) || system ? readString(err, 'code') : undefined;

  return {
    error: {
      message: system ? escapeControls(errorMessage(err)) : errorMessage(err),
      ...(name && { name }),
      ...(code && { code }),
    },
  };
}

/**
 * The default error renderer: the message, or the error serialized in the
 * format argv selected.
 *
 * A `CLIError` is a failure somebody reported on purpose, and its message is the
 * user-facing text: printed alone, with no stack. A Node system error -- a string
 * `code` and a string `syscall`, `ENOENT` and `EACCES` -- is printed the same way,
 * its message escaped because it quotes the person's path: it is the file system
 * refusing what they asked for, which is not the author's bug to hide. Anything
 * else is a **crash**,
 * and what a crash prints depends on how the program runs (`Settings.crashes`): a
 * styled stack from source, one generic line when built. The whole error, stack
 * and all, is logged through the debug logger either way, so `DEBUG=sigil:error`
 * brings it back when a stack is actually wanted.
 *
 * ## The third form through the seam that already had two
 *
 * `report.ts` in the toolchain keeps a two-forms discipline -- a laid-out form
 * for a terminal and one line per record for a pipe -- and a serialized error
 * is a third form through the same seam rather than a new mechanism. The reason
 * it has to exist at all is the one the whole feature rests on: a script that
 * gets JSON on success and a rendered message on failure cannot be scripted
 * against, so the two forms of a run's answer have to come out of one
 * selection. The exit code still carries the verdict.
 *
 * It reads the format off the state, which is what makes it work for a parse
 * error too: `--json` on a command that was not given a required option is a
 * failure the user asked to receive as JSON, and `Missing required options:
 * --port` comes out as a payload.
 *
 * ## Where the seam is, measured rather than described
 *
 * `detectFormat()` runs after argv has been **walked** and before it is
 * **judged**, which is the window `afterParse` is documented for -- so which
 * side of the seam a parse error falls on is which of those two it came out of,
 * and it is not the side the first version of this comment claimed. Measured on
 * the one it named: `--port eight` on an `int` is `Invalid integer: eight` as a
 * **plain line**, in either token order, because a value its type rejects
 * throws while argv is being read and nothing had yet said which format.
 * `Missing required options` and `Unexpected argument "extra"` are both
 * payloads, because those are judgements.
 *
 * Which is the same boundary the help rule already draws in the same place:
 * help wins over a *missing* required option, and an invalid value "failed on
 * the way in, while argv was being read, and there was never a question to
 * answer". Moving `detectFormat()` earlier would not close it -- the throw is
 * inside the pass that reads the option, so there is no earlier point that has
 * both the token and a settled chain. Recorded rather than guarded, because
 * what it costs is a plain line where a script wanted a payload and the
 * **exit code still carries the verdict**, which is the half a script keys on.
 *
 * A serializer that throws on the payload falls back to the message rather
 * than replacing the error with its own: a broken serializer must not cost the
 * reader the error they actually needed. That fallback is this function's own
 * rather than `errorHandler()`'s, and the reason is reachability: this is
 * exported for a caller to wrap, so `decorate(renderError(err, ctx))` has to
 * get text rather than a throw -- and `errorHandler()`'s catch falls back to
 * *this* function, so without one here a broken serializer would throw twice
 * and escape the error path entirely.
 *
 * This is also the extension point for richer rendering: pass a replacement as
 * `ErrorHandlerOptions.render` (or wrap this one) to add a usage line and
 * color. The renderer is handed the `ParseState` on `ctx`, when parsing got far
 * enough to produce one, which is where the matched command -- and therefore
 * the usage line to print -- comes from.
 *
 * @param err - The thrown value.
 * @param ctx - What the error path knows, which is where the selected format
 * comes from. Absent, or carrying no format, gives the message.
 * @returns The text to write to stderr.
 */
export function renderError(err: unknown, ctx?: ErrorContext): string {
  const state = ctx?.state;
  const name = state?.format;

  if (name === undefined) {
    return humanText(err, ctx);
  }

  try {
    return assertSerialized(
      formatFor(state!.schema, name, true, state!.contexts)(errorPayload(err, ctx)),
      name
    );
  } catch (formatErr) {
    safeLog(formatErr);
    return humanText(err, ctx);
  }
}

/**
 * Resolves the process exit code an error asks for.
 *
 * An `exitCode` property is honored when it is an integer in the range a
 * process exit code can actually carry. An explicit `0` is honored too: that
 * is how a future `--help` short-circuit exits cleanly. Anything else -- a
 * string, a float, out of range, a getter that throws -- falls back.
 *
 * @param err - The thrown value.
 * @param fallback - The code to use when the error does not name a valid one.
 * @returns The exit code to set.
 */
export function errorExitCode(err: unknown, fallback: number = defaultExitCode): number {
  let code: unknown;

  try {
    code = (err as { exitCode?: unknown } | null | undefined)?.exitCode;
  } catch {
    return fallback;
  }

  return typeof code === 'number' && Number.isInteger(code) && code >= 0 && code <= 255
    ? code
    : fallback;
}

/**
 * Renders an error for the person running the CLI and sets the process exit
 * code. This is the single place `main()` turns a thrown value into output.
 *
 * It never calls `process.exit()` -- it sets `process.exitCode` so buffered
 * stdout still flushes.
 *
 * @param err - The thrown value.
 * @param opts - Rendering options: the `render` extension point, the
 * `ParseState` to hand it, and the stream to write to.
 */
export function errorHandler(err: unknown, opts: ErrorHandlerOptions = {}): void {
  const render = opts.render ?? renderError;
  // the running call's sink where `main()` was handed one (SIG-745), so a host that
  // captured the run gets its error too
  const stderr = opts.stderr ?? runStream('stderr');
  const ctx: ErrorContext = { crashes: opts.crashes, state: opts.state, stderr };

  // the full error, stack and all, is one `DEBUG=sigil:error` away
  safeLog(err);

  let text: string;
  try {
    text = String(render(err, ctx));
  } catch (renderErr) {
    // a renderer that throws must not replace the error it was given.
    // `renderError` cannot throw, so this fallback always produces text.
    safeLog(renderErr);
    // our own renderer, format-aware, which cannot loop: what threw was the
    // *caller's* `render`, and this one has a fallback of its own. Falling back
    // to the plain line instead was tried and is the worse answer -- it would
    // silently drop the format the reader asked for in the one case where the
    // app's own renderer is the thing that is broken. A sabotage pass is what
    // separated the two, because with `renderError()`'s own catch in place
    // either spelling produces the same text and the two guards were covering
    // for each other
    text = renderError(err, ctx);
  }

  // a stream that is already gone -- a destroyed socket, a closed pipe --
  // must not turn rendering an error into a second, worse error. This only
  // covers a throwing `write`; an asynchronous EPIPE arrives as an `error`
  // event on the stream, which `guardOutput()` listens for.
  //
  // Through `writeTo()`, which is the one place that knows a regular file takes a
  // write in part: `mycli 2> log` on a full disk lost the message itself, with
  // nothing to say so, because Node discards the byte count. It takes the checked
  // path for the process's own stderr only, and `write()`s any other stream -- an
  // `fs.WriteStream` has a descriptor and a queue of its own, which a write round
  // it would jump (SIG-671). What `writeTo()` throws on a cut-off is caught below
  // like any other failed write, because the error path has nowhere left to report
  // to -- stderr is the thing that failed
  let code = errorExitCode(err);
  const own = stderr === process.stderr;
  const line = `${trimTrailingNewlines(text)}\n`;
  try {
    writeTo(stderr, line);
  } catch (writeErr) {
    safeLog(writeErr);
    // the verdict is still the error's own, so a usage error is still 2 and the
    // message that could not be written is not allowed to change that. The one
    // exception is an exit code of `0`, which an error may ask for -- that is how
    // a help short-circuit exits cleanly -- and which here would report success
    // over a message that never landed. A reader who went away is not that: nothing
    // was cut off, so the code stays what it was, and neither is a stream the
    // caller supplied, whose failure is the caller's to account for
    if (code === 0 && own && !readerGone(writeErr)) {
      code = defaultExitCode;
    }
  }

  setRunExitCode(code);
}

/**
 * Whether a failed write to stderr is the reader having left, asked without
 * letting a hostile error throw out of the error path.
 *
 * @param err - What the write threw.
 * @returns `true` when it, or its cause, is `EPIPE` and its relatives.
 */
function readerGone(err: unknown): boolean {
  try {
    return isStreamGone(err, process.stderr) || isStreamGone(cause(err), process.stderr);
  } catch {
    return false;
  }
}

/**
 * What an error says it was caused by, without letting a getter throw.
 *
 * @param err - The error.
 * @returns Its `cause`, or `undefined`.
 */
function cause(err: unknown): unknown {
  try {
    return (err as { cause?: unknown } | null | undefined)?.cause;
  } catch {
    return undefined;
  }
}
