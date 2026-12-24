/**
 * The command surface: every path argv can reach, and what each one accepts.
 *
 * A CLI's command surface is its public API. Nothing in a build notices when it
 * moves, so a pull request that renames a flag silently breaks everybody's
 * scripts -- which is what `@oclif/plugin-command-snapshot` exists for and what
 * this is the payload of. One walk, two readers: `@ttylabs/cli` prints it as
 * markdown for a reader and as sorted JSON for a diff.
 *
 * ## Why this is a third walk of the registries
 *
 * `commandCatalog()` and `completionSpec()` already read the same registries,
 * and all three answer different questions. A catalog answers *what can be
 * selected and run*, so a namespace is noise and only a command's **required**
 * options are listed; completion answers *what can be typed*, so an option's
 * `required` and `multiple` are irrelevant and the arguments' values are
 * unioned rather than kept per position. A reference answers *what does this
 * program accept*, which needs every option, each positional in its own place,
 * and the `required`/`multiple` neither of the others records. None of the three
 * is derivable from either other, which is what makes this a third reader rather
 * than a duplicate -- and `should reach every command the completion spec
 * reaches` is the differential that keeps them from drifting about the thing
 * they do agree on.
 *
 * What is *not* re-derived is anything either already decides. `tokensFor()`,
 * `listedTokens()`, `segmentFor()` and `choiceTokens()` are imported from the
 * completion spec, because "which tokens reach this command", "which of them a
 * listing shows", "what its path is written with" and "what a choice is
 * spelled as" have one right answer each and two walks that each worked one
 * out would be two answers.
 *
 * ## It loads every module, except a mounted extension, and that is the one place that is right
 *
 * A command's description and `hidden` live inside its module, and its options
 * and arguments live *only* there -- `sigil build` lifts the first two and
 * nothing lifts the rest, which is why a reference cannot be a static read of an
 * app's source. So this is `completionSpec()`'s cost taken for the same reason
 * and with the same honesty: a command module is allowed to do things at top
 * level -- read a config file, open a connection, exit -- and this imports all
 * of them, bar a mounted extension, which is left out unless asked for (see
 * `commandSurface()`). A module that throws takes the reference with it rather than leaving
 * a gap nobody is told about, because a committed reference is read long after
 * it was generated and a silently incomplete one is the failure that lasts.
 *
 * ## It records what the app declared, and not what the framework adds
 *
 * `help`, `completion`, `--help` and `--version` are the parser's, added by
 * `parse()` rather than by the schema -- so a surface built here, which never
 * parses, simply does not contain them. That is the answer rather than a
 * filter: an app's snapshot should move when the app moves and not when the
 * framework does, and what the framework adds is the framework's to document.
 *
 * ## It is faithful about prose and filtered about tokens
 *
 * A description is carried exactly as the declaration resolved it, newlines and
 * all, because a printer's format decides what a description has to become --
 * markdown flattens one into a table cell, and a snapshot drops it. A *token* is
 * filtered by reachability instead: a command name no registry answers to, or one
 * holding a control or format character, is reachable by nothing, so it is not
 * part of what argv accepts. One line rather than two rules: prose is the
 * printer's, and reachability is the walk's.
 *
 * **A value a reader has to be able to see is escaped rather than filtered**
 * (SIG-643): a choice, an `env` name and a `hint` go through `escapeControls()`,
 * so a U+202E in one reads as `\u{202E}` instead of reversing the line it is
 * printed on or vanishing. Dropping a choice is `completionSpec()`'s call and is
 * right for a menu, which inserts it; here it made a list whose every entry was
 * dropped read as no list, and a page said any value is accepted where the parser
 * enforces the list.
 */

import { choiceTokens, listedTokens, segmentFor, tokensFor } from '../completion/spec.js';
import { defaultFeatures } from '../features/defaults.js';
import { holdsAll } from '../features/defaults.js';
import {
  currentFeatures,
  hasFeatureStore,
  installFeatures,
  withFeatures,
} from '../features/slot.js';
import { initCommand } from '../parser/command/init-command.js';
import { GatedOffError, loadCommand } from '../parser/command/load-command.js';
import type { OptionRegistry } from '../parser/option/option-registry.js';
import {
  Internal,
  type ArgDataType,
  type CommandExample,
  type InternalArgument,
  type InternalCommand,
  type InternalOption,
  type OptionDataType,
  type Schema,
} from '../types.js';
import { byCodeUnit } from '../util/by-code-unit.js';
import { escapeControls } from '../util/escape-controls.js';
import { programNameProblem } from '../util/program-name.js';

/** One positional argument, in the place it is typed. */
export interface SurfaceArgument {
  /**
   * The feature it is gated by, recorded only where the surface was asked for every
   * declaration (`gates: 'all'`), which is the snapshot's. Never in a page or a schema an end
   * user reads.
   */
  readonly feature?: string;
  /**
   * The values it accepts, as a reader can read them: each one as argv spells it, and
   * **escaped** (`\u{202E}`, `\x0A`) where it holds a control or format character, so a
   * list is never shorter than the declaration's (SIG-643). Empty where any value will do.
   */
  readonly choices: readonly string[];
  /**
   * The declared `choices` as the **values** the parser compares against, in
   * declaration order, or `[]` where any value will do.
   *
   * `choices` is the list for a reader -- spelled as argv spells it, and escaped
   * -- and a machine reader needs the other thing: the int `8080` rather than the
   * token `"8080"`, and a choice holding a control character as the character
   * rather than as `\x1B`. So this is what a JSON Schema `enum` is built from
   * (SIG-717). **Never printed**, since it is exactly what the escaping is for.
   */
  readonly choiceValues: readonly unknown[];
  /**
   * What a value falls back to, where the declaration named one. Anything the
   * schema put there, so a reader has to be ready for a function.
   */
  readonly default?: unknown;
  /** What it is for, exactly as the declaration resolved it. */
  readonly desc?: string;
  /**
   * The key `argv` holds its value under, which is the camelCased name.
   *
   * Recorded for a machine reader (SIG-717): a JSON Schema property is named
   * after what `run()` reads, so a tool call's arguments and a command's `argv`
   * are one vocabulary.
   */
  readonly dest: string;
  /**
   * The environment variables it reads, in declaration order.
   *
   * In **declaration** order because that order is the precedence:
   * `envValue()` answers with the first variable that is set, so which one wins
   * is a fact about where it was written. An argument reads them exactly as an
   * option does, and this recorded none of them. Found by review.
   */
  readonly env: readonly string[];
  /** Whether it collects the rest -- the `...` in `<files...>`. */
  readonly multiple: boolean;
  /**
   * Its name, which is what `argv` holds it under and what a usage line shows.
   *
   * The bare name rather than `<name>` or `[name...]`: the brackets are
   * `required` and the ellipsis is `multiple`, both of which are their own
   * fields, so spelling them into the name would be the same fact twice.
   */
  readonly name: string;
  /** Whether a value has to be given. */
  readonly required: boolean;
  /** The data type a value is coerced with. */
  readonly type: ArgDataType;
}

/** One option, as argv reaches it. */
export interface SurfaceOption {
  /** The feature it is gated by. See {@link SurfaceArgument.feature}. */
  readonly feature?: string;
  /**
   * The values it accepts, as a reader can read them: each one as argv spells it, and
   * **escaped** (`\u{202E}`, `\x0A`) where it holds a control or format character, so a
   * list is never shorter than the declaration's (SIG-643). Empty where any value will do.
   */
  readonly choices: readonly string[];
  /**
   * The declared `choices` as values rather than as tokens. See
   * {@link SurfaceArgument.choiceValues}, which says why there are two lists.
   */
  readonly choiceValues: readonly unknown[];
  /**
   * What a value falls back to, where the declaration named one and it is not a
   * flag's implied `false`.
   *
   * Which is help's own test, because this is what help prints -- the
   * **snapshot** drops it, for the reason recorded there. Anything a schema put
   * there, so a reader has to be ready for a function. Found by review, where
   * the page said less than `--help` about the same declaration.
   */
  readonly default?: unknown;
  /** What it is for, exactly as the declaration resolved it. */
  readonly desc?: string;
  /**
   * The key `argv` holds its value under. A valued option and its negated twin
   * share one, which is how a machine reader pairs them. See
   * {@link SurfaceArgument.dest}.
   */
  readonly dest: string;
  /**
   * The environment variables it reads, in declaration order.
   *
   * In **declaration** order because that order is the precedence:
   * `envValue()` answers with the first variable that is set, so which one wins
   * is a fact about where it was written -- which is why the snapshot does not
   * sort this list where it sorts the spellings and the choices.
   */
  readonly env: readonly string[];
  /** The help section it is listed under, if the declaration named one. */
  readonly group?: string;
  /** Whether help leaves it out. It still resolves. */
  readonly hidden: boolean;
  /** What a value is called in the usage line, if the declaration named it. */
  readonly hint?: string;
  /**
   * The long spellings that reach **this** option, in declaration order.
   *
   * Filtered through the registry rather than read off the declaration, which
   * is the only exact answer: `initOption()` puts a negated flag's positive
   * spelling in its own `long` -- `--no-cheese` also lists `--cheese` -- and
   * `OptionRegistry.add()` then gives that spelling to the *valued* twin where
   * there is one. So a declaration's own list over-reports, and a reference
   * built from it would document `--cheese` as reaching the off switch.
   */
  readonly long: readonly string[];
  /** Whether repeating it collects an array. */
  readonly multiple: boolean;
  /**
   * What the declaration calls it, which is what `--${name}` is.
   *
   * Recorded because a printer needs it: a negated flag's positive spelling is
   * the one help deliberately leaves off the row, and knowing which spelling
   * that is means knowing the name. Not part of the *snapshot*, because the
   * destination it names is what the app's own code reads rather than what argv
   * accepts.
   */
  readonly name: string;
  /** Whether it turns its destination off rather than setting it. */
  readonly negate: boolean;
  /** Whether a run without it fails. */
  readonly required: boolean;
  /**
   * Whether it is the `--format` or `--json` a command's `format` declaration
   * added. Its value never reaches `argv` -- it picks how the result is
   * presented, not what the command does -- so it is not part of a command's
   * input (SIG-717).
   */
  readonly selectsFormat: boolean;
  /** The short spellings that reach this option, in declaration order. */
  readonly short: readonly string[];
  /** Whether it consumes a value, which is `!isFlag`. */
  readonly takesValue: boolean;
  /** The data type a value is coerced with. */
  readonly type: OptionDataType;
}

/** One example, as the declaration wrote it. */
export interface SurfaceExample {
  /**
   * What it is for, where the declaration said.
   *
   * Optional, because help prints an example with no label at all -- so a
   * reference that required one said less than help about the same
   * declaration. Found by review.
   */
  readonly label?: string;
  /** The command line, verbatim. */
  readonly text: string;
}

/** One command, as the program accepts it. */
export interface SurfaceCommand {
  /** The feature it is gated by. See {@link SurfaceArgument.feature}. */
  readonly feature?: string;
  /** Its positional arguments, in declaration order, which is the order they are typed. */
  readonly args: readonly SurfaceArgument[];
  /**
   * Whether it is the command argv reaches by naming none.
   *
   * Part of the surface, and the reason is sharper than it looks: a `default`
   * command is dispatched when argv names no command, so it **is**
   * `contexts[0]` and its positional arguments are typable at its parent --
   * `mycli out.js` is accepted with a default `build <entry>` and an
   * `Unexpected argument` without one. So this is what argv accepts rather than
   * what the program does, which is the line the snapshot draws.
   */
  readonly default: boolean;
  /** What it is for, exactly as the declaration resolved it. */
  readonly desc?: string;
  /**
   * Whether running it may destroy something, as the declaration said, or
   * `undefined` where it said nothing (SIG-718). Undeclared and `false` are
   * kept apart, because "the author says it destroys nothing" is information
   * and "the author did not say" is not.
   */
  readonly destructive?: boolean;
  /** The examples it declared. */
  readonly examples: readonly SurfaceExample[];
  /** Whether help leaves it out. It is still reachable. */
  readonly hidden: boolean;
  /**
   * Whether running it again has no further effect, as the declaration said.
   * See {@link SurfaceCommand.destructive}.
   */
  readonly idempotent?: boolean;
  /**
   * The tokens of `tokens` a listing shows, in the same order: every one but a
   * spelling only the `alias` property declared. Empty for the root.
   *
   * Both lists rather than one, because the two printers need different ones
   * and the line between them is the parser's rather than either printer's. A
   * property alias is the spelling that answers without being advertised, so
   * help leaves it out and the markdown follows; it still reaches the command,
   * so removing one is a change to what argv accepts and the snapshot has to
   * see it. See `listedTokens()`.
   */
  readonly listed: readonly string[];
  /**
   * The options it declares itself, in declaration order.
   *
   * Its own and no ancestor's, although an ancestor's resolve here too: options
   * resolve across the whole context chain, so recording the chain would put a
   * root option in every command's entry and make one declaration N diffs. The
   * inheritance is a fact about the parser rather than about any one command, so
   * a printer states it once and the surface records each declaration where it
   * was written.
   */
  readonly options: readonly SurfaceOption[];
  /**
   * The argv path from the root, by each segment's canonical name. Empty for
   * the root itself.
   */
  readonly path: readonly string[];
  /**
   * Whether it claims the rest of argv (SIG-991, SIG-1031).
   *
   * Part of the surface because it changes what argv accepts under it: every token
   * after its name goes to the command untouched, so no option of a command above it
   * can be given there -- only before the name, or through `main()`'s `input`, which is
   * how an MCP tool reaches one. The surface still records each option where it was
   * declared, and a printer decides what to say of that.
   */
  readonly passthrough: boolean;
  /**
   * Whether it changes nothing, as the declaration said. See
   * {@link SurfaceCommand.destructive}.
   */
  readonly readOnly?: boolean;
  /**
   * Whether the declaration has a handler of its own.
   *
   * A command that holds others and runs nothing matches, lists what is under
   * it and exits -- so `mycli db` printing help and `mycli db` doing something
   * differ in their output and their exit code, which is a thing a script
   * notices. Recorded for that, and faithfully: the root's own `run` is in here
   * too, which is what the *declaration* says rather than a claim about what
   * `main()` dispatches.
   */
  readonly runnable: boolean;
  /**
   * Every token that reaches this command's last segment, its name first and
   * the aliases sorted after it. Empty for the root.
   *
   * The name a *registry* is keyed by rather than whatever a loaded module calls
   * itself, and filtered through `find()` -- so an alias a sibling also answers
   * to belongs to the sibling and is not recorded here. See `tokensFor()`.
   */
  readonly tokens: readonly string[];
}

/** Everything a reference is printed from. */
export interface CommandSurface {
  /**
   * Every command, the root first, then depth-first in name order.
   *
   * Pre-order because that is the order a reference reads in: a command is
   * followed by what is under it. A *snapshot* sorts by path instead, so that
   * changing the order a reference reads in is not a change to the surface.
   */
  readonly commands: readonly SurfaceCommand[];
  /** What the program is called, which is the schema's `name`. */
  readonly program: string;
}

/**
 * The declared `choices`, each one spelled as argv spells it and **escaped** where
 * it holds a control or format character (SIG-643).
 *
 * Escaped rather than dropped, which is `declaredValues()`'s answer for a
 * completion menu: a choice that cannot be typed is still a choice, and a list
 * with every entry removed reads as no list at all. Written through
 * `escapeControls()`, so the spelling is the one an error message echoes.
 *
 * `[]` rather than `undefined` for a declaration that named none, because every
 * reader asks `length` and a snapshot that sometimes omits the key would make a
 * declaration gaining its first choice a structural diff rather than a value
 * one.
 *
 * @param type - The data type.
 * @param choices - What the declaration allowed, if anything.
 * @returns The tokens, in declaration order.
 */
function choicesOf(type: string, choices: unknown): readonly string[] {
  return Array.isArray(choices)
    ? [...new Set(choiceTokens(type, choices).map((token) => escapeControls(token)))]
    : [];
}

/**
 * The examples a declaration wrote, as a list.
 *
 * `Command.examples` is one or many, which is the shape every list-ish field in
 * a declaration takes. An entry missing either half is dropped rather than
 * printed with a hole in it: an example with no `text` is nothing to show, and
 * one with no `label` is a heading a reference would leave blank.
 *
 * @param examples - What the declaration held.
 * @returns The examples.
 */
function examplesOf(examples: unknown): SurfaceExample[] {
  const list = Array.isArray(examples) ? examples : examples === undefined ? [] : [examples];

  // help's own rule rather than a second one: `exampleList()` keeps any entry
  // with a truthy `text` and prints the label only where there is one, so an
  // example declared `{ text: 'mycli go --now' }` is on the help screen -- and
  // requiring a `label` too dropped it from the reference, which is the one
  // place a reference may not say less than help about what it was given.
  // Measured. Found by review
  return (list as CommandExample[])
    .filter((it) => typeof it?.text === 'string' && it.text !== '')
    .map(({ label, text }) => ({ label: typeof label === 'string' ? label : undefined, text }));
}

/**
 * The `feature` a declaration carries, as the surface records it: only for a surface asked
 * for every declaration, since an entry of any other is an enabled one and is shown as it
 * would be with no gate.
 *
 * @param feature - What the declaration said.
 * @param gates - Whether gates are recorded.
 * @returns The property, or nothing.
 */
function gateOf(feature: unknown, gates: boolean): { feature?: string } {
  return gates && typeof feature === 'string' ? { feature } : {};
}

/**
 * One argument, as the surface records it.
 *
 * @param arg - The initialized argument.
 * @returns The record.
 */
function argumentOf(arg: InternalArgument, gates: boolean): SurfaceArgument {
  return {
    ...gateOf(arg.feature, gates),
    choices: choicesOf(arg.type, arg.choices),
    choiceValues: Array.isArray(arg.choices) ? [...arg.choices] : [],
    default: arg.default,
    desc: typeof arg.desc === 'string' ? arg.desc : undefined,
    dest: arg[Internal].dest,
    // an argument reads environment variables exactly as an option does --
    // `initArg()` stores `envs` and `envValue()` reads them with the same
    // first-wins rule -- and this recorded none of them, so `ENTRY=x mycli`
    // working was a contract the snapshot could not see being broken. Measured.
    // Found by review
    env: [...arg[Internal].envs].map((name) => escapeControls(name)),
    multiple: !!arg.multiple,
    name: arg.name,
    required: !!arg.required,
    type: arg.type,
  };
}

/**
 * One option, as the surface records it.
 *
 * Everything is in declaration order, which is the faithful answer: which
 * spelling a declaration wrote first is a fact about the declaration, so
 * *normalizing* it belongs to the projection that wants a stable diff rather
 * than to the walk. The snapshot sorts; the markdown reads in the order the app
 * wrote.
 *
 * The spellings are filtered through the registry, for the reason
 * `SurfaceOption.long` records: a declaration's own list over-reports.
 *
 * @param opt - The initialized option.
 * @param registry - The registry it is in, which is what decides which
 *   spellings reach it.
 * @returns The record.
 */
function optionOf(opt: InternalOption, registry: OptionRegistry, gates: boolean): SurfaceOption {
  const { dest, envs, isFlag, long, selectsFormat, short } = opt[Internal];
  const reaches = (spelling: string): boolean => registry.find(spelling) === opt;

  return {
    ...gateOf(opt.feature, gates),
    choices: choicesOf(opt.type, opt.choices),
    choiceValues: Array.isArray(opt.choices) ? [...opt.choices] : [],
    // help's own test: a flag's implied `false` is noise rather than
    // information, so it is dropped there and here. What a *reference* does
    // with this is print it, which is what help does; the snapshot drops it
    // deliberately, for the reason recorded there -- a computed default has no
    // stable serialization. Found by review, where the page said less than
    // `--help` about the same declaration
    default: opt[Internal].impliedDefault ? undefined : opt.default,
    desc: typeof opt.desc === 'string' ? opt.desc : undefined,
    dest,
    env: [...envs].map((name) => escapeControls(name)),
    group: typeof opt.group === 'string' ? opt.group : undefined,
    hidden: !!opt.hidden,
    hint: typeof opt.hint === 'string' ? escapeControls(opt.hint) : undefined,
    long: [...long].filter(reaches),
    multiple: !!opt.multiple,
    name: opt.name,
    negate: !!opt.negate,
    required: !!opt.required,
    selectsFormat: !!selectsFormat,
    short: [...short].filter(reaches),
    takesValue: !isFlag,
    type: opt.type,
  };
}

/**
 * An annotation as the surface records it: the boolean the declaration gave,
 * or `undefined`. `initCommand()` has refused anything else by the time this
 * reads it, so the narrowing is for the type.
 *
 * @param value - What the command carries.
 * @returns The annotation.
 */
function annotationOf(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * One command, as the surface records it.
 *
 * @param cmd - The loaded command.
 * @param path - The argv path from the root.
 * @param tokens - Every token that reaches its last segment.
 * @param listed - The tokens a listing shows.
 * @param fallback - Whether its parent's registry reaches it by naming nothing.
 * @returns The record.
 */
function commandOf(
  cmd: InternalCommand,
  path: readonly string[],
  tokens: readonly string[],
  listed: readonly string[],
  fallback: boolean,
  gates: boolean
): SurfaceCommand {
  const internal = cmd[Internal];

  return {
    ...gateOf(cmd.feature, gates),
    args: internal.args.map((arg) => argumentOf(arg, gates)),
    default: fallback,
    desc: typeof cmd.desc === 'string' ? cmd.desc : undefined,
    destructive: annotationOf(cmd.destructive),
    examples: examplesOf(cmd.examples),
    hidden: !!cmd.hidden,
    idempotent: annotationOf(cmd.idempotent),
    listed,
    options: [...internal.options.values()].map((opt) => optionOf(opt, internal.options, gates)),
    passthrough: cmd.passthrough === true,
    path,
    readOnly: annotationOf(cmd.readOnly),
    runnable: typeof cmd.run === 'function',
    tokens,
  };
}

/**
 * Reads a whole command tree into the data a reference is printed from.
 *
 * The schema is initialized here rather than parsed, which is what keeps the
 * parser's own additions out: `parse()` is what adds `help`, `completion`,
 * `--help` and `--version`, and a schema initialized on its own has exactly
 * what the app declared. It is also what makes this callable with no argv, which
 * a generator has none of.
 *
 * Every module is imported, for the reason the module comment gives.
 *
 * A command that is a **mounted extension** is left out, and never imported. A surface
 * is committed -- a reference page, a snapshot `--check` compares -- and what is mounted
 * is whatever happens to be installed on the machine that ran it, so recording it makes
 * the artifact differ from one machine to the next and fail the check on all but one.
 * `{ extensions: true }` takes them in for a caller that wants the tree as this machine
 * has it.
 *
 * @param schema - The app's schema, as it would be handed to `main()`.
 * @param options - `extensions`: whether mounted extensions are part of the surface.
 *   `gates`: `'defaults'` (the default) is the program as its features' declared defaults
 *   leave it, with a declaration whose feature is off absent and no feature named;
 *   `'all'` is every declaration with its `feature` recorded, which is the snapshot's; and
 *   `'current'` is the program as the `main()` call this runs under resolved its features,
 *   which is what a tool server offers an agent.
 * @returns The surface.
 * @throws If the schema names no program, since a reference has to say what to
 *   type; or whatever initializing the schema or loading a command module threw.
 */
export async function commandSurface(
  schema: Schema,
  options: { extensions?: boolean; gates?: 'all' | 'current' | 'defaults' } = {}
): Promise<CommandSurface> {
  // a surface is read by something that is not the app's user: a page, a schema a tool
  // reads, a snapshot. Each has to say what one is, and they do not agree. A **page** is
  // what an end user could read, so it is the program as its declared defaults leave it --
  // a feature that is off is absent and nothing names one, and it does not depend on whose
  // machine wrote it. A **snapshot** is the developer's, committed beside the source that
  // declares every feature name, and it records every declaration with its gate, so that
  // a change to the surface shows in review whether or not the feature is on
  const gates = options.gates === 'all';

  // what an agent is offered is what this run's user could type, so a call already under
  // `main()` reads the features it resolved
  // and one that is not under a `main()` has no run to read, so it is the defaults, which is what a
  // page is, rather than every declaration there is
  if (options.gates === 'current' && hasFeatureStore() && holdsAll(currentFeatures(), schema)) {
    return surfaceOf(schema, options, false);
  }

  return withFeatures(async () => {
    if (!gates) {
      installFeatures(defaultFeatures(schema));
    }
    return surfaceOf(schema, options, gates);
  });
}

async function surfaceOf(
  schema: Schema,
  options: { extensions?: boolean },
  gates: boolean
): Promise<CommandSurface> {
  const program = typeof schema?.name === 'string' ? schema.name.trim() : '';

  // a program's name is printed into a heading, a usage line and a front matter
  // title, none of which survives a newline in it -- measured, a name holding
  // one produced a second `#` heading in the generated page and split a table
  // row.
  //
  // **The name is not echoed**, which is the half the first version got wrong:
  // it interpolated the raw string, so `name: '\u001b'` threw an `Error` whose
  // message holds a raw escape -- and `errorHandler()` writes a message to
  // stderr, so the sequence ran on the terminal of whoever ran the build. Which
  // is this repository's own rule about what ships, arriving through the one
  // path that is *supposed* to be the safe one: a refusal. Measured. Found by
  // review. So the message says what is wrong with the name rather than showing
  // it; a `schema.name` is one value and the author has it in front of them.
  //
  // It is **not** the same refusal `completionSpec()` makes, which the comment
  // this replaces claimed. That one cleans the name with `oneLine()` first and
  // then refuses the whitespace that is left, so a control character is
  // *stripped* there and the name is accepted -- and it refuses a leading dash,
  // because `complete -F '-D'` is a builtin option and no quoting helps.
  // Neither transfers: a reference prints the name into a code span, a fence
  // and a JSON string, where a leading dash is an ordinary character, and it
  // must refuse what completion merely cleans, because what reaches a page is
  // the name rather than a cleaned copy of it. Two different questions, which
  // is why they are two checks rather than one -- said out loud here because
  // the previous sentence claimed the opposite
  // the whole class `escapeControls()` names, a format character such as U+202E
  // included (SIG-643): this asked `\p{Cc}` alone, so a name holding one printed
  // a usage line the terminal drew reversed and wrote the character raw into a
  // front matter title and a snapshot. Refused rather than escaped, for the
  // reason above -- what reaches a page is the name
  // the rule itself is `programNameProblem()`'s, because the `schema` command
  // asks it too, to stay out of an app whose name this would refuse (SIG-717)
  const problem = programNameProblem(program);

  if (problem) {
    throw new Error(
      `Cannot build a command reference: ${
        problem === 'missing'
          ? 'this app declares no name'
          : `this app's name holds ${problem === 'unsafe' ? 'a control or format character' : 'whitespace'}, which a heading, a usage line and a front matter title cannot carry`
      }, and a reference has to say what to type. Set "name" on the schema to the command a user runs, which is one word.`
    );
  }

  // the schema *is* the root command, which is what lets one walk serve both a
  // command and the program. `name` is already known to be a string here, so
  // the `?? 'global'` `parse()` carries has nothing to answer for
  const root = await initCommand({ ...schema, name: program }, undefined, schema.baseDir);
  // the root is never anybody's default, because it is not a child
  const commands: SurfaceCommand[] = [commandOf(root, [], [], [], false, gates)];

  /**
   * The registry entries already walked.
   *
   * It bounds a cycle, which is reachable for the reason the catalog and the
   * completion spec both record: a registry holds initialized commands and
   * `initCommand()` hands one straight back, so a declaration naming a command
   * already in its own subtree is a cycle rather than a copy. Keyed on the
   * *placeholder*, which is the object the registry holds -- the command a load
   * produces is a different object, so keying on that would never see one
   * twice.
   */
  const seen = new Set<InternalCommand>();

  /**
   * Reads one command's subcommands, then theirs.
   *
   * @param cmd - The command, already loaded.
   * @param path - The argv path that reaches it, from the root.
   */
  async function walk(cmd: InternalCommand, path: readonly string[]): Promise<void> {
    const registry = cmd[Internal].commands;
    // by code unit rather than by `localeCompare`, which is wrong for a
    // *committed* artifact: measured,
    // `localeCompare` puts `ä` before `a_b` under `LANG=de_DE.UTF-8` and after
    // `z` under `sv_SE.UTF-8`, so the same app's reference reads in a different
    // order on two machines and `--check` fails on one CI runner and passes on
    // another. Found by review
    const children = [...registry.values()].sort((a, b) => byCodeUnit(a.name, b.name));
    const fallback = registry.default;

    for (const child of children) {
      if (seen.has(child)) {
        continue;
      }
      seen.add(child);

      // before it is imported: a mounted extension is not the app's to record
      if (child[Internal].extension && !options.extensions) {
        continue;
      }

      // a command no token reaches is a command nothing can type: a control
      // character in its name, with no alias that can be typed beside it. (A
      // sibling's alias taking its name was the other shape, and that schema
      // is refused now.) `tokensFor()` answers it, and it is the completion
      // spec's own answer rather than a second one -- an alias that routes
      // somewhere else documented here would be a reference naming a path the
      // parser refuses
      const tokens = tokensFor(cmd, child);
      // and the segment its page is named and titled by is one that can be
      // typed: a name holding a control character reached the file name raw,
      // and titled the page with a command nothing can run. The completion
      // spec's answer again, so the two agree about which paths exist
      const segment = segmentFor(cmd, child, tokens);

      if (tokens.length === 0 || segment === undefined) {
        continue;
      }

      let loaded: InternalCommand;
      try {
        loaded = await loadCommand(child, cmd);
      } catch (error) {
        // a module that declared a feature that is off: the command is not there
        if (error instanceof GatedOffError && error.command === child) {
          continue;
        }
        throw error;
      }
      const here = [...path, segment];

      // pre-order: a command is recorded before what is under it, which is the
      // order a reference reads in
      // what a listing shows is read off `child`, the placeholder the registry
      // holds, for the reason the tokens are: its name string is the one argv
      // routes by
      commands.push(
        commandOf(loaded, here, tokens, listedTokens(cmd, child, tokens), fallback === child, gates)
      );
      await walk(loaded, here);
    }
  }

  await walk(root, []);

  return { commands, program };
}
