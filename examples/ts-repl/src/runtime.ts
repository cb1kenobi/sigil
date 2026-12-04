/**
 * Looking at a value in the REPL's context **without running anything of the user's**.
 *
 * Completion and the footer are asked on every keystroke, so they may not call a
 * function, read a getter or ask a proxy anything: `foo().` must not run `foo`, and
 * `obj.` must not run what `obj` defines. `node`'s own REPL gets that from an inspector
 * session evaluating with `throwOnSideEffect`; this takes the other way out the ticket
 * allowed, and **walks a plain chain of names and stops at anything it would have to run**.
 *
 * - A name is read from a property descriptor, and only a data property is followed. A
 *   getter ends the walk, and says so.
 * - A proxy ends it before a trap can be asked anything: `Object.getPrototypeOf()` and
 *   `Object.getOwnPropertyNames()` are traps.
 * - The first name of a chain is read off the context's own global by its descriptor
 *   too, and only a binding that is not a property of it (a `const`, a `let`) is
 *   evaluated by name, which is a read of a variable and runs nothing -- or throws,
 *   inside its temporal dead zone, which is "not found".
 *
 * A primitive literal is the exception that stays inside the rule: `'abc'.` and `(42).` are
 * read off the prototype of what wraps a value of that kind, which is a descriptor walk like
 * any other and runs nothing. What cannot be reached this way is `foo().bar`, `a[0].b` and
 * `(x as Foo).`: none of them is a chain of names. Those are where the type checker the
 * ticket does not ask for would be needed.
 */

import { types } from 'node:util';
import vm from 'node:vm';

/** What looking up a chain of names found. */
export type Lookup =
  | { readonly found: true; readonly value: unknown }
  | { readonly found: false; readonly getter: boolean };

/** A property a value has, and what it is as far as it can be said without reading it. */
export interface Property {
  readonly hint: string;
  readonly name: string;
  /** Whether the value has it itself rather than through its prototype chain. */
  readonly own: boolean;
}

/**
 * The lazy host globals the REPL put on the context's global as getters, by name, with the
 * getter it put there: a getter is safe to read only while it is still that function, since
 * a program can replace it.
 */
export type Passthrough = ReadonlyMap<string, () => unknown>;

const NOT_FOUND: Lookup = { found: false, getter: false };

/** An object or a function: what has properties of its own. */
function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/** What to walk for the properties of a value: itself, or what a primitive is wrapped in. */
function target(value: unknown): object | undefined {
  if (isObject(value)) {
    return value;
  }
  return value === undefined || value === null ? undefined : Object(value);
}

/**
 * The first name of a chain.
 *
 * Looked up the way `member()` looks up the rest: down the global's own prototype chain by
 * descriptor, a proxy ending it. A name that is nothing on that chain is a lexical binding
 * (a `const`, a `let`) or nothing, and only then is it evaluated -- by name, which reads a
 * variable. The chain is checked first because a name that is not on the global's own
 * properties still resolves through its prototypes, and a getter or a proxy there would run.
 *
 * @param global - The context's global object, captured when it was made. It is not
 *   evaluated again, since a program can rebind `globalThis`.
 * @param context - The REPL's context.
 * @param name - A name in it.
 * @param passthrough - The getters the REPL installed, which are safe to read.
 * @param shadowing - The names a `const`, `let` or `class` has declared.
 */
export function head(
  global: object,
  context: vm.Context,
  name: string,
  passthrough: Passthrough,
  shadowing: ReadonlySet<string> = new Set()
): Lookup {
  // a `const`, `let` or `class` shadows a property of the global with the same name, and is
  // a variable: reading it by name runs nothing
  if (shadowing.has(name)) {
    return byName(context, name);
  }
  let at: object | null = global;
  while (at !== null) {
    if (types.isProxy(at)) {
      return NOT_FOUND;
    }
    const descriptor = Object.getOwnPropertyDescriptor(at, name);
    if (descriptor !== undefined) {
      if ('value' in descriptor) {
        return { found: true, value: descriptor.value };
      }
      const ours = passthrough.get(name);
      if (at === global && ours !== undefined && descriptor.get === ours) {
        return { found: true, value: ours() };
      }
      return { found: false, getter: true };
    }
    at = Object.getPrototypeOf(at) as object | null;
  }
  return byName(context, name);
}

/** Words that evaluate to something other than a variable: `debugger` pauses an inspector. */
const NOT_A_VARIABLE = new Set(['debugger']);

/** A variable that is not a property of the global, read by its name. */
function byName(context: vm.Context, name: string): Lookup {
  if (NOT_A_VARIABLE.has(name)) {
    return NOT_FOUND;
  }
  try {
    return { found: true, value: vm.runInContext(name, context) };
  } catch {
    // not defined, or declared and not yet initialized
    return NOT_FOUND;
  }
}

/**
 * One step along a chain, off a data property.
 *
 * @param value - Where the chain has got to.
 * @param name - The next name.
 */
export function member(value: unknown, name: string): Lookup {
  let at: object | null | undefined = target(value);
  while (at !== undefined && at !== null) {
    if (types.isProxy(at)) {
      return NOT_FOUND;
    }
    const descriptor = Object.getOwnPropertyDescriptor(at, name);
    if (descriptor !== undefined) {
      if ('value' in descriptor) {
        return { found: true, value: descriptor.value };
      }
      return { found: false, getter: true };
    }
    at = Object.getPrototypeOf(at) as object | null;
  }
  return NOT_FOUND;
}

/**
 * Follows names off a value that is already in hand: a literal's stand-in, or what
 * `head()` found.
 *
 * @param start - Where the walk begins.
 * @param names - The names after it.
 */
export function walk(start: Lookup, names: readonly string[]): Lookup {
  let found = start;
  for (const name of names) {
    if (!found.found) {
      return found;
    }
    found = member(found.value, name);
  }
  return found;
}

/** Resolves a chain of names, the first against the context and the rest off the value. */
export function resolve(
  global: object,
  context: vm.Context,
  chain: readonly string[],
  passthrough: Passthrough,
  shadowing: ReadonlySet<string> = new Set()
): Lookup {
  const [first, ...rest] = chain;
  if (first === undefined) {
    return NOT_FOUND;
  }
  return walk(head(global, context, first, passthrough, shadowing), rest);
}

/** What a data property holds, or `undefined` where it is a getter or is not there. */
function data<T>(value: unknown, name: string): T | undefined {
  const found = member(value, name);
  return found.found ? (found.value as T) : undefined;
}

/**
 * A value whose own names are its indexes, too many of them to list.
 *
 * Every typed array and `Buffer` is one whatever its length: its `length` is a getter on
 * the shared prototype, which `data()` does not read, and nobody completes to an index.
 * An array and a string wrapper -- which is what a string's members are read through --
 * keep `length` as their own data property, so theirs is asked.
 */
function enormous(value: object): boolean {
  if (ArrayBuffer.isView(value)) {
    return true;
  }
  return (
    (Array.isArray(value) || types.isStringObject(value)) &&
    (data<number>(value, 'length') ?? 0) > 10_000
  );
}

/** How many entries a map or a set holds, off the built-in getter and not a subclass's. */
function sizeOf(value: object): number {
  const own = types.isMap(value) ? Map.prototype : Set.prototype;
  const getter = Object.getOwnPropertyDescriptor(own, 'size')?.get;
  return (getter?.call(value) as number | undefined) ?? 0;
}

/** The word for what is on a descriptor, without reading a getter. */
function hintOf(at: object, name: string): string {
  const descriptor = Object.getOwnPropertyDescriptor(at, name);
  if (descriptor === undefined) {
    return '';
  }
  if (!('value' in descriptor)) {
    return 'getter';
  }
  return kind(descriptor.value);
}

/**
 * The names a value has, its own first and then each prototype's.
 *
 * @param value - The value.
 * @returns Each name once, with whether it is the value's own and what it holds.
 */
export function properties(value: unknown): Property[] {
  const out: Property[] = [];
  const seen = new Set<string>();
  let at: object | null | undefined = target(value);
  for (let level = 0; at !== undefined && at !== null && level < 64; level++) {
    if (types.isProxy(at)) {
      break;
    }
    const names = level === 0 && enormous(at) ? [] : Object.getOwnPropertyNames(at);
    for (const name of names) {
      // the indexes of an array are not what anybody completes
      if (seen.has(name) || (level === 0 && /^\d+$/.test(name))) {
        continue;
      }
      seen.add(name);
      out.push({ hint: hintOf(at, name), name, own: level === 0 });
    }
    at = Object.getPrototypeOf(at) as object | null;
  }
  return out;
}

/** The class a source text says a function is, and `undefined` for any other kind. */
function className(fn: Function): string | undefined {
  // the built-in `toString`, so a function that defines its own is not asked
  const source = Function.prototype.toString.call(fn);
  return /^class\b/.test(source) ? data<string>(fn, 'name') || '(anonymous)' : undefined;
}

/**
 * One word for what a value is: its `typeof`, or for an object the name of its
 * constructor. Used beside a name in the popup.
 *
 * @param value - The value.
 */
export function kind(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'function') {
    return className(value) === undefined ? 'function' : 'class';
  }
  if (typeof value !== 'object') {
    return typeof value;
  }
  return constructorName(value) ?? 'object';
}

/** The name of the constructor an object was made by, if it has one that says. */
function constructorName(value: object): string | undefined {
  if (types.isProxy(value)) {
    return 'Proxy';
  }
  let at: object | null = value;
  for (let level = 0; at !== null && level < 64; level++) {
    if (types.isProxy(at)) {
      return undefined;
    }
    const descriptor = Object.getOwnPropertyDescriptor(at, 'constructor');
    if (
      descriptor !== undefined &&
      'value' in descriptor &&
      typeof descriptor.value === 'function'
    ) {
      // the name through its own descriptor: a class may declare a static getter for it
      return data<string>(descriptor.value, 'name') || undefined;
    }
    at = Object.getPrototypeOf(at) as object | null;
  }
  return undefined;
}

/**
 * What a value is, as far as looking at it at runtime can say. **This is not a type**:
 * a function is its name and how many parameters it declared, an object is the class
 * that made it, and a number is a number whatever it was annotated as -- which is the
 * whole of what the footer claims.
 *
 * @param value - The value.
 * @returns A short description.
 */
export function describe(value: unknown): string {
  switch (typeof value) {
    case 'function': {
      const klass = className(value);
      if (klass !== undefined) {
        return `class ${klass}`;
      }
      const type = constructorName(value);
      const word =
        type === 'AsyncFunction'
          ? 'async function'
          : type === 'GeneratorFunction'
            ? 'function*'
            : type === 'AsyncGeneratorFunction'
              ? 'async function*'
              : 'function';
      const length = data<number>(value, 'length') ?? 0;
      const params = length === 1 ? '1 parameter' : `${length} parameters`;
      return `${word} ${data<string>(value, 'name') || '(anonymous)'}, ${params}`;
    }
    case 'string':
      return value.length === 1 ? 'string, 1 character' : `string, ${value.length} characters`;
    case 'object': {
      if (value === null) {
        return 'null';
      }
      if (types.isProxy(value)) {
        return 'Proxy';
      }
      if (Array.isArray(value)) {
        return `Array(${data<number>(value, 'length') ?? 0})`;
      }
      const name = constructorName(value);
      if (name === undefined) {
        return 'object with no prototype';
      }
      if (types.isMap(value) || types.isSet(value)) {
        return `${name}(${sizeOf(value)})`;
      }
      if (types.isPromise(value)) {
        return 'Promise';
      }
      if (name === 'Object') {
        const keys = Object.keys(value).length;
        return keys === 1 ? 'object, 1 key' : `object, ${keys} keys`;
      }
      return name;
    }
    default:
      return typeof value;
  }
}
