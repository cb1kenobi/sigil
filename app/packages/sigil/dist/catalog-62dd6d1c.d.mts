import { L as InternalCommand, W as OptionDataType, it as Schema, nt as ParsedValue } from "./types-72169566.mjs";
/**
 * What the palette needs to know, which is what `parse()` already built.
 *
 * `ParseState` satisfies this, so the state a parse produced -- or the state an
 * error carries -- can be handed straight to `commandCatalog()`. The shape is
 * `HelpTarget`'s plus the environment, for the reason `slotsFor()` records: a
 * required option a variable already answers for is not a question to ask.
 */
interface CatalogTarget {
  /**
   * What the parse matched, which is where the name argv reached each context
   * by comes from. Optional, because a caller may hand over a chain and
   * nothing else; without it a context contributes its own `name`, which is
   * right for every command but one whose module renamed it.
   */
  $?: readonly ParsedValue[];
  /** The command chain, innermost first, ending at the schema's root. */
  contexts: InternalCommand[];
  /** The environment, as the parse read it. */
  env?: Record<string, string | undefined>;
  /** The schema, for the program's name. */
  schema?: Schema;
}
interface CatalogOptions {
  /** The environment, when the target does not carry one. */
  env?: Record<string, string | undefined>;
  /**
   * Whether to list a command that holds other commands and has no `run` of
   * its own. Defaults to `false`.
   *
   * A namespace -- a directory with no `index` module, or a command declared
   * only to hold subcommands -- matches, lists what is under it, and has
   * nothing to run. Selecting one is still a coherent thing to do, because
   * `main()` prints its help, so this is an opt-in rather than a refusal; left
   * off it is noise in a list whose whole job is to be short.
   *
   * What it does **not** leave out is a *leaf* with no `run`, and that is a
   * correction rather than a nicety: `help` is exactly one -- the parser
   * dispatches it by setting `state.help` rather than through a handler -- so a
   * gate written as "has a `run`" left the one command every schema gets for
   * free out of the list. A command is a namespace because it holds others, not
   * because it has no handler.
   *
   * A command whose module has **not** been read is listed either way, since
   * whether it has a `run` is in that module.
   */
  namespaces?: boolean;
}
/**
 * A value the chosen command needs before it can be run.
 *
 * A projection rather than the declaration itself, and the two kinds are one
 * shape on purpose: an argument and a required option differ in how a value
 * reaches argv and in nothing else a prompt cares about, so there is one prompt
 * builder rather than two that have to agree about `choices` and `multiple`.
 * Plain data, so a test can write one.
 */
interface PaletteSlot {
  /** The values it will accept, if the declaration named any. */
  readonly choices?: readonly unknown[];
  /** What it is for, as help prints it. */
  readonly desc?: string;
  /** What a prompt asks under: `<entry>` for an argument, `--port <n>` for an option. */
  readonly label: string;
  /** Whether it takes more than one value. */
  readonly multiple: boolean;
  /** Whether a value has to be given. */
  readonly required: boolean;
  /**
   * The argv spelling a value is attached to, for an option.
   *
   * Absent for an argument, which is positional. Present and dashed for an
   * option -- `--port`, or `-p` where that is the only spelling the registry
   * answers to -- because `slotTokens()` attaches the value with an `=`.
   */
  readonly spelling?: string;
  /**
   * The data type a value is coerced with, which is what a prompt validates
   * against.
   *
   * `OptionDataType` rather than `ArgDataType`, because it is the wider of the
   * two: an option may be a `count` and an argument may not, and one slot shape
   * for both is what keeps there being one prompt builder.
   */
  readonly type: OptionDataType;
}
/** One row of the palette. */
interface PaletteEntry {
  /** The command, as the registry holds it. */
  readonly cmd: InternalCommand;
  /** What it is for. Absent until its module has been loaded, exactly as in help. */
  readonly desc?: string;
  /** The aliases it also answers to, sorted. */
  readonly aliases: readonly string[];
  /**
   * Whether there is a module behind it that nothing has read.
   *
   * `true` for a lazily loaded command and for a route a directory walk found,
   * and `false` for everything else -- including a command declared inline,
   * which has no module to wait for. Such an entry has no description and no
   * subcommands under it in the list, because both live in that module; see
   * `commandCatalog()`.
   *
   * Not `cmd[Internal].loaded`, which is a different question and was the first
   * answer: that flag says whether `loadCommand()` has *finished*, and it starts
   * `false` and is only ever flipped by a dispatch -- so an ordinary inline
   * command that argv never named reads as unloaded, and reading it that way
   * stopped the walk at the first level and listed every namespace as a command
   * that might have a `run`. What a palette has to know is whether anything is
   * still outstanding, which is `loaded` *or* there never was a module.
   */
  readonly deferred: boolean;
  /** What is shown: the argv path, spaced. */
  readonly label: string;
  /** The argv path from the root, which is what running it means. */
  readonly path: readonly string[];
  /**
   * What the query is matched against: the label, then the aliases.
   *
   * Separate from `label` so that an alias hit ranks without being highlighted:
   * `highlightRuns()` ignores an index past the end of what it is given, so a
   * match inside the alias tail simply highlights nothing. The cost is the one
   * `rankBy()` records -- a command with aliases loses a score tie to one
   * without -- which decides nothing but the order of two equally good matches.
   */
  readonly search: string;
  /** The values it needs before it can be run, in the order they are asked for. */
  readonly slots: readonly PaletteSlot[];
}
/**
 * The argv tokens a slot's answers come to.
 *
 * An argument's values are positional and go in as they are. An option's are
 * attached with an `=`, which is the one spelling that is safe for a value
 * beginning with a dash: the parser splits `--name=value` on the first `=` and
 * takes the value exactly as typed, where a value in the *following* token is
 * left alone only when it does not resolve to a declared option. A `multiple`
 * option repeats its spelling, which is how the parser collects repeated uses.
 *
 * @param slot - The slot.
 * @param values - What was answered, in order.
 * @returns The tokens, in order.
 */
declare function slotTokens(slot: PaletteSlot, values: readonly string[]): string[];
/**
 * Every command reachable from where the parse ended up, as a list.
 *
 * Scoped to the context chain, which is what the parser already walks: the
 * innermost command's subtree first, then each ancestor's, ending at the root's.
 * Nearer first is help's own rule for the options it lists under `Global
 * options`, and within one context the commands are sorted by name, by code
 * unit, which is also help's -- for help's reasons, recorded under "Help sorts
 * commands" in `src/help/AGENTS.md`.
 *
 * The path is from the **root**, so an ancestor's command is listed with the path
 * that reaches it. That matters because commands resolve against the innermost
 * context only -- `mycli db build` does not reach the root's `build` -- while
 * running a palette selection is dispatching an argv from the start, where
 * `['build']` does.
 *
 * **Nothing is imported.** A command whose module has not been loaded is listed
 * by name alone with no description and no subcommands under it, which is
 * exactly what help does and is the whole of what the deferral buys: a routed
 * tree of sixty commands costs one `readdir` per level argv named, and a palette
 * that imported every module to fill in a list would spend the saving to draw
 * one frame. Such an entry still **runs**, because `parse()` loads the command
 * when argv names it.
 *
 * A `hidden` command takes its subtree with it. `hidden` means "not listed", and
 * a list that named a hidden command's children would have named the branch
 * anyway -- one `!` prefix hiding a subtree is what somebody writing one means.
 * A hidden command that is itself **in the chain** is the one exception, and it
 * falls out rather than being arranged: a context is in the chain because argv
 * named it, so its subcommands are listed from there. A command you are already
 * running is not hidden from you, and the alternative is an empty palette at the
 * level you are standing on.
 *
 * @param target - The parse state, or anything carrying a context chain.
 * @param opts - What to leave out.
 * @returns The entries, nearest context first.
 */
declare function commandCatalog(target: CatalogTarget, opts?: CatalogOptions): PaletteEntry[];
export { commandCatalog as a, PaletteSlot as i, CatalogTarget as n, slotTokens as o, PaletteEntry as r, CatalogOptions as t };