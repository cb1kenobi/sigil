# `packages/sigil/src/ansi` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

The root `AGENTS.md` also keeps two entries for the styler -- "The styler skips
an extended color's own parameters" and "An extended color's semicolon form is
five parameters or six" -- which this file does not repeat.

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
- **`starters` and `lowC1` are run three times over plain text when the module loads.** What V8
  compiles a pattern for is decided by the first text or two it sees, and a first call of `strip('\u001b[')`
  left every later guard six times slower; see "What a guard was compiled for was
  decided by the first text or two it saw" at the end of this file (SIG-1377).
- **A value that is not a string is no longer refused by `strip()`.** The old guard
  called `str.includes()`, so `strip(undefined)` and `strip(123)` threw a
  `TypeError` at the call; `starters.test()` coerces, so they now return the value
  as it was given. The signature says `string` and every caller in the tree passes
  one. It is recorded because "for every input" was the brief and a JavaScript
  caller could see it; a `typeof` check would restore the throw and cost the
  guard a branch.

### A styler works out what it writes once per level, and reads a sequence with a scan

- **A styler keeps a plan per level, and `render()` does no per-call work that
  the level decides.** SIG-1333. `createAnsi({ level: 3 }).red(text)` was 3.6x
  chalk's time on a 60-column line and `bold.underline.red` 6.1x (medians of the
  baseline at `main` `eae6edffb`, `benchmarks/baseline/2026-12-20-24bedbe5.json`, recorded by SIG-1275),
  and the profile said where: on `main`'s dist, `render()` was 33% of self time
  on a short line and 64% on a ten-line one, and the SGR reader 44% of
  a text that already held sequences. `render()` rebuilt the open string, the
  close string and a list of `[close, open]` pairs on every call -- an array, a
  tuple per part and a template string per `sgr()` -- to answer questions that
  only the level changes. `planFor()` writes them once per level and `build()`
  keeps the plan in its closure, so the same styler at the same level is a
  property read and two concatenations. What reopening needs on top of that
  (each part's open, and which close code it owns) is `reopenFor()`'s, and it is
  worked out on the first text that holds a sequence, which most stylers never
  see.

  **The invariant is that a part's `open` is a function of the level and
  nothing else.** The plan is rebuilt when `level()` answers something other
  than what it was built for -- so `ansi.level = 2` after building a chain still
  changes what the chain writes, which `style.test.ts` pins -- and kept
  otherwise. Every `open` that is a function is a pure one over channels it
  closed over, and the doc on `Part` says the next one has to be.

- **A style name is cached on the styler that was asked for it, with the
  getter's own `Object.defineProperty`, where it was a `Map` per styler.** The
  getter used to look the name up in a `new Map()` that every styler allocated,
  including the ones `rgb()` builds and throws away -- a `new Map()` is
  17 ns where the closure beside it is 4 -- and `ansi.red` paid a getter call and a lookup on every read. The
  getter now defines the answer on `this` and every later read is a property
  load, which is what chalk does. It is defined **non-enumerable, non-writable
  and configurable**, so that a styler's keys, an assignment to a style name (a
  `TypeError`, as it was when the name was a getter with no setter) and a
  `delete` behave as they did; `style.test.ts` reads all three before and after
  the first read, and a `delete` puts the getter back in charge. A frozen,
  sealed or non-extensible styler cannot take the property, so the getter does not
  try and answers without keeping it -- the `Map` was mutable whatever the
  styler was. Only the named styles are cached, for the reason `chain()` gives:
  a color is not.

- **`level()` is read before the arguments are turned into text.** It always
  was, because the text was made inside `render()`; a `toString()` that changes
  the level is answered at the level the call found.

- **A call is an arrow with a rest parameter, and the single argument is
  `String(args[0])`.** A function using `arguments` does the same and made
  no difference that an interleaved run could see, and a `function` expression has a `prototype` and can be
  `new`ed, which an arrow cannot -- one more thing a `Styler` would have done
  that it did not.

- **Plain text costs one scan, and the guard is three characters wide because
  two is slow.** `needsWork` is `[ESC CSI \n]`: nothing in the text for
  `render()` to do, which is nearly every text, is one regular-expression
  scan, where asking `indexOf()` for the three in turn is three. Measured on
  node 24.18.0 and 26.15.1, on a 920-character paragraph, with 64 distinct strings
  so that nothing is hoisted: the three-character class **37 ns**, three
  `indexOf()` calls 56 ns, and the **two**-character class `[ESC CSI]` **241 ns**
  -- six times the cost of the three-character one on the same text. A class
  that is only `ESC` and `CSI` is therefore not an option for finding sequences,
  and nothing was built that depends on one; that is a measurement about this
  engine rather than a rule, and `needsWork` is the only regular expression the
  per-call path runs. A text that does hold one of the three then asks
  `indexOf()` for `ESC` and `CSI`, since two scans cost what one scan with any
  class that was tried does.

- **`needsWork` is primed as well.** A first `render()` of `'\n'` left every later one six
  times slower; the entry at the end of this file has the measurement (SIG-1377).

- **A sequence is read a character at a time, with no array, no string and no
  callback.** `sgrPattern.replace()` with a callback that split `params` on `;`,
  mapped each part through `parseInt()` and built a second array of the
  attributes was the 44%. `reopenAll()` finds the next `ESC` or `CSI` with
  `indexOf()`, reads the digits, `;` and `:` up to the `m` with `charCodeAt()`,
  and decides each parameter as its `;` is reached, with a small state for an
  extended color: `state` 1 is "the mode comes next", 2 is "the color space or
  first channel comes next", and `skip` is how many more parameters to ignore.
  The parameter's value is the digits before its first `:`, `0` if there are none
  (so `:3` is a `0`, which is what `parseInt(':3') || 0` gave and what reads as
  a reset), and a parameter with a colon in it is never an extended color's
  start. A sequence that is not one -- `ESC` with no `[`, `ESC [ 3 1` with no
  `m`, `ESC [ 3 1 x` -- is stepped over by one character and the search goes on
  from there, as the pattern's retry did. Text between sequences is copied once
  by `slice()` at the first sequence that has something to reopen and is not
  touched otherwise, and text no sequence changed comes back as the very string
  it went in as.

  **The close codes a mask is over are the chain's distinct ones, so it is at
  most a handful of bits.** The only closes are the ones in `codes` and the
  colors' `39` and `49` -- ten, `0` among them -- and the mask is a 32-bit
  integer. A `Part` with an eleventh distinct close is fine; one with a thirty-third
  is a mask that wraps, and nothing can build it.

- **The reference is kept in the tests, whole.** `style-reference.test.ts` holds
  the styler as it was before this change -- the regular expression, the callback,
  `extendedLength()` -- and compares it with the shipped one over every sequence
  of up to three parameters out of nineteen (the spellings of a reset, each
  close the chains own, the three extended-color starts, a sub-parameter, an
  empty parameter, `:3`, a colon-form color, and numbers past 2^53), in both of
  the forms that start one, over eight chains (one part, parts sharing a close,
  parts with different closes, a reset, an rgb, a palette background); over
  every pair of the fragments that matter around a sequence (CR, CRLF, a lone
  CR, `\r\r\n`, an `ESC` with nothing after it, an OSC 8 link, a private mode,
  `ESC ESC [ 39 m`, `CSI` forms, the long and short extended colors); over four
  thousand seeded random assemblies of both; over argument lists, `undefined`,
  `null`, a `BigInt` and an object whose `toString()` has a newline in it; and
  across a level change. Sabotaged nine ways -- the six-parameter count, the
  `\r` before a `\n`, `:3` read as a number, the `CSI` form, skipping the color
  of a colon token, the malformed-mode skip, the reopen order, a plan that
  never rebuilds, and a palette index skipped as two parameters instead of one
  -- and every one fails it, each in the test or tests that
  say what it broke. It is the safety net for the next fast path, and it is
  not a timing test: nothing in the unit suite times anything.

#### Measured, as of SIG-1333

On node 26.15.1, macOS arm64, `main` at `e36e4c79a`. The machine was shared
with seven other builders and its load average was between 17 and 120 for every
figure below, so the **ratios** are what to read. Interleaved in one process,
the base build's `dist` against this change's, 200 calls a sample, eleven rounds,
the corpus of `benchmarks/suites/primitives/corpus.mjs`, median of the rounds:

| scenario                | after / before | after / chalk (same run) |
| ----------------------- | -------------: | -----------------------: |
| `style-basic-short`     |           0.51 |                     1.75 |
| `style-basic-paragraph` |           0.57 |                     1.31 |
| `style-chain-short`     |           0.31 |                     1.34 |
| `style-nested-short`    |           0.30 |                     1.78 |
| `style-truecolor-short` |           0.88 |                     1.39 |
| `style-basic-nested`    |           0.13 |                     3.00 |
| `style-basic-multiline` |           0.45 |                     1.15 |

And the real suite (`scripts/run.mjs primitives`, medians, the same run for
every package), against the baseline's own ratios to chalk: `style-basic-short`
1.71x (was 3.57x), `style-basic-paragraph` 1.28x (2.20x), `style-chain-short`
1.67x (6.07x), `style-nested-short` 1.85x (6.62x), `style-truecolor-short`
1.43x (1.85x), `style-basic-nested` 3.28x (22.84x) and `style-basic-multiline`
1.15x (2.84x). Every row is faster, and every aim in the ticket is met but one.

**What is left, and why it is not removed.**

- **`style-basic-multiline` is 1.15x chalk's, not at or below it.** Both write
  the same bytes by the same loop -- an `indexOf('\n')` and a few `slice()` calls
  a line -- and that loop is about 150 ns of the 230. The rest is that sigil reads
  the single-byte `CSI` as the start of a sequence, as it always has, so it
  scans the text twice for what chalk scans once: `ESC` and `CSI` are
  two `indexOf()` calls of about 20 ns each over 1,020 characters. Dropping the
  `CSI` scan changes the bytes written for text carrying one, which is the one
  thing the ticket says may not move, and no single scan finds both -- a class of
  the two is the 241 ns one above.
- **`style-basic-nested` is 3x chalk's.** It reads every sequence in the text and
  chalk replaces one exact close code; that is the extra work the ticket names and
  keeps. It was 23x and the reader is now about 25 ns a sequence over its 16,
  most of it the character loop itself.
- **`style-truecolor-short` is 1.4x chalk's, and `rgb()` is not much faster than it
  was (0.88).** A color is a fresh styler by design -- see `chain()` on why it is
  not cached -- and a fresh function is `Object.setPrototypeOf()`, which is about
  **43 ns** of the 150 on its own on this machine (a closure alone is 4 ns), where
  the rest is three `assertByte()` calls, the part and its closure, the plan and
  the two concatenations. Chalk pays the same `setPrototypeOf()`. A styler that
  does not need one -- a color that is a cache hit -- is the unbounded cache the
  entry on `chain()` refuses.
- **`style-basic-short` is 1.7x chalk's.** A level call, a plan check, the one
  scan, and the two concatenations, where picocolors does one `indexOf()` of its
  close code and two concatenations over a constant. What is left is the
  regular-expression call itself (about 13 ns, measured as the largest share of
  a profile of this scenario) against `indexOf()`'s 8.

#### Decisions in force that a reader may want to revisit

- A name is cached as an own property of the styler rather than in a `Map`. It
  is observable through `Object.getOwnPropertyNames()` after the first read,
  which `style.test.ts` accepts and the ticket's "bytes written" does not cover.
- `needsWork` is a regular expression on the hot path of every styled string
  although a two-character class of the same kind measured six times slower: the
  three-character one is what is fast, on node 24 and 26 alike. If a later Node
  makes it the slow one, the cost is time and not bytes, and the equivalent
  `indexOf()` calls are in the history of this entry.

#### What a guard was compiled for was decided by the first text or two it saw, and the three are primed (SIG-1377, SIG-1378)

Two tickets asked for the guards to be within about 1.2x of chalk and `strip-ansi`,
from a baseline recorded on an x64 Linux machine (SIG-1351). **On the machine this
was measured on the paragraph rows were not slow, and what was found instead was a
state that made them six times slower for the life of a process.** It is fixed; the
rest of the tickets' aims were measured and left alone, below.

**A shared pattern keeps what V8 compiled it for, and that is chosen by the first
text or two it is run over.** After `ansi.red('\n')` as the first styled string a
program wrote, every later `render()` of a 920-character paragraph took 255 ns where it
takes 40 -- 6.1 to 6.3 times chalk's -- and after `strip('\u001b[')` or
`strip('\u001b')` first every `strip()` took 240 where it takes 30 to 37, 6.4 to 6.5
times `strip-ansi`'s. On a 60-character line that is 2.3 to 2.5 and 2.0 to 2.2
times, against 1.6 to 1.9 and 1.2 to 1.5 with a plain first call (node 26.15.1,
arm64, `dist/` of `main` against this change, a process each, load 11 to 12). Nothing
in the output says so, and it is not about how often a hit happens afterwards: 100,000
short hits after a plain execution leave it fast, and a short hit before any plain
one leaves it slow. The triggers found are a subject of one or two characters that
matches -- `'\n'`, `'\r\n'`, `'a\n'`, `'\u001b'`, `'\u001b['`, `'\u0091'`, `'\u0085'` for
`lowC1` -- and not `'a'`, `'abcdefg\n'` or a real sequence such as
`'\u001b[31mx\u001b[39m'`. **Which execution decides is the engine's, and it
differs between the nodes this runs on.** On 26.15.1 it is the first, and
`--no-regexp-tier-up` does not change it. On 24.18.0 the first runs in an interpreter
and the second compiles, so a program's first hit was harmless there (0.9 of chalk's
time) and its second was not (6.1 to 6.3 times), and priming a pattern once -- the first
version of this change -- left a user's first call to be the one that decided: it
failed the test below at 6.6 to 7.0 times under node 24 while passing under 26, and
was a regression on 24 against `main`. Node 22, which CI runs as well, was not
available and is covered by the margin below, not by a measurement. The mechanism is
a reading, not something confirmed: V8 hands the compiler the subject it is about to
run and it appears to choose how to scan from it. Text that is two bytes a character
is compiled apart and does not depend on the subject.

**`primed()` in `prime.ts` runs a pattern three times over sixteen plain characters,
and `needsWork`, `starters` and `lowC1` are made with it.** Three because one is not
enough on node 24 and the runs after the compile cost nanoseconds. It is marked
`/* @__PURE__ */` so that a program that imports the module and calls none of it is
not made to keep it. Three of the five shared patterns, and not all of them: the two
that read a whole sequence, `stripper` and `finder`, have the same state -- `strip()`
of a paragraph with a sequence in it took 270 ns after `strip('\u001b[')` first and 85
otherwise, and `hasAnsi()` 240 against 40 -- and compiling both at import took the
import of `ansi` from 1.16 ms to 1.29. The three guards cost 55 us on node 26 (1.07 to
1.12 ms, a median of 25 imports, repeated) and 70 on node 24 (1.03 to 1.10), most of
which is a compile the first styled string would have paid anyway. Those two stay as
they were; they are asked once a string is known to hold a sequence, which is the
less common and the less sensitive call, and a program that wants the other trade can
prime them itself. No output byte changes. The guard's cost over a plain first call is
where it was: 0.95 to 1.05 of the base build in an interleaved run of every scenario
in the two tickets (load 14), and on node 24 a paragraph is 0.95 to 0.98 of chalk's
and 0.78 to 0.81 of `strip-ansi`'s both before and after.

**`first-subject.test.ts` is the regression test, and it times, with a margin.**
The suite otherwise times nothing, because a deadline under load is a flaky test;
this asks for a ratio inside one process, and the threshold is 2.5 where the defect is
3.4 to 7 and a healthy guard was 1.0 to 1.9 over 160 runs in four parallel streams at
load 23 to 42. It spawns `node` over `dist/` -- the state belongs to a process's first
calls, and a test file's has had many -- makes two hits of each kind, which is what
breaks a node that decides at the second execution, and times `red()`, `strip()` and
`hasIntroducer()` of a paragraph against a control: a pattern of the same set that
was run over plain text the same three times, interleaved over thirty-one rounds (fifteen until SIG-1429) with
the order alternating. The controls spell their classes with the members in another
order, because V8 keeps one compiled body for each source and flags and a control
spelled as the library spells it would be handed whatever the library's was compiled
for; that was found by a version of this test whose controls shared the grammar's
source and whose sabotage went unseen. Sabotaged with `runs = 1` it fails under node 24
(6.9, 7.0 and 6.6) and passes under 26; with `runs = 0` it fails under both (5.7, 5.1
and 5.8 on 26, 6.5, 6.2 and 6.5 on 24); and leaving each of the three unprimed in
turn on 26 failed `red()` at 6.2 times its control, `strip()` at 5.8 and
`hasIntroducer()` at 3.8 (either of the two it asks about, 3.6), each naming only the
operation that depends on it.

**What CI read above 2.5 was the test timing `red()` while it was still being optimized, and
twenty untimed rounds come first now (SIG-1398).** `red() of a paragraph`, and never
the other two, failed five times in two days: 2.77, 2.75, 2.60 and 2.51 on node 24 on the
macOS runner, the last two in a row on one pull request, and 2.50 on node 26 on Ubuntu.
Timed round by round on an M5 Pro on `9a5f9c72a`, `red()` read 4 times its control or
more in the first round and did not stay near its control until about the twelfth round on node 24
and the twentieth on 26, where the control, a regular expression compiled at its first run,
was at its own figure from the third. In a fast run on node 26 that was 516 ns a call in the
first round, 272 in the second and 65 once settled, against 62 for the control (a slow run
of the same machine read about three times each; part of the first round is the one-time
`node:v8` lookup SIG-1390 records). Fifteen rounds with nothing before them put the median
among the unsettled ones, and nearer the worst of them the later the optimized code arrived.
That `red()` is slower to get there because it is JavaScript several calls deep where the
control is one native call, and that a busy runner optimizes later, is a reading of those
figures and not something traced to the runner. The guard had not regressed: warmed, `red()`
was 1.06 to 1.07 times its control at `d1facdb55` (SIG-1377) and 1.11 to 1.13 at
`9a5f9c72a`, a difference of the size SIG-1390 records below and smaller still in some later
rounds. What SIG-1390 did add to was the warm-up, which is why the reading of the test as it
was rose with it (the 2.77 was from before). Twenty rounds is not the whole of the warm-up
on node 26, and does not need to be: an unsettled round reads about 1.4 to 1.5 more often
than it reads 2.5, and the median of fifteen needs eight bad ones. Thirty and forty warm-up
rounds, over the same recorded rounds, read much the same.

The test as it was and as it is, over builds of three commits, 200 runs a cell one at a
time, node 24.18.0 / 26.15.1, load 10 to 31, the median and the maximum of `red()`'s ratio:

| build                 | as it was, median |         max | warmed, median |         max |
| --------------------- | ----------------: | ----------: | -------------: | ----------: |
| `c036a14e5`, unprimed |       6.71 / 5.67 | 8.59 / 7.60 |    7.49 / 5.68 | 8.91 / 6.67 |
| `d1facdb55`           |       1.44 / 1.22 | 3.00 / 1.86 |    1.07 / 1.06 | 1.14 / 1.45 |
| `9a5f9c72a`           |       2.00 / 1.80 | 2.57 / 2.22 |    1.11 / 1.13 | 1.17 / 1.35 |

Under 30 busy processes of our own beside four parallel streams, load 31 to 37, 500 runs a
node on `9a5f9c72a`, the test as it was read 2.5 or more 6 times on node 24 (maximum 2.73) and 3
on 26 (2.63), which is what CI read; warmed, none in 1,000, the worst 1.77 on 24 and 1.46
on 26, and `strip()` and `hasIntroducer()` did not pass 1.21 either way. The worst warmed
window in any recording of rounds, which is not that run, was 1.93, so the threshold is
where it was and 0.57 above the worst seen. A minimum or a lower quartile of the cold rounds
read 2.5 or more less often than their median, 1 and 0 times in 150 where the median did 19
in the worst of those recordings, but still did in others, being rounds of warm-up too.
Warming changes nothing the defect is made of, which is chosen by the first calls and kept:
every sabotage above was run again, 30 runs each, and failed all 30.
`runs = 0` read 5.27 at the least and `runs = 1` 5.78 on node 24 (and passed on 26, as
before), `needsWork` unprimed 4.86 for `red()`, `starters` 4.24 for `strip()` and 2.90 for
`hasIntroducer()`, and `lowC1` 3.20 for `hasIntroducer()`.

**The ratio is each round's own, because one median over the other can come from two
different speeds (SIG-1429).** With the warm-up in, CI still read 3.00, 3.04, 3.02 and 2.51
on the macOS runner, on `red()` and once on `hasIntroducer()`, whose control is the same
two native calls. The cause on that runner is not established. What was reproduced on an M5
Pro under `taskpolicy -b` (the background QoS): a process changes speed inside the timed
rounds, here from about 70 to 215 ns a call, and the old test divided the median of the
operation's rounds by the median of the control's. In one window of a 300-run set on node
24, the change fell between the two halves of a round, the two medians came from different
speeds, and the old statistic read 2.60 where the median round was 1.26. With 8 busy
processes as well, on node 26, the old test read 2.5 or more in 4 of 100 runs (up to 6.95).
Those four windows were not one clean change but many stalls, some far longer than a round.
The median of the per-round ratios over the same 100 runs reached 2.24, which is why there
are now 31 rounds and not 15, and a failure prints every round. At 31 rounds the old
statistic did not reach 2.5 in any healthy run either, so the two changes are not told apart
there. That CI's failures were either of these is an inference from the values, and a
`red()` still being optimized after the warm-up (SIG-1398) is not ruled out, so a next one
is to be read from its rounds. Healthy, 1,000 runs a cell on node 24.18.0 and 26.15.1, at
full speed and under `taskpolicy -b`: the largest ratio was 1.74 (the old statistic, same
runs, 2.00, and as low as 0.36). Under 8 busy processes (600 runs, a third under
`taskpolicy -b`) it was 1.36. The defect was reintroduced as `runs = 0`, `runs = 1` and
each of the three left unprimed, 1,300 runs across both nodes and both speeds: every run
failed where the entry above says it should (`runs = 1` passes on 26), the smallest
defective ratio was 2.94, and the threshold stays at 2.5.

#### Measured and left alone, as of SIG-1377 and SIG-1378

**The paragraph gap of the baseline is not on this machine, and it is the
competitors that moved.** Interleaved in one process on an M5 Pro, node 26.15.1, the
base build against a rebuild of it and against chalk, picocolors and `strip-ansi`,
medians of 11 to 21 rounds over the primitives suite's own inputs, five runs at
load 9 to 32:

| scenario                |    sigil / competitor here | the committed baseline's (x64 Linux) |
| ----------------------- | -------------------------: | -----------------------------------: |
| `strip-paragraph`       | 0.8 to 1.0 of `strip-ansi` |                                 2.21 |
| `style-basic-paragraph` |           1.0 to 1.3 chalk |                                 2.24 |
| `style-basic-short`     |           1.4 to 1.8 chalk |                                 1.73 |
| `style-nested-short`    |           1.7 to 1.8 chalk |                                 1.91 |
| `style-basic-nested`    |           3.1 to 3.5 chalk |                                 3.51 |

(The right-hand column is the medians in `benchmarks/baseline/2026-12-22-c6d5274c.json`;
the tickets quote the same run to a decimal place less.) The two paragraph rows
differ because chalk took 41 to 45 ns here for what it takes 22 there and `strip-ansi`
38 for 17, and both scan with `indexOf()`, a `memchr`; sigil's own class scan was
30 to 45 ns here and 38 to 48 there. That the x64 machine does `memchr` about twice as fast was
an inference from those figures when this section was written; it was measured on
x64 afterwards, and the figures are in "The x64 Linux figures, and the guard that was
tried for them and not taken" below.

**On one-byte text no alternative guard won, and on two-byte text the `indexOf()`
forms did.** 64 distinct 920-character strings so that nothing is hoisted,
interleaved, medians of 21 rounds, load 11, in nanoseconds:

| the guard for `strip()`                      | paragraph | 61 characters | with one U+2500 |
| -------------------------------------------- | --------: | ------------: | --------------: |
| `starters` (as it is), one class             |        40 |          14.8 |             256 |
| `indexOf(ESC)` then `[\u0090-\u009F]`        |        60 |          19.4 |             286 |
| the same, the class first                    |        58 |          19.2 |             289 |
| `indexOf()` of each of the seven introducers |       141 |          36.8 |             229 |
| a `charCodeAt()` loop                        |     1,102 |          89.7 |           1,244 |
| `indexOf(ESC)` alone, which is not a guard   |        23 |           8.1 |              37 |

and for `render()`, `needsWork` 40 ns over the paragraph and 15 over the short line
against 64 and 18 for three `indexOf()` calls -- and 260 against 104 when the text
holds one U+2500, where the `indexOf()` form is 2.5 times faster. Sigil's own output
is often two-byte, which the SIG-1334 entry above already calls the next figure to
move, and a guard that dispatched on the width of the string was tried: finding out
whether a string is two-byte (`/[\u0100-\uFFFF]/`) costs 452 ns when the wide character
is last, more than it saves. The spelling of the one-byte class does not matter: `u`, `v`,
an alternation and either order of the members were within 40 to 57 ns across runs,
whichever was slower varying with the run, and `String.prototype.search()` was
about 10% slower than `test()`. `indexOf(ESC)` is the one fast operation and it does
not answer the question: the C1 introducers are what the class is for, and no check
for them is cheaper than a scan.

The estimate this section first made for x64 (`strip()`'s `indexOf(ESC)` and
class 20% slower, `render()`'s three `indexOf()` calls 20% faster) is superseded:
both forms were measured on x64 afterwards, beside `needsWork` and `starters`, on the
paragraph and on one with a U+2500 in it, and the figures and the decision are in "The
x64 Linux figures, and the guard that was tried for them and not taken" below. The C1
introducers stay handled everywhere they were, since dropping the check for them is
the other way to a `memchr` guard and changes what is written.

**One short color is at the floor of the design.** A function that does nothing
but the two concatenations and read `.length` costs 9.9 ns of the 12.4 that the whole
call path costs with the guard taken out; the rest of `build()`'s closure (the
level, the rest parameter, `String()`, three tests) is 2.5. Of the 26 ns of
`style-basic-short`, 13 are that and 13 are the guard on 61 characters, where a
regular-expression call is 15 ns and an `indexOf()` 8 and three of them 18, each
with about 3 ns of the harness's own call in it, so there is nothing per call left to
take. Taking `String()` out for a string measured 3 to 5% and is not worth a `typeof`
in the hot path.

**A nested color is the parser, and three cuts to it measured as noise.**
`style-basic-nested` is 3.1 to 3.5 times chalk, and the profile (`--cpu-prof`, line
ticks, the source run with its types stripped) has it as the `indexOf()` for the next
introducer 16%, the character loop about 40% and the `includes('\n')` that follows
`reopenAll()` 9.5%. Chalk replaces one close code; sigil reads sixteen sequences and
decides each, about 15 ns a sequence on this text (the 25 above is the same reading
on the longer sequences of the SIG-1333 corpus), and a loop that reads a character at a time
has no floor much below that. Tried, interleaved against the unchanged source over
31 rounds at load 26, each output-identical:

- **`charCodeAt(at)` without the `at < text.length` test**, since `NaN` fails every
  comparison below it: 0.96 to 1.03.
- **A fast path for a sequence of one plain parameter**, which is twelve of the
  sixteen in the corpus: 0.99 to 1.03.
- **`includes('\n')` before `reopenAll()` rather than after.** 0.91 to 0.94 as the
  benchmark times it, and 0.97 to 0.99 when each result is read to the end -- the
  difference was that `reopenAll()` returns a concatenation, which `includes()` has to
  flatten and the benchmark otherwise leaves for whoever writes the string. A saving
  that moves a cost to the caller is not one.

None reaches the 5% a cut has to buy, and the first two make the loop longer.
Nothing was kept. `style-basic-nested` stays about 3 times chalk, the reason the
SIG-1333 entry gave: reading every sequence is the feature, and chalk's reading is none.

**The interleaved control.** The base build against a rebuild of the same source, in
one process: 0.92 to 1.07 on `style-*` and 0.98 to 1.06 on `strip-*` across the runs,
which is what a measurement on this machine can tell apart, and why no figure above
is claimed to a closer resolution.

#### The x64 Linux figures, and the guard that was tried for them and not taken (SIG-1377, SIG-1378)

The two sections above were measured on an arm64 Mac, where a one-character-class
regex over a paragraph and `indexOf()` cost nearly the same. **On x64 Linux they do
not**, which is why the gap the tickets named was real there and could not be seen
here. The primitives suite on the benchmark runner (`benchmarks.yml`, `primitives`
only), main against this branch with the priming, each against its competitor in the
same run, nanoseconds per call:

| scenario                | main | primed | competitor        | primed / competitor |
| ----------------------- | ---- | ------ | ----------------- | ------------------- |
| `strip-paragraph`       | 37.6 | 38.4   | `strip-ansi` 16.4 | 2.3                 |
| `style-basic-paragraph` | 47.6 | 48.4   | `chalk` 20.8      | 2.3                 |
| `style-basic-short`     | 19.9 | 20.0   | `chalk` 14.6      | 1.4                 |
| `style-nested-short`    | 114  | 117    | `chalk` 60.0      | 1.9                 |
| `style-basic-nested`    | 313  | 323    | `chalk` 89.8      | 3.6                 |
| `strip-short`           | 10.0 | 12.0   | `strip-ansi` 11.4 | 1.05                |

The priming does nothing here, as expected: it removes the _first-hit_ penalty, and
these runs start with a clean first hit on both sides. What is left is the scan.
`memchr` is what `indexOf()` is on a one-byte string and it is about 8 ns over the
920-character paragraph on x64 (21 to 23 ns on the Mac), where a character-class regex
is about 38 to 40 ns on both -- so a guard that is one `indexOf()` per introducer is
the cheapest form on x64 and no cheaper than a class on arm64.

**Seven guards over the same corpus on x64** (a throwaway adapter per form, 0 or 1,
no output). The first table is the strip guard, the second the render guard:

| strip guard                                 | short | paragraph | short + U+2500 | paragraph + U+2500 |
| ------------------------------------------- | ----- | --------- | -------------- | ------------------ |
| `starters` as it is                         | 11.2  | 40.4      | 27.6           | 212.6              |
| `ESC` by `indexOf()`, then the class        | 15.3  | 45.6      | 33.8           | 222.0              |
| seven `indexOf()`, one per introducer       | 35.6  | 52.2      | 48.0           | 77.8               |
| ASCII test, then `ESC` by `indexOf()`       | 12.1  | 28.2      | 62.6           | 260.2              |
| `ESC` alone (**not** a guard: it misses C1) | 7.4   | 12.2      | 9.1            | 16.4               |

| render guard                                     | short | paragraph | short + U+2500 | paragraph + U+2500 |
| ------------------------------------------------ | ----- | --------- | -------------- | ------------------ |
| `needsWork` as it is                             | 11.4  | 39.2      | 27.6           | 212.4              |
| three `indexOf()` (`ESC`, U+009B, `\n`)          | 16.6  | 27.0      | 22.2           | 38.4               |
| `ESC` by `indexOf()`, then the class             | 15.6  | 45.2      | 34.1           | 222.2              |
| ASCII test, then `ESC` and `\n`                  | 16.5  | 33.6      | 62.0           | 260.4              |
| chalk's two `indexOf()` (**not** a guard: no C1) | 11.8  | 18.2      | 15.5           | 28.8               |

Nothing that keeps the C1 introducers reaches chalk's or `strip-ansi`'s figure on this
machine: the row that does is the row that does not look for them. The best that is
sound is the ASCII test followed by one `indexOf()`, 28.2 against 40.4 for strip (0.70)
and 33.6 against 39.2 for render (0.86), and it **loses** on two-byte text, 62 against
28 ns, because the test that tells a one-byte string from a two-byte one costs a pass.
(Two-byte text is also where the regexes are at their worst: 212 ns for the paragraph,
5 to 7 times the one-byte figure, and the three `indexOf()` form is 38 to 78.)

**The candidate, and why it is not in the tree.** `render()` and `strip()` asked
`text.length >= 256` first and used `indexOf()` over the introducers for a long
string, the class for a short one. On x64 it measured, nanoseconds per call, with the
competitor from the same run:

| scenario                                                              | main | candidate | candidate / main | candidate / competitor |
| --------------------------------------------------------------------- | ---- | --------- | ---------------- | ---------------------- |
| `style-basic-paragraph`                                               | 47.6 | 33.6      | 0.71             | 1.62 `chalk`           |
| `strip-paragraph`                                                     | 37.6 | 30.4      | 0.81             | 1.88 `strip-ansi`      |
| `style-basic-short`                                                   | 19.9 | 20.6      | 1.03             | 1.56                   |
| `strip-short`                                                         | 10.0 | 10.5      | 1.05             | 1.02                   |
| `style-basic-nested`, `strip-nested`, `strip-hyperlinks`, `strip-log` |      |           | 0.95 to 1.00     |                        |

That is a 19 to 29% gain on the two paragraph rows and still 1.6 and 1.9 times the
competitor, nowhere near the 1.2 the tickets asked for. Against that, interleaved on
the arm64 Mac in one process (candidate over the base build):

| text                                         | `red()` | `strip()` |
| -------------------------------------------- | ------- | --------- |
| 250 ASCII characters (short path, unchanged) | 0.96    | 1.02      |
| 300                                          | 1.36    | 1.76      |
| 500                                          | 1.59    | 1.87      |
| the 920-character paragraph                  | 1.40    | 1.53      |
| the paragraph with one U+2500                | 0.41    | 1.18      |
| the paragraph with one U+00E9                | 1.62    | **5.73**  |

The ASCII test is `Buffer.byteLength(text) === text.length`, which counts UTF-8
bytes, so one accented letter in a paragraph of English makes the text not ASCII and
sends all of it down the slow arm: for `strip()` a second `indexOf()` pass over six C1
openers on top of the first. The one place the dispatch is a clear win on both
machines is two-byte text, and there three `indexOf()` already won without the length
test. The latin-1 row was measured on the Mac only.

**So nothing new was taken, and the figure stays as the entries above gave it.** The
rule for taking it was a gain of over 5% on both paragraph rows on x64 _without a
regression_, and it regresses the Mac by 40 to 53% on exactly those rows (36 to 87% on
texts of 300 to 500 characters) and a Latin-1 paragraph's `strip()` by 5.7 times
there, to move x64 from 2.3 times to 1.6 and 1.9. A guard whose cost depends on whether
the machine's `memchr` is vector code, on which side of an arbitrary 256 a string
falls, and on whether one character is above U+007F is three behaviours to explain for
a gain that does not reach the target; and the target has no form that reaches it
without dropping the C1 introducers, which `strip()` is for. **What remains of SIG-1377
and SIG-1378 on x64 is the cost of looking for seven introducers rather than chalk's
two**: `strip-paragraph` about 2.3 times `strip-ansi` and `style-basic-paragraph`
about 2.3 times `chalk`, written down as the reason, which is the clause SIG-1377
carries and SIG-1378 does not. The candidate is not in the tree and no branch is kept:
the description above is the whole of it.

#### A one-byte test exists, it does not buy the C1 check, and what `strip-ansi` does in 16 ns is not the same question (SIG-1378)

SIG-1378 stayed open on one condition: a cheap test, in JavaScript, of whether a string
holds only one-byte characters. There are two, and neither moves `strip-paragraph`.
Measured on the benchmark runner (run 51180306657: an Intel Core Ultra 7 270K Plus, node
26.15.0, load 0.8 at the start of the run, the `primitives` suite with throwaway scenarios on a branch that was
deleted, five rounds of 200 ms, medians) and on an M5 Pro (node 26.15.1, load 1.2 to 1.3,
interleaved in one process, medians of 15 to 21 rounds). The throwaway adapters are not in
the tree and the figures below are the whole of them.

**What the competitors do in 16 ns.** `strip-ansi` 7.2.0 (two `includes()` calls) and
`util.stripVTControlCharacters` (two `indexOf()` calls) both check for `ESC` and U+009B
and hand the string back: two `memchr` calls, and no class at all -- which is not what the ticket supposed ("a
leading two-member class"). That form is among the slowest there is: `[ESC U+009B]` as a
class was 171 ns over the paragraph on x64 and 229 on the Mac, 4.3 and 7.8 times what
`starters` costs. Why is not a matter of size, and no mechanism is claimed: on the Mac a class
of 2, 4, 32, 33 and 64 members all took 226 to 259 and one of 7, 10 and 17 members took 29 to 35.
And their guard does not ask about U+0090, U+0098, U+009D, U+009E or U+009F, which
`strip-ansi`'s regular expression lists (`util`'s does not): a string with a C1 OSC, DCS, SOS,
PM or APC and no `ESC` and no U+009B is returned **unchanged** by both, verified against
the installed packages, and `strip()` removes all five. So the 2.3 times is
not a slower scan of the same question. It is the price of asking for five characters
more, which is what "keep every C1 introducer" costs, and dropping them is the one way to
`strip-ansi`'s figure (17.6 ns for those two `indexOf()` calls in this harness, 1.07 of
its time) -- and only there, since on the Mac the same two calls are 41.6 against 29.5 for
`starters`. It is a decision about what `strip()` writes, which nothing here makes and the
previous section already declined, and it is the only thing that reopens the ticket.

**The two one-byte tests.** V8 drops from a regular expression what a one-byte
subject cannot match, so `[U+0100-U+FFFF]` as a pattern answers a one-byte string without
reading it: 8.4 ns on 61 characters, 11.4 on 920 and 24.0 on 5,000 on x64. That is the
call and almost nothing else, and the call is the cost -- it is three quarters of the
whole `starters` guard on a short string (11.2), and 5 ns over the floor of an empty
function on the Mac at every length, so it cannot front a guard that has to stay under
that for short strings. On a two-byte string it is the scan the pattern is, 13 ns with the wide character
first, 108 in the middle and 191 last on x64, which is why a late wide character
made it cost more than it saved. `v8.isStringOneByteRepresentation()` (Node 22.15, inside `engines`) is a type
check, 1.0 to 1.5 ns over the floor on the Mac for either kind of string at every length.
Its price is the import: `node:v8` was 333 us on node 26.15.1 and 809 us on 24.18.0 as the
first import of a fresh process (medians of 25; about 100 us of that is a first dynamic
import of anything, and it was 253 and 735 once another module had been imported), against 55
to 70 for the three primed guards, which the primed-guards entry above weighed and kept,
and 130 for the two it declined. And a dispatch built on it is not free either: 1.0 to 1.5 ns
is the bare call, and the length-gated forms measured about 3 ns over the class on a
one-byte paragraph on the Mac in every run (33.2 against 29.8; 37.8 against 34.8 and 38.5
against 35.1 in two others), 8 to 11%, over this section's own 5%. Neither test is taken.

**One-byte is not the answer to the C1 check, because Latin-1 holds the C1
introducers.** U+0080 to U+00FF are one byte each, so a one-byte string can hold U+009B
or any other introducer; what rules them out is that the string is ASCII, and the
cheapest JavaScript test of that, `Buffer.byteLength(str) === str.length`, is 12 ns of
work over the paragraph on x64 (20.4 against the 8.4 of a call) and 25 on the Mac (28.8
against 3.3), where one `indexOf()` is about 9 and 21 with its call included. The sound guard that results is
`ASCII ? indexOf(ESC) : starters`, and its floor on x64 is 28.2 ns, 1.72 of `strip-ansi`:
the 1.2 the ticket asked for is 19.7. Nanoseconds
per call on x64, the same adapters in one run:

| strip guard                                     |   61 |  250 |  920 | 5,000 | Latin-1 61 | Latin-1 920 | U+2500 61 | U+2500 920 first | U+2500 920 last |
| ----------------------------------------------- | ---: | ---: | ---: | ----: | ---------: | ----------: | --------: | ---------------: | --------------: |
| `starters` as it is                             | 11.2 | 17.9 | 39.6 |   145 |       12.4 |        40.8 |      27.6 |              212 |             212 |
| `ESC` and U+009B by `indexOf()`: **drops five** | 11.8 | 13.2 | 17.6 |  61.0 |       11.8 |        18.2 |      15.3 |             29.0 |            29.4 |
| `[ESC U+009B]` as a class: drops five           | 25.9 | 60.3 |  171 |   941 |       26.1 |         172 |      26.4 |              172 |             172 |
| seven `indexOf()`                               | 35.5 | 36.4 | 52.2 |   158 |       35.4 |        50.4 |      47.7 |             78.8 |            79.8 |
| `^[^ESC U+0090-U+009F]*$` as a loop             | 28.4 | 64.7 |  191 |   946 |       29.7 |         192 |      29.3 |              192 |             192 |
| ASCII, then `ESC` by `indexOf()`, else class    | 12.0 | 22.7 | 28.2 |  74.0 |       23.9 |        53.6 |      62.6 |              260 |             260 |
| wide pattern, then seven; else the line above   | 16.3 | 27.9 | 32.0 |  79.0 |       30.0 |        60.8 |      75.7 |             85.6 |             262 |

The ASCII guard is 0.71 of `starters` on the paragraph and 0.51 on 5,000 characters, and
it loses everywhere else: 27% on 250, 93% and 31% on Latin-1, 127% and 23% on two-byte
text. Putting the wide pattern in front takes the two-byte paragraph with an early wide character
to 0.40, the one with the wide character in the middle to 0.83 and the one with a late one to
1.24, and makes the ASCII paragraph 0.81, Latin-1 920 1.49 and Latin-1 61 2.4. On the Mac the
ASCII form is 18.6, 30.5 and 45.8 against 13.9, 22.5 and 35.1 on 61, 250 and 920 characters
(1.34, 1.36 and 1.30; an earlier run gave 1.43, 1.41 and 1.54), 57.9 against 35.3 on Latin-1
and 310 against 247 on two-byte, so there is no ASCII-first form that does not regress the
machine it was not written for. `starters` spelled with the `u` or the `v` flag, or
widened to `[U+0010-U+001F U+0090-U+009F]`, measured 39.2 to 39.6 on the paragraph on x64,
the same as the original: the spelling does not matter there either.

**The render guard has the clean form on x64, and is the same disagreement.** `render()`
asks for three characters, `ESC`, U+009B and `\n`, so three `indexOf()` calls are sound and
need no ASCII test. With a length gate of 256 -- the candidate of the section above --
nothing on x64 gets slower and a long two-byte paragraph gets 5.5 times faster (a short
one, below the gate, is unchanged):

| render guard                              |   61 |  250 |  920 | 5,000 | Latin-1 61 | Latin-1 920 | U+2500 61 | U+2500 920 first | U+2500 920 last |
| ----------------------------------------- | ---: | ---: | ---: | ----: | ---------: | ----------: | --------: | ---------------: | --------------: |
| `needsWork` as it is                      | 11.4 | 17.4 | 39.6 |   145 |       13.3 |        41.4 |      27.6 |              212 |             212 |
| three `indexOf()`                         | 16.6 | 17.6 | 27.0 |  80.0 |       16.7 |        26.6 |      21.8 |             38.6 |            38.8 |
| three `indexOf()` from 256 characters     | 11.6 | 17.4 | 27.0 |  80.0 |       13.0 |        26.4 |      27.6 |             38.6 |            39.2 |
| chalk's two, `ESC` and `\n`: drops U+009B | 11.8 | 13.2 | 18.2 |  61.0 |       11.8 |        18.2 |      15.3 |             29.0 |            29.4 |

That is 0.68 of the class on the ASCII paragraph and 1.48 of chalk's two, from the
sound floor of three `memchr` calls. It is also 1.46 and 1.49 times slower than the class on
the Mac for the same paragraph (51.9 against 34.8; 1.46 in an earlier run), because one `indexOf()`
there is 21 ns and the whole class is 30 to 35: the two machines disagree about which is the cheap
form, and what decides it reads as the `memchr` of the C library under V8 and not anything
`process.arch` says, which nothing here measured on a Linux arm64 or an Intel Mac. So a guard
chosen by architecture is tuned to the two machines in front of it, and was declined for
that, not for the lines it takes. **Nothing met the bar** (over 5% on x64 without a regression on
the Mac and with every introducer kept), and no change to `src/` was made.

**The one thing this found is two-byte text, which is not the row the ticket named.**
A paragraph with a single U+2500 in it costs the class 212 ns on x64 and 246 on the Mac, 7
times the 29 of the two-`indexOf()` guard that is `strip-ansi`'s, and 5 to 8 times its own one-byte figure, and three `indexOf()`
calls take `render()`'s to 38.6 and 95 (5.5 and 2.6 times). Sigil's own output is often
two-byte. A dispatch on `isStringOneByteRepresentation()` that sent only two-byte text to
`indexOf()` costs one-byte text 1.0 to 1.5 ns for the call and about 3 for the gated form, and takes `render()`'s guard over a
two-byte paragraph from 246 to 95 on the Mac; for `strip()` it takes 246 to 217 on the Mac
(seven calls cost nearly what the class does there) and, for seven calls alone, 212 to 79 on x64
(85.6 with the wide pattern in front, the nearest form measured there). What stops it is
the 333 to 809 us import above and the 3 ns, the first of which would be paid by every program that imports
`ansi`; `process.getBuiltinModule('node:v8')` on the first string of 256 characters or
more would move it to the first long string, which has not been tried. A ticket for it
should start there rather than from the ASCII paragraph.

#### A long string stored two bytes a character is asked, and `render()` answers it with `includes()` (SIG-1390)

The previous entry found one row that is not the one the tickets named: a paragraph
with a single U+2500 in it costs a character-class guard 212 ns on x64 and 246 on the
Mac, 5 to 8 times its one-byte figure, and sigil's own output is full of box-drawing
characters. V8 compiles a regular expression apart for a two-byte subject and that
code reads a character at a time, where `indexOf()` is as fast over two bytes as the
class is slow. `render()` of a string of 256 characters or more now asks
`isTwoByte()` (`two-byte.ts`) first, and a string V8 holds two bytes a character is
guarded by three `includes()` calls -- `ESC`, `CSI` and `\n`, the characters
`needsWork` is -- where everything else still takes the class. Nothing is written
differently: `test/ansi/two-byte.test.ts` reads the output of both arms over the same
texts, `ESC` and single-byte `CSI` sequences, newlines and `\r\n` included.

**The question is `v8.isStringOneByteRepresentation()`, asked through a lookup that
waits for the first long string.** `node:v8` is `process.getBuiltinModule('node:v8')`
in `lookup()` and not an import, which is the whole of what SIG-1378 declined it for:
`import('@ttylabs/sigil/ansi')` in a fresh process was 1,310 against 1,316 us on node 26
and 1,321 against 1,329 on 24 (medians of 31, interleaved), and `dist.test.ts` holds
`ansi.mjs` to asking for `node:v8` without loading it, sabotaged by a call at module
level. What it costs is paid once, by the first string of 256 characters or more:
42 us to 281 on node 26 (the lookup is about 240) and 43 to 749 on node 24, which is
what `node:v8` is on each, and a program that never styles a paragraph never pays it.
Where there is no `process.getBuiltinModule()`, no `node:v8` or no such function,
`lookup()` answers that every string is one byte and the class is what runs, which is
what the guards did before this entry; three tests pin it, and removing the `typeof`
check fails all three. Nothing is imported at load that was not.

**What the gate is, and why the lookup is `??=` rather than a function that replaces
itself.** The gate is 256, SIG-1378's: below it the guard is 14 to 27 ns and the call
is 1.5 to 2.5, which is over the 5% this ticket allows, so a short string never asks.
That leaves a two-byte string of 61 to 255 characters on the class, where it costs
92 ns at 250 and the other arm 42, and is the price of the bar. The first version
of `isTwoByte()` started as `let oneByte = (text) => { oneByte = lookup(); return
oneByte(text); }` and was measurably slower on one-byte text than the one in the tree, in
a run of its own on a machine that was in its slow state, so no figure from it is kept;
the reading is that the call site saw two targets, the initializer and then V8's
function, and TurboFan does not speculate on the second. Now the only target the call
has ever seen is V8's, and the cost is the call: 1.0 to 1.5 ns over an empty function
(SIG-1378), and the whole dispatch about 2.2 ns.

**Measured, `render()` as written against `main`'s build.** Both builds in one process,
the two orders alternating, 64 distinct strings of each kind, medians of 61 to 81
rounds of 4,000 calls, five runs on the M5 Pro (node 26.15.1, load 1.4 to 3.5; a
calibration loop of `indexOf()` over 920 characters was 18 to 22 ns before and after
each, which is what a calm machine reads -- a run on the same machine in a slow state
read 5 times that everywhere, was thrown away and is why the calibration exists). The
ratios of the whole `red()` call, new over `main`:

| text                                  | Mac, node 26 | Mac, node 24 | x64, node 26 (two runs) |
| ------------------------------------- | -----------: | -----------: | ----------------------: |
| ASCII, 61                             |    1.00-1.01 |    0.94-1.01 |                       - |
| ASCII, 250 (under the gate)           |    1.00-1.01 |    1.01-1.02 |               1.01 each |
| ASCII, 920                            |    1.02-1.06 |    1.04-1.12 |            1.046, 1.046 |
| ASCII, 5,000                          |    1.01-1.02 |    1.01-1.03 |              1.02, 1.01 |
| Latin-1, 61                           |    1.00-1.03 |    0.98-1.01 |              1.01, 1.01 |
| Latin-1, 920                          |    1.02-1.08 |    1.05-1.10 |              1.04, 1.05 |
| U+2500, 61 (under the gate)           |    1.00-1.01 |    1.00-1.02 |              1.01, 1.02 |
| U+2500, 250 (under the gate)          |    1.00-1.01 |         1.00 |              1.01, 1.00 |
| U+2500, 920, first, middle and last   |    0.40-0.41 |    0.40-0.41 |               0.22 each |
| U+2500, 5,000                         |    0.38-0.41 |    0.38-0.39 |               0.15 each |
| ASCII 920, stored two bytes (a slice) |    0.40-0.41 |    0.40-0.41 |               0.22 each |

In nanoseconds, x64 (Intel Core Ultra 7 270K Plus, node 26.15.0, load 0.15 to 1.58 and
0.59 to 1.16; runs 51201216179 and 51202344968, the second after the first): `red()` of
the 920-character ASCII paragraph 47.4 and 47.8 on `main`, 49.6 and 50.0 now; Latin-1
48.2 and 48.4, 50.2 and 51.0; with a U+2500 in it 220 on `main` and 48.2 to 49.2 now, and
5,000 characters 1,086 to 163 and 164. On the Mac the paragraph with a U+2500 is 255 to
260 on `main` and 105 now, the same for a slice of a two-byte string that holds only ASCII.
**The bar was two bytes at least 2x faster and one byte no more than 5% slower. The first
is met by a distance (2.4x on the Mac, 4.5x on x64), the second sits on the line:** the
920-character paragraph is 4.6% slower on x64 in both runs and 2 to 6% on the Mac, Latin-1 4.1
to 5.4% and 2 to 8, all of it the one call. Node 24 pays more for that call -- 4% to 12% on
the paragraph, a fixed 1.5 to 4 ns -- and is the reading to weigh, since CI runs it.
A string 5,000 characters long pays 1 to 3%, so the cost is a fixed 2 ns and not a
fraction. That is what this change is: a fixed 2 to 4 ns on every long one-byte string,
for a 2.4 to 7 times gain on every long two-byte one.
**Decided:** the ticket's bar was "nothing one-byte more than 5% slower", and this misses it on
node 24 (4 to 12% on the 920-character paragraph, a fixed ~2 ns or more) and is borderline on x64
and node 26. It was taken as it is, on Chris's decision on 2026-12-22, for 2.4x to 4.5x on long
two-byte text; the gate stays at 256.

**`strip()` does not take it, and the same adapters say why.** Seven `indexOf()`
calls for a two-byte string, asked after the same dispatch (the adapter
`strip-candidate-seven-when-two-byte` in both runs): 210.8 to 78.8 on x64, 2.7 times, and
a one-byte paragraph 37.6 to 39.6 and 37.8 to 39.8, **5.3% slower**. On the Mac the seven calls
cost 232 against the class's 265 over a 920-character paragraph, which is 1.14 times,
because a call over two bytes is about 33 ns there and seven of them are what the class is.
Nothing that spells the class differently helps a two-byte subject (an alternation of
single characters, the class first or last, `u`, `search()`, 262 to 268 each), and the
three-way split -- `ESC`, U+009B, then a class of the other five -- is slower, 327. The rule
for taking a change is both machines, so `strip()` keeps `starters`, the helper is read
by one function, and the comment on `starters` says where its two-byte figure is.

**`hasIntroducer()` and `lowC1` do not either.** Over a two-byte paragraph the two classes
cost 511 ns on the Mac and one class of both ranges, `[ESC U+0080-U+009F]`, 233, which is
2.2 times, and over a one-byte paragraph that class is 262 where the pair is 64, the slow
spelling the entries above found. So it would be a third regular expression behind the
same dispatch for a function whose two callers, `stripWellFormed()` and the field
layout, are handed a value a person typed. It is the one place a two-byte arm would help
something real that is not in this entry, and it is a follow-up and not a lack.

**What a slice is.** V8 keeps a slice of a two-byte string two bytes a character,
whatever the slice holds, and `isStringOneByteRepresentation()` reports how the string
is stored and not what is in it. So a 920-character paragraph of ASCII that was cut
from a longer line with a box-drawing character in it is on the `indexOf()` arm, which
is 0.40 to 0.41 of the class's time on it as well -- the arm is not a slower answer for
text it was not meant for -- and the output is the same either way, since both guards
ask for the same three characters. Neither arm is primed: the two-byte code is compiled
apart and does not depend on the subject, which the entry above found, and the one-byte
one is the class that already is. `first-subject.test.ts` is unchanged, passes under
node 24 and 26, and still fails at 6.1, 5.7 and 5.8 times its controls with `runs = 0`.
