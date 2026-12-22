/**
 * Text with nothing in it that any of the guards in this directory looks for.
 * Sixteen characters, one byte each: what is needed is a subject that does not
 * match, and that is not a single character.
 */
const sample = 'abcdefghijklmnop';

/**
 * Runs a pattern once over a plain string and hands it back, so that what V8
 * compiles it for is text the guards will usually see rather than whatever
 * reaches it first.
 *
 * V8 compiles a regular expression on its first execution and uses that
 * subject to choose how the compiled code scans. A first subject that is a
 * character or two long and hits at once -- `'\n'` for the styler, `'\u001b'`
 * or `'\u001b['` for the stripper -- compiled a scan that costs 240 ns over a
 * 920-character paragraph where the other costs 35, and the choice is kept for
 * the life of the process. Measured on node 26.15.1, arm64: after
 * `ansi.red('\n')` every later `render()` of a paragraph was 6.2 times chalk's time, and after
 * `strip('\u001b[')` every `strip()` 6.4 times `strip-ansi`'s, where a plain
 * first call leaves them at 1.0 and 0.8 to 1.0 (SIG-1377). One plain execution first
 * is enough, 100,000 short hits afterwards do not undo it, and it changes
 * nothing a pattern matches. The two-byte code is compiled apart and does not depend
 * on the first subject, so it needs nothing.
 *
 * The three guards are wrapped in this: `needsWork`, `starters` and `lowC1`, the
 * ones every styled or stripped string is asked about. `stripper` and `finder`,
 * the patterns for a whole sequence, are not: they have the same state, and
 * compiling either at import costs about 100 us each on every program that
 * imports `ansi`, where the three guards together cost nothing a median of 25
 * imports could see. See
 * `src/ansi/AGENTS.md`.
 *
 * @param pattern - A pattern with no `g` flag, which keeps no `lastIndex` for
 * the execution to leave behind.
 * @returns The same pattern.
 */
export function primed(pattern: RegExp): RegExp {
  pattern.test(sample);
  return pattern;
}
