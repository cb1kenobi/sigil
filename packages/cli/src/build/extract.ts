/**
 * Lifting what help needs out of a command module without importing it.
 *
 * ## The problem this exists for
 *
 * A lazily loaded command appears in help by name alone until its module is
 * read, because its `desc` lives inside that module and reading it means
 * importing it. That was a rare case when a `path` was something you
 * hand-wrote. Filesystem routing makes it the common one, so a root `--help`
 * over a routes tree prints:
 *
 * ```
 * Commands:
 *   build
 *   config
 *   db
 *   deploy
 * ```
 *
 * Help that lists sixty commands by name alone is not help. **The runtime
 * cannot fix this**, and that is not a gap in it: knowing a description means
 * importing the module, and not importing it is the entire point of the
 * deferral. So the fix has to happen where somebody is already reading every
 * file -- the build -- and the answer has to be baked into what it emits.
 *
 * ## What is lifted, and what deliberately is not
 *
 * `desc` and `hidden`, and nothing else. Both are things *help* reads, and
 * baking them makes a built app answer a question an unbundled one can only
 * answer after a load. That asymmetry is the point rather than a divergence to
 * avoid: unbundled is the one that is wrong, and the `!` name prefix already
 * exists precisely because `hidden` could not be seen in time.
 *
 * `name` and `alias` are the ones it would be tempting to lift next, and doing
 * so would be a bug -- from a *module*. (What a *placeholder* in the schema
 * declares is a different source and is carried; see `placeholderRouting()` in
 * `discover.ts`.) They decide *routing* -- what a user types -- and the
 * runtime rule is that only the placeholder's name can match, because the
 * command has to be matched before the module that renames it can be loaded.
 * Baking a module's own `name` would make a command reachable bundled under a
 * spelling that does not resolve unbundled, which is exactly the "routes
 * differently bundled and unbundled" failure the shared route rules exist to
 * prevent. So they stay where they are -- and a module that declares one, or a
 * `default: true`, is warned about (`unroutable()`), because help used to print
 * the spelling and nothing routed it (SIG-316). Where such a spelling belongs
 * is the routed directory's `commands.json` (SIG-324), which `tree.ts` reads
 * through the runtime's own reader and bakes.
 *
 * ## A computed value is reported, never guessed
 *
 * `desc: greeting()` cannot be read from source, and the two wrong answers are
 * to invent something and to fail the build. It is a *warning* with a file and
 * a line: the command keeps the description it would have had unbundled, which
 * is none until it loads, and the author is told which file and why. A module
 * with no default export at all is an `error`, because that is a module the
 * runtime would refuse too -- the build is just finding out first.
 *
 * A spread is the case worth knowing about, because it looks harmless.
 * `export default { ...base, hidden: true }` may well carry a `desc` inside
 * `base`, and nothing in this file can see it -- so an absent `desc` beside a
 * spread is reported rather than taken as "there is none", which is the
 * difference between a description the build missed and a description that was
 * never written.
 */

import { lacksResolver, sealedResolver, spellingIn } from './bindings.ts';
import type { Diagnostic } from './diagnostic.ts';
import { translatedKey } from './i18n.ts';
import {
  bindingObject,
  isUndefined,
  flatten,
  lastReplacing,
  literalBoolean,
  literalOf,
  mayCarry,
  literalString,
  propertyKey,
  stringList,
  unspelledCarrier,
  unwrapShallow,
  type Property,
} from './literals.ts';
import { locate, parseModule, type ParsedModule } from './parse-module.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { invalidAlias, parseName } from '@ttylabs/sigil/internal/routes';
import type { ObjectExpression, SpreadElement } from 'oxc-parser';

/** What a command module says about itself, read statically. */
export interface CommandFacts {
  /**
   * Its description, when the module wrote one as a literal.
   *
   * `undefined` covers two different situations on purpose, and the
   * diagnostics are what tell them apart: the module wrote no `desc`, or it
   * wrote one this cannot read.
   */
  readonly desc?: string;
  /**
   * Whether `desc` is a catalog key rather than the description itself.
   *
   * Set for a `` desc: __`Build the app` ``, which a build reads exactly as it
   * reads a template literal with no substitutions -- so the generated tree
   * carries `` () => __`Build the app` `` and the built app renders it through
   * its own catalog. Without it the lift would bake the English, and a
   * translated app's command list would be the one part of help that is not
   * translated.
   */
  readonly descTranslated?: boolean;
  /** Whether it hides itself, when the module wrote a boolean literal. */
  readonly hidden?: boolean;
}

/** One module's facts, and what reading it turned up. */
export interface Extracted {
  readonly diagnostics: readonly Diagnostic[];
  readonly facts: CommandFacts;
  /**
   * The command literal the module default-exports, when there is one to read.
   *
   * For a caller with a question of its own about it: a package a schema key
   * points at names itself, so `discover.ts` reads its `name` and `alias` off
   * this rather than finding the export a second time.
   */
  readonly object?: ObjectExpression;
  /**
   * What the module declares that cannot route it, when `factsOf()` was told
   * what routes to it.
   *
   * Kept apart from `diagnostics` because the two have different silencers.
   * Those are about what help shows *before* the module loads, so a placeholder
   * that describes itself answers them; these are about a declaration that does
   * nothing wherever the description came from, and nothing the placeholder
   * says makes the module's `alias` start to route.
   *
   * It also carries the one **error** a module's own declaration can earn: a
   * literal `alias` the route-name rules refuse, which the runtime throws on when
   * the command loads (SIG-703). Silenced by no description either, since a
   * placeholder that describes itself does not make the module's alias any more
   * valid.
   */
  readonly routing: readonly Diagnostic[];
}

/** What a caller knows about how a module is reached, for `factsOf()`. */
export interface RoutedBy {
  /**
   * Whether the placeholder already declares `default: true`, in which case the
   * module repeating it says nothing wrong.
   */
  readonly default?: boolean;
  /**
   * The `feature` the placeholder, or the `commands.json` entry, declares as a string
   * literal. The module repeating that name says nothing wrong; a module naming a
   * different one is gated by both once it loads, while help lists the command by this
   * one alone, so that is warned about too (SIG-1366).
   */
  readonly gated?: string;
  /**
   * Whether the module is a directory's `index`, so that the advice names the
   * directory. Pointing a key at the `index` file makes it one command with no
   * subcommands, which loses everything else in the directory.
   */
  readonly index?: boolean;
  /**
   * Where a walked route is described: the `commands.json` (or
   * `commands.jsonc`) in the directory it sits in, and the key it is described
   * under there. Set only for a route a walk found, since that file is the
   * one place a walked module's spellings can be declared -- a module a schema
   * points at is declared on the schema key instead.
   */
  readonly manifest?: { readonly file: string; readonly key: string };
  /**
   * What routes to it, as written: the file or directory name of a walked
   * route with any alias its `commands.json` gives joined on, or the name
   * string of the placeholder that points at it with its `alias` joined on.
   */
  readonly name: string;
}

/** The keys this lifts, so the set is one list rather than several checks. */
const LIFTED = ['desc', 'hidden'] as const;

/**
 * Reads what a command module says about itself.
 *
 * @param file - Where the source came from; its extension decides TypeScript.
 * @param source - The module's source.
 * @param routedBy - How it is reached, as `factsOf()` takes it.
 * @returns Its facts and every diagnostic reading it produced.
 * @throws If the source does not parse. A file that is not a module is not a
 *   thing to warn about and carry on from.
 */
export function extractCommand(file: string, source: string, routedBy?: RoutedBy): Extracted {
  return factsOf(parseModule(file, source), routedBy);
}

/**
 * Reads what an already-parsed command module says about itself.
 *
 * Separate from `extractCommand()` because a caller holding a parsed module
 * asks it several questions -- this one and `templatesIn()` -- and parsing per
 * question is the cost nobody notices until a tree has sixty commands in it.
 * Across passes it is `parseModule()` keeping what it read that makes a build
 * parse each file and source once; this split alone only ever held inside one.
 *
 * @param parsed - The module.
 * @param routedBy - How the module is reached. Given by a caller that knows it
 *   is *routed*, which turns on the warning for what such a module declares
 *   that cannot route -- see `unroutable()`. Omitted by a caller reading a
 *   module for its facts alone, which has nothing to say about how it was
 *   reached, and by one whose module names itself: a package a schema points
 *   at is imported when the schema is built, so its own `name` is what routes.
 * @returns Its facts and every diagnostic reading it produced.
 */
export function factsOf(parsed: ParsedModule, routedBy?: RoutedBy): Extracted {
  const diagnostics: Diagnostic[] = [];
  const at = (offset?: number) => locate(parsed, offset);

  const object = defaultObject(parsed, diagnostics)?.object;
  if (!object) {
    return { diagnostics, facts: {}, routing: [] };
  }

  const facts: { desc?: string; descTranslated?: boolean; hidden?: boolean } = {};

  // object-literal order is what the module runs with: a spread replaces
  // whatever came before it, and so does a computed key, which may be `desc`
  // or `hidden` as easily as anything else -- the reason `keyedPackage()`
  // refuses either. A lifted key whose last spelling is before the last of
  // them that *may carry it* is a value that may be overwritten, so it is
  // unknown rather than read; `['path']` or `...{ run }` cannot carry it, and
  // is not asked about (see `mayCarry()`)
  // read off `flatten()`'s list, as a placeholder is: a spread of an object
  // literal is what it holds and `['desc']` is `desc`, so one definition says
  // what a literal spells wherever it is asked (SIG-433, SIG-434)
  const members = flatten(object, sealedResolver(parsed));
  const replacing: Record<string, number> = Object.fromEntries(
    LIFTED.map((key) => [key, lastReplacing(members, key, lacksResolver(parsed))])
  );

  // and a key written twice is its last spelling, so only that one is read:
  // an earlier one is dead code, and what it would have lifted or warned about
  // says nothing about the module -- `{ desc: f(), desc: 'a' }` is `a`, and
  // "listed by name alone" about it is false (SIG-421)
  const last = new Map<string, number>();
  for (const [index, property] of members.entries()) {
    const key = property.type === 'SpreadElement' ? undefined : propertyKey(property);
    if (key && (LIFTED as readonly string[]).includes(key)) {
      last.set(key, index);
    }
  }

  for (const [index, property] of members.entries()) {
    if (property.type === 'SpreadElement') {
      continue;
    }

    const key = propertyKey(property);
    if (!key || last.get(key) !== index) {
      continue;
    }

    if (index < replacing[key]!) {
      diagnostics.push({
        ...at(property.start),
        message:
          key === 'desc'
            ? '"desc" is written before a spread or a computed key, which may replace it when the module runs, so it cannot be read at build time; write "desc" after the last of them to have it appear in help'
            : '"hidden" is written before a spread or a computed key, which may replace it when the module runs, so it cannot be read at build time; write "hidden" after the last of them, or this command will be listed in help until its module loads',
        severity: 'warning',
      });
      continue;
    }

    // a getter or a setter is a function, whatever it would have returned, and
    // a method shorthand is the same thing written differently
    if (property.kind !== 'init' || property.method) {
      diagnostics.push({
        ...at(property.start),
        message: `"${key}" is an accessor rather than a value, so it cannot be read at build time; help will fall back to loading the module`,
        severity: 'warning',
      });
      continue;
    }

    const value = property.value;

    // what the runtime reads as not declared, so it is nothing to lift and
    // nothing to warn about
    if (isUndefined(value)) {
      continue;
    }

    if (key === 'desc') {
      const text = literalString(value);
      if (text !== undefined) {
        facts.desc = text;
        continue;
      }

      // a `__` tag is a description written to be translated, and its key is
      // in the source -- so it is readable for exactly the reason a template
      // literal with no substitutions is. What is lifted is the key; see
      // `translatedKey()` for what the generated tree then carries
      const translated = translatedKey(parsed, value);
      if (translated?.key !== undefined) {
        facts.desc = translated.key;
        facts.descTranslated = true;
        continue;
      }

      // said separately, because "computed rather than a string literal" about
      // a `__` tag whose neighbour lifted perfectly well names nothing the
      // author can act on
      diagnostics.push({
        ...at(value.start),
        message: translated
          ? '"desc" is a translated string with a value interpolated into it, so it cannot be read at build time; help will list this command by name alone until its module loads'
          : '"desc" is computed rather than a string literal, so it cannot be read at build time; help will list this command by name alone',
        severity: 'warning',
      });
      continue;
    }

    const flag = literalBoolean(value);
    if (flag === undefined) {
      diagnostics.push({
        ...at(value.start),
        message:
          '"hidden" is computed rather than a boolean literal, so it cannot be read at build time; this command will be listed in help until its module loads',
        severity: 'warning',
      });
      continue;
    }
    facts.hidden = flag;
  }

  // a spread may carry what it likes, so an absent key beside one is unknown
  // rather than absent -- which is the whole difference between a description
  // the build missed and one nobody wrote. A `desc` written anywhere has been
  // read or reported already, by name
  const carrier = unspelledCarrier(members, 'desc', false, lacksResolver(parsed));
  if (carrier) {
    diagnostics.push({
      ...at(carrier.start),
      message:
        'the default export spreads another object, which may carry a "desc" this cannot see; write "desc" on the exported object to have it appear in help',
      severity: 'warning',
    });
  }

  return {
    diagnostics,
    facts,
    object,
    routing: routedBy === undefined ? [] : unroutable(parsed, object, routedBy),
  };
}

/**
 * Where a module a *schema* points at is told to say what it cannot say
 * itself, which is the schema key that routes it.
 *
 * A walked module is told something else -- the `commands.json` beside it,
 * through `declareIn()` -- because a walk has no schema key to put a spelling
 * on, and that file is what SIG-324 added for exactly this.
 */
const DECLARE_ON_THE_ROUTE = 'declare it on the schema key that routes this module instead';

/**
 * What a directory command's `default` is told when a schema key points at the
 * directory, which is that the schema has nowhere to say it.
 *
 * The key's advice does not work for it from source: only a key's string value
 * walks a directory and a string cannot carry `default`, while an object's
 * `path` is imported as a file, and Node refuses a directory. A directory a
 * *walk* found is told to use its parent's `commands.json` instead, which can.
 */
const NO_WAY_TO_DEFAULT_A_DIRECTORY =
  'a directory command cannot be made the default from the schema, so this line can only be removed ' +
  'unless the directory is found by a walk, whose commands.json can say it';

/**
 * The advice for a walked module: the `commands.json` in the directory the
 * route sits in, with the entry that says it.
 *
 * @param routedBy - How the module is reached, with the file it is described in.
 * @param entry - The entry's body, as JSON.
 * @returns The clause.
 */
function declareIn(routedBy: RoutedBy & { manifest: object }, entry: string): string {
  const { file, key } = routedBy.manifest;
  const beside = routedBy.index ? 'directory' : 'module';
  return `declare it in the ${escapeControls(file)} beside this ${beside} instead, such as \`{ ${JSON.stringify(key)}: ${entry} }\``;
}

/**
 * A list of spellings as the `alias` of a `commands.json` entry.
 *
 * @param spellings - The spellings.
 * @returns The entry's body.
 */
function aliasEntry(spellings: readonly string[]): string {
  return `{ "alias": [${[...new Set(spellings)].map((spelling) => JSON.stringify(spelling)).join(', ')}] }`;
}

/**
 * The labels of a name string a route is reached by, less the arguments.
 *
 * The split `parseName()` makes, and a `!` or `@` prefix is stripped because
 * what is being asked is which *spellings* are named, not what each one does.
 * An argument (`<file>`, `[dir]`) is not a spelling at all.
 *
 * @param name - A name string.
 * @returns The spellings it names.
 */
function spellingsOf(name: string): string[] {
  return name
    .split(/[, ]+/)
    .filter((label) => label !== '' && !'<['.includes(label[0]!))
    .map((label) => (label[0] === '!' || label[0] === '@' ? label.slice(1) : label));
}

/**
 * Warns about what a routed module declares that nothing can act on.
 *
 * A module is read only after argv has matched the name its route is known by,
 * so a `name` string, an `alias` or `default: true` written *inside* it comes
 * too late to route anything: `commands/list.ts` saying `name: 'list, ls'`
 * leaves `ls` unmatched, and a `default: true` there is read by nothing at all,
 * because by the time the module is loaded the command was already matched by
 * name. Help used to print the second spelling anyway (SIG-316); it leaves such
 * a spelling out now, and this is the half that tells the author *why*, in the
 * file, rather than leaving them to wonder where the alias went.
 *
 * A literal `alias` that the route-name rules refuse is an **error** and not a
 * warning: `initCommand()` holds a module's own `alias` to them when the module
 * loads, so the command cannot be run, and a build that said nothing would
 * report the same failure later (SIG-703). It is asked of `invalidAlias()`, the
 * one rule, and only of what the runtime asks: a spelling the route already
 * carries -- a name string's own aliases, which are outside the rules -- is not,
 * and neither is one a later spread or computed key may replace, nor one this
 * cannot read, which are warned about as they always were.
 *
 * Only what differs from the route is reported. A module saying `name: 'list'`
 * in `list.ts` repeats what routes it and says nothing wrong, and a warning
 * that fires on correct code teaches people to ignore warnings. A value this
 * cannot read is reported too, since nothing says it matches the route.
 *
 * @param parsed - The module.
 * @param object - Its default-exported command.
 * @param routedBy - How it is reached.
 * @returns A warning per declaration that cannot take effect.
 */
function unroutable(
  parsed: ParsedModule,
  object: ObjectExpression,
  routedBy: RoutedBy
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const route = routedBy.name;
  // the name as a message says it, which is a file's or a key's and so can hold anything
  const shownRoute = escapeControls(route);
  const routed = new Set(spellingsOf(route));
  const target = routedBy.index ? './path/to/this-directory' : './path/to/this-file';
  const warn = (start: number, message: string) =>
    diagnostics.push({ ...locate(parsed, start), message, severity: 'warning' });
  // what the module spells, read as a placeholder is -- through `flatten()` and
  // the resolver, so `...{ name: 'x' }` and a spread of a const nothing else
  // touches are what they spell (SIG-726)
  const resolver = sealedResolver(parsed);
  const spelled = (key: string) => spellingIn(parsed, object, key, true);
  /** The property, unless it is absent, `undefined` (which the runtime reads as absent) or not a value. */
  const declared = (key: string) => {
    const property = spelled(key).declared;
    return property && property.kind === 'init' && !property.method && !isUndefined(property.value)
      ? property
      : undefined;
  };
  /** Spellings written twice are one spelling, and are said once. */
  const quoted = (spellings: readonly string[]) =>
    [...new Set(spellings)].map((spelling) => `"${escapeControls(spelling)}"`).join(', ');

  const manifest = routedBy.manifest ? { ...routedBy, manifest: routedBy.manifest } : undefined;
  /** The advice for spellings that do not route: the `commands.json`, or the schema key. */
  const declareSpellings = (extra: readonly string[]) =>
    manifest
      ? // a value this could not read has no spellings to show, so the shape is
        // shown with a stand-in
        declareIn(manifest, aliasEntry(extra.length ? extra : ['...']))
      : `${DECLARE_ON_THE_ROUTE}, such as \`commands: { '${escapeControls([...new Set([...routed, ...extra])].join(', '))}': '${target}' }\``;

  const name = declared('name');
  if (name) {
    const written = literalString(name.value);
    const extra = written === undefined ? [] : spellingsOf(written).filter((s) => !routed.has(s));
    if (written === undefined || extra.length > 0) {
      warn(
        name.start,
        written === undefined
          ? `"name" is computed, so nothing says it matches "${shownRoute}", the name this module is routed by; a name in a routed module has no effect on routing, ` +
              `so ${manifest ? declareIn(manifest, aliasEntry(['...'])) : DECLARE_ON_THE_ROUTE}`
          : `"name" declares ${quoted(extra)}, which does not route: this module is loaded only after argv has matched "${shownRoute}", ` +
              `so a name in it has no effect and help leaves it out; ${declareSpellings(extra)}`
      );
    }
  }

  const alias = declared('alias');
  if (alias) {
    const written = stringList(alias.value);
    // the module's own `alias` is read when it loads, where `initCommand()` holds it to
    // every rule a route's name is -- so a literal one the rules refuse is an app that
    // throws the first time the command is run, and is said here as the placeholder's is
    // (SIG-703, SIG-688). The spellings the route already carries are not asked again at
    // run time, so they are not asked here; and one a later spread or computed key may
    // replace is not known to be what runs, which is warned about below and never refused
    const refused = new Set<string>();
    if (written.kind === 'strings' && !spelled('alias').replaced) {
      // what the runtime carries across and does not ask again is the aliases the route's
      // name string parses to -- which is not its name, so a module repeating the name is
      // asked, and is named as the runtime names the command
      const carried = new Set<string>();
      let named = shownRoute;
      try {
        const parsed = parseName(route);
        parsed.aliases.forEach((each) => carried.add(each));
        named = escapeControls(parsed.name);
      } catch {
        // a name string that names nothing is refused by whoever wrote it
      }
      for (const value of new Set(written.values)) {
        const message = carried.has(value)
          ? undefined
          : invalidAlias(value, `in the "${named}" command`);
        if (message !== undefined) {
          refused.add(value);
          diagnostics.push({ ...locate(parsed, alias.start), message, severity: 'error' });
        }
      }
    }

    // an alias that is refused is not one to be told to move to a `commands.json`, which
    // would refuse it as well, so what is said about routing is said of the rest
    const extra =
      written.kind === 'strings'
        ? written.values.filter((value) => !routed.has(value) && !refused.has(value))
        : [];
    if (written.kind !== 'strings' || extra.length > 0) {
      warn(
        alias.start,
        `"alias" ${written.kind === 'strings' ? `declares ${quoted(extra)}` : 'is not a list of strings written down'}, ` +
          `which does not route: this module is loaded only after argv has matched "${shownRoute}", so an alias in it has no effect; ` +
          declareSpellings(extra)
      );
    }
  }

  // `default: true` on a placeholder that already says so is the module
  // repeating the route, as a name equal to it is
  const fallback = declared('default');
  const advice = manifest
    ? declareIn(manifest, '{ "default": true }')
    : routedBy.index
      ? NO_WAY_TO_DEFAULT_A_DIRECTORY
      : `${DECLARE_ON_THE_ROUTE}, such as \`commands: { '${shownRoute}': { default: true, path: '${target}' } }\``;
  if (
    fallback &&
    literalBoolean(fallback.value) !== false &&
    !(routedBy.default && literalBoolean(fallback.value) === true)
  ) {
    warn(
      fallback.start,
      `"default" has no effect here: this module is read only after argv has matched "${shownRoute}", ` +
        `so it cannot make the command the default; ${advice}`
    );
  }

  // a gate the module declares applies once it loads and not before, so help and a
  // completion menu list the command in between; what keeps it out of them is the
  // placeholder's or the entry's, which is read before anything is loaded. Said for a
  // literal that is not the one already declared, and for one this cannot read
  const gate = declared('feature');
  const written = gate && literalString(gate.value);
  const shown = written === undefined ? '...' : escapeControls(written);
  if (gate && routedBy.gated !== undefined && written !== routedBy.gated) {
    // a second gate rather than a missing one: help and completion list the command
    // whenever the route's feature is on, and once its module loads the command is
    // refused unless this one is on too -- listed, then `Unexpected argument`
    const route = escapeControls(routedBy.gated);
    const which = written === undefined ? 'a "feature" this cannot read' : `"feature" "${shown}"`;
    warn(
      gate.start,
      `${which} differs from the "${route}" that "${shownRoute}" is routed with: help and completion list the command whenever "${route}" is on, and once this module loads it is refused unless this one is on too; gate the command by one feature, ${
        manifest ? 'in its commands.json entry' : 'on the schema key that routes it'
      }, and drop this one`
    );
  } else if (gate && routedBy.gated === undefined) {
    warn(
      gate.start,
      `"feature" gates this command only once its module is loaded: this module is read only after argv has matched "${shownRoute}", so help and completion list it whether or not the feature is on; ${
        manifest
          ? declareIn(manifest, `{ "feature": ${JSON.stringify(shown)} }`)
          : `declare it on the schema key that routes this module instead, such as \`commands: { '${shownRoute}': { feature: '${shown}', path: '${target}' } }\``
      }`
    );
  }

  // what a spread or a computed key this cannot read may carry is not known, and
  // the module is the one place an author is told that none of it can route. A
  // warning and not the error a placeholder's `name` gets: the built app and the
  // app run from source agree here -- neither routes by it -- so nothing diverges
  // and no build is wrong, only what the author expected may be (SIG-726)
  const unknown = new Map<SpreadElement | Property, Array<'alias' | 'default' | 'name'>>();
  const members = flatten(object, resolver);
  for (const key of ['name', 'alias', 'default'] as const) {
    // whatever comes after the last spelling of the key may set it, and after
    // nothing at all where it is not spelled: every such spread, since each may
    // carry any of them
    const spelling = members.findLastIndex(
      (member) => member.type !== 'SpreadElement' && propertyKey(member) === key
    );
    for (const member of members.slice(spelling + 1)) {
      if ((member.type === 'SpreadElement' || member.computed) && mayCarry(member, key)) {
        unknown.set(member, [...(unknown.get(member) ?? []), key]);
      }
    }
  }

  for (const [carrier, keys] of [...unknown].sort(([a], [b]) => a.start - b.start)) {
    const quoted = keys.map((key) => `"${key}"`);
    const list =
      quoted.length > 1 ? `${quoted.slice(0, -1).join(', ')} or ${quoted.at(-1)}` : quoted[0]!;
    const fixes = [
      ...(keys.some((key) => key !== 'default') ? [declareSpellings([])] : []),
      ...(keys.includes('default') ? [advice] : []),
    ];
    warn(
      carrier.start,
      `the default export ${carrier.type === 'SpreadElement' ? 'spreads another object' : 'has a computed key'}, which may carry ${list} this cannot see: ` +
        `this module is read only after argv has matched "${shownRoute}", so none of them can route from here; if it does carry one, ${fixes.join('; ')}`
    );
  }

  return diagnostics;
}

/** The object a module default-exports, and the binding it was reached through. */
export interface DefaultObject {
  /**
   * The module-scope `const` the default export named, when it did not write the
   * literal in place. Asked for by a caller that has to know whether anything else
   * could have touched the object, which the literal in place rules out.
   */
  readonly binding?: string;
  /** The literal. */
  readonly object: ObjectExpression;
}

/** How far to look through to find the literal. */
export interface DefaultObjectOptions {
  /**
   * Whether a call with exactly one object argument is the object it wraps.
   *
   * On by default, for the `desc` lift: `command({ ... })` is documented as the
   * identity function and exists only so inference reaches a nested literal, so
   * what it wraps says exactly what the bare literal says. Off for a caller whose
   * claim a wrapper could falsify -- `withDefaults({ name: 'a' })` returns
   * whatever it likes, `settings` included -- where only parentheses and
   * `as`/`satisfies`/non-null are looked through.
   */
  readonly calls?: boolean;
}

/**
 * The object literal a module default-exports, or `undefined` with a
 * diagnostic saying why there is none.
 *
 * The one definition of that, for the `desc` lift and for the message that says
 * what a built app does with a schema's `settings`: the `const`-only rule and the
 * `export { cmd as default }` resolution are decided here and nowhere else.
 *
 * @param parsed - The module.
 * @param diagnostics - Where to report.
 * @param options - How far to look through.
 * @returns The object expression, and the binding it was reached through.
 */
export function defaultObject(
  parsed: ParsedModule,
  diagnostics: Diagnostic[],
  options: DefaultObjectOptions = {}
): DefaultObject | undefined {
  const calls = options.calls ?? true;
  const exported = parsed.program.body.find((node) => node.type === 'ExportDefaultDeclaration');

  if (!exported) {
    // `export { cmd as default }` is a default export the runtime is perfectly
    // happy with, so this is about what *this pass* can read rather than about
    // the module being wrong -- which is why it is not the error below.
    const indirect = parsed.program.body
      .flatMap((node) =>
        node.type === 'ExportNamedDeclaration'
          ? node.specifiers.map((spec) => ({
              local: node.source || node.exportKind === 'type' ? undefined : spec,
              spec,
            }))
          : []
      )
      .find(({ spec }) => spec.exported.type === 'Identifier' && spec.exported.name === 'default');

    // only a binding of *this* module, as a value, is one this can read:
    // `export { x as default } from './other.js'` names the other module's `x`, and
    // `export type { x as default }` is erased. Either is still a default export to say so of
    const local = indirect?.local;
    if (local && local.exportKind !== 'type' && local.local.type === 'Identifier') {
      const resolved = bindingObject(parsed, local.local.name, calls);
      if (resolved) {
        return { binding: local.local.name, object: resolved };
      }
    }

    diagnostics.push({
      file: parsed.file,
      message: indirect
        ? 'the default export is a reference rather than an object literal, so it cannot be read at build time; help will list this command by name alone'
        : 'no default export found; a command module must default-export a command object',
      severity: indirect ? 'warning' : 'error',
    });
    return undefined;
  }

  const declaration = literalOf(exported.declaration as never, calls);

  if (declaration) {
    return { object: declaration };
  }

  // `export default cmd`, where `cmd` is a `const` in this module. Worth
  // following rather than warning about, because it is not a style somebody
  // chose: `--isolatedDeclarations` refuses to infer a default export, so an
  // app that has it on *cannot* write the literal inline, and this repo is one
  // of those apps -- every command module in the toolchain ends this way. A
  // lift that cannot read the code its own conventions produce is a lift that
  // reports "help will list this command by name alone" about itself.
  //
  // Looked at through parentheses and type assertions, as the literal above is:
  // `export default cmd as Command` and `export default (cmd)` are the same
  // statement, and checking the raw node declined them
  const reference = unwrapShallow(exported.declaration as never);
  if (reference.type === 'Identifier') {
    const resolved = bindingObject(parsed, reference.name, calls);
    if (resolved) {
      return { binding: reference.name, object: resolved };
    }
  }

  diagnostics.push({
    ...locate(parsed, exported.declaration.start),
    message:
      'the default export is not an object literal, so it cannot be read at build time; help will list this command by name alone',
    severity: 'warning',
  });
  return undefined;
}
