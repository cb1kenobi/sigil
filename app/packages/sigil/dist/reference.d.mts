/**
 * `@ttylabs/sigil/reference`: an app's command surface, as data.
 *
 * One function and the shapes it answers with. What a *reference* is -- markdown
 * for a reader, sorted JSON for a diff -- is `@ttylabs/cli`'s, for the reason the
 * utility generator records: reading the registries is something only the runtime
 * can do, and printing is toolchain work. So this publishes the walk and nothing
 * about a format, which is also what keeps it off every app's path -- a subpath
 * costs nothing unless something imports it, and nothing in the runtime does.
 */
import { W as OptionDataType, a as ArgDataType, it as Schema } from "./types-72169566.mjs";
/** One positional argument, in the place it is typed. */
interface SurfaceArgument {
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
interface SurfaceOption {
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
interface SurfaceExample {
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
interface SurfaceCommand {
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
interface CommandSurface {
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
export declare function commandSurface(schema: Schema, options?: {
  extensions?: boolean;
  gates?: "all" | "current" | "defaults";
}): Promise<CommandSurface>;
/** The dialect every schema here is written in. */
export declare const JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
/**
 * The subset of JSON Schema this writes.
 *
 * Written out rather than typed as a loose record so that a reader sees every
 * keyword that can appear, and so a keyword nothing here produces is a type
 * error rather than a typo.
 */
interface JsonSchema {
  $schema?: string;
  additionalProperties?: boolean;
  anyOf?: JsonSchema[];
  const?: unknown;
  default?: unknown;
  description?: string;
  enum?: unknown[];
  items?: JsonSchema;
  maximum?: number;
  minItems?: number;
  minimum?: number;
  not?: JsonSchema;
  pattern?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  type?: string;
}
/** What `inputSchema()` and `inputSchemas()` may be told. */
interface InputSchemaOptions {
  /**
   * Whether hidden commands and hidden options are included. Off by default,
   * for the reason help leaves them out: they are reachable, and not offered.
   */
  readonly hidden?: boolean;
  /**
   * Only the command at this argv path and the commands below it, by each
   * segment's canonical name. The command it names is included even when it is
   * hidden, because naming one is asking for it -- the rule `help <command>`
   * already follows. So is the chain of default subcommands below it, which is
   * what naming it runs. `inputSchemas()` alone reads it.
   */
  readonly under?: readonly string[];
}
/**
 * What a command declares about running it, in MCP's own words (SIG-718).
 *
 * MCP's tool annotations rather than sigil's property names, because this is
 * the document a tool definition is built from: an MCP server hands the object
 * over as it is, and every other reader is no worse off for the `Hint`.
 * A hint the command did not declare is absent rather than `false`, because
 * MCP gives an absent one a default of its own -- `destructiveHint` is `true`
 * unless said otherwise -- and writing `false` would be a claim the author
 * never made.
 */
interface ToolAnnotations {
  readonly destructiveHint?: boolean;
  readonly idempotentHint?: boolean;
  readonly readOnlyHint?: boolean;
}
/** One runnable command and what it takes. */
interface CommandInputSchema {
  /**
   * What running it does, where the command declared any of it. Absent where
   * it declared none, so a command that says nothing reads the same as before.
   */
  readonly annotations?: ToolAnnotations;
  /** What it is for, exactly as the declaration resolved it. */
  readonly description?: string;
  /** Its input, as an object schema keyed by `argv` destination. */
  readonly inputSchema: JsonSchema;
  /** The argv path from the root, by each segment's canonical name. */
  readonly path: readonly string[];
}
/** Every command of an app that a path calls, and what each one takes. */
interface InputSchemaDocument {
  /** Each command, in the surface's order. */
  readonly commands: readonly CommandInputSchema[];
  /** What the program is called. */
  readonly program: string;
}
/**
 * A command's input as a JSON Schema object.
 *
 * One property per `argv` destination: every option of the command **and of
 * each command above it**, because options resolve across the whole chain, and
 * the command's own positional arguments -- an ancestor's are never read once a
 * subcommand is dispatched. A nearer declaration of a destination replaces an
 * outer one, as it does in the parse, and an argument replaces an option of the
 * same destination.
 *
 * Left out: a hidden option unless asked for, and the `--format` or `--json` a
 * `format` declaration adds, which picks how a result is presented rather than
 * what the command does and never reaches `argv`.
 *
 * @param surface - The surface the command is part of, for its ancestors.
 * @param command - The command.
 * @param opts - What to include.
 * @returns The schema, with `$schema` naming its dialect.
 */
export declare function inputSchema(surface: CommandSurface, command: SurfaceCommand, opts?: InputSchemaOptions): JsonSchema;
/**
 * Every command of an app that a path calls, and the input each one takes.
 *
 * A command with no handler is left out, since there is nothing to call: a
 * namespace lists what is under it and exits. So is a hidden command, unless
 * asked for. The root is included when the schema itself declares a `run`.
 *
 * A command with a `default` subcommand is left out too, the root among them,
 * because naming it runs the subcommand. In a chain of defaults only the last
 * link has an entry.
 *
 * @param surface - The app's surface, from `commandSurface()`.
 * @param opts - What to include.
 * @returns The document.
 */
export declare function inputSchemas(surface: CommandSurface, opts?: InputSchemaOptions): InputSchemaDocument;
/**
 * Every runnable command's input, as the text of a JSON document.
 *
 * The form to print or commit, written here rather than by each reader so they
 * all write the same bytes: a two-space indent and one trailing newline, the
 * shape of every other JSON file the toolchain writes, and every character
 * `escapeControls()` would escape written as a `\u` escape instead -- a choice
 * or a description may hold one, and this is printed to a terminal.
 *
 * @param surface - The app's surface, from `commandSurface()`.
 * @param opts - What to include.
 * @returns The JSON, ending in exactly one newline.
 */
export declare function inputSchemasJson(surface: CommandSurface, opts?: InputSchemaOptions): string;
/**
 * Two strings in UTF-16 code-unit order, which is `Array.sort()`'s own default
 * said out loud for a sort that has a key.
 *
 * `localeCompare` is the wrong answer for anything a machine reads -- an order
 * that decides which command registers first, or bytes that are generated,
 * committed, compared or snapshot-tested: it reads the process locale, so the
 * same input orders differently on two machines. Measured by the reference,
 * which had it first: `localeCompare` puts `ä` before `a_b` under
 * `LANG=de_DE.UTF-8` and after `z` under `sv_SE.UTF-8`. And no locale agrees
 * with code-unit order about case -- `B` before `a` here, `a` before `B` under
 * every collation -- which is what lets a test tell the two apart without
 * setting one.
 *
 * It is the answer for a list a person reads as well, which is help's command
 * list and the palette's base order: one app's help should not list in two
 * orders on two machines either, and whether a list follows its reader's
 * language is the locale-aware sorting `src/i18n/AGENTS.md` records as out of
 * scope. See "Help sorts commands" in `src/help/AGENTS.md`.
 *
 * One function rather than one per caller, because two spellings of one rule is
 * how they come to disagree: the route walk, the completion spec, the command
 * surface, help and the palette all order the same registries, and each used to
 * say how separately. The toolchain imports this one too, from
 * `@ttylabs/sigil/reference`, rather than keeping a copy: it is the order that
 * subpath's surface is written in, and the toolchain's reference, `sigil add`'s
 * listing and the build report sort with it.
 *
 * @param a - One string.
 * @param b - The other.
 * @returns Negative where `a` comes first, positive where `b` does, `0` where
 *   they are the same string.
 */
export declare function byCodeUnit(a: string, b: string): number;
/**
 * A string as a regular expression that matches exactly it.
 *
 * `RegExp.escape()` is the standard answer and is not there at the Node 22.19
 * floor `engines` names, so this is the stand-in until it is. Every character
 * the pattern grammar gives a meaning to outside a class is escaped -- `\`, `^`,
 * `$`, `.`, `*`, `+`, `?`, `(`, `)`, `[`, `]`, `{`, `}` and `|` -- each with a
 * backslash, which is an identity escape that is legal with and without the `u`
 * and `v` flags. The result is meant for `new RegExp()`, which takes the pattern
 * as a string and so never needs a `/` escaped: that is a delimiter of the
 * literal syntax, not of the grammar.
 *
 * One function rather than one per caller, which is the rule the root
 * `AGENTS.md` writes down for a helper across packages as well as inside one:
 * the pager's literal search and three of `sigil build`'s rolldown filters each
 * spelled the class out separately, and the pager's copy had picked up a `/` the
 * others did not have. The toolchain imports this one from
 * `@ttylabs/sigil/reference`, the subpath `byCodeUnit()` reached it through.
 *
 * Not the debug logger's: a `DEBUG` namespace escapes everything here **but**
 * `*`, because `*` is its wildcard, so that is a different function rather than
 * a copy of this one.
 *
 * @param text - What to match literally.
 * @returns The pattern source.
 */
export declare function escapeRegExp(text: string): string;
export type { CommandInputSchema, CommandSurface, InputSchemaDocument, InputSchemaOptions, JsonSchema, SurfaceArgument, SurfaceCommand, SurfaceExample, SurfaceOption, ToolAnnotations };