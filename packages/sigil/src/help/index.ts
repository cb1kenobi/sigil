import { ansi as defaultAnsi } from '../ansi/index.js';
import {
  box,
  type Element,
  renderToString,
  text as textNode,
  type TextRun,
} from '../element/index.js';
import { __, __n } from '../i18n/index.js';
import { argSpelling } from '../parser/argument/spelling.js';
import type { CommandRegistry } from '../parser/command/command-registry.js';
import { labelNames } from '../parser/command/label.js';
import type { OptionRegistry } from '../parser/option/option-registry.js';
import { type StyledOptions, themedCascade } from '../theme/index.js';
import {
  type CommandExample,
  type HelpRenderer,
  Internal,
  type InternalArgument,
  type InternalCommand,
  type InternalOption,
  type ParseState,
  type Schema,
} from '../types.js';
import { byCodeUnit } from '../util/by-code-unit.js';
import { diagnostic } from '../util/diagnostic.js';
import { escapeControls } from '../util/escape-controls.js';
import { programName } from '../util/program-name.js';
import { topicSeparator } from '../util/topic.js';
import { terminalWidth } from '../wrap/index.js';
import { commandSlotIsOptional } from './command-slot.js';
import { type BuiltSection, byGroup, createSections, withoutTwins } from './sections.js';
import { type Definition, hanging, heading, type ListOptions, section } from './template.js';
import { AsyncLocalStorage } from 'node:async_hooks';

export {
  type Definition,
  definitions,
  hanging,
  heading,
  labelLines,
  type ListOptions,
  section,
} from './template.js';
export { commandSlotIsOptional } from './command-slot.js';
export { type BuiltSection, createSections } from './sections.js';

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
export function renderHelp(target: HelpTarget, opts: HelpOptions = {}): string {
  const width = opts.width ?? terminalWidth();

  return renderToString(helpView(target, opts), {
    cascade: themedCascade(opts),
    colorLevel: opts.colorLevel ?? (opts.ansi ?? defaultAnsi).level,
    width,
  });
}

/**
 * The help screen as an element tree, for anything that wants to lay it out
 * itself rather than take the string.
 *
 * @param target - The parse state, or anything carrying a context chain.
 * @param opts - Where the columns are.
 * @returns The tree.
 */
export function helpView(target: HelpTarget, opts: HelpOptions = {}): Element {
  const contexts = target?.contexts;

  if (!Array.isArray(contexts) || contexts.length === 0) {
    throw new TypeError('Expected a context chain to render help for');
  }

  const width = opts.width ?? terminalWidth();
  const list: ListOptions = {
    gap: opts.gap ?? 2,
    indent: opts.indent ?? 2,
    maxLabel: opts.maxLabel ?? 28,
    width,
  };

  // the visible options of each contributed section, read once: both the usage
  // line and the sections themselves need to know what is actually in them
  const contributed = (opts.sections ?? []).map((section_) => ({
    args: section_.args,
    options: optionsOf(section_.options),
    title: section_.title,
  }));
  const cmd = contexts[0]!;
  const internal = cmd[Internal];
  // by code unit rather than by `localeCompare`, which reads the process
  // locale, so one app's help listed in a different order on a machine set to
  // another language. See "Help sorts commands" in AGENTS.md, which also says
  // why this is not the 4 ms it looks like
  const commands = shown(internal.commands.values()).sort((a, b) => byCodeUnit(a.name, b.name));
  const options = optionsOf(internal.options);
  const { groups, ungrouped } = byGroup(options);

  // an option the command declares itself shadows the one above it -- the parser
  // resolves options across the chain innermost first -- so listing the outer one
  // under "Global options" would describe something that cannot be reached from
  // here.
  //
  // Shadowing is by spelling and not by name, because a spelling is what gets
  // typed: a command declaring a short-only `-x` does not shadow a root `--x`,
  // and `mycli build --x` still reaches the root's. An outer option is left out
  // only when every one of its spellings has been claimed by a nearer one.
  //
  // Every option claims, including a hidden one. Being hidden is about whether
  // help lists it, not about whether it resolves -- a command with a hidden
  // `--mode` is still the `--mode` that `mycli build --mode` reaches, so listing
  // the root's under "Global options" would describe the wrong one.
  const claimed = new Set([...internal.options.values()].flatMap(resolvable));
  const reachable: InternalOption[] = [];
  for (const ctx of contexts.slice(1)) {
    for (const opt of ctx[Internal].options.values()) {
      const spellings = resolvable(opt);
      if (!spellings.every((spelling) => claimed.has(spelling))) {
        reachable.push(opt);
      }
      for (const spelling of spellings) {
        claimed.add(spelling);
      }
    }
  }
  // none for a command that claims the rest of argv: everything after its name is
  // handed to it untouched (SIG-991), so no option of a command above it can be
  // given there, and listing one -- or promising `[options]` in the usage line --
  // would offer what the parser will not read. Completion makes the same call
  const inherited = cmd.passthrough === true ? [] : withoutTwins(shown(reachable));
  // the one case where the dropped block is still true of something: a `default` command
  // is dispatched when argv never named it, so the options above it are read there as
  // they are for any command. Unconditional, because the root always has `--help` to
  // read -- asking whether any option is listed would be a question the markdown page
  // cannot answer the same way (SIG-1052)
  const unnamed = cmd.passthrough === true && cmd.default === true;
  const args = internal.args;
  // the names help may print, less the one the usage line already names -- and
  // a name that is nothing but an alias, `'@b'`, is that one. Asked of the
  // parent's registry, which is what says whether a name still runs this
  // command; the root has no parent and no aliases block either
  const parent = contexts[1];
  const aliases =
    parent === undefined
      ? []
      : labelNames(cmd, parent[Internal].commands).filter((alias) => alias !== cmd.name);

  const blocks: Element[] = [
    usageLine({
      args,
      commands: commands.length > 0,
      // a `[command]` when something answers without one: a default child, or this
      // command's own `run` -- which is the schema's, for the root (SIG-1108)
      optional: commandSlotIsOptional({
        defaultChild: internal.commands.default !== undefined,
        runnable: typeof cmd.run === 'function',
      }),
      name: usageName(target, opts),
      // a contributed section counts, but only when it has options in it: one
      // that contributes arguments alone is not a reason to promise options
      options: usageTakesOptions({
        contributed: contributed.some((section_) => section_.options.length > 0),
        inherited: inherited.length > 0,
        own: options.length > 0,
        passthrough: cmd.passthrough === true,
      }),
      path: contexts
        .slice(0, -1)
        .reverse()
        .map((ctx) => ctx.name),
      separator: topicSeparator(target.schema),
      width,
    }),
  ];

  if (cmd.desc?.trim()) {
    // a `text`, so that a description written over two lines stays two lines
    blocks.push(textNode(cmd.desc));
  }

  // the root context is the schema, and its aliases are nobody's business: what
  // would be aliased is the program, and the program is not what it declares
  if (aliases.length > 0 && contexts.length > 1) {
    blocks.push(hanging(__n(aliases.length, 'Alias:', 'Aliases:'), [aliases.join(', ')], width));
  }

  if (commands.length > 0) {
    blocks.push(
      section(
        __`Commands:`,
        commands.map((child) => commandRow(child, internal.commands)),
        list
      )
    );
  }

  if (args.length > 0) {
    blocks.push(section(__`Arguments:`, args.map(argRow), list));
  }

  if (ungrouped.length > 0) {
    blocks.push(section(__`Options:`, ungrouped.map(optionRow), list));
  }

  // the command's own groups, then the sections its hooks contributed: both are
  // the command's, and both come before what it inherited
  for (const group of groups) {
    blocks.push(section(__`${group.title} options:`, group.options.map(optionRow), list));
  }

  for (const section_ of contributed) {
    blocks.push(...contributedBlocks(section_, list));
  }

  if (inherited.length > 0) {
    blocks.push(section(__`Global options:`, inherited.map(optionRow), list));
  }

  if (unnamed) {
    blocks.push(textNode(defaultPassthroughNote()));
  }

  const examples = exampleList(cmd.examples);
  if (examples.length > 0) {
    blocks.push(exampleSection(examples, list));
  }

  // one blank line between blocks, which is what `row-gap` is: the joining that
  // used to be `.join('\n\n')` over strings
  return box({ class: 'sigil-help', 'flex-direction': 'column', 'row-gap': 1 }, ...blocks);
}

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
export function defaultPassthroughNote(): string {
  return __`The options of the commands above it still apply when it runs without being named.`;
}

/**
 * Whether a usage line says `[options]`.
 *
 * A command's own options always do. What it inherits, and what a `help` hook
 * contributes, do not under a command that claims the rest of argv: nothing after
 * its name is read as an option of the app's, so the line would promise what the
 * parser will not read (SIG-1003, SIG-1054). **One definition** of that rule,
 * because help and the markdown reference each decided it and a hook section was
 * the part they decided differently. The reference has no hook to ask, so it
 * passes `contributed: false`.
 *
 * @param parts - What the command could put on the line.
 * @param parts.contributed - Whether a `help` hook section has an option in it.
 * @param parts.inherited - Whether an ancestor declares an option a reader can see.
 * @param parts.own - Whether the command declares a visible option itself.
 * @param parts.passthrough - Whether the command claims the rest of argv.
 * @returns Whether to print `[options]`.
 */
export function usageTakesOptions(parts: {
  contributed: boolean;
  inherited: boolean;
  own: boolean;
  passthrough: boolean;
}): boolean {
  return parts.own || (!parts.passthrough && (parts.inherited || parts.contributed));
}

/**
 * The registry entries help shows, in registration order.
 *
 * @param values - The registry's values.
 * @returns Everything not marked `hidden`.
 */
function shown<T extends { hidden?: boolean }>(values: Iterable<T>): T[] {
  return [...values].filter((item) => !item.hidden);
}

/**
 * The options of one registry, in the order they were declared.
 *
 * Declaration order is kept rather than sorted, because an option list is
 * usually grouped on purpose -- the interesting ones first -- and the registry
 * adds them in the order the schema wrote them.
 *
 * A negated flag paired with a valued option is left out: the two share a
 * destination and the valued one owns the row, so `--no-cheese` is printed
 * beside `--cheese [type]` rather than on a line of its own saying nothing.
 *
 * @param registry - The registry to read.
 * @returns The options to show.
 */
function optionsOf(registry: OptionRegistry): InternalOption[] {
  return withoutTwins(shown(registry.values()));
}

/**
 * The blocks one contributed section makes: its arguments, then its options.
 *
 * A section with nothing visible in it makes none, so a hook that contributed an
 * empty one -- a platform with no options of its own -- does not leave a heading
 * with nothing under it.
 *
 * @param section_ - The section.
 * @param list - Where the columns are.
 * @returns The blocks.
 */
function contributedBlocks(
  section_: { args: InternalArgument[]; options: InternalOption[]; title: string },
  list: ListOptions
): Element[] {
  const blocks: Element[] = [];
  const { args, options } = section_;

  if (args.length > 0) {
    blocks.push(section(__`${section_.title} arguments:`, args.map(argRow), list));
  }

  if (options.length > 0) {
    blocks.push(section(__`${section_.title} options:`, options.map(optionRow), list));
  }

  return blocks;
}

/**
 * The program's name, for the usage line: what the caller asked for, else the
 * one `programName()` gives every reader that prints it.
 *
 * @param target - The help target.
 * @param opts - The help options.
 * @returns The name to print.
 */
function usageName(target: HelpTarget, opts: HelpOptions): string {
  return opts.name ?? programName(target.schema?.name);
}

interface UsageParts {
  args: InternalArgument[];
  /** The column to wrap at. */
  width: number;
  commands: boolean;
  name: string;
  optional: boolean;
  options: boolean;
  path: string[];
  /** What a command path is spelled with. */
  separator: string;
}

/**
 * The usage line: what to type, in the order it is typed.
 *
 * The command path is the context chain reversed, so a subcommand three deep
 * shows all three. A `[command]` is optional rather than required when one of
 * the subcommands is the default or the command has a `run` of its own, because
 * then leaving it out runs that instead of being an error.
 *
 * A line long enough to wrap hangs under the label rather than under the left
 * margin, so the continuation reads as part of the same line -- which is what a
 * flex row of a label and a paragraph is, with no hanging-indent option anywhere.
 *
 * @param parts - What the line is made of.
 * @returns The usage line.
 */
function usageLine(parts: UsageParts): Element {
  // the path is joined with the schema's separator and the program's name is
  // not, because the name is not part of the path: `mycli db:migrate` is what
  // oclif's own usage lines read like, and a CLI configured for colons whose
  // usage line prints spaces is telling the reader to type something other
  // than what it chose. With the default separator this is the join it always
  // was
  const line = parts.path.length
    ? [`${parts.name} ${parts.path.join(parts.separator)}`]
    : [parts.name];

  if (parts.options) {
    // metasyntax rather than an option name: nobody types the word, so unlike
    // the `<entry>` beside it there is nothing here that has to stay English
    line.push(__`[options]`);
  }

  if (parts.commands) {
    line.push(parts.optional ? __`[command]` : __`<command>`);
  }

  for (const arg of parts.args) {
    line.push(argSpelling(arg));
  }

  return hanging(__`Usage:`, [line.join(' ')], parts.width);
}

/**
 * A command's row. Aliases share the row rather than taking one of their own,
 * because they are the same command -- and only the aliases that still run it,
 * since a sibling declared later may have taken one.
 *
 * @param cmd - The command.
 * @param registry - The registry holding it.
 * @returns The row.
 */
function commandRow(cmd: InternalCommand, registry: CommandRegistry): Definition {
  return { desc: cmd.desc ? [cmd.desc] : undefined, label: labelNames(cmd, registry).join(', ') };
}

/**
 * An argument's row.
 *
 * @param arg - The argument.
 * @returns The row.
 */
function argRow(arg: InternalArgument): Definition {
  return {
    desc: describe(arg.desc, arg.choices, arg.default),
    label: argSpelling(arg),
  };
}

/**
 * An option's row.
 *
 * The spellings come out shortest first, as `-w, --watch`, which is what lines
 * the long names up. A negated twin shares the row with the option it shares a
 * destination with, because one of them is the other one's off switch.
 *
 * @param opt - The option.
 * @returns The row.
 */
function optionRow(opt: InternalOption): Definition {
  const internal = opt[Internal];
  let label = spellingsOf(opt).join(', ');

  // the hint belongs to the option that takes the value, so it goes before the
  // negated twin rather than after it: `--cheese [type], --no-cheese`, because
  // it is not `--no-cheese` that takes a type
  if (!internal.isFlag && opt.hint) {
    label += opt.required ? ` <${opt.hint}>` : ` [${opt.hint}]`;
  }

  if (internal.negatedTwin && !internal.negatedTwin.hidden) {
    label += `, ${spellingsOf(internal.negatedTwin).join(', ')}`;
  }

  // a default the parser supplied is not worth printing: every flag has one, and
  // "(default: false)" on each of them is noise rather than information
  const dflt = internal.impliedDefault ? undefined : opt.default;

  return { desc: describe(opt.desc, opt.choices, dflt), label };
}

/**
 * Every spelling an option answers to, which is what shadowing is decided on.
 *
 * Unlike the spellings help prints, this includes the positive form a negated
 * flag also accepts: it does not belong on the row, but it does get typed, so a
 * nearer option claiming it does shadow it.
 *
 * @param opt - The option.
 * @returns The spellings.
 */
function resolvable(opt: InternalOption): string[] {
  const internal = opt[Internal];
  const twin = internal.negatedTwin;
  return [
    ...internal.short,
    ...internal.long,
    ...(twin ? [...twin[Internal].short, ...twin[Internal].long] : []),
  ];
}

/**
 * How an option is spelled, shortest first.
 *
 * @param opt - The option.
 * @returns The spellings.
 */
function spellingsOf(opt: InternalOption): string[] {
  const { long, short } = opt[Internal];
  return listedSpellings({ long, name: opt.name, negate: opt.negate, short });
}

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
export function listedSpellings(opt: {
  readonly long: Iterable<string>;
  readonly name: string;
  readonly negate?: boolean;
  readonly short: Iterable<string>;
}): string[] {
  const positive = `--${opt.name}`;
  const long = [...opt.long].filter((name) => !(opt.negate && name === positive));
  return [...opt.short, ...long];
}

/**
 * A description with whatever else is worth knowing after it.
 *
 * Runs rather than one string, because the parentheticals are dim -- they are
 * there to be skipped over until they are wanted -- and a string carrying its
 * own escape sequences has nowhere to put them on a cell grid. A paragraph wraps
 * the runs as one block of prose, so the dim part still sits on the same line as
 * the description when it fits.
 *
 * @param desc - The description, if there is one.
 * @param choices - The accepted values, if they are constrained.
 * @param dflt - The default, if there is one worth printing.
 * @returns The runs.
 */
function describe(
  desc: string | undefined,
  choices: readonly unknown[] | undefined,
  dflt: unknown
): TextRun[] {
  const parts: TextRun[] = desc ? [{ text: desc }] : [];

  if (Array.isArray(choices) && choices.length > 0) {
    parts.push({
      class: 'sigil-help-note sigil-muted',
      text: __`(choices: ${choices.map(formatValue).join(', ')})`,
    });
  }

  if (dflt !== undefined) {
    parts.push({ class: 'sigil-help-note sigil-muted', text: __`(default: ${formatValue(dflt)})` });
  }

  return parts;
}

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
export function formatValue(value: unknown): string {
  if (typeof value === 'string') {
    // a string is printed as it is -- this is prose, not JSON -- unless printing
    // it as it is would show nothing, or would not show where it begins and
    // ends
    return value === value.trim() && value !== '' ? value : JSON.stringify(value);
  }

  try {
    // a default can be anything a schema put there, and a circular object or a
    // BigInt makes `JSON.stringify` throw. Nothing in help is worth failing the
    // whole screen over, so what cannot be written as JSON is written as itself.
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * The examples a command declares, however it declared them.
 *
 * @param examples - One example, several, or none.
 * @returns The examples worth printing.
 */
function exampleList(examples: CommandExample | CommandExample[] | undefined): CommandExample[] {
  if (!examples) {
    return [];
  }

  return (Array.isArray(examples) ? examples : [examples]).filter(
    (example) => example && typeof example === 'object' && example.text
  );
}

/**
 * The examples section.
 *
 * A label and a command line do not belong in two columns. The command is the
 * part worth reading and the part that gets copied, so squeezing it into the
 * right half of the screen is how it ends up wrapped for no reason. The label
 * takes a line and the command is indented under it.
 *
 * @param examples - The examples.
 * @param list - Where the columns are.
 * @returns The block.
 */
function exampleSection(examples: CommandExample[], list: ListOptions): Element {
  // a blank line between two examples and none inside one, which is what a
  // `row-gap` over a box per example says; appended one at a time rather than
  // spread into `box()` (SIG-417)
  const shown = box({ 'flex-direction': 'column', 'row-gap': 1 });
  for (const example of examples) {
    shown.append(
      box(
        { 'flex-direction': 'column' },
        ...(example.label ? [verbatim(example.label, list.indent)] : []),
        // a `text` rather than a paragraph, because a command line is what
        // somebody copies: a paragraph is words with one space between them,
        // and the two spaces lining up a flag in an example are the author's
        verbatim(example.text, list.indent * (example.label ? 2 : 1))
      )
    );
  }

  return box({ 'flex-direction': 'column' }, heading(__`Examples:`), shown);
}

/**
 * Text kept as it was written, wrapped at the width and indented.
 *
 * @param content - The text.
 * @param indent - How far to indent every line.
 * @returns The block.
 */
function verbatim(content: string, indent: number): Element {
  return textNode(content, { 'padding-left': indent });
}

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
export async function resolveHelp(state: ParseState, opts: HelpOptions = {}): Promise<string> {
  const target: HelpTarget = state.help
    ? { contexts: state.help.contexts, schema: state.schema }
    : state;
  const cmd = target.contexts[0]!;
  const custom = cmd.help as string | HelpRenderer | undefined;

  // a string replaces the screen outright, so there is no screen to build and no
  // hook to fire: a command that writes its own help should not be able to fail
  // on the way to not using the generated one
  if (typeof custom === 'string') {
    return custom;
  }

  const generated = renderHelp(target, {
    ...opts,
    sections: opts.sections ?? (await contributedSections(cmd, state)),
  });
  if (typeof custom === 'function') {
    const replacement = await custom({ cmd, generated, state });
    return typeof replacement === 'string' ? replacement : generated;
  }

  return generated;
}

/**
 * The sections a command's `help` hooks contribute.
 *
 * Only the command being described is asked. An ancestor's sections would appear
 * under a command that has nothing to do with them, and a command that wants to
 * describe something about its subcommands can say so in its own screen.
 *
 * @param cmd - The command being described.
 * @param state - The parse state, handed to the hook.
 * @returns The sections, or `undefined` when there is no hook.
 */
async function contributedSections(
  cmd: InternalCommand,
  state: ParseState
): Promise<BuiltSection[] | undefined> {
  const hook = cmd.hooks?.help;

  if (typeof hook !== 'function') {
    return undefined;
  }

  // a hook is handed the state, which is everything `resolveHelp()` needs, so
  // calling it from inside one is an easy mistake to make and a stack overflow is
  // a poor way to find out. What a hook wanting the generated screen is looking
  // for is `Command.help`, which is handed it.
  if (isRendering(cmd)) {
    throw diagnostic(
      Error,
      'SIGIL_HELP_HOOK_RECURSION',
      `A help hook for "${escapeControls(cmd.name)}" asked for the help it is contributing to; use Command.help to read the generated screen`
    );
  }

  const internal = cmd[Internal];
  const sections = createSections();
  const frame: HookFrame = { cmd, live: true, parent: rendering.getStore() };

  try {
    await rendering.run(frame, () =>
      hook({
        args: internal.args,
        cmd,
        commands: internal.commands,
        options: internal.options,
        sections,
        state,
      })
    );
  } finally {
    frame.live = false;
  }

  return sections.list;
}

/**
 * One `help` hook that is running, and the one it was started inside of.
 *
 * The guard is per call (SIG-915). It used to be a `WeakSet` of commands, which
 * answers "is a hook for this command running anywhere" -- so while an async hook
 * waited, a second, unrelated render of the same command was refused as recursion
 * and the error blamed a hook that had done nothing. Recursion is a hook asking
 * for the render it is part of, and that is a question about the async context the
 * ask is made from, which a command cannot answer.
 */
interface HookFrame {
  cmd: InternalCommand;
  /** Whether the hook has not yet settled; a frame outlives it in a context that was captured. */
  live: boolean;
  parent: HookFrame | undefined;
}

/**
 * The `help` hook the running code was called from, if any. An
 * `AsyncLocalStorage` rather than a module variable, so that a render started
 * outside the hook while it is awaiting sees nothing, and one started from inside
 * it -- after an `await`, from a timer or a listener the hook made -- sees it.
 */
const rendering = new AsyncLocalStorage<HookFrame>();

/**
 * Whether a `help` hook for the command is running in the context asking, which
 * is a hook asking for the help it is contributing to rather than filling the
 * stack. Across commands too: a hook that renders another command whose hook
 * renders the first is the same loop.
 *
 * @param cmd - The command about to have its hook called.
 * @returns `true` when one of its hooks is an ancestor of this call.
 */
function isRendering(cmd: InternalCommand): boolean {
  for (let f = rendering.getStore(); f; f = f.parent) {
    if (f.live && f.cmd === cmd) {
      return true;
    }
  }
  return false;
}
