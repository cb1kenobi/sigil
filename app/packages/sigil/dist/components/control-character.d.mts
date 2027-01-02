/**
 * Whether a string holds a control character.
 *
 * @param value - The string to ask about.
 * @returns `true` if it holds one.
 */
export declare function holdsControl(value: string): boolean;
/**
 * Why a glyph cannot be drawn, or `undefined` if it can.
 *
 * The value is quoted with every control character escaped, since the message is
 * what a developer's terminal prints and the value is exactly what should not
 * reach it raw. This is the message a toggle's state name is refused with, which
 * says it as a prompt's refusal rather than a thrown error.
 *
 * @param what - What the glyph is, as the message names it: `spinner frames[1]`.
 * @param value - The glyph.
 * @returns The message, or `undefined` if the glyph holds no control character.
 */
export declare function controlFault(what: string, value: string): string | undefined;
/**
 * Throws if a glyph holds a control character.
 *
 * @param what - What the glyph is, as the message names it: `spinner frames[1]`.
 * @param value - The glyph.
 * @throws A `TypeError` naming `what` and quoting `value`, if it holds one.
 */
export declare function refuseControl(what: string, value: string): void;