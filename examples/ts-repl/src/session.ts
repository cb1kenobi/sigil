/**
 * The REPL's engine: a persistent `node:vm` context, TypeScript run by stripping its
 * types, and the two questions the editor asks of it on every keystroke -- what could
 * be typed here, and what is the thing under the caret.
 *
 * Nothing in it knows about the terminal. `run()` is a line in and a value out, so the
 * tests ask it things as a program would.
 */

import { lift } from './lift.ts';
import { quietExperimental } from './quiet.ts';
import { describe, kind, properties, resolve, walk } from './runtime.ts';
import {
  bodyOf,
  declarations,
  declaredNames,
  lexicalNames,
  literalEndingAt,
  scan,
} from './scan.ts';
import { strip, TypeScriptError } from './strip.ts';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import vm from 'node:vm';

/** One thing the popup can offer. */
export interface Suggestion {
  readonly hint: string;
  readonly label: string;
}

/** What can be typed where the caret is, and the stretch of the line it replaces. */
export interface Completion {
  readonly from: number;
  readonly items: readonly Suggestion[];
  readonly to: number;
}

/** What the REPL itself answers to, before anything is run. */
export const DOT_COMMANDS: readonly Suggestion[] = [
  { hint: 'list the commands', label: '.help' },
  { hint: 'forget every binding and start again', label: '.clear' },
  { hint: 'run a file, a line at a time', label: '.load' },
  { hint: 'write this session to a file', label: '.save' },
  { hint: 'leave', label: '.exit' },
];

/** Words that begin a statement or an expression, for a bare name to complete to. */
const KEYWORDS = [
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'default',
  'delete',
  'else',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'interface',
  'let',
  'new',
  'null',
  'of',
  'return',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typeof',
  'var',
  'void',
  'while',
  'yield',
];

/** The names `Object.prototype` has for historical reasons, which nobody completes to. */
const LEGACY = /^__(?:proto|defineGetter|defineSetter|lookupGetter|lookupSetter)__$/;

/** How many names a popup is given: it shows eight and the rest is what a keystroke narrows. */
const MOST = 300;

/** A whole identifier, which is the only kind of name `.name` can be written for. */
const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u;

/** One character of an identifier, which is what a chain is made of. */
const IDENT = /[\p{ID_Continue}$]/u;

/** Where a chain of names ends and what is typed of its last name. */
interface Reference {
  /** The names before the dot, in order: `a.b.` is `['a', 'b']`. Empty for a bare name. */
  readonly chain: readonly string[];
  /** Where what is typed of the name starts. */
  readonly from: number;
  /** Where it ends. */
  readonly to: number;
  /**
   * A primitive literal the chain starts from -- `'abc'.` or `(42).` -- where it starts and a
   * value of its kind, with the chain only the names after it. There is no name to look up.
   */
  readonly literal?: { readonly start: number; readonly value: unknown };
  /** What is typed of it. */
  readonly word: string;
}

/**
 * The name at the caret and the chain of names before it.
 *
 * @param line - The line, types and all.
 * @param cursor - The caret.
 * @param whole - Whether the name is read through to its end, which the footer wants
 *   for the name the caret is in and completion does not.
 * @returns The reference, or `undefined` where the caret is not at a name: inside a
 *   string, after something that is not a chain of names or a primitive literal, such as
 *   `foo().`.
 */
export function referenceAt(line: string, cursor: number, whole = false): Reference | undefined {
  let from = cursor;
  while (from > 0 && IDENT.test(line.charAt(from - 1))) {
    from--;
  }
  let to = cursor;
  while (whole && to < line.length && IDENT.test(line.charAt(to))) {
    to++;
  }
  // a name that is inside a string or a comment is text
  const { skeleton } = scan(line, 'ts');
  if (cursor > 0 && line.charAt(cursor - 1) !== skeleton.charAt(cursor - 1)) {
    return undefined;
  }
  const word = line.slice(from, to);
  if (/^\d/.test(word)) {
    return undefined;
  }

  const chain: string[] = [];
  let at = from;
  while (line.charAt(at - 1) === '.') {
    let end = at - 1;
    if (line.charAt(end - 1) === '?') {
      end--;
    }
    // a literal is asked before a spread, since `42..` is a number and then a dot
    const literal = literalEndingAt(line, end);
    if (literal !== undefined) {
      return { chain, from, literal, to, word };
    }
    // a spread, `...rest`, is not a member access
    if (line.charAt(at - 2) === '.') {
      return chain.length === 0 ? { chain: [], from, to, word } : undefined;
    }
    let start = end;
    while (start > 0 && IDENT.test(line.charAt(start - 1))) {
      start--;
    }
    const name = line.slice(start, end);
    if (name === '' || /^\d/.test(name)) {
      return undefined;
    }
    chain.unshift(name);
    at = start;
  }
  if (chain.length > 0 && at > 0 && /[)\]'"`]/.test(line.charAt(at - 1))) {
    // `foo().bar.`: the chain begins with something that is not a name
    return undefined;
  }
  return { chain, from, to, word };
}

/**
 * The types out of a line, where a line that starts with a brace may be an object.
 *
 * The stripper reads a brace as a block, which an object with two properties is not, and
 * `compile()` reads `{ a: 1, b: 2 }` as the object it is -- once it has got past this. So a
 * line that does not strip is stripped again in parentheses, which keeps every character
 * where it was.
 *
 * @param code - A line.
 */
function stripLine(code: string): string {
  try {
    return strip(code);
  } catch (error) {
    if (!(error instanceof SyntaxError) || !code.trimStart().startsWith('{')) {
      throw error;
    }
    try {
      return strip(`(${code}\n)`).slice(1, code.length + 1);
    } catch {
      throw error;
    }
  }
}

/** What `createSession()` takes. */
export interface SessionOptions {
  /** Where `require()` resolves from. Defaults to the working directory. */
  readonly cwd?: string;
}

/** A REPL's engine. */
export interface Session {
  /** What could be typed at the caret. */
  complete(line: string, cursor: number): Completion | undefined;
  /** What the name the caret is in is, as far as running nothing can say. */
  describeAt(line: string, cursor: number): { expression: string; description: string } | undefined;
  /**
   * Runs a line and resolves with what its last expression was, in a box: a promise is
   * what a line came to and is not waited for, unless the line itself awaited.
   */
  run(code: string): Promise<{ readonly value: unknown }>;
  /** Forgets every binding. */
  reset(): void;
}

/**
 * The host's lazy globals that are cheap and quiet to read, so completion and the footer
 * may: `process.` is the one people type most. The others -- `localStorage`, which
 * warns, and the built-in modules a REPL started with `-e` gets -- are loaded by a line
 * that names them and by nothing else, and are listed as getters.
 */
const LAZY_SAFE = new Set(['Buffer', 'crypto', 'navigator', 'performance', 'process']);

/** The names a fresh context has of its own, which a host global is not one of. */
const BUILT_IN = new Set(vm.runInNewContext('Object.getOwnPropertyNames(globalThis)') as string[]);

/**
 * Builds a REPL's engine.
 *
 * @param options - Where it is.
 * @returns The session.
 */
export function createSession(options: SessionOptions = {}): Session {
  quietExperimental();
  let context: vm.Context;
  let passthrough: Map<string, () => unknown>;
  let global: object;
  let wrap: (value: unknown) => object;
  let lexical: Set<string>;
  let shadowing: Set<string>;

  /**
   * A fresh context holding what a program in `node` can reach that is not part of the
   * language: the console, the timers, `fetch`, `process`, and a `require`.
   *
   * Each is a getter on the sandbox that reads the host's own, so `fetch` is not loaded
   * until a line names it -- the way the host global is -- and a context that is thrown
   * away by `.clear` costs nothing to make.
   */
  function reset(): void {
    // no prototype: a getter on the host's `Object.prototype` would otherwise be reached by
    // the name lookup that evaluates a lexical binding
    const sandbox: Record<string, unknown> = Object.create(null);
    passthrough = new Map();
    lexical = new Set();
    shadowing = new Set();
    const host = globalThis as unknown as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(globalThis)) {
      // a context has a `console` of its own, which prints nothing at all
      if ((BUILT_IN.has(name) && name !== 'console') || name === 'global') {
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
      if (descriptor === undefined) {
        continue;
      }
      if ('value' in descriptor) {
        Object.defineProperty(sandbox, name, {
          configurable: true,
          enumerable: false,
          value: descriptor.value,
          writable: true,
        });
        continue;
      }
      // a lazy global, which is loaded when something names it and not before
      const get = (): unknown => host[name];
      if (LAZY_SAFE.has(name)) {
        passthrough.set(name, get);
      }
      Object.defineProperty(sandbox, name, {
        configurable: true,
        enumerable: false,
        get,
        set(value: unknown) {
          // an assignment replaces the getter, as it does on the real global
          Object.defineProperty(sandbox, name, {
            configurable: true,
            enumerable: false,
            value,
            writable: true,
          });
        },
      });
    }
    sandbox.require = createRequire(join(options.cwd ?? process.cwd(), '[repl]'));
    context = vm.createContext(sandbox, { name: 'repl' });
    // captured once: a program can rebind the name, and nothing here asks it again
    global = vm.runInContext('globalThis', context) as object;
    // and `Object` of the context's own, for a literal: it wraps in the context's `String` and so
    // on, which a program may have added to, where the host's would not
    wrap = vm.runInContext('Object', context) as (value: unknown) => object;
    vm.runInContext('var global = globalThis', context);
  }
  reset();

  /** The script for a line, or the error that says why there is none. */
  function compile(js: string): vm.Script | { async: vm.Script } {
    const options = {
      filename: 'repl',
      importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
    };
    const trimmed = js.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      // `{ a: 1 }` is an object here, not a block, as it is in `node`
      try {
        return new vm.Script(`(${trimmed})`, options);
      } catch {
        // a block it is
      }
    }
    // a line with a top-level `await` is a syntax error to a script, and as the body of an
    // async function it is not, so a script that fails to compile is tried as one. One that
    // *compiles* may still be a call of a function called `await` -- `await (p)`, `await [p][0]`
    // -- which fails at run time, so those are tried as async first and the script is the
    // fallback. A line that declares a function or a class is never tried as one async
    // expression, which would declare nothing (`async function f() { await (x) }`), or call
    // it (`function f() {} (await p)`) -- only lifted. And such an `await` inside a body
    // declared on the line is the function's own, so it alone does not make the line async:
    // the script declares it as written. One anywhere else does, inside a bracket or not
    const found = scan(js, 'js');
    const bodies = declarations(found)
      .filter((d) => d.keyword === 'function' || d.keyword === 'class')
      .map((d) => bodyOf(found.skeleton, d.after, found.depth) ?? { start: d.after, end: d.end });
    const declaresFunction = bodies.length > 0;
    const asyncFirst = [...found.skeleton.matchAll(/\bawait\s*[([]/g)].some(
      ({ index }) => !bodies.some(({ start, end }) => index >= start && index < end)
    );
    const body = js.replace(/[\s;]+$/, '');
    const asynchronous = (): { async: vm.Script } | undefined => {
      for (const make of [
        ...(declaresFunction ? [] : [() => `(async () => ({ value: (\n${body}\n) }))()`]),
        () => `(async () => {\n${lift(js)}\n})()`,
      ]) {
        const source = make();
        try {
          return { async: new vm.Script(source, options) };
        } catch {
          // the next shape
        }
      }
      return undefined;
    };
    if (asyncFirst) {
      const script = asynchronous();
      if (script !== undefined) {
        return script;
      }
    }
    try {
      return new vm.Script(js, options);
    } catch (error) {
      if (/\bawait\b/.test(found.skeleton)) {
        const script = asynchronous();
        if (script !== undefined) {
          return script;
        }
      }
      throw error;
    }
  }

  return {
    complete(line, cursor) {
      const trimmed = line.trimStart();
      const lead = line.length - trimmed.length;
      if (trimmed.startsWith('.') && cursor >= lead && !/\s/.test(line.slice(lead, cursor))) {
        const word = line.slice(lead, cursor);
        const to = lead + (/^\S*/.exec(line.slice(lead))?.[0].length ?? 0);
        return { from: lead, items: DOT_COMMANDS.filter((c) => c.label.startsWith(word)), to };
      }
      const reference = referenceAt(line, cursor);
      if (reference === undefined) {
        return undefined;
      }
      const { chain, from, literal, word } = reference;
      // reading to the end of the name it is in, so that what is under the caret is replaced
      const to = referenceAt(line, cursor, true)?.to ?? cursor;
      let names: Suggestion[];
      if (chain.length === 0 && literal === undefined) {
        if (word === '') {
          // a popup on every space would be noise: a name is asked for by typing one
          return undefined;
        }
        const seen = new Set<string>();
        names = [
          ...properties(global)
            .filter((p) => p.own && (word.startsWith('_') || !LEGACY.test(p.name)))
            .map((p) => ({ hint: p.hint, label: p.name })),
          ...[...lexical].map((label) => ({ hint: hintOfName(label), label })),
          ...KEYWORDS.map((label) => ({ hint: 'keyword', label })),
        ].filter((n) => !seen.has(n.label) && seen.add(n.label));
      } else {
        const found = lookup(reference, chain);
        if (!found.found) {
          return undefined;
        }
        names = properties(found.value)
          // a name that is not an identifier would be inserted as `obj.foo-bar`
          .filter((p) => IDENTIFIER.test(p.name))
          .filter((p) => word.startsWith('_') || !LEGACY.test(p.name))
          .map((p) => ({ hint: p.hint, label: p.name }));
      }
      const lower = word.toLowerCase();
      const matching = names.filter(
        (n) => n.label !== word && n.label.toLowerCase().startsWith(lower)
      );
      // the ones that begin with what was typed, case and all, are what Tab completes to,
      // so they go first; the order the value gave them is kept inside each group
      const items = [
        ...matching.filter((n) => n.label.startsWith(word)),
        ...matching.filter((n) => !n.label.startsWith(word)),
      ].slice(0, MOST);
      return { from, items, to };
    },

    describeAt(line, cursor) {
      const reference = referenceAt(line, cursor, true);
      if (reference === undefined) {
        return undefined;
      }
      const { chain, word } = reference;
      const names = [...chain, word];
      if (word === '' || cursor < reference.from) {
        return undefined;
      }
      const found = lookup(reference, names);
      const expression =
        reference.literal === undefined
          ? names.join('.')
          : line.slice(reference.literal.start, reference.to);
      if (!found.found) {
        return found.getter ? { description: 'getter, not read', expression } : undefined;
      }
      return { description: describe(found.value), expression };
    },

    reset,

    async run(code) {
      const js = stripLine(code);
      const script = compile(js);
      lexical = new Set([...lexical, ...declaredNames(js)]);
      const run = (s: vm.Script): unknown => s.runInContext(context, { breakOnSigint: true });
      // boxed, because a promise a line evaluates to is a value to print and not something
      // to wait for: returned from an async function it would be adopted, and one that never
      // settles would end the process
      if ('async' in script) {
        // a line with no value to return comes back with none
        return (
          ((await run(script.async)) as { value: unknown } | undefined) ?? { value: undefined }
        );
      }
      const value = run(script);
      // only a line that ran: one that failed may not have declared what it names
      shadowing = new Set([...shadowing, ...lexicalNames(js)]);
      return { value };
    },
  };

  /** Where a reference's names lead: off a literal's stand-in, or from the context. */
  function lookup(reference: Reference, names: readonly string[]): ReturnType<typeof resolve> {
    return reference.literal === undefined
      ? resolve(global, context, names, passthrough, shadowing)
      : walk({ found: true, value: wrap(reference.literal.value) }, names);
  }

  /** What a name the program declared is, for the popup. */
  function hintOfName(name: string): string {
    const found = resolve(global, context, [name], passthrough, shadowing);
    return found.found ? kind(found.value) : '';
  }
}

export { TypeScriptError };
