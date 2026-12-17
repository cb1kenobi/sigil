/**
 * From a tree-sitter highlight capture to the token a sigil theme colors.
 *
 * A highlights query names what a node is -- `@keyword.function`, `@string.special.key`,
 * `@text.title` -- in a dotted vocabulary that editors share and that no two agree
 * on the edges of. A sigil token is one of the names `TOKEN_ROLE` in
 * `@ttylabs/sigil/theme` gives a role, so `highlightCode()` and this package draw in
 * the same colors from the same theme. This is the table between the two.
 *
 * What a capture is looked up as: the longest dotted prefix the table holds, so
 * `keyword.function` and `keyword.operator` need no row of their own while
 * `string.special.key` has one, because a JSON key is not what a `string.special`
 * is.
 */

/**
 * What a capture is drawn as.
 *
 * - a name: that token.
 * - `null`: nothing. The capture is **ignored** rather than cleared, so a node an
 *   operator or a bracket sits inside keeps what an enclosing capture gave it.
 * - {@link ERASE}: clear what an earlier capture drew. Only `@none` asks for it.
 */
export type CaptureToken = string | null | typeof ERASE;

/** A capture that clears what an earlier pattern drew over the same text. */
export const ERASE: unique symbol = Symbol('erase');

/**
 * Every capture a built-in query uses, and the vocabulary the rest of the ecosystem
 * writes, filed by the token each draws as.
 *
 * Written out rather than derived, so that reading it says what a theme will do. A
 * name with no row, and no prefix with one, is unmapped and draws as nothing -- which
 * `should map every capture a shipped query uses` keeps from happening to a built-in.
 *
 * **Identifiers are deliberately nothing.** `@variable` and `@variable.parameter`
 * would color every name in a program, and a theme with six colors then has none
 * left to say what a keyword is. The same goes for `@property` in the
 * JavaScript family, where it is every `obj.name`; a grammar's own table row
 * overrides it (`property` is a token for a YAML key and a JSON one, where it is
 * the whole point).
 */
const ROWS: ReadonlyArray<readonly [string, CaptureToken]> = [
  // what every highlighter draws
  ['comment', 'comment'],
  ['function', 'function'],
  ['keyword', 'keyword'],
  ['number', 'number'],
  ['string', 'string'],
  ['type', 'type'],
  ['error', 'invalid'],
  // the same, under the other generation's names
  ['boolean', 'constant'],
  ['character', 'string'],
  ['conditional', 'keyword'],
  ['exception', 'keyword'],
  ['float', 'number'],
  ['include', 'keyword'],
  ['method', 'function'],
  ['repeat', 'keyword'],
  ['storage', 'keyword'],
  ['tag', 'keyword'],
  // names and namespaces read as types, which is the color a reader expects of them
  ['constructor', 'type'],
  ['module', 'type'],
  ['namespace', 'type'],
  // constants, and what a program names that is built in
  ['constant', 'constant'],
  ['variable.builtin', 'variable'],
  ['label', 'variable'],
  ['property', 'property'],
  ['variable.member', 'property'],
  ['field', 'property'],
  ['attribute', 'meta'],
  ['meta', 'meta'],
  ['preproc', 'meta'],
  ['define', 'meta'],
  // a key is a property, which `string` would otherwise swallow
  ['string.special.key', 'property'],
  ['string.regexp', 'regexp'],
  ['string.regex', 'regexp'],
  // an escape sits inside the string it belongs to, and draws as it does
  ['string.escape', null],
  ['escape', null],
  // markup, in both of its generations
  ['text.title', 'heading'],
  ['markup.heading', 'heading'],
  ['text.literal', 'code'],
  ['markup.raw', 'code'],
  ['text.uri', 'string'],
  ['markup.link.url', 'string'],
  ['text.reference', 'link'],
  ['markup.link', 'link'],
  ['text.emphasis', 'emphasis'],
  ['markup.italic', 'emphasis'],
  ['text.strong', 'strong'],
  ['markup.strong', 'strong'],
  // a patch
  ['diff.plus', 'inserted'],
  ['diff.minus', 'deleted'],
  ['diff.delta', null],
  // what a pattern says to leave be
  ['markup', null],
  ['text', null],
  ['embedded', null],
  ['operator', null],
  ['punctuation', null],
  ['variable', null],
  ['parameter', null],
  ['spell', null],
  ['nospell', null],
  ['conceal', null],
  ['injection', null],
  ['local', null],
  ['none', ERASE],
];

/** The table, as a `Map` for the reason `TOKEN_ROLE` is one: a capture is a name somebody typed. */
export const CAPTURE_TOKENS: ReadonlyMap<string, CaptureToken> = new Map(ROWS);

/**
 * What a capture draws as, under an app's overrides and then the table.
 *
 * @param name - The capture's name, without its `@`.
 * @param overrides - Rows to read before the table's, which a grammar or an app wrote.
 * @returns The token, `null` to draw nothing, {@link ERASE} to clear, or `undefined`
 * where neither the overrides nor the table say.
 */
export function tokenForCapture(
  name: string,
  overrides?: ReadonlyMap<string, CaptureToken>
): CaptureToken | undefined {
  let from = name;
  for (;;) {
    const own = overrides?.get(from);
    if (own !== undefined) {
      return own;
    }
    const row = CAPTURE_TOKENS.get(from);
    if (row !== undefined) {
      return row;
    }
    const dot = from.lastIndexOf('.');
    if (dot < 0) {
      return undefined;
    }
    from = from.slice(0, dot);
  }
}
