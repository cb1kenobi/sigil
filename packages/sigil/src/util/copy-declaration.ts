/**
 * Copies a declaration into a new object for the library to own and normalize.
 *
 * Every array the declaration carries — `alias`, `args`, `choices`, `default`,
 * `env`, and anything custom — is copied too, so nothing reachable from the
 * parser's copy can be appended to and have that reach back into the schema
 * and change what the next parse sees.
 *
 * The copy is shallow beyond that: functions and objects are shared, because
 * a library cannot meaningfully clone a `run` handler or a `transform`. The
 * parser never writes to those.
 *
 * @param it - The declaration to copy.
 * @returns A new object with the same properties.
 */
export function copyDeclaration<T extends object>(it: T): T {
  return copyArrays({ ...it });
}

/**
 * The second half of {@link copyDeclaration}, for an object the caller has just
 * made: copies every array it holds, in place.
 *
 * Its own function so that a caller that builds a fresh object anyway -- the option map
 * spreading a declaration to fill in its `format` -- does not spread it a second time
 * to get the arrays copied (SIG-1337). `Object.keys()` rather than `Object.entries()`,
 * which allocates a pair for every property to read the one value the loop wants.
 *
 * @param copy - An object nobody else holds.
 * @returns The same object.
 */
export function copyArrays<T extends object>(copy: T): T {
  const own = copy as Record<string, unknown>;
  for (const key of Object.keys(own)) {
    const value = own[key];
    if (Array.isArray(value)) {
      own[key] = [...value];
    }
  }
  return copy;
}
