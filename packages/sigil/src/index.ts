import debug from './debug/index.js';
import { errorHandler } from './error-handler.js';
import { fireBeforeError, stateFromError } from './error-hooks.js';
import { withFeatures } from './features/store.js';
import { assertSerialized, formatFor } from './format.js';
import { loadCatalog } from './i18n/index.js';
import { inCall } from './nested-call.js';
import { guardOutput, writeOut } from './output.js';
import { useModuleImporter, withModuleImports } from './parser/command/import-module.js';
import { resolveSettings, salvagedErrorHandler, salvagedSetting } from './parser/settings.js';
import { fireAfterRun } from './run-hooks.js';
import { useCrashes, useCrashLine, useOutput, withOutput } from './run-output.js';
import {
  type AppOptions,
  type InternalCommand,
  type ParseState,
  type RunResult,
  type Schema,
  type Settings,
} from './types.js';
import { effectCrashLine } from './util/crash-line.js';
import { diagnostic } from './util/diagnostic.js';
import { errorMessage } from './util/error-message.js';
import { escapeControls } from './util/escape-controls.js';
import { runCrashes, setRunExitCode } from './util/run-slot.js';
import { trimTrailingNewlines } from './util/trim-trailing-newlines.js';

export * from './types.js';
export { command } from './command.js';
export { getFeature, listFeatures, setFeature } from './features/store.js';
export { options } from './options.js';
export { errorExitCode, errorHandler, renderError } from './error-handler.js';
// written in a leaf module so that a layer below this one can ask it without the handler
export { errorMessage } from './util/error-message.js';
import { CLIError } from './util/cli-error.js';
export { CLIError, type CLIErrorOptions } from './util/cli-error.js';
export { UsageError, type UsageErrorCode } from './util/usage-error.js';
export { quoteWord, splitWords, wordAt } from './completion/words.js';
export type { Split, Unfinished, Word, WordAt, WordQuote } from './completion/words.js';

const { log } = debug('sigil');

/**
 * The parser, imported once and kept. It is a dynamic import so that an entry that never
 * calls `main()` never loads it, and `import()` of a module that is already loaded still
 * costs a promise, a loader lookup and a turn of the queue -- about a microsecond a call,
 * which a host that calls `main()` in a loop pays every time (SIG-1337). A failed import is
 * not kept, so the next call asks again.
 */
let parserImport: Promise<typeof import('./parser/parse.js')> | undefined;

function parserModule(): Promise<typeof import('./parser/parse.js')> {
  parserImport ??= import('./parser/parse.js').catch((err: unknown) => {
    parserImport = undefined;
    throw err;
  });
  return parserImport;
}

/*
get cwd(): string {
    return process.cwd();
  }

  set cwd(v: string) {
    process.chdir(v);
  }
*/

/**
 * Parses argv against the schema and runs the command that wins.
 *
 * Resolves with a {@link RunResult}, which says how the run went without a caller reading
 * `process.exitCode` -- one value every concurrent call shares:
 *
 * - `{ ok: true, value }` when the command's `run()` returned, with `value` as it
 *   returned it;
 * - `{ ok: true, value: undefined }` when it returned nothing, or when no command ran
 *   because argv asked for `--help` or `--version`, or named a namespace;
 * - `{ ok: false, error }` after an error was handled, with `error` the one the
 *   `beforeError` hooks left, which is the one that was rendered.
 *
 * Errors thrown by `parse()` or by the command's `run()` are rendered by
 * `errorHandler()` -- the message, no stack trace -- and turned into a
 * non-zero `process.exitCode`; `main()` then resolves rather than rejecting. A
 * bin script is the expected caller, so failing loudly through an unhandled
 * rejection is the wrong default. Set `settings.errorHandler` to `false` to
 * have the error rethrown instead, or to a function to render it yourself.
 *
 * @param opts - The app options.
 * @returns What the run came to.
 */
export function main(opts: AppOptions = {}): Promise<RunResult> {
  // in a slot of its own, so that every module this call imports for the app --
  // from the parse, from help, from completion -- reads the `importModule` this
  // call was given, and a nested call reads its own. See `import-module.ts`
  return inCall(() => withModuleImports(() => withOutput(() => withFeatures(() => runMain(opts)))));
}

/**
 * The body of `main()`, inside its call's module-import slot.
 *
 * @param opts - The app options.
 * @returns What `main()` resolves with.
 */
async function runMain(opts: AppOptions): Promise<RunResult> {
  let state: ParseState | undefined;
  let hooksFired = false;
  /** What the process-wide quiet request was before this run, if it moved. */
  let restoreQuiet: (() => void) | undefined;

  try {
    // first, before the schema is read and before anything can be printed: a
    // `--help | head -1` writes its whole screen to a pipe `head` closes after
    // one line, and the `EPIPE` is an `error` event on the stream, which with no
    // listener is an uncaught exception. Once per stream however many `main()`s
    // run, and it rethrows what is not the reader leaving. See `output.ts`
    guardOutput();

    // where this call's output goes, read before every other option (SIG-745): a host
    // running the app inside a screen of its own captures what `main()` writes on the
    // run's behalf, and a refusal of a bad `settings` or `importModule` is something it
    // writes, so the sinks have to be in place before anything can be refused
    useOutput(opts.stdout, opts.stderr);

    // the schema's settings and the call's, merged once and here: this function
    // reads `assertCwd` and `errorHandler` itself and `parse()` reads the rest, and
    // each of the three asking for its own would be how a schema's setting reached
    // some of them. `parse()` merges again, which changes nothing -- laying a
    // result over its own base is the result
    const settings = resolveSettings(opts.schema, opts.settings);

    // what a crash prints, for the renderers that are handed no settings (SIG-602)
    useCrashes(settings.crashes);
    // and for the effect error handler, which cannot import the renderer (SIG-905)
    useCrashLine(effectCrashLine);

    // read here rather than where the slot is opened, so that a value that is
    // not a function is refused through the error path like any other option
    useModuleImporter(opts.importModule);

    if (settings.assertCwd !== false) {
      assertCwd();
    }

    // before `parse()`, because `__` renders where it is called and a parse
    // error is the first thing that can be printed. It follows that a locale
    // set later -- by `setLocale()`, once the app has read its config -- cannot
    // reach a message already rendered, so a parse error and `--help` are
    // always in the environment's locale. That is the right answer rather than
    // a gap: an app whose parse failed never got to read its config.
    await loadCatalog(opts.schema?.locales, process.env, opts.locale, opts.schema?.defaultLocale);

    const { parse } = await parserModule();

    // read the app options before the catch below, which speaks only for
    // `parse()`: a property of the caller's own that throws on the way in
    // has not been through the hooks yet
    const parseOpts = {
      argv: opts.argv || process.argv.slice(2),
      env: process.env,
      config: opts.config,
      decideFeatures: opts.decideFeatures,
      input: opts.input,
      schema: opts.schema,
      settings,
    };

    try {
      state = await parse(parseOpts);
    } catch (err) {
      // `parse()` owns its own error path and has already fired the hooks
      // on whatever it throws -- firing them again here would double up
      hooksFired = true;
      throw err;
    }

    // recorded before anything is printed, and here rather than in `parse()`:
    // a parser owes its caller no process-wide side effect, where `main()`
    // already owns `process.exitCode` and the error handler, so one more fact
    // about the process is in character.
    //
    // Set only when argv asked, so a programmatic `setQuiet(true)` is not
    // cleared by a parse that did not name the flag -- and **put back** on the
    // way out, which is the rule every other thing this attaches follows. One
    // `main()` per process is the ordinary case and neither half shows there;
    // what shows is a host that calls it twice, which the command palette's own
    // documented `await main({ argv: chosen.argv, schema })` is, and where a
    // `--quiet` on the first run silenced every run after it with nothing in
    // argv to explain why
    // a format implies quiet, and that is the whole reason this ticket waited on
    // the quiet axis: a spinner interleaved with JSON on stdout is unusable, so
    // asking for machine output is asking for nothing else. One condition rather
    // than `state.quiet` being set for both, so that flag keeps meaning "argv
    // asked" and the implication reads where it is made
    if (state.quiet || state.format !== undefined) {
      const { quietGeneration, getQuiet, setQuiet, rewindQuiet } =
        await import('./style/output.js');
      const before = getQuiet();
      const was = quietGeneration();
      setQuiet(true);
      const mine = quietGeneration();
      restoreQuiet = (): void => {
        // only where nobody has written since, which is the rule
        // `captureConsole()`'s own `restoreOne()` keeps -- a method whose
        // current value is no longer ours is left alone -- asked the one way a
        // boolean admits. A command that said `setQuiet()` through the
        // documented door had that reversed by the teardown of a run already
        // over, and a *value* test closed only half of it: comparing `true` to
        // `true` cannot tell "nobody wrote" from "the command asked for the
        // same thing", so a dispatcher asking for quiet for what follows still
        // lost it. A token can tell them apart, which is the shape of check
        // `unanchor()` gives a reply about a stale anchor.
        //
        // And it **rewinds** rather than writing, because a write of its own is
        // what made the nested case leak: see `rewindQuiet()`
        if (quietGeneration() === mine) {
          rewindQuiet(before, was);
        }
      };
    }

    if (state.help) {
      await printHelp(state);
      return { ok: true, value: undefined };
    }

    // after help, which outranks it, and before the command runs: `--version`
    // is a question about the program rather than work to do
    if (state.version !== undefined) {
      writeOut(`${state.version}\n`);
      return { ok: true, value: undefined };
    }

    // the command argv matched, or the **root** when argv matched none. The
    // schema *is* the root command -- `parse()` builds `contexts[0]` from
    // `initCommand({ ...schema, ... })`, and `copyDeclaration()` carries `run`
    // across with everything else -- so a `run` on the schema is the root
    // command's `run`, and a run that named no command is the one it answers
    // for. Without this it answered for nothing: a single-command app, which is
    // exactly what `sigil new --layout single` scaffolds, parsed argv and then did
    // nothing at all.
    //
    // It cannot change what a working app does, which is what makes it a fix
    // rather than a semantic change: a root `run` was **unreachable**, so
    // nothing can have depended on it running. What moves is an app carrying
    // one, and only in the direction of doing what it said.
    //
    // A `default` command still wins, because dispatching one sets `state.cmd`
    // -- which is the right way round. Declaring a command `default` is a
    // statement about a command with its own name, args and help entry, and an
    // explicit declaration outranks the root answering by position.
    const cmd = state.cmd ?? state.contexts.at(-1);

    if (cmd?.run) {
      log(`Executing command "${cmd.name}"`);

      // a throw is an **result** rather than an exit, which is the whole of
      // what makes `afterRun` a `finally` rather than a success callback: there
      // is one path out of here whichever way `run()` went, and the hooks are
      // on it. Inline rather than in a helper of its own, so that the `throw`
      // that reaches `handleError()` is readable beside the hooks that precede
      // it -- and so that the narrowing `cmd?.run` just did is the narrowing
      // the call uses, rather than an assertion standing in for it
      const started = performance.now();
      let result: RunResult;

      // begun before the command and not after it: in a single-file executable
      // the fetch happens in this process and can only finish while it is
      // alive, so the command's own running time is the window it gets. Not
      // awaited, so the command starts when it would have
      const updates = state.schema.updateCheck ? beginUpdates(state.schema) : undefined;

      try {
        result = { ok: true, value: await cmd.run(state) };
      } catch (err) {
        result = { error: err, ok: false };
      }

      // `performance.now()` rather than `Date.now()`: monotonic, so a system
      // clock that moved mid-command cannot make a duration negative, and
      // sub-millisecond, where `Date.now()` reads `0` for anything quick --
      // which is most commands, and a timing line saying `0ms` for all of them
      // is one nobody reads twice
      const ms = performance.now() - started;

      // the first consumer of the result, and that is why it is written off
      // the result rather than off two locals: it reads the two things a hook
      // is handed, so a shape that could not say whether the command failed, or
      // how long it took, is a shape this line could not be written over
      log(`Command "${cmd.name}" ${result.ok ? 'returned' : 'threw'} after ${ms.toFixed(3)}ms`);

      // the hooks, then the error -- in that order, which is what lets a hook
      // flush its log and have the error still report. `fireAfterRun()` does
      // not throw, so nothing it does can get between this error and
      // `handleError()` below
      await fireAfterRun(cmd, result, ms, state);

      if (!result.ok) {
        throw result.error;
      }

      // the format registry is the reader the comment here used to say would
      // come. It is handed `result.value` as `run()` returned it, which is what
      // `main()` resolves with too: there is no `?? state` to keep apart from, so
      // a command that returned nothing is refused rather than serialized as
      // the framework's bookkeeping
      if (state.format !== undefined) {
        writeFormatted(state, cmd, result.value);
      }

      // after the work, and only after work that succeeded: a notice following
      // an error is a second thing to read at the worst moment, and `--help`
      // and `--version` never get here. Last, so it is the final thing on the
      // terminal rather than something the command's own output scrolls past
      const announce = await updates;
      if (announce && !process.exitCode) {
        await announce();
      }

      // a new object rather than `result`, which `fireAfterRun()` froze for the hooks:
      // what `main()` hands its caller is the caller's. And `value` is what `run()`
      // returned, as it returned it -- there is no `?? state` any more, so a command
      // that returned nothing resolves `{ ok: true, value: undefined }`, which is
      // what a hook is told as well
      return { ok: true, value: result.value };
    }

    // nothing ran and there was nothing to run: a CLI that is all subcommands
    // has nothing to do without one, and printing nothing at all tells the
    // reader neither what went wrong nor what is available. It goes to stdout
    // and exits zero like `--help`, because being asked what the program does
    // and answering is not a failure.
    //
    // In `main()` rather than in the app's own bin, which is where the
    // toolchain used to do it: `sigil build` generates the executable and
    // calls `main()`, so anything an app wrapped around it is not in the
    // bundle -- and a built CLI printed nothing at all where the same source
    // printed help.
    //
    // Three things have to be true, and each was a test saying so. The app
    // declared `commands`, because a schema that declares none is one being
    // used as a parser and a help screen is not what its caller asked for --
    // the `help` command this adds to every schema means the *registry* is
    // never empty, so the declaration is what has to be asked about. Help is
    // not turned off, since `help: false` means this app answers for what
    // help means. And nothing already answered: a command with a `run`, a
    // `default` command, a `run` on the schema, `--help` and `--version` all
    // leave before here.
    // `extensions` count: a mount is a command, and a host that declares nothing else is
    // all subcommands -- naming a mounted app with nothing after it printed nothing
    const declaredCommands =
      state.schema.commands !== undefined || state.schema.extensions !== undefined;

    if (declaredCommands && state.schema.help !== false && state.version === undefined) {
      await printHelp({ ...state, help: { contexts: state.contexts, via: 'empty' } });
    }

    return { ok: true, value: undefined };
  } catch (err) {
    // a parse error never got to return a state, but it carries the one it
    // died with, which is where the matched command comes from
    return await handleError(err, state ?? stateFromError(err), opts, hooksFired);
  } finally {
    restoreQuiet?.();
  }
}

/**
 * Starts the update check for a schema that asked for one.
 *
 * Imported here and nowhere else, which is what keeps the worker, the cache and
 * the spawn out of an app that did not ask: this is the only door to them and
 * it opens for `updateCheck` alone. Cannot reject -- an update notice is the
 * least important thing the program prints, and nothing it does is a reason for
 * a command to fail.
 *
 * @param schema - The schema.
 * @returns What to call once the command has succeeded, if there is anything to
 *   say.
 */
async function beginUpdates(schema: Schema): Promise<(() => Promise<void>) | undefined> {
  try {
    const { beginUpdateCheck } = await import('./updates/auto.js');
    return await beginUpdateCheck(schema);
  } catch (err) {
    log(`Update check failed to start: ${errorMessage(err)}`);
    return undefined;
  }
}

/**
 * Presents what a command returned in the format argv selected.
 *
 * To **stdout**, which is the contract: selecting a format is asking for the
 * answer on stdout and nothing else there, which is what the quiet implication
 * buys. The error form goes to stderr through `errorHandler()`, as an error
 * always does, and the exit code carries the verdict.
 *
 * A command that opted in and returned `undefined` is **refused**, which is the
 * one call here a reader may want the reasoning for. Three answers were
 * available and only this one can be acted on. Printing nothing leaves a script
 * with empty stdout and exit zero, so `jq` fails with "Unexpected end of input"
 * and the failure names nothing. Printing `null` claims the command's answer was
 * `null`, which is a lie if it meant to return something. A refusal names the
 * command, goes to stderr and exits non-zero, which is what a script's `set -e`
 * is for -- and `--format json` that produces no JSON is the property that
 * parses and does nothing, which this repository calls worse than one that does
 * not exist.
 *
 * It runs **after** the `afterRun` hooks, which is the honest ordering rather
 * than a convenience: the command really did return, so a hook that asked what
 * it did is right to have been told `ok`. What failed is the presentation, and
 * the error it throws reaches the same path every other one does -- serialized
 * in the selected format, because `renderError()` reads the state.
 *
 * @param state - The parse state, for the schema and the selected name.
 * @param cmd - The command that ran, for the message.
 * @param value - What `run()` returned.
 * @throws If the command returned nothing, or the serializer answered with
 *   something that is not text.
 */
function writeFormatted(state: ParseState, cmd: InternalCommand, value: unknown): void {
  const name = state.format!;

  if (value === undefined) {
    throw diagnostic(
      Error,
      'SIGIL_OUTPUT_NO_DATA',
      `The "${escapeControls(cmd.name)}" command returned nothing to present as "${escapeControls(name)}". A command that declares "format" has to return the data it presents.`
    );
  }

  // resolved against the whole registry rather than against what this command
  // accepts, which is safe by construction rather than by luck: `detectFormat()`
  // set `state.format` only after `formatFor()` had judged the name against the
  // chain's own accepted set, so a name that is here is one that passed. Passing
  // the narrowing again would mean carrying it on the state -- a second field
  // answering a question already answered -- and `true` is a superset of it, so
  // the two cannot disagree about which serializer this name names
  const text = assertSerialized(formatFor(state.schema, name, true, state.contexts)(value), name);

  // exactly one trailing newline, which is `errorHandler()`'s own rule: a
  // line-oriented consumer wants one and a serializer that already ended with
  // one must not produce a blank line
  writeOut(`${trimTrailingNewlines(text)}\n`);
}

/**
 * Writes the help screen and sets the exit code.
 *
 * The help module is imported here rather than at the top, the same way the
 * parser is: a bin script that never prints help should not pay to load the
 * renderer, the wrapper, and the width tables to find that out.
 *
 * @param state - The parse state, carrying the request.
 */
async function printHelp(state: ParseState): Promise<void> {
  const { resolveHelp } = await import('./help/index.js');
  log(`Printing help for "${state.help?.contexts[0]?.name}"`);
  writeOut(`${await resolveHelp(state)}\n`);
  setRunExitCode(exitCode(state.settings.helpExitCode));
}

/**
 * The exit code to set after printing help.
 *
 * Zero unless the app said otherwise: being asked what a command does and
 * answering is not a failure. A value that is not an exit code is not an
 * instruction, and assigning it would turn printing help into a crash.
 *
 * @param code - The configured code.
 * @returns The code to set.
 */
function exitCode(code: number | undefined): number {
  return Number.isInteger(code) && code! >= 0 && code! < 256 ? code! : 0;
}

/**
 * The single error path for `main()`. Everything thrown between the working
 * directory check and the command's `run()` resolving arrives here.
 *
 * @param err - The thrown value.
 * @param state - The parse state, if parsing got far enough to produce one.
 * @param opts - The app options.
 * @param hooksFired - Set when the `beforeError` hooks have already run, which
 * is every error `parse()` threw.
 */
async function handleError(
  err: unknown,
  state: ParseState | undefined,
  opts: AppOptions,
  hooksFired = false
): Promise<RunResult> {
  // the hooks fire before anything is rendered and before the opt-out below,
  // so the error a hook replaced is the one that gets rendered, handed to a
  // custom handler, or rethrown -- the same error whichever way it leaves
  const reported = hooksFired ? err : await fireBeforeError(err, state, appSchema(opts));

  const handler = errorHandlerSetting(opts);

  if (handler === false) {
    throw reported;
  }

  // the call's own, else what the run around it was told: a nested `main()` that names
  // none inherits, and a custom handler is handed the answer that is in force
  // and failing both, what the build said about the app: it is read off the schema
  // object and not out of its `settings`, so a `settings` nobody could read is not
  // what decides that a built app prints a stack
  const crashes = crashesSetting(opts) ?? runCrashes() ?? builtCrashes(opts);

  if (typeof handler === 'function') {
    await handler(reported, { crashes, state });
    return { error: reported, ok: false };
  }

  errorHandler(reported, { crashes, state });
  return { error: reported, ok: false };
}

/**
 * Reads the error handler setting without letting a throwing getter escape.
 * Falling back to the built-in handler reports the original error; letting the
 * read throw would report neither it nor the bad getter.
 *
 * @param opts - The app options.
 * @returns The configured handler, or `undefined` for the built-in one.
 */
function errorHandlerSetting(opts: AppOptions): Settings['errorHandler'] {
  try {
    return resolveSettings(opts?.schema, opts?.settings).errorHandler;
  } catch {
    // the merge failed -- one half is not an object, or a getter threw, on the call
    // or on the schema (`get settings()`, or a throwing `errorHandler` getter inside
    // `schema.settings`) -- but that says nothing about the other half's handler, and each was
    // honoured before `Schema.settings` existed. So whichever half can still be read
    // is: the call's, then the schema's, then the built-in. Dropping them here would
    // send an error the caller asked to have rethrown, or handled, to the built-in
    // renderer because of an unrelated fault in the other half
    try {
      return salvagedErrorHandler(appSchema(opts), opts?.settings);
    } catch {
      return undefined;
    }
  }
}

/**
 * Reads what a crash prints, the way `errorHandlerSetting()` reads the handler:
 * from the merged settings, and when the merge failed from whichever half still
 * reads. An unreadable one is `undefined`, which is the default.
 *
 * @param opts - The app options.
 * @returns `'message'`, `'stack'`, or `undefined` for the renderer's default.
 */
function crashesSetting(opts: AppOptions): Settings['crashes'] {
  try {
    return resolveSettings(opts?.schema, opts?.settings).crashes;
  } catch {
    // the options object's own `settings` getter may be what threw, so it is
    // read inside a `try` of its own as `errorHandlerSetting()` reads it
    try {
      // a salvaged value is whatever the object held, and the merge may have failed
      // because it was not one of the two -- `'messages'` is what refused it, and
      // a crash must not print as a stack on its account
      const salvaged = salvagedSetting(appSchema(opts), opts?.settings, 'crashes');
      return salvaged === 'message' || salvaged === 'stack' ? salvaged : undefined;
    } catch {
      return undefined;
    }
  }
}

/**
 * The key `sigil build` writes what it baked for `Settings.crashes` under, on the schema
 * object it hands `main()`. A `Symbol.for()` so that the generated entry, which is text,
 * and this module agree on it without importing each other.
 */
const BUILT_CRASHES = Symbol.for('@ttylabs/sigil.builtCrashes');

/**
 * What a build said a crash prints, read from where an unreadable `settings` cannot
 * take it away.
 *
 * `sigil build` bakes `'message'` into `schema.settings`, and `resolveSettings()` fails
 * on a `settings` that is not an object -- so for exactly the app whose settings are
 * broken, the answer the build gave was in the one place that could not be read, and
 * the crash printed a stack to the people a built app exists to spare one. The same
 * answer is written beside `settings`, as a data property of the object the generated
 * entry made, which reading cannot throw on.
 *
 * It is the last place asked, after the settings, the schema's own `crashes` and the
 * running call's: a default the build chose, which anything stated outranks.
 *
 * @param opts - The app options.
 * @returns `'message'` or `'stack'` for a built app, `undefined` for one run from source.
 */
function builtCrashes(opts: AppOptions): Settings['crashes'] {
  try {
    const baked = (appSchema(opts) as Record<symbol, unknown> | undefined)?.[BUILT_CRASHES];
    return baked === 'message' || baked === 'stack' ? baked : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads the schema off the app options without letting a throwing getter
 * escape. This runs on the error path, where the only thing worse than a bad
 * schema is a second error hiding the first.
 *
 * @param opts - The app options.
 * @returns The schema, if the options carry a readable one.
 */
function appSchema(opts: AppOptions): Schema | undefined {
  try {
    return opts?.schema;
  } catch {
    return undefined;
  }
}

function assertCwd() {
  try {
    process.cwd();
  } catch (err) {
    if (err instanceof Error && err.message.includes('uv_cwd')) {
      throw new CLIError('Current working directory does not exist');
    }
  }
}
