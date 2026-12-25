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
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as object | null;
  return proto === Object.prototype || proto === null;
}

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
export function sameValue(a: unknown, b: unknown): boolean {
  if (sameLeaf(a, b)) {
    return true;
  }

  if (
    Object.prototype.toString.call(a) === '[object Date]' &&
    Object.prototype.toString.call(b) === '[object Date]'
  ) {
    // ## The tag is a claim and the method is the answer, so both are tried
    //
    // That test honours `Symbol.toStringTag`, so anything at all can answer
    // `[object Date]` here -- a class instance with
    // `get [Symbol.toStringTag]() { return 'Date' }`, or a plain object with the
    // same getter, both of which an object layer carries. Measured: `apply()`
    // threw `e.getTime is not a function` **after** assigning the layer, so the
    // caller was told the apply failed while the config had already changed,
    // and in a reload the same throw escapes a timer callback -- which is what
    // `#reload()` calls this outside the try that routes a read failure.
    //
    // So the comparison is attempted and a failure **falls through to the
    // walk**, which covers a missing method, one that is not a function, and
    // one that throws, in one rule rather than a `typeof` pair and a `catch`
    // that each answered half of it. Falling through rather than answering
    // `false` is the half that matters: two structurally equal plain objects
    // spoofing the tag really are the same thing, and `false` there was a
    // spurious publish on every reload -- the one failure this predicate exists
    // to prevent. Both found by review, one round apart
    let times: { mine: unknown; theirs: unknown } | undefined;
    try {
      times = { mine: (a as Date).getTime(), theirs: (b as Date).getTime() };
    } catch {
      // not comparable as dates, whatever the tag said
    }
    if (times) {
      return sameLeaf(times.mine, times.theirs);
    }
  }

  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((it, i) => sameValue(it, b[i]));
  }

  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
    );
  }

  return false;
}

/**
 * Whether two leaves are the same value.
 *
 * `===` rather than `Object.is`, with `NaN` added back. The difference between
 * them is `0` and `-0`, and `Object.is` reads those as two values -- which was
 * a spurious publish after **our own write**: `JSON.stringify(-0)` is `"0"`, so
 * a `set('n', -0)` followed by `save()` writes `0`, the reload reads `0`, and
 * handlers were handed a change nobody made. Measured, and found by review.
 * Nothing a config can observe tells the two apart and the one store that could
 * write the difference cannot, so they are one number here.
 *
 * `NaN` is equal to itself for the opposite reason: an object layer can hold one
 * and `===` would report it as moved on every reload.
 *
 * @param a - One leaf.
 * @param b - The other.
 * @returns Whether they are the same value.
 */
function sameLeaf(a: unknown, b: unknown): boolean {
  return (
    a === b ||
    (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b))
  );
}
