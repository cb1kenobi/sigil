/**
 * What a block of declarations means on its own: `declare()`, `readDeclarations()` and
 * `isKnownProperty()`.
 *
 * They were written in `index.ts`, beside the exports. `declare()` is still on
 * `@ttylabs/sigil/style`, because `scripts/layout-measure.mjs` builds a layout's styles with it
 * from a built checkout; `readDeclarations()` is the toolchain's, from
 * `@ttylabs/sigil/internal/toolchain`, and `isKnownProperty()` is the template layer's and is on
 * neither (SIG-1272).
 */

import { escapeControls } from '../util/escape-controls.js';
import { readSettings, resolveKeyword } from './declaration.js';
import {
  initialStyle,
  inheritFrom,
  isProperty,
  type PropertyName,
  type Style,
} from './properties.js';
import { isShorthand } from './shorthand.js';
import { valueError } from './value.js';

/** One declaration, as written: a property or shorthand, and its value. */
export type Declarations = Record<string, string>;

/**
 * Reads a set of declarations into the longhand properties they set.
 *
 * Shorthands are expanded first, and the longhand parsers do the reading -- so
 * a bad value inside `padding: 1 nonsense` is reported against `padding-right`,
 * which is the property that could not take it, rather than against the
 * shorthand, which could not say which part was wrong.
 *
 * A cascade keyword is refused here rather than guessed at: "what does this
 * declaration set" has no answer for `inherit` without a parent, and this
 * function has none. `declare()` does, and takes them.
 *
 * @param declarations - What was written.
 * @returns The properties and their parsed values.
 */
export function readDeclarations(
  declarations: Declarations
): Partial<Record<PropertyName, unknown>> {
  const out: Partial<Record<PropertyName, unknown>> = {};

  for (const [name, value] of Object.entries(declarations)) {
    for (const setting of readSettings(name, value)) {
      if (setting.keyword) {
        throw valueError(
          `"${escapeControls(setting.keyword)}" is a cascade keyword: it means nothing without a cascade to resolve it against`
        );
      }
      out[setting.property] = setting.value;
    }
  }

  return out;
}

/**
 * A complete style: every property at its initial value, with these
 * declarations applied over the top.
 *
 * This is not the cascade -- there is no origin, no specificity, and no source
 * order here, and there is no parent to inherit from. It is what a single block
 * of declarations means on its own, which is what the cascade will be built out
 * of and what a test wants to write.
 *
 * @param declarations - What was written.
 * @param parent - A parent to inherit from. The initial values, if omitted.
 * @returns The resolved style.
 */
export function declare(declarations: Declarations = {}, parent?: Style): Style {
  const style = (parent ? inheritFrom(parent) : initialStyle()) as Record<PropertyName, unknown>;
  for (const [name, value] of Object.entries(declarations)) {
    for (const setting of readSettings(name, value)) {
      style[setting.property] = setting.keyword
        ? resolveKeyword(setting.keyword, setting.property, parent)
        : setting.value;
    }
  }
  return style as Style;
}

/**
 * Whether a name is something this system knows, shorthand or longhand.
 *
 * @param name - The property name, in CSS spelling or camelCase.
 * @returns Whether a declaration of it would be read.
 */
export function isKnownProperty(name: string): boolean {
  // asked directly rather than by parsing an empty value and reading the error
  // message, which is what this used to do: that made the answer depend on the
  // exact wording of a string in another module, and on no property's parser
  // ever failing for a different reason that happened to read the same way
  return isShorthand(name) || isProperty(name);
}
