# `packages/sigil/src/layout` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Layout

- **The layout engine takes a `LayoutNode`, not an element.** Layout is the one
  layer in the stack testable with no terminal, no renderer, and no reactivity --
  lay a tree out, render it to a grid of characters, read the result as a picture
  -- and it keeps that only by not knowing what an element is. The element tree
  will satisfy the interface; so does a literal in a test.
- **Every division goes through `distributeCells()`.** Seven leftover columns across
  three children means somebody gets three and somebody gets two, and the rule
  for who has to be stable: a layout that reshuffles its rounding between frames
  shimmers, and one whose parts do not add up leaves a gap that moves.
- **`distributeCells()` floors and carries forward; it does not round.** Rounding
  sends the remainder backwards half the time, which put the spare cell in the
  _middle_ of a row of equal columns -- seven across three came out 2, 3, 2 --
  and contradicted the rule the function exists to keep. Flooring moves the
  remainder forward every time, so it lands on the last column.
- **`@ttylabs/sigil/layout` is public API, and its names say what they are (SIG-400).**
  The subpath was published with `layout`, `measureNode`, `resolve`, `clamp`,
  `distribute` and `borderWidth` -- names that mean something else in every other
  module, and that would have frozen at 1.0 next to `path.resolve()` and a progress
  bar's own `clamp()`. They are `layoutTree()`, `measureSubtree()`,
  `resolveLength()`, `clampSize()`, `distributeCells()` and `borderCells()` at the
  definition, in the barrel and at every caller, with no alias left under the old
  name: the package has not reached 1.0, so a second spelling would be one more
  thing to freeze. `borderCells()` is not `borderWidth()` because that is also a
  CSS property, and this answers a different question -- a count of cells, one or
  none. The README documents the subpath; a name added to `index.ts` is a name
  added to that table.
- **Layout tests are pictures.** `test/layout/helpers.ts` renders a laid-out tree
  to a grid where each node paints its box with a letter, depth-first. A failing
  assertion that prints two grids says what went wrong; one that prints
  `{ x: 3, y: 0, width: 11, height: 2 }` does not, and there is enough arithmetic
  here for the difference to matter.
- **`order` changes where a child is placed, not where it lives.**
  `result.children[i]` still answers for `node.children[i]` whatever the ordering
  did, because everything above needs to match a box back to its element. Only
  the placement walk is sorted, and stably, so equal orders keep source sequence.
- **A property the layout engine ignores is worse than one that does not exist**,
  because it parses and then silently lies. `box-sizing`, `order`, and
  `align-content` were added to the table and are honoured here for that reason.
  `visibility` is deliberately not layout's: hidden content still takes its
  space. `overflow` is half layout's and the halves are worth separating --
  _clipping_ is the paint walk's, since it is about what reaches the screen, while
  _scrolling_ is read here, because a scrolled child's box has to be where it is
  drawn for anything above to match a box to an element.
- **`position: relative` offsets the box; `absolute` and `fixed` take it out of
  flow.** `relative` moves the box by its insets from where the flow put it and
  changes nothing else -- the space stays reserved at the un-offset position, so
  siblings are placed as though it never moved and its own children move with it,
  which is CSS. The other two are placed against a containing block instead and
  take no space at all: the flow never sees them, so an overlay does not reflow
  the panel underneath it, which is the whole reason anybody reaches for one.
  `absolute` was a parse error for as long as there was no engine to honour it,
  on the rule that a keyword which parses and does nothing is worse than one that
  does not exist; the same rule is what admits it now. `z-index` is still not
  `LAYOUT_PROPERTIES`': it changes what is painted over what, and nothing about
  where a box is.
- **An inset on a `static` box does nothing, and that is not the same lie.** It
  is CSS, it is the interaction everyone already knows, and it cannot be refused
  where the value is read anyway: `position` may be set by a different rule in a
  different sheet, and a declaration is parsed on its own. A declaration whose
  effect depends on another declaration is not a property the engine ignores.
- **A box that _moved_ is excused `checkInvariants()`, and nothing else is.**
  Landing on a sibling or leaving the parent's content box is what `relative` is
  _for_, so the containment and overlap checks skip a pair where either side was
  offset -- a check that fails on the behaviour it is checking is a check that
  gets deleted. Keyed on the used offset rather than on the keyword or on the
  declaration: `position: relative` alone moves nothing, and `top: 0` is a
  declaration that also moves nothing, so excusing either would reopen the net
  for every overflow that happens to sit under one. The helper resolves the
  insets itself rather than asking the engine, because a check that computes its
  own answer is what makes it a check. Everything else on the tree, the offset
  box's own children included, is checked as before.
- **The insets resolve a percentage per axis, unlike the margins.** `top: 50%` is
  half the containing block's height, which is CSS; percentage margins resolve
  against the _width_ on both axes there and here. Copying the margins' rule over
  would have been inventing a second oddity to keep one file consistent with
  itself.
- **An item that cannot flex is frozen at its hypothetical size; everything else
  flexes from its _basis_.** Both halves matter and getting either wrong is
  visible. Flexing from the raw basis leaves a sibling's `min-width`
  unaccounted for while the space is handed out to everyone else, and the
  trailing clamp then pushes that item past the edge with the space already
  spent. Flexing from the _clamped_ size instead pays the minimum twice, so two
  `flex: 1` columns whose content minimums differ come out unequal. The freeze
  condition is CSS §9.7.1 and it is easy to write backwards: freeze an item whose
  basis was clamped _away_ from the direction there is room to move -- a max
  pulling it down while growing, a min pushing it up while shrinking.
- **The automatic minimum is `min(content-based, specified)`.** Reporting the
  declared size flat meant a box with any children could not shrink at all,
  which is every real panel. The empty case and the non-empty case are separate
  branches and were fixed one round apart.
- **A child's declared minimum counts towards what its parent needs.** Measuring
  a shrink-to-fit container from its children's _content_ minimums alone let it
  compute itself smaller than a child's `min-width` would force at placement
  time, and the child ended up outside its parent's box.
- **The automatic minimum is content-based, so a box with no children has none.**
  Reporting its declared height as its minimum froze it at that height and
  pushed it out of a container too short to hold it -- which is the one thing
  shrinking exists to prevent.
- **An over-constrained row of declared widths is squeezed rather than
  overflowing, and what it squeezes moves when the _content_ does.** That is CSS
  -- `flex-shrink` defaults to 1 -- and it is the trap anyone laying a fixed row
  out walks into, because it looks right until one cell's text gets longer. Found
  by `05-drag.js`, reported as a rendering bug: its slider row asked for `9 + 30 +
  6` in a 40-column content box, the `nowrap` track could not shrink below its own
  width, so the label and the value absorbed all five columns -- and when the
  value's _automatic minimum_ grew from three characters to four, at exactly
  `100%` and nowhere else, the extra column came out of the label and shifted the
  whole bar one cell left. Nothing in the engine was wrong and nothing overflowed,
  which is why it reads as a drawing fault rather than as arithmetic. The fix is to
  make the declared widths add up, and the diagnostic is to lay the row out at
  several values and watch whether any box moves.
- **`justify-content` and `align-content` share one divider, and it goes through
  `distributeCells()`.** A single `Math.floor()` per gap cannot hold a remainder:
  `space-evenly` over seven cells and four slots gave three gaps of one and a
  trailing gap of four, and `space-between` left the last item a cell short of
  the edge it is defined to touch. The main axis was fixed one round before the
  cross axis, which had the identical bug in the identical shape.
- **Every auto margin on a line shares the free space, wherever it sits.** A
  trailing one used to count towards the denominator and then contribute
  nothing, so two adjacent items each pushing away from the other pushed once.
- **`layoutTree()` honours the root's own declared size.** Every other node's is
  resolved by its parent before `layoutNode()` is reached, and the root has no
  parent to do that -- so `layoutTree(panel, { width: 80 })` gave the panel eighty
  columns however wide it said it was.
- **Measurements are cached for the length of one `layoutTree()` call.** Without it a
  node's subtree is re-measured once per ancestor level, which is the node count
  times the depth rather than the node count -- a 5.3x multiplier at eight levels
  deep, on the most expensive operation in the stack. Per call, not persistent:
  content changes between frames and invalidating is the renderer's job. That is
  true of `layoutTree()` and still is; the renderer's own layout keeps its
  measurements between frames and drops the ones a change can reach, which is
  "Incremental layout" at the end of this file (SIG-771).
- **`insets()` already answers for the axis.** Asking it and then swapping main
  for cross again gave a row container the _vertical_ inset as its main one, so
  a `content-box` child with `padding-left` came out three rows tall.
- **A line's cross size is the largest _clamped_ item on it.** Reading the
  unclamped value made a line too short for an item with a `min-height`, and the
  next line started on top of it.
- **Wrapping counts margins.** A five-wide item with a two-wide margin takes
  seven, and deciding on five put two of them on a ten-wide line.
- **Percentage margins resolve against the width, on both axes**, which is what
  CSS does. Resolving against the main axis made one declaration mean one thing
  at measure time and another at placement.
- **Reversing a direction moves main-start to the other edge**, so the
  justification moves with it: `flex-start` on a `row-reverse` is the right.
  Reversing only the list packed it on the left. `wrap-reverse` does the same to
  the cross axis, for `align-content` and for each item's own alignment.
- **A hidden child still gets a result, and results are matched by index.**
  `result.children[i]` answers for `node.children[i]` with no caveat, which is
  what everything above needs to match a box back to its element. Both halves
  were wrong at different times: hidden children were dropped, and rebuilding the
  list by node identity collapsed two appearances of one node into one entry.
- **A text is re-measured at the width it actually got.** Its height depends on
  its width, and the first measure happens at the whole content box before any
  flexing -- so two texts sharing twenty columns each measured twenty wide and
  one row tall, then got ten each and stayed one row.
- **That re-measure is a row's, and a column measures at the right width to begin
  with.** A row's width is its _main_ axis, so the used width is not known until
  `resolveFlexible()` has run and the basis has to stay the unclamped content
  size for the flex algorithm to do the clamping itself. A column's width is its
  _cross_ axis, which never flexes -- the child's own `max-width` is the whole of
  the answer and `makeItem()` knows it before it measures. Measuring at the
  container's width instead wrapped the text for a width the child never got: a
  `max-width: 6` text in a twenty-wide column measured two rows tall and was then
  placed six wide, where it needs six. Patching it at placement time is not the
  fix and could not be: what would have to change there is the column child's
  _main_ size, which `resolveFlexible()` has already handed out and `cursor` has
  already begun placing from. A declared `width` looks like the broken case and
  is not, because `measureUncached()` reads the child's own `width` back off it
  and measures at that -- which is why the obvious repro comes out right. The
  same width has to reach the intrinsic measure as well, or the fix only moves
  the error: a column asked how tall its child was at the container's width, got
  two, and was drawn two rows around a child six rows tall.
- **And the row's own _measure_ re-measures too, because otherwise the placement
  is right about a height the neighbour was never told.** The entry above closes
  the gap inside a row; this one closes the gap between a row and whatever is
  drawn after it, and it was a known bug for as long as the engine has existed
  (SIG-125). `measureUncached()` offered every child the **whole** content box,
  which is a width only one child can have -- so a description beside a label
  measured two lines in the room it was offered, was placed in the column flexing
  gave it where it needs three, and the block after the row started inside it. All
  three shapes of that were reproduced before anything was written: the next
  sibling painted over the third line, the same thing inside a border, and the
  third line drawn straight through a bottom border where the bordered box's own
  cross size came from this measure.

  So the measure runs the placement's own three functions --
  `wrapIntoLines()`, `resolveFlexible()`, `remeasureLine()`, over items
  `makeItem()` built -- rather than a twin of them. Agreeing with the placement is
  the goal, and the only way to agree by construction is to _be_ the placement's
  arithmetic; a second reading of "how tall is this item at the width it got" is
  exactly what had drifted.

- **One round, and it is the same round the percentage case already takes.** The
  items are flexed against `inner`, this measure's own width, so the answer is
  exact wherever `inner` is settled -- which is every row that is a child of a
  column, since a column's cross axis does not flex, and that is the shape a help
  screen, a diagnostic and a prompt head all are. Where it is not settled, flexing
  a guess produces a height for a width the node may not get, which is the
  overflow `MeasureAt.containing` is already written down as preferring and the one
  CSS gives. Iterating would not close that: the width does not converge, it is
  simply not known yet. The alternative considered and rejected was the ticket's
  other option -- a full flex resolution iterated to a fixed point during the
  measure -- which buys nothing here for the reason just given and costs a second
  definition of when a measure has settled.
- **What the measure changes is the cross size and nothing else.** A row's
  `mainTotal` is still what its children ask for, read _before_ anything flexes --
  because max-content is a question about room the items have not been given, and
  `resolveFlexible()` is about to hand out exactly that. Flexing changes heights, so
  it changes the height a row reports and leaves the width alone, which is also why
  SIG-125 could not regress a width anywhere. What that sum _is_ is the entry below:
  the height was put on the placement's own arithmetic there and the width followed
  in SIG-126, which is the ticket that pass filed rather than took.
- **A nowrap row asks for the sum of its items' max-content contributions, and a
  wrapping one for its longest line.** Two formulas because they answer two
  questions, and the nowrap half was the one still on the per-child loop's sum of
  measured _content_ widths -- which misses a `flex-basis` exactly, since
  `measureUncached()` already reports a declared `width`. So a `flex-basis: 40` box
  measured **zero**, and what that cost is worth stating precisely because the first
  write-up of it was wrong in a way that matters: `flex-shrink` defaults to 1, so the
  common case is not an overflow but the box being **shrunk to the zero its row was
  given** -- content simply not on screen, with no escape for `checkInvariants()` to
  catch and nothing to point at. It takes a `flex-shrink: 0` to get the containment
  violation the old "Known bugs" entry described, and a `min-width` of its own to come
  out right.
- **`maxContentMain()` is not `hypotheticalMain()`, and reaching for the second cost
  a review round.** The obvious fix is to sum the number the wrapping branch already
  sums, and it is wrong: the hypothetical main size is the basis flexing starts
  _from_, which is the right number for deciding who shares a line and the wrong one
  for how wide a row wants to be. A `flex-basis: 0; flex-grow: 1` description has a
  hypothetical size of zero, so summing those reports a row's **min-content** width --
  measured, a label-and-description row came out eleven columns instead of twenty-two,
  its description was then placed in five, and it wrapped to seven rows inside a box
  drawn for three. That is SIG-125's own defect, reintroduced by the fix to its
  sibling, and `should not draw through a border it is inside` is what caught it.
  So the contribution is the item's basis when it cannot grow -- it ends there
  whatever room there is -- and its content's max-content size floored under the basis
  when it can, clamped to the item's own limits either way. The wrapping branch keeps
  `hypotheticalMain()`, because a line has to be measured by the number that packed
  it.
- **A nowrap row's _minimum_ counts `flex-shrink`, and that is what keeps the width
  fix from being half a fix.** `minimumMain()` is `resolveFlexible()`'s floor said as
  a function: an item that cannot shrink is frozen at its hypothetical size, and
  everything else is shrunk towards its own clamped minimum. Summing only the second
  would report a minimum of zero for a `flex-shrink: 0` child, which squeezes the row
  back to nothing and draws that child outside it -- the defect above, arriving through
  the minimum after being fixed in the size. It also replaces the loop's
  `Math.max(automatic, declared)` with the placement's `declared ?? automatic`, which
  is the rule the wrapping branch already kept and the second half of SIG-126: a
  `min-width: 0` on a long word is a declaration the automatic minimum does not get a
  say in, and the row used to report the word's own width, so a parent narrower than
  that placed it at a width its child had said it need not keep.
- **`max-width` is _not_ part of that, and it is asserted so that nobody adds it.**
  It is the obvious third divergence and it is unreachable on the main axis:
  `measureUncached()` lays a child's content out at `clampSize(declared ?? available, min,
  max)`, so a box child's measured width is already a sum taken inside its own limit --
  and where the content cannot shrink that far, a long word, `clampSize()` applies max
  before min so `min` wins, which is CSS. `max-width: 10` around `aa bb cc dd ee ff gg`
  measures 8 and is placed at 8; around a nowrap `supercalifragilistic` it measures 20
  and is placed at 20.
- **Three of `maxContentMain()`'s branches were unpinned when it was first written,
  and a sabotage pass is what said so.** The tests for the reported defect all reach
  the `flexGrow <= 0` path, so every decision on the other one passed with the branch
  removed: dropping the basis floor, dropping the limit clamp, and taking the growable
  branch unconditionally each failed nothing. All three are reachable and each is a
  real wrong layout -- a `flex-grow: 1; flex-basis: 40` box vanishes exactly the way
  the default one did; a growable item under a `max-width: 10` its `min-width: 0` lets
  bind is measured at the twenty its content wants and placed at ten; and offering a
  content size to an item that _cannot_ grow measures a row at twenty and places its
  child at the five its basis says, which is a fifteen-column hole in a row that shrank
  to fit. Each has a test named after what it is for now, and the pattern is the one
  this file keeps rediscovering: the tests written from a bug report cover the path the
  report came in on.
- **What it costs is nothing measurable, and what says so is the fuzzer.** Six
  interleaved rounds of forty iterations, over the same two workloads the entries above
  use: the help screen is **10.38ms against 10.46ms** median and the table **4.61ms
  against 4.69ms**, which is +0.8% and +1.7% with the fastest passes at +0.4% and
  -0.2% -- noise, as it has to be, since one per-item expression replaced another.
  140,000 layouts -- 200 seeds, 100 trees, seven sizes -- run over the same corpus with
  `main`'s engine and with this one: **zero** invariant failures either way, and the
  strict count, which includes the legitimate overflow this file records 41,038 of
  42,000 layouts producing, went from **135,485 to 135,426**. So the change removes 59
  real overflows and creates none, which is the same shape SIG-125's differential had
  and the only number that could carry the argument -- the invariants were already
  clean on `main`.
- **An auto-height column asks for the sum of its items' max-content contributions, which
  is SIG-126 for the other axis (SIG-277).** The per-child loop sums each child's measured
  _content_ height, and `measureUncached()` reports a declared `height` and never a
  `flex-basis` -- so a `flex-basis: 3` child holding one row measured one, and the column
  around it was drawn a row short of the three its child was then placed at. A declared
  `height: 3` measured four around the same child, which is why it went unseen: the same
  size said in the one way the measure reads. It was found by a `Pane`, which is sized by
  `flex-basis` so that it never has to know which axis its parent runs along, and a pane
  in an auto-height column could not grow: the key set its size to three and it stayed
  drawn at two. The column branch is `mainTotal = Σ maxContentMain(item)` plus the gaps, through
  the function the nowrap row already uses (the sum does not depend on `order`, so nothing
  sorts). **The minimum is not touched**, and that is a decision and not an omission:
  the row replaced `minMainTotal` as well, but the column's automatic minimum has been
  under-reported for a `flex-shrink: 0` empty box since the loop was written, and
  correcting it moved two `scrollIntoView` results in `scroll.test.ts` (an outer box of a
  declared height 3 holding 18 rows of unshrinkable children now reports a minimum of 3
  and not 2). That is the right answer and a change to every column's minimum for a
  ticket about a basis, which is the refusal the toolchain's type-check narrowing and the
  `beforeError` bug already record. It is its own ticket, and it was SIG-891 (below).

  What moves is measured against the engine on `main`, laid out over the fuzzer's trees at
  its seven sizes. With neither `flex-basis` nor `max-height` declared, **42,000 layouts
  were identical, box for box**; every difference in 17,500 more with both is one of the
  two. `max-height` is the second because the loop read a column child's height
  unclamped, so a column measured thirteen rows around a box the placement puts at none --
  the disagreement the cross-size entry below is about, in the other axis, and the
  contribution is clamped to the item's limits the way the row's is. The strict count (the
  invariants with overflow _not_ allowed, which the fuzzer's own docblock records as
  legitimately failing on most of the corpus) went from 16,878 to 16,883 over those 17,500:
  six layouts that now report a child escaping its parent's content box and one that no
  longer does. Every one of the six is a column that now measures what its items are placed
  at and so is larger than the room its parent gave it, which it escapes on the cross axis;
  the item carrying the basis has the default `flex-shrink: 1`, so it is not a frozen item
  that causes it. That is overflow as CSS produces it, and the old engine hid it by
  measuring the column short, so that the content was shrunk to nothing to fit.

- **An auto-height column's minimum is the placement's, which is what keeps a capped
  scroll box from taking the screen with it (SIG-891).** The loop that sums a column's
  children read each one's minimum as `max(its content's minimum, its declared
  `min-height`)` -- the old width rule, which the row dropped in SIG-126 -- so two
  things the placement says were not said to the column around it. A child's declared
  `min-height: 0` is a declaration the automatic minimum does not get a say in, and the
  loop kept the content's: a `ScrollBox` with `max-height: 5` and `min-height: 0`
  reported its thirty rows as the least it could be, so the column around it was
  thirty rows tall in a screen of twenty and a `Modal`'s panel ran off the bottom of
  the terminal. And a `flex-shrink: 0` box with nothing in it reported the nothing its
  content is, where the placement freezes it at its size -- the under-report the
  SIG-277 entry above leaves for its own ticket. A column's minimum is now
  `minimumTotal()`, the function a nowrap row's already is, so the three agree by
  being one sum: the item's `declared ?? automatic` clamped to its limits, or its
  hypothetical size where it cannot shrink. The cloud shell's F1 help is the caller
  that asked, and it is a `max-height` and a `min-height: 0` on its scroll box now
  where it counted the help's rows with `renderHelp()`.

  **The content-based minimum is _not_ capped by `max-height`, which the ticket asked
  for and is refused.** CSS caps the automatic minimum at the specified maximum, and
  `min` wins over `max` above is the recorded rule here for exactly that case: a
  `max-height: 1` over a three-row text is held at three, which
  `should not re-clamp a size against an automatic minimum it cannot see` pins, and
  capping it turned that test's three rows into one with the neighbour drawn over the
  other two. Reversing a decision that a test is written around is not a part of a
  ticket about a column's minimum, and `min-height: 0` is the way a box says it may
  shrink -- which is what every caller of a cap wants, and what the ticket's own done
  condition names. `should keep the automatic minimum where the child declared none,
  even under a max-height` pins the decision so that it is one somebody makes.

  **Decided, not only deferred (SIG-896, 2026-12-05): the rule stays.** A declared
  `max-height` does not cap an item's automatic minimum, and `min-height: 0` is how a
  box opts in to shrinking. The reason is the terminal's: CSS lets an item overflow
  its cap, which a browser draws as a box spilling over, while here the cap would
  draw three rows of text in one row with the next item over the other two -- which is
  worse than CSS's overflow. Nothing moved, so there was nothing to measure
  over the fuzzer's trees.

  **`ScrollBox` is a box that reports no minimum whatever its props say, and that is the
  component's own doing.** Its host is an auto column whose row declares
  `min-height: 0` (and, on a horizontal axis, a bar that is an empty box), so the host's
  minimum is nothing with or without one on the host: a
  `max-height` alone caps it in a column, which the cloud shell's help and the modal test
  both pass with `min-height: 0` beside it. It is written there anyway, because it is what
  the ticket names and what reads as the contract for a plain box, and it is not load
  bearing for this component. What is: every `ScrollBox` in an auto-height column changed,
  capped or not, since it can now be squeezed to the room where it overflowed before. And
  its **content wrapper is `flex-shrink: 0` now**. The comment there said one was written
  and deleted for changing nothing, which was true while a column reported its children's
  content as its least: that over-report is what held the wrapper at the content's height.
  A column of boxes that declare `min-height: 0` -- every `Panel`, a scroll box inside the
  box -- reports nothing, and a scroll box over three panels drew each as its two borders, with
  `scrollRange` at zero. Found by review, not by the suite, since no scroll box in the
  repository holds one. `should clip content made of boxes that may shrink` is the guard
  and fails with the declaration gone.

  **What the declaration costs, found by the second review round:** a windowed scroller
  (`ListView`, `DataTable`, `DiffView`, the pager -- a `ScrollBox` in `rows` mode, basis
  zero and grow one) put inside a `ScrollBox`'s `children` is laid out at its full height
  now, where the wrapper used to be squeezed to the viewport and the list took what was
  left: a 5,000-row list under a heading was 25,021 elements and 248ms against 61 and 6ms,
  and the outer box scrolled instead of the list. That is the CSS answer for a scroller
  with no height of its own in a scroll container, nothing in the repository nests one,
  and the fix is the caller's -- a `height` on the inner box. It is recorded here because
  it is a cliff rather than a drawing. Two things the same squeeze exposes are left for
  a ticket each: a horizontal or both-axis `ScrollBox` in an overfull column collapses to
  zero rows and its bar is painted over the sibling below (the overdraw is old, and was
  reached only with `min-height: 0` on the host), and a `Panel` squeezed to zero rows paints
  its title over its neighbour (old for a direct child, reachable through any auto-height
  wrapper now).

  **A wrapping column's measure is told a height, where there is one to tell it
  (SIG-895).** This paragraph used to say that `flex-wrap: wrap` on an auto-height
  column was measured as never wrapping, because a column's main axis is its height
  and the measure was never handed one, so its minimum was the sum and a parent shorter
  than the content squeezed it to that sum and the placement wrapped it into lines the
  measure had not asked for. That was the cause and it is closed. `MeasureAt.height` is
  the containing block's content height where that is settled, and a column that wraps
  breaks its items into lines against it with `wrapIntoLines()`, the function the
  placement breaks them with.

  The rule is a deliberate departure from CSS, and the more useful answer: a browser
  resolves a flex item's main size before its cross size, so a column that wraps is not
  widened to its lines in a row, and its content-based minimum in a column is the
  unwrapped sum, so it overflows where this one wraps. The height a wrapping column
  wraps against is its own where it
  has one -- a declaration, a percentage of a settled parent, `min-height` and
  `max-height` over either -- and otherwise **the room its parent's content box
  offers it**, less its own margins. A box with no height of its own between that
  parent and the column hands the room down (SIG-900, below): it has no height for its
  content to wrap against, and what it was offered is the best there is -- it is
  exactly what the placement gives the column where the row stretches the box.
  `Block.availableHeight` is the box's own height where it declares one, the room
  where it does not, and a placement's content height once the box is placed. Where
  there is no height at all -- `layoutTree()` with none, `measureSubtree()` given none -- the
  column is one line, which is overflow. A column that fits its room as one line keeps
  what it had, the sum and the SIG-891 minimum, **where its basis is declared**, which
  is what holds a `flex-basis: 0` column open; SIG-900 lowers it where the basis is
  its content, and says so below. An out-of-flow column wraps against the room its
  `top` and `bottom` leave in the containing block, which is the block's height less
  each inset it gives, and a declared or stretched height is that height exactly. A
  percentage `height` on it resolves against the block (SIG-900, below).

  With more than one line the measure answers as the row's does, with the axes swapped:
  the height is the longest line, the width is the lines side by side, and the minimum
  is what the least squeezable single item can be squeezed to -- `minimumMain()`, and
  **not** the hypothetical size the row's widest item is read at. A line of one item
  taller than the room is held to the room, no lower than its own floor, since flexing
  takes it back that far; reading it at the size it asked for held a column at the 26
  rows a shrinkable item wanted in a screen of 24, and was the one regression the
  fuzzer's shrinker found in the first version. The row's minimum was left at its widest
  item's hypothetical size for the moment, and SIG-900 took it to the same function.

  **What the review rounds of SIG-895 left open is closed (SIG-900).** There were five:
  a box with no height between a definite parent and the column, a column that fits
  beside a sibling that needs its room, a declared height that then flexes, a wrapping
  row's minimum, and four out-of-flow corners. They are one mechanism and two small
  changes, and the order below is the order they were found in.

  **The room passes through every auto-height box.** `readsHeight()` is transitive: a
  box with no height in cells asks for the room if anything beneath it does, and
  `Block.availableHeight` is the box's own height where it declares one and the room
  where it does not. A box between a definite row and the column is placed at the row's
  height where the row stretches it, which is exactly what the room says, so the box is
  measured around the column's lines rather than around one line of it and the column is
  no longer wider than the box it is in. This reverses one sentence of SIG-895, which
  said an auto-height box was no height for its content to wrap against: it is not a
  height the box _has_, and it is the room the box was _offered_, which is what a
  column directly in the same place already wrapped against. `should be as wide as the
  lines its column wraps into`, `should pass the room through every box in between` and
  `should leave its own margins out of the room` pin it.

  **The width is counted again after the main axis flexes.** `remeasureLine()` was a
  row's and returned at once for a column; it is a column's too. A column's cross size is
  its width, which does not flex, but what an item is as wide as can depend on the
  height flexing gave it -- a column that wraps is as wide as its lines -- so each item
  that holds a wrapping column (`holdsWrappingColumn()`: nothing else in a box's width
  depends on how tall it is placed) is measured again at `item.mainSize`.
  `MeasureAt.placed` says the height is the item's own border box as placed, which a
  declaration it was grown or shrunk past does not outrank, and that closes the declared
  height that flexes: `height: 3` with `flex-grow` in ten rows wrapped against its three
  and was four wide around two lines of one. It reaches a box with a height in cells
  that holds the column one level down, which `readsHeight()` alone does not, because it
  stops at a height in cells -- right for the room a parent offers and wrong for a box
  that flexes past its declaration; so a box that holds a wrapping column reads the room
  too (`should wrap a column in a box whose declared height was squeezed`).

  The measure runs the placement's own functions for the same question where it has a
  room to run them in (`resolveFlexible()` over the items, then the same
  `remeasureLine()`), so a box around a squeezed column is as wide as its lines and a
  row beside it is pushed along rather than drawn over. A column that wraps into several
  lines does it for each line, as the placement does: the first review found the lowered
  minimum below putting a nested column's second line over a neighbour where `main`
  overflowed downward, because the measure took the lines as `makeItem()` had measured
  them. Where a column does not wrap, or fits, one line is simulated. **An item that is
  not asked again keeps the width the loop found for it**, which counts what its content
  overflows it by; only an item that was asked is as wide as it answered, clamped to its
  limits. Taking the clamped width for every item as soon as any one was asked was the
  first spelling, and a box capped at two wide holding six columns of content stopped
  being counted the moment a sibling held a wrapping column, so the row beside it was
  drawn over it (`should still count what a sibling overflows by`). **A skip that looks
  free is not**: leaving out an item whose main size is its basis, which is most of
  them, takes the layout time from +9% to +6% and puts 970 of the fuzzer's layouts the
  wrong way for 57 the right one, because a column placed at the height its own measure
  reported is wrapped again against that height and not against the room.

  **A column's minimum is lowered where its basis is its content.** The second review of
  SIG-895 tried lowering it for every column that fits and reverted it, with the
  column's extra lines drawn where nothing had counted them. With the width counted
  they are counted, so it is lowered here, and only where the column's own
  `flex-basis` is `auto`: flexing takes room back from such a column only when there is
  none to spare, which is a sibling that needs its own. A column of five rows in six
  beside four that cannot give any up is two rows and three lines wide, where it was
  held at five and the sibling drawn past the screen. A declared basis is how a column
  is held at what it said -- a basis of nothing is clamped _up_ to its minimum, and a
  minimum of one row would take a `flex-basis: 0` column with rows to spare down to
  one -- so it keeps the sum. `should hold a column that fits open at its sum` failed
  when this was first written without the condition, and is the reason for it.

  **A wrapping row's minimum is its least squeezable item,** `minimumMain()`, as a
  column's has been since SIG-895 and a nowrap row's since SIG-126. An empty box eight
  wide can be squeezed to nothing, and a row of two of them was held at eight in a row of
  ten beside a sibling that needed six. A word is still held at its own width, which is
  that item's automatic minimum. CSS reads the container's min-content as its widest
  item's contribution, which includes a specified `width`; this reads what the item can
  be squeezed to, as the nowrap row beside it does, and a box that declares a width it
  can give up is the case that differs.

  **Out of flow: the room is the block less what `top` and `bottom` take off.** `top:
  2` in five rows wraps against three. It is a second number beside `height`, which is
  `MeasureAt.room`, because `height` is also what a percentage resolves against and the
  placement resolves it against the block -- where the measure had been reading it
  against the height `top` and `bottom` stretched the box to, so a percentage `max-height`
  measured for more lines than the box was placed in. Where the height is settled before
  the measure (declared, or stretched by both insets, with its limits over either) it is
  passed as `placed` and the percentage is read once. An out-of-flow box's margins come
  off the room too, since SIG-912 made the placement honour them ("Out of flow, paint
  order, and clipping" below). And a stretched box that is not the column passes its
  height down by the transitive rule, so an absolute `top: 0; bottom: 0` row around a
  wrapping column is as wide as its column.

  **What it moved, and what it cost (SIG-900).** Measured against `main` over the same
  trees as the SIG-891 and SIG-895 sweeps: 200 seeds, 100 trees, the seven sizes, 140,000
  layouts. Two counts, because the first review of this change showed that one is not
  enough. The **escape** count is the cells of a box outside its parent's content box
  plus the cells siblings share, which is the count the second review of SIG-895 used;
  it cannot see a box's content past a `position: relative` one, and it charges a box
  that is now honestly as wide as what it holds for the cells it then escapes its own
  parent by, where the old one drew the content outside a smaller box. The **overlap**
  count is the cells any two in-flow leaves share anywhere in the tree -- cousins
  included -- which is what makes a layout unreadable, and it does not care how wide a
  box is. One stage at a time, each against the engine with the stage before it, by
  the escape count:

  | stage                                    | differ in some box | worse | better | cells worse | cells better |
  | ---------------------------------------- | -----------------: | ----: | -----: | ----------: | -----------: |
  | the room passed through boxes, vs `main` |             12,128 | 3,286 |  7,204 |     231,976 |      528,753 |
  | + the width counted after flexing        |             11,362 |   983 |  8,246 |      44,241 |      651,665 |
  | + a column's minimum, basis auto         |              2,196 |   424 |  1,426 |      17,304 |       68,472 |
  | + a wrapping row's minimum               |             23,006 | 1,599 | 19,344 |      44,084 |    1,626,793 |
  | + out of flow, and the review's changes  |              8,783 | 6,241 |    640 |     458,327 |       26,647 |

  The last row is not a regression and is the row to read most carefully. It is the
  out-of-flow change and the review's together, against a stage that had neither, and by
  the overlap count it is level to slightly better (633 better, 597 worse). What the
  escape count charges it for is what the first row is charged for: boxes made as wide
  as their content, so that the overflow moves up a level and gets bigger. Against
  `main` the whole of it is **35,627 layouts differ, 27,313 better and 4,618 worse** by
  the escape count (5.9 to 1, and 10 to 1 by cells: 2,330,172 against 223,774), and
  **3,658 better and 3,667 worse** by the overlap count (33,175 cells against 28,828) --
  so by the measure of what content lands on content it is a net gain of about four
  thousand cells in a corpus of 140,000 layouts and a wash by count. The invariants with
  overflow allowed hold on all 140,000, 0 failures before and after; the strict count,
  overflow not allowed, went from 135,400 to 135,377. That is what to expect of a change
  that makes measures agree with placements: it moves cells from content drawn outside
  a box into a box that holds it, and the two counts pull apart over whether that is
  better.

  Three things in the table are worth reading rather than summing. The first row is the
  weakest, 2.2 to 1, and the second is what repairs it: counting the width again
  after flexing takes the cells worse from 231,976 to 44,241, so the two are one change
  and ship as one. The third row is the minimum of a column that fits, which the second
  review of SIG-895 tried alone and reverted at 428 worse for 1,438 better: here it is
  424 for 1,426, the same ratio, and it ships anyway because the reason it was reverted
  is gone and the ratio never was it -- the worse ones were lines drawn where nothing
  had counted them, and the width is counted. What is left of its worse ones, read, is a
  column squeezed to its least where something else in the same column already
  overflows and no squeeze could fit it: `min-height: 8` beside a two-row column in six
  rows is eight rows tall either way, and the column is one row with two lines where
  it was two. That is the price of a minimum that does not know what its siblings will
  ask for. And the fourth row is the bulk of what moved, because the fuzzer builds
  wrapping rows of fixed boxes, which is what a row of cards is. The per-line flexing
  the first review asked for is 117 better and 19 worse by the escape count and 13 better
  and 26 worse by the overlap count, 164 layouts in all; the overlap-worse ones are no
  worse than `main`.

  The worse ones were sampled, shrunk and read at every stage. They are a box that is now
  honestly as wide as what it holds and so escapes a parent that was too narrow for it;
  a percentage width in a box whose width is not settled, which has always been `auto`
  while measured and a share once placed; and an out-of-flow box that now wraps against
  the room it was offered where it was one line of the height its content grew to. The
  examples are the other check, and the first version of it could not have failed for a
  wrapping column, because four of the five had none: `dashboard`, `settings`,
  `cloud-shell` and `log-browser` were drawn at eight sizes from 120x40 to 30x6, with the
  keys that open their other screens, and `system-monitor`, which has the only wrapping
  column (`.cores`), at 2, 8, 16, 32 and 64 cores and nine sizes from 160x50 to 30x6,
  on `main` and on this, and every frame is the same. The recordings and the pinned
  demos are unchanged.

  Layout time, six interleaved rounds and the fastest of each: **+5% over the fuzzer's
  trees** (2.9s to 3.05s over 24,000 layouts), +3% to +6% on a 200-row screen of rows
  with a description that wraps, and +4% on a sixty-item wrapping column beside a
  sidebar. SIG-895 had cost 5% to 6% on the fuzzer. It grows with how deep the wrapping
  columns are nested, which the fuzzer, at depth three, does not reach: a chain of nested
  columns with a fixed sibling at each level over a forty-item wrapping column was 0.8ms
  at eight levels, 1.1ms at twelve and 1.9ms at twenty against 0.3ms on `main`, which is
  linear and not exponential, and a bare chain without the siblings is flat. The warm
  depth limit of a chain of single-child boxes is unchanged within twenty levels.

  Pinned by twenty tests under `what a wrapping column left open (SIG-900)`, fourteen of
  which fail on `main`, and two edited in the SIG-895 block above them, which are the
  box that was two wide around four and the one inset; each fails under a sabotage of the
  line it is there for, and the other six guard what stays -- a box with a height of its
  own, a declared basis, a column with room to spare, a word held at its own width, the
  second line of a column that wraps, which the lowered minimum would otherwise draw over
  a neighbour, and the overflow of a sibling. Sabotaged: the transitive `readsHeight()`
  and its reach through a box with a height in cells, the column `remeasureLine()`, the
  strip in `measure()`, the minimum and its basis condition, `placed`, the measure's
  flexing, each line's flexing, the width kept for an item not asked again, the wrapping
  row's minimum, the out-of-flow room, margins and settled height, and the cache's
  `placed` key. The cache's `room` key had no test that failed without it, because one
  node was measured with one room in a pass; SIG-914 asks a node twice, with and without
  one, and its tests fail without the key.

  **What is still open, and is a limit rather than a case.** SIG-914 took the first half of
  this one away -- see the entry below. A box that can be squeezed among siblings that can
  be too is still offered the whole of its parent's content height less what they cannot
  give up, so it wraps its column against more than it will get, and the placement then
  wraps it again at the height it was given. That is the circularity CSS has, and the
  width counted after flexing is what keeps it from being drawn wrong rather than from
  being measured a little wrong. The measure flexes a column that does
  not wrap as one line. A box that is not stretched in a row is measured against the
  row's height and placed at its content's, so a column holding a squeezed box can be
  measured wider than the row then places it (blank width, and it was two wide on `main`).
  A column squeezed below its sum where nothing could fit it is the price of the minimum
  above. The lowered minimum used to reach a row that does not stretch its child as well,
  which is closed (SIG-911, next).

  **A row's minimum counts a child it does not stretch at the size it is placed at
  (SIG-911).** The row's height is a question about its children's heights, and its
  _minimum_ took each one's `minCrossSize`, how short that child can be made. A child
  the line stretches is placed at the line's height, so it can be made that short. A child
  it does not is placed at the cross size its content gave it whatever the line is
  squeezed to: `align-items` (or `align-self`) other than `stretch`, or a cross size
  declared in cells. A percentage is the exception, and was found by the first review: it
  is read against the line's final height, so it follows the line down, while the measure
  only ever sees it as `auto` -- holding the row at what it measured as pushed the box
  after it off the screen for nothing, so `heldAtOwnCross()` leaves it out. SIG-900's lowered column minimum made the gap wide, because a column of three
  one-row boxes is three rows tall and has no automatic minimum at all, so a row of
  `align-items: flex-start` around one reported zero, a parent could squeeze the row to
  it, and the child was drawn its three rows over the box after it (`main` held the child
  at its sum, so the row never was). `stretchesCross()` is the placement's own question
  -- stretched by alignment and with no cross size declared -- asked in one place, and a
  line's minimum is now the child's minimum where it stretches and its size where it does
  not (`heldAtOwnCross()`), so the two cannot disagree about which it is. It is a
  row's rule only: a column's cross size is its width, which a child derives from the room
  it was offered, so it adapts where a row's height does not.

  **It is judged by the shared measure (SIG-910), and the measure and the escape count
  disagree about it.** SIG-900 tried the first half of this and recorded 13,994 of the
  fuzzer's layouts worse and 1,556 better by the escape count, which is the count that
  charges a row for being as tall as the child it holds -- exactly what this does -- so it
  was not taken. By collisions, against `main` (`8c260977`) over the same 140,000 layouts:
  **4,879 differ, 3,082 better (29,075 cells fewer) and 1,797 worse (15,113 cells more),
  456,458 collisions to 442,496 (a net of 13,962 cells, 3.1%)**, 1.7 to 1 by layout and
  1.9 to 1 by cell. The leaf cells rose 23,315,991 to 23,676,408 (1.5%) and not fell, so
  it is not fewer collisions bought with less to draw: the taller rows are drawn. Against
  the engine before SIG-900 (`e0cbbd5b`) it is 5,556 better and 4,123 worse, a net of
  17,643 cells, so SIG-900 and this together are a net gain by this
  measure, which the escape count's reading of SIG-900 alone was not. The layout time over the sweep was
  +1.0% (+4.4% and -1.1% on two other runs of the change: it is noise).

  It is two halves, and each was measured alone. Alignment alone (the first half) is
  2,542 differ, 1,688 better (15,175 cells) and 854 worse (6,736), a net of 8,439;
  adding the declared cross size is the rest, and ships because it is the same sentence:
  `height: 8` is placed at eight rows however short the row is made, and the fuzzer's
  smallest repro of a row drawn over its neighbour is that and nothing else
  (`text('x', { height: '8' })` in a row, beside a bordered box in a column of nothing).
  It reverses one assumption: a child with a declared height no longer lets a parent
  squeeze its row below that height, so the parent overflows where it drew over. One
  SIG-126 test had it as its fixture and was rebuilt to ask the same question of a child
  that does stretch (`should keep a one-line wrapping row squeezable`). The worse layouts
  were sampled and shrunk with `--show`: each already overflowed on `main`, a row held
  under its child by a `max-height` or a column with nothing to give, and the overflow now
  falls across a different neighbour. Where the room is short and the row is now as tall as its child,
  the box after it is pushed past the screen instead of being drawn over -- which is
  overflow, as CSS has it, and is the difference between a box that is not there and a
  box that is on top of another.

  The examples are the other check: every example's test suite was run with the layout
  traced, a hash of each `layoutTree()` result, on `main` and on this. Eight are
  identical hash for hash (`dashboard`, `disk-usage`, `editor`, `git-client`, `hello`,
  `log-browser`, `settings`, `system-monitor`), and `chat`, `cloud-shell`,
  `file-manager` and `ts-repl` differ by as much between two runs of `main` as between
  `main` and this (a typewriter and a clock, and one frame more or less). The recordings
  test passes without a recording changed.

  **A row's own `max-height` does not cap it under such a child**, which the first review
  found and is the SIG-896 rule again: the automatic minimum is not capped by `max-height`
  and `min` wins, so a row of `max-height: 1` around three rows it will not squeeze is
  three tall, where on `main` it was one and the child was drawn out of it over the next
  box. `min-height: 0` on the row is how it opts in to being squeezed, as it is for any
  box. A multi-line wrapping row of stretched children was written down here as not
  squeezable below its lines, which was the placement's rule and was not what the measure
  reported: SIG-944, next.

  Pinned by `test/layout/row-minimum.test.ts`: three alignments, `align-self`, a declared
  height, a wrapping row's lines, the row's `max-height`, and the two children that are
  still squeezed: one the row stretches and one whose height is a percentage.
  Sabotaged four ways: the row's minimum always the child's squeeze fails seven of the
  nine, dropping the declared half fails the one for a declared height, dropping the
  alignment half fails six, and dropping the percentage exception fails the
  one for a percentage.

  **A row of several lines cannot be squeezed below them, and its minimum says so
  (SIG-944).** The sentence above was true of the placement and false of the measure,
  which is what the ticket was. A line of a wrapping row is as tall as its tallest item
  (`outerCross()`) -- and only a row that holds **one** line hands it the whole cross
  space, which is what squeezes a stretched item; several are handed their own heights
  and what is left over, never less (`layoutChildren()`'s `free` is clamped at zero).
  The minimum summed, per line, how short its stretched items could be made, which is a
  squeeze the placement never makes: two lines of a column of three one-row boxes were
  placed six tall and reported a minimum of zero, so a parent squeezed the row to a row
  or two and both lines were drawn out of it, over whatever followed. Several lines now
  report the sum of their heights, gaps included, as their minimum (`crossMin` in
  `measureUncached()`, through `largestMinCross()` and `heldAtOwnCross()`'s `severalLines`).
  A percentage cross size is still the exception it is on one line: it follows the row
  down, and holding the row at what it measured as would push what follows off the
  screen for nothing (review round 1 found it, and `should still be squeezed around
  lines whose height is a percentage` pins it). A row's own `max-height` or percentage
  `height` does not cap the lines, as SIG-896 and the entry above have it; its own cell
  `height` does, as it always did.

  **A row measured narrower than it is placed counted lines it did not use, and a column
  that does not stretch it now measures it at the width it is placed at (SIG-961,
  SIG-970).** The lines the measure counts are the ones the row packs into at the width it
  was offered, and a row later placed wider can pack onto fewer. Review round 1 of
  SIG-944 reproduced that at 4x3, and it is the old limit of measuring a row at a width it
  may not get (`MeasureAt.containing`). SIG-961 took it apart, recorded it as a limit and
  left the fix, which SIG-970 made:

  - **Where it happens.** A row is measured at the room its container offers, and is
    placed at that room only where the container stretches it. One that is not stretched
    -- `align-items` or `align-self` other than `stretch` in a column, an out-of-flow box
    -- is placed at the width it reported, which is its longest line and so can be wider
    than the room when one item is: three rigid boxes three, two and five wide in a column
    four wide are three lines at four, and are placed at five, where the three and the two
    share a line. A row that is stretched, and every row in a row parent, is measured
    again at the width it is placed at (`remeasureLine()`), and agrees -- except a stretched
    child of a column with **several lines**, which is placed at its line's width and not
    the container's, and which `remeasureLine()`'s column branch does not reach: a
    `flex-wrap: wrap` column four wide holding the three, two and five row beside a box
    nine wide places the row nine wide on two lines of the three it reserved. The same on
    `main`, and left open here; review round 1 of SIG-970 found it.
  - **Why the measure could not just count at the wider width.** It does not know
    whether the row will be stretched, and counting at the wider width is right for the
    one and is the original SIG-944 defect for the other (a minimum below the lines it is
    placed in, drawn over what follows). So the answer has to come from whoever knows,
    which is the container: `makeItems()` is handed its `align-items` and `makeItem()`
    asks `stretchedBy()`, the placement's own question, so the two cannot disagree about
    which children it is.
  - **What closes it.** A column's child that is not stretched, declares no width, and
    reported a width wider than the room is measured a second time with that width as
    its room (`widerLayout()`), and so is an out-of-flow box that sizes itself to its
    content in `layoutOutOfFlow()`. The second answer is kept **only where it reports
    the same width again**. A width that answers to the room -- a percentage of it, a
    `min-width: 100%` below it -- comes back wider the wider the room, so there is no
    width such a box is placed at that it was also measured at, and the first measure
    stands: the answer it always had, and never a wider box than `main` placed. Found by
    the fuzzer, whose first version took the second answer unconditionally and drew a
    box nineteen wide twenty-six. A declared width is skipped, because the measure
    already laid the content out at it, and a node with nothing in it, which is as tall
    at any width.
  - **What it costs.** One more measure of the whole subtree, for each child of a column
    that does not stretch and overflows it, and nothing for any other: a column that
    stretches, which is the default, took none. Against the base (`4c0c7596`, #915 with
    #905), 200 rows each a wrapping row of thirteen rigid items with one sixty wide in a
    column that does not stretch were **2% to 12% slower** over five runs (the fastest of fifteen
    interleaved rounds of ten layouts, median 5.6%, about 9ms a layout); the
    same rows in a stretching column were 0.3% and the same rows with nothing overflowing
    -0.1%, both noise. The fuzzer's trees overflow far more than an app does and read
    **+5% to +8%** over nine runs, where the same checkout against itself reads -2% to +3%. A frame of the
    stress and monitor workloads allocates **+26 KB and +8 KB**, under the 60 KB
    threshold `stress-allocation.mjs` calls a change.
  - **What it moved.** Over the same 140,000 layouts by the shared measure: **558 differ,
    317 better (2,793 cells fewer) and 241 worse (1,998 more), collisions 436,857 to
    436,062 (a net of 795 cells)**, 1.3 to 1 by layout and 1.4 to 1 by cell, and the leaf
    cells fell by 24,435 (0.1%): rows that reserved a line they did not use are shorter,
    not drawn less. The worse layouts shrunk with `--show` are a box wider than its column
    that is now as tall as it is placed -- a nowrap text beside a spacer with a `10%`
    margin, which is two rows at the width it is placed at and one at the two it was
    measured at -- so a box that already overflowed sideways over its neighbour does so
    on one more row. That is the measure agreeing with the placement, and the overflow it
    shows was there; the rest are widths of zero.

  Pinned by `the lines a wrapping row counts are the ones at the width it is placed at
  (SIG-961, SIG-970)` in `test/layout/row-minimum.test.ts`: three alignments, the row's
  own `align-self` both ways, an out-of-flow box with one inset and with two, a declared
  width (a guard, which also passes on `main`), the height the column around it reports,
  and a width a wider room only widens. Sabotaged five ways: dropping the stretch
  condition fails the two that stretch, the out-of-flow measure fails its own test,
  dropping `stretchedWidth` from its condition fails the two-inset one, dropping the
  column's fails five, and taking the second answer whatever it reports fails the one for
  a width a wider room only widens.

  **CSS's answer is the same for the multi-line half, and not for the one-line half,
  which stays.** A flex container with `flex-wrap: wrap` sizes each line by its items'
  hypothetical cross sizes and only a _single-line_ container -- one that does not
  wrap, and has a definite cross size -- sets its line to the container's inner cross
  size, so a browser
  never squeezes the lines of a wrapping row, and as a flex item its automatic minimum is
  its content height, which is the sum of its lines. That is what several lines do here
  now. It is read from the specification (CSS Flexbox 9.4, step 8 for
  both halves: step 7 is each item's hypothetical cross size, and step 9 is what
  `align-content: stretch` grows a line by) and not measured in a browser, which nothing in
  this repository runs. What CSS would also do is
  refuse to squeeze a wrapping row that packed onto one line, since `wrap` is not
  `nowrap`; sigil squeezes it (`should keep a one-line wrapping row squeezable`, and the
  placement's `lines.length === 1`), which is older than this and is left, because a
  paragraph of one-word items that happens to fit one line is a row a parent should be
  able to shorten, and `min-height: 0` is the opt-in for several lines as it is for any
  box.

  **A one-line wrapping row stays squeezable, and it was measured rather than assumed
  (SIG-960).** The ticket asked whether to follow CSS, which never squeezes a `wrap`
  row. The reason for the divergence is not that CSS is wrong; it is that the measure
  follows the placement, and the placement of a row that holds one line **does** hand it
  the whole cross space, which is what squeezes a stretched item. Holding the row at its
  height while the placement squeezes it would be this entry's defect run the other way
  -- a minimum that promises what the placement does not do -- and a terminal has no
  scroll to take the difference, so squeezing is the better degradation where the
  screen is short. The change was tried: holding every wrapping row, whatever its line
  count (the one argument of `largestMinCross()`), moved **33 of 140,000** layouts
  against the same checkout without it, 8 better (225 cells fewer) and 25 worse (87
  cells more), a net of 138 cells. That is the corpus saying it hardly occurs, and the
  repository agrees: with the change in, the whole layout directory, the markdown tests
  and `recordings.test.ts` pass and no recording is touched, and the only two
  assertions that fail are the two that pin the answer below. The wrapping rows the
  repository does declare (the markdown viewer's inline pieces, `row()` in
  `src/element`) hold items one row tall, which a squeeze has nothing to take from. So
  there was nothing to gain and one rule to give up. Pinned, as it was, by `should
  keep a one-line wrapping row squeezable` and `should still be squeezed where it holds
  one line`.

  **What it moved (SIG-944).** Against `main` (`adcf2542`) over the same 140,000 layouts
  by the shared measure: **140 differ, 112 better (947 cells fewer) and 28 worse (177
  more), collisions 442,594 to 441,824 (a net of 770 cells)**, 4.0 to 1 by layout and
  5.4 to 1 by cell, with the percentage exception above. Without it (the first version)
  it was 191, 154 better and 37 worse, a net of 1,107, which is more gain bought by
  holding a percentage open and is the part review round 1 found off the screen. The
  leaf cells rose by 5,368 (0.02%), so it is not bought with less to draw. The layout time
  was +0.1% over the sweep, where the same checkout against itself reads +1.5% (the
  second engine takes the later turn): noise. The worse layouts were shrunk with
  `--show`, and the ones sampled are a row whose lines are tall held at them on a screen
  of a few cells, where what follows is pushed past the screen -- the overflow the entry
  above prefers to a box drawn over another. Pinned by
  `a wrapping row of stretched children (SIG-944)` in `test/layout/row-minimum.test.ts`.

  **A wrapping column has the same defect, and not the same fix (SIG-959).** The
  column's minimum width summed each line's `outerMinCross` the way the row's minimum
  height did, and a column of several lines is placed the way a row of them is: each line
  as wide as its widest item, side by side, with nothing squeezing a line to the room
  the column was given. So a column of two strips of three one-column boxes, a column
  wide, reported a minimum width of **zero** and was placed six wide; a parent that
  squeezed it to three drew the second line over the box beside it (3 cells, and none
  once held). The same hold applies, and a percentage width is still left to follow the
  column down.

  **What is held is not what it was measured at, and that is the difference from the
  row.** The first version held each item at `outerCross()`, the width it measured at,
  and the sweep said no: **2,588 differ, 1,559 better and 1,029 worse**, 1.5 to 1,
  against SIG-944's 4 to 1. A row's heights do not answer to the room a row is offered
  and a column's widths do, since a text wraps to it, so holding a text at the width it
  was measured at refuses a squeeze it takes by wrapping: a column of `a 漢字` held at
  its unwrapped six where its longest word is four. The variant that took the larger of
  that and the old minimum (`outerMinCross`) per line was no better (1.8 to 1, 783 worse;
  its net by cell, 5,894, was larger than what shipped, 4,941, which the ratio by layout
  is why it was not kept for). What is held now is the width the
  item takes **at the room it has least of**, which is its own minimum
  (`narrowestLine()`): a text is as wide as its longest word there and is not held, and
  a strip of boxes that cannot shrink across is as wide as it was and is. It is one
  more `measure()` per held item, cached.

  **What it moved (SIG-959).** Against the base (`06b22056`, #903's head) over the
  same 140,000 layouts by the shared measure: **1,383 differ, 935 better (7,433 cells
  fewer) and 448 worse (2,492 more), collisions 441,824 to 436,883 (net 4,941 cells)**,
  2.1 to 1 by layout and 3.0 to 1 by cell. The leaf cells rose by 107,766 (0.46%), so
  it is not bought with less to draw. The layout time was **+4 to 5%** over the sweep,
  against +0.1% for the version that held at `outerCross()`, repeated on 42,000
  layouts for +3.8% and +4.5%: the corpus is dense in wrapping columns, which an app
  is not, and it is the price of the extra measure. The worse layouts shrunk with
  `--show` are mostly overflows, where the column is held at lines that do not fit and
  what follows is pushed out -- the overflow this entry prefers to a box drawn over
  another, and the same residue SIG-944 recorded. They are not only on tiny screens:
  105 of the 448 are at 40x12 and 80x24, and one shrunk case there is a clipping box
  made wider, which shows more of an overlap that was already there, so a tally goes up
  with nothing placed differently. Why the ratio is lower than the row's was not isolated;
  the limit below is one candidate, and SIG-972 (after SIG-973) is the account of it.

  **The limit: a text is measured at its minimum and placed at the room, until SIG-971
  gave each line a share.** `narrowestLine()`
  asks an item for its width at the least room it has, and the placement
  (`makeItem()`) measured every item at the column's whole inner width, so two texts that
  wrap to the room were each three wide where the minimum counted a line of two words
  as one: `a b cc` twice, in a column of height one beside a three-wide box in a row seven
  wide, has `minWidth` 4 and was placed four wide with its lines three and three, two
  cells drawn over the box. It was the same on the base, so this entry did not cause it;
  it is `MeasureAt.containing`'s limit again, for anything whose width answers to the
  room, and the next entry closes it. Pinned by `a wrapping column of stretched
  children (SIG-959)` in `test/layout/row-minimum.test.ts`, sabotaged by holding at
  `outerCross()` (fails the text) and by restoring `outerMinCross` (fails three), and
  holding a percentage too (`heldAtOwnCross()` as `true`) fails the percentage test.

  **The lines of a wrapping column are each given a share of the width, so a text wraps to
  the width it was counted at (SIG-971).** `shareCross()` runs in `layoutChildren()` for a
  column of several lines, after every line has its width and before they are placed. Where
  the lines and the gaps between them are wider than the content box, what is over is taken
  back from the lines in proportion to what each can give up -- its width less
  `narrowestLine()`, the function the minimum counts it with, so the two cannot disagree
  about a line -- and never below that, through `distributeCells()`. A line that cannot
  give any is left alone and the column overflows, as it did. Every item wider than its
  line's new share is measured again at it (`a b cc` twice, in the room of four, is two
  wide and two wide, where it was three and three), and a text that is taller for being
  narrower is as tall as it now is: its box is no shorter than the rows it needs, and no
  taller than its own `max-height`, where flexing had not already given it them (a grown
  text or a basis can hold them, and adding the difference on top of that was the first
  version's defect, which the first review found). That is the
  choice the sweep disagrees with and is recorded as one below. Three things keep it from
  being worse than what it replaces. A declared width, a percentage included, is a floor
  for its line: the minimum leaves a percentage to follow the column down and here the
  column is not going down, so squeezing the line under a `width: 100%` item drew the
  next line over it (the fuzzer found it in the first version, and no longer does
  with the rule below in, so the unit test is what pins it). An item that comes
  out wider at the narrower room keeps the width it had, because a width is not always
  smaller for being offered less, and the line is as wide as its widest item afterwards.
  And nothing happens where the lines fit, which is nearly every column: the cost is a
  sum over the lines' widths.

  **What it moved (SIG-971).** Against the base (`4c0c7596`) over the same 140,000
  layouts by the shared measure: **2,758 differ, 1,634 better (14,301 cells fewer) and
  1,124 worse (7,170 more), collisions 436,857 to 429,726 (net 7,131 cells)**, 1.5 to 1
  by layout and 2.0 to 1 by cell. The leaf cells fell by 346,250 (1.5%), which is what
  narrower lines are, not content lost. The layout time was +3.1% over the sweep (+1.8% in the first version), which
  is noise by the entry above's own reading of the corpus, and the allocation check
  (`stress-allocation.mjs`, node 26.14.0, 21 rounds) said no change beyond 40 KB for the
  stress workload (+60 KB median, 16 of 21 rounds on its side: under the 19 needed, and
  the same script read +45 KB with the new function returning on its first line) and for
  the monitor (+1 KB).

  **The growing of a text's box is the decision to overrule, and it is where the worse
  layouts come from.** Without it (the box keeps the height it had and the rows past the
  bottom are lost) the same sweep over 35,000 layouts was 435 better and 195 worse, 2.2
  to 1, against 393 and 285, 1.4 to 1, with it. It is kept because the rule this file
  gives for `placeLine()` is that content that measures cannot be crushed below the height
  it wrapped to, and a plain column does the same -- its text overflows downwards when a
  parent squeezes the column. What it costs is the overflow past a wrapping column's bottom,
  which is drawn over what follows it. The lines are still the ones packed at the room
  the column was given, so a text that grew can leave a line taller than the room: that is
  `MeasureAt.containing`'s limit and SIG-961's, and stays.

  **The measure counts those rows too (SIG-975).** The placement gave a text that wraps
  narrower at its share the rows it needs and the measure reported the column's height at
  the room it was offered, so the parent sized the column for fewer rows than were drawn
  and the text overflowed downward over what followed. The wrapped-column branch of
  `measureUncached()` now runs `shareCross()` itself, over the lines it has just flexed
  and measured, at the room it was offered (`inner`): the same function, so the two cannot come to
  disagree about a share, and it shares as though the room were definite whether or not
  the measure's `settled` says so, which no test or fuzz layout tells apart (a
  `definite` parameter was tried and removed for that reason). What a line asks for is its `asked` plus what its
  items' main sizes grew by, held to the room and no lower than its floor, as it was --
  so a line that was already squeezed to the room gains nothing, which is the limit above
  and not a new one. The **width** it reports is the sum before the share, because that is
  what the column asks for and the parent decides what it is given: the share narrows
  lines in a measure only to count the rows. The cost is one array of sizes and one of
  what flexing gave, per measured wrapping column of several lines, and a box for the
  content on every such column; the allocation check read +38 KB for the stress
  workload (17 of 21 rounds, under the 19 needed) and -5 KB for the monitor, and the
  corpus sweep changed the collisions of 4 of 140,000 layouts (2 better by 26 cells, 2
  worse by 6; more change in what they draw), so the fuzzer hardly reaches it and the
  test is the evidence. So is the hold to the room, which only the fuzzer saw until
  SIG-979: `measureSubtree(node, width, height)` takes the height of the room as a third,
  optional argument, which is what `MeasureAt.height` is and what `layoutTree()` hands
  the root, so a test measures a wrapping column against a room with no parent's own
  `max-height` in front of the clamp. Left out it is `undefined`, as it always was.
  `a wrapping column holds each line to the room it was offered (SIG-979)` in
  `test/layout/row-minimum.test.ts` is a text that gains rows beside two boxes, whose line
  asks five in a room of five, gains a row at its share and reports six without the hold,
  and it is the only
  hand-written test that fails with the hold taken off the **grown** total
  (`Math.min(asked, room) + grown`). Taking the `Math.min` off altogether also fails
  `should be squeezable to its tallest item, where a single item can shrink to the room` in
  `test/layout/layout.test.ts`, which pins the hold on what a line asks for, and has done
  since SIG-895 (as does the new test of a room smaller than the lines): that half was
  never fuzzer-only.

  **That height is also what a percentage `height` on the measured node is a share of
  (SIG-980).** `layoutTree()` resolves the root's own `height: 50%` against the height it is
  given, and the measure read it as `auto` -- 2 from `measureSubtree()` where `layoutTree()` placed
  5 -- because a node's own percentage is its parent's to resolve, and every child reports its
  content while `makeItem()` reads the declaration. The root of `measureSubtree()` has no
  parent and the height it was given is its block, so `roomHeight()` resolves it there, after
  the measure and for the root alone: a node beneath it is measured as it always was, which is
  also why no caller of the old two arguments can move. It reports the declaration as a
  height in cells is reported (border-box, `content-box` adding its insets, rounded the way
  `resolveLength()` rounds), with `minHeight` at `min(content, declared)`; the limits stay the
  parent's, so a `max-height` does not clamp it. The content had already wrapped against the
  share -- `wrapHeight` read it for SIG-895 -- so the number beside it was the only half
  missing. `a percentage height on the measured node resolves against the room (SIG-980)` in
  `test/layout/row-minimum.test.ts` holds it against `layoutTree()` on the same node and room.

  One limit stays and is not fixed here (the **minimum** height, `minMainTotal`, is SIG-978's,
  below). The share is taken at the room the
  measure was offered, so a parent that places the column at a different width than it
  offered has a measure for another share. The common case was a column parent that does
  not stretch it (`align-items: flex-start` or `center`): the measure reports the width
  before the share and the height after it, and the column is placed at its wide width
  where the lines fit and no text wraps, so it was **a row taller than its content** -- a
  blank row that held the space and drew over nothing. That is closed, by SIG-970 rather
  than here: `widerLayout()` measures a child that a column does not stretch again at the
  width it reported, and takes that answer where it reports the same width there, which
  this column does -- so the share is taken at the width it is placed at. The two landed
  separately and each was green alone; together they failed the test that pinned the
  limit, which is `should be as tall as its content where the column is not stretched to
  the room it measured at (SIG-988)` now. Making `widerLayout()` keep its first measure
  brings the blank row back. A row parent is not affected, since it asks the column again
  at the width it places it at. Pinned by `a wrapping column is as tall as
  the rows its texts gain at their share (SIG-975)` in `test/layout/row-minimum.test.ts`,
  of whose tests only the first fails with the measure as it was.

  **SIG-977 and SIG-970 were the same fix, and SIG-970's is the one kept.** SIG-977 measured
  a column's child that the column does not stretch again at the width it asked for, where a
  wrapping column is beneath it, and took the second answer as it came. SIG-970 landed first
  with the same second measure as `widerLayout()`, for every such child and with a guard that
  keeps the first answer where the second reports another width. Merging the two left one, and
  it is `widerLayout()`: two second measures in `makeItem()` would be two answers to one
  question. SIG-977's measurements of the guard (worse over the corpus, net 90 to 108 cells more
  colliding) were taken against a base without SIG-970 and were not repeated; with the guard
  taken out on today's `main` the sweep is a wash (1,929 differ, net 49 fewer). What SIG-977
  leaves is its tests, `and is not stretched by its parent (SIG-977)`, which pin
  `widerLayout()` for three alignments, an `align-self` of its own, an `align-self: stretch`
  against its parent and a box between the two -- and the case it pinned as a limit, a text
  wider at the wider room letting a third item onto a line, is the case the guard exists for:
  the first answer is kept and nothing collides (`should keep the first measure where the
  second packs the lines another way`).

  **The column is asked again where the placement settles it, which is what keeps the lines
  counted the lines drawn (SIG-982).** The limit above was not the second measure being wrong.
  `makeItem()` measures at the height the item was offered, and the parent then flexes it to
  another (a sibling that cannot shrink takes a row): `remeasureLine()` asks the column again
  at that height, **as placed**, and at the room, not at the wider width the first answer
  asked for. So the column was placed at what that said, the lines inside it were packed at
  that width, and the width of the second measure -- twelve where the first said ten -- was
  one the placement never took. `remeasureLine()` now takes the same second measure as
  `makeItem()`, at the width its own answer asks for and the height it has, under the same
  gate: a column the parent does not stretch, where that width is wider than the room and the
  item declares none. The `align-items` it needs reaches it as an argument from the five
  callers, which each have the container's style to hand.

  **It is taken only where the width it answers is one it answers again at.** One round is
  not a fixed point, and the first version of this took the second answer as it came: in a
  room two wide the pinned tree answers twelve, then twenty, then thirty-two, so there are no
  lines to count at the wider width and placing it at twelve drew its texts over the box
  beside them, where the lines it had drew over nothing. A review found it, and a box between
  the column and its parent at 12 by 9, which had the same cause. So the column is measured
  at the width the second measure answered and the answer is kept only if it is that width
  again -- a third measure, and only for an unstretched column wider than its room. The
  corpus says what it costs: 636 of 140,000 layouts differ with the second answer as it came
  (371 better, 265 worse, net 774 cells fewer colliding), and 144 with the guard (91 better, 53
  worse, net 371 fewer), so the guard gives up half the gain and the ratio of layouts better
  to worse goes from 1.4 to 1.7. What it gives up is where a column's width keeps moving with
  the room, which is no width the placement can lay it out at and count. `makeItem()`'s own
  second measure is SIG-970's `widerLayout()` since the merge with `main`, and that one is
  guarded too (above).

  **Since the merge with SIG-970 the rule is pinned by trees where the first answer is not what
  the placement lays out, and each of its four parts has a sabotage that fails a test.** For a
  while after that merge no test pinned it: `widerLayout()` keeps the first answer for the
  tree this section began with (seven rows, ten wide), so the column is placed at the lines it
  was first measured in whether or not `remeasureLine()` asks again, and taking the second
  measure out failed none of the layout tests. The trees that tell the two apart are the ones
  where the room the column is first measured in is not the room it is placed in: a column of
  two texts and a box of three, in a room four wide, is answered eleven wide with its texts
  eight wide and three rows each, the second one row past the column and over the box that
  follows it, and the second measure answers thirteen with the texts ten wide and two rows.
  They were found by sweeping that family (the texts, the boxes between them, the alignment,
  the size of what follows, the room) against a build with the rule out: 77,513 of its
  1,548,288 combinations differ, every one of them better with the rule, so it is a common
  shape and the corpus, which draws it rarely, understates it. Pinned by `should count the
  lines at the width the column is placed at, not the one it first answered` and `should
  count them in a column of five items too` in `test/layout/row-minimum.test.ts`.

  **The four parts, each sabotaged on its own against the whole of `test/layout`.** Every
  figure is the layout corpus, 140,000 layouts, with the part out as the base and the merged
  parent's engine as the head, so "better" is what the part buys.

  - _The second measure, `if (false && ...)`:_ fails the two tests above and nothing else.
    141 layouts differ, 92 better and 49 worse, **net 317 cells fewer colliding** and 9,579
    more cells of leaf (318 and 9,602 before `main` moved on).
  - _The guard, `measured = wider` in place of the `settled` check:_ fails `should not draw a
    text over what follows`, `should keep the lines it had where the wider width is not one
    it answers again` and `should be placed as it was measured with a box between it and its
    parent`. Against the merged parent the corpus calls it a wash and not the gain it was
    recorded as: 517 differ, 223 better and 294 worse, net 35 cells fewer colliding, and the
    guard draws 278,081 **fewer** cells of leaf (1.2%). What it buys is those three trees,
    where a width that keeps moving with the room left texts over a box; what it costs is the
    columns it keeps at the first answer where taking the second would have been fine. Whether
    that is the right trade is left for whoever next measures it.
  - _The stretch check, `!stretchesCross(...)` out:_ fails `should leave a column its parent
    stretches as it was placed` and nothing else, which is pinned in a room one wide because
    at nine the guard already rejects the wider width, so the check is not what keeps that
    tree as it was. The corpus favours taking it out, and the entry below has the figure.
  - _The minimum read from the answer at the room:_ fails `should be no narrower than its
    answer at the room where a row squeezes it` and nothing else: a row of this column and a
    box of two, in a room seven wide, squeezed the column to six where its texts are ten wide
    and drew the box over it. Only 19 of 140,000 layouts differ with it (10 better, 9 worse,
    net 38 cells fewer colliding, 768 more cells of leaf), which is why the corpus alone never
    held it. `minCrossSize` is what a parent that squeezes the column places it no narrower
    than, and read from the wider answer it dropped to six while the column was placed at ten.
    The minimum and the width now come from different measures, and the minimum is the larger in 478 of
    140,000 layouts; clamping it to the width was tried and is a wash (72 differ, net 24 cells
    worse).

  **The 49 layouts the rule makes worse are 22 trees in four classes, and none is a fault in
  the lines it counts.** A seed at several sizes is one tree, and a collision the rule adds
  was classified by where it is: in 28 of the 49 layouts it is a leaf drawn past the edge of
  its own parent, in 18 it is between leaves that are each inside theirs (14 of those 18
  carry a percentage width or margin on an item of the column, the class the entry above
  records), and 2 have no new colliding pair at all while 1 has both kinds. The 28 are one
  thing: the column is asked again at the width the first answer asked for, accepted because
  the width it answers at that is the width it answers again, and where a text is a word no
  longer than itself that width is its unwrapped one. Seed 151, below, shows the mechanism
  (it is counted among the cells that moved rather than as a leaf past its parent): a column
  hard-wrapped to a parent one cell wide was three wide and is twelve, centered over a parent
  narrower than it, and the box inside it is stretched to the new width and covers one more
  column of the text below. It is the same fixed
  point the guard accepts for the trees it was written for, so the two are one decision: a
  rule that takes the wider width where it holds is a rule that places a column past a parent
  that cannot hold it. No narrower guard separates them: the pinned trees and this one each
  have a wider width past the parent's own and a fixed point, and differ only in whether the
  lines drawn there fit, which is the question the rule exists to answer by asking again. So
  it is a **limit**, recorded here rather than fixed: an unstretched column whose parent is
  narrower than its unbreakable content is placed at that content's width, and what it
  overflows onto is the neighbour's. The reduced tree is seed 151 at three wide (12
  collisions with the rule, 8 without):

  ```
  column(border)
    box(order 1) > box > text('a to éte éte')
    column-reverse(align-items: center, height 8)
      column-reverse wrap(
        box(min-width 2), box(height 8), text('xxxxxxxxxxxx'))
  ```

  The allocation check read no change with the guard (stress -11 KB, 15 of 21 rounds, 19
  needed; monitor -5 KB, 12 of 21), which adds one measure to the same rare case, an
  unstretched column wider than its room.

  **A stretched column asked again is a smaller gain than it looked, and is not this rule's.**
  Taking the stretch check out of `remeasureLine()` and nothing else, over the guarded
  version, was **151 cells fewer colliding** (124 layouts differ, 87 better and 37 worse) and
  against the merged parent is **300** (the same 124 differ, 85 better and 39 worse, and 4,889
  more cells of leaf): the line a stretched column sits in is then as wide as the column asks
  for. That is a
  different claim from the one above -- a stretched column is placed at the room, and what it
  asks for is a line size and not a placement -- so it was left, with its figure, rather than
  taken in a rule written for the column a parent does not stretch.

  **A wrapping column's minimum counts the rows its texts gain too (SIG-978).** The same
  defect on the other number. `minMainTotal` was its least squeezable item, which assumes
  that at that height every other item can go on a line of its own and nothing is lost --
  and those lines side by side are wider than the room, so the placement gives each a share
  and a text wrapped to its share has more rows than it had. A parent that squeezed the
  column to its minimum drew the text past the bottom of it, over what followed: two lines
  of `a b cc` beside two boxes, in a screen of three rows over a box that cannot shrink,
  drew four rows in a column two tall. `squeezedMinimum()` is the placement run at that
  height over **copies** of the items -- the lines it packs, flexed, shared by `shareCross()`,
  the tallest of them -- and the minimum is that where it is more. It is one round of the
  placement, and one round is not a fixed point: at the least height the lines are four and
  the texts three rows, at three rows the lines are two and the texts two rows beside a box
  of two, which is four, so a height that does not hold what it draws is asked again at the
  height it drew. Each round is taller than the last and the bound is the number of items,
  since a round that changes anything moves where a line breaks. It is **not held to the
  room**: a column offered less than its texts need is drawn past the room, which is
  overflow, and held to it the minimum was the room and the column was drawn over what
  followed again -- the room is where the column is measured against what its siblings
  leave, so the number that needed it was the number it was clamped to.

  It is asked only of a column that already breaks into several lines at the room it was
  offered (the wrapped branch of `measureUncached()`), and not of one that fits a line
  there. The first version asked every wrapping column with two or more items, and that is
  **+523 KB a frame for the monitor** (21 of 21 rounds, 8%), for sixteen items over a width
  they do not fit: the work is a packing, a copy of each item and a measure of each text at
  its share, per column per frame. What that left was a limit, and SIG-983 narrowed it (below): a column that fits one line
  at the room it is offered was given nothing, and a parent that then squeezed it still
  overflowed it. It was written as rarer than it sounds, because the second measure of
  SIG-914 hands a column what its siblings leave -- which is not shown, and is wrong where a
  sibling can give all of its height up: the room is then the whole screen and the column
  fits it. The check on the sum
  of the items' widths against the width, before any line is built, costs no
  allocation, and is a check on widths read before the lines are flexed, so it is not
  exact where an item holds a wrapping column that is wider squeezed. The allocation check after it read +20 KB for the monitor and -7 KB for the
  stress workload (neither beyond 40 KB). The corpus sweep against `main` with SIG-970 in it, so of this alone,
  was 235 of 140,000 layouts differing, 97 better and 138 worse, net 244 cells **more**
  colliding; over both tickets before SIG-970 landed it was 507 differing and net 420 fewer.
  The collisions were taken apart (below), and the number to quote is the next paragraph's.
  Pinned by `and its minimum counts them too (SIG-978)` in
  `test/layout/row-minimum.test.ts`, which was sabotaged by returning no minimum (fails the
  first and the third) and by stopping after one round (fails the same two). The rows the
  texts need are summed with their margins, as the placement advances by them (`outerMain()`):
  the first version summed `mainSize` alone, so a text with `margin-top: 2` stopped the
  search a round in at a height that held neither, and the column was drawn as it had been
  (`should count the margins of the texts on the way down`). A column with a `max-height`
  that makes it wrap is given the grown minimum over it, because a minimum wins over a
  maximum as it does for any box: two texts of three words over two boxes in a `max-height: 3`
  column drew three tall and over what followed, and are eight tall and one line now. The
  two-box column of the tests below is pinned the same way (SIG-983): under a `max-height` of
  two or three it is four tall and not drawn over, by `should let the grown minimum win over a
  max-height on the column`, sabotaged by holding the minimum to the column's own `max-height`
  (fails it alone). That test passes on SIG-978 alone; it is there because nothing pinned it.

  **What SIG-978 comes to against today's `main`, taken apart: one defect fixed, three classes
  that are not it, and a corpus that cannot tell.** The corpus against `origin/main` (SIG-970,
  SIG-988 and SIG-975 in it) read 239 differing, 99 better and 140 worse, net **246 cells more**
  colliding and 13,466 more of leaf, and none of that was in the feature's favor. It was
  taken apart by shrinking each worse layout to its smallest tree (140 layouts were 46 trees)
  and by asking, of every cell that was newly shared, which node is the lowest common
  ancestor of the two leaves on it. **Nearly all of it is SIG-978's wrapped-branch call**:
  switching that off leaves 3 better and 8 worse, net 10 fewer, so SIG-983 is not in it.

  _The defect._ `squeezedMinimum()` took what a line is **after flexing and sharing** for the
  rows it needs, and a line flexing could not squeeze to the height is over it whatever the
  share does: an item with a fractional `flex-shrink` takes back only part of what it is over
  by, and a declared height with an automatic minimum of one row is thirteen rows flexed to
  seven. `<text height: 13, flex-shrink: 0.5>` beside a box was ten rows by the second round,
  for a column whose floor is one -- a minimum that was not the rows any text gained and that
  was then drawn over what followed, ten tall where two were available. It is
  `min(flexed, height) + grown` now, which is what the measure's own `mainTotal` does
  (`min(asked + grown, room)`), except that the hold is on the flexed size alone and not the sum,
  because a minimum is not held to the room: what flexing left, held to this height, and what
  the share added to it. It is not what the placement draws any more, which is a line flexed and
  shared, and a line flexing could not squeeze is drawn over the height at any minimum: the
  pinned tree is a text eight rows tall in a column of two, where it was twelve in a column of
  ten, and a fuzz heavy in fractional shrink against the first version is 723 worse of 1,020
  differing -- a trade against that version and not against `main`, which it equals on this
  class. Over the corpus it takes 140 worse to 87, net +246 to +143 and the leaf
  from +13,466 to +4,741; the 26 layouts it stops improving were better by that over-raise.
  Pinned by `should not count the rows flexing could not take back as rows a text gained`,
  sabotaged by reading the flexed size unheld (fails it alone: the column is ten tall).

  _What is left, by the lowest common ancestor of each newly shared cell_ (1,112 cells in the
  87 worse layouts): **57% are the column against what is around it, 25% are inside a
  wrapping column, 18% are somewhere else a sibling moved to.** The first is **one overflow
  traded for another, and is not a defect of the number**: the minimum is met, so a parent
  with too little room squeezes a sibling that may shrink in the column's place, and that
  sibling's content draws over the next one, where before the deficit fell on the column and its
  lines drew off the bottom of the screen -- overflow there is over nothing and a measure of
  cells two leaves share cannot see it. Pinned as a limit by `should draw a text over what
  follows where the parent squeezes a sibling that may shrink instead`, which goes through
  SIG-983's gate (a column that fits one line, asked for its texts) and fails when that is off:
  the class is the same under the wrapped-branch call, and this is the smaller tree. The second is mostly **the minimum width of a column that fits one
  line**, and it is SIG-978's _through_ the recount: a column that fits is as wide as its
  longest word at the least, and at that width a text is more rows, so its lines no longer
  fit the height the raised minimum held them at and break into a width the row took away. Before
  the minimum was raised its height was one row, which broke it into lines and counted the
  width they take. One tree is 105 of its 280 cells, as it is the same layout at every size.
  A fix is a width found the way the height is, which is a search of placements for a number
  the row asks once per child per frame, and is not taken here; pinned as a limit by `should
  draw a text over what follows where a row leaves a column that fits one line only its
  longest word`. The rest is a root a few cells wide, where every layout overflows, and a
  taller column moves what follows it onto whatever lies there.

  _One more limit, found by review_: the loop climbs one row a round while nothing holds, and
  stops at its bound, the number of items. What does not hold is a line with an item that grows
  next to a text that gains rows at its share: flexing fills the line to the height it is
  given, so the rows are over it at every height, and the answer is the floor plus the item
  count rather than a number of rows any text needs (five zero-width boxes more is five rows
  taller, with the same lines every round). About 1% of the layouts of a column fuzz leave the
  loop at the bound. It predates the change above. Stopping where the lines stop moving was
  tried and is **not** done: it is 80 worse over the corpus (from 87) and net +81 (from +143)
  but costs the target class 248 of 14,612 cells (3,292 better, 151 worse, at 100 seeds), so the
  accidental extra rows are doing work there. Pinned by `should climb to the bound where an item
  that grows shares a line with a text, which is a limit`.

  _The corpus is the wrong instrument for this change_, and `layout-measure.mjs --class
  column` is the right one: its trees are the shape the minimum is for, a wrapping column of
  texts among siblings that can shrink, which the fuzzer draws almost never (160 of 140,000
  layouts differ). Over 140,000 of those the head against `origin/main` is 6,861 differing,
  **6,617 better and 244 worse, net 29,062 cells fewer colliding** (53,342 to 24,280, 27 to 1
  by layout) and 87,882 fewer cells of leaf, which is a column no longer drawing past a
  screen that cannot show it. Of the worse ones 96% of the new cells are the first class
  above. It costs time on that class alone, 3.12s to 3.87s, as every wrapping column asked
  is a packing and a measure of each text. The honest reading of both together: the minimum
  is the right number and what it buys is a column that is drawn whole, at the price of
  the overflow landing on a sibling instead of off the end of the screen; the corpus calls
  that a loss at five of seven sizes and a gain at 0x0 and 80x24, which is not a signal.
  Allocation, `stress-allocation.mjs` on node 26.14 against `origin/main`: monitor +16 KB,
  stress +5 KB, neither beyond 60 KB at 9 rounds.

  **A column that fits one line at its room is asked too, where a text of its own could be
  narrower (SIG-983).** Two texts of `a b cc` over two boxes of two rows, in a column whose
  sibling can give all of its height up and a screen of six, is one line at the room it is
  offered (six rows, the whole screen) and had its tallest item, two, as its minimum, so the
  flexing placed it three tall in lines that share the width: a text of two rows beside a
  box of two is four, drawn one row over the sibling. SIG-914 does not cover it, because a sibling that can shrink
  leaves nothing to subtract. `hasNarrowerText()` asks the second half of the same function
  in the `else` branch of the wrapped branch only where an item is a text (`node.measure`)
  whose width is more than its longest word, which is two numbers an item already carries
  and no allocation. **Asking every column was +531 KB a frame for the monitor** (9 of 9
  rounds), as it was for the first version of SIG-978, and two cheaper checks were tried and
  did not help: skipping where no item is wider than its minimum (the monitor's cores are, at
  some widths, and +566 KB), and keeping the answer for a node across the pass
  (+421 KB, since the calls are at different rooms). The cores are boxes, which is what the
  gate left out and was the limit: **a text held in a box was not asked**, so the same
  column with each text in a box of its own was placed three tall for four rows and drawn
  over what follows (SIG-986 covers it, below). Allocation, `stress-allocation.mjs` on node
  26.14 against SIG-977/978's head: monitor -8 KB, stress +9 KB, neither beyond 60 KB at 9
  rounds. **The result is held to the height of the column's one line** (a review found it):
  the grown minimum of a column that fits can be more than the column is anywhere -- a text
  five wide at its share needs four rows over a line of three -- and reported as it, a column
  nothing squeezes was drawn a blank row taller than its items, and a sibling that fitted was
  pushed past the screen (`should be no taller than its one line`, which fails without the
  `Math.min`). The wrapped branch had the same overshoot, and SIG-985 holds it too (below).
  The corpus over SIG-977/978's head is **not evidence for the change**: 5 of 140,000
  layouts differ, 2 better and 3 worse, net 11 cells more colliding. Before the cap it was 12,
  9 and 3, net 101 fewer, and 112 of those 118 cells were one degenerate tree (a `height: 5`
  column in a box with a border and a content width of 0, whose texts are drawn in boxes of
  no width and so collide with nothing), which the cap returns to what it was. The corpus
  has almost no wrapping column of texts beside a sibling that gives up all its height,
  which is the shape; a fuzz of exactly that, in the review, was 174 layouts better and 10
  worse. Of the three worse, one is not a packing at all: a column that was one row tall
  and overflowing is two tall and one line, which moves the siblings after it down a row
  into a child that already overflowed. Pinned by
  `and a column that fits one line at its room has one too (SIG-983)` in
  `test/layout/row-minimum.test.ts`, sabotaged by never asking (fails the first). Asking
  every column failed the held-in-a-box limit test, which SIG-986 inverted.

  **The grown minimum of a column that breaks into several lines is held to its one line too
  (SIG-985).** A text five wide at its share needs four rows over a line of three, and at a
  screen one or two rows tall the column breaks into a line to an item at the room it is
  offered, so its minimum was the four the texts need squeezed: more than the three it is at
  every screen from three up, and a parent that cannot shrink it (a `flex-shrink: 0` sibling)
  placed it four tall over content that needs three. The cap is `mainTotal` at the point the
  minimum is asked, which is still the sum of the column's items as one line -- the same
  number the one-line branch holds to. It is **not** the `mainTotal` the branch ends with, which
  is held to the room: that is the lines at the room it was offered, and a minimum is for
  exactly the room below it (the first version capped there and drew the `a b cc` column of
  SIG-978 two or three tall and over what follows, failing four of that section's tests).
  **And only where the parent is a column (`crossWidth`)** (review round 1 found it): a row
  measures its child at a width flexing has not settled, so a text that fits one line there can
  need two at the width it is given, the sum is short of the real one line, and the cap placed
  the column shorter than its content -- at a screen of one or two rows, three tall over four
  rows, drawn over a sibling that cannot shrink (`should not be held to a one line that a row
  measured at a width it did not keep`). `definite` was tried in place of `crossWidth` and
  was no better: 46 layouts worse of a 112,000-layout fuzz against 3 for `crossWidth`. A column
  in a row keeps the overshoot this ticket is about, which is what it did before it. Pinned by
  `should be no taller than its one line, where the room it was offered breaks it into
  several`, sabotaged by removing the `Math.min` (fails it alone). A fuzz of a
  wrapping column of texts and boxes over a sibling that cannot shrink and one that can, at
  screen heights one to fourteen (280,000 layouts, written for the ticket and not kept): 3,697
  differ, none better or worse in collisions, and every one of them the column placed
  shorter, under a column parent only. Under both parents, over a 112,000-layout fuzz
  (round 1's, with row parents and wrapper boxes), the two tickets together are 200 layouts
  better by 697 cells and 28 worse by 75. The corpus of `layout-measure.mjs` against SIG-983/984's head differs in 17 of
  140,000, all worse, by 78 cells in all; the two trees `--show` printed are columns of a
  declared width of zero or one, which is the degenerate case the corpus has and not the
  shape of this change, as it was for SIG-983.

  **A wrapping column in a row keeps the overshoot, and no cap a measure can take removes
  it (SIG-989).** SIG-985's cap needs the one-line height at the width the column is placed
  at, and a row parent does not have that width where the cap is applied. Three ways of
  giving it one were built and measured, over fuzzes of a wrapping column of texts and
  boxes in a row, in a column with a sibling that cannot shrink and one that can, at screens
  three to fourteen wide and one to fourteen tall (written for the ticket and not kept):
  `definite` in place of `crossWidth` was 160 of 40,000 layouts different, 36 better by 163
  cells and 58 worse by 238; a flag on the row's re-measure that said the item was placed at
  more than its minimum width was 9 of 60,000 different, none better and 7 worse; and one
  that said it was placed at no less than its basis was 7 different, none better and 1 worse.
  None is shipped. **The width is not wrong because the measure is early; it is wrong
  because it is a function of the height, which is what the cap is for.** A wrapping column
  breaks into more lines the shorter the room it is offered, and its minimum width is the
  sum of those lines, so the row flexes it against one minimum in the measure (a column
  offered two rows: every item on a line of its own, ten wide) and another in the
  placement (placed three rows tall: narrower), and the width of the first is not the
  width of the second. A one-line height read at the first is short of the second's: `b b
  lorem` and `to lorem lorem a` in a nine-wide row beside a box are three rows at the ten
  the measure placed the column at and four at the eight it is given. Measuring again does
  not close it, since the second height is the cap's own output -- a fixed point between
  the row's minimum and the column's lines, which is what `squeezedMinimum()` iterates for
  a column's own minimum and a row would have to iterate one level up. Nor does a cap at a
  width that is safe for every placement: the narrowest a column of one line can be is its
  widest word, and the one line at that width is taller than the grown minimum in the case
  the ticket was filed for. So a wrapping column in a row keeps the overshoot SIG-985 was
  filed for, with a blank row under it where a parent that cannot shrink the row places it
  at the minimum; `should not be held to a one line that a row measured at a width it did
  not keep` is what holds the cap out of the other direction.

  **The cap on the one-line branch (SIG-983) is checked under a row, where it does place a
  column short once the row shrinks it, and is kept.** The measure and the placement part
  here too, whenever the row has to flex the column narrower than the width it was measured
  at. Four texts in a wrapping column, in a row on a screen seven wide, are ten wide in the
  measure (one line six rows tall, so the minimum is capped at six) and eight in the
  placement (two lines eight rows tall, drawn over what follows), where the cap under a
  column parent only gives seven tall and draws over nothing. Over 600,000 layouts of a
  wrapping column of texts and boxes in a row (six seeds of 100,000, a review's fuzz) the
  cap was better than none in 92 and worse in 28, every worse one a column wider than the room its row has, and none
  in 60,000 at a screen eight wide or more; without it the row was a blank row taller
  in about 2,000 of every 60,000, so it is not changed to `crossWidth` only. **Gating it on
  the row not having shrunk the column**, with a flag on the re-measure as for the wrapped
  branch above, was measured against the cap as it stands: 761 of 100,000 differ, with the
  cap better in 17 and worse in 1, because what the gate takes away is mostly the blank-row
  cap. Pinned by `should be no taller than its one line in a row, which reports it too
  (SIG-989)`, sabotaged by capping only under a column parent (fails it alone, at the screen
  the column fits; at two rows it is the wrapped branch and shows no overshoot).

  **A text held in a box is asked too, off a flag the box's measurement carries (SIG-986).**
  The cores of the system monitor are boxes that hold texts, so the text-only gate left them
  squeezed below what their texts need and drawn over what follows. `Reached` has an optional
  `narrower`, set on a box whose items include a text wider than its longest word as it
  measured (`measured.width > measured.minWidth`) or a box that carries it, so it is the
  answer for any depth; `hasNarrowerText()` reads it for a box and the two numbers it always
  read for a text. It is on the box's result and **not on the text's**, and left out where
  false, as `escape` is: a field on every text's result was **+60 KB a frame on the stress
  workload** (a conditional add on the text and on the box was +47 KB; always present on both
  +27 to +35), where the box alone is -28, -7 and +14 KB over three runs of nine rounds,
  which is the noise. Walking the node or keeping the answer per node for a pass were the
  alternatives and the second was the +421 KB SIG-983 measured. **Asking the monitor's
  cores was still +564 KB a frame** (9 of 9 rounds), because sixteen boxes are over the width
  they share where they are laid side by side in the sum, so the cheap check does not
  return and a packing is built per ask. They declare `min-height: 0`, and that is what
  their parent reads as their floor (`makeItem()` takes a declared `min-height` over the
  reported one), so what they would report is read by nobody on the main axis of a column
  parent: **a column that declares its own `min-height` in cells is not asked where its
  parent is a column.** A row parent reads a child's height on its cross axis as the larger of
  what the child declares and what it reports, so the declaration is no reason not to report
  there, and the first version, which skipped for every parent, was wrong in exactly that
  place (review round 1: `min-height: 0` or `1` on the column in a row placed it three tall
  for four rows and drew over what follows; 334 of 112,000 layouts differ with the skip
  lifted in a row parent, 170 better and 2 worse; pinned by `should be asked in a row where it
  declares its own min-height`). The monitor's cores are in a column, so nothing was lost: it
  is the same allocation. A percentage is not skipped, because it resolves to nothing where
  the height is unknown and falls back to the reported one. Monitor: -8, +33 and +20 KB across
  three runs, neither beyond 60 KB; stress, -28, -7, +14. The skip in a column parent is
  guarded by `stress-allocation.mjs --workload monitor` and not by a test: no tree was found
  whose placement differs with it lifted there. The two pins of the text-in-a-box limit are
  inverted, and a third finds a text in three boxes.
  **The flag reaches the two boxes that grew taller for being narrower and had none (SIG-990).**
  The first version missed two, and a limit written down for them said that asking every box
  instead differs in 696 of 112,000 layouts (333 better by 1,067 cells, 9 worse) and costs every
  box a packing. Both are caught by what the measure already holds, so the cost is the flag's.
  **A row that wraps** is taller for being given less width wherever its longest line is more
  than its widest item -- the lines it breaks into are its rows, as a text's are -- and nothing
  in it need be a text: a box of fixed boxes that wraps as a row carried none, because the flag
  read the content's own minimum width and a fixed box has no words. It is set on the row's
  measurement from the two numbers it reports (`width > minWidth`, only where it wraps into
  more than one item, since a row of one is as wide as that item), and a box above carries it
  up as it does a text's. **A text held below its longest word by a declared `min-width`**
  under a row is squeezed to the declaration and not to the word, and read the word: the
  flag's test is the text's measured minimum, so `min-width: 1` on `abcdef` was a text that
  could not be narrower. `isNarrower()` takes the box's axis for it, and reads the item's own
  `minMain` (the declaration, or the measured minimum where it declares none) along a row;
  across a column a declaration can only raise what a text is given, so the measured one stands
  there. Pinned by `and so has one whose boxes are taller for being narrower with no text read
  for it (SIG-990)` in `test/layout/row-minimum.test.ts`, each of the two sabotaged alone
  (the wrapping-row test fails when the row's flag is removed, the `min-width` test when the
  text reads its measured minimum). Measured, not argued: a fuzz written for the ticket and not
  kept (a wrapping column of boxes that hold a wrapping row of fixed boxes, a text with a
  declared `min-width`, a row of one, texts and fixed boxes, beside a sibling that cannot
  shrink and one that can, and in a row parent; 3,000 trees at seventy sizes, twice) differs
  from SIG-986's head in 5,665 and 5,725 of 210,000 layouts, 5,648 and 5,699 of them better by
  19,231 and 19,422 cells and 17 and 26 worse by 60 and 57. **Asking every box gives the same
  numbers to the layout**, which is the claim: the flag and the question agree on this corpus. The
  worse ones are the packing of SIG-984 and SIG-985's row parent: 12 of 17 under a row parent
  and the rest under a column, where the column is placed at the grown minimum and the lines
  pack another way at that height (a review's wider fuzz, 90,000 layouts over nineteen kinds of
  item, had 235 worse of 10,327 that differ, 59 under a column parent, 376 cells worse against
  14,537 better, and the head still equal to asking every box). `layout-measure.mjs` over the
  140,000-layout corpus against SIG-986's head differs in none, which is what the corpus has
  of this shape (none), and the time there is -0.4% to +0.2%, and +1.5% to +3% on the fuzz
  above, which is built to ask. **The grown minimum is also more than the column needs
  in some of them**: in 335 of that review's layouts the column is a blank row taller than base
  with no collision fewer (a text with a `max-width` and a `min-width`, beside a row with
  padding and a column gap), which is SIG-984's "not steady in the height it is given" reaching
  shapes that had none before, and asking every box does it too. **A text inside a box that
  itself declares `min-width` below the word is still not read** (`isNarrower()` reads an
  item's own declaration and not a descendant's), so the flag is not every box that is taller
  for being narrower, only these two. Allocation, `stress-allocation.mjs` on node 26.14: monitor
  -26 KB, stress -32 KB, neither beyond 60 KB at 9 rounds.

  **What a wrapping column needs is not steady in the height it is given, and the minimum is
  not the last height that fails (SIG-984).** The minimum is the first height that holds what
  it draws, and a taller height can pack fewer lines, which changes each line's share of the
  width and so the rows a text needs: the `a b cc` column over two boxes needs four rows at
  four and **six at five**, so a
  sibling that gives up exactly one row of a screen six tall places it five tall and draws
  a row over the sibling -- before SIG-978 as well, and not reached by it. Declaring the
  column's height shows it by itself: the collisions against a box after it are **0 at four
  rows and 1 at five** and 0 at six to eight, at width seven (the counts at one to three
  rows depend on the box's width). The packing changes only at a height at
  which a line takes the first item of the next, so a minimum that is the height after the
  **last** one that does not hold is one round at each of those, and was written and swept
  (before the cap above, over the text-only gate): it is six here and raises the minimum of
  every column of this shape that has a height in between that fails, which moves a sibling
  that could have kept its rows. 151 of 140,000 layouts differ from the gate alone, 79 better
  and 72 worse, net 13 cells fewer colliding where the gate alone was 101 -- a trade of one
  overflow for another, so it is refused and the limit is recorded. That sweep is not rerun
  against the capped gate, and its variant is not in the tree. A
  column is as tall as its minimum or taller by its parent's own flexing, and the heights it
  can be taken to between are the parent's, which a measure cannot see. Pinned by `should draw
  a text over what follows where a height between the minimum and the room packs the lines
  another way`, which fails under the other minimum and is the test to turn round if the
  parent ever tells a child what it will be given.

  Pinned by `a text on a line is wrapped to the share of the room its line was given
  (SIG-971)` in `test/layout/row-minimum.test.ts`: the minimum itself (the guard that
  was the limit's test), the rows it gains, the proportional share twice, a held box beside
  a text, an unstretched text, a percentage floor, a grown text and a basis, a
  `max-height`, lines that fit, and a room below the minimum. Two guards in
  `shareCross()` were reached by the fuzzer alone at first -- an item that comes out wider
  keeps its width, and a line is as wide as its widest item afterwards; removing either
  changes fuzz layouts for the worse (142 and 568 of 21,000 in the review) -- and have a
  test each since SIG-974, cut down from the layouts `layout-measure.mjs --show` prints
  for each removal over 140,000 (34 and 331 worse). The first is a text with a percentage
  margin, which is a share of the room it is offered and so is not narrower for being
  offered less, in a row beside a box and a line of its own: 17 wide, where removing the
  guard makes it 18. The second is a row and a box three quarters of its room, which
  is four wide at a share of two, beside a second line: the second line is placed where
  the row ends, and removing the guard puts it at two, over the row. A width that is
  not monotone in the room is why a hand-written tree took so long to find. Removing the
  first guard fails its test alone; removing the second fails both, because a line
  narrower than its item moves the first row too. Sabotaged by not calling `shareCross()` (fails ten of the thirteen), by adding the rows on top
  of the box (fails the two for a grown text and a `max-height`), by not growing it at all
  (fails the rows), by taking `narrowestLine()` out of the floor (fails
  the share where words are short, and the percentage) and by dropping the declared
  width from the floor (fails the percentage).

  **`narrowestLine()` asks only the items whose answer it does not already have
  (SIG-973).** SIG-959's extra `measure()` per held item was 4 to 5% of layout time on the
  fuzzer's corpus, and most of those were questions with one possible answer. Two
  are skipped, each exact: an item whose own minimum is already its width
  (`outerMinCross()` is not below `outerCross()`) is held at that, because what the
  measure answers is `min(outerCross, width)` and the larger of that and the minimum
  is the minimum; and an item that declares its width in cells (`crossIsDeclared()`,
  where `heldAtOwnCross()` has already left a percentage out) reports the declaration
  at every room -- `declaredWidth ?? ...` in every branch of `measureUncached()`, from
  the same `outerSize(resolveLength(width))` and the same clamp `makeItem()` took
  `crossSize` from -- so it is held at its whole outer width without asking. About two thirds of the second are a
  box with no children and no `measure` that declares a width, and a fifth a text. Neither needs a field on the item, which is what SIG-921 is about,
  and caching the narrow measure on the `Item` would have bought nothing: each item is
  visited once per `measureUncached()`, and the cache already answers the repeats.
  What is left is a text and a box whose width answers to the room, and those are asked
  because their answer is the question; no cheaper test of `measure.width` at the
  minimum was found that holds for a `measure` callback written by somebody else.

  Judged on the fuzzer's trees. On the tree before the change, of 178,049 held items over
  35,000 layouts, 125,947 (71%) were the first kind, and of the 52,102 left 22,569
  (43%) were the second, so 29,533 (17%) were asked; after it the counts are a little
  lower, since a skipped measure takes the visits nested inside it with it. **No layout changed**: `layout-measure.mjs` against the tree before reports 0
  differ of 140,000, and a comparison of every box of every layout, which is stricter
  because the collision count can stay put while a box moves, found 0 of 140,000
  different. The uncached measures over those 35,000 layouts, which does not move with
  the machine's load, were 1,953,216 without the minimum, 2,062,600 with it (+5.6%) and
  1,990,892 now (+1.9%). Layout time, interleaved and repeated, was +4.6% to +5.3% over
  the version without the minimum before and +3.4% to +3.6% after, on a machine other
  builds were using: that is a third off the cost and not all of it, and the rest is
  the 30,000 measures of text and boxes that respond to the room. Pinned by
  `what a wrapping column does not ask about its lines (SIG-973)` in
  `test/layout/row-minimum.test.ts`, which counts how often a held item's children are
  read: six with both skips out, four with them in, and an item that does respond to the
  room is still asked. Sabotaged each way: the first skip taken out fails the rigid
  item's test, the second the declared item's, and the old `largest(line, axis, outerMinCross)`
  in place of the whole function fails all three.

  **What the 448 have in common, with #905 in, is a column that still spills, and
  that is a limit and not a case (SIG-972).** The sweep was run again on the tree that
  holds both #905 and SIG-959, against the same tree with `narrowestLine()` replaced
  by the old `largest(line, axis, outerMinCross)`: **1,383 differ, 935 better (7,433
  cells fewer) and 448 worse (2,485 more)**, which is the SIG-959 sweep without #905 to
  the layout and to within seven cells. #905 changes the room a wrapping column is
  handed and the hold does not read it, so the question the ticket asked is answered:
  it does not move this.

  _It is not a small-screen effect._ The ratio of better to worse by layout, at each of
  the seven sizes over the first hundred seeds, is 2.2 at 0x0, 2.2 at 1x1, 1.9 at 3x2,
  2.2 at 7x4, 2.1 at 13x6, 2.0 at 40x12 and 2.05 at 80x24. A tiny screen squeezes
  everything and a big one squeezes little, and the ratio does not move, so it is a
  property of the trees the hold applies to. The 105 at the two larger sizes are
  23% of the 448, where two sizes of seven would be 29%.

  _The hold does not contain the lines in the worse set._ A wrapping column's children
  reaching outside its own box sideways is the thing the hold is for, and counted over
  the sweep: of the 935 better, the cells spilled fell from 22,128 to 18,065 and 680
  of them spill less; of the 448 worse they are 13,843 and 13,887, and 407 still spill
  at all, from 435 before. So the column reserves more and its lines are still wider than
  what it reserved, and the draw-over lands on whatever is beside it now where it
  landed on nothing before (62 of the 448 had no collision at all on the old
  minimum). That is SIG-944's account of its worse set -- the overflow falls across a
  different neighbour -- and for the same reason: a hold that is short of the placement
  by a cell is not a hold, and an overflow that is a cell wider than a gap is a collision.

  _What makes the lines wider than the hold,_ by the cause a spilling column in the
  new layout has, in the worse set and the better set (a layout can have several): a
  child with a percentage width, min-width, max-width or margin 73% and 60%; a box
  of text that is not given a width 53% and 31%; the column declaring a width or a
  `max-width` of its own, which the lines cannot be made to fit under 48% and 43%;
  a text placed wider than its own minimum 28% and 42%; none of those 7% and 7%. The
  first is CSS's own answer -- a percentage is resolved against the width the column
  ends up with, so an intrinsic size cannot hold it -- and `heldAtOwnCross()` leaves
  it out for that reason. The third is a limit by definition: no minimum is wider than
  the box it is the minimum of. The second and the fourth are the text limit above,
  which is a text asked at its minimum and placed at the room, and it is what #918
  (SIG-971) changes. Stacked on this tree, #918 turns **66 of the 448 into better and
  27 into the same, and 355 stay worse**, so it closes a fifth of them; the rest are the
  first and the third, and the text limit as it is left. Its other effects, which
  are what makes its own sweep read 1.5 to 1 against the old minimum, are its ticket's
  to account for.

  _Nothing was changed for it._ The two variants SIG-959 measured, holding at `outerCross()`
  and holding at the larger of that and the old minimum, were worse by layout than this,
  and what remains is the spill above, which no choice of what the hold counts a line
  at reaches: a percentage and a declared box are not the hold's to count, and the text
  limit is the placement's, which is #918's. Expect the next sweep of this to read a worse
  set half as large as the better one, spread evenly over the sizes, and made of columns
  that spill anyway.

  **A wrapping column among siblings is handed what they leave (SIG-914).** The first
  half of the limit above. In a column that does not wrap, a child that holds a wrapping
  column and has no height of its own is measured a second time against the container's
  content height less what every other child cannot give up -- `makeItems()`, which
  `measureUncached()` and `layoutChildren()` both call, and `MeasureAt.room`, the field
  SIG-900 added for an out-of-flow box's insets. Rigid siblings are the case it closes:
  a box that cannot shrink, around five rows of words, in a screen of six beside a
  sibling of four, was measured at all six, so it was one line five tall and two wide,
  and was placed five tall with the sibling below the screen. It is two tall and six
  wide now (`should wrap against what its siblings leave`).

  **What a sibling is counted at is the decision, and review round 1 took it further.**
  The first version took every sibling at the size it asked for (`hypotheticalMain()`),
  which is the literal reading of "subtract the siblings' room", and it was wrong
  twice. For two boxes that can each shrink it offered each the container less the
  other's whole size, which with two boxes of eight rows in a screen of ten is two rows
  each, so each was drawn four lines of two, eight wide, where `main` draws two lines
  of five, four wide. And **a sibling that holds a wrapping column is the circular
  case**: its size is what is being worked out, so it was read at the height it had
  against the whole room and two such boxes that cannot shrink each lost the other's
  whole height -- two boxes of five rows in a screen of six were drawn one row tall and
  ten wide, two of six rows used. So a sibling is counted at `minimumMain()`, the whole
  size for one that cannot shrink and its floor for one that can, and one that is itself
  a child asking for the room is **not counted at all**: both keep what `main` gave
  them, which is the circularity CSS has and the limit that stays -- until SIG-967,
  which shares the room between such children instead (below). It also means a
  shrinkable sibling changes nothing against `main`, which is a limit and not a case:
  the box is still offered more than it will get and the placement wraps it again.
  `should count a sibling that can give room up at its floor` pins the floor (swapping
  `hypotheticalMain()` in fails it), `should leave two boxes that can both shrink as they
  were` and `should share the room between two siblings that hold a wrapping column` the
  boxes that are not counted -- the second was `should not count a sibling that holds a
  wrapping column against the room` until SIG-967, and asserted the old answer.

  **A column is asked again only where it is squeezed, and kept where narrower is
  worse.** Round 1 found two more, and round 2 a third. A column whose lines are already
  no taller than the room it would get breaks where it already broke, so there is
  nothing to ask a second time, and that is nearly every child of nearly every tree --
  the second measure is paid for only where siblings really do take the room. The one
  exception is a percentage height beneath it, which is a share of the room and moves
  with it, so the skip is not taken there (SIG-947, below). Measured on a binary
  tree of columns with a fixed row at each level, asking every holder again was 650ms at
  depth ten against 29 on `main`, and asking only where it is squeezed is 66, a ratio
  that is about 2.3 and does not grow with the depth (review round 2 measured 2.1 to 2.5
  from depth eight to twelve). It is a cost where the siblings really do squeeze: a chain
  with a fixed sibling at each level over a forty-item column is level with `main` where
  the column fits (0.213ms against 0.205 at twenty levels) and about 1.7 times it where
  it is squeezed (1.32 against 0.79), which is the case the change is for and costs the
  same as asking every holder again. And where the siblings leave no room, or nearly
  none, the lines are one per item: eight words in no rows were sixteen wide in a
  twelve-wide parent, below a screen that a scroll box would have scrolled. The answer is
  kept only if it is not wider than the container or not wider than the first one was --
  the first overflowed downwards, which is the overflow a scroll box scrolls, and this is
  the other one (`should keep the column it had where the siblings leave no room at
  all`, `should not wrap against more than the parent is wide`). That comparison is
  between the widths the measure reports, and a box that declares a width reports it
  whatever its column is, so the first version did not ask such a box again at all
  (`should keep a box that declares a width`) and did not see a declared width further
  down. It does now (SIG-946, below), and so does a column container in a row beside a
  sibling that cannot give up room, which could be wider than it was and push that
  sibling past the edge, where it used to overflow below.

  **What it moved (SIG-914).** Judged by the SIG-910 measure, `scripts/layout-measure.mjs`
  from its own branch and not merged into this one, against `main` over the default
  140,000 layouts: **43 differ, 29 better (139 cells fewer) and 14 worse (92 cells
  more)**, collisions 456,458 to 456,411, a net of 47 cells. The leaf cells drawn fell
  from 23,315,991 to 23,313,000, which the measure says to read as such and not as a
  gain, and was not traced to a cause here. **It was, afterwards (SIG-948), and it is
  correct; see "Where the 2,991 leaf cells went" below.** Layout time was +1.7% and -0.3% over two
  runs, which is noise. The fuzzer's trees do not declare `flex-shrink: 0` on a box
  around a wrapping column among fixed siblings often, which is the case this fixes, so
  the sweep says the change does little else and not that it does much; the 14 worse are
  random trees of a few cells each. Review round 2's own sweep (28,000 layouts, escape
  and overlap counts) read 200 better against 36 worse by cells outside the parent and
  21 against 29 by shared cells, and agrees that it is small.

  What it does not do: a **wrapping** container (which siblings share a line is
  `wrapIntoLines()`'s answer after the sizes are known), a box that declares a height (it
  does not read the room), a container with no settled height (there is no room), and a
  sibling that grows -- the leftover is not asked of `flex-grow`, so a box beside a grower
  is counted as though the grower took only its floor. A sibling with a `flex-shrink`
  below one is counted at its floor though a line cannot be squeezed that far
  (`minimumTotal()` knows and `minimumMain()` does not); that is only ever too much room
  offered, which is the old answer. One round and not a fixed point, and the result does
  not depend on which side of a sibling the box is on (`should not depend on which side
  of its sibling it is on`).

  **Where the 2,991 leaf cells went (SIG-948): into a wrapping column's room, and it is
  correct.** The run above was from a copy of the measure at `76b8724b`, before SIG-910
  merged, and was repeated with `main`'s scripts (this entry's measure) over the same
  140,000 layouts, the base `dc80e4c2` (SIG-914's parent on `main`) and the head
  `d778ed9f` (its squash commit), each built by `--base-ref`: **43 differ, 29 better
  (139 cells fewer) and 14 worse (92 cells more), a net of 47 -- the same figures** -- and
  the leaf cells fell from 23,219,779 to 23,216,803, which is 2,976 where it was 2,991.
  It reproduces, and the totals are not the original run's because that run's base was an
  earlier `main`, without SIG-912's margins (`35e8382b`, in `dc80e4c2` and not in
  `8c260977`), while the deltas are what a comparison is for. The new line `leaf cells
  fell in N layouts and rose in M` and `--fell N` (the layouts the head draws fewer
  leaf cells in, cut down as `--show` does) are what answered it:

  - **It is not forty-three layouts.** The leaf cells moved in **290** layouts: 199 fell
    by 4,793 cells between them and 91 rose by 1,817, which is the 2,976. The collisions
    count the cells two leaves share and a leaf that is smaller shares fewer, so most of
    these moved no collision at all. The fall is concentrated, as it would be: ten layouts
    hold 1,846 of the 4,793, because a leaf is its whole box and one box squeezed in a
    80x24 screen is a hundred cells.
  - **Every one of the 290 shrinks to a tree with a wrapping column in it**, a box that is
    a column (or `column-reverse`) with `flex-wrap` other than `nowrap`, which is the case
    SIG-914 changes and no other. 290 of 290, each cut down by the shrinker `--fell` uses and its source read.
  - **What happens to the cells.** A wrapping column that used to be measured at the whole
    container is measured at what its siblings leave. Where its items do not fit that,
    they wrap into more lines, and each line is as wide as its own widest item: a
    `height: 13` box with no width beside a one-cell text, two lines in a one-cell column,
    is a line of width 0 and a line of width 1, so the box has no cells where it had
    thirteen. And an item that can shrink is shrunk to the room it now has, where it used
    to overflow the container -- a height-8 box in six rows is six rows. Both are CSS's
    wrapping and shrinking, and neither is content that should have been there.
  - **Most of the cells were never on screen.** Over the 304 layouts whose leaf area
    differs (a leaf's whole box, with `overflow` ignored and the screen as the limit), the
    area fell from 116,069 to 112,241 cells and the part of it **inside** the screen went
    from 42,077 to 42,155, **up** 78: most of the fall is the overflow below and beside the screen
    that SIG-914 exists to stop producing. It is a net, not every layout: on-screen area fell in
    65 of them and rose in 57, and the largest single loss is 189 cells (seed 188 at 80x24,
    the zero-width line above). `content` counts a leaf's cells wherever they are, which is
    why it fell.

  So it is **neither a defect in SIG-914 nor in the measure**: the engine does what the
  entry above says and the measure reports what it counted. What the measure leaves out is
  that `content` is not clipped to the screen, and a change that moved cells off the
  screen reads as a fall in it; that is recorded under SIG-910 as a limit, and was not
  changed here, since clipping to the screen would move every figure quoted from it.

  **A declared width further down is seen, and a row holds the container to what its
  siblings leave (SIG-946).** The review of SIG-914 said both needed a width the measure
  can report for the content under a declared width, and that is `Reached.escape` in
  `flex.ts`: how far what is beneath a node reaches past the width it reports. A box that
  declares a width still reports it -- that is what makes it the width flexing starts from
  -- and `escape` is what its content is wider than that, left out where there is none,
  because a field every measurement carried is memory a frame (SIG-921). A parent takes
  the largest of its children's and adds it to the width they made; `reach()` is the
  width plus it, and what `makeItems()` compares in place of the width. With that the
  exclusion of a box that declares a width goes: it is asked again like any other, and
  kept where its column would be wider than the container and than it was (`should keep a
  box that declares a width further down`, `should reach through every box that declares
  a width on the way down`), and asked and taken where the column fits inside the box it
  declared (`should wrap a box that declares a width wide enough for its column`).

  **A column may not escape a box that declared its width by more than it did.** Review
  round 1 found the gap in the first version: with the exclusion gone, the container being
  wide enough was the only test, so a holder declaring `width: 3` let its column wrap six
  wide whenever the container was wider -- three cells outside the box, where `main` kept
  the column in it, and clipped by `overflow: hidden`. A column whose `escape` would grow
  is kept as it was (`should not let a column escape the box that declared its width where
  the parent is wider`). `escape` is an estimate and not the extent: it reads content as
  starting at the start edge, so a box that aligns its content to the end can reach further
  than it says, and a row of two boxes is reported as escaping by the larger of the two. That
  can keep the old answer where the new one would have fitted, which is the direction
  that asks for nothing more.

  The row is the same comparison against a number it did not have. A container in a row is
  measured at the row's whole width, because that is all the row knows before flexing, so
  `across > block.width` held it to a width its siblings had already taken.
  `limitRowItems()` is the column's loop with the axes swapped: an item that holds a
  wrapping column and has neither a width nor a basis of its own, and reaches wider than
  the row's width less the gaps and what every other item cannot give up
  (`minimumMain()`, the column's rule and its limits), is measured again with that as
  `MeasureAt.limit`, which becomes `Block.limit` for its content and is what `widest()`
  holds a column to beside the container's own width (`should not push a sibling that
  cannot give up room past the row`, `should count the margins of the container`, `the
  gap between the items` and `the container's own padding` against what is left).

  **The limit goes down through a box that has one child, and stops at a box that has
  more (SIG-965).** SIG-946 left it one level deep: the row's item got it and a box between
  the row and the container did not, so a container in a box in a row kept the old answer and
  pushed the sibling. The first version of handing it on went through a column to a child
  that could use it and through a row of one, and made a chain of rows and columns with a
  rigid sibling at each level x1.8 at depth ten, x2.6 at twenty and x13 at thirty -- every
  level asked its item again at its own limit, so the item's subtree was measured at every
  limit above it, which is one more distinct limit per level and a subtree each. What bounds
  it now is where it stops: `makeItems()` hands `block.limit` on only where there is **one
  child** (`children.length === 1`), that child holds a wrapping column and declares no
  width or basis of its own (`ownWidth()`, the row's own test for who is asked). A box with
  several children is where it ends. It is still the box's `widest()` where it is a column
  holding the wrapping column, and a row there asks its items against its own width as
  before and hands them nothing, so the limit does not compound: a chain of rows has the
  limit of the nearest one, and a node is measured at one more key than before -- the one
  its single-child ancestors hand it -- and not one per level. A margin on the way is taken
  off (`makeItem()` subtracts the margins of what it is handed, so `limitRowItems()` hands
  the room of the margin box, and `should take the margins of a box on the way down off what
  its container is held to` is the check). Measured with the chain of rows and columns with a
  rigid sibling at each level, which has no box of one child and so is flat by
  construction, and with one that puts a box of one child above every level, which is the
  case this opens: x0.9 to x1.2 against #905 at depths ten to forty, over widths from the
  whole of the row down to a few cells over what the rigid siblings take, in both. A
  chain of boxes of one child around rows alone is x0.9 to x1.1.
  Pinned by `should hold a container a box further down, which hands the limit on`, `should
  hand the limit through every box that has one child` (five boxes, alternating axes) and
  `should not hand the limit through a box that has more than one child`, the limit that
  stays: a box of two children around the container pushes the sibling as it did. Sabotaged:
  never handing on fails the first and the second and the margins one, handing on through
  any number of children fails the third, and not taking the margins off fails the margin
  test and the container's own. What is not pinned is `ownWidth()` on the way down, and
  it is not free to take away: review round 1 removed it over 30,000 random trees and 40
  layouts changed. Sixteen were a `flex-basis` on a child of a column box, which is a height
  and is why `ownWidth()` takes the axis (`should hand the limit through a column box whose
  child declares a flex-basis`); the other twenty-four were a real width or basis in a row
  whose content escapes it (`Reached.escape`), roughly balanced by cells outside the root, 12
  better and 7 worse. The check stays, as the conservative answer: a box that declares a width
  is not handed a limit it did not ask for.

  **A limit narrows a width the placement can then widen, and that is the disagreement
  SIG-914 already records, one box further down.** A row reports its width from the limited
  first pass and its height from `remeasureLine()`, which asks with no limit, so a row placed
  wider than it was offered pairs a narrow width with the short height of the wide answer.
  Found by review round 1: a column root over a row that holds a row that holds a container
  with padding on the box around it, nine wide, puts the sibling two cells further right than
  #905 does; with the padding on the container itself and no box between, #905 draws the
  same. 3 of 30,000 random trees overflow further right than on #905 and 595 differ (259 better
  and 167 worse by cells outside the root). Left, as a limit when it was written: the fix is the limit being known
  where the row is remeasured, which is a limit carried through flexing and not a hand-down.
  SIG-969 carries it there, in the row's re-measure and the column's, so that is the limit
  closed for an item a row handed one; this case was not run again.

  What it leaves, each of them a limit and not a case: **a limit does not pass a box with
  several children**, so a container in a box of two children in a row pushes its sibling as
  it did, and one in a row inside a row hands the inner row's items only what the inner row's
  own siblings leave and not the outer row's as well -- the outer row's limit is not read by a
  row. A sibling that holds a wrapping column was not counted, as in a column, so two such
  containers in a row could each be offered what the other leaves, which SIG-967 took
  (below). A wrapping row is not asked, and does not need to be (SIG-968, below). And a
  holder that can **shrink** is flexed in its container to the room its sibling leaves and
  measured again there, wrapped in lines wide enough to push the row, by the width counted
  after flexing (SIG-900), which neither bound sees: the limit holds a column before it
  flexes. That one is closed too (SIG-969, below); `should leave a holder that can shrink to
  the squeeze it is placed at` pinned the answer before it and is `should hold the column to
  the limit it was measured at, and not squeeze it past it` now.

  **A container wider than its limit for another reason is left as it was, because holding
  its column to the container's own width moves nothing that is drawn (SIG-966) -- before
  SIG-969, and now it is held to the limit.** A child nine cells wide in a limit of two makes
  the container nine wide whatever its column does, and its column is then held to the one
  line the limit allows. The ticket's reading was that this is no narrower than the old
  answer and taller than `main` where the row's height comes from its content, and the
  second half did not reproduce on `main`: a row's height is the height of each item
  remeasured at the width flexing gave it (`remeasureLine()`), which asks with no limit at
  all, so the column was wrapped against the container's own width there. In the shape the
  ticket describes and in three more beside it (a column root with a tail, a row aligned to
  the start, and the container in a box, each at two heights) the box tree was the same with
  the limit raised to what the container's own minimum takes and with it left. Where it did
  show, it was not better: two ways of raising the limit were written and measured over
  30,000 random trees of boxes, containers and rigid siblings, the collisions by the SIG-910
  count. Raising it to the widest sibling's reach (a sibling that can shrink is not that wide)
  changed 148 layouts, 32 better by 248 cells and 44 worse by 288, and raising it to the
  container's own minimum, the principled one, changed 483, 73 better by 538 and 81 worse by 542. Neither is a gain, and a change that moves 483 layouts for none is not one to carry.

  **SIG-969 carries the limit to the placement, which took the second half of that back,
  and it is left that way.** The placement asks the column again at the container's width, and
  it now asks it under the limit as well, so the same container is drawn the way the measure
  had it -- one line of five, five tall -- and not two rows of three lines
  (`should hold a column to its limit in a container that is wider than it`, which pinned the
  second drawing until the two changes met). It is the answer `should not push a sibling that
  cannot give up room past the row` already gives where the container is not wider, and it
  overflows downward where that one does. The alternative was written and measured: hand the
  placement the limit only where the box is placed no wider than it, so a container wider for
  another reason is placed as it was. Over `layout-measure.mjs`'s 140,000 layouts it is **the
  worse one**: against holding the limit, 28 differ, 7 better (52 cells fewer) and 21 worse
  (128 more), a net of 76 cells worse; and holding it is, against `main`, 41 differ, 26 better
  (166 fewer) and 15 worse (136 more), a net of 30 cells better. The fuzzer holds few of
  these shapes, so the figures say the placement is not worse over trees that mostly do not
  have them, and the one drawing above is the shape that is. The answer that is simpler and
  measures better is no extra rule, and the drawing is what the limit means: a row said two,
  and the column keeps to it. Raising the limit to the container's own minimum was measured
  before SIG-969 and not again, because it is a way of not holding the column to the limit,
  which is what the figures above say is the worse way.

  **The skip is exact, because it is not taken where a percentage is beneath (SIG-947).**
  The answer to the ticket was the second one it offers. Passing the room through as the
  percentage base would mean the first measure is the second, since the first is what the
  skip keeps and it is taken against the whole of the container by construction: making
  it agree is making every holder's first measure a second one, which is the cost the
  skip is there to avoid. So it is narrowed instead. `readsPercentHeight()` walks down once per node, stopping
  at a height in cells because that base does not move with the room, and a holder with a
  percentage height or limit beneath it is asked again where it fits, as it is where it does
  not (`should ask a column again that fits where a percentage height beneath it moves with
  the room`: four rows are one line, four tall, against the whole screen and two lines of
  three and one, three tall, against the six its sibling leaves). The skip is pinned where it
  is taken by counting how often the column's children are read, which is how often it is
  measured: a screen the column fits in reads them fewer times than one that squeezes it
  (`should not ask a column again that fits the room its siblings leave`).

  **What it moved (SIG-946, SIG-947).** Judged by `scripts/layout-measure.mjs` against
  `main` over the default 140,000 layouts: **7 differ, 4 better (24 cells fewer) and 3 worse
  (5 cells more)**, collisions 442,594 to 442,575, a net of 19 cells; the leaf cells drawn
  fell by 521 and the measure says to read that as such. The fuzzer's trees hold almost
  none of these cases -- a box that declares a width around a wrapping column among fixed
  siblings is what moved them -- so the sweep says the change does little to trees that do
  not have them, and nothing about the cases; the three worse are a cell or two each, in
  trees that declare a width around a wrapping column. Layout time over the sweep was +2.9%
  on this run, +5.1% on the first version's and +4.1% and +2.3% on two before it, on a
  machine others were using. On the shapes SIG-914 timed, interleaved and the fastest of eight
  rounds: a binary tree of depth ten with a fixed row at each level x0.91 to x1.08, a
  chain of twenty levels over a forty-item column x1.00 where it fits and where it is
  squeezed, a chain of ten alternating rows and columns beside a rigid box x1.05, and a
  chain whose column is under a declared width x1.2 to x1.4 -- those are asked now, so the cost
  is the second measure and not a regression. The shape review round 1 found, a wrapping
  column under rows and columns alternating with a rigid sibling at every level, is x1.2 at
  depths ten, twenty, thirty and forty. A percentage height under every holder in a chain
  of ten is x3.2, which is the skip not being taken, and is what the ticket chose: nothing
  in `examples/`, the components or the theme sheet declares a percentage height. Every
  example's suite was run with a hash of each `layoutTree()` result on `main` and on this,
  and `dashboard`, `disk-usage`, `editor`, `cloud-shell`, `hello`, `log-browser`,
  `settings` and `system-monitor` are identical hash for hash; `chat`, `file-manager`,
  `git-client` and `ts-repl` differ by as much between two runs of this as between it and
  `main`. The recordings test passes without a recording changed.

  This change added fourteen tests to `a wrapping column among siblings (SIG-914)`: eight fail on
  `main`, and the rest guard what stays or record a limit as it stands. Sabotaged one
  at a time: `escape` never written fails four, the three about a declared width and the one that keeps a column inside it; putting the
  exclusion back fails `should wrap a box that declares a width wide enough for its
  column`; the rule against escaping a declared box more than before fails its test;
  `limitRowItems()` returning at once fails the four beside a sibling that cannot give up
  room (the push, the gap, the padding and the margins); `widest()` ignoring the limit fails the same four; the container's margins, the
  gap and the container's padding left out of what it is held to fail one each; the
  percentage walk left out and the skip taken away fail one each; dropping `limit` from the
  cache key fails the same four. Two optimisations are not pinned, because nothing
  observable changes without them: a width or basis of an item's own making it not asked,
  and the walk stopping at a height in cells. Nor is `reach()` in the two comparisons: the
  rule against escaping a declared box more than before catches every tested case first.

  **Holders share a room, and are counted against one another (SIG-967).** The limit
  above left two siblings that each hold a wrapping column offering each the room the
  other leaves, in a column and in a row alike: two boxes of five rows in a screen of six
  were each offered all six, and drawn five tall for ten, and two containers in a row of
  ten were each six wide for twelve. The answer the ticket offered, counting a sibling
  holder at its narrowest, does not work for the reason SIG-914 gave for not counting one at
  its size: a holder that cannot shrink has no floor but the size it measured against the
  whole room, which is the circular figure, and one that can has a floor of the tallest
  item, so each would have been offered everything less the other's single row. What works
  is a **share**. `shareRoom()` divides the room the other items leave between the holders
  as a room is shared out when nobody should get more than they need: a holder that wants
  less than an equal share is counted at what it wants, and the rest is divided between the
  others (holders of one, six and six rows in twelve are offered five each, floored, and the
  one-row holder is not squeezed). It is the same function for a column's height and a row's
  width, with the size a holder measured against the whole room as what it wants, and the
  holders that do not fit are offered no more than there is between them, which the sum of
  everything they were offered before was not. A holder that fits is offered the whole room
  as it was, and is not asked again, and an
  answer is kept under the same two rules (not wider than the container or the first, and
  not escaping a box by more than it did), so a share that wraps a column wider than a row
  has room for keeps the one line it had. Counted where there are two holders or more
  (`holders < 2` is the old path, unchanged and allocating nothing), whether or not a holder
  can shrink: flexing decides what one that can ends up at, and its answer is the same either
  way.

  What it is not: a fixed point. A holder is offered a share of the room as the other
  holders measured it before any of them was asked again, so a holder that then wraps into
  fewer rows than its share leaves cells nobody is offered, and one that cannot be wrapped
  into its share leaves the others offered more than they will get. That is the old limit at
  a smaller size, and the cost of one round. A holder that fits and has a percentage
  height beneath it is asked again at the whole room, as it was, which is its first measure
  where nothing else takes room (review round 1 found the first version of this offering it
  what was left of the room, and two such holders came out half the height and twice the
  width; `should leave two holders that fit as they were where a percentage height is beneath
  them`); the percentage walk is what `should ask a column again that fits where a percentage height beneath it moves
  with the room` pins, and the share of a holder that fits is not pinned beside it. A share that falls between
  the widths a column can wrap to collapses every holder to its narrowest: two containers
  in a row of eleven want six each, are offered five, and both come out two wide with seven
  cells unused, overflowing downward where the row of twelve fits them. The row of ten is
  pinned and it is the same trade, not a fixed point.

  **What it moved (SIG-967).** Judged by `scripts/layout-measure.mjs` against the head
  of #905 over the default 140,000 layouts: **6 differ, 2 better (6 cells fewer) and 4
  worse (24 cells more)**, collisions 441,805 to 441,823, a net of 18 cells; the leaf cells
  drawn fell by 121 and the measure says to read that as such. The fuzzer's trees almost
  never hold two holders that share a room, so the sweep says the change does little to trees
  that do not, and nothing about the cases; the four worse were shrunk and are a cell or two
  in trees of nested wrapping boxes and `wrap-reverse`. Layout time over the sweep was +0.6%,
  -0.2% and +0.6% on three runs: noise. What a frame allocates was not measured with
  `stress-allocation.mjs`, which refuses node 24, but nothing is allocated where a container
  has fewer than two holders, which is every container of the stress workload. Pinned by
  `holders that share a room (SIG-967)` in `test/layout/layout.test.ts` and the rewritten
  `should share the room between two siblings that hold a wrapping column`: seven of the
  ten fail without it, the other three guard holders that both fit, one in a row and one
  with a percentage height beneath. Sabotaged: `shareRoom()`
  not asked for (the old answer) fails the seven, and an equal share in place of the one that
  leaves what a small holder does not need fails the three that have one.

  **A column that was kept at its lines is kept at its height, where a row held it
  (SIG-969).** The limit refuses a narrower wrap that would be wider than a row has room
  for, and keeps the one line the column had -- and flexing then took the refusal back: a
  column that can shrink is squeezed to the room its siblings leave, SIG-900's re-measure
  wraps it at that height, and it comes out in the lines that were refused, wide enough to
  push the row. The ticket offered holding the re-measure to the limit, and that was tried
  first and is wrong for a reason the probe made plain: the re-measure only says how wide the
  column is, and the column is _drawn_ by its own placement, which wraps it by the height it
  is given. A width held at two with the column squeezed to two rows drew three lines at 0, 2
  and 4 -- over the sibling the limit was there to protect, which is worse than pushing it.
  What agrees with the drawing is not squeezing the column, so a refusal under a limit
  holds the item open at its basis (`holdOpen()`: its `min-height` is its basis), and the
  column overflows the box downwards, which is the overflow the refusal chose. Not where the
  box declares a `min-height`, which is the opt-in to being squeezed it always was
  (`should still squeeze a column that declares a minimum height, which is the opt-in`).

  **Only under a limit, which is a decision.** The refusals in `makeItems()` do not all come
  from a limit: a container narrower than its column refuses too, and holding every one of
  them open was written first and is the better-looking sentence and the worse layout.
  Judged by `scripts/layout-measure.mjs` against the head of #905, over the default
  140,000 layouts: **249 differ, 113 better (887 cells fewer) and 136 worse (1,057 more)**,
  collisions 441,805 to 441,975, **a net of 170 cells worse**, with 14,115 more leaf cells
  drawn. A column squeezed and wide beside what follows draws over less than a column held
  open and tall, so the generic refusal keeps squeezing (`should leave a column squeezed
  wider than its container where no row held it`, a limit written down as one). Under a limit
  it is **46 differ with 967 in: 32 better (187 fewer), 14 worse (106 more), a net of 81
  cells better**, and 36 differ, 26 better and 10 worse, **60 better**, on its own. The
  leaf cells rose by 1,524, the taller columns being drawn. Layout time was +1.6% and +1.7%
  over the sweep, which is noise, and nothing is allocated where no row handed a limit.

  The row's own re-measure after flexing hands the item the same limit (review round 1
  found it did not: the row was sized around a column flexing could squeeze, and the column
  was placed held open, so the box was drawn over what followed it -- a fixed box nine tall
  in a row that said seven; `should size the row around the column it holds open`).

  The limit is carried to the placement for that reason: the measure and the placement run
  `makeItems()` over the same children, and one that held the column open while the other
  squeezed it was the three-lines-over-the-sibling drawing. `Item.limit` is written only
  where a row handed one (SIG-921), `layoutNode()` takes it as a parameter and
  `layoutChildren()` makes it the block's, as `measureUncached()` does from `MeasureAt`.
  It is what the measure was held to, so the holder's own margins are off it
  (`MeasureAt.limit`, and not what `makeItem()` was handed, which SIG-965 made the margin
  box): on the merge with SIG-965 the first answered with the wider one, which let a
  squeeze through that the margins did not leave room for
  (`should take the holder's margins off the limit it holds the column to`, which fails
  with the margin box).
  It is the item's own limit, and goes further down only where `makeItems()` hands any
  limit on, through a box of one child (SIG-965, above), in the placement as in the
  measure. Pinned by the
  tests under `a column inside that can shrink (SIG-969)`, each failing under a sabotage of
  its line: `holdOpen()` doing nothing fails the hold and the drawing, the placement not
  handed the limit fails the drawing, the `min-height` check left out fails the opt-in, and
  holding open without a limit fails the generic one. The limit is also written into the
  **column** branch of `remeasureLine()`, beside the row's: a box of one child around a
  column container hands its item the limit, the container asks that item again at the
  height flexing gave it, and without the limit it was counted squeezed and wide and then
  placed held open -- past the row's edge, with the box below it past the container's
  (`should hold a column a box away that a column container squeezes`, found by review
  round 1). The padding on the holder is taken off as the margins are, in `layoutNode()`
  (`should take the holder's padding off the limit it holds the column to`).

  **What the three moved together, on `main` (SIG-967, SIG-968, SIG-969).** Every figure
  above for them is against the head of #905, which is what each was written against. Merged
  with SIG-965 and SIG-966 and measured against `main` at SIG-976 over the same 140,000
  layouts: **41 differ, 26 better (166 cells fewer) and 15 worse (136 more)**, collisions
  429,726 to 429,696, a net of 30 cells better, and 1,007 more leaf cells drawn. The worse
  ones are at 80x24 (6 of 15, +39 net) and the rest are a cell or two. Layout time over the
  sweep was +4.3% and +2.3% on two runs, on a machine others were using. What a frame allocates, by
  `stress-allocation.mjs` on node 26 against `main`: **no change beyond 60 KB**, -4 KB a frame
  on `stress` and -13 KB on `monitor`. It was **+202 KB a frame, 9 rounds of 9**, before
  `remeasureLine()` wrote `limit` into its `MeasureAt` only where the item had one: the first
  version spread `...(item.limit === undefined ? {} : { limit: item.limit })` into the
  literal, which builds a second object on every call, and `#917` had not been measured
  because the script refuses node 24. SIG-921's rule is a field written only where there is
  one, and a spread of a conditional is not that.

  **A wrapping row needs no limit, because an item that does not fit moves to the next
  line (SIG-968).** The ticket asked what the row limit means where a row wraps, and the
  answer is that it means nothing there, because it is the limit's own job already done.
  The limit exists so that a holder that cannot be squeezed does not push a sibling past
  the row's edge, in a row with nowhere else to put what does not fit. A wrapping row has
  somewhere: `wrapIntoLines()` packs by each item's hypothetical size, which for a holder is
  the width its column came to, so whatever shares a line with it fits the line, and what
  does not fit starts the next one. That is CSS's answer as well -- an item is sized for
  itself, and the line break is what yields -- and the holder is then measured at what it
  needs and not at what its siblings leave, since which siblings share its line is what the
  sizes decide and a limit would have to be known before them. Checked, not argued: over every
  row width from six to fourteen, five heights, a sibling of every width to twelve, and a
  container alone, in a pair and with a column that can shrink inside it, **no item that
  shares a line with another is past the row's edge** (the test sweeps it, 1,620 layouts,
  and a wrapping row packing one cell too many fails it); a broader sweep of 6,468 with
  margins, a gap and a container one box down found none either.

  What it costs is not nothing, and is CSS's: the sibling that moves down takes a line, and
  in a row of a fixed height that line has none left, so `should move a sibling that does not
  fit to the next line, which is the limit` has the sibling at `y: 6` in a row six tall,
  where a row that does not wrap squeezes the container to two wide and keeps both on the
  line. A wrapping row's author asked for lines, and a row that should keep a holder and a
  rigid sibling together does not wrap. Applying the limit here was tried as the alternative
  and fails the same two tests (it holds the container to the two the sibling leaves, which
  is the answer for a row that cannot move it). Not a fixed point either way: a holder alone
  on a line wider than the row is the row's overflow, which a limit would not change, and
  is the container wider than its limit above.

  The cache keys on the height only for a node that reads one, which is a wrapping
  column, anything declaring a percentage height or a limit on one, and a box with no
  height of its own that holds either -- `readsHeight()`, which walks down once per node
  and keeps the answer for the pass. Every other node is asked without it, so a node is
  not measured once per height its ancestors tried.

  Measured against `main` over the same trees as the SIG-891 sweep below: 200 seeds, 100
  trees, the seven sizes, 140,000 layouts. **40,092 differ in some box, every one of
  them in a tree holding a wrapping column** -- 82,866 of the 140,000 do, counting a
  column with two children or more, and **none of the 57,134 without one differ**. The invariants with overflow allowed hold on all of them, 0
  failures before and after; the strict count went from **135,442 to 135,400**, 42
  fewer layouts reporting a box outside its parent. The layouts alone took 22.2s on `main` and 23.3s with
  this, and 22.2s and 23.2s on a second run -- about 5 to 6%, for a second set of lines in
  the wrapping columns that have any. Pinned by the
  twenty-two tests under `a wrapping column wraps against the height it has`, eighteen
  of which fail on `main` and each of which fails under a sabotage of the line it is
  there for; the four that pass there guard what stays, which is the overflow with no
  height, a column that fits, that column held open at its sum, and a single inset.

  What moves is measured against the engine on `main` over the fuzzer's trees: 200
  seeds, 100 trees and the seven sizes, 140,000 layouts. **12,152 of them differ in
  some box**, which is a lot and is the honest size of "every column's minimum": 3,820
  from the `flex-shrink: 0` half alone, and 9,158 more from honouring a declared
  `min-height` below the content's -- the fuzzer declares one on one node in five, and
  its heights are small enough that either is often the binding constraint. The
  invariants with overflow allowed hold on all of them, 0 failures before and after;
  the strict count, with overflow not allowed, went from **135,463 to 135,442**, 21
  fewer layouts reporting a box outside its parent and none more. The same sweep with
  the engine on either side took 19.7s and 19.8s: one sum replaced another.

  **What it moved, in the suite:** two `scrollIntoView` results in `scroll.test.ts`,
  the pair the SIG-277 entry predicted -- the inner and the outer clipping level were
  squeezed to one row, under the two and three they declare, and are now their
  declared sizes, so `[6, 8, 2]` is `[5, 7, 4]` -- and three `MarkdownViewer` tests,
  which were a defect of the **component** and not of this. `hanging()` declared
  `min-height: 1` so that an empty item or quote is still a row tall, and the
  column's minimum used to ignore a declaration under the content's, so a list item of
  three rows could not be squeezed to one by anything. It can now, as it can in CSS, and
  the viewer's scroll content shrinks to its minimum: items drew over each other
  (`• threeoom it is given`). A floor is `min-height` only where there is no content to
  be the minimum, which is the empty body; a body with blocks is as tall as they are.
  Reading `min-height: 1` as a floor that the content may exceed is not something this
  engine can say, and it is the only declared minimum above `0` in `src/`. The examples
  declare a few as floors on a flexible panel (`dashboard`, `git-client`); their suites
  and their recordings are the same before and after.

- **A size is a whole number of cells, `0` or more, and an entry point that is given another
  refuses it by name (SIG-981).** `measureSubtree()` and `layoutTree()` took any number --
  `-1`, `NaN`, `Infinity`, `10.5` -- and the arithmetic answered: `NaN` came back as a layout
  of `NaN`s, a fraction wrapped a text at a width the box would not have, and a negative width
  was zero with nobody having said so. What each is: **`0` is a size**, a screen no cells wide,
  which `components/pane.ts` really asks about (`at?.width ?? 0`) and the layout fuzzer draws at
  `0x0`; **`Infinity` is refused** although the measure happens to answer it, because
  `no limit` already has a spelling on each axis -- a height left out, and a width that is large
  -- and a percentage of `Infinity` is a box `Infinity` wide that nothing downstream can place;
  a fraction and a negative are refused because a cell is not divisible and no room is not
  negative. The error is a `RangeError` with the code `SIGIL_LAYOUT_SIZE` and a sentence that
  names the argument -- `availableWidth`, `availableHeight`, `opts.width`, `opts.height` -- and
  what it was, and `layoutTree()` agrees with `measureSubtree()` because both go through
  `checkSize()`. A value that is not a number at all, from plain JavaScript, is named by its
  type and not echoed.

  **It is a coded diagnostic although a function checking its own argument is not one**
  (`src/signals/AGENTS.md`: `runApp()`'s `quitKey` stays a plain `TypeError`). The ticket asked
  for the code and this one has what that rule says those lack: a repair guide beyond the
  sentence, since a size that came out of arithmetic wants rounding and one that meant
  `no limit` wants the argument left out. It is the first and only layout code; the
  deep-tree `RangeError` above is a limit and stays plain.

  **The check is at the two entry points and never in the measure.** `checkSize()` is two or
  three comparisons per call, once per `layoutTree()` and once per `measureSubtree()`, which
  is a few of each per frame -- `measure()` and `layoutNode()` beneath are handed numbers the
  engine made from whole ones and are not asked. The two callers that hand it a size that
  was measured round it up first -- `layoutInto()` in `renderer/layout-pass.ts` and the growth
  pass of `renderToLines()` -- because the engine does not make every number from whole ones: a
  `raw` element's `measure` is the app's own and may answer half a row, which the callers passed
  on unrounded and `layoutTree()` now refuses (found by review). A `NaN` from such a measure
  reaches the error too, by the caller's name, where it was laid out as `NaN` before; it is the
  app's bug and now says so. `renderToString()` given a non-finite width or height threw a bare
  `Invalid array length` before and throws this now, which names `measureSubtree()` or
  `layoutTree()` rather than the option the caller wrote -- not worse, and not a path worth a
  second check. Otherwise the pane reads a box's own width and the renderer's backend sizes are the terminal's. Measured with
  `scripts/layout-measure.mjs --base-ref origin/sig-979-measure-height --seeds 20`, 14,000
  layouts: 0 differ in any cell, and the time was 1.85 s against 1.88 s (1.8%, which is the
  noise of one run; the layouts are the fuzzer's and include the `0x0` size).
  `test/layout/size.test.ts` holds both entry points to each bad value and to `0`, and a
  site in `test/diagnostics-sites.ts` holds the code to the table and the guide.

- **The flexed cross size _replaces_ what the per-child loop found rather than
  being a floor over it.** `Math.max` of the two was the first spelling and it is
  the wrong one, because the loop answers a different question: it reads each
  child's measured height unclamped, while an item's cross size is clamped to that
  child's own `max-height`. A floor therefore measured a row six rows tall around
  a box the placement puts at one, which is the disagreement being fixed, pointing
  the other way. `should honour a max-height the placement honours rather than
  measuring past it` is the guard, and it fails if the `Math.max` comes back.
- **And the reported _minimum_ comes from the same pass, because it is the same
  question with `minHeight` in place of `height`.** `crossMax >= minCrossMax` used to
  hold by construction and with the cross size replaced it does not, so the minimum
  had to be settled too -- and getting there took three spellings, each wrong in a
  direction the previous one was right about. A `Math.max` of the flexed cross and the
  loop's kept a `max-height: 1` over a six-row text reporting `minHeight: 6` beside
  `height: 1`, and a column parent clamps a child's basis **up** to its automatic
  minimum, so the row was placed six rows tall by the very number the pass had just
  corrected. A `Math.min` of them went the other way: two nineteen-column texts in
  twenty columns are one line each before flexing and two rows each after, so the row
  reported `height: 2` and `minHeight: 1`, and a column of `height: 1` squeezed it to
  one row around two rows of text. A clamp on one line and a replacement on several
  was the third, and it was a band-aid over both.

  What settles it is asking each item how short it can be **at the width it was
  given** -- which is what `crossSize` already asks about the height -- and summing
  that per line. So `Item.minCrossSize` sits beside `crossSize`, `remeasureLine()`
  writes both from one measurement, and the special case is gone. Per line rather
  than over every item, because a line cannot be shorter than its own
  shortest-possible tallest item and the lines stack: three one-row items on three
  lines cannot be one row. Both failures above and the multi-line floor are each
  pinned by a test, and each of those tests was written after a sabotage found the
  assertion missing.

- **What it costs is about a tenth of a render, and getting that number took three
  measurements because the first two were taken on a busy machine.** Six alternating
  rounds, forty iterations each, of a sixty-entry help screen and a two-hundred-row
  table: the help screen goes from **10.45ms to 11.46ms** median and 8.06 to 9.11 at
  its fastest, and the table from **5.03ms to 5.49ms** and 4.50 to 4.88 -- **+9.7%**
  and **+9.1%** on the median. Both rows now build items and run the flex resolution
  twice over, once to be measured and once to be placed, and the table pays it six
  hundred `nowrap` cells at a time.

  Interleaved rather than batched, for the reason the style-shaking measurement
  records -- and interleaving was not enough. An earlier run of the same interleaved
  script, with a fuzzer and a review agent running beside it, reported **+2.1%** for
  the help screen and **+12.7%** for the table: the help cost understated by a factor
  of five and the table's overstated, from one run, with alternation already in place.
  What said so is the absolute numbers, which were four times the ones this file
  already records for the same two workloads -- so the check is not "did I alternate"
  but "does the baseline agree with the baseline", and the version to trust is the one
  where a sixty-entry help screen is about 10ms rather than about 45ms.

- **The cache can hold `2^depth` widths per node in principle, and tens in
  practice.** A row measures each child at the content width and again at the share
  flexing gave it, and a child row repeats that for both -- so a leaf under `d` rows
  of genuinely distinct fractions is measured at `2^d` widths. What collapses it is
  that the fractions repeat: a fixed sibling gives `{W, W-k, W-2k}` and uniform
  halving gives `{W, W/2, ...}`, which is one new width per level and a hit after
  that. A help screen is a column, a row, a paragraph row and its words -- depth
  four, and the widths are the terminal's, the description's share, and each word.
  Written down rather than bounded, because the bound would be a cap on a cache
  whose whole job is to be complete for one pass, and the workload that needs one is
  not a screen this engine is asked to draw.
- **`makeItem()` takes a `Block` rather than a `Box`, because its second caller
  knows less about the containing block.** The placement knows all of it: the
  content box is settled, so a percentage on a child resolves against it and the
  width handed out is the width the child gets. The measure may be sizing a node
  whose own width is still a guess, and a `Box` cannot say so -- its `height` is a
  number and the measure has none. So `Block` carries the width, the height, what
  a percentage resolves against, and whether any of it is settled; `width` and
  `containing` are the same number for the placement and part company in the
  measure, for the reason `MeasureAt` already carries at length. `remeasureLine()`
  grew a `definite` argument for the same reason, since a share of a guess is a
  guess.
- **One `makeItem()` per child, and one measure with it.** The per-child loop used
  to take a measure of its own at `inner` while `makeItem()` takes one at
  `inner - margins`, which is the width the child is really placed at -- so a
  margined child was measured **twice, to two answers**, and the parent sized itself
  by the one the placement does not use. The loop reads `item.measured` now, which
  makes the two agree and costs a measure rather than adding one. `Item.measured` is
  stale the moment `remeasureLine()` has run, which is why nothing reads it past the
  flex resolution and why it says so on the field. A consequence of sharing
  `makeItem()` rather than the point of it, and it moved no test.
- **The fuzzer is what says the whole of it is safe, and it is read as a diff rather
  than as a pass.** 140,000 layouts -- 200 seeds, 100 trees, seven sizes -- run over
  the same corpus with `main`'s engine and with this one: **zero** invariant failures
  either way, and the strict count, which includes the legitimate overflow this file
  records 41,038 of 42,000 layouts producing, went from **135,603 to 135,485**. So the
  change removes 118 real overflows and creates none. A pass on its own would have
  said almost nothing here, because the invariants were already clean on `main`; what
  carries the argument is that the one number that moved moved the right way.
- **The width limits are applied in `measureUncached()` and nowhere else,
  because that is where the width they are a percentage _of_ is.** The callers
  hand it the containing width and what is settled about it; clamping at the call
  site as well resolved a `max-width: 50%` against the ten it had just produced,
  so the text wrapped at five and was placed at ten -- the same defect the clamp
  exists to fix, one level along. Neither clamp alone does that, which is what
  made it worth a third review round.
- **`measure()` takes a width to lay content out in and a block to resolve
  percentages against, and they are two arguments because they are two
  questions.** One argument answering both was `MeasureAt`'s reason for existing.
  They are the same number for an ordinary child and they part the moment a limit
  binds: a node whose `max-width` narrowed it wraps at the narrowed width, while
  its `width: 50%` still means half of the block that contains it -- so one number
  could only ever be wrong about one of them, and each caller had picked which.
  Three defects were that one shape. A `width: 10` under a `max-width: 6` was
  drawn six wide with its text wrapped for ten, so a six-row text came out three
  rows and half of it was gone. `makeItem()` resolved a child's `50%` against the
  content box and handed the measure the room left after that child's margin, so
  one declaration meant ten in one line and eight four lines down. And the root
  resolved `width: 50%` against the eight its own `max-width` left it, in forty
  columns, and wrapped its text at four.
- **A percentage against a containing block that is not settled is `auto`, and
  that is the same rule as "only a limit in cells is honoured while measuring",
  reached properly.** `MeasureAt.containing` is `undefined` rather than a number
  while an ancestor is still sizing itself, so every percentage on the node reads
  as `auto` there -- which is CSS, and which is what keeps one node from being
  measured twice to two different answers. The old spelling picked cells because a
  cell limit is the one that cannot move; this says why. What it does not buy is
  agreement between the two passes, and nothing non-iterative can: an auto-width
  column sizes itself around a child measured without the child's `max-width: 50%`
  and then places that child at the nine the percentage comes to, four rows deep
  where the column is two. That overflow is the one every browser produces, and it
  is the better of the two answers available -- the height used to be measured at
  eighteen and the box drawn at nine, so two rows of text were lost with nothing
  to show for it. What closes it for one level of nesting is the re-measure below:
  once flexing has settled an item's main size, the subtree is measured again with
  that size as a _definite_ containing block, the `50%` resolves to nine, and the
  column comes out as tall as the four rows the text needs there. One round of the
  iteration this entry said was needed, taken where the width stops being a guess.
  Pinned by `should lay a percentage-limited text out at the width it is placed
  at`.
- **A container that wraps is measured as the lines it wraps into, and there is
  one function that decides what those lines are.** `flex-wrap` was honoured when
  a line was packed and ignored when the box was sized, which is the same defect a
  property that parses and does nothing is: every auto-sized wrapping box came out
  one line deep with its other lines drawn outside it, and a paragraph -- a
  wrapping row of one-word items, which is how inline styling is expressed here --
  was the case that found it. A _row_ here: a wrapping column packs against a height,
  which is only sometimes known, and has its own paragraph under SIG-891 (SIG-895).
  The smallest such a container can be on its main axis is its least squeezable
  single item rather than the sum of them, because everything else can be pushed
  onto a line of its own (`minimumMain()`, since SIG-900: it was the widest item at
  the size it asks for, which holds a box that could shrink to nothing).

  `packLines()` used to be the measuring twin of `wrapIntoLines()`, kept separate
  because the two were handed different things -- one had `Item`s with resolved
  bases and the other had the sizes the measure had just taken -- while following
  one rule. Four things had to match the placement or the measure was a different
  answer to the same question, and each was wrong once: the gap _between_ lines is
  reserved, or a `row-gap` comes out a row short per break; the packing is by
  `flex-basis` rather than by content, or a `flex-basis: 40` child with three
  columns of content is packed at three and placed at forty; it is in `order` order
  rather than source order, or the same three children wrap into two lines and are
  placed into three; and the minimum it clamps with is the placement's --
  `declared ?? automatic`, not the larger of the two, since a `min-width: 0` on a
  word is a declaration the automatic minimum does not get a say in.

  That twin is **gone**, and the reason it existed went with SIG-125: the measure
  builds real `Item`s now, so it calls `wrapIntoLines()` itself and there is
  nothing left to keep in agreement. All four rules above still hold and are now
  held in one place, which is the strictly better version of holding them twice.
  The one number the two spellings shared is `hypotheticalMain()` -- a basis
  clamped to its own limits plus its margins -- which is read by five callers now
  and so is written once: `wrapIntoLines()`, a wrapping row's size and its minimum,
  and both of SIG-126's contributions, since an item that can neither grow nor
  shrink ends up exactly there.

- **The re-measure at the used width is every item's, not only a text's.** A box
  whose children wrap has the same dependency a text does -- its height is a
  question about its width, and the width is not known until flexing has settled
  -- so `remeasureLine()` asks any item with children as well as any item that
  measures. A childless box is the one case skipped, because its height cannot
  move. Left to texts alone, a paragraph came out one line tall: measured at the
  `flex-basis: 0` it starts from rather than at the remainder it was given.
- **A `measure` node reports its declaration rather than its content.** The
  `node.measure` branch reports `declaredWidth ?? content` and
  `declaredHeight ?? content`, with `min(content, declaration)` for the automatic
  minimums, the way the two branches below it already did. What an ancestor
  sizing itself around a node needs is the size the node will be _placed_ at, and
  `makeItem()` places it at its declaration: a `width: 10` text whose content
  wraps to five reported five, so an auto-width column measured itself five wide
  and drew the child outside its own box.
- **Percentage lengths are rounded per box, and no per-box rule can make siblings
  add up.** `resolveLength()` rounds -- `50%` of five is three -- and the reason
  recorded for it, that two boxes at 50% should still fill the row, is not
  something rounding can deliver: each sibling rounds on its own, so the two ask
  for three each in a five-wide row. What rounding does buy is that a percentage
  never collapses a box that asked for most of a cell: truncation makes those two
  two cells each and leaves a hole, and makes `10%` of five nothing at all. The
  row is put back to exactly full by the _shrink_ pass, which does go through
  `distributeCells()` -- three and three become three and two. Where the items cannot
  flex the overflow is real and `checkInvariants()` says so. `distributeCells()` is
  not available here: it hands out one total across weights that partition it,
  and a percentage is not a partition -- siblings' percentages need not sum to
  100%, cross sizes and limits and margins overlap rather than divide, and the
  same declaration is read once while measuring and again while placing, where
  the line it would be distributed over does not exist yet.
- **Pictures cannot check containment, so `checkInvariants()` does.** The picture
  helper paints later nodes over earlier ones, so an overlap is invisible, and it
  bounds-checks against the grid, so anything placed past the edge does not
  appear at all. A fuzzer found five hundred containment violations that
  forty-two picture tests had no way to see.
- **The fuzzer is committed, and it allows overflow rather than checking
  containment.** `test/layout/random.ts` generates trees and shrinks a failing
  one back down; `layout-stress.test.ts` runs five seeds of two hundred on every
  save and prints a seed and a minimal tree, written as the `box()` and `text()`
  calls that build it, when one breaks. The entry above is why it exists and is
  also why it is written down twice: the first version of it was run once, found
  its bugs, and was never committed, so the line saying a fuzzer had found five
  hundred violations described a file that did not exist for as long as anyone
  read it. Containment is the invariant it leaves alone, which is a measurement
  rather than an oversight: 41,038 of 42,000 random layouts escape something,
  because a word longer than the room is an automatic minimum that cannot shrink,
  a declared height in a shorter parent has no axis to flex on, and a `min-width`
  beside a sibling's is a pair of constraints with no solution. Every one of
  those that was shrunk and read was legitimate overflow, which is what CSS does
  and what the `overflow` option exists for -- a check that fires on what the
  engine is supposed to do is a check somebody deletes. What it does check holds
  unconditionally: no negative boxes, siblings clear of each other, and
  `checkPacking()`.
- **A zero-area box is not excused the overlap check, though nothing can be
  painted over one.** `apart` is false against a degenerate rectangle whatever
  sits where it is -- no edge of it is past any edge of anything -- which reads
  like a hole in the check and is its sharpest edge: four of the five defects the
  fuzzer found arrived as a zero-area box reported inside a sibling, and
  loosening the rule to match the intuition would have hidden all four. They were
  one bug, the entry below, rather than the harness artifact they looked like.
  Once it was fixed the strict rule fired zero times in 70,000 layouts.
- **A layout change is judged by what it draws over, which is one number, and
  `scripts/layout-measure.mjs` computes it (SIG-910).** SIG-895 and SIG-900 each judged
  a change by laying the fuzzer's trees out on `main` and on the branch, each with a
  counting script of its own, and SIG-900's two counts disagreed: the **escape** count
  (cells outside the parent, or shared with a sibling) said 27,313 layouts better and
  4,618 worse, the **overlap** count (cells shared by any two leaves) 3,658 and 3,667.
  Neither script was kept, so the next ticket would have argued about which to write.

  **What it counts is collisions: the cells that two or more leaves occupy at once.** A
  leaf is a node with no children, which is where the painter puts content, and its
  cover is its border box less what a box above it clips (the padding box of anything
  whose `overflow` is not `visible`). Cousins count, and so does a parent's sibling's
  child -- which is what the sibling check in `checkInvariants()` cannot see. A node that
  is out of flow (`absolute`, `fixed`, or `relative` and moved by its insets) starts a
  group of its own, so its leaves are checked against each other and not against the
  flow it floats over, which is what it is for; two overlays are not charged against each
  other either. A box with no area holds no cell. A layout is better when its collisions
  fall and worse when they rise, and it is read by cells as well as by layout, because
  one says how often and the other how much: a change better by one cell in a thousand
  layouts and worse by a hundred in ten is not a good change.

  **Why that is the defect, and escape is not.** `render()` paints later nodes over
  earlier ones, so two leaves in one cell look like one, and the one underneath is gone:
  nothing a reader can do recovers it. A box wider than its parent is a different thing --
  CSS calls it overflow and produces it on purpose, everything in it is still drawn
  somewhere, and the fuzzer's own docblock records that 41,038 of 42,000 random layouts
  escape something legitimately. The escape count charges a box for being honestly as wide
  as its content, so a change that makes a measure agree with its placement scores worse by
  it for moving content out of a box that was too small and into one that holds it. That
  is the reason it was the count the two disagreed on, and it is not what this number
  is for. Escape is not reported.

  **What it cannot see, and what is done about the first.** A change can lower collisions
  by shrinking what is drawn, and a box of no area collides with nothing. The tally
  carries `content`, the cells the leaves take between them, which the report prints
  beside the collisions, and a change that lowers it is read as such rather than as a gain
  (SIG-911 raised it 1.5%, which is the opposite). It is not a second measure and is not judged.
  The rest is not seen: blank space, a border or padding drawn over, content clipped away
  (which is overflow, not a collision), two overlays on each other, and what is off the screen:
  a leaf's cells are counted wherever the layout put them, so a change that moves content
  past the edge lowers `content` and is read as that (SIG-948 below). Those are cases for
  a picture test.

  **A clip is carried down the tree, and an out-of-flow box is clipped by it (SIG-945).** The
  measure used to say it did not see "an out-of-flow box whose containing block is outside a
  clip that its ancestors apply", which read as the measure disagreeing with the renderer.
  It does not: `arrange()` hands every child the clip of its **tree** ancestors, whatever the
  child's `position` is, so the renderer draws an `absolute` or `fixed` box cut by an
  ancestor that is not its containing block, and `tally()` does the same -- the renderer was
  asked rather than read. CSS would not clip it there, and that is the difference to know:
  the layout is placed against the containing block (above) and **clipped by the tree**.
  `should count the cells of an absolute box whose containing block is outside the clip that
  the renderer draws` and its three neighbours (a containing block inside the clip, a box
  placed beyond the clip, a `fixed` one) draw a fourteen-wide word through a six-wide clip
  with the real renderer and compare the cells it drew with the leaf cells `tally()` counts;
  not clipping an out-of-flow box in `tally()` fails all four. **No figure quoted from the
  measure moves**, because nothing in it changed. What it would have been under CSS's rule
  was measured to see what rides on the choice: the fuzzer's trees put an out-of-flow box
  past a clip often enough that 23,372 of the 140,000 layouts count different leaf cells
  (the base engine alone: 23.2 million cells become 24.5 million, and 91 layouts change in
  collisions), but SIG-914's comparison does not move -- the same 43, 29 better and 14
  worse, the same net of 47 collisions, and a net fall in leaf cells of 2,850 where it is
  2,976. So the verdicts the measure gives are robust to the rule and the absolute totals
  are not, and the totals are what a figure in an entry should not be compared across. If
  the renderer should follow CSS here (a `fixed` status line inside a clipping pane is
  cut by the pane today), that is a change to what an app draws and is the renderer's, and
  the measure follows it by the one line this test fails on.

  **The command.** Build both checkouts, then
  `node packages/sigil/scripts/layout-measure.mjs <base> [<head>] [--seeds N]
  [--trees N] [--show N] [--fell N] [--size WxH] [--class NAME]`. `<head>` is the checkout the script is in where it
  is left out. `--fell N` is `--show` for the leaf cells: the first N layouts the head
  draws fewer of, cut down, which is the question a fall in `content` raises. Each side is laid out by its own `dist/` over trees generated once, so they differ
  in nothing else: by default the fuzzer's shape and its seven sizes over 200 seeds of 100
  trees, 140,000 layouts, in about a minute. `--show N` prints the first N layouts the
  head is worse in, each cut down by the shrinker to a tree that still is, as the `box()`
  calls that build it. The report gives layouts better and worse with the cells each
  way, the net, and the time. The time is the layout calls alone with the two engines
  taking turns on every layout, and it is still a ratio and not a figure: two runs of
  this pair on a busy machine read +7.1% and -2.4%, so read it across several. It is
  `test/layout/measure.ts` that counts (type-only imports, so that node reads it as it
  is, and so are `random.ts` and `tree.ts`), `tree.ts` that builds a tree from whichever
  checkout's `declare()`, `stringWidth()` and `wrap()` it is handed -- `helpers.ts` binds
  the same builders to `src/`, so the two sides cannot measure a text differently --
  and `packages/cli/test/layout-measure.test.ts` that runs the script against a stand-in
  checkout whose boxes are all on the origin, in both directions, to show that it sees a
  difference and in which direction.

  **`--base-ref <ref>` builds the base itself (SIG-943).** `node packages/sigil/scripts/layout-measure.mjs
  --base-ref origin/main [<head>]` replaces the checkout made and built by hand: the ref is
  checked out **detached** in a temporary worktree (so there is no branch to leave behind),
  `pnpm install --frozen-lockfile --prefer-offline` and a turbo build of `@ttylabs/sigil`
  are run in it, the script runs itself on that checkout and the head, and the worktree is
  removed. `scripts/base-checkout.mjs` is the lifecycle. **It is removed however the run
  ends**: the work returning, the work throwing, a failing step (whose last thirty lines
  are in the error), a `process.exit()`, and `SIGINT`, `SIGTERM` and `SIGHUP` -- the
  last three being why the measure runs as a **child**: it is one synchronous loop, in
  which a process hears no signal, so a `Ctrl+C` would wait out the minute and a
  `SIGKILL` after it leave the worktree behind. The parent is idle while the child runs,
  stops it, removes the worktree and raises the signal again with no handler in the way, so
  the exit status is the signal's (130 for `Ctrl+C`). A ref that names no commit is one
  line, before anything is made. The head is not built for you: it is the checkout the
  script is in, which is what is being changed, and `<head>` still names another.

  **The build is reused, and the worktree is not, and that is the answer to "reuse it".**
  A second run against one commit pays for an install (a few seconds with a warm store) and
  gets its `dist/` from turbo's cache, which is keyed by what the build reads and shared by
  every worktree of the repository: measured, a cold build took 44 s and the same
  commit built in a second worktree was `FULL TURBO` in 108 ms, and a whole `--base-ref` run
  with nothing to sweep took 3.4 s. A copy of `dist/` kept by the script would be a second cache beside
  that one with its own idea of when it is stale, and a directory kept between runs is the
  one thing the promise not to leave one behind could not be kept with. `git worktree
  prune` is run only when `git worktree remove` could not unregister it, because it drops
  every checkout whose directory is missing and another one on an unmounted disk is not
  ours. `--base-label` is what the child is told to call the base, so that the report says
  `dc80e4c2` and not a path that no longer exists. Pinned by
  `test/scripts/base-checkout.test.ts` over a real repository with the install and build
  swapped for a line of node: the worktree list, the branch list and the directory after a
  return, a throw, a failing step, `SIGINT` in a step and in the work, and `SIGTERM`.
  A clean-up that cannot remove the directory (a read-only one, as a Windows file held by
  a stopped build may be) says so on stderr and never replaces what was in flight; a step
  that ended because it was stopped does not report a failed build. Sabotaged: a `finally`
  that does not clean up fails three, no signal handlers fail three (`SIGINT` in a step and
  in the work, `SIGTERM`, `SIGHUP`), no `exit` listener fails the `process.exit()` test,
  a clean-up that throws fails the one for a read-only directory, and a stopped step that
  reports a failure fails the one for `SIGINT` in a step. The signal tests are skipped on Windows, where a signal is a termination and no
  handler runs; `Ctrl+C` there is the console's and was not exercised.

  **A sweep is reported per size, and `--size WxH` measures one (SIG-976).** The corpus is
  seven sizes, six of them from 0x0 to 40x12 and one at 80x24, so the one total at the top
  is mostly small screens, and a change that matters at 80x24 is a few layouts in it. SIG-971
  wrote a throwaway filter to read its sweep per size; this is that. After the lines above,
  which are exactly what they were, the report prints a `by size` table: for each size the
  layouts compared, better and worse, the cells each way, the net change in collisions and
  the net change in leaf cells, and an `all` row. Both are `compare()` over a set of
  layouts, the row over one size's and `all` over every one, so the rows are not summed into
  the total and `should break the sweep down by size` reads that they agree with it and
  with the `better` and `worse` lines. `--size 80x24` generates the same trees (the seed
  and the shape draw them, and the size does not) and lays them out at that size alone, so
  its figures are the `80x24` row of the whole sweep to the digit, which a test also reads --
  and costs a seventh of the time. It has no `all` row, being its own total.

  **A size the corpus does not have is measured, and says so; it is not an error.** The
  corpus is what the fuzzer lays out, and the questions `--size` is for are often about a
  size it does not hold (120x40, a terminal somebody uses), where an error would send the
  reader to edit `CORPUS_SIZES`, which the fuzzer reads too. What it costs is that a typo
  (`80x42`) measures something rather than failing, so the header names the size and says
  `which is not one of the corpus's` -- and a sweep at a size off the corpus is not
  comparable with a figure quoted above, which is a fact about where it was run. What is
  an error is a spelling that names no size: `80`, `80x`, `-1x5`, `8.5x4`, `80 x 24`,
  `80X24` and an empty value are each one line, before any checkout is read, rather than
  a smaller size or a sweep of nothing. A zero is a size, as the corpus's `0x0` is. It is
  one size and not a list: a second is a second run, and the table is how two are read side
  by side. It is forwarded as typed to the child that `--base-ref` runs, and was checked
  through one such run: `--base-ref HEAD --size 80x24` reports one size.
  There is no upper bound, so a size of thousands of cells a side is a very long run, and
  past a few tens of thousands a side the `content` figure overflows the `Int32Array` it is
  stored in and is wrong: neither is a size a screen has, and a cap would be a number somebody
  chose. A repeated `--size` takes the last, as every option of the script does.

  **A class of tree beside the corpus: `--class column` (SIG-987).** The corpus draws a
  wrapping column of texts beside a sibling that can shrink in about one tree in twelve
  (171 of 2,000 by `tree-classes.test.ts`'s own count) and a parent too short for it in
  hardly any layouts, so SIG-983's change to a wrapping column's minimum moved **5** of the
  140,000 and an earlier reading of it was mostly one degenerate tree. `--class column`
  draws `generateColumn()` in `test/layout/random.ts`: one wrapping column of two to five
  children, mostly texts, among one or two siblings of a size of their own, a third of which
  are held at it, in a root that is mostly a column. About 47 trees in 100 have the shape,
  against 8.5 in 100 of the corpus's. Over the same seeds, trees and sizes, **PR #925's
  head (`e4edaa93`) against SIG-983's (`f3015e01`)** moved 5 corpus layouts (5 of 20,000
  trees) and **820 of the column class's 140,000 (768 of its 20,000 trees)**: 802 better,
  18 worse, 3,450 cells fewer and 88 more, net -3,362 collisions, which is the change the
  corpus could not judge. The sizes carry it unevenly -- 546 better at 13x6 and 229 at 7x4,
  where a parent is short of a column's height, and none at 0x0, 1x1 or, but for one, at
  80x24 -- because the class uses the corpus's seven sizes rather than ones of its own, so
  that `--size` and the `by size` table mean what they do everywhere else.

  **It is an option and not more trees in the corpus, and the corpus is the default.** Both
  answers to the ticket keep the existing trees identical, and this is the one that does
  not make the question "which figure is this" harder: a default sweep draws exactly what
  it drew, so every figure in this file reproduces, and `should draw the corpus class
  exactly as the fuzzer always has` pins a hash of 400 trees so that a change to
  `generate()` is made on purpose. The column class's trees are pinned the same way, because the
  figures above are over them and an edit to `generateColumn()` would make them unreproducible. Mixing the new class into the 140,000 would have moved
  every one of them and mixed a narrow class into a broad one, where a change that fixes the
  narrow one reads as a wash across both. The class is therefore **reported separately**:
  the header ends `, column trees`, where the corpus's header says nothing, so a pasted
  report says which sweep it is, and the two are not summed. It is a function of its own
  rather than a second `Options` for `generate()` because its trees are a shape and not a
  mixture of properties, and `TREE_CLASSES` is the table the script reads, so a third class
  is one entry. **A change to how a wrapping column is measured is judged by both sweeps**,
  and a ticket's figures name which: a sweep of the corpus alone is what could not see this
  one. The class is not in `layout-stress.test.ts`: that suite asserts invariants over
  trees nobody thought of, and this one is a measuring tool for a thing somebody did.

  Run on a sabotaged copy of `dist/` (`space-between` left to put everything at the
  start), 140,000 layouts against this checkout: 200 better and 431 worse overall, and at
  80x24 alone 31 better and 106 worse, 244 cells fewer and 860 more, net +616 collisions
  of the +1,647. The sizes differ in what they say -- the net leaf cells there are +1,428
  of +2,525 -- which the total is not able to.

  **How a change is judged by it.** Net collisions fall and the cells made worse are
  fewer than the cells made better is an improvement; either of those failing is a
  change that needs a reason, and the worse layouts are sampled with `--show` and read,
  as SIG-900's were, because a count says how many and not whether they are the
  price of something. There is no threshold: a change
  that trades a few cells of collision for a layout that is right in the common case
  says so in its entry, with the figures.

  **Run on SIG-900's own change (`e25baa74` against `e0cbbd5b`), to see that it says
  something definite:** 5,619 of 140,000 layouts differ, **2,881 better (22,925 cells
  fewer) and 2,738 worse (19,244 cells more)**, 460,139 collisions to 456,458 -- a wash
  by count and a net gain of 3,681 cells, 0.8% of the collisions there are. That is the
  overlap count's own reading of it (a wash by count, a small gain by cells) and not
  the escape count's, which is the point. The figures are not SIG-900's 3,658 and 3,667,
  because its script is gone and this one clips and groups where that did not say;
  the recorded numbers stand as what they were measured with.

- **A line's cross size is taken after its text has been re-measured, not
  before.** The two rules above -- a line is as tall as its largest clamped item,
  and a text is re-measured at the width it actually got -- were true in the
  wrong order: the re-measure ran in `placeLine()`, which is after
  `lineCrossSizes` had been read off `item.crossSize` and after the cursor had
  been walked from it. So a wrapping row whose first text wrapped to two rows at
  the width flexing gave it stayed a one-row line, and the next line was placed
  on top of that text's second row. `remeasureLine()` does it between
  `resolveFlexible()` and the line's cross size instead, and `placeLine()` reads
  the height back off the item rather than measuring again, so the height a line
  was sized for and the height its item is placed at cannot come to disagree.
  `stretch` still takes the larger of the room and that height for an item that
  measures -- a text's rows past the bottom of its box are lost, while a box
  crushed by `stretch` merely overflows with its children -- and that is a row's
  rule only, since a column's cross size is its width and stretching is entitled
  to widen it. Found by the fuzzer, through a hundred and nine hand-written tests
  that never put a text that wraps on a line that wraps.
- **A percentage of an unknown size is `auto`.** What CSS does, and what keeps a
  column layout from resolving heights against nothing.
- **`min` wins over `max` where they conflict**, as in CSS, which is what stops a
  box collapsing below its content when a stylesheet says something impossible.
- **A node's size is settled by whoever placed it, and `layoutNode()` never
  clamps it again.** `makeItem()` resolves a child's `min` and `max` against the
  containing block -- the parent's content box, which is what a percentage is
  _of_ -- and the flexible resolution clamps to them; `layoutTree()` does the same
  for the root, whose containing block is the space it was given. Clamping a
  second time on the way down read the same declarations with less to go on, in
  two ways. A percentage resolved against the size just handed out, so a growing
  item under `max-width: 50%` in a ten-wide row was clamped to five, and the five
  was then read back as the base and clamped to three. And `min-height: auto`
  resolved to no minimum at all, because that one lives in a measurement only
  `makeItem()` takes -- so a `max` beat a minimum that is defined to beat it, and
  a three-row text came back one row tall. Either way the box was smaller than
  the hole its siblings' positions had already reserved, which is a gap nothing
  declared and which containment cannot see: a shrunken box is still inside its
  parent and still clear of its siblings. `checkInvariants()` checks the
  observable half instead -- adjacent items on a packed line abut, so a box that
  did not fill its hole moves its neighbour -- because the allocation itself is
  not in the result, which leaves an only child and the last item on a line
  uncovered.
- **The root is measured at the width it has, against the block it was given.**
  Both numbers are needed and they are not the same one: a root `width: 50%` under
  a `max-width` of eight, in forty columns, means half of forty asked for and
  eight received, so the percentage resolves against forty while the text wraps at
  eight. Every candidate for a single argument was wrong -- the clamped width
  wrapped the text at four, and the unclamped one reported a height for a box it
  would not have. This is the case that named the defect, and the entry it
  replaced said the fix "means `measure()` taking a used size as well, which is
  every caller": it was, and it is.
- **What a pass allocates per item is the item, its measurement and little else
  (SIG-381).** On SIG-290's stress workload the layout was about 16% of what a
  frame allocated, in `makeItem` 5.5%, `measureUncached` 4.7%, `margins` 3.0% and
  `remeasureLine` 2.4%. Four things went, each giving the same answer it gave
  before, and together they were about 2.8 MiB of the 7.3 MiB a frame lost --
  22.1 MiB to 14.8 MiB, the rest being the cascade's, under "Stylesheets and the
  cascade" in `src/style`. Measured one after another with the heap profiler on
  node 26.10.0, so these are the steps rather than separate trials:

  - **A box with no margins shares one frozen `NO_MARGINS`** (about 0.7 MiB).
    `margins()` built two objects and a closure per item per pass, and nearly
    every box has none. "None" is all four a plain `cells` zero by `Object.is`,
    so a `-0` margin still gets an object of its own and keeps its sign. Frozen
    so that the day something writes to an item's margins it throws rather than
    moving every box.
  - **The items are sorted by `order` only when they are out of order**, which
    nobody's are unless an `order` was written: a stable sort of a sequence
    already in order is that sequence, and the copy and the sort's own scratch
    were paid per container per pass. `placementOrder()` hands back the array it
    was given, which is safe because nothing writes to it -- the lines are built
    from it and flexing writes to the items. "In order" is asked with the sort's
    own comparator rather than with `>`, which compares two strings as strings:
    a hand-built node with `order: '10'` before `'2'` was sorted by the
    subtraction and would have been left alone by the `>`. With `largest()`, which is
    `maxOf(items.map(...), 0)` without the array, about 0.55 MiB.
  - **`maxOf()` and `minOf()` read an array by index** (about 0.5 MiB). `for...of`
    over an array is an iterator result per element wherever V8 cannot see the
    loop's whole life, and a helper called from twenty-odd places is one it cannot.
    Anything else is still iterated, and so is an array with an iterator of its
    own, since that is what the spread these stand in for reads.
    `test/width/extent.test.ts` holds the paths to one answer, a hole included.
  - **The measure cache is a list per node rather than a map from a key string**
    (about 0.95 MiB, with the map per node it replaced). The string was built on
    every lookup, hit or miss; a node has one to three entries on an ordinary
    screen, and the bound recorded above -- tens in practice -- is a scan that
    costs less than hashing the string did. Two widths are the same question by
    `===` with `NaN` equal to `NaN`, which is exactly what `String()` made of
    them, `-0` and `0` included.

  **The cache's four key fields are each pinned by a test now (SIG-453).** Before it,
  dropping `containing`, `definite` or `crossWidth` from the comparison passed the
  whole of `packages/sigil`'s suite, and laying out 3,000 generated trees at four
  sizes gave byte-identical results with each one dropped. That was not because the
  fields are redundant: asks differing in exactly one of them are routine -- 30,000
  near-hits on `containing` alone across the layout suite and the fuzzer, some
  of them with a different answer -- but the wrong answer is usually overwritten
  before it reaches a box, so the tree that shows it has to make the wrong answer _be_ the one consumed. Four
  such trees are in `the measure cache is keyed on everything that changes an
  answer` in `test/layout/layout.test.ts`, and each fails when its field is removed
  from the comparison (checked by hand, one at a time):

  - **`definite`**: a `flex-grow` row child is offered the whole row and given the
    whole row, so the measure and the re-measure have the same room and the same
    containing block and differ only in whether the room is final. A `50%` limit on
    a text under it is `auto` in the first and half the row in the second; answered
    from the first, the box is two rows tall around a text placed three rows tall.
  - **`containing`**: the same row child's _children_, one level down. A row child
    has `definite` false in both asks, so only `undefined` against a number
    separates them, and a `width: 50%` text with a thirty-wide word has an
    automatic minimum of twenty with a containing block and thirty without --
    which moves where flexing puts a fixed sibling (20 against 10).
  - **`crossWidth`**: a function of where a node sits -- its parent's axis, the
    root, an out-of-flow child -- so in a tree where every node has one parent it
    never differs for one node, which the five `measure()` call sites settle:
    the root and `measureSubtree()` are `false`, an out-of-flow child is `true` and
    never reaches `makeItem()`, `makeItem()` is its axis and `remeasureLine()` is
    `false` for a row only. What separates the two asks is a node reachable from
    two parents, which `the same node used twice` already makes a supported shape,
    one under a row and one under a column. So the field is redundant for a tree
    and not for a graph, and it stays in the key for the graph.
  - **`available`** -- the fourth, outside the ticket's three, was no better
    pinned: removing it passed `test/layout` too. The same device pins it, a
    text shared by two settled rows whose fixed siblings leave it ten cells in one
    and twenty in the other, asked through `remeasureLine()` with nothing else
    different. Found by review: the fuzzer, with the field removed, did not
    notice either.

  What was left, and why. **An item is still a fresh object per pass**, which
  the ticket asked about keeping on the node: one node is an item in a measure
  and in a placement within the same pass, and in a measure of each ancestor
  that sizes itself around it, so a kept item is a shared mutable record whose
  `mainSize` and `crossSize` one pass would overwrite under another. The
  `MeasureAt` literal per call is left for the same reason the cache now keeps
  it: it is the record of what was asked.

- **What SIG-900 allocated, and what it bought, were two different things (SIG-921).**
  SIG-900's merge added about 0.8 MB to every frame of the system monitor's stress
  workload: `total_allocated_bytes` p50 over 300 frames was 8.25 to 8.28 MB at
  `e0cbbd5b` and 9.02 to 9.05 at `e25baa74`, and it stayed there. None of what it
  buys needed the allocation, and all of it came out with every layout unchanged --
  `layout-measure.mjs` over its 140,000 layouts finds 0 that differ from `49e7c05d`, and
  9,726 that differ from the same tree with `e0cbbd5b`'s engine, so the comparison can
  fail. Measured by interleaving builds on node 26.10.0 (nine rounds of `e0cbbd5b`,
  `49e7c05d` and this, medians): 8.27 MB, 9.18 MB, 8.44 MB, so 0.74 MB of the 0.91
  came out. At `8c260977`, before SIG-911, SIG-912 and SIG-914 landed, it was 8.26,
  9.02 and 8.31, which is 0.71 of 0.76 and 50 KB left over: the 0.17 MB left now,
  0.12 more, is what those three added (the room a wrapping column among siblings is
  handed, a margin read in `layoutOutOfFlow()`, the row minimum), which the same
  profile cannot separate from noise below about 0.1 MB. Two of their allocations are
  the patterns below and are fixed here: `makeItem()`'s literal wrote `room` on every
  item (0.08 MB) and the row minimum's `largest()` took a closure per line, which is
  `largestMinCross()` now. The spread of the nine rounds is 70 to 90 KB for each
  build. No time is claimed: on a loaded machine it is not measurable. The heap profiler (`HeapProfiler.startSampling`, with objects collected
  by minor GC included, over an unminified build of each) is what attributed it, and
  the figures for the steps are the profiler's attribution, one after another rather than
  separate trials, and add to a little more than the measured 0.71:

  - **`placed` and `room` are left off a `MeasureAt` that does not have them**, which
    is about 0.19 MB of the 0.8, the last step. The measure builds one of these
    for most nodes, and the literals at four call sites each carried `placed: false`,
    while the spread that strips a height off a node that does not read one wrote
    `placed: false, room: undefined` onto a copy of every one of them. Isolated: the
    optional literals with that spread restored to seven fields is +0.15 MB, so it is
    the spread and not the field count of the literals that costs. Why a seven-field
    spread allocates so much more than a one-field one was not established and is not
    needed: the `at` is kept in the cache for the pass. `placed` is compared as
    `!a === !b` so that absent and `false` are one question, and the spread names the
    two only where `asked` has one to clear.
  - **`readsHeight()` and `holdsWrappingColumn()` keep nothing for a node with no
    children**, about 0.38 MB, the first step. They were a `WeakMap` entry for every node,
    so for every text and every box around nothing, and the answer for those is the
    style read and nothing to remember. Only a node with children, whose answer is a walk, is remembered, so
    the walk is still taken once per node. The `.some()` closures (and the `?? []`
    behind them) are loops now.
  - **The first-pass lists of what each item found across are built only where they
    are read**, which is a column with a height that has a wrapping column beneath it
    (`recount`). Every other container built two arrays and dropped them, which is
    about 0.21 MB. `anyHoldsWrappingColumn()` is a loop for the closure `.some()` made.

  `remeasureLine`'s column branch only runs where an item holds a wrapping column, so it
  does not run on this screen, and the profile's figure for it moved between runs. The stress screen has no wrapping column,
  so what SIG-900 added here was the cost of asking, never the cost of an answer; a
  screen that does have one still pays for the recount, which is what it is for.

- **A change to what a frame allocates is judged by two checkouts, not by a number
  (SIG-925).** SIG-900 added 0.8 MB to every stress frame and nothing noticed until a
  re-measure for another ticket. SIG-921 declined a ceiling for the reason that is
  still right -- a byte figure is one machine's and one build's, and the frame's
  allocation varies by 70 to 80 KB between runs -- and a ceiling loose enough not to
  flake would have passed SIG-900's 0.8 MB with room to spare. So the check is a
  **comparison**: `node packages/sigil/scripts/stress-allocation.mjs <base> [<head>]`,
  each the root of a checkout with `packages/sigil/dist/` built, on node 26 (which
  reports `total_allocated_bytes`; the script refuses on a node that does not).
  **Run it for any change under `src/layout`, `src/renderer`, `src/style` or
  `src/element`, against `main`, before saying a change costs nothing.**

  It is a script run by hand and not a test, and reliability is not the whole reason: a
  test runs in one checkout, so the only thing it could compare to is a number, which is
  the ceiling again. Nine rounds, each a process of its own (the JIT's and the heap's
  state from one run is what moves the next), the two checkouts taking turns within a
  round in an order that alternates, each round the median frame of 300, and the answer
  the median of the nine differences. The workload is the script's own
  checkout's `examples/system-monitor/stress/` (the head, when it is run from there) run over **each checkout's** `dist/`, by
  `module.registerHooks()` sending `@ttylabs/sigil` to the checkout being measured, so a
  change to the workload is not mistaken for one to the engine and an older base needs
  no `examples/` of its own. `--workload monitor` runs the example itself.

  **The threshold is 60 KB, and it is a measurement.** Twenty-two comparisons of
  one commit built twice (nine rounds each, on a loaded machine) gave a median difference
  of -42 to +38 KB with a standard deviation of 18 KB, so 60 KB is more than three of them
  (the last four, from the review, included the -42).
  The check also asks for the head to be on the same side of the base in 8 rounds of 9.
  That rule alone did not do it: at a threshold of 30 KB one of the first eight
  comparisons came out "changed" (+38 KB, 8 of 9 rounds), which is what moved the
  threshold. What it cannot see is smaller than that. SIG-921's last 50 KB is at its
  edge, and `--rounds 21` is the way to look closer, with a threshold of its own
  (SIG-928, below). It prints and exits 0: it reads a difference, it does not gate one.

  **The threshold is a property of the round count, and 21 rounds is 40 KB (SIG-928).**
  The 11 KB the entry above guessed for 21 rounds was arithmetic, so it was measured the
  way the 18 KB was: twenty-two comparisons of one commit against a copy of its `dist/`,
  at each of 21 and 9 rounds of 300 frames, on a machine other work was running on. At
  **21 rounds** the median difference was -24 to +20 KB, mean 0.4 and a standard
  deviation of **12 KB**, so the guess was right; the head was on one side in 11 to 18
  of 21 rounds and in none of the twenty-two did the 19 the sign rule asks for come up,
  with or without a threshold. At **9 rounds**, today, -51 to +28 KB and **21 KB**
  (18 on the first measurement), 5 to 7 of 9 on one side and none at the 8 asked for.
  So the defaults are 40 KB for 21 rounds or more and 60 KB below that, which is about
  three standard deviations of each (2.9 to 3.3, by 12, 18 and 21 KB) and above the
  largest of the twenty-two (24 and 51 KB), and the script prints which of the two it used and what
  it was measured at; `--threshold` overrides it and says so. Between 9 and 21 the
  60 KB is conservative, since more rounds only narrow it. What 40 KB does not tell is
  the check's power: no change of a known size smaller than SIG-900's 0.8 MB was run
  through it, so it is a bound on what the same commit reads as, which is the claim the
  script makes ("no change beyond"), and not a promise to find a 45 KB one. SIG-939,
  below, put known amounts through it: it finds 150 KB every time and a 40 KB one never.

  It can fail, which is the claim worth checking. `e0cbbd5b` against `e25baa74`
  (SIG-900, #869) gave +719 to +767 KB with every round on its side, where the PR
  bodies had 0.76 to 0.8 MB by hand, and none of the twenty-two medians of `4deaf5ed` against a
  second build of itself reaches 60 KB. **The thresholds are for 9 rounds or more of 300
  frames**: below either the sign rule is vacuous and the same commit read as changed
  (-253 KB over two rounds of 60 frames), so the script prints a note when either is lowered.

  The script's arguments are read by `scripts/arguments.mjs`, which `layout-measure.mjs`
  uses too, so the two take them one way (SIG-928): `--name value` and `--name=value`
  are one thing, an option with no value is named rather than read as `undefined`,
  `-h` and `--help` print the usage and exit 0, and a dash-led word that is not a
  declared option is refused rather than taken as a checkout. Neither script handled
  `-h` or `=` before, and `stress-allocation.mjs` answered a bare `--child` (its
  own flag, for the process it spawns per run) with a `TypeError` about a path; the shared reader is `test/scripts/arguments.test.ts`.

- **One facts record per node instead of three `WeakMap`s was measured and not taken
  (SIG-924).** A pass makes three: the list of what a node was asked, and what
  `readsHeight()` and `holdsWrappingColumn()` settled, the last two only for a node with
  children. The change was one `WeakMap<LayoutNode, Facts>` with `measured`, `reads` and
  `holds` on the record, so a container's three entries are one. Judged with the check
  above, fifteen rounds against `4deaf5ed` (SIG-921's head): 8.331 MB (8.290 to 8.394)
  at the base and 8.343 MB (8.291 to 8.437) with it, a median difference of **+23 KB**
  with 9 of 15 rounds on its side, so no change beyond the 60 KB the check can see, and
  if anything the wrong way. The likely reason is that the entries saved are only the
  containers' two, and every node that was measured and has no children (most of the
  tree) now pays for a record around its list that it did not have. Nothing was
  compared for layout, since the code did not stay. The code is as SIG-921 left it.

  **The variant that was not tried was, and it did not show either (SIG-929).** The
  maps stay as they are and the two booleans become one small number in one `WeakMap`:
  bits for "`readsHeight()` is settled", its answer, and the same two for
  `holdsWrappingColumn()`, so a container pays for one entry where it paid for two. A
  number that small is not an allocation, which is what the record was. Measured with
  the check at 21 rounds against SIG-921's head (this branch's own, before the change),
  three times over: median differences of **-9, -31 and -23 KB**, with 11, 15 and 13 of
  21 rounds on their side, base 8.371 to 8.394 MB and head 8.356 to 8.376 MB -- every
  one under the 40 KB the check can see, and short of the 19 rounds it asks for. The
  sign is the right one and the size is of the order of the same-commit noise (12 KB),
  so it may be a few KB of real saving and cannot be told from none. It was not kept:
  a second map's worth of bookkeeping bits in `flex.ts` for something the check cannot
  see is the cost without the claim. No layout comparison was made, since the code
  did not stay. With the record (SIG-924) that is both ways of folding the three
  caches measured, and the allocation left in them is not a place to look further.

- **The check sees 150 KB a frame every time, and 100 KB or less only some of the time
  (SIG-939).** SIG-928 set 40 KB and 60 KB from the noise side and left the other side
  open: nothing near them had been put through the check. So it was, with a known amount
  added to every frame. The base was a copy of `dist/` and `package.json`; the head a copy
  with `globalThis.__sink = __mk(k)` at the top of the renderer's per-frame function
  (`Pe()` in `renderer-*.mjs`), where `__mk(k)` builds an array of `k` objects `{ i }` of
  40.4 bytes each and the global keeps it, so the engine cannot drop it. Sizes of 20, 40,
  60, 100, 150, 200 and 400 KB and a control with no patch, each at 9 and at 21 rounds, run
  with the script as it stands (`--rounds` only), repeats outermost so the sizes took
  turns: three comparisons each, and six for 40, 60 and 100 KB and the control. That is 72
  comparisons on node 26.10, in three batches that were each interleaved and were not
  interleaved with one another: 20, 40, 60, 100 KB and the control for three repeats (30
  comparisons, load 4 to 84), then 150, 200 and 400 KB for three (18, load 5 to 18), then
  40, 60, 100 KB and the control for three more (24, load 4 to 51). The load is the
  one-minute average, read before and after each comparison. So 20 KB ran beside the
  control, in the busiest batch, and the three large sizes were never beside the control
  and ran in the quiet. Nothing in the control's medians moves with the load.

  **The amount was checked three ways, because the number the patch is for is the one
  the script's own counter gives least precisely.** (1) The function ran 332 times in a
  300-frame run: the mount, the first frame, 30 of warm-up and 300. (2) In isolation,
  3,000 calls in a row allocated 40.4 to 40.8 bytes an object (20,375 bytes for 500).
  (3) In the run itself, the mean frame of 12 interleaved pairs came out **+21, +42, +67
  and +93 KB** (standard errors 7 to 14) for 20, 40, 60 and 100, and +142, +185 and
  +393 KB (8 to 11) for 150, 200 and 400, against +2 KB (9) for the control. A window
  around the one call was no use: `total_allocated_bytes` moves in steps of an allocation
  buffer, and a window around an empty call read 126 to 130 KB. It is a counter for a
  frame of 8 MB and not for a call. (The 40.4 is for a run of hundreds; at 3,000 objects
  one reading was 43.6, for the same reason, and it does not touch the sizes used.)

  | added  | 9 rounds: medians, KB (threshold 60) | changed | 21 rounds: medians, KB (threshold 40) | changed |
  | ------ | ------------------------------------ | ------- | ------------------------------------- | ------- |
  | 0      | -30 -26 -17 -15 -4 15                | 0 of 6  | -13 -12 8 13 13 19                    | 0 of 6  |
  | 20 KB  | 2 10 36                              | 0 of 3  | 16 18 24                              | 0 of 3  |
  | 40 KB  | -16 10 30 30 44 48                   | 0 of 6  | 0 15 22 42 51 52                      | 0 of 6  |
  | 60 KB  | 9 25 50 65 65 84                     | 3 of 6  | 30 40 41 48 52 66                     | 0 of 6  |
  | 100 KB | 53 53 61 62 64 95                    | 4 of 6  | 50 59 66 66 78 89                     | 2 of 6  |
  | 150 KB | 145 156 176                          | 3 of 3  | 128 159 169                           | 3 of 3  |
  | 200 KB | 187 199 214                          | 3 of 3  | 186 202 208                           | 3 of 3  |
  | 400 KB | 368 386 415                          | 3 of 3  | 409 419 427                           | 3 of 3  |

  What the table says:

  - **No false positive in the control**: 0 of 12, and the largest of its medians was
    30 KB. That is SIG-928's claim holding on another day at another load.
  - **From 150 KB it never missed**, with every round on its side. Below that it is
    chance: 100 KB was called changed in 4 of 6 at 9 rounds and 2 of 6 at 21; 60 KB in
    3 of 6 and 0 of 6; 40 KB in none of twelve and 20 KB in none of six. "No change
    beyond 40 KB" is therefore a statement about what the same commit reads as and **not
    about what the check can see** -- which is what SIG-928 wrote in words, and the line
    the script prints reads as the other thing. A change of SIG-921's 50 KB, or of
    anything under 100 KB, is not one this check will reliably find.
  - **More rounds did not help here, and at 60 KB did worse (0 of 6 against 3 of 6, which
    six runs do not make a property), because the sign rule is what stops it.** At 21 rounds the median reached the 40 KB threshold in 5 of 6 at 60 KB
    and 6 of 6 at 100 KB, and the 19 of 21 rounds on its side came up in none of the six
    and two of the six. For the same commit the rounds on the median's side were 11 to
    16 of 21, so 19 is well clear of the noise and also of a real 60 KB: one round's
    difference has a standard deviation of about 50 KB (39 to 53 at every size), and 60
    KB is 1.2 of them, 0.9 of them at the 45 KB the median read, so a round is on the
    right side only about four times in five and 19 of 21 is not often reached.
  - **The median read short of what was added, between 40 and 100 KB.** Pooled over every
    round: 25, 28, 45 and 70 KB for 20, 40, 60 and 100 (standard errors 4 to 5), against
    157, 204 and 408 for 150, 200 and 400. The mean frame was right (above), so what was
    added is, and the median of 300 frames under-reads a small constant by 10 to 30 KB. It
    was not explained. The 12-pair runs show it at 60 KB and not at 100: medians of +19, +33, +48 and +91
    against means of +21, +42, +67 and +93, and only the 60 KB gap (19, standard error 6)
    is clear of its error, so the under-read rests on the pooled rounds.
  - **SIG-924 and SIG-929 are not refuted and are not confirmed either.** Each folded
    the caches and read a difference of a few tens of KB at most, which is below
    anything this table finds: "the 60 KB the check can see" and "the 40 KB the check
    can see", in those two entries and in SIG-925's "`--rounds 21` is the way to look
    closer", name the threshold, which was never what the check sees. Both results say
    nothing about a saving of 30 KB. They were not kept for other reasons.

  Nothing in the script changed, and either of these moves what the check promises every
  change, so they are for the reader of the PR. At 21 rounds the sign rule could ask for
  16 of 21 in place of 19: an even split reaches 16 of 21 on one side or the other 2.7% of
  the time, which is what 8 of 9 asks (3.9%) and 15 would not (7.8%). By this table that
  finds 100 KB 6 of 6, 60 KB 4 of 6 and 40 KB 3 of 6 and leaves the control at 0 of 6,
  since its medians never reached 40 KB. That is the 40 KB doing the protecting, since the
  control reached 16 of 21 once and SIG-928 saw 18. It is fitted to the same comparisons,
  so it wants a second set before it is trusted. The other is the line the script prints,
  `no change beyond 40 KB`, which could say what was measured -- a threshold and a sign
  rule -- and not that nothing larger is there.

- **A flex factor that sums to less than one hands out that fraction of the free
  space, and the shrink side says the same (SIG-393).** `flex-grow: 0.5` on a lone
  child of a twenty-wide row is ten, as CSS §9.7 has it, where the engine gave it
  all twenty -- a property the parser accepts and the engine then misreads, which
  is the worst case this file records. Refusing a fractional factor at parse time
  was the other option and is refused: it is valid CSS, and a stylesheet copied
  from the web would stop parsing for no reason a reader could find.

  The rule is in `resolveFlexible()`, where the factors are, and not in
  `distributeCells()`: that function divides a total it is given across weights,
  and what the total _is_ is a flex question. It reads the **factors** -- `flex-grow`
  growing, `flex-shrink` shrinking, unscaled by the basis the shrink _weights_ are
  multiplied by -- of the unfrozen items, and where they sum to less than one it
  hands out `floor(initial free x sum)` instead of all of it. Floored rather than
  rounded, for the reason `distributeCells()` floors: a cell is never invented on
  the strength of a fraction, and `distributeCells()` then hands out exactly that
  total across the weights, so the parts add up to what was meant. A sum of exactly
  one is the whole of it, including the ones a double calls `0.9999999999999999`
  (`0.7 + 0.2 + 0.1`): the comparison has a `1e-9` of slack and a test whose
  sabotage is removing it.

- **`resolveFlexible()` is CSS's freeze loop, steps 1 to 5 of §9.7, and nothing is
  carried from one pass to the next but who is frozen (SIG-775).** SIG-393 made the
  fraction right and its review found the loop around it was a shortcut, in three
  places that only show once an item meets its `min-` or `max-`: whether a line grows
  was read from the **bases** where CSS reads the _hypothetical_ sizes, so a
  `min-width` that makes the sizes not fit left the line growing into room that was
  not there; **every** clamped item was frozen at once where CSS freezes by the sign
  of the **total violation** -- positive freezes the items a minimum held up,
  negative the items a maximum held down, zero the rest, so an item that is clamped
  in one pass and would not be in the next is left to the next; and a later pass
  adjusted from where the last one stopped where CSS recomputes every unfrozen item
  from its **base**, which is also why a fraction had to be counted against what had
  already moved. All three are gone, and so is that counting: a pass is the free
  space the frozen items leave, the fraction of the _initial_ free space where the
  unfrozen factors sum below one, a share by weight, and a clamp.

  **Whole cells are the engine's and CSS has none, so there are two places a
  fraction is rounded and they are the rule rather than a finding.** The §9.7.4b
  fraction is floored, as above, and the §9.7.4c share goes through
  `distributeCells()`, which floors and carries forward. The violations are then
  taken over those whole targets, so every freeze decision is integer arithmetic --
  and is therefore the engine's own rather than real CSS's: a violation of a third of
  a cell rounds to a share of nothing and leaves an item unfrozen for a pass that
  real numbers would have frozen it in. Against an independent real-number §9.7 over
  40,000 rows the farthest any item ends is nothing in 20,712, one cell in 18,683,
  two in 494 and three to seven in 111. The ticket's own row (shrink factors `.2 .7 .1 .1` over bases `8 2 6
  4` in no room) is `[3.08, 0, 4.15, 2.77]` in real numbers and `[4, 0, 4, 2]` in
  cells, each within one cell of CSS where the engine had stopped at `[0, 0, 3, 2]`.
  The weights are not changed by any of it: a shrink weight is still the factor
  times the **border-box** basis where CSS says the _inner_ one, which is an older
  decision and not this one's.

  **`test/layout/flex-resolution.test.ts` is the guard, and it is a differential
  against the specification written out a second time.** `reference()` is §9.7 over
  plain numbers -- no `Item`, no `frozen` flag, a list of sizes where the engine
  keeps a field -- with the two roundings above as its only concessions, and 15,000
  random rows with clamps that cross, margins, gaps and factors from `0` to `3`
  including `0.1`, `0.25` and `0.7` find no difference. The same corpus against the
  engine this replaced differs in 419 to 451 of every 3,000, and each of the three
  shortcuts fails it alone: reading `growing` from the bases, freezing every clamped
  item, and flexing from where the last pass stopped rather than from the bases. The
  named cases beside it
  exist because a differential can only fail where its corpus reaches, and two of
  the three shortcuts passed every hand-written case until a row was built for them:
  the maximum freeze needs an item a minimum pushes up and a maximum holds down in
  the _same_ pass, and `should freeze the maximums when the total violation is
  negative` is that row. A corpus that stopped reaching a clamp, a fraction or a line
  a minimum turns into a shrink would pass whatever the engine did, so the test
  asserts it reaches each.

  **What it moves, over 140,000 layouts -- 200 seeds, 100 trees, seven sizes --
  against `main`'s engine.** Zero invariant failures either way, and the strict
  count, which includes the legitimate overflow this file records, went from
  **135,538 to 135,471**: 67 fewer, net. **36,350 of the 140,000 differ box for box**,
  which is a great many and is the point: the old loop was wrong wherever a clamp
  met a second flexible item, and a fuzzer's trees are clamps -- every text carries
  an automatic minimum. It is not the fraction: with the generator's factors
  limited to `0 1 2 3` the figure is **27,585**, so **integer factors are not
  unaffected once a clamp is in play**, which is what SIG-393 measured only without
  one. The smallest such layout is a row of two texts, the first `flex-grow: 1` and
  the second `flex-grow: 0` with a `max-width` its longest word overrides: its bases
  sum to exactly the row, so the old engine saw no room to hand out, while the
  second's hypothetical size is five and leaves five cells for CSS to grow the first
  into. It came out three cells where CSS has eight.

  **A fractional factor now moves the two measures, and one of them is left alone on
  purpose.** `minimumTotal()` is the minimum of a nowrap row, replacing a sum of
  per-item `minimumMain()`: where the shrink factors of the items still unfrozen sum
  to less than one, only that fraction of an overflow is ever handed back, so no room
  under the line's hypothetical size is one it fits in, and the line reports that
  size. `flex-shrink: 0.5` on a thirty-wide box reported no minimum and hung five
  cells out of a twenty-wide row; it reports thirty.

  It is a sum, an approximation and not a proof, and review found its edges.
  **Which factors count is the freeze loop's question, not "has something to give".**
  An item held at its own `min-width` freezes at the first violation and is not
  counted. An item with a **basis of nothing** has a weight of nothing, is never
  violated and never frozen, and keeps its factor in the sum for good: a `flex: 1`
  spacer beside a `flex-shrink: 0.5` box takes the whole overflow back and the row
  fits in nothing, where counting only items with something to give reported thirty
  and pushed a row that fits ten cells out of its parent. Pinned. **Two directions of
  error are left.** A line whose factors reach one and which then loses items to
  their floors can be left with factors under one, and the sum of floors under-reports
  there. And a first pass that hands an item more than it has to give freezes it at
  its floor, after which the items left are capped by a fraction of the _initial_
  overflow, which can be more than they have left to take back -- so a line whose
  factors sum below one can fit under its hypothetical size, and the rule
  over-reports. The commonest way in is a basis past its own `max-width`, whose whole
  basis counts in that overflow. Skipping the rule for such a line was tried and is
  worse: it puts back the sum of floors, and `flex-shrink: 0.5` on a thirty-wide box
  with `max-width: 20` is a row that hangs out of every room under twenty and
  reported nothing. Exact for every line is a simulation of the placement.

  How far off, by a test that is committed so the figures can be reproduced: 600
  random shrink-only rows (seed 99, one to four boxes with clamps that cross and the
  odd zero-basis grower) laid out at every width from 0 to 60, "right" being the
  smallest width from which the row fits at every wider one -- fit is not monotone in
  width, so the definition matters, and a row can fit at 0, not at 5 and again at 18.
  The minimum was right in **495**, too small in 85 and too large in 20, against 357,
  243 and none for the sum of floors it replaces; the test asserts the shape rather
  than the counts. So the trade is about 140 more right answers, and 158 fewer
  too-small ones, for 20 that keep a row wider than it needed to be. The corpus is
  600 rows and not the 3,000 it was first written at (2,513, 410 and 77, against
  1,844, 1,156 and none -- the same proportions) because that took 0.9 s here and a
  CI runner is 16 to 41 times slower, against a ten-second limit it hit on node 24
  and ubuntu. The first
  version of this paragraph said "exact", and was wrong about both of the above.
  `should agree with what the placement does at the size it reports` lays three cases
  out at their minimum and one under.

  `maxContentMain()` is **unchanged, and that is the decision rather than a gap.** A
  grower whose factors sum below one is handed only that fraction, so being given its
  content means asking for the content over the factor -- unbounded as the factor
  goes to zero. An animated `flex-grow` from 0 would then make its row jump from its
  basis to the width of the screen on the first frame, which is a worse
  discontinuity than the one this ticket removes, and no browser sums anything but
  the contributions. The item is placed at what it was given and its text measured
  again at that width, which is the same reach of the unsettled-width overlap two
  integer growers already have. Pinned by `should leave what a grower contributes
  alone, whatever its factor`.

  **An animated `flex-grow` from 0 to 1 grows through the fractions, a box at a
  time.** A factor is a number like any other, so a transition walks it, and a
  fraction below one hands out that fraction of what is free: eleven free cells under
  a linear 400ms transition are 0, 2, 5, 8 and 11 at each quarter, where before
  SIG-393 the box took all of it at the first frame past zero. Pinned by `should grow
  a flex-grow transition through its fractions` in `test/renderer/animation.test.ts`,
  read off where a label beside the box lands. That is a rendered frame sequence and
  not a look at a screen.

  What it costs is nothing a run can tell from noise, on a shared machine with a load
  average of 20 to 37. Layout alone, 60 help rows and 200 table
  rows through `layoutTree()`, interleaved, six rounds of forty and run three times:
  the table's median is **0.62 ms against 0.63-0.64** and the help screen's **0.17
  against 0.15-0.16**. The first version was **25%** slower on the table, and that
  was the minimum rewrite asking for each item's hypothetical size twice and two
  `Array.from` per line, both gone; a figure is only worth anything if the run before
  it is recorded. The system monitor's stress workload, interleaved, three rounds each
  of 300 frames: p50 **4.50, 4.88 and 6.91 ms against 4.45, 4.61 and 4.33**, the 6.91
  being the first pass and a loaded one.

- **A tree nested about a thousand deep cannot be laid out, and that is a limit
  rather than a defect (SIG-393).** Layout recurses once per level -- `measure()`
  and `layoutNode()` each call themselves through a child -- and each level costs a
  few frames of a stack Node gives about a megabyte. Measured in a fresh process on
  Node 24, over a chain of single-child boxes: `layoutTree()` **628** levels,
  `measureSubtree()` **629**, `renderToString()` **633** cold and **1,151** once
  the engine has warmed the functions; a process that has laid out a great deal
  gets past three thousand, because optimized frames are smaller. So the number is
  a range that moves with the JIT and the runtime's stack size, and "about a
  thousand" is the honest sentence. The ticket's own figures, 1,000 fine and 2,000
  not, are the warm end of it.

  **The layout walks are the first to overflow, which was the question the ticket
  left open.** Isolated the same way: `settleStyles()` gives out at **3,890** and
  `Element`'s `#adopt()` -- the walk that carries a tree's membership down a
  subtree, and only recurses once the subtree is attached to a `Tree` -- at
  **5,190**, six to eight times deeper than layout. `paint()` could not be
  isolated: it needs a laid-out tree and layout fails first, so no pipeline reaches
  it deeper than layout allows, and its own per-level cost was not measured (it is
  the walk SIG-392 is changing). Building a deep tree bottom-up has no limit at all
  (100,000 levels is fine), and building one top-down by appending to each new
  leaf was not a stack problem but was quadratic: 5,000 levels took 0.15 s and 20,000
  took 46 s. Both are settled by SIG-776 below, along with the style walk.

  **Converting layout to iteration is refused.** `measure()` and `layoutNode()` are
  mutually recursive through the cache, `wrapIntoLines()`, `resolveFlexible()` and
  `remeasureLine()`, and a child is measured at more than one width on the way; an
  explicit stack there is a rewrite of the engine that every entry above is about,
  to move a limit from about 600-1,100 to about 3,900, where the style walk takes
  over, for a depth nobody builds. 2,000 levels is not a user interface. What is
  done instead is that the failure says what it is. `layoutTree()` and `measureSubtree()` catch a stack
  overflow and rethrow a `RangeError` -- still one, so a caller who catches that
  keeps catching it, with the original as its `cause` -- reading `The tree is nested
  too deeply to lay out`. Only a `RangeError` whose message names a call stack is
  rewritten; any other goes through as it was. A caller's `measure` callback that
  recurses without end is a stack overflow too and is relabelled, with the original
  as its `cause` and a sentence in the message that says so. It costs one `try` on the way in and nothing measurable. The style walk it did not
  cover was the one that gave out first, and SIG-776 made it a loop, so a tree too
  deep for layout now says so at any depth.

- **A walk that runs before layout is a loop, and the ones after it are not, because
  layout is the limit that matters (SIG-776).** What a frame does to a deep tree,
  in order, with where each recursive walk gave out on Node 24.18 at its default
  stack of 984 KB -- a chain of single-child boxes, one fresh process per
  measurement, "cold" being the first call and "warm" being after 3,000 calls at
  depth 200, which is the range the entry above gives for layout because the
  engine's optimized frames are smaller:

  | walk                                                                  | cold  | warm   | now                     |
  | --------------------------------------------------------------------- | ----- | ------ | ----------------------- |
  | `Restyler.update()`, which `settleStyles()` runs first in every frame | 3,866 | 6,161  | a loop                  |
  | `Element#adopt()`, on attaching or detaching a subtree in a `Tree`    | 5,134 | 12,411 | a loop                  |
  | `Restyler`'s `touchClasses()` and `touchChildren()`                   | 5,134 | 12,411 | a loop                  |
  | `Restyler.forget()` and `Animator.forget()`                           | 5,134 | 12,411 | a loop                  |
  | `layoutTree()`, `measureSubtree()`                                    | 625   | 1,241  | a clear error (SIG-393) |
  | `paint()`                                                             | 4,768 | 7,723  | recursive, after layout |
  | `selectableAt()`                                                      | 4,426 | 7,723  | recursive, after layout |
  | `hitTest()`                                                           | 6,600 | 8,846  | recursive, after layout |
  | the focus ring's `focusables()`                                       | 4,954 | 8,864  | a loop (SIG-863)        |
  | the focus ring's `documentOrder()`                                    | 5,167 | 8,870  | a loop (SIG-863)        |
  | `disposeOwner()`, over a chain of owners                              | 3,966 | 7,800  | a loop (SIG-863)        |

  The first four are the walks a deep tree meets without layout having said
  anything, and the first mattered most: a frame settles styles before it lays out,
  so the clear error was reachable only for trees between 625 and 3,866 levels, and
  a deeper one died in the style walk with the engine's own message.
  Each of the four is now an explicit stack and is measured at 100,000 levels, in order --
  the style walk and the marking of a subtree push children last to first so they
  pop in document order, which is what a child's inherited style reading its
  parent's resolved one depends on; the other three only set a field or delete map
  entries, so their order is nothing. `paint()`,
  `selectableAt()` and `hitTest()` are recursive on purpose: each runs on a laid-out tree, a tree that deep
  was refused by layout first (625 cold, 1,241 warm against 4,426 and up), and
  converting them would buy a depth no frame reaches. `arrange()`'s own walk and
  `arrangedExtent()` are the same case and could not be isolated, since layout runs
  before either.

  **Three more walks are loops too, because layout does not bound them (SIG-863).**
  The focus ring's `focusables()` and `documentOrder()` in `src/input/focus-ring.ts`
  gave out at about 5,000 levels cold and 8,900 warm -- eight times past layout's
  625 and 1,241, which is why they were first left alone. Two things took that
  margin away, both found by review and both reproduced. Layout never enters a
  `display: none` subtree, so no frame refuses one, and `documentOrder()` -- which
  `focus()` runs for an element that is not a Tab stop, a pane's edge -- walks it
  anyway, where `focusables()` stops at it: a column holding a hidden 20,000-deep
  chain ran its frames and died on the click that focused the edge, with the
  engine's message. And a key is
  not always after a frame: a handler that deepens the tree and a Tab in the same
  read reach the ring before layout has said anything. So both are explicit stacks,
  pushing children last to first so the order is the document's, and 100,000 levels
  are in `test/input/focus-ring.test.ts`. `documentOrder()` is private, so its
  figure above is a verbatim copy of the function over the same chain; the ring's
  is the real one through `ring()`.

  `disposeOwner()` is the walk whose depth layout never bounded, because an owner is
  not an element: a `Show`, a `For` row and a `provideContext()` each open one, so a
  tree of 600 levels that layout accepts can hold a chain several times that, and a
  chain grown one level per effect run is as deep as its author keeps going, on a
  shallow stack the whole way. It gave out at about 4,000 owners cold and 7,800 to
  8,900 warm, depending on what opens each level, with the engine's own message. It
  is an explicit stack of each owner and its `Set` iterator now, which is the live
  iterator the recursion used, so a cleanup that disposes a sibling not yet reached
  still skips it, and cleanups still run descendants first. 100,000 levels dispose.
  The call stack that _builds_ nested components is a different limit and is the
  layout one; this changes only what a deep tree costs to take down. The figures are
  one machine under load, from the source run with Node's type stripping rather than
  the minified `dist/`, bisected to within a few levels: read the ratios, not the
  digits. See `test/renderer/owner-depth.test.ts`.

  **Building one level at a time was quadratic because `insertBefore()` asked
  whether the child contained its new parent, which is a walk to the root.**
  `contains()` climbs from the parent through every ancestor, so appending to the
  previous leaf walked a chain as long as the tree. A childless element contains
  nothing but itself, so the walk is only made for a child that has children:
  building a chain went from 48 ms to 3 ms at 5,000 levels and from 1,490 ms to 9 ms
  at 20,000, and 100,000 take 30 ms, which is linear. The ticket's 46 s at 20,000
  did not reproduce here; the shape is the same, quadratic in the depth, and it is
  the only walk in an append that is. What is left is an
  append of a **subtree** at a deep point, which still climbs: it is asked of each
  element once per append and is linear in the depth of the parent, not the tree.
  `should not walk the ancestors to append a childless element` counts calls to
  `contains()` rather than timing anything, and also counts the one it must still
  make. See `test/element/element.test.ts`, `test/style/invalidate.test.ts` and
  `test/style/animate.test.ts`.

### Out of flow, paint order, and clipping

- **An out-of-flow box is placed against a containing block and takes no space.**
  `absolute` resolves against the padding box of the nearest positioned ancestor,
  which is CSS's containing-block rule and worth keeping because everybody
  already knows it: a dropdown anchors to the panel it was written inside rather
  than to whatever happened to be laying it out. `fixed` resolves against the
  root, which here is the canvas -- a status line pinned to the bottom of a
  full-screen app is what it is for, and a canvas is the only thing a terminal
  app has that answers to "the screen". Both frames are carried down the walk
  rather than found by climbing back up, because the walk already knows what it
  passed.
- **An out-of-flow box's margins offset it from its insets, in both passes
  (SIG-912).** CSS places an absolutely positioned box that far inside what `left`
  and `top` say and shortens a stretch between two insets by them, and this does the
  same: `left: 2; margin-left: 3` is at 5, `right: 2; margin-right: 1` ends three
  cells in, and `left: 1; right: 1` with `margin-left: 2; margin-right: 3` is five
  cells narrower than the block less its insets. A box with no inset on an axis starts
  at its margin from its static position there (below). The measure takes the same
  numbers off: the width a shrink-to-fit box wraps against and the room a wrapping
  column wraps against (`MeasureAt.room`), so a box measured for one place is not
  placed in another -- which is the disagreement SIG-900 recorded and could only
  close by agreeing that margins count nowhere. A percentage margin resolves against
  the containing block's width on both axes, as it does for a box in flow, while
  `top`, `bottom` and the percentage sizes stay per axis. A declared size is the
  border box and a margin never shrinks it.

  An `auto` margin is zero everywhere except between two insets on its own axis,
  where it takes what the box and its other margin leave, shared through
  `distributeCells()` as the flow's are -- so `left: 0; right: 0; margin: auto`
  centers a box, and a stretch that a `max-width` cut short is centered too, which is
  CSS's second pass. It is clamped at zero: a box too big for its block is not pushed
  out of it by an `auto`. With fewer than two insets there is no room to share and
  `auto` is zero, which is also CSS.

  Why honour them rather than record a refusal: the engine already borrows CSS's
  containing-block, `z-index` and inset rules so that nobody has to learn a second
  set, and a utility sheet that ships `m-1` and `mx-auto` beside `absolute` and
  `inset-0` makes a dropped margin a surprise with no way to see why. It was also
  cheap: nothing in `src/`, `examples/` or `demos/` puts a margin on an out-of-flow
  box (checked by logging every placement that read one over the whole `sigil` and
  `cli` suites: only the layout tests and the fuzzer's trees do), so no frame moved.
  What it costs is a margin an app already wrote and saw ignored: a `margin` in a
  tooltip's `props` is spread onto its `fixed` bubble, whose `left` and `top` the
  component writes, so the bubble now sits that far from where it worked out it
  would be. That is a margin doing what it says.

  Two negative-margin cases were left as limits and are decided now (SIG-919), both
  by keeping what the code did and saying why.

  **A negative `auto` share is clamped, not shared out.** A box too big for its block
  between two insets, with `auto` margins, is anchored at its leading inset and
  overhangs the trailing one. The ticket read CSS as pulling it out evenly on both
  sides; CSS 2.1 does not say that for the horizontal axis: where the margins would go
  negative it sets `margin-left` to zero and solves for `margin-right`, which in a
  left-to-right block is this placement exactly. (Vertically 2.1 does split it
  evenly; the two axes are not made to disagree here, since the horizontal one is the
  placement the clamp already gave.) What decides it is the terminal: a box centered out of both ends loses the first columns and the first rows
  to the edge of the grid, and with them the start of every line, which is the half of a
  too-big box a reader needs; overhanging the far end loses the tail, which a scroll or
  a shorter box recovers. It is also what the flow already does with a negative `auto`
  share (`placeLine()` clamps free space at zero), so the two do not differ.

  **A negative margin widens the room the box wraps in, and that is kept.** The room
  is the block less the insets and **the margins**, so `top: 0; margin-bottom: -2` in
  five rows wraps against seven and a `left: 3; margin-left: -3` box wraps against
  thirty cells rather than twenty-seven. It is CSS's available width, and the thing it is
  fitting is the margin box: the box then overhangs its margin edge by exactly the
  margin, so the margin box still ends inside the block. Clamping the room to the block
  would fit the border box instead and make a negative margin a no-op on wrapping, which
  is not what writing one asks for. A margin large enough to push the box past the grid
  is the author's, and the grid clips it as it does anything else.

  **The static position is where the box would sit as the parent's only item
  (SIG-920).** With neither `left` nor `right` (or neither `top` nor `bottom`) the box is
  at its static position on that axis. The ticket assumed that is after the siblings
  that came before it, which is the rule for a block container and not for a flex one:
  CSS's flexbox places the static position of a flex container's absolutely positioned
  child as though it were the container's sole flex item, and every container here is
  a flex container. So the main axis is `justify-content`, the cross axis is the box's
  `align-self` or the container's `align-items`, against the parent's content box, and
  `row-reverse`, `column-reverse` and `wrap-reverse` swap the ends as they do in flow.
  `staticOffset()` is that, and it takes its main axis from `placeLine()`'s own
  `mainGaps()` and `flipJustify()`. `should land where a lone item in flow lands` is the
  oracle: it lays out the same parent with a sole in-flow box and with a sole absolute
  one over every direction, wrap, justification and alignment (288 combinations, each
  with a box that fits and one too big for the room, which the main axis clamps to the
  start and the cross axis lets overflow, as the flow does) and asks that they agree, which is how the cross axis, written again beside `placeLine()`'s
  inline one, is kept from drifting. A box with no size is placed at the size the
  measure gave it, so a box with no insets at all centers by that width.

  What it costs and what it does not: nothing in `src/`, `examples/` or `demos/` is
  placed by it today. Logged over the whole `sigil` and `cli` suites, which
  run every recording and every demo, the only trees that reach a static position at all
  are the layout tests, the fuzzer's, and one test each in `pane.test.ts` and
  `selection.test.ts`, whose parents are the default and so give the content origin as
  before. So no recording or demo frame moved. What changes is an app that
  wrote an absolute box with no inset inside a centered, end-aligned or reversed parent
  and saw it at the start: it is now where the parent's alignment says. What is left as it
  was: the room a shrink-to-fit box wraps in is the containing block's, not what is
  left of it after the static offset (CSS's available width shrinks by the static
  position, which a box centered by its own width makes circular), and an `auto` margin
  is zero on an axis with no inset, since the static position is not between two edges.

- **It does not size the parent it was taken out of**, which is CSS and is the
  useful answer: a dropdown that made its panel wider could not then be placed
  inside it. `measureUncached()` filters them out of the children it measures,
  which is the one line that makes "takes no space" true for intrinsic sizing as
  well as for placement.
- **Its size is two insets, else a declaration, else what it measures.** `left`
  and `right` together say how wide the box is, which is what `inset-0` is for;
  otherwise a declared width wins; otherwise it shrinks to fit, which is CSS.
  Where neither inset on an axis is given, the box is at its static position
  there: where it would sit as the parent's only item, which for a default parent is
  the content origin and is justified and aligned otherwise (SIG-920, above).
- **Paint order is `z-index` then document order, and a non-zero `z-index` keeps
  its subtree together.** That is CSS's rule for flex items, which is every child
  here: `display: flex` is the initial value and the only other one is `none`, so
  the property applies to all of them rather than to positioned boxes alone --
  simpler to say, and what CSS says for this layout mode. Sorted stably, so
  children that share a value keep the order they were written in. A child
  ordered above its sibling takes its own descendants with it and a descendant's
  own `z-index` orders it _inside_ that child: a stacking context by another
  name, and what stops `z-index` becoming a global free-for-all that every
  component fights over with bigger integers.
- **The clip lives in the cell grid, not in the painter.** `overflow` other than
  `visible` clips what a box's descendants draw to its padding box -- never its
  own border, because the border _is_ the edge and a box that clipped itself
  would erase the frame it is drawing. It is enforced in `CellBuffer.inside()`
  because that is where the rule it needs already lived: a wide cluster with one
  column left is refused and a blank takes the column, which was written for the
  grid's own right edge, and a clip edge is the same edge one column in. Asking
  it anywhere else would be that rule said twice, and the two would come to
  disagree about what half a glyph is.
- **A nested clip intersects rather than replaces.** A panel that clips inside a
  pane that clips cannot paint where its parent could not, which is what the
  nesting means; replacing would let the inner one paint back out over the outer
  one's edge.
- **Scrolling moves the boxes rather than the drawing.** A scrolled child's box
  has to _be_ where it is drawn: everything above matches a box back to an
  element -- paint, and the hit testing input will want -- so an offset applied
  at paint time would make `box` a position nothing is at. It is applied after
  the children are placed rather than by moving the content box before them,
  because the content box is what a percentage resolves against and what the flow
  divides: scrolling must move the result, not the arithmetic. Only a box that
  clips is scrolled, since scrolling what is not clipped moves content out from
  under nothing.
- **A scrollbar is a component, not a layout feature.** The layout knows how far
  a box is scrolled and how tall its content came out; what to draw about that
  -- a track, a thumb, an arrow, nothing at all -- has a dozen answers and
  none of them belong to the engine. One of the dozen is written now, in
  `src/components/scroll-box.ts`, and "A scroll box" in `src/components` is
  where its decisions are.
- **A box that clips is where the walk measuring the grid stops, and that one
  rule is the whole of what the clip owes it.** The rule and its measurements
  are in "Rendering a tree to a string" in `src/renderer`, where
  `arrangedExtent()`'s entry is; what is here is the clipping argument it
  rests on, because it is the same argument `Element.extent` already takes and
  the two are easy to read as one.

  Nothing inside a clipping box is painted outside its **border** box, because
  every descendant is clipped to the **padding** box one cell in -- so the border
  box is an upper bound on the room the whole subtree takes, and the subtree has
  nothing to add to it. That is also why the answer for a clipping root is its
  border box rather than its children clamped to its clip: the clip stops where
  the border begins, deliberately, so clamping the children reports a grid a
  column short of the frame the box is about to draw. Which is the same sentence
  as "a box that clipped itself would erase the frame it is drawing", read from
  the side of whoever has to allocate the cells.

  Two guards were written for this before the stop was, and both were deleted for
  being unobservable: a clamp of each box to its own clip, and a reach test for a
  box the clip misses on the other axis. With the stop in place there is no box
  with a clipping ancestor left to visit, so neither could change an answer.
  `Element.extent` keeps the same bound for its own reason -- it is what makes
  paint culling sound rather than what makes an allocation tight.

- **`DECSTBM` is not used for a scrolled region, and that is a decision rather
  than an omission.** A terminal's own scroll region would move a scrolled pane's
  rows for free, which for a log viewer is the whole cost of the frame. It is
  refused because the canvas's model is a grid it diffs: the diff would have to
  know that some rows moved without anything having painted them, the region is a
  rectangle of _screen_ rather than of canvas, and it cannot be used at all where
  anything is drawn over the scrolled area -- a border, a status line, an overlay
  -- which is most of the cases worth having. Revisit it behind a profile, and
  only for a pane that owns its full width.

### Incremental layout: a change lays out the part of the tree it reaches (SIG-771)

- **A frame lays out from the first node whose measure did not change, and the
  boundary is found by asking rather than declared.** `relayoutTree()` takes the
  nodes a frame was told changed, forgets what each of them and their ancestors
  measured, and climbs from each: a node is where the climb stops when measuring
  it again, at every width and height it had been measured at, gives the answer it
  gave, with the same flags (`reads`, `holds`, `percents`) and the same answer to
  "has children". Everything beneath that node is laid out again at the box it
  had, and the result is spliced into its parent's. A `setText()` to another text
  of the same width stops at the text; the cost of the frame is that text's own
  wrap and nothing that grows with the tree. A style change always climbs one level,
  since a style is what the parent's own placement reads. **A static rule -- a
  fixed width and height is a boundary -- was written down and refused**, because
  it is unsound here: `measure()` reports `min(content minimum, declared size)`, so
  a wider word in a fixed-size box is a different minimum, an ancestor's cached
  measure derives its own from it, and an ancestor that was never told is wrong.
  The dynamic rule makes that edit climb, often to the root, which is no worse than
  a whole layout and is never wrong.
- **A node asked for again at the same inputs is handed back, not laid out.**
  Climbing to the root re-places the root's children, and a transcript of ten
  thousand rows only one of which changed should not re-place the other
  nine thousand nine hundred and ninety-nine. A node nothing beneath it changed
  that is asked for at the same width, height, origin, limit and containing blocks
  -- compared by value -- is the object it was, and a walk that writes a layout back
  onto elements skips it when its elements already hold that box, content and
  clip. A node is never handed back that is a change, an ancestor of one, or one that was out of
  the tree or somewhere else in it when it last was placed (one that stands anywhere but where
  the scrolls above it put what it is asked for was laid out again until SIG-1352, below, which
  hands it back moved):
  an element edited while detached records no mark, so what was measured of it
  cannot be believed. Where it was is not enough to tell: an element taken out, edited and put back
  at the same index before the next frame finds its parent's last result still holding it
  there (found in review). So `insertBefore()` counts each attach with `noteAttached()`, and a
  record keeps the count it placed the node at; a count that moved since is a node that left.
  The count is in a `WeakMap` in `layout/node.ts` rather than on the node, so that it is no
  member of an element's API -- a symbol-keyed field was tried first, and `isolatedDeclarations`
  refuses a computed member on a class. A node nothing counts, a literal in a test, is judged by
  its place alone. A shift for a scroll **copies** the box it moves, in a
  persistent layout, so that an element's `box` is never mutated under the walk
  that compares it against the next one.
- **What is incremental, and what is not.** Incremental: a text edit that keeps
  its measure (flat, see below), a text or style edit whose climb stops below the
  root, a scroll offset, and an append, remove or move wherever the container's own
  measure is unchanged. Whole, from the root, with every untouched subtree handed
  back: an edit that climbs to the root (a wider word, a row appended to a root whose
  size depends on it). Fully cold, as before this entry: the first frame and any
  `full` layout (a media change), a canvas of another size, a canvas that follows its
  content **and had to change size this frame** (an inline canvas laid out from what the last
  frame kept is "a canvas that follows its content, below", SIG-1344), more changes in a frame than the greater of 64 and an eighth of
  the tree (SIG-1253, below), an `onLayout` or
  `onResize` assigned to an element that was already laid out, a node placed twice
  in one layout (so one record cannot say where it is), and a change to an element
  that is out of the tree with no way up to the root.
- **The marks are the contract, and a miss is silent.** What a frame lays out is
  decided by what the tree and the restyler said changed: `marks.layout` and
  `marks.children` (a content edit), a style that changed a layout property, and
  the animator's layout writes. An incremental layout trusts them to be complete,
  where a whole one trusted nothing -- so a property that affects layout and does
  not mark is a bug that this makes visible and used to hide. The differential
  catches it for the marks the tree makes today, by editing a real element tree
  through its API (`test/renderer/incremental-layout.test.ts`); a new
  layout-affecting write has to mark or it will be one frame stale.
- **`onLayout` and `onResize` are accessors, and the registry is the arrange pass's.**
  A walk of part of the tree finds only the hooks in it, so the arrange keeps the set
  of elements that carry one, collects them every frame (`onLayout` is owed a call by
  every layout), and prunes the ones that lost the hook or left the tree. A hook
  assigned to an element already laid out cannot be seen by marking -- it is a plain
  assignment -- so the setter moves a counter and the next layout is a whole one.
- **A node that has been asked far more questions than a layout from nothing needed
  starts the state again.** The
  measurements outlive a layout, so a node a change does not reach keeps an answer for every
  width its siblings ever offered it: sweeping a pane edge across 3,000 rows kept 284 of them per
  text and 388 MB, and a frame ended slower than a whole layout. Pruning old answers is unsound --
  an ancestor's answer derived from one stays, and the check that stops a climb would no longer
  look at it -- so past twice what the layout from nothing asked of its busiest node, and not
  fewer than twelve (`MOST_QUESTIONS`), the next layout is a whole one from nothing, which is
  what it was before this entry. It is relative because a node asked one question for each level
  of row nesting above it needs a dozen in a deep tree before anything has changed, and an
  absolute bound turned incremental layout off for that whole screen. Pinned by `should start again when a node has been asked too
  many questions`.
- **Hooks run in the order the registry holds them, which is not document order.** A whole walk
  finds them in document order; a part of the tree finds the ones it walked first and the
  registry's after. Nothing documents an order, and a hook that depends on its neighbour's having
  run is written against the loop in `settleResized()`, which asks again until it settles.
  An element beneath a `display: none` box is kept in the registry and not called, as a whole
  layout, which does not go there, would not.
- **Measured** (a loaded machine, so ranges and not points; `benchmark-incremental-layout.mjs`,
  `runApp()` on 80x24, a column of rows under an `overflow: hidden` root, the median of
  seven frames, the minimum round, 1,000 / 4,000 / 16,000 rows, before then after):
  a `setText()` to the same width 6.7 / 17.9 / 79.8 ms to 0.07 / 0.13 / 0.68 ms for rows with a
  size of their own, and 2.7 / 15.4 / 69.5 to 0.06 / 0.12 / 0.44 for rows without; a wider text
  3.6 / 16.4 / 75.4 to 0.5 / 4.0 / 23.4, **still growing with n** because the climb ends at the
  root and the root places every row; a row appended 22 / 77 / 329 to 8 / 38 / 160, also still
  growing, for the same reason. What is left in the first is the paint's cull of the root's
  children, not layout. The second and third are the next piece of work, and what they would
  need is an index over the root's children rather than a re-placement of them.
- **A change set is judged against the tree it is in, and a scroll above a node is no reason to place
  it again (SIG-1253).** A reply streaming into the chat example before SIG-857 windowed it -- 300
  earlier replies, 28,376 elements, `examples/chat/scripts/benchmark.js` run over the transcript
  as it was at #1214's parent, since the switch is gone -- cost one of two things a piece: 1.5 ms,
  or 30 to 60, and **53% of the pieces were over a frame**. Each frame was instrumented for the path
  `arrangeChanged()` took, for the time of each phase of it, and for how many nodes
  `layoutNode()` placed and handed back and `shift()` moved. Of 300 pieces: **47%** stopped at the
  edit (1.4 ms, 39 nodes placed); **41%** were told of more than 64 changes and laid the whole tree
  out from nothing (38 ms, 28,304 nodes placed, none handed back); **6%** climbed to the transcript's
  column because the message's minimum width grew, **5%** because the transcript grew a line, and
  **1%** because the prompt's footer changed width -- 27, 55 and 126 ms, and in each of those
  28,215 to 56,422 nodes placed and none handed back, though nothing but the end of the column
  had changed. The Markdown view being built again was not it: that is an effect in the frame's
  flush at 0.1 to 0.25 ms, the restyle 0.1 to 0.2 ms, and a piece let through 0.02 ms. It was
  all layout, for two reasons.

  **The bound counted new elements.** A reply built again is some elements taken out and some put
  in, and each of the new ones is a change of its own because its first style marks it, so a bubble
  of seventy elements was seventy changes under **one** parent -- over `MOST_CHANGES`, 64, which
  was written for scattered edits and is a count, not a cost. Every piece after the bubble passed
  seventy was a layout from nothing. The bound is now the greater of 64 and an eighth of the nodes
  the last layout from nothing placed (`records.nodes`, counted there and nowhere else, so it is
  what the tree was and not a running figure that new elements would inflate; a tree that has
  shrunk through an incremental layout keeps its old count, so the dirty share below is off for
  it until the next layout from nothing, and a deep tree can cost up to the 1.2 to 1.7 times
  below, of the smaller tree). In a flat tree of
  27,002 nodes in 3,000 rows, under `vitest`, 1,024 scattered texts edited took 8.0 ms and 4,096
  of them 27.7 ms against 124 ms for a layout from nothing -- about 6.8 microseconds a change
  against 4.6 a node. **A count is not a cost, though, and review measured it:** what an
  incremental layout pays for is how much of the tree the changes reach, which is every node on
  the way up from each, and with one change to a row of a deep tree the changes under an eighth
  made nearly all of it dirty -- 900 rows of 28 boxes, 900 changes, took 64 to 70 ms against 49 to
  53 for a layout from nothing, and 400 rows of 60, 1,600 changes, 70 to 98 against 53 to 57
  (1.2 to 1.7 times) -- where a flat tree of 3,375 changes was 27 against 55. So `relayout()`
  gives up where the nodes dirty are more than a third of the tree and more than 64 (`DIRTY_SHARE`,
  `MOST_DIRTY`), and the caller lays out from nothing. That costs what had been done by then,
  2 to 6 ms in those trees, and those deep trees come to about 48 to 63 ms rather than 64 to 98. A flat
  tree at 3,375 changes is 6,400 dirty, under a third, and stays incremental. A small tree keeps
  64, so a screen of a few dozen elements lays out whole as it did.

  **A scroll above a node made it unreusable.** A result is placed at the position it was asked
  for and then moved by every scroll above it, so a result the last layout placed and a scroll
  moved is not at the position it is asked for now, and `layoutNode()` compared the two and laid
  it out again -- every node beneath a scrolled box, whenever any node above them was laid out
  again, which for a transcript scrolled to its tail is always. A climb that stopped at the
  transcript's column placed all 28,215 nodes of it and then moved all of them. `Reuse.dx` and
  `dy` hold how far the scrolls above the node being placed will move it -- the start's own
  displacement to begin with, and each scrolling box's offset for the children it places -- and a
  result is handed back where it stands there. A result handed back is then moved by neither
  `placeNode()`'s scroll nor `laidAgain()`'s shift: `shift()` leaves alone, and does not descend
  into, what was handed back, and the walk that writes the layout onto elements still sees it as
  the object it was. A scroll offset that **changed** placed and moved every node beneath it, when this
  was written: the box is marked, and the displacement expected differs from the one stored.
  It does not now; see "A scroll offset that changed hands back what is beneath it, moved
  (SIG-1352)", below.

  Before and after, the chat example's transcript with the windowing of #1214 undone, 300 pieces
  after 30 to warm up, 100x40 (milliseconds a piece):

  | earlier replies | p50 before | p50 after | p95 before | p95 after | over 16.7 ms before | after |
  | --------------: | ---------: | --------: | ---------: | --------: | ------------------: | ----: |
  |              30 |       0.64 |      0.63 |        6.1 |       3.6 |                  0% |    0% |
  |             300 |       28.7 |      1.47 |       63.3 |      29.7 |                 53% |   10% |
  |           1,000 |      112.1 |      3.82 |      242.0 |     107.4 |                 53% |   10% |

  The bimodal split at 300 was 136 pieces under 3 ms and 158 over 16.7 (6 between); it is 263
  under 3 ms and 31 over 16.7 now. What is left is the piece that makes the transcript a line
  taller: the viewport follows the tail, the offset moves a row, and every box beneath it is
  somewhere else -- 28 ms of the 31 at 300 replies, 100 ms or more at 1,000 -- because a box
  holds an absolute position. That is the representation and not a fallback: nothing can be
  handed back where nothing stayed put, and removing it is boxes relative to a parent (or the
  offset applied at paint), which is a change to every reader of `box`. An app that streams into
  a tree that large avoids it by keeping the tree small, which is what SIG-857 did for the chat
  (it builds the messages near the view), or by not following the tail while it streams.

  Pinned by `should hand back every message when an edit climbs above them, as it does with no
  scroll` and `should hand back what is beneath a box that scrolls inside the one being laid out
  again` in `incremental-boundary.test.ts`, and `should lay out only what a reply reached when
  the changes are a small share of a large tree` with its small-tree twin in
  `test/renderer/incremental-layout.test.ts`, with `should hand back what comes after a scrolled
  box that was laid out again` for the displacement taken back once a box's children are placed,
  and `should lay out from nothing where the changes make most of the tree dirty, however few
  they are` with its flat twin for the dirty share. Each was sabotaged: the bound back to 64, the
  position check back to the asked one, a `shift()` that does not leave what was handed back, a
  scroll loop that moves it anyway, a displacement not taken back and no dirty share each fail
  their own test. The position check and the skip in `shift()` are one invariant -- a box whose
  scroll went from 0 to n hands back children that stand at the asked position, and the skip then
  never moves them -- so the random differential fails the position check too (19 of the 39 tests
  that cover this, in review), and a displacement that is not taken back was found only by a
  scroll-heavy sweep of 400 seeds, which is why it has a test of its own.

- **A canvas that follows its content is laid out from what the last frame kept, and measured
  from what that layout left (SIG-1344).** An inline canvas with no height named -- a live
  region, so every prompt -- is as tall as what it holds, so a frame there was not one layout but
  a measure of the whole tree from nothing, a resize, and an arrange from nothing, and it ignored
  what the frame was told changed: a key in a `select()` measured every row of its window again
  although the cursor was all that moved. The cause was not that the root is auto-height; it was
  that `layoutInto()` took its auto path before it looked at `changes`, and measured with a
  `newCache()` that nothing kept. Now, where the canvas is the size the last layout was made at
  and did **not** change size last frame, the tree is arranged first as it is with
  `arrangeChanged()` and the canvas is then sized by asking the root what it measures, of the
  cache that layout left (`measureSubtreeIn()`, internal -- `measureSubtree()` is public and
  takes no cache). That order is the point: `relayoutTree()` is what drops what a change reached
  and asks again what it must, so after it the cache is true of the tree and the root's question
  is a lookup beyond the nodes the change reached. Asked **before** it, the cache is stale and
  the canvas is sized from rows that are no longer there; that is the sabotage the differential
  fails. If the measure says the canvas is to be another size, what was laid out is thrown away
  and the tree is laid out from nothing at the new size, which is what it always was, and the
  frame after that is laid out from nothing too (`resizing` in `createLayoutPass()`): a canvas
  that grows every frame -- a log being appended to -- is not made to pay for a layout it
  discards each time. The canvas still grows to what the arrange reached where that is further
  than the measure said, by a layout from nothing, and every arrange in that path goes through
  the same `Arrangement` so that what is kept is always of the last layout and never of one
  before it. A frame with no `changes` (the first, a `full` one) takes the old shape through the
  same `Arrangement`. One thing differs that is visible: `resized` is filled by the layout that
  was thrown away as well as by the one that stands, so on a frame that changes the canvas an
  `onResize` can be dispatched in another order than a layout from nothing finds. The set of calls
  per frame is the same, since `settleResized()` asks again what each was told, and the order is
  not one the hooks entry above promises.

  **What it costs, and what it does not buy.** The first frame laid out from what was kept pays
  for the root's question once, since a layout from nothing asks the questions of a placement
  and the canvas is sized by another; every frame after hits. And a key that only moves the
  cursor was never a layout at all -- it marks paint, not layout -- so what this removes is the
  frames where a row's text changed: a select's window scrolling. Counted over one answer
  (every Down of the benchmark's `select` and `multiselect` scripts, 200 choices):
  `measure()` called 1,493 times and 9,431 times, now 986 and 3,352; of those, a measure that
  was not a lookup, 1,130 and 7,325, now 534 and 973; nodes placed 231 and 1,255, now 227
  and 1,050. Timed, interleaved in one process against the base build (load 25 to 35 on 18
  cores, so the ratio and not the figure): the answer of `multiselect` 0.87 to 0.94 and of
  `select` 0.93 to 0.98 of what it was, and a scroll box in a full-screen canvas, which never
  took this path, 0.98 -- nothing. The rest of a scrolling key is style (11%), paint and the
  diff (13%), and placing the window's rows, which a window that scrolls really does change.

  Pinned by `a canvas that follows its content, laid out again after a change` in
  `test/renderer/layout-pass.test.ts` (counted measures of fifty rows: one changed, none
  changed, boxes against a layout from nothing after each of five edits, a growing canvas),
  and by `a canvas that follows its content, laid out from what the last frame kept` in
  `test/renderer/incremental-layout.test.ts`: a real inline renderer over random edits made
  through the element API, the canvas's height against the old algorithm written out in the
  test (measure, arrange, grow to the extent) and every element's boxes against a layout from
  nothing, which also counts that frames were partial and that the canvas changed size. Each was
  sabotaged: never laying out from what was kept fails the two count tests, `resizing` never
  set fails the one that counts what each layout was told, measuring the canvas at the first width
  where it came to another fails the auto-width one (the end state is the same, because the extent
  check grows the canvas back, so that test counts the layouts from nothing), and measuring
  before the layout fails the differential. A prompt's bytes were held fixed the way SIG-1339's
  were: every chunk written, with the answer, from the base build and from this one, for
  `select()` and `multiselect()` over sixty plain choices and a list with a hint that wraps,
  a disabled choice, a wide label, an emoji and a combining mark, at five terminal sizes from
  10x5 to 120x40, colour levels 0 and 3, six key scripts and with and without `loop` or
  `min`: 480 runs, no difference.

- **A scroll offset that changed hands back what is beneath it, moved (SIG-1352).** The rule
  above -- "a scroll offset that changed places and moves every node beneath it" -- was true of
  `layoutNode()`'s reuse check, which compared where a result stood against the asked position plus
  the displacement now owed, and so laid out again every node under a box whose offset had moved,
  although each was asked for the same box, containing blocks and limit as before and only stood
  somewhere else. A scroll frame of a box that holds all its rows (not a windowed list) is
  exactly that: the box itself is marked, every row is a child of it, and 2,000 rows were placed
  again to be shifted by one. The check no longer compares where the result stands. It compares
  the **asked** position, width, height, limit and containing blocks, as it always had, and a
  result that agrees is handed back after `shift(result, owed - stands, ..., copy)`: every box in
  it was placed against the same box and so moves by the same amount, the boxes are **copies**
  (an element's `box` is never mutated under the walk that compares it against the next one, as
  for any shift for a scroll), and the result is in `reuse.moved` as well as `reuse.reused`, so
  that the walk that writes the layout back does not skip it and the scroll loop in
  `placeNode()`, which leaves what was handed back alone, does not move it twice. What is
  still laid out again is what a change reached: the scrolled box itself (it is marked), an
  ancestor of any change, and a node whose asked position, size, limit or containing blocks
  differ -- an offset that changed **inside** a handed-back node marks that node's own box and
  makes the node an ancestor of a change, so nothing is shifted that contains a different scroll.
  The one thing the shift assumes is the invariant the old comparison checked: that a result
  stands at its asked position plus every scroll above it. `position: relative` offsets are
  added to the asked position by the parent that places a node (`layoutChildren()`), so they
  are part of it and a relatively positioned row shifts like any other.

  **Where the time was, and is.** `--cpu-prof` of 1,500 scroll frames of a box of 2,000 rows
  (each a row of two texts), unminified build: `layoutNode` and `placeNode` were 22% self between
  them, `makeItem`, `makeItems` and `layoutChildren` 18%, `readsHeight` and
  `holdsWrappingColumn` 9%, the walk that writes the boxes back 6%, and the collector 10%. After:
  the placement of the rows is gone, and what is left is `makeItem` 17% (the scrolled box still
  asks its own 2,000 children what they measure, which is a lookup), the walk 17% and `shift` 9%.
  The virtual list of the TUI suite's `list-scroll` had the same shape on a smaller scale: its
  window is a scroll box, and every row of it was placed again for a one-row scroll.

  **Measured** (interleaved in one process against the build of the base commit, 5 to 11 rounds of
  300 frames after 30 of warm-up, 80x30, with the 1-minute load on 18 cores beside each, since
  other builds were running; the ratio of the two medians, then the median of the paired ratios):
  a box of 2,000 rows 0.42 and 0.36 / 0.37 (load 19 and 21), of 500 rows 0.49 / 0.44, of 5,000
  rows 0.41 / 0.41; the TUI suite's 10,000-item `list-scroll` 0.54 (load 19) and 0.57 / 0.59
  (load 40; 0.16 to 0.09 ms). The same build against itself, as a control, gave 0.82 for the
  list and 0.94 for the box in rounds of three, which is the noise of the machine. Every frame's
  bytes were compared frame by frame in the same runs, and are equal.

  **Taken apart, because the ticket named three things and one of them is the whole of it.** Two
  others were measured by themselves and **not taken**. The `{ ...asked }` copy in `measure()` on
  a cache hit, written as a lookup that builds the copy only on a miss, allocated 6.8% fewer
  bytes a frame in the 2,000-row box (18.4 to 17.1 MB) and none fewer in the list, and the time
  came out at 0.93 to 1.00 of the shifted-layout build in six interleaved runs of 9 to 25
  rounds, the paired median swinging from 0.93 to 1.00 with the machine -- inside the noise, so
  it was reverted. Sharing `Style` objects between elements that resolve alike: `resolveSheets()`
  with `inheritFrom()` and `initialStyle()` inside it was **1.1%** of a list-scroll frame
  (inclusive, 8,000 frames), and the whole of style settling 8%, which is mostly matching and
  not the object, so there is less than 1% for a shared object to save and a table lookup per
  element to pay for it. Neither is a change to take on those figures, and either would be a
  fresh ticket with a scenario in which it is a measurable share, such as a first frame of many
  elements.

  Pinned by `test/layout/scroll-shift.test.ts`: the layout after each of 120 random offset
  changes (jumps, back and forward, sideways, over rows that are plain lines, panes that scroll
  inside the box with offsets of their own, and random subtrees with relative, absolute and
  fixed nodes) against `layoutTree()` box for box, for five seeds; a count that every row was
  handed back and moved, and none placed again; an edit inside one row with the offset also
  changed; and a real app through `runApp()` over forty random offsets against a fresh app at
  the same offset, screen for screen. No timing is asserted: the count of results handed back
  is the proof that the work was skipped. Sabotaged, each failing: handing back with no shift
  (every differential, the count test and the screen test), a shift of the columns only (the
  same), and the check put back as it was (the counts, five seeds and the one that every row was
  handed back). Shifting in place and not marking `moved` fails the differential and the count
  tests and not the screen test, since the walk's own test of the box object is what moved
  copies are for. A 10,000-tree sweep of `run()` -- the random edits of
  `test/layout/incremental.test.ts`, seeds 100 to 499, 25 trees each -- agrees with a layout from
  nothing as well.

- **The driver is its own module, and that is the bundle's decision.** `layoutNode()`'s
  reuse check and the records it writes are in `flex.ts`, where the hot path is;
  `LayoutState`, `relayoutTree()` and the climb are in `incremental.ts`, imported
  by the arrange pass and by nothing public. Left in `flex.ts` they added 4.6 kB to
  the `layout` entry, which shares that chunk, and took it over its ceiling in
  `dist.test.ts`; in a module of their own the entry grew by 1.3 kB, what the reuse check
  costs and an app that lays out a tree once never loads the rest.
- **Pinned by** `test/layout/incremental.test.ts` and the `an incremental layout, over
  random trees and random edits` block of `layout-stress.test.ts` (a layout of the edited tree
  against `layoutTree()`, box for box, over random text, style, scroll, append, remove and move
  edits, which also counts that reuse was reached), `test/layout/incremental-boundary.test.ts`
  (the text edit stops at the text, a climb hands back every row it did not touch, an element
  edited while out of the tree, and one put back at its index before a layout), and `test/renderer/incremental-layout.test.ts` (the same through
  the element API and `view.frame()`, comparing what the walk wrote). Each was sabotaged: a
  `tellsTheSame()` that always says so, a reuse that ignores width, the dirty set, the scroll
  check or the containing blocks, a walk that ignores the clip, a hook assignment that does not
  count, a purge of what was out of the tree, and a check that ignores the attach count each fail for their own reason. The differential
  is the thing to widen first when a layout property is added.
