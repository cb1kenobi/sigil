import { diagnostic } from '../util/diagnostic.js';
import { escapeControls } from '../util/escape-controls.js';
import { isPlainObject, sameValue } from '../util/same-value.js';
import { choiceToken } from '../util/transform.js';

/**
 * Refuses a declaration with a choice its `type` can never produce (SIG-1498).
 * `{ type: 'int', choices: ['1'] }` was accepted and then refused every value,
 * the `1` it lists included, since the value is a number and the choice a string.
 *
 * Only what is certain is refused. `auto` guesses, and a `transform` may return
 * anything, so both are left alone. A `default` that is not a string is not
 * coerced, so a choice it equals, or one of its members, can be reached through
 * it. `undefined` is never judged, and is what a conditional entry leaves.
 *
 * @param decl - The option or argument, with its `type` settled.
 * @param label - What the message calls it, such as `option --n`.
 * @throws `SIGIL_CONTRADICTORY_DECLARATION` naming the first such choice.
 */
export function assertProducibleChoices(
  decl: {
    choices?: readonly unknown[];
    default?: unknown;
    transform?: unknown;
    type?: string;
  },
  label: string
): void {
  const { choices, default: fallback, transform, type = 'string' } = decl;
  if (!choices || transform) {
    return;
  }

  const fallbacks: readonly unknown[] =
    typeof fallback === 'string' || fallback === undefined
      ? []
      : Array.isArray(fallback)
        ? [fallback, ...fallback]
        : [fallback];

  for (const choice of choices) {
    if (
      choice !== undefined &&
      !canProduce(type, choice) &&
      !fallbacks.some((value) => sameValue(choice, value))
    ) {
      // a string is quoted so that `"1"` and `1` read as the two they are
      // only a list or an object is spelled as JSON, which would call `NaN` `null`;
      // `date` spells a `Date` as ISO and everything else with `String()`
      const structured = typeof choice === 'object' && choice !== null && !(choice instanceof Date);
      const text =
        typeof choice === 'string'
          ? JSON.stringify(choice)
          : choiceToken(choice, structured ? 'json' : 'date');
      throw diagnostic(
        Error,
        'SIGIL_CONTRADICTORY_DECLARATION',
        `The choice ${escapeControls(text)} of ${escapeControls(label)} is not a value its type "${type}" can produce`
      );
    }
  }
}

/**
 * Whether reading a value as `type` can ever answer with this one. A type not
 * listed here, `auto` among them, is not judged.
 */
function canProduce(type: string, value: unknown): boolean {
  switch (type) {
    case 'bool':
    case 'yesno':
      return typeof value === 'boolean';
    case 'count':
    case 'int':
      return Number.isSafeInteger(value);
    case 'number':
      return typeof value === 'number' && !Number.isNaN(value);
    case 'string':
      return typeof value === 'string';
    case 'date':
      return (
        Object.prototype.toString.call(value) === '[object Date]' &&
        !Number.isNaN((value as Date).getTime())
      );
    case 'json':
      return isJson(value, new Set());
    default:
      return true;
  }
}

/** Whether `JSON.parse()` can answer with a value equal to this one. */
function isJson(value: unknown, seen: Set<unknown>): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    // `1e400` parses to `Infinity`; nothing parses to `NaN`
    return !Number.isNaN(value);
  }
  if (!(Array.isArray(value) || isPlainObject(value)) || seen.has(value)) {
    return false;
  }
  seen.add(value);
  const all = Object.values(value as object).every((member) => isJson(member, seen));
  seen.delete(value);
  return all;
}
