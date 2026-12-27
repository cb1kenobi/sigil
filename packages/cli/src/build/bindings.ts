/**
 * Which local names in a module are a particular import, and nothing else.
 *
 * Two passes ask this and have to get the same answer: `templates.ts` asks
 * whether a tagged template's tag is the `ui` imported from
 * `@ttylabs/sigil/template`, and `shake.ts` asks whether a call is the
 * `utilitySheet` imported from `@ttylabs/sigil/style`. Both are the same
 * question -- **an import is a binding, not a spelling** -- and a second
 * implementation of it is a second set of answers about aliases, namespaces and
 * shadowing. That is the rule `readRoutes()` already records for the two route
 * walks, met a second time.
 *
 * ## The direction the uncertainty falls
 *
 * Every shape this *misses* is silent and safe: a template stays interpreted, a
 * sheet stays unshaken, and the build says nothing. Every shape it claims
 * *wrongly* rewrites somebody else's code. So the answer is given up wherever it
 * cannot be had -- a name the module binds again is dropped whole, because there
 * is no scope tree here to ask which use site is the import's -- and the list of
 * shapes that stay unreachable is in AGENTS.md rather than repeated here.
 */

import {
  bindingObject,
  flatten,
  lastPlain,
  literalOf,
  literalString,
  mayCarry,
  objectLiteral,
  outermostWhere,
  PLACEHOLDER_KEYS,
  propertyKey,
  spellingOf,
  unreadKey,
  unwrapShallow,
  type Lacks,
  type Property,
} from './literals.ts';
import { mayWriteTo } from './main-settings.ts';
import { type ParsedModule } from './parse-module.ts';
import { RUNTIME } from './runtime.ts';
import { exportedLiterals } from './schema-module.ts';
import { walk } from './walk.ts';
import type {
  CallExpression,
  Expression,
  MemberExpression,
  ObjectExpression,
  Node,
  VariableDeclarator,
} from 'oxc-parser';

/**
 * Every way one module can reach one export.
 *
 * Sets rather than single names, because a module may import the same thing
 * more than once -- under its own name, under an alias, and as a namespace --
 * and each of them is that import.
 */
export interface ImportBindings {
  /** Locals a named import bound it to, alias included. */
  readonly direct: ReadonlySet<string>;
  /** The export name being looked for, which a namespace member has to match. */
  readonly name: string;
  /** Locals a namespace import bound the whole module to. */
  readonly namespaces: ReadonlySet<string>;
}

/** Whether a set of bindings can reach the export at all. */
export function reachable(bindings: ImportBindings): boolean {
  return bindings.direct.size > 0 || bindings.namespaces.size > 0;
}

/**
 * Every local name in a module that is one export of one module.
 *
 * Read off oxc's own module record rather than by walking for imports, and then
 * narrowed by taking out every name the module binds again -- see
 * `reboundNames()` for why that is module-wide rather than per use site.
 *
 * @param parsed - The module.
 * @param from - The module specifier to look for.
 * @param name - The export name to look for.
 * @returns The direct locals and the namespace locals, shadowed names removed.
 */
export function importBindings(parsed: ParsedModule, from: string, name: string): ImportBindings {
  const direct = new Set<string>();
  const namespaces = new Set<string>();

  for (const imported of parsed.module.staticImports) {
    if (imported.moduleRequest.value !== from) {
      continue;
    }

    for (const entry of imported.entries) {
      // a type-only import erases, so nothing it named exists at run time
      if (entry.isType) {
        continue;
      }

      if (entry.importName.kind === 'NamespaceObject') {
        namespaces.add(entry.localName.value);
      } else if (entry.importName.kind === 'Name' && entry.importName.name === name) {
        direct.add(entry.localName.value);
      } else if (entry.importName.kind === 'Default' && name === 'default') {
        // `import main from '@ttylabs/sigil'` is the export named `default`, the same
        // binding `import { default as main }` is, which the branch above reads
        direct.add(entry.localName.value);
      }
    }
  }

  // nothing imported it, so there is nothing for a shadow to shadow and the
  // walk `reboundNames()` would do is worth skipping rather than running to
  // find that out
  if (!direct.size && !namespaces.size) {
    return { direct, name, namespaces };
  }

  const rebound = reboundNames(parsed);
  const keep = (names: ReadonlySet<string>): Set<string> =>
    new Set([...names].filter((local) => !rebound.has(local)));

  return { direct: keep(direct), name, namespaces: keep(namespaces) };
}

/** Where an imported local name came from. */
export interface ImportedFrom {
  /**
   * The export it is, or `*` for the whole module, which is a namespace and is
   * not any one export.
   */
  readonly name: string;
  /** The module specifier it was imported from, as written. */
  readonly specifier: string;
}

/**
 * What a local name was imported as: the inverse of `importBindings()`.
 *
 * `importBindings()` asks which locals are a **known** export of a **known**
 * module. A pass following a binding to the file that holds it asks the other
 * way round -- it has a local and wants to know where it came from -- and the
 * two have to agree about shadowing, so it is the same record read the same way
 * and the same names are given up: a local the module binds again somewhere is
 * not answered, because there is no scope tree here to say which use site is
 * the import's.
 *
 * @param parsed - The module.
 * @param local - The local name.
 * @returns Where it came from, or `undefined` when it is not an import (or is
 *   not one that can be told from a name the module binds again).
 */
export function importedAs(parsed: ParsedModule, local: string): ImportedFrom | undefined {
  for (const imported of parsed.module.staticImports) {
    for (const entry of imported.entries) {
      if (entry.isType || entry.localName.value !== local) {
        continue;
      }

      const specifier = imported.moduleRequest.value;
      if (reboundNames(parsed).has(local)) {
        return undefined;
      }

      switch (entry.importName.kind) {
        case 'NamespaceObject':
          return { name: '*', specifier };
        case 'Default':
          return { name: 'default', specifier };
        case 'Name':
          return { name: entry.importName.name!, specifier };
        default:
          return undefined;
      }
    }
  }

  return undefined;
}

/**
 * Every name the module binds somewhere other than by importing it.
 *
 * A binding is only the import's for as long as nothing else in the module
 * binds that name, and this walk has no scope tree to ask -- so a name the
 * module binds again is given up on entirely rather than guessed at. The
 * direction of that giving-up is the whole point: claiming something that was
 * never the import rewrites a stranger's code, while declining one leaves it
 * alone, which is correct output at the cost of an optimization.
 *
 * Keyed on the *keys* a binding hangs off -- `id`, `param`, `params` -- rather
 * than on a list of node types, for the reason `walk()` is driven by
 * `visitorKeys`: a list of node types is a second copy of the grammar, and the
 * day the parser grows one this file has not heard of is the day a binding stops
 * being seen. Those key names are far more stable than the set of nodes that use
 * them, and reading one key too many is harmless here because every name this
 * collects is a name the matcher then declines.
 *
 * @param parsed - The module.
 * @returns The names it re-binds.
 */
function reboundNames(parsed: ParsedModule): Set<string> {
  return new Set(bindingSites(parsed).keys());
}

/**
 * Every binding site in a module, counted per name: the declaration of a name
 * and each place something else binds it again.
 *
 * `reboundNames()` is the names, and this is the names with how many times, which
 * is the question a binding the module declares has to ask about itself: one
 * site is the declaration, and a second is a parameter, a `let` in a block or a
 * function that may be what a use of the name means instead (SIG-440). One walk,
 * for both questions, so they cannot read a binding differently.
 *
 * @param parsed - The module.
 * @returns How many times each name is bound by something other than an import.
 */
function bindingSites(parsed: ParsedModule): Map<string, number> {
  const known = sites.get(parsed);
  if (known) {
    return known;
  }

  const counted = new Map<string, number>();
  const names: string[] = [];

  walk(parsed.program, (node) => {
    // an import's own binding is not a shadow of itself
    if (node.type === 'ImportDeclaration') {
      return false;
    }

    const record = node as unknown as Record<string, unknown>;
    for (const key of ['id', 'param', 'params']) {
      const value = record[key];

      if (Array.isArray(value)) {
        for (const each of value) {
          patternNames(each, names);
        }
      } else {
        patternNames(value, names);
      }
    }

    return true;
  });

  for (const name of names) {
    counted.set(name, (counted.get(name) ?? 0) + 1);
  }

  sites.set(parsed, counted);
  return counted;
}

/** The binding sites of a module, read once: a module is asked about per spread. */
const sites = new WeakMap<ParsedModule, Map<string, number>>();

/**
 * The object literal a module-scope `const` holds, **when nothing can have
 * changed it** between its declaration and any use -- or `undefined`, which is
 * the answer for everything that cannot be shown (SIG-440).
 *
 * This is what lets a placeholder spread `...base` of a same-module `const`
 * without the build refusing it, and what keeps that safe: a wrong answer here
 * is a built app that routes by a name, or bundles a module, the app does not,
 * which is what SIG-433 and SIG-434 refuse for. So the answer is given only for
 * a binding that is
 *
 * - a `const` of the module's own, **not exported** -- an export is a name any
 *   importer can write through;
 * - bound exactly once in the whole module, so no parameter, `let`, function or
 *   block shadows it where a use sits (the walk has no scope tree to say which
 *   it is, the reason `importBindings()` gives the same names up);
 * - initialized with an object literal itself, not a call or a wrapper around
 *   one, whose members are all properties a spread copies as they read -- no
 *   accessor, no `__proto__`, no computed key that is not a string or a number and no spread
 *   of anything but another literal (a spread of a spread is not resolved
 *   twice); and
 * - **named nowhere except as the operand of an object spread** -- never
 *   assigned, never member-assigned (`base.path = ...`), never passed to a call
 *   (`Object.assign(base, ...)`, `mutate(base)`), never captured by a closure,
 *   never exported, never read by a member. Any other occurrence of the name is
 *   a use this cannot follow, so it is a use that might write, and it is refused
 *   whole rather than argued about: an unrelated property called `base` costs a
 *   refusal the app answers by spelling the key, and that is the cheap side.
 *
 * Read off the whole tree rather than from the declaration forward, since a
 * function declared above it can still be called after it.
 *
 * @param parsed - The module.
 * @param name - The binding.
 * @returns The literal it holds, or `undefined` where that cannot be shown.
 */
export function sealedObject(parsed: ParsedModule, name: string): ObjectExpression | undefined {
  let cache = sealed.get(parsed);
  if (!cache) {
    cache = new Map();
    sealed.set(parsed, cache);
  }

  if (!cache.has(name)) {
    cache.set(name, sealedObjectOf(parsed, name));
  }

  return cache.get(name);
}

/** What `sealedObject()` answered per module and name, since the answer is a walk. */
const sealed = new WeakMap<ParsedModule, Map<string, ObjectExpression | undefined>>();

/**
 * `sealedObject()` as a function of a name alone, which is what `flatten()` takes.
 *
 * @param parsed - The module the names are in.
 * @returns The resolver.
 */
export function sealedResolver(
  parsed: ParsedModule
): (name: string) => ObjectExpression | undefined {
  return (name) => sealedObject(parsed, name);
}

/**
 * `spellingOf()` over what this module can show: a spread of a `const` that is
 * only ever spread is its literal's members, and a spread of one that visibly
 * holds no `key` is not a spread that may carry it.
 *
 * The one place the two resolvers are handed to `spellingOf()`, so the schema's
 * `commands`, `locales` and `baseDir`, a placeholder's eight keys and its nested
 * `commands`, and what a routed module declares cannot come to read a spread
 * differently (SIG-730).
 *
 * @param parsed - The module the object is in.
 * @param object - The object literal.
 * @param key - The key in question.
 * @param computed - Whether a computed key that may be `key` is a carrier.
 * @returns What `spellingOf()` answers.
 */
export function spellingIn(
  parsed: ParsedModule,
  object: ObjectExpression,
  key: string,
  computed = false
): ReturnType<typeof spellingOf> {
  return spellingOf(object, key, sealedResolver(parsed), computed, lacksResolver(parsed));
}

/** What `lacksResolver()` answered per module, name and key. */
const lacking = new WeakMap<ParsedModule, Map<string, boolean>>();

/**
 * Whether a name is a same-module `const` whose object literal visibly holds no
 * `key`, and that nothing in the module can have written one to (SIG-730).
 *
 * `sealedObject()` answers the larger question -- what the const holds, as far as
 * it can be read, which is a reason to bake a value out of it. This is the
 * smaller one, and the one that may be answered for a const `sealedObject()` gives
 * up on: a spread of an object that spells no `commands` cannot replace one, and
 * saying it may is a warning about nothing. It stays a **question about one
 * key**, which is why it can be answered for a const that holds an array under
 * another or is read for another. The binding is
 *
 * - a `const` of the module's own that is not exported, and bound once, so a
 *   use of the name is the declaration's (`declaredObject()`);
 * - initialized with an object literal whose members, read as the object they
 *   make, do not spell `key` -- no property, no `__proto__` (which a spread
 *   does not copy and a member write could use), no accessor of any key, which
 *   runs when it is spread and does what the build cannot read, and no spread or computed
 *   key that may carry it, a spread of a name inside it included, which is not
 *   looked into twice; and
 * - named nowhere except as an object spread's operand or as the object of a
 *   member access with a **different** static key that is not called, tagged or
 *   constructed. `base.options.push(x)` cannot write `commands`; `base.commands =
 *   x`, `base[k] = x`, `Object.assign(base, x)`, `mutate(base)` and
 *   `base.valueOf().commands = x` -- a called member is handed the object as
 *   `this` -- can, or might, and any of them keeps the warning. A member
 *   access of `key` is refused even where it only reads, which is the cheap side
 *   to be wrong on, as it is for `sealedObject()`.
 *
 * An imported or an exported base is not this module's to read, so it is
 * `undefined` here and still warns.
 *
 * @param parsed - The module.
 * @returns The question, per name and key.
 */
export function lacksResolver(parsed: ParsedModule): Lacks {
  return (name, key) => {
    let cache = lacking.get(parsed);
    if (!cache) {
      cache = new Map();
      lacking.set(parsed, cache);
    }

    const id = JSON.stringify([name, key]);
    let answer = cache.get(id);
    if (answer === undefined) {
      answer = lacksKey(parsed, name, key);
      cache.set(id, answer);
    }

    return answer;
  };
}

/**
 * The object literal of a same-module `const` whose keys are all visible, which
 * is what `warnUnbaked()` reads for a spread `sealedObject()` gave up on
 * (SIG-731).
 *
 * The refusal for a spread that may carry a `name`, `path` or `load` was the only
 * thing that reported what else such a const holds, since `flatten()` reads only
 * a const `sealedObject()` resolves; and it is decided per key and skipped for a
 * key the placeholder spells after the spread. So the keys are reported for any
 * const whose members are plain properties -- no accessor, spread or computed key
 * -- whatever it holds, and what a refusal also says is said twice at worst.
 *
 * @param parsed - The module.
 * @param name - The name that is spread.
 * @returns The literal, or `undefined` where the name is not such a const.
 */
export function visibleLiteral(parsed: ParsedModule, name: string): ObjectExpression | undefined {
  const object = declaredObject(parsed, name)?.object;
  return object &&
    flatten(object).every(
      (member) =>
        member.type !== 'SpreadElement' &&
        member.kind === 'init' &&
        propertyKey(member) !== undefined &&
        propertyKey(member) !== '__proto__'
    )
    ? object
    : undefined;
}

/**
 * The keys something writes to a same-module `const` by a member, anywhere in the
 * module (SIG-736).
 *
 * `visibleLiteral()` is what the const was declared as, and `shared.options = x`
 * puts a key on it that the literal never held. This is the occurrence scan
 * `lacksResolver()` asks, taken for every key at once rather than for one. It
 * lists the keys that are **written** -- assigned, updated or destructured into -- and not the ones that are read: `lacksResolver()` refuses
 * a read of its own key, which is the cheap side for a question about one key,
 * while a list that named every key somebody read would report a key the const
 * never held. A use the scan cannot follow -- a computed member (`shared[k] = x`), a call with the
 * const as an argument, a closure, a called member -- may write any key at all,
 * so no list of them exists and the answer is `undefined`: a caller asking for
 * the keys has to say what it does about a spread that may carry anything, and
 * `warnUnbaked()` says nothing for it, as for any spread it cannot read.
 *
 * @param parsed - The module.
 * @param name - The binding.
 * @returns The keys, or `undefined` where a use cannot be followed or the name is
 *   not a plain same-module `const` of an object literal.
 */
export function writtenKeys(parsed: ParsedModule, name: string): ReadonlySet<string> | undefined {
  const declared = declaredObject(parsed, name);
  if (!declared) {
    return undefined;
  }

  // `''` is the key whose accesses are refused, which no one writing a key to a
  // const means: every other static key is allowed, and the written ones collected
  const keys = new Set<string>();
  return onlySpread(parsed, name, declared.declarator, '', keys) ? keys : undefined;
}

function lacksKey(parsed: ParsedModule, name: string, key: string): boolean {
  const declared = declaredObject(parsed, name);
  if (!declared) {
    return false;
  }

  const spells = flatten(declared.object).some((member) =>
    member.type === 'SpreadElement' || unreadKey(member)
      ? mayCarry(member, key)
      : // a getter runs when the object is spread, and what a function does is not
        // read here: it is given up on whatever key it is called
        member.kind !== 'init' || propertyKey(member) === key || propertyKey(member) === '__proto__'
  );
  return !spells && onlySpread(parsed, name, declared.declarator, key);
}

/**
 * The object literals that are the schema when the build asks for the one that
 * declares `key`, which is `commands` for the command tree and `locales` for the
 * catalogs (SIG-728).
 *
 * The outermost literal that spells the key, read through a spread of a `const`
 * the resolver answers for -- so `{ ...base, run() {} }` with a sealed `base`
 * that carries the key is a schema, as it is to the runtime -- **less the
 * literals that are only a shared base**: the initializer of a `const` that is
 * named nowhere but as an object spread's operand, **where that spread is inside
 * another of the literals found**. That literal is a part of the schema that
 * spreads it and not a second one, and counting it made a module with a shared
 * base report `found 2 schemas` and read nothing. It is the occurrence half of
 * `sealedObject()` only: what the const holds is a separate question, and a base
 * whose `commands` is an object literal is not read through (SIG-725) but is
 * still not a schema. The spread is then reported by the readers a spread the
 * build cannot read already has.
 *
 * What is **not** dropped, and so is read as it was: a `let` or a `var`, an
 * exported `const`, a name bound twice, one that is assigned, passed, captured or
 * read by a member, and a base that is spread nowhere inside another literal
 * found -- including the `{ ...base, run() {} }` whose own literal does not
 * spell the key and cannot be seen to carry it, which leaves `base` the only
 * schema there is.
 *
 * Nor is anything a `commands` map or list holds, however it gets there: that is a
 * command, or a map of them (`commandParts()`, SIG-1537).
 *
 * One rule for the two readers that ask, since two answers to "which object is
 * the schema" is the defect this is for.
 *
 * @param parsed - The module.
 * @param key - The property to look for.
 * @param run - The literal behind the export the app runs, where it can be told.
 * @param settled - Whether that is what the export holds, so that an accessor of
 * `key` on it is the schema's.
 * @returns The schemas, in source order.
 */
export function schemasWith(
  parsed: ParsedModule,
  key: string,
  run?: ObjectExpression,
  settled = false
): ObjectExpression[] {
  const resolve = sealedResolver(parsed);
  const exported = exportedParts(parsed, key, resolve);
  if (run && settled) {
    exported.add(run);
  }
  const held = commandParts(parsed, run);
  const found = outermostWhere(
    parsed.program,
    (object) =>
      !held.has(object) &&
      (lastPlain(object, key, resolve) !== undefined ||
        (exported.has(object) && spellsAccessor(object, key)))
  );

  return found.filter((object) => {
    const declarator = parsed.program.body
      .flatMap((node) => (node.type === 'VariableDeclaration' ? node.declarations : []))
      .find((each) => each.init && literalOf(each.init as Expression, false) === object);
    if (declarator?.id.type !== 'Identifier') {
      return true;
    }

    const { name } = declarator.id;
    const declared = declaredObject(parsed, name);
    if (declared?.object !== object || !onlySpread(parsed, name, declared.declarator)) {
      return true;
    }

    // dropped only when **every** spread of it is inside a literal found: one
    // that is spread somewhere else is not known to be a part of a schema
    const inside = found.reduce(
      (count, other) => count + (other === object ? 0 : spreadsOf(other, name)),
      0
    );
    return inside === 0 || inside !== spreadsOf(parsed.program, name);
  });
}

/**
 * The object literals of a module that are part of a `commands` map or list: the
 * map or list itself and every entry in it, at any depth, whether it is written in
 * the schema or held by a `const` that is spread or named there (SIG-1537). None
 * of them is a schema, however many `commands` of its own an entry has.
 *
 * A literal the module exports, or hands `main()`, is never one, and nor is the
 * one behind the export the app runs: it is the schema.
 *
 * @param parsed - The module.
 * @param run - The literal behind the export the app runs, where it can be told.
 * @returns The literals.
 */
function commandParts(parsed: ParsedModule, run?: ObjectExpression): Set<ObjectExpression> {
  const held = new Set<ObjectExpression>();
  const names = new Set<string>();
  const pending: Expression[] = [];

  walk(parsed.program, (node) => {
    if (node.type === 'ObjectExpression') {
      for (const member of node.properties) {
        if (member.type === 'Property' && propertyKey(member) === 'commands') {
          pending.push(member.value as Expression);
        }
      }
    }
    return true;
  });

  const exported = new Set(exportedLiterals(parsed));
  if (run) {
    exported.add(run);
  }
  // what a call in the default export is handed may be what the app runs,
  // though nothing says which argument is
  const value = exportedAs(parsed, 'default');
  const call = value && unwrapShallow(value);
  for (const argument of call?.type === 'CallExpression' ? call.arguments : []) {
    if (argument.type === 'Identifier') {
      names.add(argument.name);
    }
  }

  for (const node of pending) {
    const value = unwrapShallow(node);
    if (value.type === 'Identifier') {
      // each name once, which is what stops consts that name each other
      if (!names.has(value.name)) {
        names.add(value.name);
        const init = constInit(parsed, value.name);
        // the map it is named in is not another use of it, whatever that is handed to
        if (init && !mayWriteTo(parsed, value.name, undefined, false)) {
          pending.push(init);
        }
      }
      continue;
    }

    if (value.type === 'ArrayExpression') {
      for (const element of value.elements) {
        if (element) {
          pending.push(element.type === 'SpreadElement' ? element.argument : element);
        }
      }
      continue;
    }

    const object = literalOf(node, true);
    if (object && !exported.has(object) && !held.has(object)) {
      held.add(object);
      // a map's entries. A command's own keys are walked too and lead nowhere a
      // schema could be that its `commands` above did not
      for (const member of object.properties) {
        pending.push(
          member.type === 'SpreadElement' ? member.argument : (member.value as Expression)
        );
      }
    }
  }

  return held;
}

/**
 * The commands and command maps of a module that spell `key`, which are no schema
 * but are in the bundle all the same.
 *
 * @param parsed - The module.
 * @param key - The property to look for.
 * @returns The literals.
 */
export function commandsWith(parsed: ParsedModule, key: string): ObjectExpression[] {
  const resolve = sealedResolver(parsed);
  return [...commandParts(parsed)].filter((object) => lastPlain(object, key, resolve));
}

/**
 * What the module-scope declaration of `name` is initialized with, where it is
 * the only binding of that name: a parameter or a local of the same name may be
 * what a map names, and there is no scope tree here to say.
 */
function initOf(parsed: ParsedModule, name: string): Expression | undefined {
  if (bindingSites(parsed).get(name) !== 1) {
    return undefined;
  }

  for (const node of parsed.program.body) {
    const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
    if (declaration?.type === 'VariableDeclaration') {
      for (const declarator of declaration.declarations) {
        if (declarator.id.type === 'Identifier' && declarator.id.name === name) {
          return declarator.init ?? undefined;
        }
      }
    }
  }
}

/**
 * The schema of a module: the one `schemasWith()` finds when it finds exactly
 * one, and where it finds more, the one the app runs when that can be told
 * (SIG-737, SIG-1537). Otherwise none.
 *
 * Where `findSchema()` followed a named export here, the app runs the literal
 * behind that export and no other. Otherwise it is the one among
 * `exportedLiterals()` when that is exactly one, and, in a module with a default
 * export, only when it is the default: two exported literals are not chosen
 * between.
 *
 * Two literals that each declare `key` with nothing to choose between them are
 * two answers to "which object does the app run", and reading the first by source
 * order is choosing by accident, so no reader reads either. One rule for the
 * readers that ask, since `readAppCommands()` had it and `readAppCatalogs()`
 * took `schemas[0]`.
 *
 * @param parsed - The module.
 * @param key - The property to look for.
 * @param followed - What `findSchema()` answered, where this is the module it
 * sent the reader to.
 * @returns The schema, where there is one, and every candidate, in source order.
 * Literals left out because the app's own visibly declares no `key` are in
 * `ignored`: the module still holds what they name.
 */
export function soleSchemaWith(
  parsed: ParsedModule,
  key: string,
  followed: { readonly ambiguous?: true; readonly export?: string } = {}
): {
  schema: ObjectExpression | undefined;
  schemas: ObjectExpression[];
  ignored?: ObjectExpression[];
  undecided?: true;
  unsettled?: true;
} {
  // the export followed here, where one was, or the one the built app would read
  // as `default ?? schema` reads them, so a default of nothing is no default
  const present = (each: string) => {
    const value = exportedAs(parsed, each);
    return value === undefined ? reExports(parsed, each) : !isNothing(value);
  };
  let name = followed.export;
  if (name === undefined || (name === 'default' && !present(name))) {
    name = ['default', 'schema'].find(present) ?? name;
  }
  // an `export *` may supply the `schema`, unless a `main()` call here says what
  // the app runs and the star is likelier of helpers
  if (name === undefined && reExportsAll(parsed) && !appValues(parsed, undefined).length) {
    name = 'schema';
  }
  const { literal, opaque, settled } =
    followed.ambiguous || name === undefined
      ? { literal: undefined, opaque: false, settled: false }
      : exportedLiteral(parsed, name);

  const schemas = schemasWith(parsed, key, literal, settled);
  const [only] = schemas;
  if (schemas.length < 2) {
    if (!only || followed.ambiguous || only === literal) {
      return { schema: only, schemas };
    }
    // the app's export is an object that visibly has no `key`, so another one
    // that has it is not the schema (SIG-1539)
    if (literal && settled && !opaque && declaresNone(parsed, literal, key)) {
      return { schema: undefined, schemas: [], ignored: schemas };
    }
    // another literal is taken only where what the app runs leads to it, and to
    // none that declares `key` and was counted as a command. A command map, a
    // command without `key` and one written inside the literal left are none of
    // those. Without an export there is nothing to lead from, unless one was
    const dropped = [...commandParts(parsed, literal)].filter(
      (object) =>
        (object.start < only.start || object.end > only.end) &&
        (lastPlain(object, key, sealedResolver(parsed)) !== undefined ||
          spellsAccessor(object, key))
    );
    if (
      (name !== undefined || dropped.length) &&
      !leadsOnlyTo(parsed, appValues(parsed, name), only, new Set(dropped))
    ) {
      return { schema: undefined, schemas, undecided: true };
    }
    return { schema: only, schemas };
  }

  // an export that another object may have been put behind chooses nothing
  if (followed.ambiguous) {
    return { schema: undefined, schemas };
  }
  if (literal && !settled) {
    return { schema: undefined, schemas, unsettled: true };
  }

  // the app's own literal is known and visibly declares none, so the others are
  // not its schema, however many there are
  if (literal && !opaque && !schemas.includes(literal) && declaresNone(parsed, literal, key)) {
    return { schema: undefined, schemas: [], ignored: schemas };
  }

  let run: ObjectExpression[];
  if (name !== undefined && name !== 'default') {
    run = schemas.filter((schema) => schema === literal);
  } else {
    run = schemas.filter(
      (schema) => schema === literal || exportedLiterals(parsed).includes(schema)
    );
    // another literal exported beside an export nothing can read is not the app's
    if (name === 'default' && run[0] !== literal) {
      run = [];
    }
    if (name === undefined && run[0] && mayBeReplaced(parsed, run[0])) {
      return { schema: undefined, schemas, unsettled: true };
    }
  }
  return { schema: run.length === 1 ? run[0] : undefined, schemas };
}

/** Whether a module has an `export * from` of values, which names nothing it exports. */
function reExportsAll(parsed: ParsedModule): boolean {
  return parsed.program.body.some(
    (node) =>
      node.type === 'ExportAllDeclaration' && node.exported === null && node.exportKind !== 'type'
  );
}

/** Whether a module exports a name from another file, whose value is not read here. */
function reExports(parsed: ParsedModule, name: string): boolean {
  const names = (exported: Node) =>
    ((exported as { name?: string }).name ?? (exported as { value?: string }).value) === name;
  return parsed.program.body.some((node) =>
    node.type === 'ExportAllDeclaration'
      ? node.exported !== null && names(node.exported)
      : node.type === 'ExportNamedDeclaration' &&
        node.source !== null &&
        node.specifiers.some((each) => names(each.exported))
  );
}

/** Whether an expression visibly reads as `null` or `undefined`. */
function isNothing(value: Node): boolean {
  const node = unwrapShallow(value as Expression);
  return (
    (node.type === 'Identifier' && node.name === 'undefined') ||
    (node.type === 'Literal' && node.raw === 'null') ||
    (node.type === 'UnaryExpression' && node.operator === 'void')
  );
}

/** The function or class a module declares under an export's name, where it does. */
function declaredAs(parsed: ParsedModule, name: string): Node | undefined {
  for (const node of parsed.program.body) {
    const declaration =
      node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration'
        ? (node.declaration as Node | null)
        : node;
    if (
      (declaration?.type === 'FunctionDeclaration' || declaration?.type === 'ClassDeclaration') &&
      (name === 'default'
        ? node.type === 'ExportDefaultDeclaration'
        : declaration.id?.name === name)
    ) {
      return declaration;
    }
  }
  return undefined;
}

/**
 * What the app runs: the export under a name, or, where the module has none, what
 * it hands `main()`.
 */
function appValues(parsed: ParsedModule, name: string | undefined): Node[] {
  if (name !== undefined) {
    // a function or class exported where it is declared has no value of its own
    const value = exportedAs(parsed, name) ?? declaredAs(parsed, name);
    return value ? [value] : [];
  }

  const mains = importBindings(parsed, RUNTIME, 'main');
  const values: Node[] = [];
  walk(parsed.program, (node) => {
    if (node.type === 'CallExpression' && calleeName(node.callee, mains) !== undefined) {
      const [first] = node.arguments;
      if (first) {
        const bare = unwrapShallow(first as Expression);
        const schema =
          bare.type === 'ObjectExpression'
            ? bare.properties.find(
                (member) => member.type === 'Property' && propertyKey(member) === 'schema'
              )
            : undefined;
        values.push(schema?.type === 'Property' ? schema.value : first);
      }
    }
    return true;
  });
  return values;
}

/** The name a member expression reads, where it is written out. */
function memberName(node: MemberExpression): string | undefined {
  if (!node.computed) {
    return node.property.type === 'Identifier' ? node.property.name : undefined;
  }
  const key = unwrapShallow(node.property as Expression);
  return key.type === 'Literal' && typeof key.value === 'number'
    ? String(key.value)
    : literalString(key);
}

/** What a module binds to each name, and to each member of one written later. */
interface Bound {
  readonly names: ReadonlyMap<string, readonly Node[]>;
  readonly members: ReadonlyMap<string, readonly Node[]>;
  /** What `membersNamed()` has answered, which is what stops names that lead back. */
  readonly answered: Map<Node, Map<string, Node[]>>;
}

/**
 * What a member of an expression may be: what an object literal, an array or a
 * class it comes to writes under the name, or a later write of it. A method or a
 * getter is its function, whose returns are what is followed.
 */
function membersNamed(value: Node, name: string, bound: Bound): readonly Node[] {
  let answers = bound.answered.get(value);
  if (!answers) {
    bound.answered.set(value, (answers = new Map()));
  }
  const known = answers.get(name);
  if (known) {
    return known;
  }
  const found: Node[] = [];
  answers.set(name, found);

  const seen = new Set<Node>();
  const pending: Node[] = [value];
  while (pending.length) {
    const node = unwrapShallow(pending.pop() as Expression) as Node;
    if (seen.has(node)) {
      continue;
    }
    seen.add(node);
    if (node.type === 'Identifier') {
      pending.push(...(bound.names.get(node.name) ?? []));
      found.push(...(bound.members.get(`${node.name}.${name}`) ?? []));
    } else if (node.type === 'NewExpression') {
      pending.push(node.callee);
    } else if (node.type === 'MemberExpression') {
      const read = memberName(node);
      if (read !== undefined) {
        pending.push(...membersNamed(node.object, read, bound));
      }
    } else if (node.type === 'ArrayExpression') {
      const element = node.elements[Number(name)];
      if (element) {
        found.push(element);
      }
    } else if (node.type === 'ObjectExpression') {
      for (const member of node.properties) {
        if (member.type === 'SpreadElement') {
          pending.push(member.argument);
        } else if (propertyKey(member) === name) {
          found.push(member.value);
        }
      }
    } else if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
      if (node.superClass) {
        pending.push(node.superClass);
      }
      for (const member of node.body.body) {
        if (member.type !== 'MethodDefinition' && member.type !== 'PropertyDefinition') {
          continue;
        }
        if (member.type === 'MethodDefinition' && member.kind === 'constructor') {
          walk(member.value, (inside) => {
            if (
              inside.type === 'AssignmentExpression' &&
              inside.left.type === 'MemberExpression' &&
              inside.left.object.type === 'ThisExpression' &&
              memberName(inside.left) === name
            ) {
              found.push(inside.right);
            }
            return true;
          });
        } else if (member.key.type === 'Identifier' && member.key.name === name && member.value) {
          found.push(member.value);
        }
      }
    }
  }
  return found;
}

/**
 * What reading a member of an expression leads to beside what `membersNamed()`
 * finds: a call's arguments, say, which its result may hold. An object literal is
 * not one of them, since one property of it is none of the others and not the
 * object; nor is an array whose element is read by its index.
 */
function holdersOf(value: Node, name: string, bound: Bound): readonly Node[] {
  const found: Node[] = [];
  const seen = new Set<Node>();
  const pending: Node[] = [value];
  while (pending.length) {
    const node = unwrapShallow(pending.pop() as Expression) as Node;
    if (seen.has(node)) {
      continue;
    }
    seen.add(node);
    const read = node.type === 'MemberExpression' ? memberName(node) : undefined;
    if (node.type === 'Identifier') {
      pending.push(...(bound.names.get(node.name) ?? []));
    } else if (node.type === 'MemberExpression' && read !== undefined) {
      pending.push(node.object, ...membersNamed(node.object, read, bound));
    } else if (node.type === 'ObjectExpression') {
      for (const member of node.properties) {
        if (member.type === 'SpreadElement') {
          pending.push(member.argument);
        }
      }
    } else if (node.type !== 'ArrayExpression' || !/^\d+$/.test(name)) {
      found.push(node);
    }
  }
  return found;
}

/** Whether a function names `this`. */
function namesThis(node: Node): boolean {
  let found = false;
  if (/Function/.test(node.type)) {
    walk(node, (inside) => {
      found ||= inside.type === 'ThisExpression';
      return !found;
    });
  }
  return found;
}

/** The `const` of `name` wherever it is, when the binding is the only one of its name. */
function declaratorAnywhere(parsed: ParsedModule, name: string): VariableDeclarator | undefined {
  if (bindingSites(parsed).get(name) !== 1) {
    return undefined;
  }
  let found: VariableDeclarator | undefined;
  walk(parsed.program, (node) => {
    if (node.type === 'VariableDeclaration' && node.kind === 'const') {
      found ??= node.declarations.find(
        (each) => each.id.type === 'Identifier' && each.id.name === name
      );
    }
    return !found;
  });
  return found;
}

function isFreeze(callee: Node): boolean {
  return (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    callee.object.name === 'Object' &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'freeze'
  );
}

function isObjectAssign(callee: Node): boolean {
  return (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    callee.object.name === 'Object' &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'assign'
  );
}

/**
 * Whether what the app runs leads to one literal and to none of those
 * counted as commands: through names, the arguments of calls, what a function
 * returns and what an object spreads. A property of an object is followed only
 * where it is the one read, since what an object holds is not what it is.
 */
function leadsOnlyTo(
  parsed: ParsedModule,
  roots: readonly Node[],
  target: ObjectExpression,
  others: ReadonlySet<ObjectExpression>
): boolean {
  // what each name is bound to: a declaration or an assignment anywhere
  const names = new Map<string, Node[]>();
  const members = new Map<string, Node[]>();
  const bound: Bound = { answered: new Map(), members, names };
  const add = (into: Map<string, Node[]>, key: string, value: Node): void => {
    const list = into.get(key);
    if (list) {
      list.push(value);
    } else {
      into.set(key, [value]);
    }
  };
  // what a pattern takes a name from is a member of what it is matched against
  const read = (object: Node, name: string): Node =>
    ({
      computed: false,
      object,
      property: { name, type: 'Identifier' },
      type: 'MemberExpression',
    }) as unknown as Node;
  const bind = (id: Node | null | undefined, value: Node | null | undefined): void => {
    if (!id || !value) {
      return;
    }
    if (id.type === 'Identifier') {
      add(names, id.name, value);
    } else if (id.type === 'AssignmentPattern') {
      bind(id.left, value);
    } else if (id.type === 'ObjectPattern') {
      for (const property of id.properties) {
        const key = property.type === 'Property' ? propertyKey(property as never) : undefined;
        if (property.type === 'Property' && key !== undefined) {
          bind(property.value as Node, read(value, key));
        }
      }
    } else if (id.type === 'ArrayPattern') {
      id.elements.forEach((element, i) => bind(element as Node | null, read(value, String(i))));
    } else if (id.type === 'MemberExpression' && id.object.type === 'Identifier') {
      const name = memberName(id);
      if (name !== undefined) {
        add(members, `${id.object.name}.${name}`, value);
      }
    }
  };
  walk(parsed.program, (node) => {
    if (node.type === 'VariableDeclarator') {
      bind(node.id, node.init);
    } else if (node.type === 'AssignmentExpression') {
      bind(node.left, node.right);
    } else if (node.type === 'CallExpression' && isObjectAssign(node.callee)) {
      // what `Object.assign()` copies into a name is part of what it holds
      const [into, ...from] = node.arguments;
      for (const each of from) {
        bind(into as Node, each);
      }
    } else if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') {
      bind(node.id, node);
    }
    return true;
  });

  const seen = new Set<Node>();
  const pending: Node[] = [...roots];
  let found = false;
  while (pending.length) {
    const node = pending.pop()!;
    if (seen.has(node)) {
      continue;
    }
    seen.add(node);
    if (node === target) {
      found = true;
    } else if (node.type === 'ObjectExpression' && others.has(node)) {
      return false;
    }

    switch (node.type) {
      case 'Identifier':
        pending.push(...(names.get(node.name) ?? []));
        break;
      case 'ObjectExpression':
        for (const member of node.properties) {
          if (member.type === 'SpreadElement') {
            pending.push(member.argument);
          }
        }
        break;
      case 'ArrayExpression':
        for (const element of node.elements) {
          if (element) {
            pending.push(element);
          }
        }
        break;
      case 'CallExpression':
      case 'NewExpression':
        pending.push(node.callee, ...node.arguments);
        break;
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
      case 'FunctionDeclaration':
        if (node.body && node.body.type !== 'BlockStatement') {
          pending.push(node.body);
        } else if (node.body) {
          walk(node.body, (inside) => {
            if (inside.type === 'ReturnStatement' && inside.argument) {
              pending.push(inside.argument);
            }
            return !/Function/.test(inside.type);
          });
        }
        break;
      case 'ConditionalExpression':
        pending.push(node.consequent, node.alternate);
        break;
      case 'LogicalExpression':
        pending.push(node.left, node.right);
        break;
      case 'SequenceExpression':
        pending.push(node.expressions.at(-1)!);
        break;
      case 'AssignmentExpression':
        pending.push(node.right);
        break;
      case 'MemberExpression': {
        const name = memberName(node);
        if (name === undefined) {
          pending.push(node.object);
          break;
        }
        const held = membersNamed(node.object, name, bound);
        // a method that names `this` may hand back the object it is called on
        pending.push(
          ...held,
          ...(held.some(namesThis) ? [node.object] : holdersOf(node.object, name, bound))
        );
        break;
      }
      case 'SpreadElement':
      case 'AwaitExpression':
        pending.push(node.argument);
        break;
      case 'ParenthesizedExpression':
      case 'ChainExpression':
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSNonNullExpression':
      case 'TSTypeAssertion':
      case 'TSInstantiationExpression':
        pending.push(node.expression);
        break;
    }
  }

  return found;
}

/**
 * What a module exports under a name: the expression of `export default`, the
 * value of `export const name`, or the local a specifier exports as it.
 */
function exportedAs(parsed: ParsedModule, name: string): Expression | undefined {
  for (const node of parsed.program.body) {
    if (name === 'default' && node.type === 'ExportDefaultDeclaration') {
      return node.declaration as Expression;
    }
    if (node.type !== 'ExportNamedDeclaration') {
      continue;
    }
    if (node.declaration?.type === 'VariableDeclaration') {
      const found = node.declaration.declarations.find(
        (each) => each.id.type === 'Identifier' && each.id.name === name
      );
      if (found?.init) {
        return found.init;
      }
    }
    const specifier = node.source
      ? undefined
      : node.specifiers.find(
          (each) =>
            ((each.exported as { name?: string }).name ??
              (each.exported as { value?: string }).value) === name
        );
    if (specifier) {
      return specifier.local as unknown as Expression;
    }
  }
}

/** Whether nothing in a literal, spread or computed, may carry `key`. */
function declaresNone(parsed: ParsedModule, literal: ObjectExpression, key: string): boolean {
  const lacks = lacksResolver(parsed);
  return !flatten(literal, sealedResolver(parsed)).some((member) => mayCarry(member, key, lacks));
}

/**
 * The object literal behind an export, through names that name one another and
 * one-argument calls over them.
 *
 * It is `settled` where every name on the way is a `const` that is only read
 * (`onlyRead()`), so the literal is what the module exports. Where it is not, the
 * literal is only the one the names were first given.
 */
function exportedLiteral(
  parsed: ParsedModule,
  name: string
): { literal: ObjectExpression | undefined; opaque: boolean; settled: boolean } {
  const names = new Set<string>();
  // whether a call that may make another object stands between
  const identity = importBindings(parsed, RUNTIME, 'command');
  let opaque = false;
  // the arguments of the one-argument calls on the way
  const handed = new Set<unknown>();
  // `export let app = {…}` answers with the literal, and is a binding all the same
  for (const node of parsed.program.body) {
    if (
      node.type === 'ExportNamedDeclaration' &&
      node.declaration?.type === 'VariableDeclaration' &&
      node.declaration.declarations.some(
        (each) => each.id.type === 'Identifier' && each.id.name === name
      )
    ) {
      names.add(name);
    }
  }

  let value = exportedAs(parsed, name);
  let literal: ObjectExpression | undefined;
  while (value) {
    literal = literalOf(value, true);

    // every one-argument call `literalOf()` looks through
    for (let called = unwrapShallow(value); called.type === 'CallExpression';) {
      if (called.arguments.length !== 1) {
        break;
      }
      opaque ||= calleeName(called.callee, identity) === undefined;
      called = unwrapShallow(called.arguments[0] as Expression);
    }

    let inner = unwrapShallow(value);
    if (inner.type === 'CallExpression' && inner.arguments.length === 1) {
      opaque ||= calleeName(inner.callee, identity) === undefined;
      inner = unwrapShallow(inner.arguments[0] as Expression);
      handed.add(inner);
    }
    if (literal || inner.type !== 'Identifier' || names.has(inner.name)) {
      break;
    }
    names.add(inner.name);
    value = initOf(parsed, inner.name);
  }

  const settled = [...names].every((each) => onlyRead(parsed, each, handed));
  return { literal, opaque, settled };
}

/**
 * Whether a literal is held by a name that is not only read.
 */
function mayBeReplaced(parsed: ParsedModule, literal: ObjectExpression): boolean {
  return parsed.program.body.some((node) => {
    const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
    return (
      declaration?.type === 'VariableDeclaration' &&
      declaration.declarations.some(
        (each) =>
          each.id.type === 'Identifier' &&
          each.init &&
          literalOf(each.init as Expression, true) === literal &&
          !onlyRead(parsed, each.id.name, new Set())
      )
    );
  });
}

/** Allows what a `commands` map or list names as an entry of it, at any depth. */
function entries(value: Expression, allow: (value: Node) => void, allowed: Set<unknown>): void {
  const bare = unwrapShallow(value);
  if (bare.type === 'ArrayExpression') {
    for (const element of bare.elements) {
      if (element && element.type !== 'SpreadElement') {
        entries(element as Expression, allow, allowed);
      } else if (element) {
        spreadEntries(element.argument, allow, allowed);
      }
    }
  } else if (bare.type === 'ObjectExpression') {
    for (const property of bare.properties) {
      if (property.type === 'Property') {
        if (property.shorthand) {
          allowed.add(property.key);
        }
        entries(property.value as Expression, allow, allowed);
      } else {
        spreadEntries(property.argument, allow, allowed);
      }
    }
  } else {
    allow(bare);
  }
}

/** The entries of a list or a map written where it is spread. A name spread is read elsewhere. */
function spreadEntries(
  value: Expression,
  allow: (value: Node) => void,
  allowed: Set<unknown>
): void {
  const { type } = unwrapShallow(value);
  if (type === 'ArrayExpression' || type === 'ObjectExpression') {
    entries(value, allow, allowed);
  }
}

/**
 * The `Object` functions that neither write what they are handed nor give out
 * what it holds, which `entries()` and `values()` do.
 */
const OBJECT_READERS = /^(freeze|hasOwn|keys)$/;

/** The keys under which a schema holds what the build reads out of it. */
const CARRIED: ReadonlySet<string> = new Set(['commands', 'features', 'locales']);

/**
 * Whether a name is a `const` that every occurrence of only reads, so that what
 * it was declared as is what it holds (SIG-1537).
 *
 * `onlySpread()` with the reads a schema is ordinarily put to as well: exporting
 * it, naming it an entry of a `commands` map or list, handing it to `main()`, `console`, `JSON.stringify()` or a reader of
 * `Object`, comparing it, taking a member or a destructured key that is not one
 * the build reads, and giving it another `const` name, which is held to the same.
 * Any other occurrence may write to it.
 *
 * @param parsed - The module.
 * @param name - The binding.
 * @param handed - Occurrences the caller follows itself.
 * @param seen - The names already asked about, which other names lead back to.
 * @param carried - The keys the build reads the values of.
 * @returns Whether it is.
 */
function onlyRead(
  parsed: ParsedModule,
  name: string,
  handed: ReadonlySet<unknown>,
  seen = new Set<string>(),
  carried = CARRIED
): boolean {
  if (seen.has(name)) {
    return true;
  }
  seen.add(name);

  const declarator = constDeclarator(parsed, name);
  if (!declarator) {
    return false;
  }

  const mains = importBindings(parsed, RUNTIME, 'main');
  const aliases: string[] = [];
  const unread = new Set<unknown>();

  const only = onlySpread(parsed, name, declarator, undefined, undefined, (node, allowed) => {
    const allow = (value: Node | null | undefined): void => {
      const bare = value ? unwrapShallow(value as Expression) : undefined;
      if (bare?.type === 'Identifier' && bare.name === name) {
        allowed.add(bare);
      }
    };
    for (const each of handed) {
      allowed.add(each);
    }

    switch (node.type) {
      case 'ExportDefaultDeclaration':
        allow(node.declaration as Expression);
        break;
      case 'ExportNamedDeclaration':
        if (!node.source) {
          for (const specifier of node.specifiers) {
            allowed.add(specifier.local);
            allowed.add(specifier.exported);
          }
        }
        break;
      case 'TSTypeQuery':
        allowed.add(node.exprName);
        break;
      case 'UnaryExpression':
        if (node.operator === 'delete') {
          unread.add(node.argument);
        } else {
          allow(node.argument);
        }
        break;
      case 'BinaryExpression':
        allow(node.left as Expression);
        allow(node.right);
        break;
      case 'AssignmentExpression':
      case 'ForInStatement':
      case 'ForOfStatement':
        writeTargets(node.left, unread);
        break;
      case 'UpdateExpression':
        unread.add(node.argument);
        break;
      case 'ObjectExpression':
        for (const property of node.properties) {
          if (property.type !== 'Property') {
            continue;
          }
          if (!property.computed && !property.shorthand) {
            allowed.add(property.key);
          }
          if (propertyKey(property) === 'commands') {
            entries(property.value as Expression, allow, allowed);
          }
        }
        break;
      case 'TaggedTemplateExpression':
        unread.add(calleeOf(node));
        break;
      case 'NewExpression':
        unread.add(calleeOf(node));
        break;
      case 'CallExpression': {
        const callee = calleeOf(node);
        unread.add(callee);
        if (calleeName(node.callee, mains) !== undefined) {
          for (const argument of node.arguments) {
            allow(argument as Expression);
            const bare = unwrapShallow(argument as Expression);
            for (const property of bare.type === 'ObjectExpression' ? bare.properties : []) {
              if (property.type === 'Property') {
                allow(property.key as Expression);
                allow(property.value as Expression);
              }
            }
          }
        } else if (
          callee.type === 'MemberExpression' &&
          callee.object.type === 'Identifier' &&
          callee.property.type === 'Identifier' &&
          (callee.object.name === 'console' ||
            (callee.object.name === 'JSON' && callee.property.name === 'stringify') ||
            (callee.object.name === 'Object' && OBJECT_READERS.test(callee.property.name)))
        ) {
          for (const argument of node.arguments) {
            let bare = unwrapShallow(argument as Expression);
            while (bare.type === 'MemberExpression') {
              bare = unwrapShallow(bare.object as Expression);
            }
            allow(bare);
          }
        }
        break;
      }
      case 'MemberExpression': {
        if (!node.computed) {
          allowed.add(node.property);
        }
        const key = staticKey(node);
        if (key !== undefined && !carried.has(key) && key !== '__proto__' && !unread.has(node)) {
          allow(node.object as Expression);
        }
        break;
      }
      case 'VariableDeclarator': {
        const { id, init } = node;
        if (id.type === 'Identifier') {
          const bare = init ? unwrapShallow(init as Expression) : undefined;
          if (bare?.type === 'Identifier' && bare.name === name) {
            aliases.push(id.name);
            allowed.add(bare);
          }
        } else if (
          id.type === 'ObjectPattern' &&
          id.properties.every(
            (each) =>
              each.type === 'Property' &&
              !each.computed &&
              each.key.type === 'Identifier' &&
              !carried.has(each.key.name)
          )
        ) {
          allow(init as Expression);
        }
        break;
      }
    }
  });

  return only && aliases.every((each) => onlyRead(parsed, each, handed, seen, carried));
}

/** What a command in a `commands` map or list holds that the build reads by value. */
const COMMAND_CARRIED: ReadonlySet<string> = new Set([...CARRIED, 'alias']);

/**
 * What a value in a `commands` map or list comes to: itself, or what a `const`
 * it names holds (SIG-1538).
 *
 * A string is followed through any `const`, and an object literal through ones
 * that are only read (`onlyRead()`). Where neither is so, `bare` says whether
 * the command visibly has no subcommands to lose.
 *
 * @param parsed - The module.
 * @param value - The value in the map or list.
 * @returns What it holds, or `value` itself with `bare`.
 */
export function heldCommand(
  parsed: ParsedModule,
  value: Expression
): { readonly bare: boolean; readonly value: Expression } {
  const names: string[] = [];
  let node = unwrapShallow(value);
  if (isNothing(node)) {
    return { bare: true, value };
  }
  while (node.type === 'Identifier') {
    const declarator = constDeclarator(parsed, node.name);
    // one declared after it is used cannot be read there, which also ends a
    // literal that names itself
    if (!declarator?.init || declarator.end > node.start) {
      // a `const` of a function, or one declared below the function that uses
      // it, is not followed, though it may still visibly have none
      const found = declaratorAnywhere(parsed, node.name)?.init;
      const bare =
        found !== undefined &&
        found !== null &&
        !mayWriteTo(parsed, node.name) &&
        declaresNoCommands(parsed, found);
      return { bare, value };
    }
    names.push(node.name);
    node = unwrapShallow(declarator.init);
  }

  if (literalString(node) !== undefined) {
    return { bare: true, value: node };
  }

  // a call a name holds may add subcommands to what it is handed
  if (
    names.length &&
    node.type === 'CallExpression' &&
    calleeName(node.callee, importBindings(parsed, RUNTIME, 'command')) === undefined &&
    !isFreeze(node.callee)
  ) {
    return { bare: false, value };
  }

  const object = objectLiteral(node);
  if (
    object &&
    names.every((name) => onlyRead(parsed, name, new Set(), new Set(), COMMAND_CARRIED))
  ) {
    return { bare: true, value: node };
  }

  // one that is written, or handed on, may be given subcommands
  const written = names.some((name) => mayWriteTo(parsed, name));
  return { bare: !written && declaresNoCommands(parsed, node), value };
}

/** What `declaresNoCommands()` has answered, so that a chain of names is read once. */
const bareValues = new WeakMap<Node, boolean>();

/** Whether a command's value visibly has no `commands`. */
function declaresNoCommands(parsed: ParsedModule, value: Expression): boolean {
  const node = unwrapShallow(value);
  let bare = bareValues.get(node);
  if (bare === undefined) {
    // a const that names itself is asked about again before it is answered, and
    // may have some as far as that goes
    bareValues.set(node, false);
    bareValues.set(node, (bare = hasNoCommands(parsed, node)));
  }
  return bare;
}

function hasNoCommands(parsed: ParsedModule, node: Expression): boolean {
  if (node.type === 'ConditionalExpression') {
    return [node.consequent, node.alternate].every((each) => declaresNoCommands(parsed, each));
  }
  if (node.type === 'LogicalExpression') {
    // the left of `&&` is what decides, and brings nothing
    return (
      (node.operator === '&&' || declaresNoCommands(parsed, node.left as Expression)) &&
      declaresNoCommands(parsed, node.right)
    );
  }
  if (node.type === 'Identifier') {
    return node.name === 'undefined' || heldCommand(parsed, node).bare;
  }
  if (node.type === 'Literal') {
    return true;
  }

  const object = objectLiteral(node);
  return (
    object !== undefined &&
    !flatten(object, sealedResolver(parsed)).some((member) =>
      member.type !== 'SpreadElement' && !member.computed
        ? propertyKey(member) === 'commands'
        : mayCarry(member, 'commands', lacksResolver(parsed))
    )
  );
}

/**
 * Whether an object spells `key` as a getter or a method (SIG-734, SIG-735).
 *
 * The runtime reads a getter, so such a literal is a schema with the key, and the
 * build cannot read what it returns. Left unclaimed, a schema whose only `commands`
 * was a getter was `no "commands" found in this module` and one whose only
 * `locales` was one was not looked at at all, so `sigil check` said `no problems
 * found`. A **setter** alone is not claimed: the runtime reads `undefined` from it,
 * so the app has no such key and saying it has one would be false. `lastPlain()` is
 * the other half of the same question and is asked first by the caller.
 *
 * Asked only of `exportedParts()`, because a plain `commands` is claimed wherever a
 * literal writes one and a method named `commands` is a far commoner thing to write
 * in a helper (review).
 *
 * Read off `flatten()`'s list, the one definition of what an object literal
 * spells, so `get ['commands']() {}` is a getter of `commands` as `['path']` is
 * `path` everywhere else, and a spread of a literal written in place is what
 * that literal holds (SIG-738).
 */
function spellsAccessor(object: ObjectExpression, key: string): boolean {
  return flatten(object).some((member) => isAccessorOf(member, key));
}

/** Whether a member is a getter or a method of `key`; a setter is not, see above. */
function isAccessorOf(member: ObjectExpression['properties'][number], key: string): boolean {
  return (
    member.type !== 'SpreadElement' &&
    propertyKey(member) === key &&
    (member.kind === 'get' || member.method)
  );
}

/**
 * The first getter or method of `key` in the module that `schemasWith()` did not
 * claim, for a reader that found no schema with `key` at all (SIG-738).
 *
 * An accessor is claimed only in what `exportedParts()` follows, so one in a shape
 * it does not -- a `let`, a wrapper called with two arguments, a spread of a
 * conditional -- left the build saying `no "commands" found` about a module that
 * visibly spells them. Saying where it is, and that it was not taken for the
 * schema, is what lets the author tell a helper from the schema the build missed.
 * It names nothing more than that, since which of the two it is cannot be known
 * here.
 *
 * @param parsed - The module.
 * @param key - The property to look for.
 * @returns The member, in source order, or `undefined` when there is none.
 */
export function unclaimedAccessor(parsed: ParsedModule, key: string): Property | undefined {
  let found: Property | undefined;
  walk(parsed.program, (node) => {
    if (found) {
      return false;
    }
    if (node.type === 'ObjectExpression') {
      found = flatten(node).find((member): member is Property => isAccessorOf(member, key));
    }
    return !found;
  });
  return found;
}

/**
 * The literals that are the module's exported schema, or are spread straight into
 * it: what `exportedLiterals()` finds, and the `const` literals its own members
 * spread where it spells no plain `key` itself (SIG-734).
 *
 * The only objects an accessor or a method of `commands` or `locales` is claimed
 * for. A helper `{ get commands() {} }` anywhere else in the module is not a
 * schema, and calling it one would turn a working app into an error.
 */
function exportedParts(
  parsed: ParsedModule,
  key: string,
  resolve: (name: string) => ObjectExpression | undefined
): Set<ObjectExpression> {
  const parts = new Set<ObjectExpression>();
  // a base of a base is as much a part of the schema as the first, since the
  // runtime reads what the spreads copy at every level (SIG-738); `parts` is what
  // stops a cycle of consts spreading each other
  const pending = exportedLiterals(parsed);
  for (const object of pending) {
    if (parts.has(object)) {
      continue;
    }
    parts.add(object);

    // a base is a part of the schema only where what spreads it does not spell the
    // key plainly itself, which is the spelling that runs when it comes after
    if (lastPlain(object, key, resolve) !== undefined) {
      continue;
    }

    for (const member of object.properties) {
      const operand = member.type === 'SpreadElement' ? unwrapShallow(member.argument) : undefined;
      const base =
        operand?.type === 'Identifier' ? bindingObject(parsed, operand.name, false) : undefined;
      if (base) {
        pending.push(base);
      }
    }
  }

  return parts;
}

/**
 * What a call, `new` or tagged template calls, through a parenthesized optional
 * chain too, which `unwrapShallow()` does not look through and which keeps
 * `this`: `(mixin?.valueOf)()`.
 */
function calleeOf(node: Node): Expression {
  const call = node as unknown as { callee?: Expression; tag?: Expression };
  let callee = unwrapShallow((call.tag ?? call.callee)!);
  while (callee.type === 'ChainExpression') {
    callee = unwrapShallow(callee.expression as Expression);
  }
  return callee;
}

/** How many object spreads of `name` there are anywhere inside a node. */
export function spreadsOf(inside: Node, name: string): number {
  let count = 0;
  walk(inside, (node) => {
    if (node.type === 'ObjectExpression') {
      for (const property of node.properties) {
        const operand =
          property.type === 'SpreadElement' ? unwrapShallow(property.argument) : undefined;
        if (operand?.type === 'Identifier' && operand.name === name) {
          count++;
        }
      }
    }
    return true;
  });
  return count;
}

/**
 * The keys whose **value** the build reads, which is what a shared array or
 * object can change under it: the eight a placeholder is read for, and the
 * `commands` it walks into. Nothing else's value is read -- `options`, `args`,
 * `examples`, `hooks`, `run` and custom data are named by `warnUnbaked()` and
 * their contents never looked at (SIG-725).
 */
const READ_AS_VALUE: ReadonlySet<string> = new Set([...PLACEHOLDER_KEYS, 'commands']);

/**
 * Whether a property's value is an array or an object literal **the build
 * reads**, which a spread shares with whatever mutates it.
 *
 * A spread is a shallow copy, so `{ ...base }.alias.push('x')` writes the
 * const's own array without the name ever being assigned (SIG-440, review) --
 * which only matters where the build read what the array held. A `base`
 * carrying `options: { ... }` is the most common shared base there is, and its
 * options are never read: a mutation of that object changes nothing the build
 * took off the placeholder, so refusing it protected nothing (SIG-725). The
 * keys are the set above and are asked **by what the build reads**, not by what
 * is plausible for a key to hold -- `desc: []` is refused too, though a runtime
 * refuses it as well. A computed key that is not a string or a number never reaches here,
 * since the member was already refused.
 */
function holdsReadObject(member: Property): boolean {
  const key = propertyKey(member);
  if (key === undefined || !READ_AS_VALUE.has(key)) {
    return false;
  }

  // asked as the readers ask it: the nested `commands` read looks through a
  // one-argument call, so `commands: command({ ... })` is read by reference as
  // well; no other key's does, and `desc: t({ ... })` shares nothing it reads
  const value = member.value as Expression;
  return (
    unwrapShallow(value).type === 'ArrayExpression' ||
    (key === 'commands' ? objectLiteral(value) : literalOf(value, false)) !== undefined
  );
}

/**
 * The string a module-scope `const` holds, when the binding is the only one of its
 * name. A string cannot be changed, so an exported one is read too.
 *
 * @param parsed - The module.
 * @param name - The binding.
 * @returns The string, or `undefined` where the name is not such a const.
 */
export function constString(parsed: ParsedModule, name: string): string | undefined {
  const init = constInit(parsed, name);
  return init ? literalString(init) : undefined;
}

/**
 * What a module-scope `const` was declared as, when the binding is the only one
 * of its name.
 *
 * @param parsed - The module.
 * @param name - The binding.
 * @returns The initializer, or `undefined` when the module has no such `const`.
 */
export function constInit(parsed: ParsedModule, name: string): Expression | undefined {
  return constDeclarator(parsed, name)?.init ?? undefined;
}

/** The module-scope `const` of `name`, when the binding is the only one of its name. */
function constDeclarator(parsed: ParsedModule, name: string): VariableDeclarator | undefined {
  if (bindingSites(parsed).get(name) !== 1) {
    return undefined;
  }

  return parsed.program.body
    .flatMap((node) => {
      const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
      return declaration?.type === 'VariableDeclaration' && declaration.kind === 'const'
        ? declaration.declarations
        : [];
    })
    .find((each) => each.id.type === 'Identifier' && each.id.name === name);
}

/**
 * The names a module-scope `const` binds, however it destructures, when each is
 * the only binding of its name.
 *
 * @param parsed - The module.
 * @param declarator - The declaration.
 * @returns The names, or `undefined` when it is no such `const`.
 */
export function constNames(
  parsed: ParsedModule,
  declarator: VariableDeclarator
): string[] | undefined {
  const isConst = parsed.program.body.some((node) => {
    const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
    return (
      declaration?.type === 'VariableDeclaration' &&
      declaration.kind === 'const' &&
      declaration.declarations.includes(declarator)
    );
  });
  const names: string[] = [];
  patternNames(declarator.id, names);
  return isConst && names.every((name) => bindingSites(parsed).get(name) === 1) ? names : undefined;
}

/**
 * The declaration of a module-scope `const` holding an object literal, when the
 * binding is the only one of its name -- which is what both questions about a
 * spread base start from.
 */
function declaredObject(
  parsed: ParsedModule,
  name: string
): { declarator: VariableDeclarator; object: ObjectExpression } | undefined {
  if (bindingSites(parsed).get(name) !== 1) {
    return undefined;
  }

  // the declaration itself, and only a plain one: `bindingObject()` also reads an
  // exported `const`, which is exactly what is refused here
  const declarator = parsed.program.body
    .flatMap((node) =>
      node.type === 'VariableDeclaration' && node.kind === 'const' ? node.declarations : []
    )
    .find((each) => each.id.type === 'Identifier' && each.id.name === name);
  const object = declarator ? bindingObject(parsed, name, false) : undefined;
  return declarator && object ? { declarator, object } : undefined;
}

function sealedObjectOf(parsed: ParsedModule, name: string): ObjectExpression | undefined {
  const declared = declaredObject(parsed, name);
  if (!declared) {
    return undefined;
  }

  const { declarator, object } = declared;

  // what a spread copies as it reads: an accessor is read at the spread and not
  // by the build, `__proto__` sets a prototype and copies nothing, a computed key
  // that is not a string or a number names nothing here, and a spread is another question
  const readable = flatten(object).every(
    (member) =>
      member.type !== 'SpreadElement' &&
      member.kind === 'init' &&
      propertyKey(member) !== undefined &&
      propertyKey(member) !== '__proto__' &&
      // a spread is a shallow copy, so a nested array or object is the very one
      // the const holds, handed to whoever the spread went to: `{ ...base }.alias`
      // can be pushed to without the name ever being written (SIG-440, review).
      // Only where the build reads what it holds (SIG-725)
      !holdsReadObject(member)
  );
  if (!readable) {
    return undefined;
  }

  return onlySpread(parsed, name, declarator) ? object : undefined;
}

/**
 * Whether a binding occurs nowhere but its declaration and as the operand of an
 * object spread, which is the half of `sealedObject()` that is about what can
 * happen to the object and not about what it holds (SIG-728).
 *
 * @param parsed - The module.
 * @param name - The binding.
 * @param declarator - Its declaration.
 * @param except - A key whose accesses are the only ones that matter, where the
 *   question is about one key: a member access of any other static key is then
 *   allowed too, unless it is called, tagged or constructed, which hands the
 *   object over as `this` (SIG-730).
 * @param written - Where to collect the static key of each member access that
 *   `except` allowed **and that is written** -- the target of an assignment, an
 *   update or a `for ... of`, or inside a destructuring one -- for the caller that
 *   wants to know which keys the const was given (SIG-736). One scan, so what
 *   counts as a use cannot differ between the two questions.
 * @param reads - Allows the occurrences a caller knows only read, as each node
 *   that may hold one is reached (SIG-1537).
 * @returns Whether every use of it is a spread, or one of those.
 */
function onlySpread(
  parsed: ParsedModule,
  name: string,
  declarator: VariableDeclarator,
  except?: string,
  written?: Set<string>,
  reads?: (node: Node, allowed: Set<unknown>) => void
): boolean {
  // every occurrence of the name but its declaration and an object spread's
  // operand is a use that might write -- or might hand the object to something
  // that does. A JSX name is an occurrence too (`<base.path />` reads a member),
  // and so is a spread above the declaration, which throws from source. A module
  // with `with` or a direct `eval` can bind or write any name without saying so
  const allowed = new Set<unknown>([declarator.id]);
  const called = new Set<unknown>();
  const targets = new Set<unknown>();
  let used = false;
  walk(parsed.program, (node) => {
    // before the parts of the node are visited
    reads?.(node, allowed);
    if (node.type === 'WithStatement') {
      used = true;
    } else if (written && ASSIGNING.has(node.type)) {
      // the member that is the target, or a leaf of a destructuring one, and not
      // what is read to reach it: `cache[shared.id] = x` writes `cache`. The parent
      // is visited before its members
      writeTargets(
        node.type === 'UpdateExpression' ? node.argument : (node as { left: Node }).left,
        targets
      );
    } else if (node.type === 'ObjectExpression') {
      for (const property of node.properties) {
        if (property.type === 'SpreadElement') {
          const operand = unwrapShallow(property.argument);
          if (operand.type === 'Identifier' && operand.name === name) {
            if (operand.start < declarator.end) {
              used = true;
            }
            allowed.add(operand);
          }
        }
      }
    } else if (
      node.type === 'CallExpression' ||
      node.type === 'NewExpression' ||
      node.type === 'TaggedTemplateExpression'
    ) {
      // a member that is *called* is handed the object as `this`: `mixin.valueOf()`
      // returns it and `mixin.set('commands', x)` writes it, so it is a use the build
      // cannot follow whatever the key is
      const callee = calleeOf(node);
      if (callee.type === 'MemberExpression') {
        called.add(callee);
      }
    } else if (
      except !== undefined &&
      node.type === 'MemberExpression' &&
      !called.has(node) &&
      node.object.type === 'Identifier' &&
      node.object.name === name &&
      otherKey(node, except)
    ) {
      allowed.add(node.object);
      if (targets.has(node)) {
        written?.add(staticKey(node)!);
      }
    } else if (
      (node.type === 'Identifier' || node.type === 'JSXIdentifier') &&
      (node.name === 'eval' || (node.name === name && !allowed.has(node)))
    ) {
      used = true;
    }

    return !used;
  });

  return !used;
}

/**
 * The member expressions an assignment target writes: the target itself, and each
 * leaf of an array or object pattern, a rest element or a default.
 */
function writeTargets(node: Node, into: Set<unknown>): void {
  const target = node as unknown as Record<string, unknown> & { type: string };
  switch (target.type) {
    case 'MemberExpression':
      into.add(node);
      return;
    case 'ArrayPattern':
      for (const element of target.elements as (Node | null)[]) {
        if (element) {
          writeTargets(element, into);
        }
      }
      return;
    case 'ObjectPattern':
      for (const property of target.properties as (Node & { value?: Node })[]) {
        writeTargets(property.value ?? property, into);
      }
      return;
    case 'RestElement':
      writeTargets(target.argument as Node, into);
      return;
    case 'AssignmentPattern':
      writeTargets(target.left as Node, into);
      return;
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'TSTypeAssertion':
      if (target.expression) {
        writeTargets(target.expression as Node, into);
      }
      return;
    default:
      return;
  }
}

/** The nodes that write to what is on their left, or in their argument. */
const ASSIGNING: ReadonlySet<string> = new Set([
  'AssignmentExpression',
  'ForInStatement',
  'ForOfStatement',
  'UpdateExpression',
]);

/** Whether a member access names a static key that is neither `key` nor `__proto__`. */
function otherKey(node: Node & { computed: boolean; property: Node }, key: string): boolean {
  const name = staticKey(node);
  return name !== undefined && name !== key && name !== '__proto__';
}

/** The key a member access names where it is written out: `.x` and `['x']`, and no other. */
function staticKey(node: { computed: boolean; property: Node }): string | undefined {
  return node.computed
    ? node.property.type === 'Literal' && typeof node.property.value === 'string'
      ? node.property.value
      : undefined
    : node.property.type === 'Identifier'
      ? node.property.name
      : undefined;
}

/**
 * The names a binding pattern binds, added to a set.
 *
 * Destructuring, defaults and rest elements all bind, so all of them are read
 * -- and anything unrecognised is simply not a name, which is safe because an
 * unread pattern can only cost an optimization.
 *
 * @param value - A pattern, or whatever was on the key.
 * @param into - Where to collect the names, one entry per binding site.
 */
function patternNames(value: unknown, into: string[]): void {
  if (!value || typeof value !== 'object') {
    return;
  }

  const node = value as Record<string, unknown> & { type?: string };

  switch (node.type) {
    case 'ArrayPattern':
      for (const element of (node.elements as unknown[]) ?? []) {
        patternNames(element, into);
      }
      patternNames(node.rest, into);
      return;
    case 'AssignmentPattern':
      patternNames(node.left, into);
      return;
    case 'Identifier':
      into.push(String(node.name));
      return;
    case 'ObjectPattern':
      for (const property of (node.properties as Record<string, unknown>[]) ?? []) {
        // a rest element is one of the properties, with no `value`
        patternNames(property.type === 'RestElement' ? property : property.value, into);
      }
      return;
    case 'RestElement':
      patternNames(node.argument, into);
      return;
    case 'TSParameterProperty':
      patternNames(node.parameter, into);
      return;
    default:
      return;
  }
}

/**
 * The name an expression reached an import by, if it is that import at all.
 *
 * Two shapes, because a module has two static ways to name one import and the
 * answer has to be the same for both: a bare local from a named import, and a
 * property of a namespace object. `import * as t` followed by `t.ui` is the same
 * function as `ui` -- there is no scope walk in either answer, which is what
 * keeps this a question about the module record.
 *
 * A *computed* property is deliberately not read, even holding a literal:
 * `t['ui']` and `t[key]` are the same syntax and only one of them is readable,
 * and reading the easy half of a construct this does not support is worse than
 * skipping both, because the half it skipped is silent. That is the rule the
 * static `desc` lift already follows for a computed key.
 *
 * @param node - The expression, parentheses and all.
 * @param bindings - What this module imported.
 * @returns The name it was reached by, or `undefined` if it is not the import.
 */
export function bindingName(node: Expression, bindings: ImportBindings): string | undefined {
  const expression = unwrap(node);

  if (expression.type === 'Identifier') {
    return bindings.direct.has(expression.name) ? expression.name : undefined;
  }

  if (
    expression.type === 'MemberExpression' &&
    !expression.computed &&
    expression.object.type === 'Identifier' &&
    bindings.namespaces.has(expression.object.name) &&
    expression.property.type === 'Identifier' &&
    expression.property.name === bindings.name
  ) {
    return `${expression.object.name}.${expression.property.name}`;
  }

  return undefined;
}

/**
 * The name a call's callee reached an import by, reading through every wrapper
 * that erases.
 *
 * A callee is the other way round from a template tag, and AGENTS.md records
 * why: a missed call is silent, while a claimed tag rewrites somebody's template.
 * So a callee is read through `unwrapShallow()` -- `(<T>main)(...)`,
 * `(main as Main)(...)`, `(main<T>)(...)`, `main!(...)` -- and so is the object
 * of a namespace member, because `(t as any).main(...)`, `t!.main(...)` and
 * `(<any>t).main(...)` are the same call as `t.main(...)`. `bindingName()` is
 * left taking parentheses off and nothing else, since the tag readers ask it
 * directly and a wrapped tag is deliberately not recognised.
 *
 * @param node - The callee, wrappers and all.
 * @param bindings - What this module imported.
 * @returns The name it was reached by, or `undefined` if it is not the import.
 */
export function calleeName(node: Expression, bindings: ImportBindings): string | undefined {
  const callee = unwrapShallow(node);

  if (callee.type === 'MemberExpression' && !callee.computed) {
    const object = unwrapShallow(callee.object as Expression);
    if (object !== callee.object) {
      return bindingName({ ...callee, object } as Expression, bindings);
    }
  }

  return bindingName(callee, bindings);
}

/**
 * The call an expression is, if it is a call to one of the imports.
 *
 * Read through the wrappers that erase, and through `?.` as well, which
 * `unwrapShallow()` refuses because it can change a value. It cannot here. oxc
 * puts a `ChainExpression` around a call with `?.` anywhere in its callee, and
 * the call is only returned when that callee is the import, so every optional
 * link the chain could short-circuit at is on the import itself -- `main?.(...)`
 * or `t?.main(...)` -- and an import binding is never `null` or `undefined`.
 * That holds for what the callers pass, a named export of sigil's own modules or
 * a namespace of one; a caller passing the default import of some other module
 * would have to argue it again, since a default export may be anything. A
 * chain whose outermost node is not the call, `checker()?.x`, is not the call
 * and is not returned.
 *
 * The readers that *walk* to a call do not need this: the walk reaches the
 * `CallExpression` inside the chain on its own. It is for a reader that looks at
 * one expression and asks whether it is the call -- the value of a schema's
 * `updateCheck`, or a statement of an entry that forwards its schema.
 *
 * @param node - The expression.
 * @param bindings - Every import that counts.
 * @returns The call, or `undefined` when the expression is not a call to one.
 */
export function importCall(
  node: Expression,
  bindings: readonly ImportBindings[]
): CallExpression | undefined {
  let expression = unwrapShallow(node);
  if (expression.type === 'ChainExpression') {
    expression = unwrapShallow(expression.expression as Expression);
  }

  if (expression.type !== 'CallExpression') {
    return undefined;
  }

  const callee = expression.callee;
  return bindings.some((each) => calleeName(callee, each) !== undefined) ? expression : undefined;
}

/**
 * An expression with its parentheses taken off.
 *
 * `(ui)\`...\`` is the same call as `ui\`...\``, and oxc preserves the
 * parentheses as a node -- so a matcher that reads straight off the node sees a
 * `ParenthesizedExpression` and silently declines something with nothing wrong
 * with it. Recursive, because `((ui))` is also that call.
 *
 * @param node - The expression.
 * @returns The innermost expression the parentheses wrap.
 */
export function unwrap(node: Expression): Expression {
  let inner = node;
  while (inner.type === 'ParenthesizedExpression') {
    inner = inner.expression;
  }
  return inner;
}
