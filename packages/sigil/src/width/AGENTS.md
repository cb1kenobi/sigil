# `packages/sigil/src/width` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Plain ASCII never builds a segmenter

- **`graphemes()` splits plain ASCII by code unit, and `stringWidth()` measures
  it by length, and both ask the same `asciiOnly`.** SIG-243. Building the first
  `Intl.Segmenter` in a process loads ICU, and every app's `--help` paid for it:
  `stringWidth()` already had an ASCII fast path, but the wrapper does not
  measure through `stringWidth()` -- `tokenize()` splits each run between
  escape sequences with `graphemes()` and measures each cluster with
  `graphemeWidth()`, so `wrap()` under the element's `measure` under layout built
  a segmenter for help's own all-ASCII text. That was the **only** path: a probe
  wrapping every `Intl` constructor and function, `localeCompare`, `normalize`
  and the `toLocale*` methods, loaded ahead of a real `--help` on an app of eight
  commands, saw one `new Intl.Segmenter` from that stack and nothing else -- in
  plain and in colour, at 80 columns and at 30, for `--help` and for `help build`,
  and for the toolchain's own `sigil --help`. After the change it sees nothing at
  all in any of them.

  The shortcut is in `graphemes()` rather than in `tokenize()` because
  `graphemes()` is the one place a segmenter is reached from: putting it there
  takes the canvas's text writer, truncation, the pager and the clipboard off ICU
  for plain ASCII in the same line, and it leaves one definition of plain text
  rather than a second one beside the wrapper. `asciiOnly` stays module-private,
  since nothing outside this module needs to ask once `graphemes()` does, and the
  segmenter moved to `segment.ts`, which is not in the published `width` entry,
  so the suite can run the full path without making it API.

- **Plain means printable ASCII, `U+0020` to `U+007E`, and nothing wider.** It is
  the one set where every code unit is a cluster of its own one column wide, so
  the shortcut cannot change an answer: no grapheme break rule joins two of them,
  and none is an emoji or wide. Everything else is left to the full path rather
  than reasoned about, and the two that look safe are not. A **tab** is its own
  cluster, but its width is `0` -- it is a `Cc` -- where `length` says `1`. `CR
  LF` is the one pair in ASCII the segmenter joins. `ESC` opens a sequence, and a
  printable character followed by a combining mark is one cluster with it, which
  is why the test is over the whole string rather than character by character.
  `charWidth()` keeps its own per-code-point ASCII test: that is a different
  question about one code point, not a second definition of a plain string.

- **The segmenter is built when something is first segmented, never at module
  load.** It already was; it is pinned now, because an eager one would put the
  ICU load back on every process that imports the module, which is all of them.

- **Measured, as of SIG-243**, on node 26.10.0 on macOS, with `main`'s dist and
  this change's interleaved in one loop, ten warm-up pairs, ABBA order, `--help`
  on an app of eight commands. Over 100 pairs: a minimum of 44.47 ms before and
  38.97 ms after, a median of 45.74 ms and 40.74 ms. Two runs of 60 pairs agree,
  at minimums of 44.36 against 38.87 and 45.25 against 40.13, and medians of
  45.90 against 40.64 and 48.17 against 42.77. About 5 ms, then -- slightly more
  than the first `new Intl.Segmenter` itself, which was 5.07 to 5.11 ms
  in-process before the change, because segmenting the text cost something on
  top of building the segmenter. It is the 4 ms SIG-238 expected from moving the
  sort and did not find, which `src/help/AGENTS.md` records.

  `test/width/segmenter.test.ts` holds both halves. `an all-ASCII screen` counts
  constructions over a fresh module graph, for measuring, wrapping and truncating
  plain ASCII and for rendering a narrow help screen in colour, with a control
  that text the segmenter has to split builds exactly one (non-ASCII text did until
  SIG-1335, whose entry is the last one below). `the plain ASCII shortcut` is the
  differential: a second module graph whose `width` module has no shortcut at
  all, and every string of a corpus -- controls, tabs, `CR LF`, `ESC` and SGR and
  OSC 8, CJK, Hangul jamo, combining marks, a ZWJ family, a skin tone, a flag, a
  keycap, a lone surrogate, and 400 seeded random mixtures of them -- split,
  measured, tokenized, wrapped, truncated and rendered by both. Sabotaged: always
  segmenting fails the two counting tests; widening plain to `\x00-\x7F` fails
  five; letting a tab through fails the width and wrap differentials; an eager
  segmenter fails all three counting tests. And with plain widened again,
  dropping the full graph's `graphemes` override turns the tokenize differential
  green while the others stay red -- which is what says that override is what
  makes the downstream comparisons mean anything.

- **`stringWidth()` counts a tab as 0 columns, and that is left alone (SIG-665).**
  The element tree draws a tab as one space, so text it will draw is a column wider
  per tab than `stringWidth()` says. The tempting fix is to make a tab one column
  here, and it is refused: on a raw terminal a tab goes to the next stop, so its width
  depends on the column it starts in and no single number is right. This module
  measures what a terminal does with a string, and decides nothing about what a layer
  above draws. The fix is on the other side: code that sizes text the tree will draw
  measures `toDisplayText()` of it (in `/element`, the one definition of what a text
  draws), as `table()` and the pager do. See "A control character is decided here" in
  `packages/sigil/src/element/AGENTS.md`.

### One code unit is one cluster

- **`graphemes()` hands a string of one code unit back as it is, whatever the
  code unit is (SIG-290).** It does not answer which characters are safe, which the
  entry above refuses to reason about. It is about length: a grapheme break rule
  joins a character to a neighbour, and a string of one code unit has no
  neighbour. A box-drawing line, a braille cell, a combining mark on its own and
  half a surrogate pair are each one cluster to the segmenter, because there is
  nothing else in the string. So the shortcut cannot change an answer, and the
  differential below holds it to that.

  It matters because a border is painted one cell at a time. `paintBorder()`
  calls `painter.text()` with one character per cell, which reaches
  `graphemes()` through the canvas's writer, and every cell of every edge of
  every panel went to the segmenter on every frame. On the full-screen stress
  workload (a 200-by-60 screen of five bordered panels; "A full-screen
  performance budget" in `src/renderer`), the change took the frame's p50 from
  11.49 to 12.01 ms down to 9.56 to 10.01 ms, interleaved, three runs each. That
  is about 16%. The bytes it wrote were identical.

  `stringWidth()` is left alone. It still strips and segments a one-character
  string that is not ASCII, because nothing measured needed it. The two are not
  in conflict: `asciiOnly` is still the one definition of plain text that both
  ask. This is a statement about clusters, which only `graphemes()` produces.
  Widening the shortcut to the box-drawing, block and braille ranges was not done
  either. It would have bought the horizontal edges too, but only as a claim about
  which characters never join, and that is the reasoning this file refuses. A
  horizontal edge written as one string is a question for `paintBorder()`, which
  no measurement has asked yet.

  `test/width/segmenter.test.ts` holds both halves. `should build no segmenter
  to split one code unit` splits eight single code units and renders a bordered
  box with an ASCII label, and asserts that no segmenter was built. The
  differential corpus gained a box-drawing line, a braille cell, a lone combining
  mark, a lone joiner, a lone surrogate and a lone `\r`. When the shortcut was
  sabotaged (`length === -1`), the counting test failed and the differential
  still passed, which is the right way round: the shortcut changes no answer, and
  only the cost shows it.

### What turns a text-default character into a two-column emoji

- **A cluster is one two-column emoji when its base is `Emoji_Presentation`, or
  when something in the cluster asks a text-default base to be one. Three things
  do, not one.** SIG-359. `isEmoji()` knew only the presentation selector, so
  `U+270C U+1F3FD`, a fully-qualified RGI emoji with no selector in it, fell to
  the per-code-point sum. The base is text by default and one column, the tone
  is two, so `stringWidth()` said three while `cellWidth()` clamped to two.
  Layout, `wrap()` and `truncate()` budgeted a column the canvas never painted.
  The three, each tested in `isEmoji()`:

  - **VS16 immediately after an `Emoji` base.** This rule was already there.
  - **A skin tone immediately after an `Emoji_Modifier_Base`.** Not after any
    `Emoji`, which is the obvious spelling and is wrong: a digit, `#`, `*` and
    `™` are `Emoji` and none of them takes a tone, so `1 U+1F3FD` is a digit
    with a swatch beside it, three columns, as before. It has to be immediately
    after for the same reason the selector does: `U+261D U+0301 U+1F3FD` puts a
    mark between them, so the tone is not about the base and the cluster stays
    the sum. Nine bases are text by default (U+261D, U+26F9, U+270C, U+270D,
    U+1F3CB, U+1F3CC, U+1F574, U+1F575, U+1F590), and the tests cover all nine.
    For this form 2 matched four of six terminals in review, where 3 matched
    only VTE.
  - **A joiner followed by an `Extended_Pictographic`, anywhere in the
    cluster.** That is the unqualified ZWJ form. Four sequences in the test file
    changed width under it: the heart on fire `U+2764 U+200D U+1F525`, the
    mending heart `U+2764 U+200D U+1FA79`, the broken chain
    `U+26D3 U+200D U+1F4A5` and the rainbow flag `U+1F3F3 U+200D U+1F308`.
    `RGI_Emoji` under the `v` flag does _not_ match them, so it cannot stand in
    for this test. **Terminals disagree about this form.** Read from source in
    review: iTerm2 and kitty advance one column, while Ghostty, WezTerm and
    Windows Terminal advance two. Two is chosen because it is the width of the
    fully-qualified form of the same sequence, and the terminals that widen a
    joined cluster give it. The segmenter keeps a pictograph after a joiner in
    one cluster only when a pictograph, followed by nothing but extending
    marks, came before that joiner (GB11). So the pair means the joiner joined
    two pictographs, and the base is not checked. A prepended character (GB9b)
    can come ahead of the first pictograph, as in `U+0600 U+2764 U+200D U+1F525`,
    and that is two columns as well. A joiner alone is not enough: `U+00A9 U+200D`
    with nothing after it joins nothing, and stays one column.

  The joiner in that regular expression is written as the escape `\u{200D}`,
  because the escape reads unambiguously and the raw character is invisible: a
  raw one makes the pattern read as "any pictograph", and an editor that drops
  it silently makes every cluster of more than one code point that holds a
  pictograph two columns, `U+2764 U+FE0E` among them. The first version of this
  change shipped a raw joiner there, put in by an editing tool that decoded the
  escape on the way in. The formatter was checked and is not the cause: it
  keeps a regex escape byte for byte.

  What keeps its width is enumerated in `test/width/text-default-emoji.test.ts`:
  - A digit, `#` and `*` alone, and before a mark or a joiner: one column.
  - A lone tone: two columns, because it is `Emoji_Presentation`.
  - A lone joiner and a lone selector: zero.
  - A text-default pictograph with no selector, no tone and no joined
    pictograph: one column.
  - A tone after something it cannot modify: the sum, which `cellWidth()`
    clamps like any other over-wide cluster.

  The same file asserts that `stringWidth()` and `cellWidth()` agree on every
  single cluster in it that fits in two cells. Two rules can combine, and these
  are not in the tests:
  - A joined pictograph wins over a swatch. `U+00A9 U+1F3FD U+200D U+1F525` is
    two columns where it was three, because the tone is an extending mark and
    GB11 still joins.
  - VS15 does not undo either new rule. `U+2764 U+FE0E U+200D U+1F525` and
    `U+261D U+1F3FD U+FE0E` are both two, where both were three.
    `U+261D U+FE0E U+1F3FD` stays three, because the tone is not immediately
    after the base.

  Sabotaged:
  - An `Emoji` base for the tone fails the three swatch cases.
  - A bare joiner for the ZWJ rule fails the two trailing-joiner cases.
  - Requiring an `Extended_Pictographic` base fails the prepended case.
  - The original `isEmoji()` fails every widened case and passes every
    unchanged-width case.

  `isEmoji()` returns as soon as it finds a cluster of one code point, before
  any of the new tests. Most clusters that are not ASCII are one code point, so
  CJK, Latin and Devanagari text pay nothing for them. The property escapes are
  older than every Node this package supports. Only which code points a newer
  Unicode adds to each can differ, which is why the tests use none added
  recently.

### Text made of known clusters is split without a segmenter (SIG-1335)

- **A string whose every code point has a class in `cluster.ts` is measured and
  split by a loop, and the segmenter is the answer for everything else.** The
  baseline (SIG-1275) had `stringWidth()` 7 times behind `string-width` on a
  log, and the profile put 63% of the time in `Intl.Segmenter`: a call costs about
  1 us before it has seen a character and 40 ns for each after, and one line in six
  in that log ends in a name that is not ASCII. "Plain ASCII never builds a
  segmenter" was the right rule for the case it measured, and it stopped at the first
  accent. The loop takes over for text drawn from five classes and gives up
  with `-1` -- so the caller runs the code that was there before, unchanged --
  the moment it meets a code point in none of them:
  - **plain**: a cluster of its own that joins nothing either side. Letters,
    digits, punctuation and symbols of the blocks `scripts/generate-grapheme-classes.mjs`
    searches (Latin, Greek, Cyrillic, Armenian, Georgian, the symbol and arrow
    blocks, CJK, kana, precomposed Hangul syllables, the emoji planes), listed in
    `grapheme-classes.ts`.
  - **extend**: the combining diacriticals `U+0300`-`U+036F`, the variation
    selectors, the combining keycap, the skin tones and the tag characters. GB9.
  - **joiner**, which GB11 reads, and **regional indicator**, which GB12 and GB13
    read: a pair is a flag and the third starts another.
  - Everything else is the segmenter's: controls and format characters, Hangul
    jamo, the spacing marks and prepended marks, Indic and South-East Asian scripts, a
    zero width non-joiner, a kana voicing mark, a lone surrogate, plane 2 and
    above bar the emoji.

  **The table was measured, not read.** A code point is plain when the
  segmenter splits `a`, the code point twice and `a` into four clusters: one copy
  shows it attaches to nothing before it, the second that it attaches nothing
  after it. That finds Extend, SpacingMark and the joiner with the first and
  Prepend, the Hangul jamo and the indicators with the second, and nothing needed
  the Unicode data. It is generated on one runtime (Node 26.15.1, Unicode 17) and
  held to the segmenter of every runtime that runs the suite, because a table
  that is right on one Unicode version is a guess on another: `the cluster table`
  in `test/width/cluster.test.ts` runs the whole table against whatever segmenter
  it finds. A code point a runtime has not heard of is unassigned there, which the
  segmenter treats as plain, so an older runtime can only find the table
  _short_ of what it knows, never wrong. The extend, joiner and indicator
  classes are a handful of code points written out in `cluster.ts` rather than
  generated, since a generated list of marks would be wrong on exactly the
  runtimes that assigned fewer of them.

  **A pictograph is plain, and `GB11` asks the runtime.** `ExtPict Extend* ZWJ x
  ExtPict` needs to know whether the base is a pictograph, which is a property
  of the code point and not of how it breaks. It is asked of `\p{Extended_Pictographic}`
  -- the property `isEmoji()` already reads -- when a joiner arrives, so it costs
  a regular expression per joiner and none for the other 99% of a string, and the
  table has one list of plain code points and not two.

- **The width of a cluster is `clusterWidth()`, which is what `graphemeWidth()`
  was.** Only the cluster boundaries moved. A cluster of one code point, which is
  most of them, is looked up in a table filled the first time each is asked and
  worked out by `clusterWidth()` that once, so the answer cannot differ from the
  rules: a code unit in a `Uint8Array`, an astral code point in a `Map`. Longer
  clusters -- a letter with an accent, a family -- go to `clusterWidth()` as the
  segmenter's clusters did. `graphemeWidth()` of one code unit takes the same
  memory, which is every call the wrapper makes for text that is not ASCII.

- **A complete CSI sequence is skipped where it stands, and only between printable
  ASCII.** The coloured log line was 45% `strip()` and the two `asciiOnly`
  tests, so `measure()` reads `ESC [`, parameters, intermediates and a final
  byte itself -- the first alternative of `strip()`'s grammar that starts with
  `ESC [`, and only when it is whole. What it may not do is let the
  sequence stand between two things that join once it is gone: `1`, `ESC[0m`,
  `VS16`, keycap is one two-column emoji after stripping and `1` and a zero-width
  tail before it. So the sequence is taken only when what follows it is printable
  ASCII, another sequence, or the end, and what precedes it is printable ASCII
  (a code point that is not ASCII reads its neighbour, finds an `ESC`, and gives
  up). Anything else -- an OSC hyperlink, a malformed or unterminated sequence, a
  C1 introducer, a combining mark after the colour -- goes through `strip()` as
  before. `graphemes()` does not skip sequences: it never stripped them.

- **What it changes about the ICU rule.** "Non-ASCII text builds one segmenter"
  stopped being true, and the control in `test/width/segmenter.test.ts` is now text
  the table does not cover (a Devanagari vowel sign). The counting test that CJK,
  accents, emoji and flags build none is beside it. The rule that matters --
  all-ASCII builds none, and a segmenter is built when something is first
  segmented and not at module load -- is as it was. A CJK `--help` no longer
  loads ICU through the width module, which is a side effect and not the aim.
  The first non-ASCII call fills the two tables, about 0.15 ms where the first
  segmenter was 5 to 7 ms.

- **Measured, as of SIG-1335**, A/B in one process (`before-dist` from the base commit
  against this build, tinybench, rounds alternating which side goes first,
  after/before of the median, load average beside it). Medians
  over seven rounds at a load of 27 to 59 -- another builder's suite was running -- so
  read the ratios and not the times: `width-cjk` 0.060 (15.0 us to 0.88 us),
  `width-emoji` 0.116 (7.9 us to 0.96 us), `width-log` 0.120 (36.6 ms to 4.2 ms),
  `width-nested` 0.88, `width-short` and `width-paragraph` 1.00,
  `width-hyperlinks` 1.08, which is the line that now looks at four characters
  before giving up on its OSC. The suite (`pnpm bench primitives`, not `--quick`),
  at a load of 12 to 16 and with the other
  packages' medians from the same run: `width-log` 3.77 ms against 4.51 ms for
  `string-width` and 2.66 ms for `fast-string-width` (1.42x the fastest, from
  27.1 ms against 2.32 ms in the baseline); `width-cjk` 0.7 us against 2.1 us for
  `fast-string-width` and 10.4 us for `string-width`; `width-emoji` 0.7 us against
  0.9 us and 5.0 us; `width-short` and `width-paragraph` still the fastest. What is
  left of the log is `measure()` itself, and the nested and hyperlink rows are
  untouched -- they are `strip()`'s, which SIG-1334 owns, and sigil stays behind
  `string-width` on both (1.42x and 1.63x).
  The width entry's graph went from 5,473 B to 9,048 B over the same five modules,
  under its 10 KiB ceiling in `dist.test.ts`.

- **Tests.** `test/width/cluster.test.ts` holds the fast path to the segmenter:
  every plain code point against `a x x a`; every other class alone and beside
  others; every sequence of up to four drawn from sixteen representatives (a
  letter, a digit, a text pictograph, an astral pictograph, a mark, the selector,
  the keycap, a tone, a tag, the joiner, two indicators and more); every
  sequence of up to six drawn from the seven pieces joiner and flag rules are
  made of; 4,000 seeded random strings; the strings that give up, wherever the
  unknown code point sits; and the coloured text, with the sequence between a
  base and what attaches to it. It is an equivalence test with no timing in it.
  Sabotaged and caught: any base counting as a pictograph, the flag pairing
  removed, a mark that does not reset the joiner, the pictograph test dropped
  after a joiner, an unknown code point ending a cluster instead of giving up,
  a spacing mark added to the table, a sequence taken with anything after it, an
  unterminated sequence taken, a parameter byte that is not one, `DEL` counted
  as plain, a memory off by one, an astral width of a constant, and the pair of
  BMP code points measured as one.
