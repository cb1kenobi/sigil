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

/** What reads a parse that another copy may have built, for the message. */
const READERS = {
  catalog: 'command catalog',
  prompt: 'prompt',
} as const;

/**
 * Refuses a parse another copy of this package built, before a reader walks it.
 *
 * A prompt that names an `option`, and the command catalog, read a parse's
 * commands at `cmd[Internal]`, which is this copy's symbol: a state another copy
 * built carries that copy's, so the read is `undefined` and what failed was
 * `Cannot read properties of undefined (reading 'options')` -- a property of a
 * symbol the caller cannot see. It is the registries' rule again, refuse rather
 * than read, for the same reason: the fields of `Internal` are not a contract
 * between versions, so a reader never reaches through the other copy's key.
 *
 * Asked of the first context only, and only when this copy's key is missing,
 * so a state this copy built -- every one in an app with one runtime -- pays one
 * property read and nothing else; the symbols are walked on the way to a throw.
 *
 * @param contexts - A parse's command chain, as `ParseState.contexts` has it.
 * @param reader - What is about to read it.
 * @throws If the chain was built by another copy.
 */
export function assertOwnParse(
  contexts: readonly unknown[] | undefined,
  reader: keyof typeof READERS
): void {
  const first = contexts?.[0];
  if (
    first === null ||
    typeof first !== 'object' ||
    (first as { [Internal]?: unknown })[Internal] !== undefined ||
    !foreignInternal(first)
  ) {
    return;
  }

  throw diagnostic(
    TypeError,
    'SIGIL_FOREIGN_INTERNAL',
    `This ${READERS[reader]} was handed a parse that another copy of sigil built, and can only read one its own runtime built: the parser keeps its state under a key that is different in each copy, which this copy cannot see. There are two copies of @ttylabs/sigil in this process -- make the code that builds the parse and the code that reads it resolve one (\`npm ls @ttylabs/sigil\` lists what is installed)`
  );
}
