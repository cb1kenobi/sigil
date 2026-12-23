/**
 * The command tree, read as the data a shell needs to complete it.
 *
 * Everything here is something the app already told the parser: the names and
 * aliases a command answers to, what each one is for, `hidden`, every option's
 * spellings, and the `choices` a value is checked against. There is nothing new
 * to declare and nothing to extract from source -- which is the whole reason a
 * framework that owns an argument parser can have completion cheaply, and is
 * the same claim `commandCatalog()` rests on one layer along.
 *
 * ## Why this is not `commandCatalog()`
 *
 * It is the same registries read for a different question, and the two
 * questions really are different. A catalog answers *what can be selected and
 * run*, so a namespace is noise and a command's **required** options are the
 * values it needs; completion answers *what can be typed*, so every path
 * segment counts -- you have to type `db` to get to `db migrate` -- and every
 * option is a candidate whether it is required or not. `should offer every
 * command the catalog lists` is the differential that keeps the two from
 * drifting about the thing they do agree on.
 *
 * ## It loads every module, and that is the one place that is right
 *
 * A command's description and `hidden` live inside its module, and its options
 * live *only* there -- `sigil build` lifts the first two and nothing lifts the
 * third. So a completion script for a routed or a bundled app cannot know what
 * `db migrate` accepts without importing `db/migrate.js`. Generating one is
 * exactly the moment to pay for that: it is a one-off a user runs when they
 * install completion, not a per-keypress cost, and reading everything is what a
 * compiler does -- which is the argument `tree.ts` already makes for the build's
 * own walk.
 *
 * What it costs is written down rather than hedged: a command module is allowed
 * to do things at top level -- read a config file, open a connection, exit --
 * and this imports all of them. An app whose modules do that will do it once
 * here, and a module that throws takes the script with it rather than leaving a
 * gap nobody is told about. A completion script is installed once and forgotten,
 * so a silently incomplete one is the failure that lasts.
 *
 * ## ...except a sigil extension, which is listed and not imported (SIG-1002)
 *
 * An extension is whatever happens to be installed, and the rule for it is that it
 * can only ever be absent. Importing one here would bake what it declares into a
 * script and would let a broken one take the script with it. So a mounted sigil
 * extension is listed by name and description, both of which are known from the
 * declaration and the manifest -- and are still written into the script, which is
 * regenerated after one is installed or removed -- and nothing under it is read.
 * What is under it is the app's to say at the tab (SIG-1026): the entry is marked
 * `extension`, and the script asks the app for every word at it and below it.
 * A node or executable extension has no module to import and is walked like any
 * other command; it has no schema to read, so it offers nothing below its name.
 */

import { GatedOffError, loadCommand } from '../parser/command/load-command.js';
import { Internal, type InternalCommand, type Schema } from '../types.js';
import { byCodeUnit } from '../util/by-code-unit.js';
import { escapeControls } from '../util/escape-controls.js';
import { registerable } from './install.js';
import {
  type CompletionOption,
  dedupe,
  hasSource,
  offeredChild,
  oneLine,
  optionsOf,
  sortedChildren,
  valuesFor,
} from './typed.js';

// what this module exported before the "what can be typed here" half moved to
// `./typed.js`, so that every reader of it reads it from the same place it did
export {
  choiceTokens,
  type CompletionOption,
  declaredValues,
  listedTokens,
  oneLine,
  segmentFor,
  tokensFor,
} from './typed.js';

/** Where the tree is, which is what a parse already produced. */
export interface CompletionTarget {
  /**
   * The command chain, innermost first, ending at the schema's root. Only the
   * root is read: a completion script describes the whole program rather than
   * wherever the invocation that asked for it happened to end up.
   */
  contexts: InternalCommand[];
  /** The schema, for the program's name. */
  schema?: Schema;
}

/** One command, as a shell completes at it. */
export interface CompletionCommand {
  /**
   * Whether any positional argument here has a `complete` source (SIG-753).
   *
   * One flag for the command rather than one per position, for the reason
   * `argValues` is a union: which positional the cursor is at is what the app
   * works out when it is asked, and the script only needs to know that asking is
   * worth a process. A command's default subcommand's arguments count, as they do
   * for `argValues`.
   */
  readonly argLive: boolean;
  /**
   * Every value this command's positional arguments accept, in declaration
   * order and deduplicated.
   *
   * The union rather than one list per position, which is a deliberate
   * looseness: knowing *which* positional the cursor is at means counting the
   * non-option words after the command path and knowing which of them were
   * consumed as option values, and getting that wrong offers the wrong list.
   * The union over-offers for a command whose two arguments have different
   * choices and is right for every command with one, which is almost all of
   * them.
   */
  readonly argValues: readonly string[];
  /**
   * Whether this is a mounted sigil extension, which the script asks the app about
   * at the tab for every word at it and below it (SIG-1026).
   *
   * Absent for every other command, so a spec with no extension in it is what it
   * was. The entry is a leaf in the spec -- nothing under it is read here, for the
   * reason the module comment gives -- and `options` are the host's own, which
   * still resolve inside it.
   */
  readonly extension?: true;
  /**
   * Every option reachable here: its own first, then each ancestor's outward.
   *
   * Options resolve across the whole context chain, so an ancestor's are
   * typable here and have to be offered. A nearer declaration of the same
   * spelling shadows an outer one, which is the order the registry lookup
   * already resolves in.
   */
  readonly options: readonly CompletionOption[];
  /**
   * The argv path from the root, empty for the root itself.
   *
   * Every emitter keys its arms on this joined by a space, which is the same
   * spelling `PaletteEntry.label` already uses -- and which a command whose own
   * *name* holds a space makes ambiguous: a root `my cmd` and a `cmd` under a
   * `my` join to the one key. A name like that comes only from a file called
   * `my cmd.js` and is already something a user has to quote to type at all, so
   * it is written down rather than worked around; there is no separator a route
   * name cannot contain.
   */
  readonly path: readonly string[];
  /** The direct subcommands, by the name argv reaches each one by. */
  readonly subcommands: readonly CompletionSubcommand[];
}

/** One subcommand, as a shell offers it. */
export interface CompletionSubcommand {
  /** What it is for, on one line. */
  readonly desc?: string;
  /**
   * The tokens a menu offers: `tokens` less any that only the `alias`
   * property declared, in the same order.
   *
   * A name-string alias is offered beside the name -- `'remove, rm'` puts `rm`
   * in help, so it is published and belongs in the menu, and a `remove` aliased
   * that way is unreachable by prefix without it. A property alias is not,
   * because it is the one spelling of an alias that answers without being
   * listed, and a completion menu is a listing: the same statement `hidden`
   * makes about a whole command, made about one spelling. Which names are
   * published is `labelNames()`'s answer, the one help reads, so the menu and
   * the help screen cannot disagree about it.
   *
   * Empty where every token that still reaches the command is a property
   * alias, which is a command whose name no shell can type: it is still in
   * `tokens`, so typing the alias still completes its subtree.
   */
  readonly listed: readonly string[];
  /**
   * The segment its path is keyed by, which is the name its *registry* is
   * keyed by rather than whatever its module calls itself.
   *
   * The two part company for a `{ path }` or `{ load }` whose module declares
   * a different `name`: only the placeholder's name routes, so offering the
   * module's would be offering a token the parser refuses. That is
   * `matchedName()`'s lesson in the catalog, met from the other side -- here
   * the loaded command is read for its description and its options and never
   * for its name.
   *
   * Not the name where that holds a control or format character, which no shell can
   * type: then it is a spelling that reaches the command. See `segmentFor()`.
   */
  readonly name: string;
  /**
   * Every token that reaches it, the name first, then the aliases it answers
   * to -- asked of the registry rather than read off the command.
   *
   * Every alias, a property alias included, because this is what a typed word
   * is *resolved* against rather than what is offered: `mycli rm <TAB>` on a
   * `remove` aliased `rm` has to resolve to `remove`'s subtree or the rest of
   * the line completes against the wrong command, whether or not `rm` is ever
   * listed. What a menu offers is `listed`.
   *
   * Asked of the registry, because `find()` is what decides which command a
   * token reaches: an alias two siblings share resolves to the later one, so
   * offering it for the earlier would offer a token that goes somewhere else.
   * Only an alias that is a sibling's *name* is refused, so the only exact
   * answer is the registry's own.
   */
  readonly tokens: readonly string[];
}

/** Everything a script needs. */
export interface CompletionSpec {
  /** Every command, the root first, parents before children. */
  readonly commands: readonly CompletionCommand[];
  /** The executable the script registers itself for. */
  readonly program: string;
}

/**
 * The program a completion is for, from a schema's `name`.
 *
 * One function because the two readers of that name disagreed about what it
 * *is* rather than about what is allowed. `registerable()` was already shared,
 * and `completionSpec()` asked it of `oneLine(name)` while the installer asked
 * it of the raw string -- so the predicate agreed and the subject did not, and
 * the two halves of one command answered differently about one app:
 *
 * - `name: 'my<ESC>cli'`. The printer strips the control character and writes a
 *   header naming `mycli`; the installer's path was `_my<ESC>cli` and its
 *   marker was built from the raw name. Measured: the first install wrote, and
 *   then every re-run read its own file as `foreign` -- so it asked before
 *   replacing the script it had just written, and `--uninstall` **refused to
 *   remove it at all**. An installed completion nothing could maintain or take
 *   back out.
 * - `name: ' mycli '`. The printer trims and serves it; the install path threw,
 *   because `installTargets()` runs before `completionScript()` does.
 *
 * Which is the shared-predicate-unshared-subject shape, and the reason the
 * derivation is a function rather than a rule each caller keeps. Found by
 * review round 3.
 *
 * It does not say whether the result is *registerable* -- that is
 * `registerable()`'s, asked by both callers of this -- only what the name
 * reduces to.
 *
 * @param name - What the schema declared, which is `unknown` to this package.
 * @returns The name, or nothing where there is none left.
 */
export function programOf(name: unknown): string | undefined {
  return oneLine(name);
}

/**
 * Every value positional arguments accept at a command.
 *
 * Its own and no ancestor's, because `processArgs()` reads the positional values
 * against the command being run alone -- an ancestor's arguments are never read
 * once a subcommand is dispatched, so nothing typed here lands in one.
 *
 * And its **default** subcommand's, because those are typable here too: a
 * default command is dispatched when argv names no command, so it *is*
 * `contexts[0]` and a bare positional at its parent is one of its arguments.
 * Measured rather than reasoned -- `deep pub` on a `serve` whose `[dir]` has
 * `choices: ['pub', 'www']` runs `serve` with `dir: 'pub'`.
 *
 * @param cmd - The command.
 * @param fallback - Its default subcommand, loaded, when it has one that is
 *   offered at all.
 * @returns The values, deduplicated, the command's own first.
 */
function argValuesOf(cmd: InternalCommand, fallback?: InternalCommand): string[] {
  const values: string[] = [];

  for (const arg of [...cmd[Internal].args, ...(fallback?.[Internal].args ?? [])]) {
    values.push(...(valuesFor(arg.type, arg.choices) ?? []));
  }

  return dedupe(values);
}

/**
 * Whether the script has anything to ask the app, which is whether any slot has a
 * `complete` source or a mounted sigil extension is in the tree.
 *
 * @param spec - What to complete.
 * @returns Whether a tab can run the program.
 */
export function asksApp(spec: CompletionSpec): boolean {
  return spec.commands.some(
    (cmd) => cmd.argLive || cmd.extension === true || cmd.options.some((opt) => opt.live)
  );
}

/**
 * Whether a source supplies any positional value at a command, its default
 * subcommand's included.
 *
 * @param cmd - The command.
 * @param fallback - Its default subcommand, loaded, when it has one that is offered.
 * @returns Whether a script has to ask the app for them.
 */
function argLiveOf(cmd: InternalCommand, fallback?: InternalCommand): boolean {
  return [...cmd[Internal].args, ...(fallback?.[Internal].args ?? [])].some(hasSource);
}

/**
 * Reads a whole command tree into the data a script is printed from.
 *
 * Every module is imported, for the reason the module comment gives, except a
 * mounted sigil extension's, which the script asks the app about at the tab. The root
 * is read as it was handed over: it is the schema's own command, which `parse()`
 * built and whose own level a `commands: './dir'` declaration has already
 * expanded, so there is nothing left for it to wait for.
 *
 * @param target - A parse state, or anything carrying a context chain. It should be
 *   one whose parse did not name a mounted sigil extension: the description of one it
 *   did is what its load produced, and see "The limit" in `src/extensions/AGENTS.md`.
 * @returns The spec.
 * @throws If the schema names no program, since a script has to register itself
 *   for something; or whatever loading a command module threw.
 */
export async function completionSpec(target: CompletionTarget): Promise<CompletionSpec> {
  const contexts = target?.contexts;

  if (!Array.isArray(contexts) || contexts.length === 0) {
    throw new TypeError('Expected a context chain to build a completion spec from');
  }

  const root = contexts[contexts.length - 1] as InternalCommand;
  const program = programOf(target.schema?.name);

  // a script has to say which command it completes for, and it says so in
  // three places -- `complete -F`, `compdef`, and zsh's `#compdef` first line,
  // which is a *comment* that compinit reads and so cannot be quoted at all.
  // `oneLine()` has already flattened any newline out of the name, which is
  // what stops a second line being written into that comment; refusing the
  // whitespace that is left is what makes the line safe by construction rather
  // than by escaping.
  //
  // And a leading dash, because quoting does not help there either: quote
  // removal happens before a builtin reads its words, so
  // `complete -o default -F _x '-D'` is `complete: -D: invalid option` and the
  // name is never registered -- measured. There is no `--` to put in front of
  // it that `compdef` and `#compdef` would both take, and a command whose name
  // begins with a dash is one no shell can invoke plainly anyway.
  //
  // The rule is `registerable()` in `./install.js` rather than a pattern here,
  // because the **installer** asks it too: an uninstall builds no spec, so that
  // path had this question asked nowhere at all. The sentence stays this
  // caller's, since what it is about is printing a script
  if (!registerable(program)) {
    throw new Error(
      `Cannot generate a completion script: ${
        program
          ? `"${escapeControls(program)}" is not a name a shell can register for`
          : 'this app declares no name'
      }, and a script has to name the command it completes for. Set "name" on the schema to what a user types, which is one word and does not begin with a dash.`
    );
  }

  const commands: CompletionCommand[] = [];

  /**
   * The registry entries already walked.
   *
   * It bounds a cycle, which is reachable for the reason the catalog records:
   * a registry holds initialized commands and `initCommand()` hands one
   * straight back, so a declaration naming a command already in its own
   * subtree is a cycle rather than a copy. Keyed on the *placeholder*, which
   * is the object the registry holds -- the command a load produces is a
   * different object, so it would never be seen twice.
   */
  const seen = new Set<InternalCommand>();

  /**
   * Reads one command, then its subcommands.
   *
   * @param cmd - The command, already loaded.
   * @param path - The argv path that reaches it, from the root.
   * @param above - Its ancestors, innermost first, so the option list is the
   *   one the parser would resolve against here.
   */
  async function walk(
    cmd: InternalCommand,
    path: string[],
    above: InternalCommand[]
  ): Promise<void> {
    const chain = [cmd, ...above];
    const subcommands: CompletionSubcommand[] = [];
    const registry = cmd[Internal].commands;

    /**
     * The default subcommand, once loaded, because its own options and
     * arguments are typable *here*.
     *
     * The loaded one rather than the registry's, which holds the placeholder
     * and so knows neither. A **hidden** default contributes nothing, which is
     * `hidden` taken at its word: it says do not list this command, and a
     * completion menu is a listing -- including of the values it would take.
     */
    let fallback: InternalCommand | undefined;

    for (const child of sortedChildren(cmd)) {
      if (seen.has(child)) {
        continue;
      }
      seen.add(child);

      // what a shell can be offered of it, which is `offeredChild()`'s answer
      // and the REPL's too: hidden on the placeholder, no token a shell can
      // type, or no spelling to key its path by. Asked before the import, so a
      // module whose command is not going to be offered is never read
      const offered = offeredChild(cmd, child);

      if (offered === undefined) {
        continue;
      }

      const { listed, segment, tokens } = offered;

      // a mounted sigil app is a leaf, whether or not an earlier parse in this
      // process loaded it: its name and description are the declaration's and the
      // manifest's, and what it declares is not read, so a broken one cannot break
      // the script. The name and description are still written into it, so it is
      // regenerated after one is installed or removed. Its own options are not
      // offered, since they are among what is not read: the script asks the app
      // for everything at and below it, which is what `extension` says
      if (child[Internal].extension?.kind === 'sigil') {
        subcommands.push({
          desc: oneLine(child.desc),
          listed,
          name: segment,
          tokens,
        });
        commands.push({
          argLive: false,
          argValues: [],
          extension: true,
          options: optionsOf(chain),
          path: [...path, segment],
          subcommands: [],
        });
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

      if (loaded.hidden) {
        continue;
      }

      if (registry.default === child) {
        fallback = loaded;
      }

      subcommands.push({
        desc: oneLine(loaded.desc),
        listed,
        name: segment,
        tokens,
      });
      await walk(loaded, [...path, segment], chain);
    }

    commands.push({
      argLive: argLiveOf(cmd, fallback),
      argValues: argValuesOf(cmd, fallback),
      // the default's options **last**, which is the measured order rather
      // than the chain's: at a parent with a default subcommand the *parent's*
      // declaration of a spelling is the one that resolves -- `sh --mode slow`
      // takes the root's choices and `sh serve --mode fast` takes serve's,
      // over the same two declarations -- so the default is the last resort
      // here and the nearest once its name has been typed
      //
      // none for a command that claims the rest of argv: the parser reads nothing
      // after its name, so an option offered there is one it would not read
      options: cmd.passthrough === true ? [] : optionsOf(fallback ? [...chain, fallback] : chain),
      path,
      subcommands,
    });
  }

  await walk(root, [], []);

  // parents before children, which is the order a reader of the script expects
  // and is not what the walk produces -- it pushes on the way back up. Within a
  // depth by code unit, for the reason the walk's own sort gives
  commands.sort(
    (a, b) => a.path.length - b.path.length || byCodeUnit(a.path.join(' '), b.path.join(' '))
  );

  return { commands, program };
}
