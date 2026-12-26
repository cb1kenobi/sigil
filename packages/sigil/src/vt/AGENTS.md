# `packages/sigil/src/vt` — deliberate decisions

These are the decisions about this directory, and about `TerminalView` in
`src/components/terminal-view.ts`, which is the element that draws it. Claude Code
loads this file when it works with files here; other agents should read it before
changing anything in this area. The root [AGENTS.md](../../../../AGENTS.md) holds the
rules that apply everywhere and still applies in full.

## Deliberate decisions — do not "fix" these

### A terminal emulator, and the element that draws it

`@ttylabs/sigil/vt` is the emulator -- a parser, a screen model, the encoding of
keys, pastes and the mouse back to a program, and a pipe spawn -- and
`@ttylabs/sigil/components/terminal-view` is the element (SIG-287). It is
`packages/sigil`'s own code with no dependency and nothing beyond `node:child_process`
and `TextDecoder`, which is what the zero-dependency rule asks of it.

- **Two entries, and neither is `/terminal`.** `@ttylabs/sigil/terminal` is a
  program writing to a terminal; this is the terminal. A name that can be mistaken for
  that one is a name an import gets wrong at midnight, so the emulator is `vt` -- what
  the escape-sequence dialect it reads is called, and what xterm's own documents call
  it -- and the element is `TerminalView`, in the family `ListView`, `CodeView` and
  `DiffView` already are. An app that never imports either pays nothing: measured as of
  this change, `vt` is **28,637 B over six modules**, most of it the width tables the
  screen measures a character with, and `components/terminal-view` is **188,699 B over
  34 modules** -- the renderer and the canvas it is drawn through, like every
  component. The ceilings in `test/dist.test.ts` are about 2x each. The emulator is
  not folded into the root entry or the components barrel's own graph, so a command
  that answers `--version` never loads a screen model.
- **The subset is VT100 plus xterm's colours, and what is outside it is dropped.**
  Cursor movement, erase, insert and delete, scroll regions, tab stops, `DECSC` and
  `DECRC`, origin, insert, line-feed and wraparound modes, the DEC line-drawing set
  through `SO`/`SI` and `ESC ( 0`; SGR with the sixteen, the 256 cube and 24-bit,
  and bold, dim, italic, underline, inverse, hidden, strikethrough and overline; the
  alternate screen (47, 1047, 1049); the cursor's visibility and `DECSCUSR` shape;
  application cursor and keypad keys; bracketed paste; focus and mouse reporting
  (9, 1000, 1002, 1003, 1005, 1006); alternate scroll (1007); synchronized output (2026); `OSC 0` and `OSC 2`
  titles; `OSC 8` links.
  What a program sends outside that is parsed to its end and ignored, never printed,
  which is what a terminal does with a sequence it does not know and what keeps a
  half-supported program from scribbling its escape codes across the box. Not done,
  and each is a follow-up rather than an oversight: Sixel and other
  images, `DECCOLM`, double-width lines, and `OSC 7` and the colour queries.
- **A third reader of SGR, and not a third table.** The root entries record why the
  styler's table in `src/ansi` and the wrapper's in `src/wrap/sgr-state.ts` are two:
  one writes codes for a style, the other reads codes to know what to reopen, and a
  shared module would be a coupling for a few numbers. The emulator is a third thing
  again -- a reader that turns parameters into a **pen** of the canvas's own numbers
  (`ATTR` bits, the packed `Color`) -- and it imports those from
  `src/canvas/style.ts`, which is where a cell's style is defined, so a cell and the
  canvas it is drawn into cannot disagree about what bit 4 or colour `0x100` means.
  What it does carry a copy of is the _grammar_, which has already been wrong twice
  in this repository: a semicolon colour is five parameters, or six when the
  colour-space slot is written empty and **only** then (`38;2;;255;0;0`), because a
  non-empty slot is as likely to be a red channel; the colon form is one parameter and
  has nothing after it to skip; and a `0` among the channels is a channel and not a
  reset. All three are tests in `test/vt/emulator.test.ts`.
- **The parser's types are not exported (SIG-1239).** `createParser()` is not (SIG-1229), so
  `Parser`, `ParserHandler`, `CsiSequence` and `Param` went with it: nothing public takes or returns
  one. The reasoning is under "Types were left as they were" in `packages/sigil/src/style/AGENTS.md`.
- **The parser reads characters, and drops C1.** The caller decodes UTF-8 -- the
  emulator does, with a streaming `TextDecoder`, so a character a pipe split across
  two reads survives -- and the parser only has to hold a surrogate pair that a string
  ended in the middle of. U+0080 to U+009F are dropped rather than read as controls: in
  UTF-8 they are characters, and honouring U+009B as a CSI would let text that merely
  contains one steer a screen. DEL is dropped. `CAN` and `SUB` abandon a sequence, a
  control character inside a sequence runs and the sequence goes on (`ESC [ 5 LF A`
  is a line feed and then up five), and `ESC` inside a string either ends it with
  `\` or abandons it. A string that never ends cannot be kept: an OSC is capped at
  **8 KiB** and one that goes over is thrown away whole, because half a URL is a link
  to somewhere nobody wrote; a DCS, APC, PM or SOS is swallowed without being kept,
  and a BEL does not end one. A parameter is clamped to 65,535 and more than 32 are
  ignored.
- **A cell is typed arrays and a string, and the second column of a wide character
  is `''`.** A screen is `columns x rows` and a history is thousands more, so a row is
  `Line`: a string per cell and a typed array each for foreground, background,
  attributes and link -- an object per cell is an allocation per character printed.
  A blank is a space so painting a row is joining its characters; the tail of a wide
  character is the empty string, which tells a reader the cell before it is the other
  half and prints as nothing, since that cell's own width already covered it. An
  overwrite that would leave half a wide character blanks the other half. An erase
  uses the pen's **background** and keeps no foreground (back-colour-erase), because
  `less` and `vim` clear a line in a colour and expect the whole line in it.
- **Graphemes are joined by three rules, and they are all the emulator knows.** A
  zero-width character joins the cell before it, an emoji after U+200D joins the
  previous cluster, and the second regional indicator of a pair does. If that makes
  the cluster two columns wide where it was written into one -- a variation selector,
  a flag -- the next cell becomes its tail when it is free to. It is not a grapheme
  segmenter: `graphemeWidth()` measures what was joined, and a sequence this does not
  recognise is two cells, which is where a real terminal disagrees with itself too.
  Bidi controls (`\p{Bidi_Control}`) are dropped, since a grid has no direction to
  reorder in, and a title loses control and format characters the way a message does.
- **The history is the main screen's, bounded, and only for a region that starts at
  the top.** 1000 rows by default, `0` for none, `ED 3` drops it. The alternate screen
  has none, and a region that does not start at row 0 -- a status line pinned beneath
  a scrolling pane -- scrolls without feeding it, as do lines a program deletes with
  `DL`: a deleted line is gone, not history. A row leaves the top by being moved
  rather than copied, and the oldest is cut when the limit is passed. The element
  scrolls it: Shift with Page Up and Page Down by half a screen, and the wheel by
  three rows when the child has not taken the mouse; output arriving while the view is
  scrolled back moves the offset with it so the rows being read stay where they are,
  and any key the view sends snaps it to the live screen. On the alternate screen the
  page keys are the child's, because a full-screen program wants them.
- **Nothing reflows.** A resize cuts or pads each line to the new width, and what was
  wrapped stays wrapped where it was -- `Line.wrapped` is kept for a copy to join,
  and nothing reads it to re-flow. Reflow is a different data structure (logical lines)
  and the programs this exists for redraw on a resize anyway. Rows are what a shrink
  loses from the top **into the history** while the cursor is below the new bottom, so
  the line being typed stays in view, and what a grow takes back from it; a buffer
  without the cursor is cut and padded at the bottom. A resize resets the scroll
  region and the pending wrap, as xterm does.
- **A resize on the alternate screen reads the cursor 1049 saved, to decide what the
  main screen keeps** (SIG-832). The main screen is behind the alternate one and has
  no live cursor, so `#resizeRows()` is handed a row to read the cut against instead of
  a flag saying whether the cursor is its own: the live row for the screen being
  shown, `#saved.y` for the main one behind it. A shrink then drops rows from the top
  into the history while that saved cursor is below the new bottom, a grow takes rows
  back, and the saved row moves with them, so quitting `vim` in a pane that was shrunk
  returns to the prompt rather than to the rows above it. Entered by 47 or
  1047, which save nothing and share the cursor, there is nothing to keep in view and
  the main screen is cut and padded at the bottom, as it was -- even when an earlier
  DECSC or 1049 left something in `#saved`, which is why the emulator remembers that
  it was 1049 that took the alternate screen rather than asking whether a cursor is
  there.
- **The terminal answers what a program asks, and nothing it was not asked.** A cursor
  position report (counted from the region in origin mode), the status report, the
  primary and secondary device attributes and the text-area size come back through the
  `reply` event -- because `vim` asks for two of them before it draws and waits.
  The device attributes are a VT100 with the advanced video option and a version of
  zero: a truthful answer for what it is, and not a claim to be xterm that a program
  would then use features of. `OSC 52` is dropped, so a child cannot write the
  clipboard of the person watching it; the colour queries (`OSC 4`, `10`, `11`) are
  dropped because a cell grid has no palette of its own to answer with.
- **Keys are re-encoded from what they are, in a module of their own.**
  `src/vt/keys.ts` is the encoding half of the decoder in `src/components/keys.ts`,
  and it is **not** in `src/input/` (SIG-398 was refactoring `createInput()` there at
  the same time, and an encoder only the emulator needs has no business in the router).
  A key is not forwarded as the bytes the host sent, because those are the host's: a
  terminal in application cursor mode sent `ESC O A` and a child in normal mode still
  wants `ESC [ A`. So `encodeKey()` takes a decoded `Key` and the emulator's modes
  and writes the child's own spelling -- CR for Return and LF for Ctrl-J, which the
  decoder names alike; DEL for Backspace and BS for Ctrl-H; `ESC [ 1 ; m A` with the
  xterm modifier parameter for a modified named key; an `ESC` prefix for Alt with a
  character. A key with no encoding falls back to what the host sent, except a mouse
  report that reached it as a key, which is nothing: it must not be typed into a shell.
- **A paste is bracketed when the child asked, and the closing marker is cut out of
  it.** A paste that carried `ESC [ 201 ~` would end the bracket early and have the
  rest read as keys, which is the whole of what bracketing is meant to prevent. The
  cut is one pass, looking at the tail when a `~` arrives, and
  `should cut a deeply nested marker in time linear in the paste` reads that with
  `growthOf()` (SIG-1174). Without brackets a paste is typed, with a CR for each
  line break, as xterm does.
- **Bindings come first, and Tab is the child's.** The router consults bindings before
  the focused element, so `input.bind('ctrl+q', quit)` always works and a view can
  never be the reason an app cannot be quit -- which is why `TerminalView` has no
  "release key" option of its own. With `onInput` every other key the focused view is
  sent is the child's, Tab and Escape included, because that is what a terminal is for;
  without it the view claims none and is read-only. Shift with the page keys is the one
  pair kept, as in a terminal's own window.
- **The mouse is the child's while it asks, and Shift takes it back.** A child that
  turned on a tracking mode is sent presses, releases, drags and the wheel, in the
  encoding it chose -- SGR where it asked, otherwise the legacy bytes. The legacy form
  is one byte per coordinate and so is correct to column 223 on the wire; but a report
  leaves as text and the child reads text as UTF-8, where a byte above 127 is two
  bytes, which is the other encoding. So it stops at column **95** and sends nothing
  past it rather than something wrong; the UTF-8 form stops at 2015 and SGR does not
  stop. A child that wants a wide screen asks for SGR, as every one written this
  century does. The tracking mode decides what is sent: X10 a press alone, normal adds
  the release and the wheel, button adds motion with a button held, and any adds motion
  with none. Shift is how a terminal lets a person select over a program that has the
  mouse, so a shifted press is not sent: the view's own selection takes it (SIG-826,
  below).
  A drag that began in the view and left it is still the child's: its moves and its
  release are held to the nearest edge cell, as xterm holds them, rather than dropped.
  Dropping the release left the child with the button down, so vim stayed in its drag
  selection and the next click carried the old drag on.
- **An extra button is sent as itself or not at all (SIG-1466).** Buttons 8 to 11 are
  codes 128 to 131, which SGR and the UTF-8 form carry. The legacy bytes cannot (the code
  plus 32 is past 127) and X10 tracking is the three buttons, so there they are not sent:
  press, drag and release alike, since a release in the legacy form is button 3 and would
  otherwise arrive with no press before it. They used to reach the child as a left click.
- **A full reset clears the character REP repeats, and a soft one does not (SIG-1467).**
  RIS starts the terminal over, so `CSI b` after it has nothing to repeat. This emulator
  keeps the character across every other sequence, SGR, cursor motion and erases
  included, and DECSTR is left with them. xterm differs: it forgets the character after
  any control sequence, DECSTR among them. Matching that is a change to REP as a whole
  and not to the soft reset alone.
- **A full reset that clears a title says so (SIG-1500).** `ESC c` and `reset()` emit `title`
  with `''`, once, after the reset is complete, so whoever shows the child's title does not
  keep the old one. With no title to clear they emit nothing.
- **What a listener throws is held until the call is done (SIG-1508).** A throw from
  inside the parser left it part way through a sequence, so a `title` listener that failed
  once left every later byte read as part of that title. `#emit()` catches instead: the
  other listeners are called, the whole chunk is applied, `change` is sent, and then
  `write()`, `reset()`, `resize()` or `clearScrollback()` throws the first failure. Later
  ones from the same call are dropped. Nothing is skipped and nothing is applied twice,
  which dropping the rest of the chunk, or handing it back, could not both promise. A
  listener that writes back in gets its own write's failure and not the one being held,
  and what it writes is read from ground: the parser leaves a sequence before it hands it on.
  A `bell` is the exception, since a `BEL` inside a sequence does not end it.
  The `try` is around a listener, never around a byte.
- **Under a spawn that throw goes to `onError`, or is uncaught from a microtask
  (SIG-1518).** The caller of `write()` is a pipe's `data` listener, which nothing in the
  app can catch from. `deliverFromChild()` is the one place that takes it: `writeFromChild()`
  calls it, for the pipes here and for `@ttylabs/pty`'s `spawnInEmulator()`, and so do the
  `onData` listeners of that package's `spawn()` (SIG-1526). With `onError` it is the router's rule
  (`handOver()`): a handler that throws is written to stderr with what it was given and sets
  the exit code. Without it the error stays an uncaught exception, as an unheard `error`
  event is in Node, but it is thrown from `queueMicrotask()` and not through the stream: a
  throw out of a `data` listener left Bun 1.5.0 running on and reading no more of that pipe,
  so the rest of the child's output was lost. `TerminalView` tells
  the child its size in a `finally`, since a `change` listener that throws from
  `resize()` otherwise left the child never told.
- **The cursor is the terminal's own, and only while the view has the focus**
  (SIG-825). It was drawn by inverting its cell, which never blinked and could not be a
  bar or an underline across a cell, and which screen readers and IMEs, that follow the
  hardware cursor, never saw. Now the paint asks for it with `painter.cursor()` -- at the
  child's cell, with the shape and blink on `emulator.cursor` -- and paints nothing for it,
  so the cell is drawn as the program wrote it; the backend then moves the terminal's
  cursor there and shows it (see "A frame may ask for the terminal's own cursor" in
  `packages/sigil/src/canvas`). Handing it back is the frame that does not ask: the focus
  leaving, the program hiding the cursor (`?25l`) or the view being scrolled back into
  history each repaint without the request and the cursor is hidden again. `onFocusChange`
  writes a `State` the paint reads, which is what repaints it: a focus is a _state_ of
  the element and a `raw`'s paint does not follow it, so reading `self.states` in the
  paint -- the first version -- drew nothing when the focus moved until something else
  repainted. A cursor on the second column of a wide character is asked for on the first.
  What this gives up: **an overlay drawn over the view does not hide the cursor**, since
  the request is made when the view paints and what paints after it cannot take it back;
  a dialog takes the focus, which is what stops it in practice. And **a picture of the
  frame -- `renderToString()`, a screenshot -- has no cursor in it**, where the inverted cell
  was part of the cells. Both are the price of the cursor being the terminal's. A child
  that asked to hear about the focus (`1004`) is sent `ESC [ I` and `ESC [ O`.
- **Alternate scroll is on unless the program turns it off, and the view sends three
  arrows a notch** (SIG-828). Mode 1007 turns the wheel into Up and Down on the
  alternate screen for a program that has not taken the mouse. xterm ships it off, and
  a pager never sets it, so a view that waited to be asked would leave the wheel dead in
  `less` and `man` -- the case it exists for. Alacritty, kitty, WezTerm, gnome-terminal and
  Windows Terminal all have it on, so `modes.alternateScroll` starts `true`, `?1007l` turns
  it off, a soft reset puts it back, and DECRQM reports it. `TerminalView` does it with
  `encodeKey()` on a plain Up or Down, so application cursor mode (`ESC O A`) is
  respected, and `WHEEL_ROWS` times, the count the history scrolls by. Only on the
  alternate screen -- the main screen's wheel is still the history -- only while
  `mouse` is `'none'` (a child that tracks the mouse is sent the report, and Shift over
  it is still the view's selection, not arrows), and only with an `onInput` to send
  them to. The wheel left and right is nothing.

- **The link table is swept when it grows, and nothing a cell holds is ever moved or
  reused** (SIG-831). A cell holds an index into one table of the links a program has
  opened, at most 65,535 of them. It was never trimmed, so a log with a link per line
  grew it to the limit and then drew every later link unlinked. The ticket asked for
  a reference count per index; this is a mark and sweep instead, because a count is
  paid on every cell written, copied and cleared, and the cell write is the path a
  full-screen program spends its time in, which this leaves exactly as it was. When
  the table reaches the size its last sweep set (4,096 to begin with, then twice what
  was live) and the next new link would grow it, `#sweepLinks()` marks every index
  that a cell of the main screen, the alternate screen or the **history** holds, and
  the pen and both saved pens, empties the rest and puts them on a free list that the
  next links take before the table grows. A live index is never renumbered, which is
  the rule that matters: a cell holding it would read another URL, and an index is
  something a caller of `link()` is given. Because the scan reads every cell it is
  proportional to the screen and the history, and the doubling is what pays for it:
  100,000 new links over a 70-column, 1,000-row history took about 155 ms, parsing
  included. A table that is nearly all live -- more links held by the history than
  there are indices -- would sweep to no purpose on every new link, which took about
  6 s for the same 100,000, so a sweep that leaves fewer than 256 slots of room under the limit has the next 4,096 new links
  taken without one; the link that finds no room is still drawn unlinked, as before.
  The test for it counts the sweeps and does not time them (SIG-869): a sweep
  reads `link` off every line of the history, and nothing else the writes do reaches
  the oldest of them, so a getter on that one line is a counter -- 100,001 where the
  hold-off is taken out, and at most 25 with it, for 100,000 new links over a table
  that is full. It was a bound of 2.5 s on the clock and took 2,517 ms on a CI runner.
  What a sweep does not do is run before the table is big: entries are held until the
  first 4,096 are used or the budget below is met, which is the memory cost: a few
  hundred kilobytes for ordinary targets.
- **The table has a budget of characters as well as a count** (SIG-1422). A target is
  up to 8 KiB, so 65,535 of them was about 1 GB that a child held by writing half as
  much. The targets may add up to 8,000,000 UTF-16 units, at most 16 MB. That is 122
  units a link over a full table, so ordinary targets meet the count first. A new link
  that would pass the budget sweeps first and, when there is still no room, is drawn
  without its link. A repeat of a held target costs nothing, and a sweep subtracts what
  it frees. The hold-off is the one above and is counted the same way: a sweep that
  leaves less than 1,000,000 units of room, or fewer than 256 slots, lets the next
  4,096 new links that would have swept by. So past 7,000,000 live units a link can
  be refused while there are dead ones to free, which is the price of not reading
  every cell for every few links. A reset empties the table only when there is no
  history, since a history row holds its indices; with history it waits for a sweep.
  There is nothing to do on disposal: the table goes with the emulator.
- **The table keeps a copy of a target, never the slice** (SIG-1422). The target is
  cut out of the OSC string, and V8 and JavaScriptCore keep the whole string alive for
  as long as a slice of it is, so a 30-unit target sent after 8 KiB of `params` cost 8
  to 16 KB on Node 24 and on Bun and was counted as 30. The `Buffer` round trip
  through `utf16le` is what makes a string of its own and keeps a lone surrogate. Node
  26 does not show it only because looking the slice up in the `Map` happens to let the
  parent go there, which nothing promises, so the test can only fail on the older
  runtimes.
- **A string's characters are read a run at a time** (SIG-1433), as text in the
  ground state is: every character that ends or abandons an OSC is below `0x20`, so
  `write()` takes everything up to the next one in one step. Appending a character at
  a time made a node per character, and 8 MB of link targets took about 85 ms against
  about 15 ms now; the tests that fill the link budget timed out on a shared macOS
  runner. A DCS, APC, PM or SOS string is still read a character at a time, since it
  keeps nothing. Each run is copied out of the write it came in: a slice would hold the
  whole write for as long as a title is kept or a string is open or abandoned, and
  characters below `0x20` inside a string are skipped, so a write can be any size.
- **Synchronized output is the emulator's flag and the view's wait** (SIG-827).
  `modes.syncOutput` is DECSET 2026 and the emulator does nothing else with it: output
  is applied as it arrives, `text()` and `line()` read the frame as it stands, and a
  caller that is not painting is not slowed. `TerminalView` is what waits -- while the
  flag is set a `change` still moves the scrolled-back offset along but does not
  repaint, and the repaint comes when the flag clears. A timer of one second, the time
  kitty, WezTerm and foot give a frame, ends the hold for a program that never resets
  it; the rest of that frame is then not held again. A frame is told from the one before it by `emulator.syncFrames`, which counts the
  times the mode was set while it was not, because the view only sees the flag as each
  write left it: a write that ends one frame and begins the next leaves it set. The
  count ends a hold that had timed out for the frame before, and does **not** restart a
  timer that is already running -- restarting it per frame painted nothing at all for a
  program that ends and begins a frame in every write, so the bound is one second
  between paints. What that paints at the second is the frame as it stands, which can
  be a part of the next one; the frame that ended inside such a write is never shown,
  and a frame skipped is what a terminal that paints at a rate does too. The timer is `unref()`'d and cleared with
  the view. What it does not hold is a repaint the view is asked for for another reason
  -- the focus moving, a scroll -- which reads the emulator as it stands, and a half
  drawn frame can show then. That is rare and one frame long, and a snapshot of the
  grid for it is the cost it is not worth.
- **`CSI ? Ps $ p` (DECRQM) is answered, for the modes the emulator acts on.** A program
  asks about 2026 to learn whether it may use it, and a terminal that stays silent is
  one a program waits a timeout on. The reply is `CSI ? Ps ; Pm $ y` with `1` set and
  `2` reset for the private modes this implements, and `0` -- not recognized -- for
  every other number, an omitted one included (it reads as `0`), **including a mode that is accepted and ignored**, since a
  program that sees `2` there would assume what it set took effect. The two ANSI modes
  it implements, 4 and 20, answer the same way.
- **A selection over a terminal view is dropped when the view moves, which `TerminalView`
  says through `Element.moved()` (SIG-883, SIG-888).** The view is a `raw` that draws rows of the
  emulator, so nothing about it scrolls and a wheel notch into history left the highlight
  on cells that held other rows -- as did output that scrolled the live screen. The
  renderer clears a selection on the mark `Element.scrollTo()` and `Element.moved()` record,
  so the view keeps its **place in the stream** and says `moved()` when it changes: `emulator.scrolled - min(back, scrollbackLength)`, the
  index of the row at the top of the view counted from the oldest row ever scrolled off.
  One number covers every way the view moves, and the case that must not clear falls out
  of it -- a view held back on old rows has `back` grown by exactly what scrolled off, so its
  place does not change and a selection over it stands. It is worked out wherever `back` is
  written -- the wheel, a page key, typing, a paste -- and when a frame is shown
  (`show()`), once at construction so that the first real value is not a move from
  `undefined`. It is not told by the change itself: a frame held by synchronized output
  has moved nothing yet, and telling the element earlier asks for a frame whose paint
  reads the emulator as it stands, which is the half frame the hold keeps off the
  screen. SIG-883 said it with `scrollTo()` on the `raw`, whose offset layout ignores,
  which cost a layout pass for every frame that scrolled -- about 0.9 ms a frame over a
  tree of six hundred elements, against 0.15 ms. `moved()` marks a paint and not a layout
  (SIG-888), and the same frame measured about 0.18 ms against 0.48 ms on that tree; the
  element has no offset any more. The first place is not a move, so nothing is said until
  there is one to be measured from.

  **What it does not hear, deliberately.** `scrolled` counts rows that went into
  history, which is the main screen with a scrollback and a region starting at the top.
  A program that scrolls inside a region, or on the alternate screen, or with the
  scrollback off, is _redrawing_, and the view cannot tell that from a program writing
  new text in place; the highlight stays over the cells and the text beneath it is
  whatever the program drew, which is the rule for any text that changes in place. A
  full-screen program's output is not a scroll the view performed. A follower that
  appends clears a selection over it on every line, as the renderer's rule already
  says of a log that follows its tail. See `a selection over a terminal view` in
  `test/components/selection-under-movement.test.ts`.

- **A drag selects in the view, over the stream and not over the screen, and Shift is how
  a child that has the mouse is selected from (SIG-826).** The router's selection is two
  cells of the painted grid, which is why a scroll drops it (the entry above) and why it
  could not reach a row that is not on the screen: copying from the history was not a
  missing key but a model with no such row. So the view keeps its own, in
  `src/vt/selection.ts`, whose cells are named by **stream row** -- `emulator.scrolled`
  plus the index `Emulator.line()` takes -- which a row keeps as it moves from the screen
  into the history. Output arriving, a page key, the wheel and a drag held past the edge
  all leave it on its text -- where there is a history for the rows to go into: a
  `scrollback` of 0, or a scroll region that does not begin at the top, redraws in place and
  `scrolled` does not move, so the highlight stays over cells that now hold other text -- and the paint highlights what is on screen of it with
  `Painter.overlay()` and `selectedStyle()`, the renderer's own toggle of reverse video,
  so colour level 0 draws none and copies the same. Modelled on kitty and WezTerm
  (selection anchored to the scrollback, joined across wraps, Shift the bypass for a
  program that grabs the mouse), on xterm and Windows Terminal for the Shift convention,
  and on iTerm2 for scrolling by dragging past an edge. Where those disagree the choices
  below are the ones the disagreement left. **The Shift path is only as good as the host:**
  a sigil app has mouse tracking on at its own terminal, and in xterm, kitty, WezTerm and
  Windows Terminal Shift-drag is then the host's selection and the report never arrives (see
  "Selection and the clipboard" in `src/input/AGENTS.md`); it reaches the view where the host
  passes it on, iTerm2 and Terminal.app. Selecting a tracking child's history from the others
  is copy mode, below (SIG-1242).

  **Who gets a press is decided once, at the press, and the drag stays with it.** The view
  takes none without `onSelect`: its text has nowhere to go, and a view that took the drag
  would draw a highlight nobody could copy and leave an app's `enableSelection()` copy
  nothing. With it, a left press with no Ctrl or Alt is the view's selection when the child has not taken the mouse
  (or there is no `onInput` to send it to, which makes the view read-only) and when Shift is
  down, and the child's otherwise. Moves and the release follow the press: a Shift let go
  mid-drag does not turn the rest of it into reports for a child that never saw the press,
  and a child that turns tracking on mid-drag is not sent a release for a press it never saw,
  which includes the screen switching or resizing under the drag: it drops the selection
  and keeps swallowing the drag to its release. A press the view
  takes is **not stopped**, because a click focusing the view is the press's default action
  and `stop()` suppresses it; its moves and its release **are** stopped, so that
  `enableSelection()` over the whole canvas does not also select the cells under a drag the
  view is making, which would draw two highlights and copy twice. Alt and Ctrl presses are
  left to the router, which makes a block of them: a rectangle of the screen is a thing the
  grid model is right about. `selectable: false`, on the view or the nearest ancestor that
  says anything, turns the view's selection off for the reason it turns the router's off.

  **What a copy holds.** A row that ended in a break is followed by a newline and a row that
  **wrapped** (`Line.wrapped`, which the emulator kept and nothing read until this) is not, so a
  line a program printed copies as one line however many rows it took, history included.
  The cells at the end of a wrapped row are text -- a space the wrap fell after was written
  by the program, bar the one column a wide character did not fit in, which the emulator
  left blank and marked (`Line.padded`) -- so only a row that did not wrap is cut at its last written cell, where
  the blanks are an erased row's. The second column of a wide character is nothing, and a
  range beginning on one begins on the first column, so a cluster is copied whole. Both ends
  are inclusive and a click selects nothing, as the router's do. `onSelect(text)` is called
  when the button is let go, and not for an empty text -- a drag over one blank row -- for
  the reason `copy()` refuses one: an OSC 52 of nothing clears a clipboard. **There is no
  key for copy**, for the reason `enableSelection()` has none and a sharper one: every key
  a focused view has is the child's.

  The flag is cleared where a row stops running on: an erase that reaches the last column
  does it, as xterm's `ClearRight()` does, so a shell that redraws a shorter command copies as
  the new text and not as the old row with its blanks; a cell written to the last column clears
  `padded`, so a space the program wrote over padding is kept. Nothing reflows, so a wrapped row
  that is on the screen when the view is widened keeps its old margin in a copy
  (`abcde   fgh`) and loses `padded`; rows already in the history keep their own width.

  **Dragging past an edge reads the history.** A move above the view goes back one row, and
  a timer (60 ms) goes on doing it while the pointer is held there (moves along the edge
  add no more notches: the clock reads the rows once it is running), since a held button
  sends nothing while the pointer is still; below the view goes forward, and coming back
  inside stops the timer, as do the release and the view being disposed. The wheel while a
  drag is held scrolls as it always does and the focus end follows the pointer, which has
  not moved but is now over other text -- while output arriving does **not** move it, which
  is the difference between a pointer and a stream position and what a terminal does. The
  alternate screen has no history, so there is no edge scroll there.

  **When it is dropped.** A left press, the program switching between the main and the
  alternate screen, and the screen changing size: the cells it names are a screen that is
  not there. Rows the history has since cut are read as what is left, and a range wholly
  before the oldest row as nothing. A program redrawing a row in place under it does not
  drop it -- the rule for any text that changes in place -- and neither does typing.

  **A word, a line, and extending (SIG-1242).** A press the router counted as the second of a run
  (`MouseEvent.clicks`, see "There is no double-click event" in `src/input/AGENTS.md`) selects the
  word under it, the third the line, and the fourth is a plain press again: a count that keeps going
  cycles, as kitty and WezTerm do, because a fourth click that stayed on the line would make a word
  unreachable without waiting out the interval. A drag that goes on from either grows by whole words or
  lines, from the unit that was clicked: before it, back to the start of the unit under the pointer, and
  past it to the end. A **word** (`wordAt()`, in `selection.ts`) is the run of cells of one of three
  kinds around the click -- letters, digits and marks plus kitty's default `select_by_word_characters`
  (`@-./_~?&=%+#`), a blank, or any other character -- so a double-click on a path or a URL takes the
  path or the URL, on a space takes the spaces, and on a bracket the brackets. It is not configurable:
  a setting is a second definition of a word, and kitty's list is the one a terminal user already has.
  A run does not stop at the end of a row that wrapped into the next, for the reason a copy joins them, and
  the second column of a wide character is its first; the blank a wide character left at the end of a wrapped
  row (`Line.padded`) is not a cell of the word, so a word steps over it as a copy does. **Neither crosses between history and the
  alternate screen** (`reach()`): `Emulator.line(-1)` is still the main screen's newest history row there, and a
  wrapped one would otherwise join the program's first row and hand `onSelect` text that is not on the screen. A
  walk stays on the side of `emulator.scrolled` its row is on, so a view still scrolled back over history when a
  program takes the alternate screen selects words and lines of that history as before. A **line** (`lineAt()`) is every row of a wrapped
  run, to the last column of the last, which a copy cuts at its last written cell. A run of blanks selected
  in the middle of a row copies as nothing, as any selection of only blanks does: a copy cuts the blanks off
  the end of what it holds, and `onSelect` is not called for an empty text.

  **Shift-click extends, and a Shift press that moves does not.** A Shift press over a selection that
  stands leaves it standing, and is a click until the pointer moves: let go on its cell it moves the end of
  the selection that is nearer the cell, as xterm does (a cell before it takes the start, one after the end,
  and one inside whichever is closer); moved, it is the drag it always was and begins another selection. That is
  what keeps a second Shift-drag over a tracking child selecting something new, where extending on the press
  would have made every selection after the first an extension of it -- and the plain click that used to clear
  it is the child's, so it cannot be relied on to. **Right-click extends too, wherever the view has the mouse**
  (not over a child that has taken it, which is sent the press, and with no selection it does nothing), as
  xterm's third button and kitty's right-click do. It is the way to extend in a host that keeps Shift for
  itself, which is the hosts copy mode is for. Extending is by cell: a selection made by word or by line is
  extended to the cell clicked and not to the edge of the word under it.

  **Copy mode is the host-independent way to select a tracking child's history (SIG-1242).** `copyMode` is
  a boolean or a `State<boolean>`, like `Collapsible`'s `open`, and while it is on the child hears nothing:
  a plain press and drag select as they do over a child that has not taken the mouse, the wheel reads the
  history, a double-click and a triple-click select, and every key and paste is the view's. It needs
  nothing of the host but the mouse reports the app already has on, which is why it works in xterm, kitty,
  WezTerm and Windows Terminal where Shift-drag never arrives. Modelled on tmux's copy mode and screen's
  (`prefix [`), zellij's scroll mode and WezTerm's `CopyMode`: a modal state with its own keys that leaves the
  child alone, with kitty's and WezTerm's Shift bypass kept beside it. **Escape and `q` leave**, and leaving
  drops the selection and goes back to the live screen, which is tmux's `cancel`; the arrow keys, `j` and
  `k`, the page keys, `g`/`Home` and `G`/`End` move through the history, and any other key is swallowed
  rather than sent, as tmux does with one it has no binding for. Not Ctrl or Alt chords, which are swallowed
  too -- an app that wants one has bound it, and bindings come first. **The key that turns it on is the app's
  binding**, for the reason there is no key for copy: every key a focused view has is the child's, so a key
  the view claimed would be one the child could never have, and which one is the app's to choose
  (tmux's `prefix [` is a prefix the view has no business inventing). That is also why the mode is a
  `State` and not a method: the binding is `copyMode.set(true)` from anywhere, and the view writes it back
  off when the person leaves, so an app showing a status line reads the one value. The element has the
  class `is-copying` while it is on, which is how an app draws a border or a badge for it. **What it leaves
  out is tmux's keyboard cursor**: `v`, `Space`, `hjkl` moving a selection by cell, search -- a selection
  made without the mouse is a second model of where the pointer is, and the mouse reaches every cell. It
  is a follow-up if somebody needs a copy mode over an ssh session with no mouse. On the alternate screen
  there is no history, so the movement keys do nothing there and leaving is what is left; the wheel there
  is nobody's in copy mode, where it is the arrow keys to a program that has not taken the mouse otherwise.
  **A press is decided once, in copy mode as anywhere**: leaving with Escape mid-drag ends the mode and not
  the press, which is swallowed to its release (`clearSelection(false)`), so the child is never sent the end of a
  drag it did not see begin. The mirror -- an app writing `copyMode.set(true)` while the child holds a button it
  was sent the press of -- swallows the release the child is waiting for, and is the app's to avoid: it turned
  the mode on in the middle of a gesture.
  Pinned by `copy mode`, `selecting by word and by line` and `extending a selection` in
  `test/components/terminal-view-selection.test.ts` and, with the router counting for real,
  `should select a word with a double-click` in `test/renderer/mouse.test.ts`.

  **Left for later.** A block selection is in every terminal and in no ticket, and a router selection
  overlapping the view's toggles the highlight twice where they meet. `enableSelection()` does not read
  `clicks`: a line is cheap there (a row of the grid) but a word needs the cells' text, which the
  selection model does not read, and a driver that selected lines and not words would be a feature that
  half works. Pinned by
  `test/components/terminal-view-selection.test.ts`, two wire tests in
  `terminal-view.test.ts`, and `selection over a terminal view` in
  `test/renderer/mouse.test.ts`, which fails if the view stops taking the moves from the router.

### The Kitty keyboard protocol, as the child's side of it (SIG-829, SIG-867)

SIG-854 taught the router to read `CSI code ; modifiers u`; this is the emulator
speaking it back, so a program that asks for the protocol gets Shift-Enter and
Ctrl-Shift-letter inside a `TerminalView` instead of a legacy key with the difference
lost.

- **The query, push, pop and set are answered, and the flags are a stack per screen.**
  `CSI ? u` replies `CSI ? flags u`; `CSI > flags u` pushes the flags in effect and takes
  these; `CSI < n u` goes back `n` pushes and to none when there are fewer; `CSI = flags ; mode u`
  sets (1), adds (2) or removes (3) flags in place without a push. The stack holds 100
  and drops its oldest rather than grow. The main and the alternate screen each have
  one, and the alternate one starts empty on the way in and is dropped on the way out,
  so a program killed inside it cannot leave the shell it returns to with keys it cannot
  read -- the same worry the router has for the mode it pushes on a real terminal.
  A soft or hard reset drops both. `modes.keyboard` is the flags of the screen being shown.
- **Only the flags that can be written are kept, and the reply says so.** Flag 1
  (disambiguate), 8 (every key as a code) and 16 (the text a key types, which means
  something only beside 8) are. Event types (2) and alternate keys (4) are not: the
  router decodes a press and never a release, and a `Key` has no shifted or base-layout
  variant to report, so keeping the bit would promise what cannot be sent -- the DECRQM
  rule above, that a mode accepted and ignored is not answered as set. `CSI > 31 u`
  reads back as 25.
- **What is written is re-encoded from the `Key`, as ever.** With flag 1, Escape and a
  text key held with Ctrl or Alt are `CSI code ; modifiers u`, the code being the key
  unshifted (`Alt-X` is `CSI 120 ; 4 u`, a capital being Shift's mark), and Enter, Tab,
  Backspace become codes with any modifier held -- Shift-Enter, Shift-Tab -- while a plain
  or Shift-only text key (Space included) and a bare Enter, Tab or Backspace stay the
  bytes they were. The text flag on its own changes nothing, since it means something only
  beside 8. LF and BS, which the decoder names Enter and Backspace, are Ctrl-J and Ctrl-H
  and are written so. With flag 8 every key is a code, and with 16 beside it a text key
  adds what it types. The navigation keys keep xterm's forms; F1 to F4 leave SS3 for `CSI P`
  to `CSI S`, and F3 is `CSI 13 ~` since `CSI R` is a cursor report. A key **release** cannot be said at all. Ctrl-Shift-X can only when the host
  terminal sent it as a code (it is `CSI 120 ; 6 u` to the child then); a legacy host
  sends the control byte, which is Ctrl-X and says nothing of Shift. The application
  cursor mode still turns an unmodified arrow into `ESC O A` under the flags, as it does
  without them; kitty's own handling of that pair was not measured here.
- **A coded key the router could not name is sent to nobody, whatever the child
  enabled.** Super and Hyper combinations, a release, and the keypad's Insert decode as
  `unknown` with the host's bytes, and those bytes used to be forwarded as the fallback --
  so Super-A reached a shell as `ESC [ 97 ; 9 u`, in a protocol the child never asked for,
  and printed as junk. "Only what the child enabled" was the other option the ticket
  gave and is refused: the host's sequence is in the host's flags and may carry alternate
  keys and event types the child's flags say it did not want, and re-encoding it needs
  the very fields `Key` lacks. So it is dropped, which is also what makes a child that
  enabled everything the same as one that enabled nothing for these. What is **not**
  dropped is a legacy sequence the router cannot name: `ESC [ 2 ~` is Insert and
  nothing in `src/components/keys.ts` names it, so it is still forwarded as the host
  sent it. Told apart by the bytes (`CSI ... u`, or `CSI 27 ; m ; c ~`), in `isCoded()`;
  naming Insert is the cleaner fix and a change to the decoder, so it is left as a
  follow-up.

### What a child sees, and what a pty has to match

SIG-288 settled how a child gets a pseudo-terminal and deferred the package until the
element could say what it needs; the answers are here, so that SIG-336 matches an
interface rather than inventing one. They are written for the surface
`spawnInEmulator()` returns -- `write`, `resize`, `kill` and `exited`, beside the
`process` it wraps -- which is the shape the pty package should implement.

- **No pty, so pipes, and the emulator is useful for what draws anyway.** A child over
  pipes reads `isTTY` as false, and a shell, an editor or `top` will refuse to draw.
  What it suits is a program that draws on request -- a build tool, a test runner,
  anything with `--color=always` -- so the spawn asks politely: `TERM=xterm-256color`,
  `COLORTERM=truecolor`, `FORCE_COLOR=3`, and `COLUMNS` and `LINES` from the emulator,
  over the parent's environment and under the caller's. `NO_COLOR` is left as the
  parent had it, since a person who set it meant it. Both stdout and stderr go to the
  one emulator, which has no order between them: the one thing a pty gives that pipes
  cannot, and a limit rather than a bug.
- **A pipe has no line discipline, so the spawn adds the one part of it a display
  needs and no more.** A tty turns the line feed a program prints into a carriage
  return and a line feed (`ONLCR`); a pipe does not, and an emulator fed a pipe's
  bytes draws a staircase, each line starting where the last one ended. So
  `spawnInEmulator()` maps a bare LF to CR LF on the way in, per stream, remembering
  a CR that ended the previous read -- and `Emulator` itself does not, because a
  program under a real pty has had it done already and may write a bare LF on
  purpose. What it does not add: **echo**, so typed characters reach the child and do
  not appear unless the child draws them (which is why the demo's child does);
  **line buffering**, so a child reads each write as it comes; and **signals from
  keys**, so Ctrl-C is the byte `0x03` and not a `SIGINT`. An app that wants a child
  stopped calls `kill()`. A pty gives all three back, which is the other half of why
  a shell needs one.
- **Bytes, and the emulator decodes.** `write()` takes `string | Uint8Array`, and
  a `Uint8Array` goes through a streaming UTF-8 decoder the emulator owns, so a
  multi-byte character split across two reads costs nothing to the caller --
  `packages/sigil/docs/testing.md` records what decoding each chunk on its own does to
  one. So the pty package should hand over **whatever it already has without decoding
  it**: Bun's `data` callback delivers `Uint8Array` and goes straight in; node-pty
  delivers strings on Windows and may deliver either on POSIX, and a string goes in as
  it is. It must not call `setEncoding()` and decode twice, and it must not
  `toString()` a chunk, which is the one way to split a character. A string and bytes
  may be mixed on one emulator, but a character half-decoded when a string arrives
  stays held, so a source should be one or the other. `spawnInEmulator()` itself decodes
  each of the child's two pipes with a decoder of its own and gives the emulator
  strings, since two pipes are two byte streams and a character half-written to one is
  not finished by what the other sends.
- **`SIGHUP` ends it.** `kill()` sends `SIGHUP` on POSIX, which is what closing a
  terminal does and what node-pty's own `kill()` sends; Bun's sends `SIGTERM` and
  `ChildProcess.kill()`'s default is the same, so the pty package should pass the
  signal **explicitly** to both backends rather than inherit either default. A platform
  with no signals calls `kill()` with none: node-pty on Windows reports the exit as
  `0xC000013A` with no `signal` (SIG-288 measured it), so an exit reason built from
  `signal` alone reads nothing there and a caller should read `code` as well; what
  Node's own `kill()` reports on Windows has not been measured here. `exited` is
  `{ code, signal }` and resolves on `close`, after both pipes have drained, so the
  last of what the child wrote is on the screen before anybody is told it ended -- or,
  once the child has exited, when its pipes have been quiet for 250 ms (and at most 2 s
  after the exit, or 2.5 s where the loop is starved: SIG-1079, below), whichever comes first, because a grandchild that inherited the pipes
  holds them open after its parent is gone and `npm test` leaves one behind. The grace
  restarts with each read so a tail of output is not cut between two chunks. When it
  gives up it unrefs the pipes, so a host process is not kept alive for a descendant's
  sake; what the descendant writes after that still reaches the screen while the app
  runs, unless the loop was starved past the cap, when the pipes are closed (SIG-1079, below). `kill()` signals the
  child's **process group** on POSIX (SIG-830), so a runner a script launched is hung up
  with it, as closing a pty ends the session; see the entry below for what that costs.
  A pty on Windows reports
  its exit about a second late, because it waits for ConPTY's output to drain;
  `exited` has the same meaning there and the same promise, just later.
- **The child leads a group of its own, so `kill()` reaches what it started -- and the
  host takes the group down when it ends, because nothing else will** (SIG-830).
  Closing a pty ends the session and closing a pipe does not, so a runner an
  `npm test` left behind outlived `kill()`. `spawnInEmulator()` now spawns with
  `detached: true` on POSIX, which is `setsid()`: the child is the leader of a new
  session and group, and `kill()` is `process.kill(-pid, 'SIGHUP')`. A group has
  no member to ask about, so the pid is held until the `close` event -- every pipe
  the child held is shut, which a grandchild keeping one open delays, and is the
  case this exists for -- and `kill()` after that is the child alone. A group with
  nobody left in it, or one that is not ours to signal, raises and falls back to
  signalling the child. What `detached`
  costs is the other half of the decision: the child is out of the host's terminal's
  session and foreground group, so a Ctrl-C, a closed window or a `kill` that
  reaches the host no longer reaches it, where it used to be sent the same signal by
  the kernel, and it has no controlling terminal, so a program that opens
  `/dev/tty` (a password prompt) fails -- which is also so over pipes that it cannot
  draw. The first is answered by one set of hooks on the process, module-wide and
  held only while some group is: `exit`, and `SIGINT`, `SIGTERM` and `SIGHUP`, which
  end a host that has no listener without raising `exit`. The signal hooks stand
  down the way `createTerminal()`'s do, and for the same reason: a listener replaces
  the default action, so after the groups are hung up the hook is removed and the
  signal raised again if nothing else listens, and a host that handles the signal
  itself handles it as before -- except that its children have been hung up first,
  which is what the signal asked of a child over a terminal anyway. The groups are let go
  when a signal is heard, so a host that handles one and carries on has its
  children out of the hooks' reach from then on (`kill()` is the child alone, and
  the `exit` hook is gone), which is the price of standing down like the terminal
  does. What is **not** covered is `SIGKILL` of the host, or one that crashes
  outright: the group is left running with nobody to end it. And a group is held
  until `close`, so a descendant that left it (its own `setsid`) while keeping the
  pipes leaves a held pid for a group that may be empty; if the host outlives a
  wraparound of pids, `kill()` could signal a stranger's group of the same user.
  There is no cheap check that would be right, and it is a limit rather than a bug. `resize()` still signals the child alone, which is
  all `SIGWINCH` was ever for here.
  **Windows has no group to signal, and `kill()` ends the child alone there.**
  `taskkill /T` is the equivalent and was not taken, because what it kills (and whether
  `shell: true`'s `cmd.exe` takes the real program with it) was not measured, and is a
  thing to measure rather than assume; `detached` is not set
  there either, since on Windows it opens a console of its own. What a grandchild
  does on that platform, and what it means for `kill()`, is measured under "A
  grandchild holds the host's pipes on Windows only if it is `detached`" below
  (SIG-833). The tests
  that need a host to end run it as a process over the built `dist/vt.mjs`, because
  what happens to a child when its host is gone cannot be asked of the suite's own.
- **The element owns the resize, and the app delivers it.** `TerminalView` is the only
  thing that knows the box, so it resizes the emulator and calls `onResize({ cols,
  rows })` -- the first time it knows its box and whenever it changes -- and holds no
  child. What happens next is `resize(cols, rows)` on the spawn: a pty's `resize()`,
  and over pipes a `SIGWINCH`, which a program that re-reads `COLUMNS` and `LINES` may
  act on and one that asks the terminal will not, since there is none. The pty package
  implements the same method and it is true there. The emulator is resized **first**, so
  by the time the child hears, the screen it will draw on already has the new size.
- **Replies are written back.** What the emulator says to the program -- a cursor
  position, the device attributes -- is the `reply` event, and `spawnInEmulator()`
  writes it to stdin. A pty implementation must do the same, or a program that asks
  waits for an answer that never comes; `vim` does, and the recorded session in
  `test/vt/sessions.ts` is the proof.
- **`sigil package`.** Under Node the pty package carries a native module, which
  `sigil package` already refuses (a single-binary app cannot hold an external), and
  that is the pty package's to say. `vt` and `spawnInEmulator()` carry nothing external
  and package like any other code. What the build and `sigil package` make of the pty
  package is under "Building and packaging an app that uses it" in `packages/pty/AGENTS.md`.

### What the tests are made of

- **Recorded sessions, replayed.** `test/vt/sessions.ts` holds what real programs wrote
  to a pty -- `vim` editing and scrolling, `less`, `nano`, `top`, `ls` and `git log`
  with colour -- recorded by `scripts/record-vt-session.mjs` at a fixed size after fixed
  keys, because a parser tested only against what its author thought of is tested
  against the author. The bytes are fixed, so a replay is deterministic whatever the
  program prints today. The expected screens were read off the emulator once and then
  checked against what each program showed, so they say what a terminal drew rather
  than merely what this one does. Every session is also replayed a character at a time
  and as bytes cut at every seventh, which falls inside a multi-byte character wherever
  there is one, and must leave the same screen. `scripts/record-vt-session.mjs` runs
  under Bun, because Node has no pty and Bun gives a spawned child one; it is run by hand,
  and nothing in the suite needs it.
- **A test never types a character it cannot see.** The wide, combining, joining and
  bidi characters in `emulator.test.ts` are built from code points with
  `String.fromCodePoint()`, for the rule `sources.test.ts` holds the tree to: a format
  character in source is invisible in an editor and a diff.
- **A bare name is looked up here, and not by `spawn()`** (SIG-1425). Windows looks in the
  child's working directory before `PATH`, so a `git.exe` in a cloned repository was the one
  run. `programFor()` resolves it with `which()` and `excludeCwd`, as SIG-1407 has every
  lookup that is run, on the child's `PATH` and on every platform, and hands `spawn()` the
  path with `argv0` set to the name, so the child sees what it did before. It tries `.com`
  and `.exe` only, which is what Node's own search tries: `PATHEXT` would find a `.cmd` shim
  ahead of an `.exe`, and Node refuses to start one. A name that is a path is not looked up,
  so the error says why it could not be run. A miss is reported as it was before, `spawn
  <name> ENOENT` on the screen under Node and `exited` resolving, by spawning the name in a
  directory there is none of (a random name under a root, since a `TMPDIR` that is a file
  makes `spawn()` throw), which Node fails the way it fails a missing program: throwing
  would change what a caller has to catch. **A `ChildProcess` is never constructed to stand
  in.** One that was not spawned has a handle with no pid, and on Node 22 and 24 its
  `kill()` signals the caller's whole process group (measured on 24.18.0), so `kill()` and
  `resize()` also do nothing for a child with no pid. **A `shell: true` line is not
  covered.** The names in it are the shell's to find, and `cmd.exe` looks in the working
  directory first; a caller who runs one in a directory it does not trust sets
  `NoDefaultCurrentDirectoryInExePath` in `env`. It is not set for them, since it also
  changes what the line means.
- **A spawn test waits for `close`, and `exited` is not it** (SIG-886). `spawnInEmulator()`
  holds a child's group, and the hooks it puts on the process (`exit`, `SIGHUP`,
  `SIGINT`, `SIGTERM`), until the child's `close`. `exited` is reported earlier when a
  grandchild held the pipes: on a grace after the child has gone. So a test that kills
  the grandchild and ends on `exited`, or on the grandchild being gone, can finish
  between the pipe closing and `close` being emitted, and the next test then starts with
  the hooks still there. `should leave nothing on the process once its children have
  gone` read that as a child that added none -- `expected [ 2, 1, 1, 1 ] to not deeply
  equal [ 2, 1, 1, 1 ]`, once, on macOS node 24. It was the test and not the code: the
  hooks were released a tick later, as designed, and a probe that starts the next
  child at that moment reproduces the exact message. `afterEach` in `spawn.test.ts` now
  awaits every tracked child's `close`, so a test starts with nothing held by an earlier
  one, and `should keep its hooks on the process until the pipes have closed` pins the
  rule itself with no timing in it: still held after `exited`, gone after `close`.
  Ruled out: a leak in `hold()`/`release()` (every group is released on `close`, and
  the second test fails if that moves to `exit`), and load (eight busy loops did not
  produce it; the race is a few microtasks wide).

- **A test of the grace drives the grandchild and fakes the clock, because a stall in
  the host is what broke it** (SIG-1055). `should wait for a child that has exited while
  its pipes are still producing output` once had a grandchild write a letter every
  100 ms against the 250 ms grace, and failed on macOS CI as `expected 'go' to be
  'go abcd'` and `expected 'go abc' to be 'go abcd'`. A cause, and one that is
  reproduced rather than only argued, is the host's event loop being held for longer
  than the grace after the child exits (a grandchild descheduled between its own timers
  would read the same, and CI does not say which happened). A loop that wakes late runs its **timers before it polls its pipes**, so
  the grace fires with the letters still unread and `exited` is reported without them.
  Reproduced exactly, with no load at all, by blocking the test's own loop for 300 ms
  from an `exit` listener (`Atomics.wait`): `expected 'go' to be 'go abcd'`. Eight to
  twenty-four busy loops and sixty copies of the file at once did **not** produce it
  on a quiet machine, so a count under load is weak evidence either way. The test now
  has the grandchild put on its stdout what the test sends it over a loopback socket
  (the parent's own stdin is destroyed at its `exit`, so it cannot be the channel), and
  fakes `setTimeout`, `clearTimeout` and `Date` with `vi.useFakeTimers()`: each letter
  is waited for on the screen with a real timer, then the fake clock moves 200 ms and
  `exited` must still be pending, four times over -- 800 ms against a 250 ms grace,
  which only holds if every read restarted it -- and one more 250 ms ends it (the test brackets the grace between 200 and 450 ms after the last read -- 200 still pending, 200 + 250 over -- and
  does not pin the figure). The
  restart is still what is pinned: with `reading = settle` removed the test fails on the
  second letter, and a stalled loop no longer changes the answer. The product behaviour
  behind the flake is the next entry's.

- **A grandchild a node parent starts holds the host's pipes on Windows only if it is
  `detached`, and the tests that need one say so** (SIG-833). SIG-287 skipped every test with a grandchild
  on Windows because CI saw the pipes close with the child, which was one observation
  and not a measurement. Measured on GitHub's runners, through this PR's CI
  (node 22, 24 and 26 on `windows-latest`): a grandchild started with
  `stdio: 'inherit'` and no more is **gone before its parent's `exit` event** -- its
  heartbeat file had stopped 22 ms before it and the pid was not running 1.5 s after --
  so `close` came 1 ms after `exit` (59 ms for a raw `spawn()`, 64 ms for
  `spawnInEmulator()`, with `exited` at the same instant) and the screen held the
  parent's words alone. With `detached: true` the same grandchild lives on: the raw
  pipe closed at 3,090 ms with the grandchild, `spawnInEmulator()` reported `exited` at
  2,069 ms, which is the cap, for a grandchild that wrote every 100 ms, with its output
  on the screen, and `close` at 3,096 ms. So the case **can** happen, and the grace and
  the cap behave as they do on POSIX. The reading that fits is libuv's: `uv_spawn()`
  puts a child that is not `UV_PROCESS_DETACHED` into a job object of the spawning
  process that ends what is in it when it closes. That is read from the measurement and
  and not from libuv's source, which is not in this repository.

  **What this does not say is that Windows cannot leave a grandchild holding the pipes**:
  every measurement has a node process as the grandchild's parent, and the job is that
  parent's. A child that is `cmd.exe` (what `shell: true` starts, and what `npm.cmd` runs
  through), PowerShell or a native program starts its own children with no such job, so
  a grandchild of one of those is expected to hold the pipes with nobody having asked
  for `detached`. That was not measured, and the grace and the cap are the answer to it
  as they are on POSIX.

  Seven of the eight tests that were skipped are enabled, and what changed is the
  fixture, never the subject: `test/vt/grandchild.ts` exports `HOLDS_PIPES`, the text
  `detached: true, ` on Windows and nothing elsewhere, and every script that starts a
  grandchild to hold the pipes puts it in its options (`spawn.test.ts`,
  `stall-host.ts`, `flood.ts`). POSIX is left alone on purpose: `detached` there is
  `setsid()`, which moves the grandchild out of the group `kill()` signals. The premise
  is pinned in `test/vt/grandchild.test.ts`, which runs everywhere: a detached
  grandchild is still running 500 ms after its parent, and on Windows one that is not is
  not. Before the fixture was changed the eight failed on node 22, 24 and 26 on
  Windows (run 49724373070); with it seven pass on node 22, 24 and 26 and the eighth is skipped
  (run 49736890962, the whole suite green on all three).

  Three Windows differences came out of enabling them, and each is a line of the fixture
  or the test rather than of the product. **`process.ppid` does not change when the
  parent leaves**: the flooding grandchild of the cap test waits for its parent to be
  gone by `ppid`, and a Windows process keeps the pid of a parent that has gone, so it
  waited for ever and never wrote (`never ready`, run 49726233398). A version of that test for Windows has to ask
  `process.kill(outer, 0)`, and the skipped test says so. **`kill()` does not reach a detached grandchild**, since there is no group, so
  `close` waits for it to end by itself: 15 s (`CHATTER_MS`) in
  `should report the exit 250 ms after the pipes went quiet`, which is why `afterEach` has a hook timeout of 30 s. That is the
  limit the entry above states, measured and not changed -- `taskkill /T` is still not
  taken. **A stdout pipe is written with blocking writes on Windows**, so the
  grandchild of `should report the exit at the cap although the pipes never go quiet`
  is stopped inside `write()` when the pipe is full and cannot tick to say so
  (`holdUntilFull()`: `the pipe was not full 5000 ms after the host was held`, node 24
  and 26, run 49729696828). That test is the one still skipped there. What it measures
  is the cap with a pipe that is full at the yield, and the cap itself is measured on
  Windows by the real-clock test, which floods the same way and passes. The blocking
  write is pinned by `should stop the loop of the process writing it` in
  `grandchild.test.ts`, which expects the loop to stop on Windows and to go on elsewhere.

- **The grace looks at the pipes before it gives up, so a host that was stalled does not
  lose what the child wrote meanwhile** (SIG-1065). A loop held for longer than the
  grace wakes to its **timers before its pipes**, so a grace that simply ended there
  reported `exited` with a grandchild's last output still unread in the pipe. It now
  yields first: the timer's callback queues `setImmediate` twice, and gives up only if
  no read restarted the grace in between (`grace === timer`; `finish()` clears it, so
  a `close` that got there first has nothing left to give up -- tidiness, since a second
  `finish()` would resolve nothing new). A read starts the grace again
  for another 250 ms, so a pipe that is still producing is waited for as before. The
  cap is yielded to **once** and never waited past (SIG-1072): once `DRAIN_CAP_MS` has
  gone from the exit the callback yields and gives up whatever the yield found, with
  `finished` rather than `grace === timer` as the guard, because a read in the yield may
  start the grace again and the give-up does not wait for one. A grandchild that writes for
  ever therefore still ends at the cap, or 500 ms later where the loop is starved (SIG-1079, below) -- it finds something to read at that one yield and
  no other -- while a host stalled past the cap itself (2 s) no longer gives up with the
  pipe unread, which it did when the cap check came before the yield. Reproduced
  first, with the stall made longer than the cap, on a Bun host: `text` was `''`
  where the 400 ms stall gave `tail`. The Node case holds the loop for 2.2 s for real
  and not on a faked clock, since a faked one never makes the timer overdue. Sabotaged:
  giving up at the cap without the yield fails both runtimes' cap test, and a
  conditional give-up at the cap fails `should report the exit at the cap although the
  pipes never go quiet`. Reproduced originally, on the code before the
  change, with `Atomics.wait` in an `exit` listener that does not return until the
  grandchild has written (the parent leaves only once the grandchild is up, and the grandchild
  waits for the listener to say it is stalled, writes, and says it has, through files in
  a directory of its own) and then holds the loop 400 ms
  more: `expected '' to be 'tail'`, failing in all twenty copies of the file run at once, and in none after.
  Two further tests pin the figures with the clock faked: `exited` is not reported at
  249 ms and is at 250, and a grandchild that never stops writing is reported at
  the cap with its pipe full, at 2000 ms and not at 1999 (the host is held first, with the
  clock moved afterwards by a synchronous advance, so no turn of the real loop reads in
  between; the hold is not a length of time but a synchronous wait, capped at 5 s, for the
  grandchild to say its pipe is full, in a file it writes only once the host is held and
  `stdout` has still been refusing a write across a turn of its own loop (SIG-1097). A
  grandchild waits for its parent to be gone before it opens stdout, because a node that exits
  restores the blocking mode it started with on the shared pipe, and a grandchild blocked in
  `write()` can never say anything). Sabotaged: no yield, no cap check, a `DRAIN_MS` of 240
  and of 260, and a `DRAIN_CAP_MS` of 300, 1999 and 2001, each fail one of them. So do a
  `DRAIN_MS` of 1500 and a `DRAIN_CAP_MS` of 2,000,000, by the wait's limit named below.

  **A test of the host's report never waits a fixed real time for it** (SIG-1096). Both
  tests above once paused a fixed 50 ms of real time for "the host has had time to react",
  which is a guess about the machine: too short for a positive step on a slow runner, and too short for a negative one to mean anything. A positive step --
  the exit is reported -- polls in real time every 5 ms (`untilReported()`, on the
  `setTimeout` taken before the clock is faked) up to `REPORT_WAIT_MS`, 8 s, and a host
  that never reports fails by that limit, naming the step, rather than hanging the suite.
  The grandchild outlives that limit (`CHATTER_MS`, 15 s; at 3 s it would rescue a host whose
  grace was longer), so it is the host's own give-up that ends the wait and not the pipes
  closing. A negative step -- the exit is not yet reported -- cannot be polled for, and a
  pause that is too short passes for the wrong reason, so it waits for `afterHostYield()`:
  two immediates queued behind the two the host's timer queued. The queue is first in,
  first out, so once they have run the host's yield has too, and a give-up it had decided
  on has resolved `exited`. That counts turns of the loop and not milliseconds, so it
  cannot come out early on a slow runner. Sabotaged: a `DRAIN_MS` of 260 and of 1500 fail
  the 250 ms test by that limit (`not reported 8000 ms after 250 ms of quiet`), a `DRAIN_MS`
  of 240, a `DRAIN_CAP_MS` of 300 and 1999, and no yield fail a negative step
  (`expected true to be false`), and a `DRAIN_CAP_MS` of 2001 and of 2,000,000 and no cap
  check fail the cap test by that limit (`not reported 8000 ms after the cap`).

  **A node process makes a pipe it shares blocking in two ways, and nothing but SIG-1097's
  grandchild relies on it not doing so** (SIG-1099). The sentence above says the first in
  one line, and this is what was measured and what was searched. A pipe's blocking mode
  belongs to the open file, which every process holding the pipe shares. Opening
  `process.stdout` makes the file non-blocking, and two things put it back:
  - **A node process exiting.** Node records the mode of descriptors 0 to 2 as it starts, and
    `ResetStdio()` puts back `O_NONBLOCK` as it exits (`src/node.cc` in the 26.x branch:
    registered with `atexit()` in `PlatformInit()`, and it calls `fcntl(F_SETFL)` only when
    the flag differs from the one recorded; it also runs from the signal exit and from
    teardown, and a process that is `SIGKILL`ed restores nothing).
  - **A node process spawning with `stdio: 'inherit'`**, with nothing exiting and the child
    not even node: libuv clears `O_NONBLOCK` on a descriptor it hands the child (`src/unix/process.c`,
    v1.52.1, which is what node 26.14 bundles: `uv__process_child_init` on the fork path,
    which is Linux's, and `uv__spawn_set_posix_spawn_file_actions` on the `posix_spawn` path
    macOS tries first, which is the one these measurements ran), and the file is the parent's
    too. It reaches the parent's file only when the parent's descriptor number is the child's
    slot or above it (a stdout mapped down to a child's stdin was measured not to), which
    `'inherit'` always is. A parent that opened its stdout and then spawned `/bin/sleep` that way blocks on
    a full pipe (3 of 3); with `stdio: 'ignore'` it returns (3 of 3), and with no child
    it returns (3 of 3).

  A writer that finds its file blocking sits in `write()` once the pipe is full (macOS
  `sample` put it in `write` under `uv__try_write`), and does nothing until the reader
  reads. `packages/sigil/scripts/shared-pipe-mode.mjs` runs six cases and prints what each
  did; run on macOS with node 26.14 four times, every case answered the same each time (the
  second and third with a harness that began reading the pipe when `outer` left,
  which SIG-1102 found and removed: "Trial 2 was measured against a reader", below). The
  writer returns `false` and its timer runs when nobody exits, and when the other process
  leaves **before** the writer opens its stdout, which is SIG-1097's wait for `ppid` to
  change. It blocks when the other leaves **after** it -- measured with the writer waiting
  for its `ppid` to change before it fills, because the reset runs late in the exit and a
  writer that started on a file written just before it could fill first and report a return
  (found in review; three more runs after that change, the same in every case). The other
  direction -- the parent is the writer, and its node child leaves after the parent opened
  stdout -- blocks too, and the same parent with the child still running returns, which is
  what separates the exit from the spawn. A parent that opens stdout and then spawns an
  inheriting child blocks with nobody exiting at all. Linux was measured afterwards and
  answers the same in all six (SIG-1102, below). (A `stdio: 'pipe'` stream is a
  socketpair on POSIX, and the probe's pipe is one, so "pipe" here is the file and not a
  kind.)

  Only a process that must do something else while a pipe it writes is full can be hurt,
  because blocking is what any program does there and the reader is what ends it. So a site
  is exposed when it is a node process whose stdout or stderr is a pipe, that makes the
  pipe blocking by spawning with `inherit` or by a node process sharing it exiting, and
  that must then act while the pipe is full. Only the write side was examined here: the read side of a shared stdin, which `inherit` also makes blocking, is SIG-1102's entry below. Searched over tracked files: `stdio: 'inherit'`
  and the array form, `.unref()` on a spawned child, `detached` (`vt/spawn.ts` and
  `dependencies.ts`, whose children have pipes), `writableNeedDrain` and `'drain'` (the
  SIG-1097 test and the `chatter` writers only), `process.stdout.write` inside `-e`
  scripts, a `stdio` naming a stream or a descriptor number (one, `cli/test/output.test.ts`,
  a file it opened), `EAGAIN`, `O_NONBLOCK` and `setBlocking` (none in `src/` or the tests),
  and every `spawn`, `fork`, `exec*` and `Bun.spawn` in the `src/` of the seven packages.
  Not exposed, and why:
  - `vt/spawn.ts`, `testing/spawn.ts`, `updates/index.ts`, `mcp/src/server.ts` and
    `extensions/install/dependencies.ts` give a child pipes of their own, so no node
    process of ours shares the file; the host reads them until it gives up and then
    destroys them, and a write to a pipe nobody reads fails instead of blocking.
    `dependencies.ts` and its test were read only (SIG-1100 has them open).
  - `packages/pty` runs a child on a pty slave nothing of ours holds, with a reader that
    keeps reading.
  - `extensions/spawn.ts` and `components/editor.ts` spawn with `inherit` and wait, so the
    parent's own pipe is blocking from the spawn on; nothing is written while the child
    runs and nothing afterwards needs a timer while it is full (the editor is on a tty,
    which node always writes blocking, so a spawn changes nothing: SIG-1102, below).
    `cli/src/commands/new.ts`, `scripts/temp-leaks.mjs` and
    `packages/sigil/scripts/base-checkout.mjs` are `spawnSync` or an awaited `close` with
    the same wait.
  - The tests that spawn `['ignore', 'pipe', 'inherit']` make their own process's stderr
    blocking, which is harmless because its reader keeps reading. `demos/mcp/01-server.js` is the same.
  - The cap tests' flood grandchild (`test/vt/flood.ts`, SIG-1202) is the one reader of a
    shared stdin: it waits on it for end of file and reads no data, and libuv reads only
    after the file is ready, so its parent exiting and putting the file back to blocking
    cannot stall it. It opens stdout only after that end, when its parent is gone, so it is
    not a writer that a later reset can block either. Measured by the review: the handshake
    held in every run on node 26.14 and Bun 1.4.4 on macOS; Linux is by reading.
  - In `vt/spawn.test.ts`, `stall-host.ts` and `bun-quiet-host.ts`, every other grandchild
    is the plain `chatter` writer (the host's cap and `destroy()` end it
    however it is blocked, and the assertions are about the host), a timer that writes
    nothing, or a few bytes into a pipe the host is reading (`stall-host.ts`'s `tail`,
    which is `fs.writeSync(1, ...)` and never opens `process.stdout`, and the `go`
    letters). `mcp/test/fixtures/app`'s `orphan` and `dependencies.test.ts`'s `CHILD` only
    wait.

  Nothing is changed for it, and no test pins it: a test of node's `ResetStdio()` would
  fail when node changed it, with nothing then wrong. A new test that starts a grandchild
  and needs it to act while a pipe is full has to make that grandchild open its stdout only
  once nothing else sharing the pipe will leave or spawn with `inherit` after it, the way
  SIG-1097's does with `ppid`.

  **Linux answers as macOS does, a terminal is always blocking, and a reader of a shared
  stdin pipe can stall** (SIG-1102). The three things SIG-1099 left unmeasured, by
  `scripts/shared-pipe-mode.mjs` (no argument is the six above, `--terminal` and `--read`
  are the new two; see its header). None of them exposes a site in the repository, and nothing
  is changed.
  - **Linux.** The six trials on GitHub's `ubuntu-latest` (x64, kernel 7.0.0-1018-aws and
    7.0.0-1020-azure, run 49185071549, three runs of the six in each of three jobs, one per
    node): node 22.23.5 (libuv 1.51.0), 24.22.3 and 26.13.1 (both libuv 1.52.1) gave the same
    answer in each of the nine, and the same as macOS with node 26.14: the writer returns
    `false` after 184 writes (187 once) and its timer runs when nobody exits, when the other
    process leaves before it opens stdout, and when the other is still running (trials 1, 2,
    5), and blocks when the other leaves after it opened stdout, when the other is its node
    child that leaves, and when it spawns an inheriting child with nothing exiting (3, 4, 6).
    Linux is the fork path of libuv's spawn and macOS the `posix_spawn` one, so the claim above
    that both clear the flag is now measured on both. The audit's conclusion stands.
  - **Trial 2 was measured against a reader, and is not any more** (found by re-measuring
    it). When a child exits, node resumes whatever of its `stdio: 'pipe'` streams is not
    flowing and reads it to the end, `pause()` or not (`flushStdio()` in
    `lib/internal/child_process.js`; a paused pipe whose child exited was empty 500 ms later, 1 MB
    read, on node 26.14). The tester **is** `outer`, so in the trials where `outer` leaves (2
    and 3) the harness began reading the pipe the moment it did, and a writer was then
    racing a drain: one that outran it returned `false` after hundreds or thousands of writes,
    and one that did not never returned. Which it was depended on how fast the writer went and
    how loaded the machine was, and not on the file's mode. That is why trial 2 read "returns"
    in run 49092803046 (530 to 2,437 writes, with the probe of that run) and "blocked" on the
    same nodes in run 49094891532 and in all twelve runs on a loaded Mac (node 26.14, load 12 to
    34, before and after the probe's counters became a rename), with nothing changed but how
    much the writer did per write -- and why a trial 3 that said "blocked" was not shown to
    be: its count was growing, at about 9 MB/s, through the whole three seconds. The tester is
    now `sh -c '"$0" -e "$1"; sleep 30'`, the way the terminal trials already were, so nothing
    drains: trial 2 returns after 191 writes on macOS (the pipe's read-ahead; 40 of 40 runs at
    load 3 to 9, 25 of 25 beside 24 busy loops, load 7 to 28, and 23 of 24 at load 11 to 27
    before the verdict below existed: the other said "blocked" and nothing recorded how much
    it had written, and it was not seen again in the 65 runs after) and after 184 on Linux, and the count of a
    writer in trial 3, 4 or 6 stands still (128 writes, 134 once) for the whole wait. The
    verdict now says so itself: "blocked" is a count that did not move in the last half second
    (printed with it), a writer still counting is "still writing", and one that has written
    nothing is `the writer never wrote`, so a runner that started it too late is not called
    blocked. Trial 4 was never measured against a reader -- its `outer` is the writer and
    stays until the fill returns, so the tester did not leave -- and 6 never had an `outer`
    that left, so the audit's blocking claims for the exit rest on trial 3 alone and on 4 as
    it was.
  - **A terminal.** The same six with the writer's stdout a pty (`Bun.spawn({ terminal })`,
    Bun 1.4.4, read by nothing after its first chunk) stop **in all six**, trial 1 included,
    on macOS (after 2 writes) and on Linux with the three nodes (after 19 writes, 21 once; run
    49094891532, the last version of the probe). `write()` on a terminal never returns
    `false` -- a pty read continuously took 598,331 writes in 1.5 s without one, in review --
    so "blocked" is the writer's count of writes standing still between two samples half a
    second apart, and not the `false` the pipe trials look for. (The first version said
    "blocked" for a writer that was merely fast, and ran trials 2 and 3 on a pty that had
    been hung up, because a pty goes when its session leader exits. The writer now runs under
    a shell that outlives it.) A terminal needs no spawn or exit to be
    blocking: `tty.WriteStream`'s constructor calls `setBlocking(true)` (read off
    `require('tty').WriteStream.toString()`), which is node's own rule for a terminal, so
    `inherit` has nothing to take away and `components/editor.ts` cannot be relying on a
    write that does not block -- it never had one. The terminal is not a pipe's file in
    another form, and the pipe audit's exposure rule does not apply to it.
  - **A reader of a shared stdin.** `inherit` clears `O_NONBLOCK` on a stdin pipe, and a
    node process that is **reading** that pipe then stalls its whole event loop when a read
    fills libuv's buffer: with the file blocking, the next read has no `EAGAIN` to stop on and
    waits in `read()` for another byte, which is the behaviour the measurement is consistent
    with (it is libuv's `uv__read` reading again after a full buffer; not read off the
    source). A reader with one timer every 20 ms, fed one 65,536 byte write a second in and one
    more byte two seconds later: with no child, with a child spawned `stdio: 'ignore'`, and
    with an inheriting child and **one** byte, the timer runs throughout; with an inheriting
    child and **65,536** bytes, it stops after the read -- the bytes arrive, the timers do
    not -- and runs again with the next byte. It takes a read that exactly fills the buffer with nothing left
    behind it: 65,535 bytes did not stall (a reviewer's run). Measured on macOS (node 26.14) and Linux (the
    three nodes above, in both runs; a slow runner once ran the tick after the extra byte late,
    which the probe now waits for), over a shell pipe and over a socketpair (what a node parent hands a
    child), the same each time. A terminal is not like that: the reader on a pty fed 65,536
    bytes stays alive on both, but that trial cannot reach the condition above, because a read
    from a terminal is not expected to fill a 64 kB buffer (not measured), so it shows only
    that nothing else about `inherit` stalls a terminal reader.

    **The two mixes the docs recommend do not stall** (SIG-1180). Three more `--read` trials, all
    fed 65,536 bytes a second in and one byte two seconds later, which stalls with the plain
    `'inherit'`: `stdio: ['ignore', 'inherit', 'inherit']` over a shell pipe and over a
    socketpair, and `['pipe', 'inherit', 'inherit']` over a shell pipe. In each the reader read
    65,536, its timer ran while nothing more came and ran after the extra byte, as with no child
    and with `'ignore'` for every descriptor, and the plain `'inherit'` trials beside them in the
    same runs stalled as before. Descriptor 0 is the child's own (`/dev/null` or a pipe), so the
    consistent reading is that libuv has nothing to clear on the file the reader shares (not read
    off the source). Measured on macOS (node 26.14, two runs, the second at load 120) and on Linux
    (GitHub `ubuntu-latest`, x64, run 49724413921: node 22.23.5 on kernel 7.0.0-1018-aws, 24.22.3
    and 26.13.1 on 7.0.0-1020-azure, two runs of the probe in each of three jobs), the same in all
    eight runs. A throwaway test printed the Linux ones and is not kept.

  - **What reads a piped stdin in this repository, and spawns `inherit` afterwards.** Searched
    over tracked files for `process.stdin`, `createInterface`, `stdin` options and every
    `inherit`: `mcp/src/server.ts` reads a pipe with `readline` and never spawns `inherit` --
    each tool call is a child with `stdio: ['ignore', 'pipe', 'pipe', 'ipc']`; the terminal
    wrapper and `editor.ts` read a terminal; `cli/src/commands/new.ts` spawns after its
    prompts and reads nothing after; `extensions/spawn.ts` sets the exit code and returns, so a caller that goes on reading
    is the one that can be hurt. That caller is `repl()`'s line mode (`components/repl.ts`),
    which reads a piped stdin with `readline` and then runs whatever `onSubmit` does --
    and `commandRepl()` (`components/command-repl.ts`) is first-party code that makes
    `onSubmit` run each line through `main()`, so `echo 'deploy prod' | mycli repl` over a
    mounted extension reaches `runProgram()` and its `stdio: 'inherit'` and then reads on (read
    off the code, not run through `commandRepl()`). Reproduced there with the real `repl()`: `onSubmit` spawning
    `/bin/sleep` with `stdio: 'inherit'` on its first line, fed 65,536 bytes of lines by a shell
    pipe (a throwaway script, not kept), froze the timer from the read until the next byte arrived (46 ticks at 1.8 s and again at 2.6 s,
    93 at 4.0 s, after the closing line at 3 s) where the same REPL without the spawn kept ticking.
    The child of that extension reads the same script from the same stdin, so the setup was
    already wrong before the stall: it takes the lines the REPL was going to run.
  - **Not fixed, and why.** The cost is a pause until the writer sends another byte or ends,
    and it is a deadlock only for an interactive writer that sends a whole buffer at once and
    waits for a reply. The one way found to take it back is `handle.setBlocking(false)` on
    `process.stdin._handle` (not tried), which is not public API, and `inherit` is documented as handing
    the child the terminal, so a piped stdin is outside what `extensions/spawn.ts` promises.
    The decision covers `commandRepl()` too, and is the one to overrule if a piped REPL over
    extensions is meant to work: a fix would give `runProgram()` a stdin of its own when its
    own is not a terminal.
    An app that has to run an inheriting child under a piped REPL gives it
    `stdio: ['ignore', 'inherit', 'inherit']` or a pipe of its own for stdin, which leaves
    the descriptor alone (`'ignore'` for every descriptor and this array were measured on both
    platforms, by the probe's `--read` trials, as was `['pipe', 'inherit', 'inherit']`). That is
    written for an app's author under
    "A REPL over the app's own commands" in the package README, and the extensions guide
    points there. A test of it would be a test of libuv's read loop, which is the reason SIG-1099 chose not to have one; the probe is run by
    hand.

  **Two immediates, because Bun reads later than Node does.** Node's poll phase is
  between the timers and the first `setImmediate`, so one yield reaches the pipe. Bun
  was measured with the same stalled-loop probe: output is still unread at the first
  immediate and read by the second (fifteen runs in fifteen), and a `setTimeout` of 0
  or 1 works in both but is on the clock a test fakes. So nothing here is Node-only,
  but the ordering is an event-loop detail and not a promise of either runtime: a
  runtime that reads later still would need a third yield. Bun is a test now
  (SIG-1072): `test/vt/stall-host.ts` is the stall scenario, one definition, run by
  `spawn.test.ts` under Node and by `test/vt/bun-stall-host.ts` as a Bun process,
  for the grace's stall and the cap's. The Bun tests are gated by `bunPty()` like every
  Bun-gated test (skipped without a `bun`, except on CI, where the missing one fails
  them), run on the POSIX CI jobs where `test.yml` installs Bun 1.4.4, and
  skip on Windows, which has no Bun step. The host script reports its own runtime, and
  the test asserts `bun`, so a script that fell through to Node cannot pass for one.
  The children are run with the test's node, passed in, and not with the host's
  `process.execPath`, which under Bun is Bun.

  **The cap is a bound under Bun too, because a read that finds it far enough past ends the
  wait and closes the pipes** (SIG-1079). It was a limit first (SIG-1072, found in review): a
  Bun host with the never-quiet grandchild of `should report the exit at the cap although
  the pipes never go quiet`, on a real clock, reported `exited` 5 s to 44 s after the exit
  on 1.4.4, and the base commit did the same. The cause was measured rather than guessed:
  the reads keep Bun's loop in its pipe reads, which serve neither a timer nor an
  immediate, **and what awaits `exited` is not run until they stop** -- so the promise was
  already resolved when it was late (`finish()` traced at 2000 ms, its continuation at 6 to
  90 s), and checking the cap in the read handler and giving up there, which was tried
  first, still ran 2 s to 22 s. What bounds it is closing the pipes: a read that finds
  `DRAIN_CAP_MS + STARVED_MS` (500 ms) gone since the exit (the `overdue` hook, set when
  the child exits and removed by `finish()`) gives up and destroys both pipes, and with
  nothing left to read the loop gets back to its microtasks. Measured under load 35:
  `exited` at 2000 to 2500 ms, in every run, where the code before ran 5 to 44 s on most.

  **Closed, and not paused, and the reason is `close`.** The first version paused the pipes
  and bounded `exited` just as well -- and review found that a paused pipe never reads its
  end, so the child's `close` never came, `release()` never ran, and the `exit` and signal
  hooks of `hold()` stayed on the process with the pid in `groups` for its lifetime (and
  `afterEach` in `spawn.test.ts` waits for that `close`). Destroyed, `close` follows
  once the child has exited, under both runtimes: the host script asserts it comes and
  that the process's listeners are back where they were. Sabotaged: pausing instead fails
  the Bun test on `the child never closed`, and not calling `overdue` fails it on most
  runs (about one run in three of the defect is on time, which is why a figure for the
  defect is a count of runs).

  **What it costs, and where Node comes into it.** What the grandchild writes after the
  give-up is not shown, and it may find its pipe closed; that is the price of a bound that
  does not depend on reading. It is paid only on this path, and the timer's own give-up
  still leaves the pipe flowing, so a grandchild that goes quiet, or a host that was
  stalled, ends exactly as before and both stall tests and the faked-clock cap test are
  unchanged. **Node reaches it too, for a flood**: the base commit under Node reported
  `exited` at about 2.2 s as the median but sometimes at 2.8 to 12 s (reviewer's runs on
  a loaded machine), because 64 kB reads of a pipe that is never empty hold the cap's timer
  late there as well; with the hook it is 2000 to 2500 ms. So "the cap is a bound under
  Node" was a median and is now a bound, at the cost above. `STARVED_MS` is what keeps it
  from acting where the timer is only a turn late: a loop that is working reaches the
  timer and its yield within a turn of the cap.

  **`reading = undefined` in the cap path is gone, because the bound no longer needs it**
  (SIG-1072 review finding 2 asked for a test of it). It stopped a read in the last yield
  from starting the grace again, and removing it was sabotaged first: the whole of
  `spawn.test.ts` passes, since the give-up after the yield is unconditional and a grace
  started there is cleared by `finish()`. A test of a line nothing depends on would pin
  nothing, so the line went. The tests are `test/vt/bun-quiet-host.ts` run by
  `spawn.test.ts` (gated like the stalls above, asserting the runtime is Bun, that the pipe
  was read, a wait of 1.9 to 5 s, the `close` and the hooks) and a real-clock Node test of
  the same grandchild, which waits for `close` in `afterEach`.

  **The 500 ms runs from the first read that found the cap past, not from the cap.** A
  host stalled past the cap wakes to its timer, which yields and gives up, and what is
  waiting on **both** pipes is read in that yield; acting on the first late read instead
  destroyed the pipes after one chunk of one of them, and a host stalled 3 s lost the
  other pipe's tail with no flood at all (round 2 found it with a grandchild that wrote
  `OUT` and `ERR`). A starved loop still ends at 500 ms after its first late read, which is
  the cap. The stall tests write one chunk on one pipe and cannot see this, so the stall
  is tested with two.

  **A limit that stays:** a pipe that is never empty is cut at the give-up, under Node too:
  a saturating flood reached the hook in nine runs of nine and `exited` was at 2500 ms
  every time, so "about 2.2 s as the median" above is what the hook replaced. A
  grandchild writing 4 kB every millisecond, or twenty lines every 10 ms, does not
  saturate the pipe and is unaffected on both runtimes. **Windows** was measured by
  SIG-833: the Node test runs there and passes on node 22, 24 and 26 -- the exit is
  reported past 1,900 ms and under 5,000, and `close` follows once the pipes are
  destroyed -- so a grandchild holding a pipe the host has destroyed does not hold the
  child's `close` up. The Bun test has no Windows job, because `bunPty()` skips there.

  **On Windows nothing takes a flooding grandchild down but the pipes, so the real-clock test ends
  them itself** (SIG-1247). `should report the exit and then close although the pipes never go quiet,
  on a real clock` timed out at its 20 s on three Windows PRs on 2026-12-16, each with its `afterEach`
  timing out at 30 s as well, all three in the temp-leak job (node 26, with no coverage). The host was
  not slow and `exited` was not late: **the child's `close` never came**, because a grandchild still
  held the pipes and nothing was going to end it. The wait for the report ends in one of two ways, and
  which is a race. A read that finds the cap 500 ms past gives up and **destroys both pipes**, so the
  grandchild's next write fails and ends it, and `close` follows. The timer at the cap gives up and
  **leaves the pipes flowing**, which is the design (what the grandchild writes after the give-up still
  reaches the screen). On POSIX the test's `kill()` then sends `SIGHUP` to the child's group and the
  flood dies with it; on Windows `kill()` is the child alone, the grandchild is `detached` (SIG-833)
  and has no group to be in, and it floods for as long as somebody reads, so `close` waits for a flood
  that has no end. The test body waited for that `close` and so did the hook, which is the 20 s and the
  30 s.

  Measured on a `windows-latest` runner (node 26, two busy loops beside it, a throwaway workflow on
  the branch): a copy of the test that wrote a trace saw `exited` after **2.07, 2.33 and 2.42 s** in
  the three of 210 iterations that hung -- every one of the 207 that closed waited 2.499 s or more, the
  cap plus `STARVED_MS`, which is the read's give-up -- with 20,000 to 36,000 writes read by 15 s and
  the grandchild's `node -e "process.stdin.on('end', ...` still running with a parent that had gone.
  The real file, run 90 times three at a time, failed in 4 with exactly the CI message. With the fix,
  **450 runs in 450** over the same load, in five jobs. Nothing is slow, so this is **not** a stall
  (SIG-1219) and the budget of SIG-1235 is not the answer: a larger limit would have waited longer
  for a flood that never ends.

  The fix is `endPipes()` in `spawn.test.ts`, which destroys the host's end of both pipes, and the
  real-clock test calls it **on Windows only**, when the read's give-up has not already done so
  (`stdout.destroyed`). So the one way out keeps its check, on Windows as before: when the read gave
  up, `close` has to come on its own, and that is what `await closes.get(child)` asserts. The other
  way out, the timer's give-up, leaves the pipes open by design and ending them is the caller's,
  which is what the test now does there. It is not done on POSIX because there the `close` after
  `kill()` is itself a check: it comes only if `SIGHUP` reached the grandchild through the group, so
  ending the pipes would let the test pass with the group kill broken -- a process-group regression,
  or a grandchild that started a session of its own. `afterEach` is **not** given the same call: it waits for the `close` of a quiet
  grandchild that lives `CHATTER_MS` (the SIG-833 entry), and ending the pipes would stop it waiting,
  so a Windows grandchild would outlive the hook. The test body's call covers the one case that
  floods, and the hook's 30 s is still for the other.

  **`kill()` is not changed to end the pipes on Windows, and that is argued and not only
  inherited.** The hang was after a `kill()`, so the question is fair: a Windows app whose child
  has gone, whose grandchild keeps writing and that calls `kill()` gets the output for ever and no
  `close`. It stays because `kill()` there is the child alone by decision (the entry above:
  `taskkill /T` is not taken, and a grandchild is not the child's to end), and ending the pipes in
  it would lose what the child had written that the host had not yet read -- on POSIX `SIGHUP`
  gives a child time to write its last words and this would not. What the caller needs is to say it
  is done with the output, and that is two `destroy()` calls on streams it already owns, which the
  `kill()` JSDoc says now. If an app turns out to want it as one call, that is a method for it to
  ask for and not a change to what `kill()` promises.

  **Not changed: `spawn.ts`'s give-up**, because leaving the pipes flowing after the timer's
  give-up is what keeps a late line on the screen. The probe measured one more thing and left it
  alone: `exited` reported 3.8, 3.9 and 5.3 s after the exit in 3 of the 207 that closed, past the
  test's `toBeLessThan(5000)` once, with every one of them closing. That probe ran before the fix,
  and each of the three hung iterations had left a flooding grandchild running for the rest of the
  job, so the 5.3 s may be theirs and not the load's; the 450 runs after it passed the bound but
  did not record `waited`. It is the bound on a hang the comment beside it says it is: a run that
  reaches it is a loaded runner and not a defect found, and if it recurs it is a ticket of its own
  with a post-fix trace.

  **A Bun host does not hear a child exit once a pipe it reads is flooded, and the cap test
  holds the flood back until it has** (SIG-1202). SIG-1144 made the parent of the never-quiet
  grandchild wait for the grandchild's `r` on stderr before it exited, so that the exit could
  not race the grandchild's start -- and that put the flood _before_ the exit. The Bun test then
  failed on about half the GitHub-hosted macOS jobs, with the 40 s timeout and not the cap.
  **Reproduced on an idle machine (load 3 to 5), ten runs in ten**: the parent logged that it
  had the `r` and was exiting, the host logged its first read at 45 ms, and the child's `exit`
  event **never came** in the 12 s the run was given, so `exited` had nothing to resolve
  and the host could not even act on a `SIGTERM`. It is the starvation `STARVED_MS` is
  written for, one step earlier: that bound is set by the `exit` listener (`overdue`), and
  the exit is itself one of the things Bun's pipe reads starve. Before SIG-1144 the parent
  `unref()`ed the grandchild and left at once, the exit was reported while the grandchild was
  still starting, and the flood began after it; that was the order the cap was written for, and
  was also the race SIG-1144 closed from the other end, so neither order alone is right.
  `test/vt/flood.ts` is both: the grandchild is up (`r`) before the parent leaves, and it
  opens stdout only when its stdin ends, which is the host's pipe to the child, ended when the
  host handles the child's `exit` (`seenExit()`; `child_process` does that itself, and the
  test says it in the listener so the order is written where a reader looks). So the flood
  starts strictly after the host has the exit, with no wait of any length, and a runner slow to
  start the grandchild only delays the flood. **One window is left**: the host's grace is
  already running when the grandchild is told, so the flood has to reach the host within
  `DRAIN_MS` (250 ms) of the exit, or the host gives up at the grace with nothing read, which is
  SIG-1144's failure moved from a process start to the wake of an idle process (a flood delayed
  300 ms in a scratch copy gave `waited: 251, read: false`). It was 0.5 to 1.1 ms idle and 0.7 to
  8.8 ms at a load average of 43, so about 30 times the margin on a 18-core machine; a hosted
  3-core runner was not measured. Closing it would take the SIG-1097 hold, which is another
  mechanism, so it is recorded instead. `bun-quiet-host.ts` and the Node cap test share
  that one definition. The Bun test now runs the host with a 20 s limit, kills the group of the
  child it started if it is hit, and fails naming the step the host reached (`child`, `exit`,
  `exited`) and what it was waiting for, where it was a bare 40 s timeout. Measured after:
  `exited` at 2.57 s in 24 of 24 runs at a load average of 16 to 18, six at a time, with 16
  busy loops beside them on 18 cores. Sabotaged: putting the flood back at the grandchild's
  start fails the Bun test with `still waiting for the child's `exit` event ... it reached [child N]`
  at 20 s, ten of ten reproduced by hand. **The shape before SIG-1144 had the same
  dependence and failed less**: its parent left at once, so the exit was normally seen before
  the grandchild had started, and it hung only when the host was descheduled across the flood
  start (one hang in about 50 runs with the host stopped for 400 to 600 ms with `SIGSTOP`, none in
  64 with the machine at a load average of 27 and no stop) -- which is the 1 in 39 macOS jobs
  that failed without SIG-1144 (#1084). The new order has no such window. **What is not fixed, and is a Bun limit**: a Bun host
  whose child exits while a grandchild is already flooding a pipe it reads gets no `exit`
  until the flood ends, which `spawn.ts` cannot bound because it is not told. Nothing in sigil
  runs that way; a real fix would need a way to ask Bun whether a pid is gone from a loop
  that is only serving reads, and is a follow-up if anything comes to need it.

### Follow-ups, and what is deliberately not here

- **The Kitty keyboard protocol's event types and alternate keys (flags 2 and 4)**, which
  need a router that decodes a release and a `Key` that carries the shifted and base-layout
  keys. See "The Kitty keyboard protocol" above.
- **A block selection, and a keyboard cursor in copy mode**, which SIG-826 and SIG-1242 left out: see
  "A drag selects in the view" above.
