/**
 * Reading one declaration into the longhands it sets.
 *
 * Shared by `declare()`, by the stylesheet parser, and by the cascade's props
 * path, because all three read the same syntax and none of them should carry its
 * own copy of "expand the shorthand, then let the longhand parsers do the
 * reading".
 */

import { escapeControls } from '../util/escape-controls.js';
import {
  INHERITED,
  parseDeclaration,
  propertyLonghands,
  PROPERTIES,
  type PropertyName,
  type Style,
} from './properties.js';
import { expandShorthand, isShorthand, shorthandLonghands } from './shorthand.js';
import { StyleError } from './value.js';

/**
 * The keywords that mean something to the cascade and nothing to a value parser.
 *
 * `value.ts` already notes that `inherit` is not a colour; the same is true of
 * every other property, so they are recognised once, here, rather than added to
 * fourteen grammars. `currentcolor` is deliberately not among them: it needs a
 * resolution order of its own -- a value that depends on another property of the
 * same element, resolved after the cascade has picked winners -- and nothing
 * needs it yet.
 */
export type WideKeyword = 'inherit' | 'initial' | 'unset';

const KEYWORDS: readonly string[] = ['inherit', 'initial', 'unset'];

/**
 * One longhand a declaration sets: a parsed value, or a keyword the cascade
 * resolves later.
 */
export interface Setting {
  readonly keyword?: WideKeyword;
  readonly property: PropertyName;
  readonly value?: unknown;
}

/**
 * The keyword a value is, if it is one.
 *
 * @param value - The value, as written.
 * @returns The keyword, or `undefined` for an ordinary value.
 */
export function wideKeyword(value: string): WideKeyword | undefined {
  const text = value.trim().toLowerCase();
  return KEYWORDS.includes(text) ? (text as WideKeyword) : undefined;
}

/**
 * The longhands a name sets, whatever value it is given: one for a property,
 * several for a shorthand or a multi-longhand alias.
 *
 * The cascade asks this to expand `padding: inherit`, which has to reach all
 * four edges with no value for any parser to read.
 *
 * @param name - A property or shorthand, in either spelling and any case.
 * @returns The longhands it covers.
 */
export function longhandsFor(name: string): readonly PropertyName[] {
  const longhands = shorthandLonghands(name) ?? propertyLonghands(name);
  if (!longhands) {
    throw new StyleError(`Unknown property "${escapeControls(name)}"`);
  }
  return longhands;
}

/**
 * Reads one declaration into the longhands it sets.
 *
 * @param name - A property or shorthand, in either spelling and any case.
 * @param value - The value, as written.
 * @returns One setting per longhand, in the order the expansion produced them.
 */
export function readSettings(name: string, value: string): Setting[] {
  const keyword = wideKeyword(value);
  if (keyword) {
    // a wide keyword covers every longhand the name covers, including the ones
    // an ordinary use of the shorthand would have left to a default -- it is
    // the shorthand's own rule, asked before there is a value to expand
    return longhandsFor(name).map((property) => ({ keyword, property }));
  }

  if (isShorthand(name)) {
    return expandShorthand(name, value).map(([property, raw]) => ({
      property,
      value: PROPERTIES[property].parse(raw),
    }));
  }

  return parseDeclaration(name, value).map(([property, parsed]) => ({
    property,
    value: parsed,
  }));
}

/** How many distinct `(name, value)` pairs `settingsFor()` keeps before it starts over. */
export const SETTINGS_CACHE_LIMIT = 1024;

/** Settled readings, by property name and then by the value as it was written. */
const settled = new Map<string, Map<unknown, readonly Setting[]>>();
let settledCount = 0;

/**
 * Reads one prop the way `readSettings()` does, once per `(name, value)`, and
 * hands back the same answer every time after.
 *
 * What it returns is **shared**, so it is frozen -- the list and every setting
 * in it -- and a caller reads it and does not write to it. That is safe for the
 * value inside as well, and this is the half the ticket (SIG-454) asked about:
 * every parsed value is a primitive or an object that is already shared and
 * already frozen -- a `Length` (`cells()`, `percent()`, `AUTO`, `NONE`), an
 * interned `Easing`, a `transition-property` list -- because the initial values
 * and the interning made them so long before there was a cache. A style that holds
 * one of them already shares it with every other style that does.
 *
 * It is a pure function of the two strings: no parser reads a media context, a
 * colour level, a parent or the clock, and the shorthand lookup is filled when
 * the module loads. So a stale answer needs a changed input, and a changed prop
 * is a different key. A prop that does not parse throws and is not remembered,
 * so it throws again, with the same message, every time it is asked about.
 *
 * Keyed by the value as the caller holds it rather than `String(value)`, so a
 * hit builds no string; `1` and `'1'` are two entries that agree. Bounded,
 * because a prop that carries data -- a width set from a reading, once a frame --
 * is a stream of distinct values, and a table that kept every one would be a
 * leak: at `SETTINGS_CACHE_LIMIT` the whole table is dropped, which costs the
 * hot entries one parse each and needs no bookkeeping per hit.
 *
 * @param name - A property or shorthand, in either spelling and any case.
 * @param value - The value, as written.
 * @returns One setting per longhand. Frozen: do not write to it, except for a
 * value that is not a string, a number or a boolean, which is outside the type and
 * is read afresh each time.
 */
export function settingsFor(name: string, value: boolean | number | string): readonly Setting[] {
  // a value the type does not allow is read as it is every time, by its string:
  // an array or an object is keyed by identity, so one mutated in place would be
  // served as it was
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    return readSettings(name, String(value));
  }

  let byValue = settled.get(name);
  const hit = byValue?.get(value);
  if (hit) {
    return hit;
  }

  const read = readSettings(name, String(value));
  for (const setting of read) {
    Object.freeze(setting);
  }
  Object.freeze(read);

  if (settledCount >= SETTINGS_CACHE_LIMIT) {
    settled.clear();
    settledCount = 0;
    byValue = undefined;
  }
  if (!byValue) {
    byValue = new Map();
    settled.set(name, byValue);
  }
  byValue.set(value, read);
  settledCount++;
  return read;
}

/**
 * Forgets every reading `settingsFor()` kept. For a test: nothing else needs it.
 */
export function clearSettingsCache(): void {
  settled.clear();
  settledCount = 0;
}

/** How many readings `settingsFor()` holds now. For a test, which asks it for the bound. */
export function settingsCacheSize(): number {
  return settledCount;
}

/**
 * What a wide keyword resolves to for one property.
 *
 * `inherit` is the parent's value whether or not the property inherits on its
 * own; `initial` is the table's; `unset` is whichever of the two the table says
 * the property does by default. With no parent there is nothing to inherit
 * from, so `inherit` is the initial value -- which is what the root gets.
 *
 * @param keyword - The keyword.
 * @param property - The property it was written on.
 * @param parent - The parent's resolved style, if there is a parent.
 * @returns The value.
 */
export function resolveKeyword(
  keyword: WideKeyword,
  property: PropertyName,
  parent: Style | undefined
): unknown {
  const inherits = keyword === 'inherit' || (keyword === 'unset' && INHERITED.includes(property));
  if (!inherits) {
    return PROPERTIES[property].initial;
  }
  return parent ? parent[property] : PROPERTIES[property].initial;
}
