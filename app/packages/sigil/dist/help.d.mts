import { t as Element } from "./index-3696d4eb.mjs";
import { n as StyledOptions } from "./index-d5c01816.mjs";
import { F as InternalArgument, L as InternalCommand, it as Schema, pt as OptionRegistry, q as ParseState } from "./types-72169566.mjs";
/**
 * A section of a help screen, with its declarations built.
 *
 * The options come back as a registry rather than as a list, because that is
 * what pairs a negated flag with the option it shares a destination with -- and
 * a contributed section should describe that pairing the same way the command's
 * own options do.
 */
interface BuiltSection {
  args: InternalArgument[];
  options: OptionRegistry;
  title: string;
}
/**
 * A heading, which is a paragraph so that a long one wraps like anything else.
 *
 * The punctuation is the caller's rather than this function's, which is a
 * change `heading()` made for the catalog: it used to append the colon while
 * `hanging()` was handed one, so the two disagreed about whose the punctuation
 * was -- and the colon is not a constant across languages. French wants a
 * narrow space in front of it and Japanese wants the fullwidth one, neither of
 * which is expressible by a caller that cannot reach the character. So the
 * whole heading including its punctuation is one translatable string.
 *
 * @param title - The heading, punctuation included.
 * @returns The heading.
 */
export declare function heading(title: string): Element;
/**
 * What help needs to know, which is what `parse()` already built.
 *
 * `ParseState` satisfies this, so the state a parse produced -- or the state an
 * error carries -- can be handed straight to `renderHelp()`. Nothing else is
 * needed: the context chain is the command being described, its ancestors, and
 * the options it inherits from each of them.
 */
export interface HelpTarget {
  /** The command chain, innermost first, ending at the schema's root. */
  contexts: InternalCommand[];
  /** The schema, for the program's name. */
  schema?: Schema;
}
/**
 * What the help screen takes: the program's name, the width, and the gap, indent and label width
 * of its lists.
 */
export interface HelpOptions extends StyledOptions {
  /** The columns between a label and its description. Defaults to 2. */
  gap?: number;
  /** How far the lists are indented. Defaults to 2. */
  indent?: number;
  /**
   * The widest a label column may get before descriptions start on their own
   * lines. Defaults to 28.
   */
  maxLabel?: number;
  /** The program's name, for the usage line. Defaults to the schema's name. */
  name?: string;
  /**
   * Titled sections to list after the command's own options and before the
   * inherited ones. `resolveHelp()` fills these in from the command's `help`
   * hooks; a caller rendering directly supplies its own or none.
   */
  sections?: BuiltSection[];
  /** The column to wrap at. Defaults to `terminalWidth()`. */
  width?: number;
}
/**
 * Renders the help screen for whichever command the parser ended up in.
 *
 * Context sensitive means the chain, not the schema: `mycli build --help`
 * describes `build` -- its description, its subcommands, its arguments, its own
 * options -- and then the options it inherits from everything above it. That
 * chain is what `parse()` maintains as it walks argv, so help reads it rather
 * than rebuilding it.
 *
 * Nothing marked `hidden` appears, on either a command or an option.
 *
 * A command that has not been loaded yet appears by name alone, because its
 * description and its `hidden` live in a module nothing has read: hiding a lazily
 * loaded command is what the `!` name prefix is for, since the placeholder
 * carries it and the module never sees it. Loading every command module to render
 * one screen is a decision for whatever wires help up, not for the renderer.
 *
 * @param target - The parse state, or anything carrying a context chain.
 * @param opts - Where the columns are and what to write with.
 * @returns The help screen, with no trailing newline.
 */
export declare function renderHelp(target: HelpTarget, opts?: HelpOptions): string;
/**
 * The help screen as an element tree, for anything that wants to lay it out
 * itself rather than take the string.
 *
 * @param target - The parse state, or anything carrying a context chain.
 * @param opts - Where the columns are.
 * @returns The tree.
 */
export declare function helpView(target: HelpTarget, opts?: HelpOptions): Element;
/**
 * The one sentence a `default` command that claims the rest of argv owes its reader.
 *
 * Nothing after the command's name reaches the host, so help and the markdown
 * reference list no host option under it -- but a `default` command is dispatched
 * when argv never named it, and then the host reads its options as it does for any
 * command. One sentence rather than a second list, and **one definition** of
 * the words: help prints it translated and the reference prints it through
 * `inEnglish()` (SIG-1052). Whether to print it is asked separately by each, and a
 * lazily loaded module whose own `default` differs from its placeholder's can make
 * them answer differently -- see "A command that claims the rest of argv" in this
 * directory's AGENTS.md.
 *
 * @returns The sentence.
 */
export declare function defaultPassthroughNote(): string;
/**
 * The spellings a listing shows for an option, short before long.
 *
 * A negated flag answers to the positive spelling as well -- `--no-color` also
 * accepts `--color` -- but printing both on one row reads as two options that
 * mean opposite things. The spelling that is written is the one that does what
 * the description says.
 *
 * Published because the toolchain's markdown reference is a listing too and
 * follows help: it wrote this filter out again over a `SurfaceOption`, and two
 * spellings of which names a row shows is how a page and a screen come to list
 * one option differently. Shaped to take either, an `InternalOption`'s
 * registry sets or a surface's arrays.
 *
 * @param opt - The option's name, whether it is negated, and its spellings.
 * @returns The spellings, short ones first.
 */
export declare function listedSpellings(opt: {
  readonly long: Iterable<string>;
  readonly name: string;
  readonly negate?: boolean;
  readonly short: Iterable<string>;
}): string[];
/**
 * A value as it should read in help. A string is printed as it is rather than
 * quoted -- this is prose, not JSON -- and everything else is written the way it
 * would be typed.
 *
 * Published because the toolchain's markdown reference prints a default too, and
 * said this again while it was private -- a reference may not fail over a default
 * it cannot print any more than help may.
 *
 * @param value - The value.
 * @returns The text.
 */
export declare function formatValue(value: unknown): string;
/**
 * The help screen for a parse, with a command's own help in place of the
 * generated one if it declares any.
 *
 * `Command.help` is either the text to print instead, or something that produces
 * it. A renderer is handed the screen that would have been printed, so one that
 * only wants to add a note does not have to rebuild the rest, and one that
 * returns nothing at all leaves the generated screen alone.
 *
 * @param state - The parse state. Its `help` request says what to describe; a
 * state without one is described as it stands.
 * @param opts - Where the columns are and what to write with.
 * @returns The screen.
 */
export declare function resolveHelp(state: ParseState, opts?: HelpOptions): Promise<string>;
export type { BuiltSection };