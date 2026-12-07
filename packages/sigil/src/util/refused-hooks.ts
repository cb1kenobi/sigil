/**
 * Whether a `hooks` declaration is one the parser refuses: a truthy value that is
 * not a **plain object**, which is a number, a string, an array, a `Map`, or an
 * instance of a class.
 *
 * One definition, because the question is asked in five places and a sixth that
 * answered differently is how one schema comes to get one answer from `main()`
 * and another from `runCommand()`: `parse()` for the schema, `initCommand()` for
 * a command, and the three wrappers that copy a schema's hooks before `parse()`
 * sees it -- `runCommand()`, the REPL's commands and the REPL's value capture.
 * Those copy with `{ ...hooks }`, and a spread turns a number and an array into
 * `{}`, so the wrapper has to ask this first and hand the schema back as it
 * found it, for `parse()` to refuse in its own words (SIG-949).
 *
 * Plain is the prototype being `Object.prototype` or none. Every hook is read by
 * name, which walks the prototype chain, while the copy `initCommand()` and
 * `parse()` keep -- `{ ...hooks }` -- holds only **own** properties; so a hook
 * declared on a prototype was accepted by the check and then never ran, and a
 * `Map`, which has no hook of any name, was accepted as no hooks at all
 * (SIG-950). Refusing is the whole of the repair: the other way, copying what the
 * check read, would make `this` inside a hook a question and put every
 * inherited property of every instance into the copy. A falsy value is not
 * refused, as it never was: `hooks: cond && {...}` is `false` when it is off.
 *
 * `Object.prototype` is this realm's, so an object made in another one -- a `vm`
 * context -- is not plain here and is refused.
 *
 * @param hooks - The declaration's `hooks`.
 * @returns Whether it is truthy and not a plain object.
 */
export function refusedHooks(hooks: unknown): boolean {
  if (!hooks) {
    return false;
  }
  if (typeof hooks !== 'object' || Array.isArray(hooks)) {
    return true;
  }
  const proto = Object.getPrototypeOf(hooks) as object | null;
  return proto !== Object.prototype && proto !== null;
}
