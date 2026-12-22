# `packages/sigil/src/element` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### The element tree

- **Three host types, and the third one is a trapdoor.** `box` lays its children
  out, `text` measures a string, and `raw` paints its own cells. Everything else
  is a component that resolves to these, which is what keeps the layout engine
  small and matches what a terminal can draw. `raw` is designed in rather than
  discovered: a sparkline or an image is a thing the layout engine cannot
  express, and the alternative to a node type for it is somebody reaching for the
  canvas behind the tree's back, after which the tree is wrong about what is on
  screen. It measures like a text and is placed like one; what goes inside the
  box it got is its own business.
- **A `raw` paint is not tracked, and that is on purpose (SIG-477), and nor is its
  measure (SIG-486).** A signal either reads is one nothing listens to, so a `raw`
  drawing from state is repainted or relaid out for it only by `trackedRaw()` from
  `src/renderer`, which runs each paint and each measure inside a `Computed` and
  lets go with the owner. Not here, because this module does not
  load the graph -- `renderToString()` paints raws, and a help screen is one --
  and has no owner to release a subscription with. The reasons and the frame
  cost are under "A `raw` whose paint follows what it reads" in
  `src/renderer/AGENTS.md`.
- **No fragment: a component produces exactly one node.** A transparent node
  would have to be transparent to layout, to `:nth-child()`, and to paint order,
  which is three different definitions of "not there" -- and the third one is
  found to be wrong months later. The cost is a wrapper box where a list of
  siblings would do, which is a real cost in a flexbox world and is still the
  smaller one. The renderer may add it knowing what it is buying.
- **`key` is carried and read by nobody here.** A keyed list diff needs stable
  identity across renders, and matching on it is the renderer's; retrofitting a
  key into a shipped tree is worse than carrying an unused prop, which is the
  whole of why it exists before anything reads it.
- **The tree records what changed; what that implies is the `Restyler`'s.**
  `Marks` is exactly the questions the invalidator asks -- props, classes,
  children, sheets, and since SIG-372 `within` -- plus the layout and paint ones,
  and nothing else. Keeping
  the two apart is what lets either be tested without the other, and it is why a
  mutation is a set membership rather than a call into the cascade.
- **An element carries the colour depth its style was resolved at, for a `raw`
  that paints colours of its own (SIG-326).** Degradation is at resolve time, so
  every colour a sheet or a prop names is one the destination can emit before
  paint reads it -- and a `raw` is the one thing that paints colours nobody
  declared, worked out from the box layout gave it, which an image is thousands
  of. `settleStyles()` writes `Element.colorLevel` beside `style` -- for the elements
  `Update.settled` names, not `paint`, since an element with no colour in its
  style resolves equal at every depth (SIG-392) -- from the
  `CascadeResult` the restyler kept, which is where the cascade already put the
  depth, so the two are one answer and cannot describe different frames. The
  alternative was the `opts.colorLevel ?? ansi.level` every string facade takes,
  and inside a running app that is a second answer: the renderer refines its
  level from what the terminal replied, and a picture drawn at the environment's
  guess beside a frame drawn at the terminal's is truecolor on a 256-colour
  screen. A field rather than a fourth `RawPaint` argument because the walk that
  calls `rawPaint` does not have the depth -- `renderToString()` has put its
  borrowed media context back by the time it paints -- while the element does,
  from the walk that resolved it. Truecolor until something resolves it, which is
  what an unresolved tree's initial style already means.
- **A subtree not in a tree records nothing.** A page built up before it is
  attached has nothing on screen to invalidate, and marking every `append()`
  would hand the first frame a set naming every element in it. Joining a tree
  carries membership down the whole subtree, so the first mutation after that is
  recorded.
- **`take()` drains rather than the caller clearing.** A mutation made _while_ a
  frame is settling lands in the next set rather than in the one being walked,
  which is the difference between a change arriving a frame late and a change
  being dropped.
- **A mutation validates everything before it changes anything (SIG-346).**
  `insertBefore()` took the child out of its old parent before it asked whether
  `before` was a child of the target, so a refused call had already detached
  the child, recorded it as removed and taken it out of its tree -- and
  `insertBefore(a, a)` refused itself, because once `a` was out it was no longer
  a child for `before` to be found among. Every check now comes first: a child
  that would contain its parent, a parent that cannot have children, a `before`
  that is not this element's child. A call that throws leaves the tree exactly as
  it was, marks included, and a `before` that is `null` or not an element at all
  gets the same message rather than a raw `TypeError`. `insertBefore(a, a)`
  returns at once: the child is already where it was asked to go, so the call
  ends where the DOM's does, without recording the removal and re-insertion the
  DOM would. The index of `before` is still read _after_ the detach, because
  taking the child out of the same parent shifts everything behind it, and an
  index of `-1` there still throws -- unreachable while `#parent` and `#children`
  agree, and kept so a broken invariant is loud rather than a child spliced into
  the wrong place. `append()` with several children is one `insertBefore()` per
  child, so a throw part-way leaves the earlier ones appended; that is per-call
  atomicity, not a batch. See `test/element/element.test.ts`.
- **A mutator commits first and calls the tree back last, so a callback that
  mutates the tree re-enters a tree that agrees with itself (SIG-450).**
  `insertBefore()` moved a child by calling `removeChild()`, whose `removed`
  mark ran the tree's callback with the child still in `#children` and whose
  `children` mark ran it again with the child in no parent -- and the insert
  then read its index and spliced afterwards. A callback that put the child
  somewhere in that window got it spliced a second time: held twice by one
  parent, or by two parents with `parent` naming one. `removeChild()` had the
  same shape on its own: it read an index, ran the callback, then spliced that
  index, so a callback removing the same child left it on the next sibling and
  took _that_ out instead. `#detach()` is the whole of a removal -- place, tree,
  focus counts -- recorded with `record()` and no callback; `removeChild()` calls
  it and then marks, and `insertBefore()` calls it for the move and marks once at
  the end, plus once on the old parent's tree when that is a different one, which
  is the only way it still hears of the loss -- both are told even when the first callback throws, as `setState()` does, and that call's trees are read before either runs. So a callback runs at most once per
  tree a call touched, always after the call has finished, and a re-entrant
  insert of the same child is an ordinary move that ends it in the tree exactly
  once. Chosen over refusing a re-entrant call, because every other mutator
  already commits before it calls back (`setState()`, `setProp()`, the focus
  carry above) and a callback is what an app wakes a frame from: refusing would
  make a legal move throw depending on who was listening. What changed for an
  app is that a move is one callback rather than three, and that a callback that
  throws now throws over a removal that has happened rather than one that has
  not. A `before` the callback moved away is not a case: nothing runs between the
  check and the splice any more. See `test/element/element.test.ts`.
- **A tree's root cannot be moved into another element (SIG-525).** The call
  above tells the tree that gained the child and, when the child had a parent,
  the tree that lost it -- and a root has no parent, so there was nobody to read
  the old tree from: `other.append(root)` marked the new tree, left
  `oldTree.root` naming an element that was now another tree's, and never told
  the old tree anything. Measured on `origin/main` after SIG-450 had merged, so
  the defect is not that change's. `insertBefore()` refuses it, before it
  changes anything, with `A tree's root element cannot be moved into another
  element`. Refusing was chosen over telling the old tree because a tree with a
  root that is somewhere else has no definition to tell it: it would need a new
  root, or an empty state, or a callback for being rootless, each of them a
  contract nothing asks for. The only caller of `createTree()` in `src/` is the
  renderer, which builds its root and never moves it; the demos and a benchmark
  call it too, and none appends a root. Nothing in the repository depended on
  the move. The root of a tree is therefore the one element `insertBefore()` and
  `append()` never take; take its _children_ anywhere.

  What that costs, stated rather than discovered: **a root stays a root for the
  life of the element.** Nothing releases one -- `TreeImpl` has no dispose, and a
  renderer's teardown leaves `root.tree` set -- so a prebuilt page shown with
  `render()`, disposed, and then appended into a shell is refused where it used
  to be re-homed. Chosen over a release mechanism because the facades build
  fresh elements per mount and nothing here shows a page that way; an app that
  does builds the page again, or wraps it. `createTree()` over an element that
  already has a parent is **left alone and is not fixed by this**: a reorder of
  that root within its own parent is refused too, `remove()` on it leaves the
  same stale `root`, and a second `createTree()` over one root, or moving an
  ancestor of a nested root, leaves the first tree's `root` stale as well. All
  three are questions about `createTree()` taking an element it does not own,
  not about a move. See `test/element/element.test.ts`.

- **An append costs the same at any depth, and the walks that carry a subtree are
  loops (SIG-776).** `insertBefore()` asks whether the child contains its new parent,
  which climbs to the root, so it asks only of a child that has children -- a
  childless one contains nothing but itself, and building a chain by appending to
  the previous leaf was quadratic for it. `Element#adopt()` is a loop for the reason
  the restyler's walks are: a subtree attached to a `Tree` overflowed the stack at
  about 5,000 levels. The measured limits of every walk a deep tree meets, and why
  `paint()`, `hitTest()` and `selectableAt()` are left recursive, are under "A tree
  nested about a thousand deep cannot be laid out" in `src/layout/AGENTS.md`.

- **`focus-within` is carried, not searched for, and it is reported rather than
  set (SIG-372).** An element is in it while it or a descendant holds `focus`,
  which is CSS's rule -- the focused element matches `:focus-within` too. Each
  element keeps a count of the focused elements in its subtree, itself included:
  a `focus` change adds or takes one along the chain above it, and a subtree that
  `insertBefore()` or `removeChild()` moves carries its count out of one chain and
  into the other, so `states` reads a number rather than walking a subtree and no
  ancestor is left lit by a focused child taken out from under it. A count rather
  than a flag because a direct `setState('focus')` outside the router can leave
  two elements focused, and taking one of them away must not put the shared
  ancestors out. A detached subtree keeps its own count, since inside it the focus
  is where it was. `setState('focus-within')` throws -- a type error too -- because
  a written one would disagree with the count the first time the focus moved.

  Each element a change turned on or off is recorded under `within`, and **not**
  under `classes`: `touchClasses()` restyles an element's subtree and, where a sheet has a sibling combinator, its siblings,
  and on every link of two chains reaching up to the root that is the whole
  screen per focus move. What `within` implies is the restyler's `touchState()`,
  under "Style invalidation" in `src/style`. The end of a move that changed
  `focus` itself is left out, because its `classes` mark already reaches further.
  The ancestors are recorded with no call to the tree's callback, and the mark
  that follows -- `classes` in `setState()`, `children` in a move -- runs it
  once: so a callback that throws throws once, as it did before there were
  ancestors to record, and it finds every count already carried when it runs.
  See `test/element/element.test.ts`.

- **A text is wrapped once, and paint reads the lines rather than making them
  again.** The cache used to hold the height a text came to and throw away the
  lines it came to -- which is the one thing paint needs, so paint wrapped the
  string a second time at the same width. Half of all the grapheme segmentation
  a help screen did was one of the two passes tokenizing what the other had just
  tokenized. `WrappedText` holds the lines, each line's width and the
  measurement together, because they are one answer to one question, and
  `wrapped()` is public for the same reason `displayText` is: paint lives in
  another module and asking here is what makes the answer one answer.
- **A `nowrap` or `pre` text is cached under one key rather than one per width.**
  It is one line per newline whatever room it was offered, so a key per width was many
  entries holding the same answer -- and worse, layout and paint asking about
  different widths each missed the other's, so a table, whose cells are all
  `nowrap`, paid for the wrap twice over and got slower when the lines were
  first cached. The longest word is worked out only where it can be used, since
  a `nowrap` text cannot be squeezed to it and scanning for it was an answer
  thrown away. `pre` joined it in SIG-207, when it stopped being `normal` under
  another name -- its answer does not depend on the width either, and keying it
  per width would have reopened the miss for every chart, rule and paginator.
- **A text's measurement is cached per width and keyed on the resolved style
  _object_.** The cascade hands back a new `Style` when anything about it changed
  and the same one when nothing did, so comparing the reference answers "does
  this measurement still hold" exactly -- with no list of layout-affecting
  properties to keep in agreement with `LAYOUT_PROPERTIES`. A list would be a
  second copy of that set, and the day they disagree is the day a text is drawn
  at a width it was not measured at.
- **`text-transform` is applied before the measure, not at paint time.**
  `uppercase` is what makes a line wider, which is the reason `LAYOUT_PROPERTIES`
  carries it at all -- so `displayText` is what both the measure and the paint
  read, and they cannot come to disagree about what the string is.
- **A control character is decided here, because the grid only refuses one.** The
  cell grid throws on one rather than dropping it, deliberately: a row is painted
  one call at a time, and a newline that took no cell painted a whole paragraph
  onto one line. That rule is the grid's and it is right; what it needs above it
  is somebody to say what a control character _means_, and that is `displayText`,
  for the same reason `text-transform` is applied there. A tab becomes a space,
  since the grid models no tab stops and a tab that measured one width and
  painted another takes a column off every cell to its right; a newline stays,
  since it is what a line is split on; everything else goes, since there is
  nothing for it to draw. Found as a `RangeError` out of `table()`, where
  `padCell()` had been ordinary string work -- which is also why
  `toDisplayText()` is exported: anything sizing a column has to measure what
  will be _drawn_, and a table that measured the raw string was a column out per
  tab.
  **It is the one definition code outside the tree uses to size what the tree
  will draw, and `stringWidth()` stays as it is (SIG-665).** A tab is a space here
  and nothing to `stringWidth()`, which is right where it is asked about a terminal:
  a raw tab's width depends on its column. So the rule is on the caller's side -- run
  the string through `toDisplayText()` before measuring it, rather than teaching the
  measure about a tab -- and the chart's readout, which measures what the tooltip
  will draw, does (see "The readout is worked out as the bubble draws it" in
  `packages/sigil/src/components/AGENTS.md`, which also records the components
  SIG-670 swept for the same slip and the ones it left, with the reason for each).
- **`printable()` marks the control characters a text would not draw as given,
  and reads the same set to find them (SIG-475).** Dropping one is right for the terminal and
  wrong for a file name: `bad<ESC>[31mname` is drawn as `bad[31mname`, which is
  not the name on disk. The file manager and the disk usage example each wrote a
  `printable()` that draws one as `�` instead, one code unit for one so a
  highlighter's offsets still line up, and the file manager's took a `keep` for
  the `\n` and `\t` of a file's contents. It is published from here, with that
  `keep`, because the question it answers is this layer's -- what a `text` draws
  for a control character -- rather than `/ansi`'s, which is about sequences, or
  `/width`'s, which measures what is drawn and decides nothing about it.

  There is one `CONTROL` pattern and both readers use it -- `printable()` builds its own
  class from `CONTROL.source` plus the format list below, so it cannot come to spell the set a
  second way: `sanitize()` decides
  what a text draws for each match and `printable()` decides what to mark, and
  the newline and the tab are each replacer's decision rather than a hole carved
  in the set. The text's own pattern was an enumerated range missing `\n`, which
  is the same set as `\p{Cc}` less the newline -- so the rewrite changes nothing
  a text draws, and `the one set of control characters` in
  `test/element/printable.test.ts` walks every code point to say so: for each one
  but the newline, `printable()` marks it exactly when `toDisplayText()` changes
  it.

  `\p{Cc}` alone is the set, and the three near misses were each measured rather
  than assumed. **`DEL` and C1** are in it, which is what the test pins. **A lone
  surrogate** is not, and needs nothing: `stringWidth()` gives it one column and
  encoding it as UTF-8 writes `EF BF BD`, so it already reaches the terminal as a
  one-column `�`. **A format character** was not in it, and SIG-484 added a narrow
  list beside it, recorded in the next entry.

- **`printable()` also marks a narrow, explicit list of invisible format
  characters (SIG-484, Chris's decision of 2026-12-05).** SIG-475 left every
  format character alone, which was right for a joiner and wrong for a name: a
  file name holding U+200B or U+202E is drawn without it, so two files whose
  names differ only by one look identical in the file manager and the disk usage
  example while differing on disk. Worth being exact about what this is **not**:
  it is not a defence against the `gpj<U+202E>exe.jpg` spoof reading as
  `exe.jpg`, because that cannot happen -- the grid stores no cell for a
  zero-width cluster, so a text holding U+202E renders without it and in the true
  order (`should show a name as it is even though the grid never reorders a line` in
  `test/element/printable.test.ts` measures it). What
  it fixes is names that look the same, and it keeps the name honest if the grid
  ever starts reaching the terminal with one.

  The set is a list in `INVISIBLE`, written as escapes, and **never `\p{Cf}`**:
  that class holds U+200D, the joiner inside every family emoji, and U+200C,
  which Persian spells words with. What is marked, each as one `�` for one code
  unit:

  | characters             | what they are                                                                        |
  | ---------------------- | ------------------------------------------------------------------------------------ |
  | U+061C, U+200E, U+200F | the Arabic letter mark, LRM and RLM                                                  |
  | U+202A to U+202E       | the embeddings and overrides, RLO included                                           |
  | U+2066 to U+2069       | the isolates                                                                         |
  | U+200B                 | the zero-width space                                                                 |
  | U+2060, U+FEFF         | the word joiner and the zero-width no-break space, which is also the byte order mark |
  | U+2061 to U+2064       | the invisible operators                                                              |
  | U+206A to U+206F       | the deprecated format controls (swapping, Arabic shaping, digit shapes)              |

  Left alone: U+200D and U+200C (emoji sequences, Persian), the variation
  selectors (U+FE00 to U+FE0F, so an emoji presentation is intact) and the
  Mongolian ones. **The invisible operators are in**, because they are zero width
  and drawn as nothing, only mathematics uses them, and a file name has no reason to
  hold one -- so what it gains from showing them is a name that can be told
  from another and what it loses is nothing. **The deprecated format controls U+206A to U+206F are in** for the same reason, found by review: Unicode deprecated them and nothing is spelled with them, so a name holding one is a lookalike and nothing else. **U+180E is out:** it is a format
  character with no width since Unicode 6.3, but traditional Mongolian still
  spells final vowels with it, and a joiner is the shape of the case the list
  exists to protect. The rarer ones SIG-484 left out are decided by SIG-901, in the next entry.

  **A file's contents go through the same list**, because the preview passes
  `'\n\t'` as `keep` and nothing else. So an LRM or a zero-width space inside a
  file previews as `�`, one column, which also moves its wrapping by that much.
  That is accepted as the point rather than a cost -- a stray U+200B in source is
  exactly what a reader wants to see -- and it is the case for Hebrew, Arabic and
  Thai text that carries marks of this kind. A caller that wants them dropped as
  before names them in `keep`.

  `keep` takes any of them as well as the control characters, so a caller that
  wants a byte order mark through can say so. The two file examples already
  drew every name through `printable()`; nothing in either changed, and a
  file's contents are decoded by `TextDecoder`, which removes a leading byte
  order mark, so the preview marks only one inside the file.
  `the one set of control characters` now asserts the difference between
  `printable()` and a text is exactly this list, for every code point, so a
  character joins it by an edit to the test too.

- **The rarer invisible characters SIG-484 left out (SIG-901), and the principle
  that sorted them.** `printable()` marks a character that **draws as nothing on
  its own**, unless it is part of a sequence whose whole purpose is to draw
  something visible. That is a question about what a name can hold with nothing
  to show for it, and it is why the list is not `\p{Cf}`: a joiner draws in company.
  Decided from the planner's reading of the ticket and open to Chris's review.

  | characters             | decision                                                                   |
  | ---------------------- | -------------------------------------------------------------------------- |
  | U+2065                 | marked: unassigned, between the isolates and the deprecated controls       |
  | U+FFF9 to U+FFFB       | marked: the interlinear annotation characters, which no name uses          |
  | U+E0001                | marked: the deprecated language tag                                        |
  | U+00AD                 | marked: the soft hyphen                                                    |
  | U+3164, U+FFA0         | marked: the Hangul fillers of the compatibility block, which draw as blank |
  | U+E0020 to U+E007F     | marked **outside the England, Scotland and Wales flags**, left inside them |
  | U+034F, U+115F, U+1160 | marked only when nothing that draws shares their grapheme cluster          |

  **Tag characters** are marked except in the sequence they exist for: U+1F3F4, then
  tag digits and lowercase letters (U+E0030 to U+E0039, U+E0061 to U+E007A), then
  the cancel tag U+E007F. England, Scotland and Wales are `gbeng`, `gbsct` and
  `gbwls`, and pass through byte for byte and at their width of two. The base is
  the black flag **only**, not any emoji, and that is narrower than the ticket's
  "a base emoji" on purpose: a tag run behind a smiling face or a letter is how text
  is hidden inside an emoji, and no sequence the Unicode data lists has another
  base. An unterminated run, a stray run, a cancel tag alone and a run behind
  anything else are marked. A flag that is followed by more tags keeps the flag
  and marks them. The body was checked by shape, three to six characters, and is
  **a list of the three** since SIG-1050: see the entry after this one.

  **Two code units, so two replacements.** The tag characters and U+E0001 are
  astral, and `printable()` promises one replacement per code unit so that an
  offset into the result is an offset into the original. So one of them is
  written `��`, two columns -- which is what the promise costs, and the other
  reading (one `�` per code point) would have broken every offset after it.
  `keep` takes an astral character whole.

  **U+034F, U+115F and U+1160 are asked of the cluster, not of their
  neighbours.** `graphemes()` is what the width code, the wrapper and the canvas
  read, so a character is judged on the unit they draw: it is left when its
  cluster holds a character that draws (a letter, a jamo, a symbol), and marked
  when the cluster is it alone, it with other such characters, or it with marks
  and spaces. Measured, not assumed: `e` U+034F is one cluster, U+034F `a` is
  two, and U+1100 U+1160 U+11A8 and U+115F U+1161 U+11A8 are each one. The first
  is two columns and keeps its filler vowel; the second is **zero** columns under
  `stringWidth()` (the lead filler is default-ignorable and the vowel and tail add
  nothing to it), so a cluster is also marked when its width is 0, and the
  replacement takes the column (Grok, round 1). A name that begins with a combining grapheme
  joiner is marked too. It runs before the pattern pass and on the original text
  because the `�` that pass writes is itself a symbol and would read as a base.
  The test that asks for a cluster is skipped for a string with none of the
  three, so plain text builds no segmenter. The limit is that this is as good as
  the cluster rules of the ICU the runtime carries: a conjoining syllable the
  engine does not join leaves the filler marked, which is the safe direction.
  U+3164 and U+FFA0 have no sequence they belong to and are marked everywhere,
  and U+115F and U+1160 in a cluster with only fillers are marked. **The limit
  is deliberate, and SIG-1050 decided to keep it:** a cluster with any base keeps
  the character, so U+034F inside `file` is left and `fi<U+034F>le` draws like
  `file`, and a filler after a complete syllable is left too. Telling a joiner that
  does work from one that does none needs the script's rules, not the cluster's,
  and the rules are not there to be had: the combining grapheme joiner is how a
  collation contraction is broken between **two letters** (the Slovak `ch`), so
  `c<U+034F>h` is a legitimate use that no script table says is wrong, and the one
  thing that separates it from `fi<U+034F>le` is the language. The principle was
  to leave one that is in a cluster with a visible base. A
  private use character counts as a base (a Nerd Font glyph draws); an unassigned
  one does not.

  **The rest of the default-ignorable code points were decided by SIG-1050**, in the
  entry after this one.

  **The soft hyphen is marked, and prose shows it.** A terminal draws nothing for
  U+00AD in most fonts, which is the classic invisible difference between two
  names, and `printable()` is not a hyphenation engine. Text previewed through
  `printable()` with a soft hyphen in it shows `�` there. That follows from
  Chris's decision of 2026-12-05 that a file's contents keep going through
  `printable()`, marks included, and is not reopened here.

  Everything is in `test/element/printable.test.ts`, one test per group, the three
  flags unchanged in bytes and in width, and each mark sabotaged: removing
  it from the list, the tag class, the flag alternative, the cluster pass or the
  filler's place in the base exclusion each fails a named test. `the one set of
  control characters` still walks every code point and now expects exactly this
  set, so a character joins it by an edit to the test too.

- **What SIG-901 left, decided (SIG-1050): the other default-ignorable code
  points, a flag's body, and a joiner beside a base.** Decided by the planner's
  reading of the ticket, open to Chris's review. The principle is SIG-901's, a
  character that draws as nothing on its own is marked unless a script is spelled
  with it, and each of the three questions it left is answered by it.

  | characters                                                          | decision                                                                     |
  | ------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
  | U+FFF0 to U+FFF8                                                    | marked: unassigned, below the annotation characters, which are marked        |
  | U+E0000, U+E0002 to U+E001F, U+E0080 to U+E00FF, U+E01F0 to U+E0FFF | marked: unassigned, in the tag block and either side of the selectors        |
  | U+1D173 to U+1D17A                                                  | marked: the musical beams, ties, slurs and phrases, which only notation uses |
  | U+17B4, U+17B5                                                      | marked: the Khmer inherent vowels, which Unicode discourages                 |
  | U+1BCA0 to U+1BCA3                                                  | **left**: a Duployan word is spelled with them, which makes them a joiner    |
  | U+2800                                                              | **left**: a cell of braille art                                              |
  | U+E0100 to U+E01EF                                                  | left: the variation selectors supplement, as the others are                  |

  The unassigned ones are marked for the reason U+2065 is: they are unassigned
  **and** default-ignorable, so they draw as nothing and a name has no use for them
  (an unassigned character that is not default-ignorable, U+0378, is drawn and is
  not marked). The range goes
  past the ticket's list, which stopped at U+E001F, to U+E0080 and up: the
  ticket's list was the part of the default-ignorable set that SIG-901 had
  named, and leaving the rest of the same unassigned block would be a rule with a
  hole in it. The Khmer vowels are marks and are marked on a consonant too, since
  they draw nothing there either. **The musical controls are marked** on the
  invisible operators' reasoning, that only one trade uses them and a terminal draws
  none of the beam. **The shorthand controls are left** on U+180E's: a letter overlap
  is spelled into a Duployan word, so it is the shape of the case the list exists to
  protect and no name needs one to look different. What is kept is the string:
  the canvas stores no cell for a zero-width cluster, so the controls are not
  drawn by a terminal here either way, and `text(printable(s))` draws a Duployan
  word without them, as it did before this entry. The controls stay in the name so
  that it is the name on disk.

  **U+2800 is left, and that parts company with `escapeControls()`**, which escapes
  it (it also escapes U+1BCA0 and the variation selectors supplement, which are left
  too, for the same reason: it echoes a value and this one previews a name or a file). That function echoes a value, which is
  not art, and the blank pattern is a lookalike for a space there. Here a file's
  contents go through `printable()`, and a file of braille art written elsewhere
  holds U+2800 for every empty cell, so marking it would turn each into `�`. (Sigil's
  own charts and sub-cell canvas never write one: an empty cell is a space or
  nothing there.) A lone U+2800 in a name remains a lookalike for a space, and
  U+3164 is marked for being that very thing, which is the inconsistency this
  accepts and the cost of it, taken because the
  alternative is a rule about what stands next to it, which is more than a one for
  one replacement should carry.

  **A joiner beside a base stays as it is,** and the reason is in the cluster
  paragraph above: it needs the language, and `c<U+034F>h` is a use. The test
  `should leave U+034F inside a cluster with a base` pins it, so widening it is a
  decision made against that test.

  **A flag's body is a list: `gbeng`, `gbsct` or `gbwls`.** The Unicode emoji data
  lists exactly three subdivision flags, and they have been the same three since
  Emoji 5.0, so the list costs a constant of three alternatives and closes the hole
  the shape check left: a body of the right length and any letters, so `gbxyz`
  passed, and so did up to six letters of hidden text. What it costs is a valid
  tag sequence that is valid but not in the emoji set (RGI), such as `usca` for
  California, being marked; a terminal draws the emoji set, and the rest as a
  black flag with nothing after it. This is a policy about the emoji data and
  not a check of what a font can draw. A subdivision the data adds later is an edit to `FLAG` and to the test,
  and `printable.test.ts` names one that is not on the list for each of the
  length, the shape and the letters.

  The test's `ASTRAL` and `INVISIBLE` lists were widened to match and `the one set of
  control characters` still holds the set to them, for every code point. Each of
  the above was sabotaged: the flag back to a pattern, the Khmer vowels, the
  musical range, the E0080 range and the FFF0 end of the list each out of the
  set, and U+2800 into it.

- **A `nowrap` text's minimum is its widest line, not its whole string.**
  `stringWidth()` reads a newline as nothing, so a label broken over two lines
  reported the two added together as the narrowest it could be -- and a row beside
  a description placed it twice as wide as it draws, with everything after it
  pushed along. The width was already the widest line; only the minimum
  disagreed.
- **`white-space` is three values, only `normal` wraps, and `pre` and `nowrap`
  are the same answer here.** `Text.#wrap()` is the one place a text reads the
  property, and it asked `whiteSpace === 'nowrap'` -- so `pre` went through
  `wrap()` with `normal`, broke at the box's width and dropped the spaces at a line
  end, and a `'│   '` beside an `x` rendered `│x` (SIG-207). What each value means
  now, and where it departs from CSS:

  | value    | wraps at the box | a space at a line end | a run of spaces | a `\n` |
  | -------- | ---------------- | --------------------- | --------------- | ------ |
  | `normal` | yes              | dropped               | kept            | breaks |
  | `pre`    | no               | kept                  | kept            | breaks |
  | `nowrap` | no               | kept                  | kept            | breaks |

  `pre` is CSS's `pre`, exactly: every space kept, a break only at a newline. A
  line wider than its box is not wrapped and is cut by `text-overflow` where the
  box clips it, which is what not wrapping costs in CSS too.

  `nowrap` departs from CSS and is **left that way on purpose.** CSS's `nowrap`
  collapses a run of spaces to one, drops them at a line end, and reads a newline
  as a space; here it keeps all three, which is what made it the value everything
  that needed a space to survive reached for while `pre` did not work. Every table
  cell, the tree's guides, the prompts' `before`/`caret`/`after` halves, the
  badge's padding and the key-help footer are `nowrap` and rely on it keeping
  spaces, and the collapse would move all of them to buy fidelity to a name. So
  the two differ only in what the author meant: `pre` says the spaces are content,
  `nowrap` says the line must not break. Neither is to be "fixed" toward the
  other, and a built-in already written with one is not to be moved to the other
  for its own sake -- the tree's entry records why it is `nowrap`, and that reason
  did not become wrong.

  `normal` departs from CSS the other way, also on purpose: it is `wrap()`'s rule,
  which keeps leading indentation and interior runs where CSS collapses both, so a
  command inside a note keeps its indent. The one CSS rule it does keep is the
  one with consequences: the whitespace at a line end goes, so a text of nothing
  but spaces measures **zero**. The choice list's pointer column, the palette's
  pointer, the toggle's refused blank names and the typewriter's visible cursor
  are each written around that, and it stays -- a `normal` text that held its
  trailing spaces would be a text that cannot be wrapped without leaving a
  column of them down the right edge.

  The four built-ins that already wrote `pre` -- `chart.ts`, `paginator.ts`,
  `rule.ts` and `calendar.ts` -- were checked by rendering each before and after
  at colour levels 0 and 3, and every byte is the same: each also declares a
  `width` equal to what it draws, which was the half doing the work while `pre`
  was not, and is what `pre` now measures anyway. Their widths stay.

  What `pre` does **not** reach is the template's own whitespace rule. The `ui` tag
  and JSX both join a run that crosses a source line break into one space before
  the string reaches a text, so a literal multi-line `<text white-space="pre">` is
  one line, not HTML's `<pre>` -- the newlines have to arrive through an
  interpolation, which is passed through as it is. That rule is the template's and
  is recorded there. The other reader of the property is `decrypt()`'s
  `limitAt()`, which honours `nowrap` and not `pre`, over a whitespace model of its
  own that drops a trailing gap under either; it is the component's to settle. See
  `test/element/white-space.test.ts`.

- **`resolveStyles()` with no sheets is the degenerate case of the cascade, not a
  second way of resolving a style.** It builds a `Restyler` over no stylesheets,
  which is props and inheritance with nothing matched -- so `box({ padding: '1' })`
  lays out padded without anybody having written a sheet, and there is still only
  one implementation of what a resolved style is. The walk is in document order,
  because a child's inherited values come from its parent's resolved style.
- **`arrange()` matches boxes to elements by index.** That is what the layout
  engine guarantees and says so: `result.children[i]` answers for
  `node.children[i]` whatever `order`, `display: none`, or the same node
  appearing twice did to the placement. Matching by identity would collapse two
  appearances of one node into one box, which is the bug the layout engine
  already carries an entry for.
- **It also writes the two rectangles more than one pass above needs.** The clip
  is one and was always one; `extent` and `scrollable` joined it in SIG-110,
  both taken on the way back up, and the argument is the clip's said twice
  over -- paint culls against the extent, the hit test skips a subtree by it
  and `scrollRange()` reads the scrollable region, so three walks computing
  one union would be three answers to one question. "A scroll box" in
  `src/components` has what each of them is and why the cheaper rule for
  either is unsound.
- **And it collects the elements that have not been _told_ the size it just gave
  them, for a caller that asks.** An optional third argument, a `Set` added to
  rather than cleared, because a caller that lays out twice in one pass must
  not lose the first answer to the second agreeing with it. Not "whose size
  moved", which is what this entry said for one commit and what the mechanism
  stopped being: the size a handler was told is recorded after it returns, so
  a handler that **threw** is asked again even though the box is already at
  its new size -- see "Windowing a long list" in `src/components` for the
  measurement that forced that. What it is all for is `Element.onResize`,
  which is the one hook `arrange()` is the writer behind -- and the dispatch
  is deliberately **not** here, because a handler that builds elements leaves
  them below the cascade and `arrange()` has no sheets to resolve them
  against. A caller that passes no collector sees no change at all, which is
  what keeps a bare `arrange()` a layout rather than a frame.
- **`Element.onLayout` is collected after every layout, because what it depends on
  is another element's box.** SIG-221, for the tooltip, whose bubble has to follow
  an anchor that moves for reasons with no writer it can hear: a scroll of an
  ancestor whose `onScroll` is somebody else's, a sibling that wrapped, an
  animation. `onResize` could not carry it -- it is asked only when the element's
  _own_ size moved, and widening it to "a layout happened" would break the rule
  `should tell nothing where no box changed size` pins. So it is a second hook in
  the same collector and the same dispatch: `settleResized()` calls it after
  `onResize` on an element carrying both, and asks `onResize` its own told-size
  question again there, because being collected for `onLayout` must not tell
  `onResize` about a size it already knows. The handler does the comparing and
  must answer `false` once nothing it reads has moved, or the frame spends every
  pass the bound allows. A tree with no `onLayout` collects exactly what it did.
- **Paint is `z-index` then document order, and `visibility: hidden` skips the
  element rather than the subtree.** Hidden is a skip rather than a return
  because `visibility` inherits: a descendant is hidden because it inherited the
  value, and one that sets `visible` is drawn. That is CSS.
- **The walk fills a box's background and nothing else paints one, and a text
  is handed no ancestor's colour.** Showing through is the painter's: a glyph
  with a `DEFAULT_COLOR` background keeps what is already in the cell, so paint
  order alone puts a box's colour behind its text, its border, a `raw` child, and
  anything painted over it later -- including a text with no coloured ancestor
  that sits on a coloured sibling, which no value carried down the walk could
  reach. See "A glyph keeps the background under it" in `src/canvas`, and
  `test/element/background.test.ts`.
- **`LayoutNode.children` is readonly, because the element tree's children are
  its own.** Nothing in the layout engine writes them, and an implementation
  cannot hand out an array anything may splice.
- **A link is `href` on a text, a reserved name rather than a property (SIG-197).**
  The canvas has carried a link in every cell's style since it was written, and the
  painter wrote `link: ''` for every element, so nothing above the grid could set
  one. A URL is content, not style -- no theme restyles it -- so it is a reserved
  name beside `id` and `tabindex`, and it is **not inherited**: the cells a link
  covers are the cells its text draws, so a box has none of its own to give one,
  and a fill under a linked word is not a link. It is added to the text's glyphs in
  paint, not in `cellStyle()`, for the same reason. A URL holding a control
  character is refused where it is given, because the canvas would refuse it a
  frame later and far away. `renderToString()` at colour level 0 leaves the link
  out with the colours: that level means "write no escape sequence", and the
  cascade cannot drop a link the way it drops a colour because a link is not style.
  Whether the terminal draws OSC 8 at all is the caller's question --
  `supportsHyperlinks()` answers it -- and the live renderer writes whatever it is
  given, as it always has. See `test/element/href.test.ts`.
  `RESERVED` names `href` (SIG-633), which it did not for a long while: the
  constructor and `setProps()` read it in `#apply()` and `setProp()` did not
  route to it, so one name had two answers. Now they are one path and one check.
  Whether a `<box>` may be given one is the template's question and is recorded
  under "`href` is a `<text>` prop" in `src/template`.
- **A focus handler is told after the move has committed, and is never re-entered
  (SIG-278).** `onFocusChange` used to run inside `setState()`, between the
  router's two state writes and before `current.set()`, so a handler that moved
  the focus saw a half-done move and finished it twice: a blur handler sending the
  focus on to a third element left two with `:focus` and `.sigil-focus`, and one
  putting the focus back -- a trap -- was a no-op, because `current` still named
  the element it was restoring. Now `setState()` hands the element to `focus.ts`,
  the router's `focus()` commits both states, `current` and the scroll into view
  through `moveFocus()`, and the queue drains when the outermost move lets go. The
  rules, each pinned in `test/input/input.test.ts` or `test/element/element.test.ts`:
  - **Told in the order the states changed, and each told the state it has when
    its turn comes**, nothing if that is what it was last told. So a move a
    handler makes joins the end of the queue rather than nesting, an element a
    later move has already taken the focus back from is not told it had it, and
    in a drain that settles the last word every handler hears is the state its
    element ends in.
  - **A throw stops nothing.** The move stands, every other handler is still
    told, and what was thrown is raised once the queue is empty -- one error as
    itself, more as an `AggregateError` -- which is the graph walk's rule in
    `src/signals/graph.ts`. A throw from the commit itself, an `onScroll` the
    scroll into view woke, is held the same way, since leaving the hold up would
    silence every handler for the life of the process.
  - **A handler that threw is not asked again** until its state flips again, so
    whatever it had not drawn stays undrawn. That is the one disagreement left
    and it is the handler's own: for focus the router moves, the state, `:focus`
    and `current` always agree,
    and a control's class agrees with them for as long as its handler returns.
    Telling it again on the next move was the alternative and is refused, because
    the framework cannot know whether the handler drew before or after it threw,
    and a guess is wrong for one of the two. Chris's decision.
  - **The router is the one writer of the focus while it is moving (review round
    2).** `setState('focus')` while a move is committing or being announced
    throws, naming `focus()`. Taken, the write the queue deferred landed after
    `current` already named the real target: a blur handler restoring itself with
    `setState`, or an `onScroll` the scroll into view woke, left two elements with
    `:focus` and the role while the keys went to one. `moveFocus()` writes the two
    states itself, and the permission is the **one element** it is writing at
    that instant, spent by the write it allows (round 3): `setState()` runs the
    tree's mark callback between its check and its return, and a flag held across
    both writes let that callback write any element's focus -- two focused again
    -- or call `focus()`, whose own `finally` cleared the flag under the router's
    second write. A `focus()` from inside the router's own writes is therefore
    allowed and **wins**: the router counts its moves, the inner one takes the
    element the open move was writing towards as the one losing the focus, and
    the open move stops at its next step rather than putting a second element in
    `:focus`. Each step of a move runs whatever the one before threw, and
    `setState()` announces in a `finally` around the mark, so a throwing mark
    callback cannot leave a state written with `current` naming somebody else.
    A handler that wants the focus moves it with the router's `focus()`,
    which the trap test already spells. Outside a move a direct `setState('focus')`
    is unchanged -- nothing is holding, the queue drains at once and the handler
    runs before `setState()` returns -- but the router knows nothing of it, so
    `:focus` matches and `current` does not name the element. That is what an
    element with no router has, and it is the app's own disagreement.
  - **A drain gives up when it tells one element a hundred times** with `Focus did
    not settle`, for handlers that keep moving the focus round a cycle -- inline,
    that overflowed the stack; a queue would spin for ever. `MAX_PASSES` in
    `src/signals/effect.ts` is the same bound for the same reason. Per element,
    since round 2: a chain that only moves on tells each element at most twice
    however long it is -- gaining the focus and passing it on, and the one that
    keeps it once -- and a total of a hundred gave up on a sixty-control chain at the
    fiftieth. Giving up forgets what the element it stopped on and every one still
    queued were last told, so each is told at its next change whichever way it
    goes -- leaving the old value in place made the element left focused sit
    without the role and skip its next blur as a change it had heard. An element
    whose state cannot be read is forgotten the same way, and the drain releases
    its latch in a `finally`; a throw outside the handler's `try` used to leave it
    set and every later change in the process untold. The `finally` is insurance
    no test reaches -- with the read caught, nothing else in the loop throws.
  - **One queue per process, not per router.** An element does not know which
    router owns it, so the queue cannot be partitioned, and the signals layer's
    batch is global for the same reason. So a `focus()` on one router made from
    another's handler commits at once and returns before its own handlers run;
    they are told when the outermost move in the process lets go, and what they
    throw is raised from that outer call. Draining a nested move's own
    announcements before it returns was the alternative and is refused: the
    nested move a trap makes is on the same router and names the element whose
    handler is running, so draining it re-enters that handler, and a handler that
    writes its class after calling `focus()` overwrites the newer answer.

  History: [docs/history/a-focus-handler-is-told-after-the-move-has-committed.md](../../../../docs/history/a-focus-handler-is-told-after-the-move-has-committed.md).

- **The seven hooks are reserved props, so `box({ onKey })` works and a template
  has one path (SIG-305).** `onKey`, `onMouse`, `onPaste`, `onFocusChange`,
  `onScroll`, `onResize` and `onLayout` were plain fields that only an assignment
  after construction could set. `HANDLER_PROPS` names them, `RESERVED` includes
  them, and `Element.#apply()` assigns them -- so the constructor, `setProp()`,
  `setProps()` and a template's `applyProp()` all land in one branch. Assigned
  rather than merged, `undefined` clears, and **nothing is marked**: no layer
  reads a hook off a mark, the router and the frame read the field when an event
  or a layout arrives. A value that is neither a function nor `undefined` throws
  a `TypeError` naming the prop, rather than being stored and failing on the
  first event. The list is written out because it is what a type is read from:
  `HandlerProps` is `{ [K in HandlerProp]?: Element[K] }`, so the prop types are
  the fields' and cannot disagree with them. `ElementProps`' index signature
  widened by the hook types to admit them, which is the cost: `box({ padding: fn })`
  now type-checks and fails where the cascade refuses it, as a misspelled string
  value always has. The cost that is not acceptable is the other one -- a
  component that spreads its caller's `props` into its host and then assigns a
  hook of its own overwrote the caller's, with no error -- and `ElementPropsWithout<>`
  is its type half: see "A component's `props` may not carry a hook it owns" in
  `packages/sigil/src/components`. See "A host element takes the seven hooks as props" in
  `packages/sigil/src/template`.

- **A layout moves a viewport and nobody scrolled it: `arrange()` says so (SIG-897).** The
  `scrolled` mark is a caller's claim, and a sibling above growing, a pane opening or a banner
  pushing the column down moves every cell under a viewport with no caller at all -- the
  selection stayed on cells that now held other text, and the late look `lateMoves()` takes
  after a paint judges against the **current** frame's box, so it could not see it either.
  `arrange()` is the one place that knows, because it is where a box is written over the one
  before it. It takes an optional `shifted` map and records into it each **viewport** whose
  origin changed, keyed to the box it had -- which is the one the last paint drew -- and the
  renderer judges that map after the layout (`shiftedUnderSelection()`), asking where the
  viewport was **and** where it is against the rows the selection covers, so text moving off
  the selection clears it as much as text moving onto it. A viewport is an element that clips,
  carries a scroll offset, or is a `raw`: the elements that draw a window of something and
  that a selection is over. **Plain text a layout shifts is not judged**, and that is the
  limit rather than an oversight: a column of `text` pushed down moves its text under a
  highlight too, but every row of every list is such an element, so recording them is a
  record per row per scroll frame where this records a handful. The map keeps the **first**
  box seen and is emptied by its reader, not by the layout, because a frame lays out twice for
  an auto-height canvas and the second pass would otherwise take the first one's answer for
  where the viewport started. A size that changed with the origin where it was is not a move, and neither is **content
  shifting inside a viewport whose own origin stayed**: a clipping box whose first child grows
  moves the text under a selection and the box has not moved, which is the same limit as plain
  text. The place kept is the box **and the clip** the last layout left, because a viewport that
  leaves from under a selection inside an ancestor that has since shrunk is judged by what was
  visible then. One more limit, found by review: `arrange()` does not walk what is under a
  `display: none` node, so a viewport shown again afterwards is compared with the box it had
  before it was hidden, and a selection over where it used to be is cleared once on re-show.

  **A viewport that ends the frame where it started is not a move, however the passes got
  there.** A frame lays out more than once -- an auto-height canvas measures, arranges, finds
  it used more rows and arranges again, and a layout handler that changes the tree is followed
  by another -- so a viewport held to the bottom of an auto-height canvas is at one row after
  the first pass and back after the second, on **every** layout. The judge skips an entry whose
  origin is where it began, which is the question the scroll path deliberately does not ask
  ("whether the offset ended where it started within one frame"): a wheel up and down between
  two frames is a person's, and two passes of one frame are the frame's own. An entry is
  recorded when the origin **or the clip** changed, first one wins, so a pass that only
  narrows an ancestor's clip leaves the entry that a later pass's move is judged by with the
  clip the paint drew rather than the one the first pass wrote over. Both ends are pinned by
  `a selection over a viewport that one frame moved and moved back` and `...whose clip shrank
  in an earlier layout of the frame` in `test/components/selection-under-movement.test.ts`,
  and each fails when its half is taken out.
  Measured over a tree of 7,702 elements with 934 viewports, recording cost nothing beside the
  noise of a 4.3 ms arrange (a delta of -0.3 to +0.2 ms across runs) and judging all 934 took
  about 0.02 ms, and the judge runs only on frames that laid out, with a selection standing.
  A sibling that grows **below** a selection, or between two viewports so that only the other
  one moves, leaves it alone. See `a selection over a viewport that a layout moved without
  scrolling it` in `test/components/selection-under-movement.test.ts`.

- **`moved()` says the content moved, and `scrollTo(x, y, { carried })` says it did not
  (SIG-888).** The renderer drops a selection on the `scrolled` mark, and the only way to
  record one was `scrollTo()` -- which needs an offset that **changes**. That left four
  ways for text to move under a selection with no offset to say so: an unwrapped pager or
  diff view scrolled sideways (it keeps the column by hand), a following pager at
  `maxLines` (it drops as many rows as it appends, so the offset is the same number), a
  text area whose caret is brought back into view at paint, and a raw element like
  `TerminalView`'s, whose offset layout ignores. SIG-883 reported the last two by calling
  `scrollTo()` on a `raw`, which worked and cost a layout pass every frame the view moved.

  **`moved()` records `scrolled` and marks `paint`, and nothing else.** No offset is
  written, no `onScroll` runs -- nothing scrolled -- and **no layout is asked for**, which
  is the difference from the virtual `scrollTo()` it replaces: the boxes did not move.
  Measured over a tree of six hundred elements, a frame that moved a `TerminalView` went
  from about **0.48 ms** to **0.18 ms** (median of three runs of four hundred frames, on a
  machine other builders were loading: the shape is what matters). The paint mark is what
  asks for a frame, so it is the caller's whole job: a component that moved because it was
  redrawn has already invalidated its paint and pays nothing more.

  **A caller inside a paint says `moved({ painting: true })`, and pays for no frame
  (SIG-898).** A `TextArea` finds that its view moved _while it is being drawn_ -- the caret
  is brought back into view against the room the layout gave it -- and the first version told
  the element with a bare `moved()`. The renderer hears the mark in the same frame and clears
  the selection, and the paint mark it also wrote asked for **one more frame that drew
  nothing new**: a page key was two frames, the second identical to the first. `painting`
  records `scrolled` and leaves the paint mark out. It is a claim the caller makes about
  itself, like `carried`, and the element cannot check it: said from outside a paint it
  leaves the screen on the old window until something else asks for a frame, which is why
  the one caller is the one place that works the view out at paint. The alternative was the
  renderer ignoring a paint request made during its own paint for an element it had already
  drawn, and it is refused -- it needs to know what "already drawn" means for an element
  whose layers paint in turn, and a rule that guesses wrongly drops a repaint that was owed.
  Measured over a tree of six hundred siblings, a `TextArea` page key went from **2 frames to 1**
  and from about **0.25 ms to 0.13 ms** (median of seven runs of four hundred keys, alternating
  page up and down; the shape is what matters). The earlier figure here, 0.68 ms to 0.45 ms,
  was another tree and counted the repaint on both sides, so it is not comparable.
  `should be one, however far the view moved` in `test/components/selection-under-movement.test.ts`
  counts the frames, and fails with 2 when `land()` says a bare `moved()`.

  **It is for movement, and not for a text that changes in place.** The rule the renderer
  already follows is unchanged: a clock, a spinner or a list that swaps its items in place
  moves nothing, because answering every update would clear a selection on each tick of
  anything on screen. A component calls `moved()` where a person would say the text
  _scrolled_ -- a window sliding over something longer, a column kept by hand -- and says
  nothing where it merely _redrew_. A `TextArea` follows it: an edit that leaves the view where
  it was is silent, and one that moves the view -- Enter on the bottom row of a fixed-height
  area -- is a move.

  **`carried` is the opposite claim, for the one case the mark over-reports.** A pager that
  drops its first rows and scrolls up by as many leaves every cell showing the text it showed,
  so the `scrollTo()` it has to make to keep the reader's place cleared a selection over text
  that stayed put. `{ carried: true }` still writes the offset, still marks layout and still
  runs `onScroll` -- the box has to re-window -- and leaves out only the `scrolled` mark. It
  is a claim the caller makes about its own content and the element cannot check it, which is
  why it is a flag on the one writer rather than a way to write an offset quietly: the
  "only writer of `scroll`" rule that makes `onScroll` one hook is untouched. A carried
  scroll that shares a frame with an ordinary one still marks, because the mark is a set and
  the second write cannot take the first's away.

  **A move said from inside a paint is heard in the same frame.** A text area learns where
  its view is only at paint -- the room is the layout's, so a sibling that grew or a pane
  that opened puts the caret off the edge there and nowhere earlier. The renderer drains
  its marks at the top of a frame, so a mark recorded during the paint would have arrived
  a frame after the highlight went on; it looks at the `scrolled` set again after
  `paint()` and before the selection is laid over the cells, judges **only that set**
  and empties it. The rest of what a paint recorded is the next frame's, as ever. `moved()`
  marks `paint`, so a paint that says it asks for one more frame -- a repaint that finds
  everything settled, which is the cost of a move found at paint rather than before it.

- **A label or a glyph is measured without wrapping it (SIG-1339).** `#wrap()` ran
  `wrap()`, then `stringWidth()` on every line, then `stringWidth()` again on every
  word for the minimum, for every text at every width layout asked, and a list of
  choices is two hundred of them: on a `select()`'s first frame it was 29% of the busy
  time, 13% of it the grapheme segmenter reading a `❯` that is the same string on
  every row. `plain()` says, from the text alone, that `wrap()` returns it as it is
  whenever it fits and what it measures: words of printable ASCII with one space
  between them, whose width is their length and whose longest word is a scan, or a
  single word with no control, format or blank character in it that is not ASCII,
  whose width is asked of `stringWidth()` once and kept in a table of 256. Anything
  else -- a blank run, a tab, a newline, a control or format character, an escape, a
  non-breaking or ideographic space, a combining mark that stands alone, a joined
  emoji, a phrase in a script with spaces in it, more than 64 code units -- takes the
  general path, and so does a plain text at a width it does not fit, since breaking it
  is `wrap()`'s. The answer is the same object shape the general path builds, and
  `test/element/plain-text.test.ts` holds the two to each other over a corpus of
  those cases at widths either side of where each stops fitting, under `normal` and
  `nowrap`, and over every string of up to three characters from an alphabet that
  has the blank, the edge characters and a letter in it. Sabotaged by taking the
  longest word as the length: seven cases fail. `Cf` is left out of the non-ASCII
  word although the corpus agrees with the general path for it, because a joiner is
  where `wrap()` has rules of its own and the cost of leaving it out is a
  generic path for an emoji sequence.

  It is the first branch of `solveText()` (SIG-1338), which the two tickets wrote on
  separate branches over the same method: a plain text that fits is answered there,
  ahead of `wrapsAsItself()`, with `plain()`'s longest word kept as the text's, and
  what `solveText()` then does with any one-line answer -- `sameLine()` reusing it
  at every wider width -- applies to it as to the rest. The condition is the one
  `plain()` was written with, `unwrapped || width <= 0 || width >= plainWidth`,
  including that a `NaN` width is none of those and takes the general path.

  **The measurement is kept while the text and what wrapping reads of the style stay
  the same, which is the style object's identity and no longer a new object each
  restyle.** That half is `Restyler`'s, in `src/style/AGENTS.md`: the cache is still
  `current.style !== this.style`, and what changed is that a restyle which found
  nothing different hands the element the style it already had.

### Coded diagnostics on the element tree (SIG-904)

The codes and the rules are in "Coded diagnostics for templates, elements and
styles" in `src/template/AGENTS.md`. What is particular to the tree:

- **`setProp()` and a template share a code for a bad prop value.** A handler that is
  not a function and an `href` with a control character are `SIGIL_PROP_VALUE`, the
  code the template refuses `onKey="x"` and `<raw tracked="false">` under: one
  mistake, reached by the path that has the value. They stay `TypeError`s, as they
  were, and `href` is still refused where it is applied and not by a `href` check
  in a template (SIG-633).
- **What is coded is the tree's model, not its argument checks.** An element inside
  itself, a root moved into another element, a `before` that is not a child,
  children on a leaf and `setState()` of a state it does not own are the model; each
  is refused before anything moves, as the method already said. `setText()` on a
  box is not coded: it is the receiver being the wrong kind and the sentence is the
  guide. `SIGIL_FOCUS_UNSETTLED` is delivered with the errors a move collected, the
  way `SIGIL_EFFECTS_UNSETTLED` is delivered to the effect handler, and is coded for
  the same reason: what the error is about, not how it travels.
- **The unreachable `insertBefore()` check stays plain.** Its second `The element to
  insert before is not a child` is a broken invariant between `#parent` and
  `#children`, which is a bug in this file and says so in a comment. Coding it would
  give a guide to something nobody can do.

### What the element layer leaves unexported (SIG-1224)

The element tree is the layer a program drives with `createTree()`, `resolveStyles()`,
`arrange()` and `paint()` and nothing else (README, "The layers under the renderer"). The rule, the list and the
reasons are under "The layers are API, and the frame loop's steps are not exported" in
`src/style/AGENTS.md`; what is particular to this file:

- **The hit test is the input router's.** `hitTest()`, `ancestry()`, `paintOrder()` and
  `contains()` are one module, `hit.ts`, whose own header says it exists to stay clear of
  the drawing stack so the router can import it. A program that wants to know what is under
  a point has the router, which dispatches to it. They are exported from `hit.ts` and
  nothing else moved.
- **`settleStyles()` and `settleResized()` are the frame's.** `resolveStyles()` is the
  same settle handing back the restyler, which is what a caller that resolves and draws
  wants. `settleStyles()` hands back the `Update` a loop needs to decide what to lay out
  again, and a caller that is not writing a frame loop has no use for it.
- **`clipsContent()` and `overlaps()` are `scroll.ts`'s, for the input router.** The
  header of that file records that they live there so the router can read them without the
  drawing stack behind it, which is also the reason they are not an API.
- **The element layer has no frame loop, and the README says so.** What redraws is the
  renderer's decision about _when_, and the example under "The layers under the renderer" is a complete
  program that draws, reports what `tree.take()` returned to the restyler, and draws again.

### A text edit that every width measures the same is a paint (SIG-1338)

`setText()` used to mark `layout` whatever it was given, and a layout of an
auto-width mount is the whole of a spinner frame's cost (see "What a spinner or a
progress update costs" in `src/components/AGENTS.md`). It marks `paint` instead when
nothing a layout would read has moved.

- **What is compared is what the layout was told.** `#measuresTheSame()` re-solves the new
  content at every width the last layout asked about (`#measured` holds them) and compares
  the `Measurement` -- `height`, `width`, `minHeight`, `minWidth` -- at each. A layout is a
  function of those answers and of widths those answers decided, so equal answers make a
  layout that would place everything where it was. The new lines are installed as the
  answers, so the paint that follows draws the new text.
- **Where the answer is no, or cannot be given, it is a layout**: nothing was ever measured,
  the measurements were dropped (`invalidateMeasure()`), the style is not the one the text
  was measured under (a `text-transform` that moved), more than `MOST_WIDTHS` (8) widths are
  held, or the handler epoch moved. The bound is for a text asked at a different width by
  every frame of an animation, which would otherwise re-solve an ever-growing map on every
  edit.
- **The handler epoch is part of "what the layout was told".** `onLayout` is owed a call by
  every layout, and a hook assigned to an already placed element is owed one by the next.
  `handlerEpoch()` moves when that happens, `#measuredFor` records the epoch it was solved
  at, and a text whose epoch differs is a layout, so a late `onLayout` still hears of the
  edit. Found by `incremental-layout.test.ts`, which is what holds it. **What changed in the
  contract:** "owed a call by every layout" is unchanged and a size-preserving edit is no
  longer a layout, so an `onLayout` on a text, or on an ancestor whose child's text was
  edited without moving a size, is no longer called for that edit. Nothing in the
  repository relied on a call for an edit that moved nothing, and the renderer has no hook
  for a paint to give such a handler instead.
- **The marks a tree reports changed with it.** `demos/element/01-tree.js` edits `·` to
  `✓` and prints the marks: `layout=2` is now `layout=1 paint=1`, and the pinned frame is
  the same. The pin in `packages/cli/test/demos/element/01-tree.txt` was rewritten for that
  one line and for nothing else.
- **A paint-only edit can write less than a layout would have, and never different cells.**
  A layout of an auto-width canvas can re-emit a whole region that the diff then finds
  unchanged in what the user sees -- measured on a random tree whose text is clipped: an
  `invalidateMeasure()` and a frame wrote 220 bytes of the same blank rows, and the paint
  wrote none. `frame-skip.test.ts` compares the **screen** after every frame on a terminal
  for that reason, and bytes on a pipe, where a layout re-emits nothing.
- **The epoch is the one the text was last solved under, and a re-solve is not a layout.**
  `#wrap()` stamps a new `MeasuredFor` whenever the style object or the text differs, so a
  colour-only restyle and a paint between a hook's assignment and the next layout moves the
  stamp forward, and the next same-size edit is a paint. The hook is still called by the next
  layout that runs, so nothing is lost but the promise in the entry above that the _very next_
  edit is a layout. It was found by review and left, because the repair -- carrying the first
  epoch forward -- would make every later edit a layout once any hook had been assigned late,
  which is the cost this section exists to remove.
- **A one-line answer is reused only where the line is the content.** `wrap()` drops the
  blanks that open a line it had to break before, so `  ab` is `ab` at a width of 2 and
  `  ab` again at 10; `one` is recorded only when `lines[0] === content`, which a text
  that fits has trivially. The first version recorded any one-line answer and lost an indent
  after a pane was dragged wider; found by review and held by the leading-blanks cases in
  `text-measure.test.ts`.
- **`wrap()` is not called for a text that fits.** `wrapsAsItself()` and `stringWidth()` give
  `[content]` where `wrap()` would, the longest word of a content is cached on the
  `MeasuredFor`, and `sameLine()` reuses a one-line answer at every width from the line's
  own to wider. `text-measure.test.ts` compares every answer to a reference written out from
  `wrap()` and `words()`, over thirty texts at seventeen widths in five orders.
- **`Tree.take()` of a tree nothing marked is one shared answer.** `NO_MARKS` is returned
  without swapping the tree's own sets, which are empty, and each of its eight sets is a
  `SealedSet` that throws on `add()`: the shared object must not be a place a caller's write
  persists. `Marks` is the public type and a caller that wrote to a taken set -- nothing in
  the repository does -- now gets a `TypeError` where it used to write to a set that was
  discarded. `isEmpty()` names all eight sets, and `text-measure.test.ts` marks each kind
  alone so that dropping one fails.

### A scroll into view is asked again after the layout (SIG-1376)

**Was it real?** Yes, and it needs no listener. `scrollIntoView()` reads the target's box
from the last arrange, so a handler that changes what a scroll box holds and moves the focus
in the same call asks about a box the change has not yet moved. SIG-1371's second review round
saw an offset that did not follow the focus out of an `onScroll` handler and guessed this; the
guess was right about the mechanism and the reach is wider than that probe. The smallest
reproduction is a four-row `ScrollBox` over a one-row spacer and twenty focusable rows, with a
key handler on the first row that sets the spacer's `height` to 10 and focuses row 15, read
after a frame (`test/element/scroll-reveal.test.ts`, through `runApp()` and
`createTestTerminal()`):

|                                 | `scroll.y` | row 15's box               | on screen                  |
| ------------------------------- | ---------- | -------------------------- | -------------------------- |
| before the fix, after the key   | 13         | `y: 16` (the old layout's) |                            |
| before the fix, after the frame | 13         | `y: 12`                    | **no**, the view is `0..4` |
| after the fix, after the frame  | 22         | `y: 3`                     | yes                        |

13 is `16 + 1 - 4`, the offset that was right for a layout the same handler had already
made wrong. The same read sees **no box at all** for a row the handler built and focused in
one go, and returned `false` without scrolling, which is the other half of the ticket's "two
focus moves inside one frame across a reflow" and is a test of its own.

**What was decided.** The call keeps the scroll it made, because a caller reads the offset
straight after it and an `onScroll` handler has always heard it in the middle of the move --
`focus-ring.test.ts` and `input.test.ts` hold both, and the ring is SIG-1374's file. It also
leaves a request on the element's tree, and the frame looks again once it has arranged:

- **`scrollIntoView()` records it, not the ring**, so an app calling it by hand gets the same
  guarantee (within the limit below) and `focus-ring.ts` is untouched. One request per tree, the latest, in a
  `WeakMap` in `scroll.ts` -- not a new set on `Marks`, which is public and read by the
  README, and not a hook on the element, because `onLayout` is a single function that a
  tooltip already owns. It is left **only when the tree holds a change that implies a
  layout** (a `classes`, `within`, `children`, `layout` or `props` mark), because that change
  has asked for the frame that will pay it. A first version asked for one with a paint mark of
  its own, and the debug overlay -- which follows with `scrollIntoView()` from `onFrame()` --
  drew `f17 # -P` where it had drawn `f15 # --`: two frames and a paint it had not asked for,
  caught by the website's recorded demo of it. With nothing pending in the tree the boxes the
  call read are current as far as the call can see -- which is the limit: a **signal write
  that no effect has flushed yet** marks nothing until the frame's own flush, so a by-hand
  `scrollIntoView()` right after one leaves no request and reads stale boxes (round 2 measured it:
  the row ended off screen). The focus ring is not exposed, because its own move marks
  `classes` and `within` before it calls. Closing it would mean leaving a request on every
  call and asking for a frame, which is what the first version did; a caller that writes a
  signal and reveals in one handler can reveal from an effect, after the write lands.
- **The frame takes it with the marks and pays it only if it lays out.** `takeReveal()` is
  next to `drainMarks()` at the top of the frame; after `layoutInto()`, `revealAfterLayout()`
  runs the same walk against the boxes just written, and a scroll it makes goes through the
  frame's second settle (`settleAgain()`, which the resize handlers already used), so a
  windowed list re-windows for it as it does for a wheel notch and the handlers hear it before
  the paint. A frame that lays nothing out drops the request: its boxes were current when
  the call read them. A request that outlived its frame would scroll back to a focus the
  user stopped looking at, the next time anything reflowed.
- **A later scroll wins.** The request carries the offset of every clipping ancestor as the
  call left it, and is dropped if any has changed since: a wheel notch, a `PageDown`, or a
  handler's own `scrollTo()` after the focus is the author's last word, and re-scrolling to
  the focus would read as a lost key to a fast typist. This is also why nothing hooks
  `Element.scrollTo()`, the hot path of the wheel.
- **Where it is a no-op, which is nearly everywhere:** an element already on screen asks for
  no scroll, so a frame that was right the first time lays out once and a `scrollIntoView()`
  that was right is not heard twice (`should scroll once for a move the layout was already
  right about`).

**The limits, said once.** A scroll of one of the target's ancestors that lands between the
call and the frame and **ends at the same offset** is indistinguishable from none, which is
harmless: the request then does what it was always going to. A `carried` scroll that an
effect makes in the same frame -- a pager dropping its oldest rows -- drops the request, which
is the behaviour from before the request existed. `renderToString()` has no tree and no
focus, and does not ask. The debug overlay's follow calls `scrollIntoView()` from
`onFrame()`, which runs before the frame takes its requests, so what it asks is paid by the
frame it was made in; it keeps its own wait for a row with a box, which it still needs for a
pane that was hidden.

**Found by review, and what it left.** A focus move made from `onScroll` -- the case SIG-1371's
second round saw -- first recorded its request _before_ the outer call's, which then recorded
over it and named the element the focus had left; the outer call now records only if no call
inside it did (`should name the row an onScroll handler moved the focus to, and not the one it
left`). Two limits were left: a target hidden (`display: none`) between the call and the frame
is revealed from the box it last had, since `reveal()` reads `box` and the layout writes none
for it -- the immediate scroll has always had the same limit, and the ring already skips what
a sheet hides; and a request made from inside a frame (an `onScroll` during the reveal, an
`onMount`) is taken by the **next** frame, which its own marks asked for; a layout that frame
does not do drops it, and one made from the reveal's own `onScroll` is drained by the second
settle and so always dropped. It terminates, and it is a limit rather than a loop (measured by
review: no frame follows past the one it asks for).

Three more, from round 2. A reveal that scrolls leaves **one trailing frame that lays out and
paints nothing**: the in-frame `scrollTo()` marks layout, which asks for a frame, and
`settleAgain()` has already drained the mark; it is bounded at one and shows in a frame
counter only on a frame that scrolled. One request per tree means an `onScroll` handler that
reveals an unrelated element by hand takes the outer call's request with it. And every focus
move allocates a request, a small object and an offsets array dropped by the next frame, because
the move's own marks satisfy the condition: it discriminates by-hand calls only.
