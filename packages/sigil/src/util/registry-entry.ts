import { diagnostic } from './diagnostic.js';

/**
 * Refuses what a registry was handed when it is not even an object.
 *
 * `commands.add()` and `options.add()` take a declaration or a built one, and both
 * are objects. A hook that passed anything else -- `null` from a lookup that found
 * nothing, a name where a declaration was meant -- reached the first property the
 * registry read and was told `Cannot read properties of null`, which says nothing of
 * which registry, or of what it wanted. An argument is not asked: `initArg()` takes
 * a string as well and refuses the rest with its own code.
 *
 * What it does **not** judge is the declaration inside: a missing name, a malformed
 * format, a value of the wrong kind each have a code of their own, raised by the
 * `init*()` that builds it.
 *
 * @param it - What the registry was handed.
 * @param what - The kind of entry the registry holds.
 * @throws If it is not an object, or is an array.
 */
export function assertRegistryEntry(it: unknown, what: 'command' | 'option'): void {
  if (it !== null && typeof it === 'object' && !Array.isArray(it)) {
    return;
  }

  const got =
    it === null || it === undefined
      ? String(it)
      : Array.isArray(it)
        ? 'an array'
        : `a ${typeof it}`;
  const example =
    what === 'command' ? "{ name: 'go', run() {} }" : "{ format: '--region <r>', desc: '...' }";

  throw diagnostic(
    TypeError,
    'SIGIL_REGISTRY_ENTRY_INVALID',
    `Cannot add ${got} to a command's ${what === 'command' ? 'commands' : 'options'}: pass a ${what} declaration such as ${example}, which the registry builds`
  );
}
