import { Internal } from '../types.js';
import { diagnostic } from './diagnostic.js';
import { escapeControls } from './escape-controls.js';

/**
 * Whether an object was built by **another copy** of this package.
 *
 * An extension is built against a copy of `@ttylabs/sigil` of its own, and a hook
 * of its that calls that copy's `initCommand()` or `initOption()` hands back an
 * object whose parser state is under *that* copy's `Internal` -- a different
 * symbol, which this copy cannot read. `Internal` is described, and a description
 * is the only thing two copies of one symbol share: so a symbol of this
 * description that is not ours is a copy's.
 *
 * A plain declaration carries no symbol of the kind and is not foreign, which is why
 * this is not "lacks `Internal`": a registry takes declarations too.
 *
 * @param it - What a registry was handed.
 * @returns Whether it holds another copy's parser state.
 */
export function foreignInternal(it: unknown): boolean {
  if (it === null || typeof it !== 'object') {
    return false;
  }

  for (const symbol of Object.getOwnPropertySymbols(it)) {
    if (symbol !== Internal && symbol.description === Internal.description) {
      return true;
    }
  }

  return false;
}

const HINTS = {
  argument:
    'A hook of an extension has to declare an argument -- args.push(declaration) -- and leave building it to the app that mounted it, rather than pushing one its own copy built',
  command:
    "A command of an extension is declared on its schema's `commands`, or from a hook with commands.add(declaration), and the app that mounted it builds it, rather than built by its own copy's initCommand() and added",
  option:
    "A hook of an extension has to declare an option -- options.add(declaration) -- and leave building it to the app that mounted it, rather than calling its own copy's initOption()",
} as const;

/**
 * Refuses an object another copy of this package built.
 *
 * @param it - What a registry was handed.
 * @param what - What it is, for the message: `argument`, `command` or `option`.
 * @param name - What it is called, when that can be read.
 * @throws If it was built by another copy.
 */
export function assertOwnCopy(
  it: unknown,
  what: 'argument' | 'command' | 'option',
  name: unknown
): void {
  if (!foreignInternal(it)) {
    return;
  }

  throw diagnostic(
    TypeError,
    'SIGIL_FOREIGN_INTERNAL',
    `The ${what} ${typeof name === 'string' ? `"${escapeControls(name)}" ` : ''}was built by another copy of sigil, which this copy cannot read. ${HINTS[what]}`
  );
}
