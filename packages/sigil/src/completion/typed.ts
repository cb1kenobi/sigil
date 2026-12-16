/**
 * What can be typed at a place in a command line, read off the registries the
 * parser already holds.
 *
 * Two callers ask, and they used to be one: `completionSpec()` walks the whole
 * tree once to print a shell script, and `commandRepl()` walks one line at a
 * time as it is typed (SIG-713). The questions are the same -- which tokens reach
 * a subcommand, which of them a menu lists, what an option's spellings are, what
 * values a slot accepts, and what nobody can type at all -- so the answers are
 * these functions, and neither caller has a copy. What differs is only the walk:
 * the spec imports every module, except a mounted sigil extension's, because it
 * runs once at install time, and the REPL imports only the commands a line names.
 *
 * Nothing here loads a command or reads a file, which is what lets the REPL's
 * facade sit on the components entry without the parser behind it.
 */

import debug from '../debug/index.js';
import { labelNames } from '../parser/command/label.js';
import {
  type CompleteEntry,
  type CompleteSource,
  Internal,
  type InternalArgument,
  type InternalCommand,
  type InternalOption,
} from '../types.js';
import { byCodeUnit } from '../util/by-code-unit.js';
import { descriptionLine } from '../util/description-line.js';
import { errorMessage } from '../util/error-message.js';
import { withoutUnsafe } from '../util/escape-controls.js';

const { log } = debug('sigil:completion');

/** One option, as a shell offers it. */
export interface CompletionOption {
  /** What it is for, on one line. */
  readonly desc?: string;
  /**
   * Whether its values come from a `complete` source, which only the running app
   * can call. A shell script asks the app at the tab for these (SIG-753); what
   * `values` holds is what it offers when the app cannot answer.
   */
  readonly live?: boolean;
  /**
   * The dashed spellings argv reaches it by, long names before short ones.
   *
   * Spellings rather than the name, because that is what gets typed: an option
   * declared `'-p <n>'` is *named* `p` and answers to `-p` and not to `--p`.
   * A negated flag's positive spelling is in here too, since the registry
   * answers to both.
   */
  readonly spellings: readonly string[];
  /** Whether it consumes the next token, which is `!isFlag`. */
  readonly takesValue: boolean;
  /**
   * The values it accepts, when the declaration said: `choices` as written, or
   * the two words a `bool` or a `yesno` takes.
   *
   * Absent where there is nothing to offer, which is both "a value is anything
   * the type will coerce" and "the declaration named a list with nothing
   * typeable in it". One spelling, because every reader asks `?.length` and a
   * `[]` beside an `undefined` would be a distinction nothing observes.
   */
  readonly values?: readonly string[];
}

/**
 * A description as one line, with nothing a terminal would act on in it.
 *
 * Both halves matter and the order does too. Whitespace is collapsed first,
 * because a description is shown on one line in every shell that shows one at
 * all -- zsh's `_describe` takes line-oriented pairs -- and a newline inside a
 * correctly quoted string is still a broken list. Then whatever control
 * characters are left are dropped, which is the rule this repository keeps
 * everywhere: a raw escape sequence in a file something is about to print is a
 * sequence waiting to be executed, and a completion script is printed by the
 * shell on every tab. Format characters go with them (SIG-610), the right-to-left
 * override first: it is not a terminal's to act on but it reverses every line of
 * the script it is in when the script is printed. This is also what reduces a
 * program name, so the name a script registers for is the stripped one in
 * every place it appears.
 *
 * Collapsing is not a substitute for quoting and is not treated as one: a quote
 * or a backtick survives this untouched, and each emitter escapes its own.
 *
 * The line itself is `descriptionLine()`, which the markdown reference prints
 * with too; what this adds is the answer for a description that is not there.
 *
 * @param text - The description, if there is one.
 * @returns One line, or nothing when there is nothing left to say.
 */
export function oneLine(text: unknown): string | undefined {
  if (typeof text !== 'string') {
    return undefined;
  }

  return descriptionLine(text) || undefined;
}

/**
 * The values a declaration says a slot accepts.
 *
 * `choices` as the app wrote them, stringified the way argv would have to spell
 * them -- a choice is compared against the *coerced* value, so what a user types
 * for `choices: [true, false]` on a `yesno` is `yes` and `no` rather than `true`
 * and `false`. Then the two words a flagless `bool` or `yesno` takes, which is
 * a completion list the app declared by declaring a type.
 *
 * `bool` accepts six spellings of true and seven of false, and offering all
 * thirteen is noise: `true`/`false` and `yes`/`no` are the canonical pair for
 * each type, which is what the prompts already draw.
 *
 * @param type - The data type a value is coerced with.
 * @param choices - What the declaration allowed, if anything.
 * @returns The values, or nothing where a value is anything the type will take.
 */
export function valuesFor(type: string, choices: unknown): readonly string[] | undefined {
  // a declared list is the whole answer, and the `return` is the load-bearing
  // half: an empty `choices` is a list the parser refuses *every* value
  // against, so falling through to the type's own two words would offer tokens
  // the parse then rejects -- which is the divergence this whole file is
  // written against. What an unusable list comes to is `undefined` rather than
  // `[]`, which changes no answer and is one spelling for one meaning
  if (Array.isArray(choices)) {
    const values = declaredValues(type, choices);
    return values.length > 0 ? values : undefined;
  }

  if (type === 'bool') {
    return ['true', 'false'];
  }
  if (type === 'yesno') {
    return ['yes', 'no'];
  }
}

/**
 * The line that tells a script the answer is the app's and everything after it is
 * the answer.
 *
 * A script cannot otherwise tell an answer from something else on stdout: a source
 * or a hook that prints, a banner, or an app whose own `completion` command -- or
 * a default command, where there is none -- ran in place of this one and exited 0.
 * What comes **before** the marker is dropped and a stdout without it is no answer
 * at all, so the script offers what it carries.
 */
export const LIVE_MARKER = 'sigil-live-answer';

/**
 * What the query writes: a newline, so that the marker is a line of its own however
 * a source left the one before it, the marker, then one value per line. The answer
 * starts at the **last** marker line in both shells, so what a source printed -- the
 * marker itself included -- is never part of it, and a value that is the marker is
 * left out because it would be read as one.
 *
 * A value with a description is `value<TAB>description` on its line (SIG-782). A tab
 * is the separator because a value can never hold one -- `typeable()` refuses every
 * control character, which is what keeps the value as it is inserted -- and a
 * description is one line already, so the first tab on a line is the only one that
 * means anything and no escaping is needed on either side. A line with no tab is a
 * value alone, which is every line a script written before descriptions reads.
 *
 * @param entries - What the slot takes.
 * @returns The text.
 */
export function liveText(entries: readonly Suggestion[]): string {
  // a value equal to the marker is not written: the script takes the last marker
  // line as the start of the answer, and one in the answer would end it early
  return `\n${LIVE_MARKER}\n${entries
    .filter((entry) => entry.value !== LIVE_MARKER)
    .map((entry) =>
      entry.description === undefined
        ? `${entry.value}\n`
        : `${entry.value}\t${entry.description}\n`
    )
    .join('')}`;
}

/** One value a source suggested, and the line about it if it gave one. */
export interface Suggestion {
  /** One line, with nothing a terminal would act on in it. */
  readonly description?: string;
  /** What is inserted: typeable, and not empty. */
  readonly value: string;
}

/**
 * How long a `complete` source is given, in milliseconds.
 *
 * A completion is asked for while somebody waits on a prompt or a menu, so a
 * source that has not answered in a second is not going to, and the answer to a
 * slow one is the same as to a broken one: nothing of its own. One number for the
 * REPL and the shell scripts alike, since the script's query runs the same
 * function in a process of its own.
 */
export const COMPLETE_TIMEOUT_MS = 1000;

/** A declaration that may carry a source: an option or an argument. */
type Sourced = Pick<InternalOption | InternalArgument, 'choices' | 'complete' | 'type'>;

/**
 * Whether a declaration supplies its values at the time it is asked.
 *
 * @param decl - An option or an argument.
 * @returns Whether it has a `complete` source.
 */
export function hasSource(decl: Pick<Sourced, 'complete'>): boolean {
  return typeof decl.complete === 'function';
}

/** What a source is asked, and for how long it is waited on. */
export interface LiveAsk {
  /** Aborts when the answer is no longer wanted. */
  readonly signal: AbortSignal;
  /** How long to wait, which is {@link COMPLETE_TIMEOUT_MS} unless a caller needs less. */
  readonly timeout?: number;
  /** The value typed so far. */
  readonly typed: string;
  /** The words before the one being completed. */
  readonly words: readonly string[];
}

/**
 * Calls a source, and answers with what it said or with nothing -- never with a
 * throw (SIG-753).
 *
 * A completion is a convenience on a prompt, and a prompt must not break because
 * a lookup did: a source that throws, rejects, takes longer than the timeout, or
 * hands back something that is not a list is a source that offered nothing, and
 * what went wrong is logged under `DEBUG=sigil:completion` for whoever is looking.
 * The same goes for the caller aborting, which is the line having moved on.
 *
 * What a list holds is cleaned the way every other candidate is: only strings,
 * and only those a shell can type (`typeable()`), because a value is inserted
 * into the command line and a cleaned one would be a different token. Repeats go.
 *
 * @param source - The declaration's `complete`.
 * @param ask - What it is handed, and how long it has.
 * @returns The candidates, or `undefined` where the source gave none -- which is
 *   not the same as an empty list, that being a source that says nothing matches.
 */
export async function callSource(
  source: CompleteSource,
  ask: LiveAsk
): Promise<Suggestion[] | undefined> {
  if (ask.signal.aborted) {
    return undefined;
  }

  const control = new AbortController();
  const stop = (): void => control.abort(ask.signal.reason);
  ask.signal.addEventListener('abort', stop, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const answer = await Promise.race([
      // inside a `then` so that a source which throws before it returns is the
      // same rejection as one that rejects after
      Promise.resolve().then(() =>
        source({ signal: control.signal, typed: ask.typed, words: ask.words })
      ),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`took longer than ${ask.timeout ?? COMPLETE_TIMEOUT_MS}ms`)),
          ask.timeout ?? COMPLETE_TIMEOUT_MS
        );
      }),
      new Promise<never>((_, reject) => {
        control.signal.addEventListener('abort', () => reject(new Error('was not waited for')), {
          once: true,
        });
      }),
    ]);

    // a string is iterable, and a source that returned one meant something else
    if (!Array.isArray(answer)) {
      log('A completion source answered with something that is not an array');
      return undefined;
    }

    return suggestions(answer);
  } catch (error) {
    log(`A completion source offered nothing: ${errorMessage(error)}`);
    return undefined;
  } finally {
    clearTimeout(timer);
    ask.signal.removeEventListener('abort', stop);
    // whoever is still holding something for it is told it is not wanted
    control.abort();
  }
}

/**
 * What a source's list comes to: the entries a shell can offer, once each, with the
 * line about each one cleaned (SIG-782).
 *
 * An entry is a string or an object whose `value` is a string, and anything else is
 * dropped, as is a value `typeable()` refuses. A description goes through
 * `oneLine()` like every other one -- whitespace collapsed, nothing a terminal would
 * act on left in it -- which is also what makes it safe on a protocol line. A repeat
 * keeps the first position, and a later entry only fills a description the first one
 * lacked, so listing a value twice does not lose what was said about it.
 *
 * @param list - What the source returned.
 * @returns The suggestions.
 */
function suggestions(list: readonly (CompleteEntry | unknown)[]): Suggestion[] {
  const byValue = new Map<string, Suggestion>();
  for (const entry of list) {
    const value =
      typeof entry === 'string'
        ? entry
        : typeof entry === 'object' && entry !== null && 'value' in entry
          ? entry.value
          : undefined;
    if (typeof value !== 'string' || !typeable(value)) {
      continue;
    }
    const description = oneLine(
      typeof entry === 'object' && entry !== null && 'description' in entry
        ? entry.description
        : undefined
    );
    const seen = byValue.get(value);
    if (seen === undefined) {
      byValue.set(value, description === undefined ? { value } : { description, value });
    } else if (seen.description === undefined && description !== undefined) {
      byValue.set(value, { description, value });
    }
  }
  return [...byValue.values()];
}

/**
 * The values to offer for an option's or an argument's slot, when it may have a
 * source (SIG-753).
 *
 * **A source suggests and `choices` constrains, and they combine so that
 * nothing is offered that the parse then refuses.** With both, what the source
 * says is narrowed to the choices -- it is the ranked, filtered or reordered view
 * of a list that was already the whole of what is valid -- and when it offers
 * nothing, because it threw or was slow, `choices` is what is offered, as it was
 * before there was a source. With a source alone, what it says is offered beside
 * the type's own words (a `bool`'s `true` and `false`), and with neither it is
 * `valuesFor()`'s answer exactly. So a declaration without a source gets what it
 * always got.
 *
 * @param decl - The option or the argument.
 * @param ask - What the source is asked.
 * @returns The values, or nothing where there are none to offer.
 */
export async function valuesAt(
  decl: Sourced,
  ask: LiveAsk
): Promise<readonly Suggestion[] | undefined> {
  const fixed = valuesFor(decl.type, decl.choices)?.map((value): Suggestion => ({ value }));
  const live = hasSource(decl) ? await callSource(decl.complete!, ask) : undefined;

  if (live === undefined) {
    return fixed;
  }
  if (Array.isArray(decl.choices)) {
    const allowed = new Set(declaredValues(decl.type, decl.choices));
    return live.filter((entry) => allowed.has(entry.value));
  }
  return suggestions([...(fixed ?? []), ...live]);
}

/**
 * The tokens a declared `choices` list is reachable by, in the order it was
 * written.
 *
 * The first branch of `valuesFor()`, lifted out because the command surface
 * asks the same question and must not answer it a second way: a `yesno` whose
 * choices are the booleans is reachable only by the words, and a choice holding
 * a control or format character is reachable by nothing. Two readers that each stringified
 * a choice themselves would be two answers to "what can be typed here", which is
 * the one thing a reference and a completion script have to agree about.
 *
 * What it does *not* do is add the two words a bare `bool` or `yesno` takes --
 * that is `valuesFor()`'s own second half and belongs only to a completion
 * menu. A reference records what the declaration said, and the type already says
 * the rest.
 *
 * @param type - The data type a value is coerced with.
 * @param choices - The declared list.
 * @returns The tokens, deduplicated, in declaration order.
 */
export function declaredValues(type: string, choices: readonly unknown[]): string[] {
  return dedupe(choiceTokens(type, choices).filter(typeable));
}

/**
 * Every declared choice as it is spelled, **including the ones no shell can
 * offer** (SIG-643).
 *
 * `declaredValues()` is a question about what can be typed and drops what
 * cannot, which is right for a menu and wrong for a page: a list whose every
 * entry was dropped reads as no list, so a reference printed the hint
 * placeholder and said any value is accepted where the parser enforces the
 * list. The command surface asks this one and shows what it cannot type
 * escaped, so the list a reader sees is the list the parser holds. The
 * stringification is the same function, so the two cannot disagree about what a
 * choice is written as.
 *
 * @param type - The data type a value is coerced with.
 * @param choices - The declared list.
 * @returns The tokens in declaration order, repeats included.
 */
export function choiceTokens(type: string, choices: readonly unknown[]): string[] {
  return choices.map((choice) => tokenFor(choice, type));
}

/**
 * Whether a value is one a shell can offer at all.
 *
 * Dropped rather than cleaned, which is the opposite call from a description
 * and is the right one for the opposite reason: a description is *shown*, so
 * stripping a control character out of it loses nothing a reader wanted, while
 * a value is *inserted into the command line* -- so offering `ab` for a choice
 * of `a<ESC>b` would type a token that is not the value, which is a wrong
 * answer rather than a tidied one. A value holding one was never completable,
 * and leaving it in would put a live escape sequence in a file the shell prints
 * on every tab.
 *
 * Whitespace is deliberately not touched: a value really may contain a space,
 * and every emitter quotes it -- in the script it writes, and for bash in what
 * the script hands readline to insert, since zsh's `_describe` quotes on insert
 * and bash's `COMPREPLY` is inserted as it stands.
 *
 * The class is `escapeControls()`'s -- a control character, but also a format
 * character such as U+202E, U+2028, and U+2029, and the rest of what a terminal
 * draws as nothing or draws reversed (SIG-632) -- asked through `withoutUnsafe()`
 * so it is one pattern rather than a second. A name, an alias, an option's
 * spelling and a choice are each *matched* by what argv gives, so the same
 * answer holds for all of them: a menu that offered the stripped spelling would
 * offer a token that does not reach the command, and a script that printed the
 * raw one would reverse the line it is drawn on. Neither is a completion, so the
 * token is not offered.
 *
 * @param value - The token.
 * @returns Whether to offer it.
 */
export function typeable(value: string): boolean {
  return value !== '' && withoutUnsafe(value) === value;
}

/**
 * One choice, as it has to be typed.
 *
 * A `yesno` coerces `yes` to `true`, so a declaration whose choices are the
 * booleans is reachable only by the words -- offering `true` there is offering a
 * token the parser turns into a value the choice check then refuses. Everything
 * else is `String()`, which is what the value was written as.
 *
 * A `date` or a `json` choice is compared by identity, so no token can ever
 * match one; it is still offered as what it prints, because leaving the list
 * empty would fall back to file completion and that says less.
 *
 * @param choice - The declared value.
 * @param type - The data type.
 * @returns The token.
 */
function tokenFor(choice: unknown, type: string): string {
  if (typeof choice === 'boolean' && type === 'yesno') {
    return choice ? 'yes' : 'no';
  }
  return String(choice);
}

/**
 * Removes repeats, keeping the first of each.
 *
 * @param values - The values.
 * @returns The values, deduplicated in order.
 */
export function dedupe(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/**
 * The spellings one option answers to, long before short.
 *
 * Long first because that is the one worth offering in a list: `--verbose` says
 * what it does and `-v` does not. Both are included, since both resolve -- and
 * so does a negated flag's positive spelling, which `OptionRegistry.add()` puts
 * in `long` alongside the `--no-` one.
 *
 * @param opt - The option.
 * @returns Its spellings.
 */
function spellingsOf(opt: InternalOption): string[] {
  const { long, short } = opt[Internal];
  return dedupe([...long, ...short]);
}

/**
 * Every option typable at a command, nearest declaration first.
 *
 * A `hidden` option is left out, which is the same rule a hidden command
 * follows: `hidden` means "not listed", and a completion menu is a listing. A
 * `parserOwned` one -- `--help`, `--version`, `--quiet`, and `--format` with its
 * `--json` sugar -- is *kept*, which is the opposite call from `slotsFor()` and
 * is right for the opposite reason: what that flag says is that the option's
 * *value* is not the app's business, and `--help` is a thing a user types.
 * Measured on a command that declared `format`: the generated bash script lists
 * `--format` and `--json` beside `--help` and `--quiet`, and names `--format` as
 * one that takes a value.
 *
 * Deduplicated by spelling with the nearer declaration winning, because that is
 * the order the registry lookup resolves in: a command declaring `--mode`
 * shadows the root's for itself, and offering both would offer one description
 * for an option that does something else here.
 *
 * @param chain - The command, then its ancestors, ending at the root.
 * @returns The options, innermost first.
 */
export function optionsOf(chain: readonly InternalCommand[]): CompletionOption[] {
  const options: CompletionOption[] = [];
  const taken = new Set<string>();

  for (const cmd of chain) {
    for (const opt of cmd[Internal].options.values()) {
      if (opt.hidden) {
        continue;
      }

      const spellings = spellingsOf(opt).filter(
        (spelling) => typeable(spelling) && !taken.has(spelling)
      );
      if (spellings.length === 0) {
        continue;
      }
      for (const spelling of spellings) {
        taken.add(spelling);
      }

      const takesValue = !opt[Internal].isFlag;

      options.push({
        desc: oneLine(opt.desc),
        spellings,
        takesValue,
        // only where a value is taken: a flag's `choices` would be a list
        // nothing can be typed into, since `initOption()` refuses `choices`
        // on an option whose format has no value in the first place
        ...(takesValue ? { values: valuesFor(opt.type, opt.choices) } : {}),
        ...(takesValue && hasSource(opt) ? { live: true } : {}),
      });
    }
  }

  return options;
}

/**
 * Every token that reaches one subcommand, the name first.
 *
 * Filtered through `find()` rather than taken as declared, which is the only
 * way to be exact: the registry keys its lookup by name *and* alias and a later
 * registration overwrites an earlier one, so an alias a sibling also answers to
 * belongs to the sibling. A token that does not come back as this command is
 * one that goes somewhere else, and offering it would be offering a token that
 * completes the wrong subtree.
 *
 * Exported because the command surface asks the same question and a second walk
 * of the same registry is how the two come to disagree about which token reaches
 * what -- which for a reference is a documented alias that routes somewhere
 * else.
 *
 * @param parent - The command whose registry holds it.
 * @param child - The subcommand, as the registry holds it.
 * @returns The tokens, the name first and the aliases sorted after it.
 */
export function tokensFor(parent: InternalCommand, child: InternalCommand): string[] {
  const registry = parent[Internal].commands;

  return [child.name, ...[...child[Internal].aliases].sort()].filter(
    (token) => typeable(token) && registry.find(token) === child
  );
}

/**
 * The tokens of `tokensFor()`'s answer a listing shows, which is every one but
 * a spelling only the `alias` property declared.
 *
 * A filter over `tokensFor()` rather than a second walk of the registry, so a
 * listed token is always one that reaches this command; and over the label
 * `labelNames()` reads rather than a test of its own, so the menu, the
 * reference and help draw one line between an alias that is published and one
 * that only answers. Read off the command the *registry* holds, which is where
 * both the tokens and the label came from: a placeholder's name string is the
 * one argv routes by, whatever its module calls itself.
 *
 * A name-string alias a later sibling won was never listed here, because
 * `tokensFor()` already drops it -- help was the one listing that printed it.
 * `labelNames()` now asks the registry the same question for help's sake, so
 * the half of this filter it answers drops it too. That is redundant here and
 * known to be: removing the registry from it fails no test, since `tokensFor()`
 * answers first. What stops the three listings drifting apart is `help listed
 * an alias beside a command it did not run` in
 * `test/parser/regressions.test.ts`, which compares all three.
 *
 * Exported for the command surface, which records both lists: the markdown
 * prints this one, and the snapshot keeps every token, because removing a
 * property alias changes what argv accepts even though no listing showed it.
 *
 * @param parent - The command whose registry holds it.
 * @param child - The subcommand, as the registry holds it.
 * @param tokens - What `tokensFor()` answered for it.
 * @returns The tokens to list, in the order `tokens` holds them.
 */
export function listedTokens(
  parent: InternalCommand,
  child: InternalCommand,
  tokens: readonly string[]
): string[] {
  const published = new Set(labelNames(child, parent[Internal].commands));
  return tokens.filter((token) => published.has(token));
}

/**
 * The segment a command's argv path is written with: its name where a shell
 * can type it, and otherwise a spelling that reaches it.
 *
 * `tokensFor()` keeps a name holding a control or format character out of every list of
 * what can be typed, and a command with nothing left is skipped -- but one that
 * also has a typeable alias, `` `two${ESC}lines, go` ``, keeps `go` and is
 * walked, and its *path* was still built from the name. So the raw `ESC` went
 * into every `case` pattern that command is keyed by, in both scripts, and into
 * the reference's page title and file name. The path is not a list of what can
 * be typed, and it was the one place the name reached unfiltered.
 *
 * The name stays the segment wherever it is typeable, which is every command
 * that is not this one. Otherwise
 * the first listed token, so a reference names the command by a spelling help
 * prints, then any token -- a property alias -- since that still reaches it.
 *
 * A token that is a sibling's **name** is passed over, because that sibling's
 * path is its name, and two commands keyed by one path is two sets of arms
 * under one pattern: whichever comes first answers for both. A schema builds
 * no such token any more -- an alias that is a sibling's name is refused by
 * `CommandRegistry.assertReachable()` -- so this is a backstop for a registry
 * written to through `Map.prototype.set()`, which asks nothing. With nothing
 * else to be keyed by the command is skipped -- missing from the script rather
 * than completing as something else, which is the call `tokensFor()` already
 * makes about a token.
 *
 * Shared with the command surface, because "what path reaches this command"
 * has one answer: a script and a reference that each picked a segment would
 * disagree about which commands exist, and `should reach every command the
 * completion spec reaches` is the differential that says they do not.
 *
 * @param parent - The command whose registry holds it.
 * @param child - The subcommand, as the registry holds it.
 * @param tokens - What `tokensFor()` answered for it.
 * @returns The segment, or nothing where no spelling can key it.
 */
export function segmentFor(
  parent: InternalCommand,
  child: InternalCommand,
  tokens: readonly string[]
): string | undefined {
  if (typeable(child.name)) {
    return child.name;
  }

  const siblings = parent[Internal].commands;
  return [...listedTokens(parent, child, tokens), ...tokens].find((token) => !siblings.has(token));
}

/** A subcommand a menu can offer, and the spellings that reach it. */
export interface OfferedChild {
  /** The subcommand, as its parent's registry holds it. */
  readonly child: InternalCommand;
  /** The tokens a menu lists: `listedTokens()`'s answer. */
  readonly listed: readonly string[];
  /** The spelling its path is keyed by: `segmentFor()`'s answer. */
  readonly segment: string;
  /** Every token that reaches it: `tokensFor()`'s answer. */
  readonly tokens: readonly string[];
}

/**
 * A command's subcommands, in the order a menu lists them.
 *
 * By code unit rather than by `localeCompare`, which reads the process locale: a
 * generated script is bytes somebody installs, diffs and commits, and the same
 * app's must not come out in two orders on two machines -- and a REPL's popup
 * lists in the same order, so the two read alike.
 *
 * @param cmd - The command.
 * @returns What its registry holds, sorted by name.
 */
export function sortedChildren(cmd: InternalCommand): InternalCommand[] {
  return [...cmd[Internal].commands.values()].sort((a, b) => byCodeUnit(a.name, b.name));
}

/**
 * What a menu can offer of one subcommand, or nothing where it offers none.
 *
 * Three ways to offer nothing, asked before any module is imported. A `hidden`
 * command -- a `!` name prefix, a `hidden` in a routed directory's
 * `commands.json`, or one a loaded module set -- because `hidden` means "not
 * listed" and a menu is a listing. A command with **no token at all**, which is
 * a command whose every spelling holds a control or format character or was
 * taken by a sibling: an empty pattern list is a `case` arm reading `) ... ;;`,
 * which is a syntax error in the whole generated script rather than one command
 * missing from it. And a command with no spelling to key its path by, which is
 * `segmentFor()`'s answer.
 *
 * The shell script asks it before importing a module, and asks `hidden` again
 * after, because a module may hide itself; the REPL asks it of whatever its
 * registry holds, which is the loaded command once something has loaded it.
 *
 * @param parent - The command whose registry holds it.
 * @param child - The subcommand.
 * @returns The tokens and the segment, or nothing.
 */
export function offeredChild(
  parent: InternalCommand,
  child: InternalCommand
): OfferedChild | undefined {
  if (child.hidden) {
    return undefined;
  }

  const tokens = tokensFor(parent, child);
  const segment = segmentFor(parent, child, tokens);

  if (tokens.length === 0 || segment === undefined) {
    return undefined;
  }

  return { child, listed: listedTokens(parent, child, tokens), segment, tokens };
}
