/**
 * Text with nothing in it that any of the guards in this directory looks for.
 * Sixteen characters, one byte each: what is needed is a subject that does not
 * match, and that is not a single character.
 */
const sample = 'abcdefghijklmnop';

/**
 * How many times a pattern is run over `sample`. Node 26 compiles a pattern on
 * its first execution and Node 24 runs the first in an interpreter and compiles at
 * the second, so there one execution leaves the program's own first call to be the
 * one that decides, and the defect below is back. Three is the margin over that, and
 * the runs after the compile cost nanoseconds.
 */
const runs = 3;

/**
 * Runs a pattern over plain text and hands it back, so that what V8 compiles it
 * for is text the guards will usually see rather than whatever reaches it first.
 *
 * V8 compiles a regular expression from one of its first executions and uses that
 * subject to choose how the compiled code scans. A subject that is a character or
 * two long and hits at once -- `'\n'` for the styler, `'\u001b'` or `'\u001b['` for
 * the stripper -- compiled a scan that costs 240 ns over a 920-character
 * paragraph where the other costs 35, and the choice is kept for the life of the
 * process. Measured on node 26.15.1, arm64: after `ansi.red('\n')` every later
 * `render()` of a paragraph was 6.2 times chalk's time, and after
 * `strip('\u001b[')` every `strip()` 6.4 times `strip-ansi`'s, where a plain
 * first call leaves them at 1.0 and 0.8 to 1.0 (SIG-1377). Which execution
 * decides is the engine's: on node 24.18.0 it is the second (a first hit was
 * harmless there and two were not), so the pattern is run `runs` times. Once
 * it has been, 100,000 short hits afterwards do not undo it, and it changes
 * nothing a pattern matches. The two-byte code is compiled apart and does not
 * depend on the subject, so it needs nothing.
 *
 * The three guards are wrapped in this: `needsWork`, `starters` and `lowC1`, the
 * ones every styled or stripped string is asked about. `stripper` and `finder`,
 * the patterns for a whole sequence, are not: they have the same state, and
 * compiling both at import costs about 120 us on every program that imports
 * `ansi`, where the three guards cost 55 to 70. See `src/ansi/AGENTS.md`.
 *
 * @param pattern - A pattern with no `g` flag, which keeps no `lastIndex` for
 * the execution to leave behind.
 * @returns The same pattern.
 */
export function primed(pattern: RegExp): RegExp {
  for (let run = 0; run < runs; run++) {
    pattern.test(sample);
  }
  return pattern;
}
