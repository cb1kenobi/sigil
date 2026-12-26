import { diagnostic } from './diagnostic.js';
import { escapeControls } from './escape-controls.js';
import { sameValue } from './same-value.js';
import { choiceToken } from './transform.js';

/**
 * Refuses a declaration with a choice its `type` can never produce (SIG-1498): an
 * option, an argument or a config setting (SIG-1511).
 * `{ type: 'int', choices: ['1'] }` was accepted and then refused every value,
 * the `1` it lists included, since the value is a number and the choice a string.
 *
 * Only what is certain is refused. `auto` guesses, a `json` value given as
 * `input` is taken as it is, and a `transform` may return anything, so all three
 * are left alone. A `default` that is not a string is not coerced, so a choice it
 * equals, or one of its members, can be reached through it. `undefined` and
 * `false` are never judged: a conditional entry (`cond && 'x'`) leaves either,
 * and `false` is what a negated twin writes.
 *
 * @param decl - The declaration. A `type` left out is `string`.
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
      choice !== false &&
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
 * listed here, `auto` and `json` among them, is not judged.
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
        // the tag alone can be spoofed by an object with no `getTime()`
        Object.prototype.toString.call(value) === '[object Date]' &&
        typeof (value as Date).getTime === 'function' &&
        !Number.isNaN((value as Date).getTime())
      );
    default:
      return true;
  }
}
