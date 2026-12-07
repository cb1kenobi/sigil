import { walk } from '../src/build/walk.ts';
import { type Node, parseSync } from 'oxc-parser';

/**
 * Finding a module-level latch that is held across an `await` (SIG-964).
 *
 * SIG-915's defect was this shape: a module-level `WeakSet` that a function
 * added to, awaited past, and removed from again -- so a second, unrelated call
 * made while the first was waiting found the entry and was refused as recursion.
 * What the guard meant was "a hook is asking for the render it is part of", which
 * is a question about the async context of the call, and a module variable does
 * not know about that: it says "somebody is in here", which is true of every
 * caller that arrives during the wait.
 *
 * ## What is looked for
 *
 * Inside one function, a **write** to a module-level binding, then something
 * that waits, then a **write** to the same binding. The write is an assignment, an
 * update, a `delete`, or a call of a method that changes a collection (`add`,
 * `set`, `delete`, `clear`, `push`, `pop`, `shift`, `unshift`, `splice`), on the
 * binding or on a member of it, including one a `get()` hands back (a map of
 * sets). The wait is an `await`, an `await using`, a `for await`, a `yield`, or a
 * call of `.then()`, `.catch()` or `.finally()`, and for those three a write inside
 * the callback they are given counts as coming after them -- that is how a latch
 * is released when it is not in a `finally` block. A function nested in the one
 * being read is not entered, because what it does runs when something else calls
 * it.
 *
 * A write happens where its expression **ends**, and a wait where the thing
 * awaited has been evaluated: `cache = await load()` writes after the wait and
 * `await work(busy = true)` before it. A module-level binding is a `let`, `const`
 * or `var` declared in the module body, an import, a function or a class, so
 * `Registry.active.add(x)` and an imported `state.busy = true` are seen.
 *
 * It is a read of the **shape** and not of the intent, on purpose. Asking
 * whether the binding is also read to refuse a second entry would take a second
 * rule, and the rule would have to be right about guards that live in a helper;
 * the shape alone found three things in 975 files, each of which is a decision
 * somebody can write down (see `ALLOWED` in the test). What it costs is that
 * a counter held across an `await` is found too.
 *
 * ## What it does not see, and the reason
 *
 * - **A binding that is not module-level.** A flag in a factory's closure, a
 *   field of a class, and a `let` inside a function are all per instance or per
 *   call, which is the fix SIG-915 made and what a guard should be. Widened to
 *   every enclosing scope it found dozens in the same tree (42 by one count, 57
 *   by another that counted some twice), mostly a prompt's `error` or `busy` that
 *   is written, awaited and written again. A few are per-instance guards, which
 *   is the right place for one. None is module-level.
 * - **A latch written by a helper.** `acquire()` and `release()` are two calls of
 *   functions this does not follow into, and nor is a release handed over as a
 *   named function, in a `setTimeout()`, a listener or a `new Promise()` executor.
 * - **The way a write is spelled.** A destructuring assignment, a computed call
 *   (`set['add'](x)`), `Object.assign(set, ...)`, an alias (`const r = set`), and
 *   `this` inside a method of a module-level object are not followed.
 * - **A binding the function or one around it shadows.** A parameter or a local of
 *   the same name is the function's own, wherever in the function it is declared,
 *   and so is one the functions it is written inside declare. A `let` in a block,
 *   a `static {}` block, a namespace or the name of a function expression is not
 *   read as shadowing, so a module binding of the same name is reported there.
 * - **A global.** `process.env.X = ...` is a write to a binding only where
 *   `process` was imported.
 * - **A write that is one expression.** `for (;;) { n++; await tick(); }` writes
 *   once, textually, and is not found.
 *
 * Reading a file parses it, so the tree is what the tool sees and a comment or a
 * string that spells the shape is not mistaken for it.
 */

/** One latch the shape was found in. */
export interface Latch {
  /** The module-level binding that is written either side of the wait. */
  readonly binding: string;
  /** The line of the first write, one-based. */
  readonly set: number;
  /** The line of the wait, one-based. */
  readonly wait: number;
  /** The line of the write after it, one-based. */
  readonly clear: number;
  /** What the function is called, or `<anonymous>`. */
  readonly fn: string;
}

/** Methods that change a collection, which is how a `Set`, a `Map` or an array is a latch. */
const CHANGES = new Set([
  'add',
  'clear',
  'delete',
  'pop',
  'push',
  'set',
  'shift',
  'splice',
  'unshift',
]);

/** Methods that hand back something a binding holds, so a write to it is a write to the binding. */
const LOOKUPS = new Set(['at', 'get', 'getOrInsert', 'getOrInsertComputed']);

/** Calls whose callbacks run once a promise has settled. */
const SETTLES = new Set(['catch', 'finally', 'then']);

type Anything = Record<string, any>;

/**
 * Every module-level binding in a program.
 *
 * Only a declaration made directly in the module body, so a function's own
 * `let` is never one. A `var` inside a block at the top level is not seen, and
 * nor is a `let` in one, which is a scope of its own.
 *
 * @param body - The statements of the module.
 * @returns The names.
 */
function moduleBindings(body: readonly Node[]): Set<string> {
  const names = new Set<string>();

  for (const statement of body as readonly Anything[]) {
    const declaration =
      statement.type === 'ExportNamedDeclaration' ? (statement.declaration ?? null) : statement;

    if (declaration?.type === 'VariableDeclaration') {
      for (const each of declaration.declarations) {
        bind(each.id, names);
      }
    } else if (
      (declaration?.type === 'FunctionDeclaration' || declaration?.type === 'ClassDeclaration') &&
      declaration.id
    ) {
      names.add(declaration.id.name);
    } else if (statement.type === 'ImportDeclaration') {
      for (const each of statement.specifiers) {
        names.add(each.local.name);
      }
    }
  }

  return names;
}

/**
 * Adds the names a binding pattern declares.
 *
 * @param pattern - An identifier or a destructuring pattern.
 * @param into - Where the names go.
 */
function bind(pattern: Anything | null | undefined, into: Set<string>): void {
  switch (pattern?.type) {
    case 'Identifier':
      into.add(pattern.name);
      break;
    case 'ObjectPattern':
      for (const each of pattern.properties) {
        bind(each.type === 'RestElement' ? each.argument : each.value, into);
      }
      break;
    case 'ArrayPattern':
      for (const each of pattern.elements) {
        bind(each, into);
      }
      break;
    case 'AssignmentPattern':
      bind(pattern.left, into);
      break;
    case 'RestElement':
      bind(pattern.argument, into);
      break;
  }
}

/**
 * Every name a function declares for itself: its parameters and everything it
 * declares anywhere inside, nested functions' own parameters and locals included.
 *
 * More than the function's scope strictly holds, which only makes a binding
 * read as shadowed when it might not be -- a miss and never a false report.
 * With `deep` off the functions inside are not entered, which is what a function
 * that is *around* another contributes: its own names and not its siblings'.
 *
 * @param fn - The function.
 * @param deep - Whether to read the functions inside it as well.
 * @returns The names.
 */
function declared(fn: Anything, deep: boolean): Set<string> {
  const names = new Set<string>();

  for (const param of fn.params) {
    bind(param, names);
  }

  walk(fn.body, (node: Anything) => {
    if (
      !deep &&
      node !== fn.body &&
      (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression')
    ) {
      return false;
    }
    if (node.type === 'VariableDeclaration') {
      for (const each of node.declarations) {
        bind(each.id, names);
      }
    } else if (node.type === 'CatchClause') {
      bind(node.param, names);
    } else if (
      (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') &&
      node.id
    ) {
      names.add(node.id.name);
      if (!deep) {
        return false;
      }
    } else if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      for (const param of node.params) {
        bind(param, names);
      }
    }
    return true;
  });

  return names;
}

/**
 * The identifier at the bottom of a member chain, looking through the wrappers
 * a type annotation and a parenthesis put around one.
 *
 * @param node - An expression.
 * @returns The name, or `undefined` when it does not bottom out at an identifier.
 */
function root(node: Anything | null | undefined): string | undefined {
  let at = node;

  while (at) {
    switch (at.type) {
      case 'Identifier':
        return at.name;
      case 'MemberExpression':
        at = at.object;
        break;
      case 'CallExpression': {
        // `pending.get(key).add(x)`: the set a map keeps for a key is the map's
        const callee = at.callee.type === 'ChainExpression' ? at.callee.expression : at.callee;

        if (
          callee.type !== 'MemberExpression' ||
          callee.computed ||
          !LOOKUPS.has(callee.property.name)
        ) {
          return undefined;
        }
        at = callee.object;
        break;
      }
      case 'ChainExpression':
      case 'ParenthesizedExpression':
      case 'TSNonNullExpression':
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSTypeAssertion':
        at = at.expression;
        break;
      default:
        return undefined;
    }
  }

  return undefined;
}

/** The names a latch is held under in one function, and where each is touched. */
interface Reading {
  readonly waits: { at: number; start: number }[];
  readonly writes: { name: string; at: number; start: number }[];
}

/**
 * Reads one function's own body: where it waits and where it writes.
 *
 * @param fn - The function.
 * Everything gets a place in the order it **happens**, which is not the order it
 * is written in. An expression takes effect where it ends, and one that contains
 * another (`x = await y`) after it, so a tie in the end is broken by the earlier
 * start. A callback handed to `.then()` and the rest runs after everything the
 * function does before it returns, so what is inside one is placed past the end
 * of the source, and the `.then()` that is its wait is placed just before it. A
 * `.then()` is therefore a wait only for the callback's own writes and never for
 * the code that follows it.
 *
 * @param fn - The function.
 * @param mine - The module-level bindings it does not shadow.
 * @param size - The length of the source.
 * @returns The places of both, in the order they happen.
 */
function read(fn: Anything, mine: ReadonlySet<string>, size: number): Reading {
  const waits: { at: number; start: number }[] = [];
  const writes: { name: string; at: number; start: number }[] = [];
  // the callbacks handed to `.then()` and the rest, which run after the wait
  const callbacks = new Set<unknown>();
  const spans: [number, number][] = [];
  const later = size + 2;

  const place = (node: Anything, at: number): number =>
    at +
    (size - node.start) / (size + 1) +
    (spans.some(([a, b]) => node.start >= a && node.end <= b) ? later : 0);

  const wrote = (target: Anything | null | undefined, node: Anything): void => {
    const name = root(target);

    if (name !== undefined && mine.has(name)) {
      writes.push({ at: place(node, node.end), name, start: node.start });
    }
  };

  walk(fn.body, (node: Anything) => {
    if (
      (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') &&
      !callbacks.has(node)
    ) {
      return false;
    }
    if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') {
      return false;
    }

    switch (node.type) {
      case 'AwaitExpression':
      case 'YieldExpression':
        waits.push({ at: place(node, node.end), start: node.start });
        break;
      case 'VariableDeclaration':
        if (node.kind === 'await using') {
          waits.push({ at: place(node, node.end), start: node.start });
        }
        break;
      case 'ForOfStatement':
        if (node.await) {
          waits.push({ at: place(node, node.start), start: node.start });
        }
        break;
      case 'AssignmentExpression':
        wrote(node.left, node);
        break;
      case 'UpdateExpression':
        wrote(node.argument, node);
        break;
      case 'UnaryExpression':
        if (node.operator === 'delete') {
          wrote(node.argument, node);
        }
        break;
      case 'CallExpression': {
        const callee =
          node.callee.type === 'ChainExpression' ? node.callee.expression : node.callee;

        if (callee.type === 'MemberExpression' && !callee.computed) {
          const method = callee.property.name as string;

          if (CHANGES.has(method)) {
            wrote(callee.object, node);
          }
          if (SETTLES.has(method)) {
            waits.push({ at: later, start: callee.property.start });
            for (const arg of node.arguments) {
              callbacks.add(arg);
              spans.push([arg.start, arg.end]);
            }
          }
        }
        break;
      }
    }
    return true;
  });

  return { waits, writes };
}

/**
 * The functions of a program, each with the name it is known by.
 *
 * @param program - The tree.
 * @returns Every function, nested ones included, in source order.
 */
function functions(program: Node): { name: string; node: Anything }[] {
  const found: { name: string; node: Anything }[] = [];
  const named = new Map<unknown, string>();

  walk(program, (node: Anything) => {
    if (node.type === 'VariableDeclarator' && node.init && node.id.type === 'Identifier') {
      named.set(node.init, node.id.name);
    } else if (node.type === 'MethodDefinition' || node.type === 'Property') {
      if (node.key?.name !== undefined) {
        named.set(node.value, node.key.name);
      }
    }

    if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression'
    ) {
      found.push({ name: node.id?.name ?? named.get(node) ?? '<anonymous>', node });
    }
    return true;
  });

  return found;
}

/**
 * Finds every module-level latch held across a wait in one file.
 *
 * @param file - Its path, whose extension decides the language.
 * @param source - What it holds.
 * @returns What was found, in source order. At most one per function and binding.
 * @throws When the file does not parse, because a file nothing could read is
 *   one the check silently skipped.
 */
export function latchesAcrossAwait(file: string, source: string): Latch[] {
  const { program, errors } = parseSync(file, source);

  if (errors.length > 0) {
    throw new Error(`${file} does not parse: ${errors[0]?.message}`);
  }

  const modules = moduleBindings(program.body);
  const lines: number[] = [];
  for (let at = source.indexOf('\n'); at !== -1; at = source.indexOf('\n', at + 1)) {
    lines.push(at);
  }
  const line = (offset: number): number => {
    let low = 0;
    let high = lines.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((lines[mid] as number) < offset) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    return low + 1;
  };

  const found: Latch[] = [];

  if (modules.size === 0) {
    return found;
  }

  const all = functions(program);

  for (const { name, node } of all) {
    const own = declared(node, true);
    // what the functions this one is written inside declare is not the module's either
    for (const outer of all) {
      if (outer.node !== node && outer.node.start <= node.start && node.end <= outer.node.end) {
        for (const each of declared(outer.node, false)) {
          own.add(each);
        }
      }
    }
    const mine = new Set([...modules].filter((each) => !own.has(each)));

    if (mine.size === 0) {
      continue;
    }

    const { waits, writes } = read(node, mine, source.length);
    const reported = new Set<string>();

    for (const first of writes) {
      for (const last of writes) {
        if (first.name !== last.name || reported.has(first.name) || last.at <= first.at) {
          continue;
        }

        const wait = waits.find((each) => each.at > first.at && each.at < last.at);

        if (wait !== undefined) {
          reported.add(first.name);
          found.push({
            binding: first.name,
            clear: line(last.start),
            fn: name,
            set: line(first.start),
            wait: line(wait.start),
          });
        }
      }
    }
  }

  return found;
}
