# `packages/sigil/src/ansi` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Stripping: a guard that names what a sequence opens with, and one pattern shared

- **`strip()` asks one question of a string before it does anything, and it is
  `starters`: does the string hold an `ESC` or one of U+0090 to U+009F?**
  SIG-1334. The baseline had `strip()` at 825 ns for 920 plain characters
  against 41.6 ns for `strip-ansi`, on the input that should cost least, and the
  profile put 67% of the time in `hasC1()`: a `charCodeAt` loop over the whole
  string, run after `includes(ESC)` had already scanned it, to find a C1
  character nobody had written. The claim the guard rests on is a fact about
  `grammar()`: every alternative opens with `ESC`, U+0090, U+0098, U+009B,
  U+009D, U+009E or U+009F, so a string with none of them is a string `strip()`
  returns unchanged. `starters` is that set widened to the contiguous range
  U+0090 to U+009F, which costs nothing and reads as "the upper half of C1".
  The first half of C1, U+0080 to U+008F, opens nothing -- `strip()` leaves
  `\u0085` alone and always did -- so `strip()` does not ask about it.
- **`hasIntroducer()` is still the wide test, and is no longer the one `strip()`
  makes.** It answers for an `ESC` and every C1 character, which is what a caller
  slicing a string needs and what `stripWellFormed()` needs (it marks every C1
  character, and under `c1: 'text'` reads all thirty-two as lone). It is
  `starters` or `lowC1`, the second class being U+0080 to U+008F. What
  `components/AGENTS.md` says about it -- that it is the test `strip()` makes --
  is now "a superset of it": the gate for the old prompt loop is the same or
  wider than the one that decides whether anything is removed, which is the safe
  direction, and is what that gate needs to be. A string whose only control is
  U+0085 takes that loop and `strip()` hands it back untouched.
- **A regular expression is the guard, and the class is narrow on purpose.**
  Measured on node 26 over 64 distinct 920-character strings, so that nothing is
  hoisted: `/[\u001B\u0080-\u009F]/` took about 300 ns, `includes()` for each of the
  seven introducers 156 ns, and `/[\u001B\u0090-\u009F]/` and `/[\u0080-\u008F]/` 45
  to 50 ns each. Reading the figures, some classes are scanned ahead and others tested a
  character at a time, and what separates them was found by trying rather than by a rule
  that could be stated: `ESC` with U+0090 to U+009F is quick, U+0080 to U+008F
  alone is quick, and either of them with one more range, or `ESC` with U+0080 to
  U+008F, is not. Which is why `hasIntroducer()` is two narrow classes and not one
  wide one -- 81 ns together against 300 -- and why the figures are the claim and
  the reason is only a reading of them: another engine may order them differently,
  and the test below would still pass. Nothing is built per call, and a pattern with
  no `g` keeps no `lastIndex`, so one shared `starters` and `lowC1` cannot answer for
  the call before.
- **`strip()` replaces with one shared pattern, and `matcher()` is still fresh
  per call.** The `new RegExp(sequences, 'g')` per call was the other cost: `strip-nested`
  opens with an `ESC`, so the guard cost it nothing, and it still went from 380 ns
  to 215. `String.prototype.replace` with a global
  pattern sets `lastIndex` to 0 before it starts and leaves it there, and
  `stripper` is private, so no caller can `exec()` or `test()` it and read a
  position another call left. `matcher()` keeps its reason -- it is exported, and a
  caller does `exec()` it -- so it still builds one each time. `hasAnsi()` shares
  `finder`, the same pattern with no `g`, for the same reason `starters` can.
- **CSI is first in `grammar()`.** An alternation is tried in order and a colored
  log is nearly all CSI, so the shape that matches most of it goes ahead of the
  string sequences: `strip-log` read 8 to 10% faster, the same text out. The four
  shapes open with different characters after the `ESC` (`[`, `]`, `P`/`X`/`^`/`_`)
  and the generic form is last, so no two can match the same text and the order
  chooses nothing. It is the one place this entry touches the grammar, and the
  equivalence test below is what holds it there: its reference is the grammar as it
  was before this entry, frozen as text, so a later reorder that changed what is
  stripped fails it. A reference built by `matcher()` could not, because it is
  built from the same `grammar()` and moves with it -- the first version of the
  test was exactly that, and a review caught it.
- **What pins it is the general path, kept in the test.** `the fast path of
  strip()` in `test/ansi/strip.test.ts` runs `strip()` and a `replace()` with the
  pre-SIG-1334 pattern over a corpus of every shape (SGR, CSI, OSC with both terminators, DCS, APC,
  PM, SOS, an unended string, a string ended by `CAN`, `SUB` or a stray `ESC`, each
  C1 introducer, the C1 characters that open nothing, every C0), over every code
  unit from U+0000 to U+FFFF alone and in text, and over 20,000 seeded strings
  drawn from the characters that matter, asserting identical output; and holds
  `hasIntroducer()` to the old `includes()`-and-loop answer over the same code
  units. Sabotaged by narrowing `starters` to end at U+009E (a lone U+009F then
  survives `strip()`), which failed ten tests, by dropping `lowC1` from
  `hasIntroducer()`, which failed seven, and by moving the generic form ahead of
  CSI in `grammar()`, which failed eighteen, the three equivalence tests among them. There is no timing assertion: the suite
  runs under load and the figures below are the record.
- **The figures, as of SIG-1334.** One process, `tinybench`, the base build's
  `dist/` interleaved with this one over the primitives suite's own inputs, medians
  of seven rounds on node 26.15.1, M5 Pro, load 5 to 7 (a ratio is the honest
  figure, since load moves both together):

  | scenario           | before | after   | after / before | after / fastest competitor |
  | ------------------ | ------ | ------- | -------------- | -------------------------- |
  | `strip-short`      | 55 ns  | 12.5 ns | 0.21           | 1.15 (was 5.2)             |
  | `strip-paragraph`  | 740 ns | 33 ns   | 0.05           | 0.85 (was 19)              |
  | `strip-nested`     | 380 ns | 215 ns  | 0.56           | 0.96 (was 1.7)             |
  | `strip-hyperlinks` | 297 ns | 145 ns  | 0.49           | 1.24 (was 2.5)             |
  | `strip-log`        | 547 µs | 499 µs  | 0.91           | 0.97 (was 1.06)            |

  `stripWellFormed()` is not touched beyond its guard: it still builds its two
  patterns per call, and is not on any benchmark row.

- **The figures hold for a one-byte string, and a two-byte one is slower.** V8
  holds a string of U+0000 to U+00FF in one byte a character and anything else in
  two, and every input the benchmark times is the first kind. A 920-character
  paragraph with one `U+2500` at the end took 494 ns through `strip()` after this
  change and 1,587 ns before, with `strip-ansi` at 114 ns (one process, load
  about 45): 3.2 times faster than it was and not yet near the competitors, whose
  `includes()` scans two-byte text as fast as one-byte. Sigil's own output often
  is two-byte -- box drawing, glyphs, CJK -- so this is the next figure to move.
  Left as it is: the same guard as seven `includes()` calls was 3 times slower on
  the one-byte case, and nothing says which kind a string is before reading it.
- **A value that is not a string is no longer refused by `strip()`.** The old guard
  called `str.includes()`, so `strip(undefined)` and `strip(123)` threw a
  `TypeError` at the call; `starters.test()` coerces, so they now return the value
  as it was given. The signature says `string` and every caller in the tree passes
  one. It is recorded because "for every input" was the brief and a JavaScript
  caller could see it; a `typeof` check would restore the throw and cost the
  guard a branch.
