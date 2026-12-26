import { Argument, InternalState, Internal, InternalArgument } from '../../types.js';
import { assertProducibleChoices } from '../../util/assert-producible.js';
import { camelCase } from '../../util/camel-case.js';
import { copyDeclaration } from '../../util/copy-declaration.js';
import { diagnostic } from '../../util/diagnostic.js';
import { envNames } from '../../util/env-names.js';
import { escapeControls } from '../../util/escape-controls.js';
import { lockDerived } from '../../util/lock-derived.js';
import { resolveDesc } from '../../util/resolve-desc.js';
import { DATA_TYPES } from '../../util/transform.js';

// foo         optional
// <foo>       required
// [foo]       optional
// foo...      optional, multiple
// <foo...>    required, multiple
// [foo...]    optional, multiple
// [foo]...    optional, multiple

const argRequiredRE = /^(?:<([\w-]+)(\.\.\.)?>|\[([\w-]+)(\.\.\.)?\]|([\w-]+?))\s*(\.\.\.)?$/;

/**
 * Builds an internal argument from a declaration. The declaration is only ever
 * read: the normalized name, the `multiple` and `required` flags, the data
 * type, and the `Internal` state all land on a new object this library owns, so
 * the same declaration can be initialized again and see exactly what it saw the
 * first time.
 *
 * @param it - The argument declaration, or an already initialized argument.
 * @param defer - Whether the command this is built for locks its arguments when something
 * first asks for it, through `lockArg()`, rather than here (SIG-1356). Everything is
 * still read and refused here; only `lockDerived()` waits.
 * @returns A new internal argument.
 */
export function initArg(it: string | Argument | InternalArgument, defer = false): InternalArgument {
  if (it && typeof it === 'object' && Internal in it && it[Internal]?.state === InternalState.OK) {
    return it;
  }

  if (typeof it !== 'string' && (!it || typeof it !== 'object')) {
    throw diagnostic(
      TypeError,
      'SIGIL_ARGUMENT_INVALID',
      `Invalid argument definition: ${escapeControls(it)}`
    );
  }

  // copy the declaration instead of decorating it so the caller's object is
  // never written to
  const arg: Argument = typeof it === 'string' ? { name: it } : copyDeclaration(it);

  let { name } = arg;

  if (!name || typeof name !== 'string') {
    if (typeof name === 'number') {
      name = String(name);
    } else {
      throw diagnostic(Error, 'SIGIL_ARGUMENT_INVALID', 'Expected argument to have a name');
    }
  }

  const m = name.match(argRequiredRE);
  if (!m) {
    throw diagnostic(
      Error,
      'SIGIL_ARGUMENT_INVALID',
      `Invalid argument name: ${escapeControls(JSON.stringify(arg.name))}`
    );
  }

  const envs = envNames(arg.env, 'argument');

  // what `initOption()` does for an option. `outsideChoices()` takes a `choices`
  // that is not a list for none at all, so `choices: 'a'` accepted every value
  // and offered nothing, with nothing said
  if (arg.choices !== undefined && !Array.isArray(arg.choices)) {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      'Expected argument choices to be an array'
    );
  }

  if (arg.type !== undefined && !DATA_TYPES.has(arg.type)) {
    throw diagnostic(
      Error,
      'SIGIL_DATA_TYPE_UNSUPPORTED',
      `Argument "${escapeControls(arg.name)}" has unsupported data type "${escapeControls(arg.type)}"`
    );
  }

  if (arg.complete !== undefined && typeof arg.complete !== 'function') {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      'Expected argument complete to be a function'
    );
  }

  if (arg.transform && typeof arg.transform !== 'function') {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      'Expected argument transform function to be a function'
    );
  }

  // a description may have been written as a thunk; see `DescThunk`. Guarded
  // for the reason `initOption()` guards it: normalizing adds no key
  if (arg.desc !== undefined) {
    arg.desc = resolveDesc(arg.desc, () => `the "${escapeControls(arg.name)}" argument`);
  }

  arg.multiple ||= !!(m[2] || m[4] || m[6]);
  arg.name = (m[1] || m[3] || m[5]).trim();
  arg.required ||= !!m[1];
  arg.type ||= 'string';

  assertProducibleChoices(arg, `argument <${arg.name}>`);

  // the argument is a plain object: `required`, `type`, and the rest are read
  // on every parse, so changing one of those changes what the parser reads
  const internal = Object.defineProperty(arg, Internal, {
    configurable: true,
    value: {
      dest: camelCase(arg.name),
      envs,
      state: InternalState.OK,
    },
  }) as InternalArgument;

  // ...but the name and the environment list were just read to build the
  // destination and the fallbacks, so they cannot move afterwards -- now, or by the
  // command that holds the argument when it is first asked for (SIG-1356)
  if (defer) {
    unlocked.add(internal);
  } else {
    lockArgNow(internal);
  }

  return internal;
}

/**
 * The arguments that were built without being locked and have not been locked since.
 *
 * A `WeakSet` and not a key on the argument's `Internal` state, for the reason
 * `lock-command.ts` gives for a command's: that object is a published type.
 */
const unlocked = new WeakSet<InternalArgument>();

/**
 * Makes an argument's `name` and `env` read-only, if `initArg()` left that for later.
 *
 * Called by `lockCommand()` for every argument of a command that was built with its
 * locking deferred (SIG-1356), which is before any caller can hold the list. It does
 * nothing for an argument that was locked when it was built, and the second time.
 *
 * @param arg - The argument.
 */
export function lockArg(arg: InternalArgument): void {
  if (unlocked.delete(arg)) {
    lockArgNow(arg);
  }
}

/**
 * Whether an argument still waits to be locked.
 *
 * @param arg - The argument.
 * @returns `true` until `lockArg()` has run for it.
 */
export function isArgUnlocked(arg: InternalArgument): boolean {
  return unlocked.has(arg);
}

function lockArgNow(arg: InternalArgument): void {
  lockDerived(
    arg,
    ['env', 'name'],
    (prop) =>
      `Cannot set "${prop}" on the initialized "${escapeControls(arg.name)}" argument: it built the argument's destination and environment fallbacks, so declare another argument and replace this one in cmd[Internal].args instead`
  );
}
