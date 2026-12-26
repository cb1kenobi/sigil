import { __ } from '../i18n/index.js';
import { CLIError } from '../util/cli-error.js';
import { errorMessage } from '../util/error-message.js';
import { escapeControls } from '../util/escape-controls.js';
import { isPlainObject } from '../util/same-value.js';

/**
 * What JSON cannot hold, asked before a write rather than discovered after one.
 *
 * `JSON.stringify` has three answers for a value it cannot represent and only
 * one of them is loud. It **throws** for a `BigInt`. It answers `undefined` --
 * the value, not a string -- for `undefined`, a function and a symbol, which
 * reaches a file as broken output. And it **silently rewrites** `NaN`,
 * `Infinity` and `-Infinity` as `null`, a `Map` or a `Set` as `{}`, and a class
 * instance as whatever its own enumerable keys happen to be. The third is the
 * reason this exists: a store that wrote them would be the silent-loss class
 * every other decision in this module refuses.
 *
 * A value with a **`toJSON`** passes and is not walked, which is this asking
 * what `JSON.stringify` will do rather than what the value holds:
 * `JSON.stringify` calls `toJSON` first and never looks at the rest, so an
 * object that said what it is in JSON has said it. A `Date` is the case that
 * matters -- its JSON form is an ISO string and the schema's own `date` type
 * reads one back, so it round trips through this module rather than through
 * JSON alone -- and a plain object with a `toJSON` is the same statement
 * somebody wrote by hand. What that method **answers** is not checked against
 * this table: `resolveToJson()` calls it, once, and the store writes the answer
 * as `JSON.stringify` would.
 *
 * Not translated. A value handed to `set()` is the **app's** own, and a file
 * cannot hold anything JSON cannot represent by construction, so nothing a user
 * writes can provoke this -- which is the line `dotted.ts` already draws.
 */

/** Why JSON cannot hold a value, or nothing where it can. */
function why(value: unknown): string | undefined {
  switch (typeof value) {
    case 'bigint':
      return 'JSON has no bigint';
    case 'function':
      return 'JSON has no function';
    case 'symbol':
      return 'JSON has no symbol';
    case 'undefined':
      return 'JSON has no undefined; delete the key instead';
    case 'number':
      return Number.isFinite(value) ? undefined : `JSON has no ${value}`;
    default:
      break;
  }

  return undefined;
}

/** What JSON writes an object of no kind it knows as, which is `{}`. */
function asEmpty(value: object): string {
  return `JSON writes a ${value.constructor?.name ?? 'value'} of this kind as {}`;
}

/**
 * Whether JSON can hold a value, and where it cannot.
 *
 * Walks, because the offending value is almost never the one that was handed
 * over: `set('server', { retries: Infinity })` is a plain object holding
 * something JSON turns into `null`, and a refusal that named `server` rather
 * than `server.retries` would be pointing at the thing that is fine.
 *
 * @param value - The value.
 * @param path - What to call it, which is a dotted path from the caller's own.
 * @returns `true`, or a sentence saying why not.
 */
export function jsonCanHold(value: unknown, path: string): true | string {
  // the objects this walk is inside, so that a cycle is a refusal rather than a
  // hang -- added and removed around the recursion rather than only added,
  // which is `copyInto()`'s own rule and for its reason: a value referenced
  // twice is a DAG that JSON writes twice, and only a genuine cycle is refused
  const answer = look(value, path, new WeakSet<object>());
  return answer ?? true;
}

/**
 * A refusal, with the path it was found at when that is not the value itself.
 *
 * One spelling for every store's `canRepresent()`: each walks its own format's
 * rules and each says where the trouble is, and three copies of the sentence
 * shape is how a JSON layer and an XML one come to say it differently in one
 * app.
 *
 * @param answer - Why the value cannot be held.
 * @param where - The dotted path it was found at, or `''` for the value itself.
 * @returns The refusal.
 */
export function atPath(answer: string, where: string): string {
  return where === '' ? answer : `${answer} (at "${escapeControls(where)}")`;
}

/** Whether an error is the runtime running out of stack, on V8 or JavaScriptCore. */
export function isStackOverflow(e: unknown): boolean {
  return e instanceof RangeError && /^Maximum call stack size exceeded\.?$/.test(e.message);
}

/** What a store says of a value its recursion cannot reach the bottom of. */
export const NESTED_TOO_DEEPLY = 'the value is nested too deeply';

/**
 * The refusal of a file whose nesting runs the stack out on the way in.
 *
 * @param what - What to call the file, already escaped.
 * @returns The error.
 */
export function readTooDeeply(what: string): CLIError {
  return new CLIError(__`Failed to read ${what}: it is nested too deeply`);
}

/**
 * A store's `canRepresent()` answer, with a stack overflow read as a refusal of
 * the value (SIG-1520): every check walks by recursion.
 */
export function answerWithinStack(ask: () => true | string): true | string {
  try {
    return ask();
  } catch (e: unknown) {
    if (!isStackOverflow(e)) {
      throw e;
    }
    return NESTED_TOO_DEEPLY;
  }
}

/** A value with every `toJSON` in it already asked, or why it cannot be. */
export type Resolved = { value: unknown; refusal?: undefined } | { refusal: string };

/** How `resolveToJson()` calls a `toJSON`, and how far it follows one. */
export interface ResolveOptions {
  /**
   * As `JSON.stringify` does it: `toJSON` is handed its key, every object is
   * walked by its own keys, and a `toJSON` method left on an answer is dropped.
   * Otherwise as `yaml` does it: no argument, plain objects and arrays only,
   * and the method stays for the store to refuse.
   */
  json?: boolean;
  /** How many `toJSON` answers may be nested, where the format sets a limit. */
  maxDepth?: number;
}

/** Thrown out of the walk to carry a refusal. */
class Refusal {
  readonly why: string;
  constructor(why: string) {
    this.why = why;
  }
}

/** The `toJSON` answers the walk is inside: how many, and where the first was. */
interface Unwrapped {
  depth: number;
  where: string;
}

/** Whether `JSON.stringify` writes an object by its own keys. */
function byKeys(value: object): boolean {
  return !(
    value instanceof Number ||
    value instanceof String ||
    value instanceof Boolean ||
    value instanceof BigInt
  );
}

/** A copy a walk can write into, holes, prototype and other keys kept. */
function writable(value: object): Record<string, unknown> {
  const list = Array.isArray(value);
  const all = Object.getOwnPropertyDescriptors(value) as unknown as Record<
    PropertyKey,
    PropertyDescriptor
  >;

  for (const key of Reflect.ownKeys(all)) {
    const it = all[key as string] as PropertyDescriptor;
    // an array's `length` cannot be made configurable
    if (!(list && key === 'length')) {
      it.configurable = true;
    }
    if ('writable' in it) {
      it.writable = true;
    }
  }

  const copy = list ? [] : (Object.create(Object.getPrototypeOf(value) as object | null) as object);
  return Object.defineProperties(copy, all) as Record<string, unknown>;
}

/**
 * A value with each `toJSON` in it asked **once** and replaced by its answer, so
 * that what a store checks is what it writes (SIG-1523) and an answer that leads
 * back to its own object is refused rather than recursed into (SIG-1503,
 * SIG-1519). The value itself where nothing in it has a `toJSON`, and never
 * modified. An invalid `Date` is left as it is, for the store to answer for.
 *
 * @param value - The value.
 * @param path - What to call it, which is a dotted path from the caller's own.
 * @param opts - Which serializer's calls to make.
 * @returns The resolved value, or why it cannot be resolved.
 * @throws A stack overflow, for a value nested deeper than the runtime reaches.
 */
export function resolveToJson(value: unknown, path: string, opts: ResolveOptions = {}): Resolved {
  const { json = false, maxDepth } = opts;
  const seen = new WeakSet<object>();

  const resolve = (
    value: unknown,
    where: string,
    key: string,
    outer: Unwrapped | undefined,
    unwrap: boolean
  ): unknown => {
    if (typeof value !== 'object' || value === null) {
      return value;
    }

    if (seen.has(value)) {
      throw new Refusal(atPath('a value that refers back to itself', where));
    }

    const toJSON = (value as { toJSON?: unknown }).toJSON;

    if (
      unwrap &&
      typeof toJSON === 'function' &&
      !(value instanceof Date && Number.isNaN(value.getTime()))
    ) {
      const inside = { depth: (outer?.depth ?? 0) + 1, where: outer?.where ?? where };
      if (maxDepth !== undefined && inside.depth > maxDepth) {
        throw new Refusal(
          atPath(
            `its toJSON answers nest more than ${maxDepth} deep, so it may never end`,
            inside.where
          )
        );
      }

      let said: unknown;
      try {
        said = json ? toJSON.call(value, key) : toJSON.call(value);
      } catch (e: unknown) {
        // the stack ran out, however much of it was this method's: a value or a
        // chain of answers that deep is what the caller has to hear of
        if (isStackOverflow(e)) {
          throw e;
        }
        throw new Refusal(
          atPath(`its own toJSON threw: ${errorMessage(e).split('\n')[0] as string}`, where)
        );
      }

      // the answer is inside this value, so one that leads back here is a
      // cycle. A `toJSON` that answers itself is not: it is called once
      if (said !== value) {
        seen.add(value);
      }
      try {
        return resolve(said, where, key, inside, false);
      } finally {
        seen.delete(value);
      }
    }

    const list = Array.isArray(value);
    if (!list && !(json ? byKeys(value) : isPlainObject(value))) {
      return value;
    }

    let copy: Record<string, unknown> | undefined;
    // `JSON.stringify` calls no second `toJSON` on an answer, so the store's
    // own serializer must not find one there
    if (json && !unwrap && typeof toJSON === 'function') {
      copy = list
        ? writable(value)
        : (Object.fromEntries(Object.entries(value)) as Record<string, unknown>);
      delete copy.toJSON;
    }

    // one frame a level, so no helper in the loop. An array is walked by its
    // indexes, so that a hole stays one
    const keys = list ? undefined : Object.keys(value);
    const count = keys === undefined ? (value as unknown[]).length : keys.length;
    seen.add(value);
    for (let i = 0; i < count; i++) {
      const at = keys === undefined ? `${i}` : (keys[i] as string);
      // a hole, or the `toJSON` just dropped
      if (!Object.hasOwn(copy ?? value, at)) {
        continue;
      }
      const it = (value as Record<string, unknown>)[at];
      const next = resolve(it, where === '' ? at : `${where}.${at}`, at, outer, true);
      if (!Object.is(next, it)) {
        copy ??= writable(value);
        // defined rather than assigned: a getter was copied as one
        Object.defineProperty(copy, at, {
          configurable: true,
          enumerable: true,
          value: next,
          writable: true,
        });
      }
    }
    // no `finally`: whatever throws ends the whole walk
    seen.delete(value);

    return copy ?? value;
  };

  try {
    return { value: resolve(value, path, path.slice(path.lastIndexOf('.') + 1), undefined, true) };
  } catch (e: unknown) {
    if (e instanceof Refusal) {
      return { refusal: e.why };
    }
    throw e;
  }
}

/** The walk, with the objects it is inside. */
function look(value: unknown, where: string, seen: WeakSet<object>): string | undefined {
  const at = (answer: string): string => atPath(answer, where);
  const answer = why(value);

  if (answer !== undefined) {
    return at(answer);
  }

  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  if (seen.has(value)) {
    return at('a value that refers back to itself');
  }

  // asked before the structure, because `JSON.stringify` asks it before the
  // structure: a value with a `toJSON` is written as whatever that answers, so
  // walking its own keys would refuse it for what it holds rather than for what
  // it says. `{ toJSON: () => 1 }` is a plain object and is still that statement
  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') {
    return undefined;
  }

  const list = Array.isArray(value);
  if (!list && !isPlainObject(value)) {
    return at(asEmpty(value));
  }

  seen.add(value);
  try {
    if (list) {
      // by index rather than through `map()`, because an array can have
      // **holes** and every array method skips one: `[1, , 2].map()` answers a
      // sparse array, so the walk destructured a hole and threw
      // `undefined is not iterable` out of a function whose whole job is to
      // name what cannot be written. `JSON.stringify` writes a hole as `null`,
      // which is the same silent rewrite `NaN` gets and is refused the same
      // way. Found by review, which expected it to pass rather than throw
      for (let i = 0; i < value.length; i++) {
        const label = where === '' ? `${i}` : `${where}.${i}`;

        if (!(i in value)) {
          return `JSON has no hole in an array; it writes one as null (at "${escapeControls(label)}")`;
        }

        const inner = look(value[i], label, seen);
        if (inner !== undefined) {
          return inner;
        }
      }
    } else {
      for (const [key, it] of Object.entries(value)) {
        const inner = look(it, where === '' ? key : `${where}.${key}`, seen);
        if (inner !== undefined) {
          return inner;
        }
      }
    }
  } finally {
    seen.delete(value);
  }

  return undefined;
}
