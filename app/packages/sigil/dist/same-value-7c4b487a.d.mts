/**
 * Whether a value is a plain object: one a config merges into, and walks
 * through rather than treat as a leaf.
 *
 * A class instance, a `Date`, a `Map` and a function are all leaves, because
 * merging into one makes no sense -- what would the result be an instance of?
 * So the structure a config owns is plain objects and arrays, and everything
 * else is a value it carries by reference.
 *
 * @param value - The value.
 * @returns Whether it is a plain object.
 */
declare function isPlainObject(value: unknown): value is Record<string, unknown>;
/**
 * Whether two values are the same thing: what a config reload asks before it
 * publishes a change, and what membership in `choices` is asked with (SIG-1463).
 *
 * Deliberately **not** `jsonc-write.ts`'s `same()`, which is `a === b` and says
 * where it lives that identity is "the safe direction to be narrow in" -- there
 * a false `false` costs a no-op edit. Here it is the other way round: this is
 * what decides whether to *publish*, so a false `false` is a spurious
 * notification on every event, and the input that makes that concrete is a
 * `date` setting -- `transformValue()` builds a new `Date` on every read, so
 * identity would report a change each time the file was touched and nothing in
 * it had moved.
 *
 * So: `sameLeaf()` for a leaf, `getTime()` for a `Date`, and a structural walk
 * for a plain object or an array. What `sameLeaf()` is -- `===` with `NaN`
 * added back and `0` and `-0` read as one number -- is argued where it is
 * written, and both halves are measured there. This said `Object.is` and said
 * that `0` and `-0` read as *different*, which is the behaviour a review round
 * then removed with a reason: a reader trusting this would have put the
 * spurious publish after our own write back. Found by the round after it.
 *
 * A `Date` is matched with `Object.prototype.toString` rather than `instanceof`,
 * which is the call `overlay()` already makes for a boxed `String`: `instanceof`
 * is false across realms, and a `Date` from another realm is still a date.
 *
 * Everything else is compared by identity, which is right for what it reaches:
 * a `Map`, a class instance or a function is a leaf the merge carries by
 * reference, so an object layer re-applied with the same one is unchanged.
 *
 * No cycle guard: a config's merged view is built by `copyValue()`, which
 * refuses a cycle, and a value compared with a choice came from `JSON.parse` or
 * a coercion, so the walk is bounded by it. Two distinct cyclic objects, which
 * only code could write on both sides, would overflow it.
 *
 * @param a - One value.
 * @param b - The other.
 * @returns Whether an app would see the same thing.
 */
declare function sameValue(a: unknown, b: unknown): boolean;
export { sameValue as n, isPlainObject as t };