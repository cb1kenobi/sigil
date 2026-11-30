# `packages/sigil/src/wrap` — deliberate decisions

These are the entries that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root [AGENTS.md](../../../../AGENTS.md) holds the rules that apply
everywhere and still applies in full, and three of its entries touch this
directory: the styler's skip over an extended color's parameters, the five
or six parameters of its semicolon form, and a sequence the wrapper cannot
reopen travelling with its word.

## Deliberate decisions — do not "fix" these

### Indentation that leaves no room, and a width that holds nothing (SIG-405)

- **Indentation is dropped when it leaves no room for the first character of the
  word after it.** `wrap()` keeps the spaces at the start of an input line,
  because they are the text's own indentation, and it kept them whatever they
  cost: `wrap('          word', 5)` wrote the ten spaces, found no room beside
  them, and broke at once -- a first line of nothing but spaces, twice the width
  and against the rule that drops trailing whitespace from every line. Now the
  indentation is written only when the word's first cluster fits beside it, and
  otherwise the line starts with the word. So the threshold is exact: at a width
  of 5, four spaces before `word` are kept and the word is broken beside them
  (`'    w'`, `'ord'`, as before), and five spaces are dropped (`'word'`). It is
  measured in columns rather than characters, so four spaces before `日本` at 5
  are dropped too, since a two-column character does not fit in one.

  A tab is already one space here, so tabbed indentation follows the same rule.
  Styling among the dropped spaces is not lost: dropping it is the same
  `dropPending()` a break goes through, so an SGR takes effect on the state and
  reopens on the word, and a hyperlink, which nothing reopens, is written in
  front of the word. The room is what is left after `indent`, or after `indent`
  and `hangingIndent` on every line after the first, so a later paragraph's
  indentation is judged against the room its own line has.

  **With `hard: false` the whole word is what has to fit**, and that is a
  judgment the ticket did not settle in so many words. A word that may not be
  broken cannot have its first character beside the indentation and the rest on
  the next line, so "room for the first character" means room for the word: a
  word that fits beside its indentation was already kept with it, and one that
  does not now starts the line. `'    words'` at 5 used to be a nine-column line
  for a five-column word; it is `'words'`. The other reading, the first
  character alone, would leave that nine-column line in place, which is the
  defect this entry is about.

  Dropped rather than shortened to whatever fits: half the indentation says
  nothing about the structure the whole of it said, and this is for widths that
  have no room for that structure at all. `decrypt`'s `placeCells()` applies the
  same rule to its cells, and `should wrap where the wrapper does` now compares
  the two byte for byte, where it used to drop each line's trailing blanks to
  hide exactly this difference. Its indentation is `wrap()`'s too, which is the
  part that is easy to get wrong: `wrap()` breaks only at U+0020 and a tab, so
  those are all it can drop, while a non-breaking, ideographic or em space is an
  ordinary character there and stays. `placeCells()` breaks at those two blanks
  as well, through `isBreakSpace()`, which is the one definition of them
  (SIG-438): it used to group every blank `\s` matches into one gap, so it
  dropped only the spaces and tabs at a gap's front. `should drop only the
  indentation the wrapper drops` holds that a no-break run stays.

- **A width that is `NaN`, zero or negative wraps to the empty string, the way
  `truncate()` cuts to it.** `NaN` fails every comparison, so it walked straight
  through: the room came out as `NaN`, no word fit beside another and none was
  too long to break, and `wrap('hello world', NaN)` was a word a line. Zero and
  below were clamped to one column, which broke between every character and
  still wrote lines wider than the width asked for. `truncate()` already
  answers `!(width > 0)` with `''`, and two functions in one module disagreeing
  about what is a width is how a caller gets a different answer from each.
  `Infinity` passes the guard in both and means no limit in both: `wrap()`
  breaks nothing and `truncate()` cuts nothing. Nothing in the library hands
  `wrap()` such a width -- the text element asks only above zero, and the
  prompts and the tree clamp to one -- so this moves only a caller that was
  getting a wrong answer.

  A fractional width between zero and one passes the guard, and the two
  functions do not answer it alike. `wrap()` rounds the room up to one column,
  so `wrap('hello', 0.5)` puts one character on each line. `truncate()` uses the
  width as given: `truncate('hello', 0.5, 'clip')` keeps no column and is `''`,
  where at a width of 1 it is `'h'`, and the three ellipsis modes give `'…'`, the
  answer they give at 1. Neither is changed here.

  And `indent` is not part of the rule above: an `indent` as wide as the width
  still leaves one column, as `should leave one column when the indent takes the
  whole width` records, because that is the caller's own prefix rather than the
  text's.

### `wrapRows()`: where a row ended, and the text that follows it (SIG-406)

- **It is `wrap()`, with the offsets kept.** `wrap()` and `wrapRows()` are one
  function, `layout()`, and `wrap()` passes it nowhere to record them: a second
  walk that found where rows break would be a second idea of where rows break,
  and `createStreamWrapper()` was the caller that needed the first one's answer.
  Ordinary calls pay for one addition per token; `wrap()` of a 4,000-line text and
  of a 65-character line measured the same before and after (24.8 and 23.9 ms,
  67 and 66 ms per 20,000 calls).
- **An end is where the next row's text begins, not where this one's stopped.**
  `ends[i]` is past the blanks the break dropped, so `text.slice(ends[i])` starts
  on the first thing row `i + 1` takes -- a word, or a cluster inside one that was
  broken. A row that ends at a newline ends past it (a CRLF included), and the
  last row at `text.length`. The sequences a row passed, in its text or in the gap
  dropped after it, are all before its end, so applying them to a `createSgrState()`
  gives the styling the next row opens with.
- **`continued` is what makes the rest of a wrap wrap as the rest of it.** A text
  whose first row takes no columns -- a combining mark with nothing to sit on, a
  zero-width space -- followed by blanks is a row with indentation, and the same
  characters after a break are the blanks the break left, which are dropped.
  Starting the rest afresh read them as indentation and wrote them, which the
  differential check against the old stream wrapper found on its first thousand
  texts. The option gives the first line the room and the hanging indent of a row
  after the first; later lines of the text, after a newline, are paragraphs of
  their own as ever.
- **An end past a newline is a paragraph, and `continued` is the wrong thing to
  start it with.** A newline starts an input line, whose leading blanks are its
  indentation, and `continued` is what says blanks in front of a first word are
  what a break left behind. Round 1 of review ran 190,115 ends over every option
  and found 337 that failed at a newline (and 874 at the sequence-start class
  below, which is not the newline's): `wrapRows('aaa\n   bbbbbbbbbbbb', 10)`
  ends at 4, and `continued` from there drops the three blanks the paragraph was
  indented by. The rule that holds is to wrap the rest **without** `continued`,
  and it holds when there is no `hangingIndent`, checked over the same ends with
  every width, `indent` and `hard`: the one difference left is a line of nothing
  but blanks and sequences while a style is open, which the restart writes as the
  style (the styling put in front of it is a trailing sequence) and `wrap()`
  writes as an empty row. With a `hangingIndent` neither spelling is exact: the
  paragraph's first row has the room and indent of a row after the first, which
  is `continued`, and its blanks are indentation, which is not. So a caller with
  one does not cut at a newline, which `createStreamWrapper()` never does -- its
  text has none in it. The code was not changed; the contract was narrowed.
- **One end cannot be started again, and the API does not hide it.** A word wider
  than the room is broken between clusters, and a cluster wider than the room --
  `日` at a width of one -- leaves the row over-full, so the zero-width sequences
  after it are what the next row starts with: written, inline, in the word. A text
  that starts there has them before a blank and a word, as indentation, which is
  opened from rather than written. Same row, other bytes, so a caller that wants
  byte-identical output must not cut there: the stream wrapper asks
  `resumable()` and goes back to the row before. Likewise a sequence `wrap()`
  cannot reopen, an OSC 8 hyperlink, travels in front of the word after a break
  (the entry in the root file) and a restart at the word leaves it behind; the
  stream wrapper has cleaned those away before it wraps, so it never meets one.

### An ASCII marker: `truncate()` and `cutAt()` take `{ ascii }` (SIG-509)

A component that draws in ASCII only -- the treemap first -- has to mark a cut
with something a legacy console can draw, and `…` is not that. `ascii: true` on
`truncate()` and `cutAt()` marks it with `ASCII_ELLIPSIS`, `...`.

- **In `cutAt()`, so there is one arithmetic.** The treemap first wrote a
  `cutLine()` of its own, `truncate()`'s `clip` plus the dots, which is a second
  answer to where each mode's columns go; the decrypt component reads `cutAt()`
  for exactly the reason that answer must be one. The marker's columns are kept
  back where the one column of `…` was, so `ellipsis-middle` still gives the head
  the odd column of what is left.
- **A width of exactly the marker is the marker alone, and a narrower one is
  clipped.** It is the rule a width of one already followed for `…`, said for a
  marker of any width: there the dots are all that fits, and below that there is
  no room to mark the cut at all, so the text is clipped, the one answer that
  keeps the result no wider than asked for.
- **An option, not a mode.** `TruncateMode` says where the mark goes and this says
  what it is, so the two multiply rather than adding three modes; and an option
  rather than a marker string, because a caller choosing glyphs is choosing
  between the two `unicodeSupported()` decides between, and an arbitrary string
  would ask `cutAt()` to measure it.
- **The charts mark with it too under `ascii: true` (SIG-748)**, which was a
  ticket of its own rather than part of the change that gave them the option:
  "A chart's cut text under `ascii`" in `src/components`.
