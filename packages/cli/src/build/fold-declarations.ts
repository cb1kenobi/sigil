/**
 * Rewriting the declarations a settled feature gates, so a settled-off one is not in the bundle
 * (SIG-1368).
 *
 * SIG-1367 settled a feature in the baked tree, and left the schema module alone: `compose()`
 * spreads it whole, so every `feature: 'x'`, the `features` block and a gated command's inline
 * handler shipped. This is the other half, as a rolldown `transform` over every module of the app
 * the bundle reaches -- never an edit on disk -- chosen by id and by the text `feature` and not by
 * a sigil import, because a schema module often imports nothing from `@ttylabs/sigil`.
 *
 * ## What it does
 *
 * - A declaration whose `feature` is settled **on** loses the property, and is an ordinary one.
 *   It keeps it where a spread or a computed key before it may hold another (SIG-1473).
 * - A declaration whose `feature` is settled **off** is deleted whole, inline `run` included, from
 *   whatever list it is an item of: an array of commands or arguments, a map of options or
 *   commands, the object a hook hands to `options.add()` or `commands.add()`. `command({ ... })`
 *   around a literal is the literal, as `objectLiteral()` reads it everywhere else.
 * - The schema's `features` block loses the entries of the names settled **off**, so in a built app
 *   such a name is undeclared and reads `false`, consulting neither the environment nor the config.
 *   An entry for a name settled **on** stays: deleting it would leave the name undeclared, and a
 *   read the build did not recognise would then answer `false` where the build settled it `true`
 *   -- a change in what the app does rather than a name left in it.
 * - A feature nobody settled is untouched.
 *
 * ## Failing closed
 *
 * Where something is settled off, a `feature` the build cannot read as a literal is an error, since
 * it may be the one settled off: a computed key, a getter, a value that is not a string, and a
 * spread or a computed key that may carry one into an object that is plainly a declaration
 * (`spellingOf()`, which the placeholder's own keys are read with). So is a declaration it cannot
 * delete -- one that is not an item of a list, which is what a variable holds and what a module's
 * own `export default` is -- and a `features` block it cannot read. Each says the file and the
 * place, and the check is the walk's own: a second pass would be a second reader of the same
 * syntax, and the two would drift.
 *
 * A module that is a command's whole declaration, with `feature` in it and nothing routing it
 * that says so, is the case worth naming: the gate is then one only the module declares, which
 * `sigil build` has always warned applies once it loads. The build cannot delete a module's own
 * export, so a gate settled off there is refused, and the answer is the one the warning already
 * gives -- the gate belongs on the placeholder or in the `commands.json` entry, where the build
 * reads it and leaves the module out.
 */

import { lacksResolver, sealedResolver, soleSchemaWith, spellingIn } from './bindings.ts';
import type { Diagnostic } from './diagnostic.ts';
import {
  flatten,
  lastPlain,
  lastReplacing,
  literalString,
  objectLiteral,
  propertyKey,
  spelledKey,
  unwrapShallow,
  type Property,
} from './literals.ts';
import { locate, parseModule } from './parse-module.ts';
import { walk } from './walk.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import MagicString from 'magic-string';
import type {
  ArrayExpression,
  CallExpression,
  Expression,
  Node,
  ObjectExpression,
} from 'oxc-parser';

/** The text a module has to hold to be asked at all: the build narrows on this natively. */
export const DECLARATIONS_RE: RegExp = /feature/;

/**
 * The keys an object is a declaration by, for a spread that may carry a `feature` into it.
 *
 * Not every object with a spread is one the app declares with, and an app with a spread of
 * something the build cannot read in every object it writes would fail every build that settles
 * a feature off. So an object is asked only if it spells one of these as a plain property.
 */
const DECLARING: ReadonlySet<string> = new Set([
  'args',
  'commands',
  'desc',
  'format',
  'options',
  'path',
  'run',
]);

/** The properties of an option that say how it is spelled, which a closed one keeps. */
const SPELLING: ReadonlySet<string> = new Set(['alias', 'format', 'name', 'negate']);

/** What rewriting a module's declarations produced. */
export interface FoldedDeclarations {
  /** The rewritten source. */
  readonly code: string;
  /** The source map, as rolldown wants it. */
  readonly map: ReturnType<MagicString['generateMap']>;
  /** How many declarations were rewritten or deleted, and `features` entries deleted. */
  readonly sites: number;
}

/** What asking a module about its declarations found. */
export interface DeclarationsFold {
  /** What the build cannot rewrite and must not leave; every one is fatal. */
  readonly failures: readonly Diagnostic[];
  /** The module rewritten, absent where there was nothing to rewrite. */
  readonly folded?: FoldedDeclarations;
  /** The names whose `features` entry was deleted from this module's schema. */
  readonly removed: readonly string[];
}

/** A list an item is deleted from. */
type List = ArrayExpression | ObjectExpression;

/** The type syntax that is a value and nothing else. */
const ERASED: ReadonlySet<string> = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

/**
 * Rewrites a module's declarations for the features a build settled.
 *
 * Nothing is rewritten in a module that has a failure, and every failure in it is reported.
 *
 * @param file - The module's path; its extension decides TypeScript and JSX.
 * @param source - The module's source.
 * @param settled - Each settled name and whether it is on.
 * @returns What was found, or `undefined` for a module with no declaration of a feature.
 */
export function foldDeclarations(
  file: string,
  source: string,
  settled: ReadonlyMap<string, boolean>
): DeclarationsFold | undefined {
  // the function's own fast path, as `foldReads()` has: the build narrows on the same text
  if (!DECLARATIONS_RE.test(source)) {
    return undefined;
  }

  const parsed = parseModule(file, source);
  const off = new Set([...settled].flatMap(([name, on]) => (on ? [] : [name])));
  const failures: Diagnostic[] = [];
  const fail = (at: number, message: string): void => {
    failures.push({ ...locate(parsed, at), message, severity: 'error' });
  };

  /** Items to delete, by the list they are in. */
  const doomed = new Map<List, Set<Node>>();
  const overwritten: { end: number; start: number; text: string }[] = [];
  const parents = new Map<Node, Node>();
  const removed: string[] = [];
  let sites = 0;

  const doom = (list: List, item: Node): void => {
    let items = doomed.get(list);
    if (!items) {
      doomed.set(list, (items = new Set()));
    }
    items.add(item);
    sites++;
  };

  // the `features` block: the entries of what is settled off
  let block: ObjectExpression | undefined;
  if (off.size) {
    block = featuresBlock();
  }

  walk(parsed.program, (node, parent) => {
    if (parent) {
      parents.set(node, parent);
    }

    if (node.type !== 'ObjectExpression') {
      return true;
    }

    // the block's entries are `{ default, desc }` and carry no `feature`; what is in it was read
    if (node === block) {
      return false;
    }

    return declaration(node);
  });

  /** Reads the schema's `features` literal and dooms the entries settled off. */
  function featuresBlock(): ObjectExpression | undefined {
    const { schema, schemas } = soleSchemaWith(parsed, 'features');

    if (schemas.length > 1) {
      fail(
        schemas[1]!.start,
        `found ${schemas.length} schemas in this module that declare \`features\`, and the build cannot say which the app runs, so it cannot delete the features it settles off`
      );
      return undefined;
    }

    if (!schema) {
      return undefined;
    }

    const found = lastPlain(schema, 'features', sealedResolver(parsed));
    const literal = found && objectLiteral(found.value);
    // a block that came in through a spread of a name has positions that are the spread's, so it is
    // not one that can be edited
    if (!found || !literal || !schema.properties.includes(found)) {
      fail(
        found?.start ?? schema.start,
        '`features` is not an object literal written in the schema, so the build cannot delete the entries it settles off; write it as an object literal in the schema'
      );
      return undefined;
    }

    // the last one is what runs, and an earlier one, which the build would leave, still names
    // what it settles off
    const written = flatten(schema, sealedResolver(parsed)).filter(
      (member) => member.type !== 'SpreadElement' && propertyKey(member) === 'features'
    );
    if (written.length > 1) {
      fail(
        written[0]!.start,
        '`features` is written more than once in this schema, so the build cannot say which one runs; write it once'
      );
      return undefined;
    }

    for (const entry of literal.properties) {
      const name = entry.type === 'SpreadElement' ? undefined : propertyKey(entry);
      if (name === undefined) {
        fail(
          entry.start,
          'this feature is declared by a spread or a computed key, so the build cannot tell whether it is one it settles off; write each name out'
        );
      } else if (off.has(name)) {
        doom(literal, entry);
        removed.push(name);
      }
    }

    return literal;
  }

  /** One object literal: whether the walk goes on into it. */
  function declaration(object: ObjectExpression): boolean {
    const spelling = spellingIn(parsed, object, 'feature', true);
    const direct = object.properties.filter(
      (member) =>
        member.type !== 'SpreadElement' &&
        keyOf(member as { computed: boolean; key: Node }) === 'feature'
    );

    if (!direct.length) {
      // nothing says `feature` here; the question is whether something that cannot be read may
      if (
        off.size &&
        spelling.carrier &&
        object.properties.some(
          (member) => member.type !== 'SpreadElement' && DECLARING.has(propertyKey(member) ?? '')
        )
      ) {
        fail(
          spelling.carrier.start,
          'this declaration may carry a `feature` from a spread or a computed key the build cannot read, and one of them may name a feature that is settled off; write `feature` on the declaration itself'
        );
      }
      return true;
    }

    // the later one is the one that runs, and a build that took the first would delete or keep the
    // wrong declaration; TypeScript refuses it and JavaScript does not
    if (direct.length > 1 && off.size) {
      fail(
        direct[1]!.start,
        '`feature` is written more than once in this declaration, so the build cannot say which one runs; write it once'
      );
      return false;
    }

    // the last spelling is the one the object holds; an earlier one is dead (SIG-1473)
    const member = direct.at(-1) as Property;
    const plain = member.kind === 'init' && !member.method;
    const name = plain ? literalString(member.value as Expression) : undefined;
    const value = name === undefined ? undefined : settled.get(name);

    if (name === undefined) {
      if (off.size) {
        fail(
          member.start,
          plain
            ? '`feature` is not a string literal, so the build cannot tell whether it names a feature that is settled off; write the name out'
            : '`feature` is an accessor or a method, which the build cannot read, so it cannot tell whether it names a feature that is settled off; write the name out'
        );
      }
      return true;
    }

    if (value === undefined) {
      // nobody settled it: left to the runtime, as it was written
      return true;
    }

    // a spread or a computed key after it may replace it with a name that is settled off, and
    // what runs is then not what is written here, whichever way this one is settled
    if (spelling.replaced && off.size) {
      fail(
        member.start,
        `this \`feature\` may be replaced by a spread or a computed key after it, so the build cannot tell it is the one that runs, and ${value ? 'what replaces it may name a feature that is settled off' : `it names "${escapeControls(name)}", which is settled off`}`
      );
      return false;
    }

    if (value) {
      // deleting a property must not uncover an earlier one: every spelling written here
      // goes, and where a spread or a computed key before them may hold another, the
      // property stays, since a name settled on answers `true` anyway
      const under = object.properties
        .slice(0, object.properties.indexOf(member))
        .filter((each) => !direct.includes(each));
      if (lastReplacing(under, 'feature', lacksResolver(parsed)) === -1) {
        for (const each of direct) {
          doom(object, each);
        }
      }
      return true;
    }

    remove(object, name);
    return false;
  }

  /** Deletes a declaration that names a feature settled off, or says why it cannot. */
  function remove(object: ObjectExpression, name: string): void {
    const shown = escapeControls(name);
    let node: Node = object;
    let parent = parents.get(node);

    // an option is kept as the spellings it declares and closed, because deleting it would free
    // them and an undeclared option is read as a value: `--turbo` would arrive as `turbo: true`,
    // the one way an end user could reach what the feature turned off. It names no feature
    const kept = optionSpelling(object);
    if (kept !== undefined) {
      overwritten.push({ end: kept.node.end, start: kept.node.start, text: kept.text });
      sites++;
      return;
    }

    // `command({ ... })` is the literal it wraps, and so is the type syntax around it; an `add()`
    // or a `push()` is the registration and is not a wrapper, and neither is any other call, which
    // may do something besides carry the literal and is not the build's to delete
    while (
      parent &&
      (ERASED.has(parent.type) ||
        (parent.type === 'CallExpression' &&
          parent.arguments.length === 1 &&
          parent.arguments[0] === node &&
          !registers(parent) &&
          calledCommand(parent)))
    ) {
      node = parent;
      parent = parents.get(node);
    }

    if (parent?.type === 'ArrayExpression' && parent.elements.every((item) => item !== null)) {
      doom(parent, node);
      return;
    }

    if (
      parent?.type === 'Property' &&
      parent.value === node &&
      !parent.computed &&
      parents.get(parent)?.type === 'ObjectExpression'
    ) {
      // only a `commands` map's entry is deleted: a map the build cannot place may be an
      // `options` map, whose entry deleted would free a spelling the app refuses from source
      if (heldBy(parents.get(parent)!) === 'commands') {
        // with every earlier entry of its key, which deleting this one alone would uncover
        const map = parents.get(parent) as ObjectExpression;
        const key = keyOf(parent as Property);
        for (const entry of map.properties.slice(0, map.properties.indexOf(parent as Property))) {
          if (key !== undefined && entry.type !== 'SpreadElement' && keyOf(entry) === key) {
            doom(map, entry);
          }
        }
        doom(map, parent);
        return;
      }
      fail(
        object.start,
        `this declaration names "${shown}", which is settled off, and is a value in an object the build cannot tell is a \`commands\` map or an \`options\` map, so it cannot tell whether to delete it or keep its spelling refused; write the map in the declaration it belongs to, as \`commands: { ... }\` or \`options: { ... }\``
      );
      return;
    }

    if (parent?.type === 'CallExpression' && registers(parent)) {
      // only a call on `commands` or `args` is taken out: one on a registry the build cannot
      // name may be an `options` registry, whose option taken out would free its spelling
      const held = registry(parent);
      if (held !== 'commands' && held !== 'args') {
        fail(
          object.start,
          `this declaration names "${shown}", which is settled off, and is handed to a call on a registry the build cannot tell is \`commands\`, \`args\` or \`options\`, so it cannot tell whether to take the call out or keep its spelling refused; call it on the registry by that name, as \`commands.add()\`, \`args.push()\` or \`options.add()\``
        );
        return;
      }

      if (parent.arguments.length === 1 && unread(parent)) {
        overwritten.push({ end: parent.end, start: parent.start, text: 'void 0' });
        sites++;
        return;
      }

      if (parent.arguments.length === 1) {
        fail(
          object.start,
          `this declaration names "${shown}", which is settled off, and what the call that registers it returns is used here, which the build would have nothing to give; register it in a statement of its own, awaited or not`
        );
        return;
      }

      fail(
        object.start,
        `this declaration names "${shown}", which is settled off, and is one of several arguments to a call that registers it, which the build cannot take it out of; register it with a call of its own`
      );
      return;
    }

    fail(
      object.start,
      parent?.type === 'ExportDefaultDeclaration'
        ? `this module declares a command that is gated by "${shown}", which is settled off, and the build cannot delete a module's own declaration; declare the gate on the placeholder or in the \`commands.json\` entry that routes it, where the build leaves the module out`
        : `this declaration names "${shown}", which is settled off, and the build can delete one only where it is an item of an array, a value in an object literal or the object an \`add()\` is given, and this is not; write it there`
    );
  }

  /**
   * Whether nothing reads what a registering call returns, so that the build can take the call
   * out by writing `void 0` in its place: the call is a statement of its own, the operand of an
   * `await` that is one, or the body of an arrow function that is a `.forEach()` callback, whose
   * return value nothing reads. Any other arrow may be a `.map()` or a `.then()` step whose result
   * the app goes on to use.
   *
   * Anywhere else the app uses the result -- `.then(done)`, a `const`, a length -- and `void 0`
   * there would build and then throw, or quietly be `undefined`, when the app runs. A `void 0`
   * opens no statement with `(`, so it joins onto nothing in an app written without semicolons.
   *
   * @param call - The `add()` or `push()` call.
   * @returns Whether its result goes unread.
   */
  function unread(call: Node): boolean {
    let node = call;
    let holder = parents.get(node);
    const climb = (): void => {
      while (holder?.type === 'ParenthesizedExpression') {
        node = holder;
        holder = parents.get(node);
      }
    };
    climb();
    if (holder?.type === 'AwaitExpression') {
      node = holder;
      holder = parents.get(node);
      climb();
      return holder?.type === 'ExpressionStatement';
    }
    return (
      holder?.type === 'ExpressionStatement' ||
      (holder?.type === 'ArrowFunctionExpression' &&
        (holder as { body: Node }).body === node &&
        forEachCallback(holder))
    );
  }

  /**
   * Whether a function is the callback of a `.forEach()` call, which discards what it returns.
   *
   * @param fn - The arrow function.
   * @returns Whether it is an argument of `something.forEach(...)`.
   */
  function forEachCallback(fn: Node): boolean {
    const call = parents.get(fn) as { arguments?: Node[]; callee?: Node; type: string } | undefined;
    if (call?.type !== 'CallExpression' || !call.arguments?.includes(fn)) {
      return false;
    }
    const callee = call.callee as { computed?: boolean; property?: Node; type: string };
    return (
      callee.type === 'MemberExpression' &&
      !callee.computed &&
      callee.property?.type === 'Identifier' &&
      (callee.property as { name?: string }).name === 'forEach'
    );
  }

  /** Whether a call is `command(...)` or `something.command(...)`: the one wrapper that is the literal. */
  function calledCommand(call: Node): boolean {
    if (call.type !== 'CallExpression') {
      return false;
    }
    const callee = unwrapShallow(call.callee as Expression);
    return (
      (callee.type === 'Identifier' && callee.name === 'command') ||
      (callee.type === 'MemberExpression' &&
        !callee.computed &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'command')
    );
  }

  /**
   * What an option settled off is replaced with, and the node it replaces, or `undefined` where
   * this is not one.
   *
   * An option is what a value in an `options` map is (whatever its key, since a bare word declares
   * `--word`), what an `options.add()` is given, what a key that starts with a dash holds, and
   * what spells a `format`. It keeps every property that says how it is spelled -- `format`,
   * `name`, `alias` and `negate` are what the registry refuses an option's spellings and
   * destination from, and the map's own key is the rest -- and a spread, which may carry any of
   * them, copied as the source wrote them. Closed by `feature: false`, which `gatedOff()` reads
   * as off with nothing to look up.
   */
  function optionSpelling(object: ObjectExpression): { node: Node; text: string } | undefined {
    // what is around the literal -- parentheses, `as const` -- is left where it is, and the literal
    // alone is replaced, so what is written is still source that parses
    let node: Node = object;
    let parent = parents.get(node);
    while (parent && ERASED.has(parent.type)) {
      node = parent;
      parent = parents.get(node);
    }

    const inMap =
      parent?.type === 'Property' &&
      parent.value === node &&
      parents.get(parent)?.type === 'ObjectExpression' &&
      (heldBy(parents.get(parent)!) === 'options' ||
        (!parent.computed && (propertyKey(parent as Property) ?? '').startsWith('-')));

    const added =
      parent?.type === 'CallExpression' &&
      registers(parent) &&
      parent.arguments.length === 1 &&
      registry(parent) === 'options';

    const spells = object.properties.some(
      (member) =>
        member.type !== 'SpreadElement' &&
        propertyKey(member) === 'format' &&
        member.kind === 'init' &&
        !member.method
    );

    if (!inMap && !added && !spells) {
      return undefined;
    }

    const carried = object.properties
      .filter(
        (member) => member.type === 'SpreadElement' || SPELLING.has(propertyKey(member) ?? '')
      )
      .map((member) => source.slice(member.start, member.end));

    return { node: object, text: `{ ${[...carried, 'feature: false'].join(', ')} }` };
  }

  /**
   * The name of the property an object literal is the value of, through `as const` and the
   * like, or `undefined` where it is held by anything else: a variable, a call, an array.
   *
   * @param map - The object literal.
   * @returns `commands` for `commands: { ... }`, and so on.
   */
  function heldBy(map: Node): string | undefined {
    let holder = parents.get(map);
    while (holder && ERASED.has(holder.type)) {
      holder = parents.get(holder);
    }
    return holder?.type === 'Property' && !holder.computed
      ? propertyKey(holder as Property)
      : undefined;
  }

  /**
   * The name of the registry a registering call is made on, read off the receiver:
   * `options.add()`, `cmd.options.add()` and `this.options.add()` are all `options`. A
   * receiver of any other name -- `opts`, `registry`, a call -- is `undefined`, because the
   * build cannot tell what it holds.
   *
   * @param call - A call `registers()` accepts.
   * @returns `options`, `commands`, `args` or whatever the receiver is called.
   */
  function registry(call: CallExpression): string | undefined {
    const callee = unwrapShallow(call.callee as Expression);
    if (callee.type !== 'MemberExpression') {
      return undefined;
    }
    const receiver = unwrapShallow(callee.object as Expression);
    if (receiver.type === 'Identifier') {
      return receiver.name;
    }
    return receiver.type === 'MemberExpression' &&
      !receiver.computed &&
      receiver.property.type === 'Identifier'
      ? receiver.property.name
      : undefined;
  }

  /** Whether a call registers a declaration: `options.add({ ... })`, `args.push({ ... })`. */
  function registers(call: Node): boolean {
    if (call.type !== 'CallExpression') {
      return false;
    }
    const callee = unwrapShallow(call.callee as Expression);
    return (
      callee.type === 'MemberExpression' &&
      !callee.computed &&
      callee.property.type === 'Identifier' &&
      (callee.property.name === 'add' || callee.property.name === 'push')
    );
  }

  if (failures.length) {
    return { failures: failures.toSorted(byPosition), removed: [] };
  }

  if (!doomed.size && !overwritten.length) {
    return removed.length ? { failures: [], removed } : undefined;
  }

  const edited = new MagicString(source);

  for (const [list, items] of doomed) {
    const members = (list.type === 'ArrayExpression' ? list.elements : list.properties) as Node[];
    // the position of the closing bracket, which is what a list that loses its last items ends at
    const close = list.end - 1;

    for (let at = 0; at < members.length; at++) {
      if (!items.has(members[at]!)) {
        continue;
      }

      let last = at;
      while (last + 1 < members.length && items.has(members[last + 1]!)) {
        last++;
      }

      const before = members[at - 1];
      const after = members[last + 1];

      if (after) {
        edited.remove(members[at]!.start, after.start);
      } else if (before) {
        // the run's own end, so the space before the closing bracket stays where it was
        edited.remove(before.end, members[last]!.end);
      } else {
        edited.remove(members[at]!.start, close);
      }

      at = last;
    }
  }

  // an option closed inside a declaration that is deleted whole, which writing its closed form
  // would put back into the gap (SIG-1473)
  const gone = [...doomed.values()].flatMap((items) => [...items]);
  for (const edit of overwritten) {
    if (gone.some((node) => node.start <= edit.start && edit.end <= node.end)) {
      continue;
    }
    edited.overwrite(edit.start, edit.end, edit.text);
  }

  return {
    failures: [],
    folded: {
      code: edited.toString(),
      map: edited.generateMap({ hires: true, includeContent: true, source: file }),
      sites,
    },
    removed,
  };
}

/** The key of a property, a computed one included where it is a string written out. */
function keyOf(member: { computed: boolean; key: Node }): string | undefined {
  const key = member.key as Expression;
  return member.computed ? literalString(key) : spelledKey(member as never);
}

/** Failures in source order, which is the order an author fixes them in. */
function byPosition(a: Diagnostic, b: Diagnostic): number {
  return (a.line ?? 0) - (b.line ?? 0) || (a.column ?? 0) - (b.column ?? 0);
}
