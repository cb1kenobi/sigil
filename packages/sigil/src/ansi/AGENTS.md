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

#### Measured and left alone, as of SIG-1377 and SIG-1378

Two tickets asked for the guards to get cheaper -- `strip-paragraph` within about
1.2x of `strip-ansi` and `style-basic-paragraph`, `style-basic-short` and
`style-basic-nested` within about 1.2x of chalk -- from a baseline recorded on an
x64 Linux machine (SIG-1351). Nothing in `style.ts` or `strip.ts` changed, and this
is the record of why, so that what was measured is not measured again.

**The gap is not on the machine this was measured on.** One process, the base
build's `dist/` interleaved with a rebuild of it and with chalk, picocolors and
`strip-ansi` over the primitives suite's own inputs, medians of 11 rounds, node
26.15.1, M5 Pro, load 15 (the machine was shared; a ratio is the figure):

| scenario                | sigil / competitor here | the baseline's, x64 Linux |
| ----------------------- | ----------------------: | ------------------------: |
| `strip-paragraph`       |    0.77 of `strip-ansi` |                      2.25 |
| `style-basic-paragraph` |        1.0 to 1.1 chalk |                      2.22 |
| `style-basic-short`     |        1.5 to 1.6 chalk |                      1.50 |
| `style-basic-nested`    |               3.2 chalk |                      3.46 |
| `style-nested-short`    |               1.8 chalk |                      1.97 |

The two rows that differ are the two that are one scan of 920 characters, and
what moved is the competitor: chalk took 43 ns here for what it takes 22 ns
for there, and `strip-ansi` 38 ns for 17, while sigil's own regular expression
took about the same on both (29 ns for `strip()` and 44 for `render()` here, 38 and 48 there). Both competitors
scan with `indexOf()`, which is a `memchr`, and the competitors' figures read as an x64 machine
doing that about twice as fast as this one, which is an inference from them and not
a measurement; a character class is a loop of comparisons on either. So the paragraph rows are a statement about `memchr` and
not about the guard, and **they could not be measured to a conclusion here**: no
x64 machine was available, and the benchmarks workflow is not run from a change.

**The alternatives, measured here, all lose.** 64 distinct 920-character one-byte
strings so that nothing is hoisted, interleaved, medians of 21 rounds, load 11:

| the guard for `strip()`                      | paragraph | 61 characters | with one U+2500 |
| -------------------------------------------- | --------: | ------------: | --------------: |
| `starters` (as it is), one class             |     40 ns |       14.8 ns |          256 ns |
| `indexOf(ESC)` then `[\u0090-\u009F]`        |     60 ns |       19.4 ns |          286 ns |
| the same, the class first                    |     58 ns |       19.2 ns |          289 ns |
| `indexOf()` of each of the seven introducers |    141 ns |       36.8 ns |          229 ns |
| a `charCodeAt()` loop                        |  1,102 ns |       89.7 ns |        1,244 ns |
| `indexOf(ESC)` alone, which is not a guard   |     23 ns |        8.1 ns |           37 ns |

and for `render()`, `needsWork` (the class of `ESC`, `CSI` and `\n`) 40 ns and
15 ns against three `indexOf()` calls at 64 and 18. The spelling of the class does not
matter: `u`, `v`, an alternation and either order of the members were all within
53 to 57 ns at load 37, and `String.prototype.search()` was 10% slower than
`test()`. `indexOf(ESC)` is the one fast operation, and it does not answer the
question: the C1 introducers are what the class is for, and no check for them is
cheaper than a scan. So on this machine the guard is already the best of the
alternatives, and on an x64 one the two-scan form would trade a scan it does at
`memchr` speed for a class it does at the same speed as here -- 20% better
there if `memchr` is twice as fast, and 60% worse on every arm64 machine, which
is every Mac and a lot of servers. Not taken on a figure that could not be
measured, and the C1 introducers stay handled everywhere they were, since
dropping the check for them is the other way to a `memchr` guard and changes
what is written. What would settle it is `needsWork` and `starters` timed beside
the three-`indexOf()` form on an x64 machine, on the 920-character paragraph,
before either is changed.

**One short colour is at the floor of the design.** A function that does nothing
but the two concatenations and read `.length` costs 9.9 ns of the 12.4 that the
whole call path costs with the guard taken out; the rest of `build()`'s closure
(the level, the rest parameter, `String()`, three tests) is 2.5 ns. Of the 26 ns
of `style-basic-short`, 13 are that and 13 are the guard on 61 characters, where a
regular-expression call is 15 ns and an `indexOf()` 8 and three of them 18, so
there is nothing per call left to take. Taking `String()` out for a string was 5% and
is not worth a `typeof` in the hot path.

**A nested colour is the parser, and three cuts to it measured as noise.**
`style-basic-nested` is 3.2x chalk and the profile (`--cpu-prof`, line ticks, the
source run with its types stripped) has it as the `indexOf()` for the next
introducer 16%, the character loop about 40% and the `includes('\n')` that follows
`reopenAll()` 9.5%. Chalk replaces one close code; sigil reads sixteen sequences
and decides each one, which is about 15 ns a sequence, and a loop that reads a
character at a time has no floor much below that. Tried, interleaved against the
unchanged source with 31 rounds at load 26, each of them output-identical:

- **`charCodeAt(at)` without the `at < text.length` test**, since `NaN` fails
  every comparison below it: 1.03 and 1.00. No change.
- **A fast path for a sequence of one plain parameter**, which is ten of the
  sixteen: 1.02.
- **`includes('\n')` before `reopenAll()` rather than after.** 0.94 as the
  benchmark times it, and 0.99 when each result is read to the end -- the whole of
  the difference was that `reopenAll()` returns a concatenation, which `includes()`
  has to flatten and the benchmark otherwise leaves for whoever writes the string.
  A saving that moves a cost to the caller is not one.

None reaches the 5% a cut has to buy, and the first two make the loop longer.
Nothing was kept. `style-basic-nested` stays 3x chalk, which is the 3.00 the
SIG-1333 entry above gave for it and the reason it gave: reading every sequence is
the feature, and chalk's reading is none.

**The interleaved control.** The base build against a rebuild of the same source,
in one process, medians of 11 rounds, every scenario in the two tickets: 0.96 to
1.07 on `style-*` and 1.00 to 1.06 on `strip-*`, which is what a measurement on
this machine can tell apart and why no figure above is claimed to a closer
resolution.
