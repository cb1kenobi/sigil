import debug from '../debug/index.js';
import { attachState, fireBeforeError } from '../error-hooks.js';
import { unusableExtension } from '../extensions/error.js';
import { inFeatureSlot, installFeatures, NO_FEATURES, withFeatures } from '../features/slot.js';
import { outputFormats } from '../format.js';
import { inEnglish } from '../i18n/engine.js';
import { __ } from '../i18n/index.js';
import {
  Internal,
  InternalArgument,
  InternalCommand,
  InternalOption,
  ParsedBase,
  ParsedOption,
  ParsedUnknownOption,
  ParsedValue,
  ParseState,
  Schema,
  Settings,
  type FeatureConfig,
  type FeatureDecider,
} from '../types.js';
import { camelCase } from '../util/camel-case.js';
import { diagnostic } from '../util/diagnostic.js';
import { envValue } from '../util/env-value.js';
import { escapeControls } from '../util/escape-controls.js';
import { refusedHooks } from '../util/refused-hooks.js';
import { splitTopic, topicSeparator } from '../util/topic.js';
import {
  assertChoices,
  checkValue,
  outsideChoices,
  refusedToken,
  transformValue,
} from '../util/transform.js';
import { asUsageError, UsageError } from '../util/usage-error.js';
import { initCommand } from './command/init-command.js';
import { GatedOffError, loadCommand } from './command/load-command.js';
import { resolveTopic } from './command/topic.js';
import { registerCompletion } from './completion.js';
import { detectFormat } from './format.js';
import { detectHelp, registerHelp } from './help.js';
import { detectQuiet, registerQuiet } from './quiet.js';
import { registerSchemaCommand } from './schema-command.js';
import { resolveSettings } from './settings.js';
import { unexpectedArgument, unknownOption } from './suggest.js';
import { detectVersion, registerVersion } from './version.js';

const { log } = debug('sigil:parser');

const optionGroupRE = /^-(\w{2,})$/;
/**
 * What reads as an option: a dash or two and a word character. Exported for the
 * REPL's walk (SIG-713), which has to read a typed line the way this reads argv.
 */
export const optionLikeRE: RegExp = /^--?\w/;
const optionNoSpaceRE = /^([^'"]*)(['"])(.*)\2$/;
const negatedRE = /^--no-/;
const unknownOptionRE = /^(?:--(\w[\w-]*)|-(\w))$/;

/**
 * Runs a coercion or a `choices` check over something the user supplied, and
 * says so if it fails.
 *
 * Those functions are shared with config files and the prompts, where a bad
 * value is not a mistake in how the program was invoked, so they throw plain
 * errors. Here the value came from argv or the environment, and a refusal is a
 * `UsageError` -- the same message, the kind that exits `2`.
 *
 * @param fn - What to run.
 * @returns What it returned.
 * @throws A `UsageError` of kind `invalid-value`, wrapping what `fn` threw.
 */
function fromArgv<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    throw asUsageError(err, 'invalid-value');
  }
}

/**
 * What `parse()` is given. Not exported from the package: `main()` is the entry an app calls,
 * and `AppOptions` is what it takes (SIG-1237).
 */
export interface ParseOptions {
  argv?: string[];
  env?: Record<string, string | undefined>;
  cwd?: string;
  /** See `AppOptions.input`. */
  input?: Record<string, unknown>;
  /** See `AppOptions.config`. */
  config?: FeatureConfig;
  /** See `AppOptions.decideFeatures`. */
  decideFeatures?: FeatureDecider;
  schema?: Schema;
  settings?: Settings;
}

/**
 * Parses argv against a schema.
 *
 * Every throw site -- an invalid schema, a command module that will not load,
 * a missing required option, a bad data type, a hook or transform of the
 * caller's own -- leaves through the one catch below, which is where the
 * `beforeError` hooks fire and where the in-flight state is pinned to the
 * error. So a caller using `parse()` without `main()` gets the same error
 * path.
 *
 * @param opts - The parse options.
 * @returns The resolved parse state.
 */
export async function parse(opts: ParseOptions = {}): Promise<ParseState> {
  // a parse outside `main()` has no call to keep its features in, so it opens one -- and
  // that is what makes a declaration's gate mean the same thing under either door
  if (!inFeatureSlot()) {
    return withFeatures(() => parse(opts));
  }

  let schema: Schema | undefined;
  let state: ParseState | undefined;

  try {
    if (opts !== undefined && (opts === null || typeof opts !== 'object')) {
      throw new TypeError('Expected parse options to be an object');
    }

    // the schema comes first because it is where the `beforeError` hooks
    // live: reading anything else off the options ahead of it would leave a
    // getter of the caller's own able to throw past its own hooks. Only an
    // absent schema gets the empty default; `null` is an error
    schema = opts.schema === undefined ? {} : opts.schema;

    const { argv, env = {} } = opts;

    if (!schema || typeof schema !== 'object') {
      throw new TypeError('Expected schema to be an object');
    }

    if (schema.name !== undefined && (!schema.name || typeof schema.name !== 'string')) {
      throw diagnostic(
        TypeError,
        'SIGIL_DECLARATION_TYPE',
        'Expected schema name to be a non-empty string'
      );
    }

    // an array is an object and none of its entries is a hook (SIG-916), and a
    // hook on a prototype is read by name and then dropped by the copy (SIG-950)
    if (refusedHooks(schema.hooks)) {
      throw diagnostic(
        TypeError,
        'SIGIL_DECLARATION_TYPE',
        'Expected hooks to be a plain object of hook names and callbacks'
      );
    }
    for (const [name, hook] of Object.entries(schema.hooks ?? {})) {
      if (hook !== undefined && typeof hook !== 'function') {
        throw diagnostic(
          TypeError,
          'SIGIL_DECLARATION_TYPE',
          `Expected "${escapeControls(name)}" hook to be a function`
        );
      }
    }

    // unconditionally, the way the hooks are: `detectFormat()` would otherwise
    // be the only reader, and it looks only where a command opted in -- so an
    // app with a `formats` that is not an object of functions and no command
    // that presents one would never find out, which is a declaration that
    // parses and does nothing
    outputFormats(schema);

    // and for the same reason: `parseArgv()` asks for it too, but only a
    // coloned token would ever read the answer -- so an app whose
    // `topicSeparator` is `'/'` would run for months and then refuse the one
    // invocation that used it
    topicSeparator(schema);

    if (argv !== undefined && !Array.isArray(argv)) {
      throw new TypeError('Expected argv to be an array');
    }

    if (!env || typeof env !== 'object') {
      throw new TypeError('Expected environment option to be an object');
    }

    // the schema's settings and the call's, merged into a new object: see `resolveSettings()`
    const settings = resolveSettings(schema, opts.settings);

    // before the tree is built, because building it is what admits a declaration or leaves it
    // out, and before argv is walked, because matching a command depends on the answer. An app
    // that declares no features reads nothing here, and `decideFeatures` is not called
    if (schema.features === undefined) {
      installFeatures(NO_FEATURES);
    } else {
      // imported here, and not at the top, because the root entry carries the slot and what
      // reads it and nothing that settles a feature: an app with none never loads the rest
      const { resolveFeatures } = await import('../features/resolve.js');
      await resolveFeatures({
        config: opts.config,
        decide: opts.decideFeatures,
        env,
        schema,
        settings,
      });
    }

    state = {
      $: [],
      $orig: argv || [],
      _: [],
      argv: {},
      cmd: undefined,
      // the root context is built from a copy of the schema, never by writing
      // a default name onto the caller's object
      contexts: [await initRootCommand(schema)],
      env,
      schema,
      settings,
    };

    const { handles, quietHandles, versionHandles } = await registerParserOwned(
      state.contexts[0],
      schema
    );

    await initArgv(state);
    await parseArgv(state);

    // before anything is validated: help wins over a missing required option,
    // which is a parser-ordering concern and not a rendering one
    state.help = await detectHelp(state, handles);

    // whatever else argv asked for, and set only when it was asked: quiet
    // modulates rather than short-circuiting -- `--quiet --help` still prints
    // help, because help is the answer to the question and quiet is about what
    // is said *while working*. `main()` is what records it process-wide
    if (detectQuiet(state, quietHandles)) {
      state.quiet = true;
    }

    // after the chain is settled, because the option belongs to whichever
    // command opted in and that command may be three levels down. It runs
    // whether or not argv asked, so a declaration naming a format this app
    // does not provide fails on every run rather than on the first run that
    // types `--format`
    detectFormat(state);

    // after help and only when help was not asked for, because being asked
    // what a program does and answering with a version string is not an answer
    if (!state.help && detectVersion(state, versionHandles)) {
      // resolved here rather than where the schema was read, because a
      // function is the spelling that exists to *not* be called on a run
      // that never asks
      state.version = typeof schema.version === 'function' ? schema.version() : schema.version;
    }

    await processArgs(state);
    // after argv's values and before the environment's and the defaults', which
    // is where a typed value sits in that order: an input is one
    await applyInput(state, opts.input);
    await processOptions(state);

    // after every value exists and before any of them is judged, which is where
    // this hook has always been documented to fire -- "after, before validation
    // results are returned" -- and where it could not usefully fire, because it
    // ran at the end of `parseArgv()`: before `processArgs()` and
    // `processOptions()`, which are the two that write `state.argv`. So a hook
    // named "after parse" saw `{}` while `state.$` was fully populated, and the
    // one thing it is for was the one thing it could not do. Producing the
    // values and judging them are two steps now rather than one, and this is
    // what goes between them
    await state.schema.hooks?.afterParse?.(state);

    validateArgs(state);
    validateOptions(state);

    return state;
  } catch (err) {
    attachState(err, state);
    // a hook may replace the error, never swallow it, so this always throws
    throw await fireBeforeError(err, state, schema);
  }
}

export default parse;

/**
 * The root command a parse starts from: the schema's own, before anything the
 * parser adds to it.
 *
 * Its own function, with {@link registerParserOwned} beside it, because two
 * callers build a root: `parse()`, once per run, and `commandRepl()`, once per
 * session, for the tree it completes against (SIG-713). A REPL that built its
 * root a second way would complete against a tree the run does not have -- a
 * `help` it lacks, or a `--version` nobody added.
 *
 * @param schema - The schema, already checked by whoever asks.
 * @returns The root context.
 */
export async function initRootCommand(schema: Schema): Promise<InternalCommand> {
  // `baseDir` is the schema's own: an inline declaration has no file to be
  // relative to, so this is the only way its relative paths can mean what the
  // build already takes them to mean. The root is built from a copy of the
  // schema, never by writing a default name onto the caller's object
  return initCommand({ ...schema, name: schema.name ?? 'global' }, undefined, schema.baseDir);
}

/**
 * Adds what the parser gives every root -- `--help` and `help`, `--version`,
 * `--quiet`, `completion` and the schema command -- where the app left room.
 *
 * @param root - The root context, from {@link initRootCommand}.
 * @param schema - The schema.
 * @returns The handles `detectHelp()`, `detectVersion()` and `detectQuiet()` read.
 */
export async function registerParserOwned(
  root: InternalCommand,
  schema: Schema
): Promise<{
  handles: Awaited<ReturnType<typeof registerHelp>>;
  quietHandles: Awaited<ReturnType<typeof registerQuiet>>;
  versionHandles: Awaited<ReturnType<typeof registerVersion>>;
}> {
  const handles = await registerHelp(root, schema);
  const versionHandles = registerVersion(root, schema.version);
  const quietHandles = registerQuiet(root, schema.quiet);
  // nothing is *detected* for it, because a command needs no detecting:
  // `--help` and `--version` are flags, and something has to decide that a
  // flag meant argv was asking a question rather than for work. What
  // `completion` does need is the other half of what `state.help` buys -- a
  // missing required value is not an error for a command that answers out of
  // the schema -- and it carries `needsNoValues` for that, which the two
  // validators read
  await registerCompletion(root, schema);
  // the same shape for the same reason: the document is printed out of the
  // schema, so it carries `needsNoValues` too (SIG-717)
  await registerSchemaCommand(root, schema);
  return { handles, quietHandles, versionHandles };
}

async function initArgv(state: ParseState): Promise<void> {
  const argv = state.$orig;
  log(
    `Processing ${argv.length} argument${argv.length === 1 ? '' : 's'}${argv.length ? `: ${argv.join(', ')}` : ''}`
  );

  for (let arg of argv) {
    const inputs = [arg];

    if (optionLikeRE.test(arg)) {
      // check if we have --option=value
      const p = arg.indexOf('=');
      if (p > 0) {
        // only the name is trimmed. The value is taken exactly as it was
        // typed, because whitespace in a value is the caller's: `--name=`
        // with a single space said a space, and trimming made it `''` --
        // which for a `<value>` option then failed as a missing value. A
        // value in the following token was never trimmed, so the two
        // spellings of the same thing disagreed
        inputs[0] = arg.slice(0, p).trim();
        inputs.push(arg.slice(p + 1));
      } else {
        // check if we have --option"value"
        const m = arg.match(optionNoSpaceRE);
        if (m) {
          inputs[0] = m[1];
          inputs.push(m[3]);
        }
      }
    }

    state.$.push({
      inputs,
      orig: arg,
      type: 'Unknown',
    });
  }
}

/**
 * A token as it was typed, for every place that hands one on rather than reading
 * it as an option: a value after the terminator, and a positional argument.
 * `inputs` is the split form -- `--foo=bar` was taken apart into a name and a
 * value in the very first pass, before anything knew what the token would turn
 * out to be -- so flattening it turns one token into two.
 *
 * @param entry - The parsed entry.
 * @returns The typed token, or the inputs where nothing recorded one.
 */
function whole(entry: ParsedBase): (string | undefined)[] {
  return entry.orig === undefined ? entry.inputs : [entry.orig];
}

/**
 * Everything argv has left, taken whole, for a command that claimed it.
 *
 * Built the way the `--` branch builds its own entry, for the same reason: what
 * follows is not argv's to read, so each token goes through as it was typed
 * rather than as `initArgv()` split `--foo=bar` into a name and a value. It is
 * read before any of those tokens has been looked at, which is why `--help`,
 * `--version` and `--quiet` after a passthrough command's name never reach
 * `detectHelp()`, `detectVersion()` or `detectQuiet()`: none of them is an
 * `Option` entry on `state.$`.
 *
 * @param $ - The parsed entries, as the pass found them.
 * @param k - Where the pass has read to: the first token after the command's name.
 * @returns The one entry holding the rest.
 */
function claim($: ParsedValue[], k: number): ParsedValue {
  return { inputs: $.slice(k).flatMap(whole), type: 'Passthrough' };
}

/**
 * Puts what a walk built back into `state.$`, in place.
 *
 * A walk reads the entries as the pass found them and writes what it resolved
 * into a new list, which replaces them once, when the walk ends. Splicing them
 * in place instead -- a consumed value out, a short option group's entries in --
 * shifted everything after the edit, so a walk was quadratic in argv: 100,000
 * tokens of `<files...>` took seconds. Called from a `finally`, so a walk that
 * throws leaves what it had resolved, the entry it was reading, and what it had
 * not reached, with no consumed value left behind as a stray entry.
 *
 * @param $ - The parsed entries, replaced in place: callers hold this array.
 * @param entries - What takes their place.
 */
function refill($: ParsedValue[], entries: ParsedValue[]): void {
  $.length = 0;
  append($, entries);
}

/**
 * Appends every entry of a list to another, one at a time.
 *
 * `to.push(...from)` puts every entry on the call stack as an argument, and past
 * about 124,000 of them (about 110,000 on node 22) a main thread throws `RangeError: Maximum call stack size
 * exceeded` -- which is a glob of 200,000 files handed to `<files...>`, the same
 * after `--`, or one short option group that long. So anything as long as argv,
 * or as one of its tokens, is appended with this rather than spread.
 *
 * @param to - The list appended to, in place.
 * @param from - What is appended, in order.
 */
function append<T>(to: T[], from: readonly T[]): void {
  for (const entry of from) {
    to.push(entry);
  }
}

/**
 * Finds an option by name across the entire context chain, innermost context
 * first, so that a subcommand can use the options its parents declared.
 * Exported for the REPL's walk (SIG-713), which resolves a typed option the way
 * a parse does.
 *
 * @param contexts - The context chain, innermost first.
 * @param name - The option name to look for, as it is spelled: `--port`, `-p`.
 * @returns The option, if any context declares it.
 */
export function findOption(contexts: InternalCommand[], name?: string): InternalOption | undefined {
  for (const ctx of contexts) {
    const option = ctx[Internal].options.find(name);
    if (option) {
      return option;
    }
  }
}

/**
 * Expands a short option group such as `-abc` or `-n5`. This cannot happen
 * until the schema is known: whether the `5` in `-n5` is a value or another
 * flag depends entirely on how `-n` was declared.
 *
 * @param contexts - The context chain, innermost first.
 * @param entry - The unresolved argument to expand.
 * @returns The expanded entries, or `undefined` if the group did not resolve.
 */
function expandGroup(contexts: InternalCommand[], entry: ParsedBase): ParsedValue[] | undefined {
  const m = entry.inputs[0]?.match(optionGroupRE);
  if (!m) {
    return;
  }

  const chars = m[1];
  const explicit = entry.inputs[1];
  const expanded: ParsedValue[] = [];

  // the token as typed, where it still reads as the group: `initArgv()` split
  // it at the first `=` before anything knew whether a letter takes a value,
  // so the text after a letter is only ever whole here
  const { orig } = entry;
  const typed = orig?.startsWith(`-${chars}`) ? orig : undefined;

  for (let i = 0; i < chars.length; i++) {
    const name = `-${chars[i]}`;
    const option = findOption(contexts, name);

    if (!option) {
      // nothing resolved at all, leave the token for a later context pass
      if (i === 0) {
        return;
      }

      // partially resolved, so defer whatever is left -- carrying its own
      // spelling, so that a later pass, or a positional slot, still has it whole
      const rest: (string | undefined)[] = [`-${chars.slice(i)}`];
      if (explicit !== undefined) {
        rest.push(explicit);
      }
      expanded.push({
        inputs: rest,
        orig: typed === undefined ? undefined : `-${typed.slice(i + 1)}`,
        type: 'Unknown',
      });
      return expanded;
    }

    if (option[Internal].isFlag) {
      expanded.push({ inputs: [name], type: 'Unknown' });
      continue;
    }

    // this option takes a value, so the rest of the group is that value -- the
    // rest of the *token*, `=` and all: `-Dfoo=bar` was split into `-Dfoo` and
    // `bar` before `-D` was known to take a value, and reading only the letters
    // made the value `foo` and dropped `=bar` without a word
    const rest = chars.slice(i + 1);
    const inputs: (string | undefined)[] = [name];
    if (rest) {
      inputs.push(explicit !== undefined && typed !== undefined ? typed.slice(i + 2) : rest);
    } else if (explicit !== undefined) {
      inputs.push(explicit);
    }
    expanded.push({ inputs, type: 'Unknown' });
    return expanded;
  }

  // every character was a flag, so an explicit value belongs to the last one
  if (explicit !== undefined && expanded.length) {
    expanded[expanded.length - 1].inputs.push(explicit);
  }

  return expanded;
}

/**
 * Decides whether a flag token turns its destination off.
 *
 * A negated flag turns it off through every name it answers to — `-C` as much
 * as `--no-color` — except the positive spelling it registers for itself,
 * which is the one way to turn it on. An explicit `negate: false` opts out of
 * negation entirely, so a flag literally named `no-color` is just present.
 *
 * @param option - The declared option the token resolved to.
 * @param subject - The token as it was typed.
 * @returns `true` when the token means off.
 */
function isNegated(option: InternalOption, subject?: string): boolean {
  if (option.negate === false) {
    return false;
  }
  if (option.negate) {
    return subject !== `--${option.name}`;
  }
  return negatedRE.test(`${subject}`);
}

/**
 * Decides whether a value given to an option through one of its spellings
 * means the opposite of what it coerces to.
 *
 * The one rule for both places a value can be given that way. argv asks it with
 * the token as typed, so `--no-color=1` is off and `--color=1` is on. The
 * environment asks it with the option's `label` -- its first long spelling, or
 * its short one when it has no long one -- because a variable declared on
 * `--no-color` is spelled through that name. A declaration listing both a
 * positive and a negated long spelling is decided by whichever comes first.
 * Only a flag inverts: an option that takes a value reads it literally whatever
 * its name or `negate` say, and a counter given a value is set to it.
 *
 * @param option - The declared option the value was given to.
 * @param subject - The spelling the value was given through.
 * @param explicit - Whether a value was given at all, rather than the flag
 * being named bare.
 * @returns `true` when the value is to be inverted.
 */
function readsInverted(option: InternalOption, subject: string, explicit: boolean): boolean {
  if (!option[Internal].isFlag || (option.type === 'count' && explicit)) {
    return false;
  }
  return isNegated(option, subject);
}

/**
 * Decides whether the next unresolved token may be taken as the value of a
 * declared option.
 *
 * A token that resolves to a known option is left alone, so `--name --verbose`
 * does not silently swallow `--verbose`. Anything else is fair game, including
 * an option-like token that nothing declared, because values legitimately
 * start with a dash and `--name=--verbose` is the way to force the issue.
 *
 * @param contexts - The context chain, innermost first.
 * @param entry - The next entry in the token stream, if there is one.
 * @returns `true` when the entry can be consumed as a value.
 */
function canBeValue(contexts: InternalCommand[], entry?: ParsedValue): boolean {
  if (entry?.type !== 'Unknown') {
    return false;
  }

  const subject = entry.inputs[0];

  // the terminator belongs to the argv stream, never to an option
  if (subject === '--') {
    return false;
  }

  // a plain value is always fair game; only an option-like token has to prove
  // it is not a declared option first
  if (!subject || !optionLikeRE.test(subject)) {
    return true;
  }

  return !findOption(contexts, subject) && !expandGroup(contexts, entry);
}

/**
 * Reads a resolved value without letting `Object.prototype` answer for it.
 * A destination such as `toString` — from `--to-string` — would otherwise
 * always look defined, silently suppressing its default, its environment
 * fallback, and its required check.
 *
 * @param state - The parse state.
 * @param dest - The destination key in `state.argv`.
 * @returns The value actually parsed, or `undefined`.
 */
function resolved(state: ParseState, dest: string): unknown {
  return Object.hasOwn(state.argv, dest) ? state.argv[dest] : undefined;
}

/**
 * Which declaration put the current value on each destination.
 *
 * A destination can have more than one writer: a valued option and its negated
 * twin share one, and an option and a positional argument of the same name do
 * too. Every one of them has its own `choices`, so the only value any of them can
 * validate is the value it produced -- `--cheese brie --no-cheese` ends with the
 * twin's `false` on the destination, and checking that against `--cheese`'s
 * choices rejected a command line that is perfectly legal.
 *
 * Kept beside the state rather than on it: this is bookkeeping for one parse, and
 * `ParseState` is what callers read.
 */
const producers = new WeakMap<ParseState, Map<string, InternalOption | InternalArgument>>();

/**
 * Records that a declaration wrote a destination.
 *
 * @param state - The parse state.
 * @param dest - The destination that was written.
 * @param by - The option or argument that wrote it.
 */
function produced(state: ParseState, dest: string, by: InternalOption | InternalArgument): void {
  let map = producers.get(state);
  if (!map) {
    producers.set(state, (map = new Map()));
  }
  map.set(dest, by);
}

/**
 * What a declared `default` put on each destination, by identity.
 *
 * The other half of knowing who wrote a value: `producers` says which
 * declaration, and this says whether the schema or the user supplied it, which
 * matters to one question -- who was wrong. A value outside `choices` that came
 * from argv or the environment is the user's mistake, and one that is the
 * `default` the schema declared is the schema's.
 *
 * The value is kept rather than a flag so that a hook which replaces what is on
 * the destination takes it out of this: what a hook wrote is not what the schema
 * declared, and is judged as a usage error, as every value without a known source
 * is. (A list the hook edits in place is the same object, and stays the schema's.)
 */
const defaults = new WeakMap<ParseState, Map<string, unknown>>();

/**
 * Whether what is on a destination is still exactly what a `default` put there.
 *
 * @param state - The parse state.
 * @param dest - The destination.
 * @returns `true` when the schema supplied the value and nothing has replaced it.
 */
function isDeclaredDefault(state: ParseState, dest: string): boolean {
  const map = defaults.get(state);
  return map?.has(dest) === true && Object.is(map.get(dest), resolved(state, dest));
}

/**
 * Judges a value against its `choices`, saying whose mistake a refusal is.
 *
 * A value from argv or the environment is the user's, and a `UsageError`. A
 * `default` is the app's own declaration, and nobody typed it: the same
 * refusal there would tell the user they got something wrong, with an exit code
 * that says so, over a schema that cannot be satisfied by anything they do. That
 * one is a plain `Error` naming the declaration and its default.
 *
 * @param state - The parse state.
 * @param it - The option or argument whose `choices` apply.
 * @param label - What the message calls it.
 */
function checkChoices(
  state: ParseState,
  it: InternalOption | InternalArgument,
  label: string
): void {
  const { dest } = it[Internal];
  const value = resolved(state, dest);
  // the type an option or argument is read as when it declares none
  const type = it.type ?? 'string';

  if (isDeclaredDefault(state, dest)) {
    const [outside] = outsideChoices(it.choices, value, !!it.multiple);
    if (outside) {
      // untagged (SIG-677): a declaration the app wrote wrongly, which nobody at
      // the terminal can answer, so the maintainer reads it in English
      throw diagnostic(
        Error,
        'SIGIL_DEFAULT_INVALID',
        `The default "${refusedToken(outside.value, value, type, !!it.multiple)}" for ${escapeControls(label)} is not one of its choices`
      );
    }
    return;
  }

  fromArgv(() => assertChoices(it.choices, value, label, type, !!it.multiple));
}

/**
 * Whether this declaration is the one that wrote what is on its destination, which
 * is what accumulating onto a value requires: `multiple` extends its own array and
 * a counter increments its own number, never another declaration's.
 *
 * @param state - The parse state.
 * @param it - The option or argument asking.
 * @returns `true` when the value on the destination is this declaration's.
 */
function wrote(state: ParseState, it: InternalOption | InternalArgument): boolean {
  return producers.get(state)?.get(it[Internal].dest) === it;
}

/**
 * Every declaration that can validate something in this parse: the options of the
 * whole chain, since that is where options resolve from, and the arguments of the
 * innermost context, since those are the only ones read.
 *
 * It is also exactly the set of destinations the schema describes, which is what an
 * undeclared option may not write -- one set, so the two cannot drift.
 *
 * @param state - The parse state.
 * @returns The declarations.
 */
function liveDeclarations(state: ParseState): Set<InternalOption | InternalArgument> {
  const live = new Set<InternalOption | InternalArgument>();

  for (const context of state.contexts) {
    for (const opt of context[Internal].options.values()) {
      live.add(opt);
    }
  }

  for (const arg of state.contexts[0][Internal].args) {
    live.add(arg);
  }

  return live;
}

/**
 * Whether anything active describes a destination, which is what an undeclared
 * option may not write.
 *
 * Asked of the registries every time rather than answered from a set built up
 * front: a declaration can arrive in the middle of a parse -- an argument's
 * `transform` adding an option is the case that bit -- and a snapshot taken before
 * the walk would not have it. Unknown options are rare enough that walking the
 * chain for each one costs nothing worth measuring.
 *
 * @param state - The parse state.
 * @param dest - The destination in question.
 * @returns `true` when an option in the chain or an argument of this context owns it.
 */
function declares(state: ParseState, dest: string): boolean {
  for (const it of liveDeclarations(state)) {
    if (it[Internal].dest === dest) {
      return true;
    }
  }

  return false;
}

/**
 * Whether a value is this declaration's to validate.
 *
 * Its own, or nobody's -- where nobody covers two things. Nothing recorded means
 * the value did not come through the parser at all: a hook wrote `state.argv`
 * itself, and then every declaration that can reach the destination checks it,
 * which is what happened before writers were tracked. A writer that is recorded but
 * is no longer live means the same thing, and is how a hook replacing an option
 * after its value was read left a value nobody validated: the writer on record was
 * the object the replacement evicted, so every live declaration read it as somebody
 * else's. Either way, skipping is what would make a hook a way around `choices`.
 *
 * @param state - The parse state.
 * @param it - The option or argument asking.
 * @param live - The declarations this parse validates with.
 * @returns `true` when this declaration should validate what is on its destination.
 */
function validates(
  state: ParseState,
  it: InternalOption | InternalArgument,
  live: ReadonlySet<InternalOption | InternalArgument>
): boolean {
  const writer = producers.get(state)?.get(it[Internal].dest);
  return writer === undefined || writer === it || !live.has(writer);
}

/**
 * Applies a fallback to a destination argv did not fill, coercing strings to
 * the declared data type exactly as a value parsed from argv would be.
 *
 * Precedence is argv, then environment, then default: callers apply every
 * environment fallback before any default, so that a declared default does not
 * make the variable unreachable — and so that a flag, which always has an
 * implicit default, can be set from the environment at all.
 *
 * The declaration is passed rather than its parts because filling a destination
 * makes this declaration the one that produced what is on it, and so the one whose
 * `choices` the value answers to.
 *
 * A string read through a negated flag's name is inverted once it is coerced,
 * which is what `negated` asks for: `NO_COLOR=1` on `--no-color` says "no color",
 * so it is `color: false`, the same as `--no-color=1` -- and not the `true` the
 * variable's bare value spells. Only an environment variable is read this way. A
 * `default` is already a value for the destination, which is why a lone negated
 * flag's implied one is `true`, so it is never inverted.
 *
 * @param state - The parse state.
 * @param it - The option or argument being filled.
 * @param value - The fallback value, if there is one.
 * @param negated - Whether a string value was spelled through a negated flag's
 * name, and so means the opposite of what it coerces to.
 * @param fromEnv - Whether the value is somebody's environment variable, which
 * a value the type rejects is a mistake of theirs. A `default` the type rejects
 * is the app's own, and is coded and named by `coerceDefault()`.
 */
function applyFallback(
  state: ParseState,
  it: InternalOption | InternalArgument,
  value: unknown,
  negated = false,
  fromEnv = false
): void {
  const { dest } = it[Internal];
  const { multiple, type } = it;

  if (value === undefined || resolved(state, dest) !== undefined) {
    return;
  }

  // what arrived decides how many values it is, before coercion has a say: a string
  // is one value even when it parses to an array, so `ITEMS='[1,2]'` on a `json`
  // option is the one value `[1, 2]` -- the same as `--items '[1,2]'` -- rather than
  // two. An array `default` is the list itself and stays as it is.
  const one = !Array.isArray(value);

  if (typeof value === 'string') {
    const text = value;
    value = fromEnv ? fromArgv(() => transformValue(text, type)) : coerceDefault(text, type, it);
    if (negated) {
      value = !value;
    }
  } else if (Array.isArray(value)) {
    // an array `default` belongs to the caller; handing it straight to
    // `argv` would let a consumer's `push` reach back into the schema and
    // change what the next parse defaults to
    value = [...value];
  }

  // a counter is never wrapped, whatever it says: `processArgs()` counts and does
  // not look at `multiple`, so wrapping here is what made the value's shape depend
  // on whether argv used the flag -- `2` used and `[0]` unused. `initOption()`
  // refuses the pair outright, and this is the invariant rather than the guard:
  // `multiple` stays editable after init, so a hook could otherwise put it back
  state.argv[dest] = multiple && type !== 'count' && one ? [value] : value;
  produced(state, dest, it);

  if (!fromEnv) {
    let map = defaults.get(state);
    if (!map) {
      defaults.set(state, (map = new Map()));
    }
    map.set(dest, state.argv[dest]);
  }
}

/**
 * Coerces a `default` the schema wrote as a string, and codes what the type
 * refuses.
 *
 * `transformValue()` is shared with the prompts and config files and throws a
 * plain error with no code of its own, which is right for a value somebody typed.
 * A `default` is the app's declaration, so what its type rejects is a mistake in
 * the schema and is raised as `SIGIL_DEFAULT_INVALID`, the sentence kept whole
 * and the original as the `cause`.
 *
 * It names the declaration, as the `choices` variant does: the sentence
 * `transformValue()` wrote says what was wrong with a value and not whose it was,
 * and a schema holds many defaults.
 *
 * @param text - The default, as the declaration wrote it.
 * @param type - The declared data type.
 * @param it - The declaration, for its name, read only if the default is refused.
 * @returns The typed value.
 * @throws A coded error wrapping what `transformValue()` threw.
 */
function coerceDefault(
  text: string,
  type: Parameters<typeof transformValue>[1],
  it: InternalOption | InternalArgument
): unknown {
  try {
    // English whatever catalog is active, like the sentence it is put in (SIG-917):
    // `transformValue()` builds its message with `__`, for the person who typed a
    // value, and a default is the app's author's
    return inEnglish(() => transformValue(text, type));
  } catch (err) {
    throw diagnostic(
      Error,
      'SIGIL_DEFAULT_INVALID',
      `The default for ${declarationLabel(it)}: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err }
    );
  }
}

/**
 * What a developer error calls an option or an argument: `option --n` or
 * `argument <count>`, escaped. English and not a catalog key, for the reason the
 * sentence it goes in is: it is addressed to the app's author.
 *
 * @param it - The declaration.
 * @returns Its label.
 */
function declarationLabel(it: InternalOption | InternalArgument): string {
  const internal = it[Internal];
  return 'label' in internal
    ? `option ${escapeControls(internal.label)}`
    : `argument <${escapeControls(it.name)}>`;
}

/**
 * Reads a string as the declared type, which is what happens to anything argv
 * wrote and to any string a `transform` returned. Anything else is already typed.
 *
 * @param value - The value.
 * @param type - The declared data type.
 * @returns The typed value.
 * @throws A `UsageError` for a string the type cannot represent.
 */
function coerce(value: unknown, type: Parameters<typeof transformValue>[1]): unknown {
  return typeof value === 'string' ? fromArgv(() => transformValue(value, type)) : value;
}

/**
 * Runs one use of an option through its `transform`, for argv and for
 * `input` alike, so that what a transform returns is treated one way.
 *
 * @param state - The parse state.
 * @param option - The option.
 * @param given - What the transform is handed: the text argv wrote, a flag's
 * boolean, or a counter's number.
 * @param unchanged - The value where there is no transform or it returns
 * `undefined`.
 * @returns The value of this use.
 */
async function transformOption(
  state: ParseState,
  option: InternalOption,
  given: unknown,
  unchanged: () => unknown
): Promise<unknown> {
  if (typeof option.transform === 'function') {
    const result = await option.transform(given, state);
    if (result !== undefined) {
      return coerce(result, option.type);
    }
  }
  return unchanged();
}

/**
 * The argument's half of `transformOption()`: a transform is run once, over a
 * variadic argument's whole list, and only there does an array it returns
 * stay a list.
 *
 * @param state - The parse state.
 * @param arg - The argument.
 * @param given - The text, or a variadic argument's list of it.
 * @param unchanged - The values where there is no transform or it returns
 * `undefined`.
 * @returns The values, in a new array: what a `transform` returned is the caller's.
 */
async function transformArgument(
  state: ParseState,
  arg: InternalArgument,
  given: string | string[],
  unchanged: () => unknown[]
): Promise<unknown[]> {
  if (typeof arg.transform === 'function') {
    const result = await arg.transform(given, state);
    if (result !== undefined) {
      const results: unknown[] = arg.multiple && Array.isArray(result) ? result : [result];
      return results.map((it) => coerce(it, arg.type));
    }
  }
  return unchanged();
}

/**
 * Judges an `input` value by `checkValue()`, the typed form.
 *
 * @param value - The value.
 * @param type - The declared data type.
 * @returns The typed value.
 * @throws A `UsageError` for a value the type cannot hold.
 */
function judge(value: unknown, type: Parameters<typeof checkValue>[1]): unknown {
  return fromArgv(() => checkValue(value, type));
}

/**
 * The text argv would have held for an `input` value, which is what a
 * `transform` is written to be handed.
 *
 * A string is that text already, and it is not judged first: argv runs the
 * transform before the type reads the text, so a transform may make a string the
 * type would refuse into one it takes. Anything else is judged first, because
 * its text alone would let `5` pass for a string.
 *
 * @param value - The value.
 * @param type - The declared data type.
 * @returns The text.
 * @throws A `UsageError` for a value that is not a string and the type cannot hold.
 */
function spell(value: unknown, type: Parameters<typeof checkValue>[1]): string {
  if (typeof value === 'string') {
    return value;
  }
  judge(value, type);
  if (type === 'yesno') {
    return value ? 'yes' : 'no';
  }
  if (type !== 'json' && value instanceof Date) {
    return value.toISOString();
  }
  // a cycle or a `BigInt`, which only a program can pass, is a refused value and
  // not a crash
  return type === 'json' || typeof value === 'object'
    ? (fromArgv(() => JSON.stringify(value)) ?? String(value))
    : String(value);
}

/**
 * One use of an option, given as data.
 *
 * @param state - The parse state.
 * @param option - The option.
 * @param value - The value.
 * @returns The value of this use, typed.
 */
async function inputOption(
  state: ParseState,
  option: InternalOption,
  value: unknown
): Promise<unknown> {
  const { type } = option;
  if (typeof option.transform !== 'function') {
    return judge(value, type);
  }

  // a flag is coerced before its transform on argv, so its transform is handed
  // the boolean, or the counter's number
  if (option[Internal].isFlag) {
    const typed = judge(value, type);
    const result = await transformOption(state, option, typed, () => typed);
    // argv counts one use for a counter whose value is not a number
    return type === 'count' && typeof result !== 'number' ? 1 : result;
  }

  return transformOption(state, option, spell(value, type), () => judge(value, type));
}

/**
 * An argument given as data.
 *
 * @param state - The parse state.
 * @param arg - The argument.
 * @param values - Its members: one, unless it is variadic.
 * @returns The members, typed.
 */
async function inputArgument(
  state: ParseState,
  arg: InternalArgument,
  values: unknown[]
): Promise<unknown[]> {
  const { multiple, type } = arg;
  const unchanged = () => values.map((it) => judge(it, type));
  // argv never runs a transform over no positionals
  if (typeof arg.transform !== 'function' || values.length === 0) {
    return unchanged();
  }
  const texts = values.map((it) => spell(it, type));
  return transformArgument(state, arg, multiple ? texts : texts[0]!, unchanged);
}

/**
 * Puts values given as data on their destinations, as though argv had written
 * them (SIG-721).
 *
 * Each key is a destination, which is what `argv` holds a value under and what a
 * JSON Schema from `inputSchemas()` names its properties. It is found among the
 * running command's arguments and every option of the chain, nearest first, the
 * order argv resolves in; where an option and its negated twin share one, the
 * positive spelling takes it, except that `false` is the negated twin's, as
 * `--no-x` is. The value is judged by `checkValue()` -- the typed form, as a
 * config file's is -- inside `fromArgv()`, so one it cannot take is the
 * `invalid-value` usage error a typed one would be. A declared `transform` runs
 * on it, once per member of a `multiple` option and over a variadic argument's
 * whole list, handed what argv would have handed it (SIG-1404). The value is
 * recorded as that declaration's, so its `choices` judge it and a required
 * option or argument is satisfied by it -- except an empty list on a destination
 * something requires, which is not given (SIG-1428).
 *
 * @param state - The parse state.
 * @param input - The values, keyed by destination.
 * @throws A `UsageError` for a key nothing declares or a value its type rejects.
 */
async function applyInput(
  state: ParseState,
  input: Record<string, unknown> | undefined
): Promise<void> {
  if (!input) {
    return;
  }
  state.input = input;

  for (const [dest, value] of Object.entries(input)) {
    if (value === undefined) {
      continue;
    }

    const arg = state.contexts[0]![Internal].args.find((it) => it[Internal].dest === dest);
    const sharing = state.contexts.flatMap((ctx) =>
      [...ctx[Internal].options.values()].filter(
        (opt) =>
          opt[Internal].dest === dest && !opt[Internal].parserOwned && !opt[Internal].selectsFormat
      )
    );
    // argv writes `false` through the negated twin, so its transform and not the
    // valued option's is the one that runs, and the value is its own to validate
    const negated =
      value === false ? sharing.find((opt) => opt.negate && opt[Internal].isFlag) : undefined;
    const option = negated ?? sharing.find((opt) => !opt.negate) ?? sharing[0];
    const it: InternalOption | InternalArgument | undefined = arg ?? option;

    if (!it) {
      throw new UsageError(__`Unknown option "${escapeControls(dest)}"`, 'unknown-option');
    }

    const listed = it.multiple && it.type !== 'count';
    const values: unknown[] = listed && Array.isArray(value) ? value : [value];
    // no values is no value: argv cannot leave a required list empty, so what
    // argv, the environment or a `default` has stands, else it is missing
    if (values.length === 0 && (arg?.required || sharing.some((opt) => opt.required))) {
      continue;
    }
    let results: unknown[];
    if (arg) {
      results = await inputArgument(state, arg, values);
    } else {
      results = [];
      for (const member of values) {
        results.push(await inputOption(state, option!, member));
      }
    }
    state.argv[dest] = listed ? results : results[0];
    produced(state, dest, it);
  }
}

/**
 * Takes the place of the command name that was never typed.
 *
 * A command marked `default` runs when argv did not name one, so the innermost
 * context is consulted for a default only once every context discovered so far
 * has had a pass -- by then argv is not going to name a command it has not
 * already named. The default joins the chain exactly as a matched command
 * does, which is the whole point: its options resolve on the pass that
 * follows, its arguments take the positional values, and `state.cmd` is the
 * command `main()` runs. The one difference is that nothing is added to
 * `state.$`, because no token in argv named it.
 *
 * A default whose own module declares a feature that is off is only known to be
 * gated here, once it is loaded. It is given up as though it had never been
 * declared: out of the chain, out of `state.cmd` and out of its parent's registry
 * (SIG-1441).
 *
 * @param state - The parse state.
 * @param adopted - The default commands already adopted, by where each came
 * from, so that a chain of defaults leading back to itself is refused rather
 * than walked forever.
 * @returns `true` when a default command joined the chain.
 */
async function dispatchDefaultCommand(
  state: ParseState,
  adopted: Map<unknown, string>
): Promise<boolean> {
  const cmd = state.contexts[0][Internal].commands.default;

  if (!cmd) {
    return false;
  }
  adoptDefault(adopted, cmd);

  log(`Dispatching default command "${cmd.name}"`);

  // matched before loaded, same as a typed command: a module that will not
  // load is an error this command's own `beforeError` hooks should still see
  // the parent is read before the unshift puts `cmd` in front of it
  const parent = state.contexts[0];
  const named = state.cmd;

  state.contexts.unshift(cmd);
  state.cmd = cmd;

  let loaded: InternalCommand;
  try {
    loaded = await loadCommand(cmd, parent);
  } catch (error) {
    // only this command's own gate: anything else its load raised is an error
    if (!(error instanceof GatedOffError) || error.command !== cmd) {
      throw error;
    }
    log(`Default command "${cmd.name}" is behind a feature that is off`);
    state.contexts.shift();
    state.cmd = named;
    parent[Internal].commands.remove(cmd);
    return false;
  }
  if (loaded !== cmd) {
    // not checked against `adopted` here: a `subcommandLoaded` hook handing
    // back an ancestor is refused one dispatch later, when the ancestor's own
    // default is asked for, with the same message. A check here was written
    // and deleted for failing no test
    state.contexts[0] = loaded;
    state.cmd = loaded;
    parent[Internal].commands.replace(cmd, loaded);
  }

  await loaded.hooks?.parse?.({ cmd: loaded, ...loaded[Internal] });

  return true;
}

/**
 * What makes two default commands the same one, for the purpose of a cycle.
 *
 * Not the command object: a lazily loaded module is merged into a copy and
 * `initCommand()` copies what it is handed, so every load of one module is a
 * new object and a guard keyed on identity never fires -- two modules naming
 * each other as `default` grew the chain until memory ran out, and without
 * once leaving the microtask queue, so not even a `SIGINT` handler could stop
 * it. A module evaluates once, so its resolved `path` and the `load` function
 * its declaration holds are stable across every load of it. A command declared
 * inline loads nothing, and is the same command only if it is the same object.
 *
 * @param cmd - A default command, loaded or not.
 * @returns Its module, else the command itself.
 */
function defaultSource(cmd: InternalCommand): unknown {
  const { load, path } = cmd[Internal];
  return path ?? load ?? cmd;
}

/**
 * Records a default command joining the chain, refusing one that has joined
 * it before.
 *
 * A default that leads back to itself cannot mean anything: dispatching it
 * never ends. So it is refused as a mistake in the schema, which is what two
 * siblings both marked `default` already are, rather than the chain being cut
 * wherever the cycle happened to close -- which is what the identity-keyed
 * guard this replaced did, in the one case it could see.
 *
 * @param adopted - Every default adopted so far, in order, by its source.
 * @param cmd - The default joining now.
 */
function adoptDefault(adopted: Map<unknown, string>, cmd: InternalCommand): void {
  const source = defaultSource(cmd);
  const first = adopted.get(source);
  if (first !== undefined) {
    // from where the cycle starts, found by source: two different defaults
    // can share a name, so a name cannot say which one it was
    const from = [...adopted.keys()].indexOf(source);
    const chain = [...[...adopted.values()].slice(from), cmd.name].map(
      (n) => `"${escapeControls(n)}"`
    );
    const again = first === cmd.name ? '' : `, which is "${escapeControls(first)}" again`;
    throw diagnostic(
      Error,
      'SIGIL_DEFAULT_COMMAND_CYCLE',
      `Default commands form a cycle: ${chain.join(' -> ')}${again}. A default command cannot lead back to itself, so remove "default" from one of them`
    );
  }
  adopted.set(source, cmd.name);
}

async function parseArgv(state: ParseState): Promise<void> {
  const { $, contexts } = state;
  const defaults = new Map<unknown, string>();
  const separator = topicSeparator(state.schema);

  await state.schema.hooks?.beforeParse?.(state);

  // Options may appear before the command that declares them, so keep making
  // passes for as long as new command contexts keep turning up.
  for (let pass = 0; pass < contexts.length; pass++) {
    log(`Parsing argv with context "${contexts[0].name}"`);

    // `$` is read as the pass found it and what resolves is written to `out`,
    // which takes its place when the pass ends: see `refill()`. A consumed
    // value is taken and never written, and a short option group's entries
    // wait in `queue`, ahead of the rest of `$`. The queue is read from `q` on
    // rather than shifted, because a shift moves everything behind it and a
    // group is as long as its token
    const out: ParsedValue[] = [];
    const queue: ParsedValue[] = [];
    let q = 0;
    let k = 0;
    // the entry being read, which a throw leaves where it was
    let current: ParsedValue | undefined;
    const peek = (): ParsedValue | undefined => (q < queue.length ? queue[q] : $[k]);
    const take = (): ParsedValue => (q < queue.length ? queue[q++] : $[k++]);
    const emit = (...entries: ParsedValue[]): void => {
      out.push(...entries);
      current = undefined;
    };

    try {
      while (q < queue.length || k < $.length) {
        const arg = (current = take());

        if (arg.type !== 'Unknown') {
          emit(arg);
          continue;
        }

        const subject = arg.inputs[0];

        if (subject === '--') {
          // the queue is empty here: a group's entries are read before the
          // token after the group, and none of them is ever `--`
          emit({
            inputs: $.slice(k)
              // what follows the terminator is not argv's to read, so each
              // token goes through whole. `inputs` is the split form --
              // `--foo=bar` was taken apart into a name and a value before
              // anything knew a terminator preceded it -- and flattening that
              // turned one extra argument into two
              .flatMap(whole),
            type: 'Extra',
          });
          k = $.length;
          break;
        }

        // commands only resolve against the innermost context, otherwise a
        // token repeating a command name would match a second time
        const cmd = contexts[0][Internal].commands.find(subject);
        if (cmd) {
          log(`Found command "${cmd.name}"`);

          // the command has matched, so it joins the chain before the module
          // behind it is loaded -- a module that will not load is an error
          // this command's own `beforeError` hooks should still see
          // the parent is the context the command was found in, read before
          // the unshift puts `cmd` in front of it
          const parent = contexts[0]!;

          contexts.unshift(cmd);
          state.cmd = cmd;

          const loaded = await loadCommand(cmd, parent);
          if (loaded !== cmd) {
            // loading merged the module's exports into a new command object,
            // which takes the placeholder's place in its parent's registry --
            // the same place, so a spelling it shares with a sibling is settled
            // by declaration order, and the same operation the `:` walk uses,
            // so the registry after a load does not depend on how argv spelled it
            contexts[0] = loaded;
            state.cmd = loaded;
            parent[Internal].commands.replace(cmd, loaded);
          }

          emit({
            cmd: loaded,
            inputs: arg.inputs,
            type: 'Command',
          });

          // asked of `loaded`: a placeholder cannot say, and the module behind it
          // may be the one that claims argv. The tokens are still unread here,
          // which is what keeps `--help` after the name from being the host's
          const claims = loaded.passthrough === true;
          if (claims) {
            emit(claim($, k));
            k = $.length;
          }

          await loaded.hooks?.parse?.({ cmd: loaded, ...loaded[Internal] });

          if (claims) {
            break;
          }

          continue;
        }

        // ...and the whole token is tried before it is taken apart, because a
        // command may legitimately be *named* with a separator in it. Only then
        // is the coloned form read, and only when every segment resolves: a
        // token that is a value keeps being one, which is what lets `mycli fetch
        // http://example.com` through unchanged. See `command/topic.ts`
        const segments = subject === undefined ? undefined : splitTopic(subject, separator);
        // grows `contexts` with what resolved, and leaves it alone when the
        // token turns out not to be a path
        const topic = segments && (await resolveTopic(contexts, segments));

        if (topic) {
          log(`Found command path "${subject}"`);

          state.cmd = contexts[0];

          // one `ParsedCommand` per command rather than one for the token, so
          // that everything downstream sees each command argv named, the way the
          // space form shows it -- help trims a chain back to the innermost one
          // and the palette's catalog maps each to the token that reached it, so
          // a token that named three has to be three entries. Each carries the
          // segment as it was *typed*, which for an alias is not the command's name
          emit(
            ...topic.map<ParsedValue>((cmd, i) => ({
              cmd,
              inputs: [segments[i]!],
              type: 'Command',
            }))
          );

          // the whole path resolved before any of its hooks fired, so this is a
          // loop over what is already in hand, in the order the segments were
          // typed
          //
          // only the last segment can claim argv: a command that does has no
          // `commands` for a segment after it to have named
          const claims = topic.at(-1)?.passthrough === true;
          if (claims) {
            emit(claim($, k));
            k = $.length;
          }

          for (const cmd of topic) {
            await cmd.hooks?.parse?.({ cmd, ...cmd[Internal] });
          }

          if (claims) {
            break;
          }

          continue;
        }

        // options resolve against the whole chain so that a subcommand can
        // use its parents' options, but only option-like tokens get to look:
        // the registry also indexes bare names, so an unguarded lookup would
        // resolve the positional value `foo` as the option `--foo`
        const option = optionLikeRE.test(`${subject}`) ? findOption(contexts, subject) : undefined;

        if (!option) {
          const expanded = expandGroup(contexts, arg);
          if (expanded) {
            // read next, ahead of the rest of argv, in place of the group. Not
            // `unshift(...expanded)`, which is a spread as long as the token
            const waiting = queue.slice(q);
            queue.length = 0;
            q = 0;
            append(queue, expanded);
            append(queue, waiting);
          } else {
            emit(arg);
          }
          continue;
        }

        const { inputs } = arg;
        const { type } = option;
        const { isFlag, label } = option[Internal];
        let value: unknown;

        log(`Found ${label}`);

        if (isFlag && type === 'count' && inputs.length > 1) {
          // a counter reached with a value takes that value, the same way an
          // explicit `--foo=false` beats the name a bool flag was reached by.
          // Read as a `bool` it was either rejected for saying a number --
          // `-v=2` threw `Invalid boolean: "2"` -- or accepted and then thrown
          // away, because the counting path increments and never looks at the
          // value, so `-v=false` counted up to 1
          value = fromArgv(() => transformValue(`${inputs[1]}`, 'count'));
        } else if (isFlag) {
          // `--foo` is true and `--no-foo` is false, but an explicit
          // `--foo=false` beats the name it was reached by
          const explicit = inputs.length > 1;
          const bool = explicit ? fromArgv(() => transformValue(`${inputs[1]}`, 'bool')) : true;
          value = readsInverted(option, `${subject}`, explicit) ? !bool : bool;
        } else {
          const next = peek();

          if (inputs.length > 1) {
            value = inputs[1];
          } else if (next && canBeValue(contexts, next)) {
            // taken, so it is never read as a token of its own -- a value that
            // spells a command name must not then match the command
            take();
            value = whole(next)[0];
            inputs.push(value as string);
          } else {
            // an option that takes a value was given none. Required or not is a
            // question about the *option* -- `<value>` means the option itself
            // must appear, `[value]` means it need not -- and neither says the
            // value may be left out. `--port=` is the way to give an empty one,
            // and then the data type decides whether empty is a value it has
            throw new UsageError(
              __`Missing value for option ${escapeControls(label)}`,
              'missing-value'
            );
          }
        }

        value = await transformOption(state, option, value, () => coerce(value, type));

        emit({
          inputs,
          option,
          type: 'Option',
          value,
        });
      }
    } finally {
      refill($, [...out, ...(current ? [current] : []), ...queue.slice(q), ...$.slice(k)]);
    }

    // this pass turned up no new context, so argv has named every command it
    // is going to: whatever the innermost context calls its default command
    // now stands in for the name that was never typed. Adopting it grows the
    // chain, so the loop makes one more pass and resolves the options it
    // declares -- and then asks it for a default of its own
    if (pass === contexts.length - 1) {
      await dispatchDefaultCommand(state, defaults);
    }
  }

  parseUnknownOptions(state);
}

/**
 * Whether an active option writes a destination. `find()` answers by spelling and by the bare
 * name, so `dryRun` does not reach an option called `dry-run`; the destination is what
 * `camelCase()` makes of the name.
 *
 * @param options - A context's options.
 * @param dest - The destination.
 * @returns Whether one of them writes it.
 */
function ownsDestination(options: ReadonlyMap<string, InternalOption>, dest: string): boolean {
  for (const opt of options.values()) {
    if (camelCase(opt.name) === dest) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a spelling is one a feature turned off, in a context that would have read it and
 * with no active option in the chain that claims it.
 *
 * Nor is it asked of the spelling alone: `--dryRun` and `--dry_run` write the destination
 * `--dry-run` did, so an option that was turned off is refused by the destination it had,
 * unless an active option owns that destination.
 *
 * @param spelling - The token, as typed.
 * @param dest - The destination it would write.
 * @param contexts - The chain, innermost first.
 * @returns Whether it is refused.
 */
function isDisabledSpelling(
  spelling: string,
  dest: string,
  contexts: readonly InternalCommand[]
): boolean {
  let disabled = false;
  for (const ctx of contexts) {
    const { options } = ctx[Internal];
    if (options.find(spelling) !== undefined || ownsDestination(options, dest)) {
      return false;
    }
    disabled ||= options.disabled(spelling, dest);
  }
  return disabled;
}

/**
 * Resolves every option-like token that no context declared. This runs after
 * the context passes so that a token is only called unknown once every command
 * — and with it every option those commands declare — has been discovered.
 *
 * An undeclared option is not known to take a value, so it only takes one when
 * the next token could not be an option itself. That is the mirror image of a
 * declared option, which is known to want a value and so takes whatever
 * follows.
 *
 * @param state - The parse state.
 */
function parseUnknownOptions(state: ParseState): void {
  const { $ } = state;
  const allowed = state.settings?.allowUnknownOptions !== false;
  // written to a new list and put back once, for the reason `refill()` gives
  const out: ParsedValue[] = [];
  let current: ParsedValue | undefined;
  let j = 0;

  try {
    for (; j < $.length; j++) {
      const arg = (current = $[j]);

      if (arg.type !== 'Unknown') {
        out.push(arg);
        continue;
      }

      const subject = arg.inputs[0];
      const m = subject?.match(unknownOptionRE);
      if (!m) {
        out.push(arg);
        continue;
      }

      // an option a feature turned off is not declared, and is not an undeclared option
      // either: it is the one spelling `allowUnknownOptions` does not pass through, and it is
      // refused as plainly as with the pass-through off -- with nothing to say a feature exists
      if (!allowed || isDisabledSpelling(m[0], camelCase(m[1] ?? m[2]), state.contexts)) {
        throw new UsageError(
          unknownOption(subject, state.contexts, state.settings),
          'unknown-option'
        );
      }

      log(`Found unknown option "${subject}"`);

      const { inputs } = arg;
      let value: unknown = true;

      if (inputs.length > 1) {
        value = inputs[1];
      } else {
        const next = j + 1 < $.length ? $[j + 1] : undefined;
        const following = next?.inputs[0];
        if (next?.type === 'Unknown' && following !== '--' && !optionLikeRE.test(`${following}`)) {
          value = whole(next)[0];
          inputs.push(value as string);
          // taken, so it is stepped over rather than read as a token of its own
          j++;
        }
      }

      if (typeof value === 'string') {
        // nothing declared a data type for this, so guess at one
        value = transformValue(value, 'auto');
      }

      out.push({
        dest: camelCase(m[1] ?? m[2]),
        inputs,
        orig: arg.orig,
        type: 'UnknownOption',
        value,
      });
    }
    current = undefined;
  } finally {
    refill($, [...out, ...(current ? [current] : []), ...$.slice(j + 1)]);
  }
}

/**
 * The contexts a token that matched no command could have named an extension in.
 *
 * The innermost, where commands resolve -- and, when argv never named it, the one above
 * it, since a default command is dispatched without a token and the name would have
 * matched in its parent. An argument of the innermost context takes the token and the
 * innermost context's own skips are then not asked, as a positional of a command beats a
 * word it has no command for; a parent's are, since the argument of a default command
 * taking the name of an extension is the command silently doing the wrong thing.
 *
 * @param state - The parse state.
 * @param taken - Whether an argument of the innermost context takes the token.
 * @returns The contexts to ask, in order.
 */
function namingContexts(state: ParseState, taken: boolean): InternalCommand[] {
  const chain: InternalCommand[] = [];

  for (const [i, ctx] of state.contexts.entries()) {
    chain.push(ctx);
    // a context argv named is where its own token resolved, and nothing above it is a
    // place this one could have meant
    if (
      i === state.contexts.length - 1 ||
      state.$.some((it) => it.type === 'Command' && it.cmd === ctx)
    ) {
      break;
    }
  }

  return taken ? chain.slice(1) : chain;
}

/**
 * Populates the resulting parsed argument values from all unknown and extra
 * arguments while setting defaults, resolving environment variables, and
 * transforming values.
 *
 * @param state - The parse state.
 */
export async function processArgs(state: ParseState): Promise<void> {
  const ctx = state.contexts[0];
  const internal = ctx[Internal];

  let argIdx = 0;

  // a passthrough command that was dispatched as a `default` was never named,
  // so nothing followed its name: it still gets the array, empty, so its `run()`
  // need not ask whether it was reached by name. A typed one sets it below
  if (ctx.passthrough === true) {
    state.passthrough = [];
  }

  // loop through all parsed args and populate argv
  for (let i = 0; i < state.$.length; i++) {
    const parsed: ParsedBase = state.$[i];
    const parsedType = parsed.type;
    let inputs: unknown[] = parsed.inputs;

    if (parsedType === 'Unknown') {
      const arg = internal.args[argIdx++];

      // a positional is the token as it was typed. `inputs` is the split form,
      // so `-Dfoo=bar` landing here arrived as `-Dfoo` with `bar` as a second
      // value -- the half the terminator, a declared option and an undeclared
      // one had each already been given back. A copy, because coercion below
      // writes into it and `state.$` is what argv said
      inputs = [...whole(parsed)];

      // the name of an extension the tree was built without is not a mistyped command: the
      // person typed what the app declared, and the reason it is not there is what they need,
      // which a usage error about the word would hide. Asked before the argument, for a
      // default command that nobody named: the name would have matched in its parent, and
      // an argument taking it instead is the command silently doing the wrong thing
      if (!state.settings?.allowUnexpectedArguments) {
        const unusable = unusableExtension(inputs[0], namingContexts(state, arg !== undefined));
        if (unusable !== undefined) {
          throw unusable;
        }
      }

      if (!state.settings?.allowUnexpectedArguments && !arg) {
        throw new UsageError(
          unexpectedArgument(inputs[0], ctx, state.settings),
          'unexpected-argument'
        );
      }

      if (arg) {
        const { multiple, type } = arg;
        const { dest } = arg[Internal];
        if (multiple) {
          // gobble every remaining positional value, but with its own
          // index: advancing `i` here would run the outer loop off the
          // end and silently drop every option that follows. What is
          // gobbled is dropped from `state.$` in the same pass, rather than
          // spliced out one at a time, which was quadratic in argv
          let w = i + 1;
          for (let k = i + 1; k < state.$.length; k++) {
            const next = state.$[k];
            if (next.type === 'Unknown') {
              parsed.inputs.push(...next.inputs);
              inputs.push(...whole(next));
            } else {
              state.$[w++] = next;
            }
          }
          state.$.length = w;
        }

        inputs = await transformArgument(
          state,
          arg,
          (multiple ? inputs : inputs[0]) as string | string[],
          () => inputs.map((input) => coerce(input, type))
        );

        state.argv[dest] = multiple || !Array.isArray(inputs) ? inputs : inputs[0];
        produced(state, dest, arg);
      }

      append(state._, inputs);
    } else if (parsedType === 'Passthrough') {
      // the command's own and nothing of the host's: `state._` holds none of it
      // and `allowExtraArguments` is not asked
      state.passthrough = [...(inputs as string[])];
    } else if (parsedType === 'Extra') {
      if (state.settings?.allowExtraArguments) {
        append(state._, inputs);
      } else {
        throw new UsageError(
          __`Extra arguments are not allowed: ${inputs.map(escapeControls).join(' ')}`,
          'extra-arguments'
        );
      }
    } else if (parsedType === 'Option') {
      const { option, value } = parsed as ParsedOption;
      const { dest, isFlag, parserOwned } = option[Internal];

      if (parserOwned) {
        // the parser reads this one off `state.$`; it is not the app's value
        continue;
      }

      // accumulating reads the destination back, so it has to be this option's
      // own value it reads: a destination can be shared -- a positional argument
      // of the same name, a negated twin -- and the rule everywhere else is that
      // the last writer wins rather than extends. A counter that incremented a
      // positional's `10` made `-v` mean 11, and a `multiple` option that
      // appended to a variadic argument's array made one list out of two
      // declarations and then validated all of it against its own `choices`.
      const mine = wrote(state, option);

      if (isFlag && option.type === 'count') {
        // a counter reached with an explicit value was set by it rather than
        // incremented, so `-v -v=5 -v` is 6 and not 3
        if (typeof value === 'number') {
          state.argv[dest] = value;
        } else {
          const count = mine ? resolved(state, dest) : undefined;
          state.argv[dest] = typeof count !== 'number' ? 1 : count + 1;
        }
      } else if (option.multiple) {
        if (mine && Array.isArray(resolved(state, dest))) {
          (state.argv[dest] as unknown[]).push(value);
        } else {
          state.argv[dest] = [value];
        }
      } else {
        state.argv[dest] = value;
      }

      produced(state, dest, option);
    } else if (parsedType === 'UnknownOption') {
      const { dest, value } = parsed as ParsedUnknownOption;

      // an undeclared option never overwrites a destination a declared one owns.
      // Its value was guessed with `auto`, and it reached here without the
      // declared data type, `choices`, `multiple`, or `transform` -- so writing it
      // would replace a value the schema described with one nothing described.
      // What was typed is still on `state.$` for anything that wants it.
      // asked here rather than once before the loop: an argument's `transform`
      // runs inside it and may add an option, which the registries allow, and a
      // set built up front would not know about it -- so the destination it now
      // owns would take an undeclared write after all
      if (!declares(state, dest)) {
        state.argv[dest] = value;
      }
    }
  }

  // every slot argv did not fill takes its environment variable, else its default
  for (let i = internal.args.length - 1; i >= argIdx; i--) {
    const arg = internal.args[i];
    const { envs } = arg[Internal];
    const fromEnv = envValue(state.env, envs);
    applyFallback(state, arg, fromEnv ?? arg.default, false, fromEnv !== undefined);
  }
}

/**
 * Judges what `processArgs()` produced.
 *
 * Separate from producing it so that `afterParse` can fire in between, which is
 * where the hook has always been documented to fire -- "after, before validation
 * results are returned" -- and where it could not usefully fire until the values
 * were written first.
 *
 * @param state - The parse state.
 */
/**
 * Whether argv asked a question rather than for work.
 *
 * Both validators ask it and neither asks it twice, because a rule about which
 * missing values are errors must not be two rules: `state.help` is the flag and
 * the `help` command, `state.version` is `--version`, and `needsNoValues` is a
 * parser-added command that answers out of the schema. What they share is that
 * there is no work for a missing value to be missing *from* -- which is the
 * ordering this file already keeps for help, where the detection happens before
 * anything is validated. `state.version` is set only when help was not asked
 * for, so `--help --version` is still help.
 *
 * Only the **missing** checks read it. An invalid value still throws either
 * way, which is the recorded rule and the one that keeps `app completion fish`
 * an error: it failed on the way in, so there was never a question to answer.
 *
 * @param state - The parse state.
 * @returns Whether a missing required value should be let through.
 */
function asked(state: ParseState): boolean {
  return (
    Boolean(state.help) ||
    state.version !== undefined ||
    state.contexts[0][Internal].needsNoValues === true
  );
}

export function validateArgs(state: ParseState): void {
  const internal = state.contexts[0][Internal];
  const missingArguments: string[] = [];

  for (let i = internal.args.length - 1; i >= 0; i--) {
    const arg = internal.args[i];
    const { name, required } = arg;
    const { dest } = arg[Internal];

    // only a slot that is required and still empty. The walk is backwards, and it
    // used to report every argument before one it had already found missing, to
    // collect the trailing run of them -- which is the promotion rule said a
    // second time and said less accurately. `initArgs()` already makes an
    // optional argument sitting before a required one required, so each slot
    // answers for itself, while the run also named a slot `applyFallback()` had
    // just filled: `<a>` with a `default` and `<b>` with nothing reported both,
    // and asked for a value the user had supplied
    if (required && resolved(state, dest) === undefined) {
      missingArguments.unshift(`<${name}>`);
    }
  }

  if (missingArguments.length && !asked(state)) {
    throw new UsageError(
      __`Missing required arguments: ${escapeControls(missingArguments.join(' '))}`,
      'missing-argument'
    );
  }

  // only what this argument produced: an option can share the destination, and its
  // value answers to its own `choices` rather than to these
  let live: ReadonlySet<InternalOption | InternalArgument> | undefined;

  for (const arg of internal.args) {
    // nothing to check without `choices`, so neither the label nor the set is made
    if (arg.choices !== undefined && validates(state, arg, (live ??= liveDeclarations(state)))) {
      checkChoices(state, arg, __`argument <${arg.name}>`);
    }
  }
}

export async function processOptions(state: ParseState): Promise<void> {
  const all = state.contexts.flatMap((ctx) => [...ctx[Internal].options.values()]);

  // every environment fallback is applied before any default, and both before
  // anything is validated, so that a destination two options share — a valued
  // option and its negated twin — keeps the same argv, then environment, then
  // default precedence a lone option has, and is not reported missing just
  // because the option that fills it comes second
  //
  // a variable declared on a negated flag is read through the negation, by the
  // rule argv's value is: `NO_COLOR=1` on `--no-color` is `color: false`, as
  // `--no-color=1` is. `readsInverted()` is asked with the option's label, so
  // the variable inverts exactly when argv would invert the same value through
  // that spelling
  for (const opt of all) {
    const { envs, label, parserOwned } = opt[Internal];
    if (!parserOwned) {
      applyFallback(state, opt, envValue(state.env, envs), readsInverted(opt, label, true), true);
    }
  }

  for (const opt of all) {
    const { parserOwned, skipDefault } = opt[Internal];

    // the valued twin owns the default of the destination the two share
    if (!skipDefault && !parserOwned) {
      applyFallback(state, opt, opt.default);
    }
  }
}

/**
 * Judges what `processOptions()` produced, for the reason `validateArgs()` is
 * separate: `afterParse` fires between the two.
 *
 * @param state - The parse state.
 */
export function validateOptions(state: ParseState): void {
  const missingOptions: string[] = [];
  const all = state.contexts.flatMap((ctx) => [...ctx[Internal].options.values()]);
  let live: ReadonlySet<InternalOption | InternalArgument> | undefined;

  // once, rather than a walk of `state.$` per declared option
  const typedOptions = new Set<InternalOption>();
  for (const parsed of state.$) {
    if (parsed.type === 'Option') {
      typedOptions.add(parsed.option);
    }
  }

  for (const opt of all) {
    const { required } = opt;
    const { dest, label } = opt[Internal];
    const value = resolved(state, dest);
    const typed = typedOptions.has(opt);

    if (required && !typed && value === undefined) {
      missingOptions.unshift(label);
    }

    // only what this option produced. A destination can have more than one
    // writer -- a negated twin, a positional argument of the same name, a
    // nearer context's option of the same destination -- and each of them has
    // its own `choices`, so a value belongs to whichever one wrote it
    // nothing to check without `choices`, so neither the label nor the set is made
    if (opt.choices !== undefined && validates(state, opt, (live ??= liveDeclarations(state)))) {
      checkChoices(state, opt, __`option ${label}`);
    }
  }

  if (missingOptions.length && !asked(state)) {
    throw new UsageError(
      __`Missing required options: ${escapeControls(missingOptions.join(' '))}`,
      'missing-option'
    );
  }
}
