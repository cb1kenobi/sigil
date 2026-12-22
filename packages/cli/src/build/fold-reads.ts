/**
 * Folding a feature's reads into constants, so a settled feature leaves no read behind (SIG-1368).
 *
 * A build that settles a feature (SIG-1367) decides it for the life of the build, and then a read
 * of it is a constant: `getFeature('newDeploy')` is `false`, and the minifier drops the branch
 * that asked, and every import that branch alone used. That is what this does, as the last join of
 * a pipeline whose other half is `fold-declarations.ts`. The two are separate rewrites because they
 * answer different questions about different syntax and produce different source maps, as the
 * template compile and the style shake are, and each one's check is part of its own walk: a second
 * pass over the same module is two readers of one thing, which is how they drift apart.
 *
 * ## What is a read
 *
 * The API has exactly three, and `getFeature()` and `useFeature()` are all of what a read is:
 * `getFeature('x')` and `setFeature('x', v)` from `@ttylabs/sigil`, and `useFeature('x')` from
 * `@ttylabs/sigil/renderer`. `run()` is not handed a `features` object, so the list is closed.
 * A call is recognised by `calleeName()` over `importBindings()`, the question the template tag and
 * the sheet call are asked, so an alias, a namespace member and a wrapper that erases are all the
 * import and a local that merely shares the name is not. The name is read by `literalString()`,
 * which takes `` `x` `` and `'x' as const`.
 *
 * - `getFeature('x')` is `true` or `false` where `x` is settled, and untouched where it is not.
 * - `useFeature('x').get()` is the boolean, as `getFeature('x')` is, because a cell is an object
 *   the bundler cannot evaluate, and a branch guarded by one would keep the `import()` it gates.
 * - Any other `useFeature('x')` is a **constant read-only cell**, `new Computed(() => false)`, and never a
 *   bare boolean or a writable one, so a call site that `.get()`s it, hands it to control flow or
 *   closes over it keeps working. The import is added the way `shakeStyles()` adds
 *   `parseStylesheet`, behind the prefix `choosePrefix()` found free in the module.
 * - `setFeature('x', v)` on a feature settled **on** is left alone: the built runtime refuses it
 *   with `SIGIL_FEATURE_SETTLED`, which is the refusal, and it names a name that may stay. On one
 *   settled **off** the name is replaced by an empty one and `v` is still evaluated, so the call
 *   is the refusal the built runtime raises for a name it does not declare, naming nothing. Never a
 *   no-op, which would be a build that quietly ignores the app's own call.
 *
 * ## Failing closed
 *
 * What the build cannot see it cannot fold, and a settled-**off** name the fold missed is a name
 * left in the bundle -- which is the one thing the promise is that none is. So where something is
 * settled off, each way of reaching the three that leaves no call to read is an error naming the
 * file and the place, and the author spells it the way the build reads: the name used as a value,
 * a re-export, computed access on the namespace, a `require` or a dynamic `import()`, and a call
 * whose callee shares a read's name without being the import when its argument names a settled-off
 * feature. That last one catches a local function that happens to be called `getFeature`, and the
 * cheap side of the trade is the author renaming it. What is **not** an error is a read the build
 * cannot read a name from, `getFeature(variable)`: it is answered by the built runtime, whose map
 * holds no settled-off name, so it reads `false` -- a miss can leak text and cannot change what the
 * app does.
 */

import { calleeName, importBindings, reachable, type ImportBindings } from './bindings.ts';
import { choosePrefix } from './compile-templates.ts';
import type { Diagnostic } from './diagnostic.ts';
import { literalString, unwrapShallow } from './literals.ts';
import { locate, parseModule, type ParsedModule } from './parse-module.ts';
import { walk } from './walk.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import MagicString from 'magic-string';
import type {
  CallExpression,
  ExportNamedDeclaration,
  Expression,
  MemberExpression,
  Node,
} from 'oxc-parser';

/** Where `getFeature()` and `setFeature()` come from. */
export const RUNTIME_MODULE = '@ttylabs/sigil';

/** Where `useFeature()` comes from. */
export const RENDERER_MODULE = '@ttylabs/sigil/renderer';

/** Where the constant cell comes from. */
const SIGNALS_MODULE = '@ttylabs/sigil/signals';

/** The three exports that read or write a feature. */
export const READS = ['getFeature', 'setFeature', 'useFeature'] as const;

/** One of the three. */
type Read = (typeof READS)[number];

/** Which module each is exported by. */
const FROM: Readonly<Record<Read, string>> = {
  getFeature: RUNTIME_MODULE,
  setFeature: RUNTIME_MODULE,
  useFeature: RENDERER_MODULE,
};

/**
 * The text a module has to hold to be asked at all: the build narrows on this natively. The
 * package's own name is in it, because a namespace import is used as a value or through a computed
 * key without a read's name appearing anywhere in the module.
 */
export const READS_RE: RegExp = /getFeature|setFeature|useFeature|@ttylabs\/sigil/;

/** What folding a module's reads produced. */
export interface FoldedReads {
  /** The rewritten source. */
  readonly code: string;
  /** The source map, as rolldown wants it. */
  readonly map: ReturnType<MagicString['generateMap']>;
  /** How many reads were rewritten. */
  readonly sites: number;
}

/** What asking a module about its reads found. */
export interface ReadsFold {
  /** What the build cannot fold and must not leave; every one is fatal. */
  readonly failures: readonly Diagnostic[];
  /** The module with its reads folded, absent where there was nothing to fold. */
  readonly folded?: FoldedReads;
}

/**
 * Folds every read of a settled feature in a module, and refuses what it cannot see.
 *
 * Nothing is rewritten in a module that has a failure: a half-folded module is worse to hand a
 * bundler than an error, and every failure in it is reported rather than the first.
 *
 * @param file - The module's path; its extension decides TypeScript and JSX.
 * @param source - The module's source.
 * @param settled - Each settled name and whether it is on.
 * @returns What was found, or `undefined` for a module that reads nothing the build settled and
 *   has nothing to refuse.
 */
export function foldReads(
  file: string,
  source: string,
  settled: ReadonlyMap<string, boolean>
): ReadsFold | undefined {
  // the function's own fast path, as the template compile and the shake have: the build narrows on
  // the same text natively, and this is what makes the answer hold for any other caller
  if (!READS_RE.test(source)) {
    return undefined;
  }

  const parsed = parseModule(file, source);
  const found = READS.map((name) => ({
    bindings: importBindings(parsed, FROM[name], name),
    name,
  }));
  const strict = [...settled.values()].includes(false);

  const failures: Diagnostic[] = [];
  const fail = (at: number, message: string): void => {
    failures.push({ ...locate(parsed, at), message, severity: 'error' });
  };
  const edits: { end: number; start: number; text: string | { cell: boolean } }[] = [];
  let cells = 0;
  // a call that may be `useFeature()`, and the `.get()` made on it
  const getters = new Map<Node, CallExpression>();

  // the call sites this has read, so what is under their callee is not asked a second time
  const callees = new Set<Node>();
  // an identifier that is a read's own name, wherever it was seen: a module that reaches the
  // package some way that leaves no import record and also names a read is one the build cannot
  // read, and one that does not name any is not asked about
  let named = false;
  let otherwise: number | undefined;

  const direct = new Set(found.flatMap((one) => [...one.bindings.direct]));
  const namespaces = new Set(found.flatMap((one) => [...one.bindings.namespaces]));
  const reachableAtAll = found.some((one) => reachable(one.bindings));

  walk(parsed.program, (node, parent) => {
    if (callees.has(node)) {
      return false;
    }

    switch (node.type) {
      case 'ImportDeclaration':
        // an import's own specifiers are not uses
        return false;

      case 'ExportAllDeclaration':
        reexportAll(node as { exported?: unknown; source?: { value?: string }; start: number });
        return false;

      case 'ExportNamedDeclaration':
        reexport(node);
        // what it declares is asked; its specifiers have been, and a name in one is not a use
        return node.declaration != null;

      case 'CallExpression':
        return call(node);

      case 'ImportExpression':
        dynamic(node.source as Expression, node.start);
        return true;

      case 'MemberExpression':
        member(node);
        return true;

      case 'Identifier':
        identifier(node, parent);
        return true;

      case 'Literal':
        if (typeof node.value === 'string' && (READS as readonly string[]).includes(node.value)) {
          named = true;
        }
        return true;

      default:
        return true;
    }
  });

  /** `export { getFeature } from '@ttylabs/sigil'`, and `export { getFeature }` of the import. */
  function reexport(node: ExportNamedDeclaration): void {
    if (!strict) {
      return;
    }

    const from = node.source?.value;
    for (const specifier of node.specifiers) {
      const local = specifier.local as { name?: string; value?: string };
      const name = local.name ?? local.value;
      const re =
        from === undefined
          ? name !== undefined && (direct.has(name) || namespaces.has(name))
          : (from === RUNTIME_MODULE || from === RENDERER_MODULE) &&
            name !== undefined &&
            (READS as readonly string[]).includes(name);

      if (re) {
        fail(
          specifier.start,
          `\`${escapeControls(String(name))}\` is re-exported here, so the build cannot see the calls behind the re-export, and a settled-off feature read through it would be left in the bundle; import it where it is called`
        );
      }
    }
  }

  /** `export * from '@ttylabs/sigil'` and `export * as sigil from`: every read, passed on unseen. */
  function reexportAll(node: { source?: { value?: string }; start: number }): void {
    const from = node.source?.value;
    if (strict && (from === RUNTIME_MODULE || from === RENDERER_MODULE)) {
      fail(
        node.start,
        `this re-exports everything \`${from}\` has, so the build cannot see the calls made through the re-export, and a settled-off feature read through it would be left in the bundle; import what is called where it is called`
      );
    }
  }

  /** `require('@ttylabs/sigil')` and `import('@ttylabs/sigil')`, which leave no import record. */
  function dynamic(specifier: Expression, at: number): void {
    const name = literalString(specifier);
    if (name === RUNTIME_MODULE || name === RENDERER_MODULE) {
      otherwise ??= at;
    }
  }

  /** A namespace member, called or not, and `ns['getFeature']`. */
  function member(node: MemberExpression): void {
    const object = unwrapShallow(node.object as Expression);
    if (object.type !== 'Identifier' || !namespaces.has(object.name)) {
      return;
    }

    if (node.computed) {
      const key = literalString(node.property as Expression);
      if (strict && (key === undefined || (READS as readonly string[]).includes(key))) {
        fail(
          node.start,
          `\`${escapeControls(object.name)}[...]\` reads the package through a computed key, so the build cannot see which feature function it is, and a settled-off feature read through it would be left in the bundle; write \`${escapeControls(object.name)}.getFeature(...)\``
        );
      }
      return;
    }

    const property = (node.property as { name?: string }).name;
    if (strict && property !== undefined && (READS as readonly string[]).includes(property)) {
      fail(
        node.start,
        `\`${escapeControls(object.name)}.${escapeControls(property)}\` is used as a value rather than called, so the build cannot see which feature it reads, and a settled-off feature read through it would be left in the bundle; call it with the name written out`
      );
    }
  }

  /** A read's own name, used as something other than a call, an import or a key. */
  function identifier(node: { name: string; start: number }, parent: Node | undefined): void {
    if ((READS as readonly string[]).includes(node.name)) {
      named = true;
    }

    if (!strict || !parent) {
      return;
    }

    const isDirect = direct.has(node.name);
    const isNamespace = namespaces.has(node.name);
    if (!isDirect && !isNamespace) {
      return;
    }

    // a name that is not a reference: `x.getFeature`, `{ getFeature: 1 }`, a type
    if (parent.type === 'MemberExpression') {
      if (parent.property === node && !parent.computed) {
        return;
      }
      // the object of a member of a namespace is the namespace being used, which `member()` asks
      if (parent.object === node && isNamespace) {
        return;
      }
    }

    if (
      (parent.type === 'Property' ||
        parent.type === 'MethodDefinition' ||
        parent.type === 'PropertyDefinition') &&
      parent.key === node &&
      !parent.computed &&
      !(parent as { shorthand?: boolean }).shorthand
    ) {
      return;
    }

    if (parent.type.startsWith('TS') && !WRAPPERS.has(parent.type)) {
      return;
    }

    fail(
      node.start,
      isNamespace
        ? `\`${escapeControls(node.name)}\` is the whole of \`@ttylabs/sigil\` used as a value, so the build cannot see which feature function is read from it, and a settled-off feature read that way would be left in the bundle; use its members where they are called`
        : `\`${escapeControls(node.name)}\` is used as a value rather than called, so the build cannot see which feature it reads, and a settled-off feature read through it would be left in the bundle; call it with the name written out`
    );
  }

  /** One call: folded if it is a read of a settled name, refused if it is one the build cannot see. */
  /**
   * Notes a `.get()` with no arguments on what may be a `useFeature()` call, so that the call
   * folds with its `.get()` to the boolean rather than to a cell. Asked of every call on the way
   * down, which reaches the `.get()` before the call it is made on.
   */
  function getter(node: CallExpression): void {
    if (node.arguments.length) {
      return;
    }
    const callee = unwrapShallow(node.callee as Expression);
    if (
      callee.type !== 'MemberExpression' ||
      callee.computed ||
      callee.property.type !== 'Identifier' ||
      callee.property.name !== 'get'
    ) {
      return;
    }
    const object = unwrapShallow(callee.object as Expression);
    if (object.type === 'CallExpression') {
      getters.set(object, node);
    }
  }

  function call(node: CallExpression): boolean {
    getter(node);
    const callee = node.callee as Expression;
    const which = found.find((one) => calleeName(callee, one.bindings) !== undefined);
    const [first] = node.arguments;
    const literal =
      first && first.type !== 'SpreadElement' ? literalString(first as Expression) : undefined;

    // `require('@ttylabs/sigil')`
    const bare = unwrapShallow(callee);
    if (bare.type === 'Identifier' && bare.name === 'require' && first) {
      dynamic(first as Expression, node.start);
    }

    if (!which) {
      // a callee that shares a read's name and is not the import: the build cannot say it is not
      // one, and where its argument names a feature settled off that is a name left in the bundle
      if (strict && literal !== undefined && settled.get(literal) === false) {
        const spelled =
          bare.type === 'Identifier'
            ? bare.name
            : bare.type === 'MemberExpression' && !bare.computed
              ? (bare.property as { name?: string }).name
              : undefined;

        if (spelled !== undefined && (READS as readonly string[]).includes(spelled)) {
          fail(
            node.start,
            `\`${escapeControls(spelled)}("${escapeControls(literal)}")\` names a feature that is settled off, and the build cannot resolve \`${escapeControls(spelled)}\` here to the one in \`@ttylabs/sigil\`, so the call would be left in the bundle; import it from \`@ttylabs/sigil\` where it is called, or rename a function of your own`
          );
        }
      }
      return true;
    }

    callees.add(callee);
    const value = literal === undefined ? undefined : settled.get(literal);
    const arity = which.name === 'setFeature' ? 2 : 1;

    // `getFeature(variable)` is the build's to leave and the runtime's to answer
    if (value === undefined) {
      return true;
    }

    if (node.arguments.length !== arity || first?.type === 'SpreadElement') {
      if (value === false) {
        fail(
          node.start,
          `\`${escapeControls(which.name)}("${escapeControls(literal!)}")\` is called with ${node.arguments.length} argument${node.arguments.length === 1 ? '' : 's'}, which the build cannot fold, and it names a feature that is settled off`
        );
      }
      return true;
    }

    if (which.name === 'getFeature') {
      edits.push({ end: node.end, start: node.start, text: String(value) });
    } else if (which.name === 'useFeature' && getters.has(node)) {
      // `useFeature('x').get()` is the boolean itself, so the branch it guards is dead code the
      // way a `getFeature('x')` one is; a cell has to be `.get()`ted, which no bundler evaluates
      const read = getters.get(node)!;
      edits.push({ end: read.end, start: read.start, text: String(value) });
    } else if (which.name === 'useFeature') {
      edits.push({ end: node.end, start: node.start, text: { cell: value } });
      cells++;
    } else if (!value) {
      // setFeature, settled off: the name goes and the value stays, so the call refuses what it
      // always did and says nothing of the feature
      edits.push({ end: first!.end, start: first!.start, text: "''" });
    }

    // what is under the callee was asked; the arguments of a `setFeature` may hold more reads
    return true;
  }

  if (!reachableAtAll && otherwise === undefined && !failures.length) {
    return undefined;
  }

  // a package reached by `require` or `import()` and a read named somewhere in the same module
  if (strict && otherwise !== undefined && named) {
    fail(
      otherwise,
      'this module reaches `@ttylabs/sigil` with `require()` or `import()` and names a feature function, which leaves no import for the build to read the call from, so a settled-off feature read through it would be left in the bundle; import it statically where it is called'
    );
  }

  if (failures.length) {
    return { failures: failures.toSorted(byPosition) };
  }

  if (!edits.length) {
    return undefined;
  }

  const prefix = choosePrefix(source, '$feat');
  const cell = `${prefix}C`;
  const edited = new MagicString(source);

  for (const edit of edits) {
    edited.overwrite(
      edit.start,
      edit.end,
      typeof edit.text === 'string' ? edit.text : `new ${cell}(() => ${edit.text.cell})`
    );
  }

  if (cells) {
    const head = `import { Computed as ${cell} } from '${SIGNALS_MODULE}';\n`;
    // after a shebang rather than before it, for the reason `compileTemplates()` records
    const shebang = source.startsWith('#!') ? source.indexOf('\n') + 1 : 0;

    if (shebang > 0) {
      edited.appendLeft(shebang, head);
    } else {
      edited.prepend(head);
    }
  }

  return {
    failures: [],
    folded: {
      code: edited.toString(),
      map: edited.generateMap({ hires: true, includeContent: true, source: file }),
      sites: edits.length,
    },
  };
}

/** The type syntax that is a value's own wrapper and not a use of a name as a type. */
const WRAPPERS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSInstantiationExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

/** Failures in source order, which is the order an author fixes them in. */
function byPosition(a: Diagnostic, b: Diagnostic): number {
  return (a.line ?? 0) - (b.line ?? 0) || (a.column ?? 0) - (b.column ?? 0);
}

export type { ImportBindings, ParsedModule };
