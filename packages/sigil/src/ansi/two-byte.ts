/**
 * Text this long or longer is asked whether V8 stores it two bytes a character.
 * Below it the guard costs 14 to 27 ns and the question 1.5 to 2.5, over the 5% a
 * one-byte string is allowed to pay, so a short string never asks. See `src/ansi/AGENTS.md`.
 */
const gate = 256;

/** Answers whether a string is stored one byte a character. */
type OneByte = (text: string) => boolean;

/**
 * What answers, until the first string long enough to ask has looked it up.
 * `node:v8` is not imported at module load: it costs about 240 us on node 26 and 700 on node 24 in a fresh
 * process, which every program that imports `ansi` would pay, and a program that
 * never styles a paragraph would pay it for nothing.
 */
let oneByte: OneByte | undefined;

/**
 * Finds `v8.isStringOneByteRepresentation()`, which Node has had since 22.15.
 * Where there is no `process.getBuiltinModule()`, no `node:v8` or no such
 * function -- a browser, a runtime that is not Node, a Node older than `engines`
 * -- every string answers that it is one byte, which is the class and what the
 * guards did before there was a question.
 *
 * @returns The question, or one that always answers yes.
 */
function lookup(): OneByte {
  const v8 =
    typeof process !== 'undefined' && typeof process.getBuiltinModule === 'function'
      ? process.getBuiltinModule('node:v8')
      : undefined;
  return typeof v8?.isStringOneByteRepresentation === 'function'
    ? v8.isStringOneByteRepresentation
    : () => true;
}

/**
 * Whether a string is long enough to be worth asking about and stored two bytes
 * a character, which is what makes a regular expression scan it a character at a
 * time: 212 to 260 ns over a 920-character paragraph where a one-byte one is 30
 * to 40, and the same string answered by `includes()` is 40 to 105. Which is
 * a property of how V8 stored the string and not of what it holds -- a slice of a
 * two-byte string holding nothing above U+007F is two bytes still, and is
 * answered correctly either way, since both guards ask the same question.
 *
 * @param text - The string.
 * @returns `true` for a long string V8 holds two bytes a character.
 */
export function isTwoByte(text: string): boolean {
  if (text.length < gate) {
    return false;
  }
  oneByte ??= lookup();
  return !oneByte(text);
}
