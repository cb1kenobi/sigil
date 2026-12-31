# `packages/sigil/src/renderer` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Rendering a tree to a string

- **A table in a log and a help screen on stdout are element trees, and
  `renderToString()` is where they come back out.** The same layout engine, the
  same painter, the same cell grid a canvas uses -- and then the grid is read
  back as lines rather than diffed against the last frame. That is what let the
  two-column help layout and the table's column arithmetic be deleted rather
  than rewritten: what a string renderer needs that a canvas does not is a way to
  finish a line, and that is the whole of this module.
- **Every line ends in the state it began in.** One joined onto another, or
  written into a log beside something else, must not carry its colour into what
  follows. The link is closed separately from the colours, because SGR and OSC are
  separate state -- the same reason the frame end does it.
- **A blank that shows nothing is written in whatever is already open, and a
  trailing run of them is dropped.** One list decides both, and it is the
  attributes that draw on a space: a background, an underline, a strikethrough,
  an overline, an inverse, and a hyperlink. `bold`, `dim` and `italic` are not on
  it, because a space wears none of them. The first half is what stops a bold
  heading's padding surviving as trailing whitespace nobody can see; the second
  is what stops a paragraph -- which is a row of one-word elements, so the gap
  between two words is an unpainted cell -- closing and reopening its style at
  every space, which turned one dim parenthetical into a sequence per word.
- **It is laid out at the width it was given and painted into a grid as big as
  the layout came to.** `arrangedExtent()` walks the arranged tree, in both
  directions, because `measureSubtree()` is a guess: a box with a declared width
  reports that width however far its content overflows it, and an item flexed
  against a width its own ancestor was still guessing at can be placed at another.
  It used to be a guess in a third and much commoner way -- a row whose children
  flex was measured with each child offered the whole content box and placed with
  each given a share -- which SIG-125 closed, so a description that wraps one line
  further than the row reserved is no longer the case this exists for. It is still
  what makes a flag name longer than the
  terminal survive -- which is the rule help already had, and which a grid the
  width it was laid out in would have turned into a silent truncation now that
  `text-overflow` is honoured. The height is grown only where the caller named
  none, since a caller that did is describing a box rather than asking how big one
  is; the width is not the caller's to name and always follows the content.
- **And it is a frame rather than a layout, which is what makes a windowed list
  inside one correct.** It dispatches `Element.onResize` through the shared
  `settleResized()` after the layout, restyles what the handlers built and lays out
  again -- the same pass the renderer takes, because a resize answered in one frame
  and not the other is the divergence this file keeps closing. The **growth** pass one
  entry up runs again with it, which took a review round: a handler can grow the tree
  too, and the grid is allocated from `height` rather than from the extent, so a root
  whose `onResize` appended an eight-row child came back as **one line** -- the
  measure saw an empty root and nothing asked again. A `ScrollBox` cannot reach it,
  which is why no test did: it clips, so `arrangedExtent()` stops at its border box,
  and its spacers give the measure the whole list's height before any handler runs. The restyle here is a
  **fresh** `Restyler`, which is a full re-match and is the cost this path has: a
  kept one is marks-driven and there is no `Tree` for a `setProp()` to record
  on, so a spacer whose height a new window just wrote would keep the style it
  already had. Measured as exactly that -- a range of 500 where it should have
  been 492, with the rows painted correctly over the top. See "Windowing a
  long list" in `src/components`.
- **It asks how much room the answer takes, which is not how far the boxes
  reach: a box an ancestor's `overflow` clips away takes none.** That walk had
  no reference to clipping at all, which this file diagnosed twice and left to a
  ticket of its own (SIG-130). What it cost is a grid sized for a box nobody can
  see. Measured, a one-row pane over a four-row column that cannot shrink came
  back as `['r1', '', '', '']` -- four rows, three of them blank, with the clip
  perfectly correct and only `r1` drawn. The **width** half over-allocated
  identically and was masked, because a line's trailing blanks are dropped: a
  ten-column reel in a one-column window printed as one character over a grid
  that was still ten wide, so reading the trimmed string says nothing and the
  test for it asserts the extent.

  The worst of it was not the synthetic case. A `ScrollBox` is the one shipped
  component that clips, and `renderToString()` of a three-row one over fifty rows
  came back as **fifty lines, forty-seven of them blank** -- its own tests all
  pass a height, which skips the second pass entirely, so every one of them
  dodged it. The renderer's auto-height canvas reads the same walk and
  `mountLive()` asks for `width: 'auto'`, so a spinner, bar, prompt or table in a
  clipping layout held those rows of the user's scrollback open for the life of
  the frame.

  What is **not** the rule is "did anything escape": overflow nothing clips still
  grows the grid, which is what makes a flag name longer than the terminal
  survive, and that non-regression is the whole difficulty of the ticket rather
  than a footnote to it. Measured differentially against the old formula over a
  sixty-entry help screen, a long flag, a bare `text` root with a declared width
  and a bordered box: identical in every one, and only the clipped shapes moved.

- **And the whole of it is "a box that clips is where the walk stops", because
  there is no clip _rectangle_ left to read.** The first fix was the obvious one
  -- hand the walk the element tree, read `element.clip`, clamp each box to it,
  and refuse one the clip does not reach -- and it is two guards and a signature
  change more than the answer needs. The stop subsumes them: a clipping box's
  descendants are each clipped to its padding box, which is inside the border box
  it has just contributed, so nothing below can ask for more room. Which means no
  box with a clipping ancestor is ever _visited_, so every box the walk does see
  has no clip at all and its own far edge is exactly right for it. Both guards
  were therefore unobservable through the returned maxima, which is the state this
  file calls dead code rather than defence -- found by a review round pointing at
  something else.

  So `arrangedExtent()` still takes the `LayoutResult`, reaching the style through
  `result.node`, and neither call site moved. That also retires a guard the
  element walk needed and this does not: `layoutNode()` returns before it reaches
  a hidden node's children, so walking elements reads whatever boxes a _previous_
  arrange left under a `display: none` -- measured, a panel laid out visible and
  then hidden still reported its four rows -- while the layout result simply does
  not contain them.

- **The root's own box is the answer where the root clips, and the space it was
  offered where it does not.** The asymmetry is one rule rather than two: a
  clipping box takes room for its whole border box and nothing inside it adds,
  and that is as true of the root as of any other -- while a root that clips
  nothing has a box which is only what the call handed it, which is the reason
  the root is skipped at all.

  It has to be the **border** box and not the padding box it clips its children
  to, which is what the first fix got wrong by asking the children instead: the
  clip is deliberately the padding box, because the border _is_ the edge and a box
  that clipped itself would erase the frame it is drawing -- so the clamped
  children stop one cell inside the border and the grid came out a column short
  of the frame the pane was about to draw. Measured, an eight-column bordered pane
  with `overflow: hidden` rendered at four came back as `┌──────` with the right
  edge gone. The old walk covered it by accident, through an unclamped overflowing
  child. A non-clipping root with a border and nothing reaching that far loses it
  the same way and always has, on `main` identically; that is the root-skip's own
  hole rather than this one's, and it is left alone.

  And it is the root's far **edges** rather than its size, which is the same read
  the walk already takes and is the one place the root differs from every other
  node: `layoutTree()` applies the root's own relative offset, because every other
  node's is applied by the parent that places it and the root has no parent. So
  `result.box.height` is not where the root ends. Measured, that bordered pane at
  `position: relative; top: 2; left: 2` came back as `["", "", "  ┌─────"]` -- the
  top border row alone, with the text and the bottom border past the end of the
  grid, and the right border cut. Floored at zero for the other direction, where
  a negative offset puts the whole box off the first cell and none of it is drawn.
  The **childless** branch reads the same two numbers through the same function,
  because it had the identical hole and had it on `main`: a childless
  `position: relative` root with `top: 2` drew its one row at row two of a one-row
  grid, which is to say nowhere. Found by a second review round pointing at the
  first one's fix.

- **What it costs is a `clipsContent()` call per node, and what it buys is the
  walk.** Six interleaved rounds against the old formula: a sixty-entry help
  screen is **0.00952ms against 0.00439ms** median and a two-hundred-row table
  **0.00739 against 0.00390** -- five and three microseconds, on renders this file
  already records at 8.5ms and 4.7ms. The other direction is the one worth having:
  a ten-thousand-row list inside a 24-row clip is **0.00027ms against 0.15715ms**,
  because it visits three nodes rather than 30,003 to learn how big a one-row
  window is.

- **It costs what the stack costs, and where that cost goes was profiled rather
  than guessed at.** A sixty-entry help screen is 10.2ms against the old string
  builder's 0.42ms, and a two-hundred-row table is 6.3ms against 0.08ms. End to
  end, where a CLI also pays Node's own startup, asking
  `demos/parser/02-options.js` for its help went from 34.7ms to 40.9ms. It is
  linear in the number of _words_ rather than of rows, at about 13 microseconds
  each, because a paragraph is a wrapping row of one-word elements -- so a
  sixty-option screen with twelve-word descriptions is seven hundred elements,
  and one with five hundred options is 168ms, which is the size at which
  somebody would notice.

  The first version of this entry said almost all of it was the cascade, at
  about 3.5 microseconds per element. That was inferred from the invalidation
  entries rather than measured, and a CPU profile says otherwise: the cascade --
  `initialStyle`, `#resolve`, `camel` and `applyPropsInto` together -- is about
  14%, while **grapheme segmentation is 24%**, text wrapping another 9%, and the
  garbage collector 8%. Splitting `graphemes` by who called it is what names the
  actual seam: half of it is `wrap()` reached from `#measureText`, and the other
  half is paint, which walks the clusters again _and wraps the string a second
  time_ because the measurement cached the height it came to and not the lines
  it came to. So the same text is tokenized into clusters at measure time and
  again at paint time, and `stringWidth()` over every word of that screen is
  0.027ms on its own -- the work is not the measuring, it is doing it twice.

  That seam is now closed, and the numbers above are what it cost before:
  a help screen is 8.5ms and a two-hundred-row table 4.7ms, which is a quarter
  and a fifth off, with the rendered output byte for byte what it was. A text is
  wrapped once and paint reads the lines rather than making them again, and the
  property-name lookup the cascade makes per declaration per element is memoised.
  Neither changes a decision -- what a text comes to at a width is still one
  answer, and it is now one answer literally rather than two that agree.

  What did _not_ work is worth as much as what did, because it is the obvious
  thing to try next. `initialStyle()` builds a fifty-property object by writing
  computed keys onto `{}`, which reads like the textbook way to produce a
  dictionary-mode object -- so it was replaced with one template cloned per call.
  That was **slower**, by 27%, and `Object.assign()` in place of the spread was
  slower again, by 47%. Cloning a fifty-property object costs more than building
  one, in this engine, today. It is measured here rather than reasoned about
  because the reasoning was what got it wrong.

  **SIG-381 made the change anyway, and it is faster, because the template has a
  shape.** A template built by the same loop is a dictionary too, and a spread of
  a dictionary is the slow path: 3.6 times the cost of building by the loop, and
  `Object.assign()` 5 times, which is the 27% and 47% above once the rest of a
  render is around them. A spread of the loop's result is shaped, and copying
  that is a twenty-eighth of building. Measured, again: a 200-row `table()` went
  from 4.3 to 4.5 ms to 3.1 to 3.3 ms. See "A restyle allocates the style it hands
  back and very little else" in `src/style`.

- **The media queries are the caller's, apart from the width and the colour
  level.** Those two this call is the authority on; the other half of a query is
  "how much screen is there", which a string being built has no answer to that the
  caller does not already have. The cascade is handed back exactly as it was
  found, because a `table()` inside a running app shares its sheets with the frame
  loop and a media context left behind would be the next frame's answer to a
  question about a screen this render was never about.
- **A newline in a run is a break the author wrote, and a paragraph keeps it.**
  Built as a column of wrapping rows when there is one and as a bare row when
  there is not, since the common case is a single line and an extra flex item for
  nothing is one the layout still has to place. Runs of spaces _are_ collapsed,
  which is what CSS does with `white-space: normal` -- so anything verbatim, an
  example's command line above all, is a `text` rather than a paragraph: two
  spaces lining a flag up in an example are the author's, and a paragraph is
  words with one space between them.
- **A paragraph is a wrapping row of one-word elements, and that is how inline
  styling is done.** There is no inline layout: a `text` wears one style, and
  three texts in a row are three flex items, so a wrapped first item leaves the
  other two beside its _box_ rather than after its last line. What there is
  instead is flexbox, and a wrapping row of words is word wrapping -- the gap
  between two items on a line is the space between two words, a line breaks where
  the next word does not fit, and each word may be styled on its own. That is what
  makes help's dim `(default: ...)` sit on the same line as the description it
  follows, and it costs no new layout mode. A word wider than the line overflows
  rather than being broken, which is what `wrap()` does with one too.

### The renderer

- **A component body runs once, and there is no re-render.** A component is a
  function of props that builds elements; what is reactive about what it built
  are the `createEffect()`s inside it, which write to the node they made. No
  virtual tree, no diff, no reconciler -- a signal change runs the one effect
  that reads it and touches the one node it wrote, and the frame that follows
  restyles, lays out and paints whatever that disturbed. This is the Solid model
  and it is why signals came first. The tax is that control flow has to be
  explicit, which is the entry below.
- **The owner tree is what unmounting means.** Something has to know what a
  component made, because a long-running CLI that does not leaks a watcher per
  mount and nothing above can see them to clean up. So every body runs under an
  owner: `createEffect()` registers with it, `onCleanup()` adds to it, context is
  looked up along it, and disposing it disposes its children first and then its
  own cleanups in reverse -- the order things were built in, undone. Every
  cleanup runs even when one throws, for the reason the signals layer already
  records: what a teardown that stopped half way leaves behind is a subscription
  nobody can reach to cancel. A caller that asked for the disposal gets the
  throw; an unmount the renderer did on its own reports instead.
- **`runWithOwner()` establishes a fresh ownership scope, at both levels, and
  three things had to be put aside for that to be true.** The owner, obviously.
  Then `runCleanups`, or an `onCleanup()` inside it goes to the _effect run_ that
  is on the stack rather than to the owner being borrowed -- which made `For`
  tear down every row at the end of every reconcile, rows that had not gone
  anywhere included. Then the signals layer's own parentage, which is the entry
  below. All three were found by `For` rather than reasoned out, and they are one
  rule said three times: what runs here belongs to this owner.
- **`unowned()` is the ownership twin of `untrack()`, and the renderer is why it
  exists.** An effect created while another effect's body runs is a child of it
  and dies when that body runs again -- which is what stops a component leaking
  an effect per run, and is exactly wrong where something else already owns the
  lifetime. `For`'s reconcile _is_ an effect body, so the implicit parentage
  disposed the effects of every row it had built, and a row that merely moved
  went dead: it kept the text it was last built with and stopped following its
  own state, while looking perfectly alive. Nothing leaks by opting out, because
  the caller opting out is the one that owns the branch and disposes it. See
  `test/signals/effect.test.ts`.
- **A root and a frame run untracked, because nothing in either is the caller's
  to depend on.** `runWithOwner()` puts the signals layer's _parentage_ aside and
  never put the _consumer_ aside, so `createRoot()` ran a body tracked by whatever
  effect was on the stack -- and `render()` is called from one whenever a
  built-in mounts lazily: a spinner's `start()` from an effect. `spinnerView()`
  reads its label to build the text node, so that effect became a sink of the
  spinner's own label and ran again on every later `s.text = ...`, which is
  SIG-321's 3 runs where 2 belong. A task log's title is the same spinner view.
  The frame is the second half: `render()` paints its first one before it
  returns, a component's methods call `frame()` from wherever they were called,
  and a frame reads frame handlers, the scope's own flush, measures and `onMount`
  callbacks, none of them the caller's. So `createRoot()` untracks and so does
  `runFrame()`, whole, each pinned under `a renderer started from an effect` in
  `test/renderer/renderer.test.ts`. The untracking stops at the root and the
  frame: `runWithOwner()` itself is public and still tracks, because
  `provideContext()` inside an effect body is a caller that may mean its reads to
  be tracked, and `For` and
  `Show` already say `untrack()` where they mean it. The inner effects were never
  parented to the caller -- `unowned()` saw to that -- and a test now says so:
  the renderer keeps its effects when the effect that started it runs again.
- **A `createRoot()` whose body throws disposes its owner before the throw leaves
  (SIG-630), and `render()` is the one caller that is not given that.** The
  disposer is the caller's and a body that threw never hands it back, so an
  effect made before the throw stayed live, holding what it had read, for the
  life of the process -- with nothing able to reach it. The owner is disposed
  first, like a failed effect run is (SIG-611's neighbour), and the throw goes on
  as the same object. What a cleanup threw joins it: an `AggregateError` of the
  body's error and theirs, never one in place of the other, which is only ever
  the case when a cleanup threw as well. The disposal runs inside the root's own
  untracked, owned run rather than after it, so a cleanup that reads a signal does
  not subscribe the caller's effect. An effect whose own first run threw is kept
  by the owner (SIG-611) and then disposed with it here, because a root nobody
  can reach again is the case SIG-611 says nothing would dispose it for. An
  `async` body has not thrown when it returns a rejected promise, so it is not
  covered. A body that disposed its own owner and
  then threw is a no-op the second time. `render()` calls `createHeldRoot()`
  instead, which keeps the old shape on purpose: its catch gives the screen back
  _first_ and only then runs the cleanups, reporting what they threw through
  `onError` -- `stop`, `restore`, `reported` -- so an owner already disposed on
  the way out would run user cleanups against a screen still in raw mode and put
  their errors in the throw rather than the reporter. `createHeldRoot()` is not
  exported from the renderer's `index.ts`. See `a createRoot() whose body throws`
  in `test/renderer/renderer.test.ts`; the `an onError that throws during a
  teardown` tests are what fail when `render()` is moved onto `createRoot()`.
- **`onMount` fires after a frame, not at the end of the body.** The useful thing
  to do there is read what the component came out as, and `element.box` has no
  answer until something has laid it out -- so a callback that ran at the end of
  the body could only ever ask questions with no answers. It makes the promise
  the same for a component mounted by the first frame and one a `Show` revealed
  forty frames later. Under a bare `createRoot()` nothing drains the queue and
  the callback never fires, which is the honest answer rather than running it
  early against a tree that has no boxes.
- **...and it runs under the owner of the component that registered it, or not
  at all.** The queue used to hold the bare callback, and the frame that drains
  it runs with no owner -- so an effect created in an `onMount` belonged to
  nothing, outliving both the component's unmount and the renderer's
  `dispose()`, an `onCleanup()` there was dropped, and `useContext()` answered
  the default. Measured on the review's repro: the effect still ran, and still
  held its edge, after the renderer was gone. The callback is queued with the
  owner it was registered under and run through `runWithOwner()`, so it means
  what the body would have meant. The owner can be gone by the time the frame
  lands -- a `Show` that opened and closed again between two frames built a
  branch that was never drawn -- and then the callback is **skipped** rather
  than run against a disposed owner: the component was never on screen, it has
  no box to read, and every effect it tried to start would be refused anyway,
  while a cleanup would run on the spot. Not firing is the same honest answer the
  bare `createRoot()` case gives. See the three `onMount` tests under
  `lifecycle` in `test/renderer/renderer.test.ts`.
- **Control flow is components, and they are the runtime primitive.** An `if` in
  a body runs once and a `.map()` builds the list it saw, so a conditional and a
  list have to be `Show` and `For` -- a component is the only thing that can own
  a branch and dispose it. A template compiler emits calls to these rather than
  growing a second way of saying it, so there is one implementation of what
  mounting and unmounting a branch means. Both return a `box`, because a
  component produces exactly one node and this layer has no fragment: that
  wrapper is a flex item and it lays out, which is a real cost, so both take
  `props` and the layout the branch would have had goes there. Getting it wrong
  is visible immediately -- a `For` whose rows should stack writes
  `props: { 'flex-direction': 'column' }` on the `For`, and putting it on the box
  _around_ the `For` puts every row on one line.
- **`Loading` is `Show` over a resource's `pending()`, and it is a first-load
  fallback unless it is told to reload (SIG-793).** `<Loading resource fallback>`
  draws the fallback until the resource has answered and the children from then
  on. The two things the ticket left to settle:

  _Later loads leave the children alone._ A resource holds its last value across
  a load, so the view already has something true to draw, and tearing a branch
  down for every key somebody types loses its scroll position and its focus --
  the reason `Show` disposes only when presence changes. `reload: true` is the
  opt-in for a view whose old answer would mislead, and it is off by default for
  that reason. A caller that wants a spinner _beside_ the held value reads
  `pending()` itself, which is what it did before this existed.

  _A failed load is an answer._ `error` is drawn in place of the children while
  the resource holds one, held until the next load settles because that is the
  resource's own rule, so a retry in flight is still the error. Without `error`
  a failure ends the loading like a value and the children are drawn, handed
  `latest()` and free to read `error()`: the fallback is "nothing yet", and
  drawing it for a load that has finished would be a spinner that never stops.
  The error branch costs one more wrapper box, because it is a `Show` inside the
  fallback; `Loading` with no `error` is one box, exactly `Show`'s.

  _"Answered" is the first time the resource is seen idle_, not `latest() !==
  undefined`: a load that answers `undefined` is an answer, and a check on the
  value would show the fallback for ever. It works because a resource starts its
  first load in the effect it is made with, so `pending()` is already true when
  the `Loading` that reads it is built; one that is built over a resource already
  idle is drawn as answered at once, which is what it is. The flag is a plain
  variable set where it is read -- in `Show`'s own effect, and only ever from
  false to true -- rather than a second effect, which would run a frame behind
  and draw the children for one frame over a value nobody had. The one case it
  cannot see is a key that changes in the frame before the effect restarts the
  load, when `pending()` is still false; with `reload` that is a frame of the
  children, which the resource's own note on that gap already says.

  Both frontends need nothing: a component is a function of its props, so
  `<Loading>` in JSX and `<${Loading}>` in the tag are `Show` and `For` again, and
  `test/renderer/loading.test.ts` runs every case through both.

- **`Show` disposes its branch rather than hiding it, and rebuilds only when
  presence changed.** A hidden branch is still a branch and its effects still
  run, so a thousand rows behind a closed disclosure cost a thousand rows of
  reactivity; hiding is `visibility` and a different question. Rebuilding on
  every change to what `when` returned rather than on the change in _presence_
  would tear the branch down and build it again on every tick of a counter,
  losing whatever state it held -- so what the branch is handed is read untracked.
- **Which forces `children` to be handed an _accessor_, and the pairing it used to
  have was the one combination that is wrong.** There are two coherent designs and
  this file had already argued for half of each: a branch kept across a value
  change has to be able to _read_ the new value, and a branch handed the value
  itself would have to be rebuilt whenever it moved. `Show` handed over the value
  **and** kept the branch, so a `when: () => user.get()` whose user changed from
  one object to another left the branch describing the first one for the life of
  the process -- both are present, presence never moved, nothing was ever rebuilt.
  Which is the rule this file keeps everywhere else, met in an API signature:
  `children: (value: Truthy<T>) => Element` advertises live narrowed data and
  delivered a snapshot, and something that parses and then silently lies is worse
  than something that does not exist. The fix is the precedent sitting in the same
  file: `For`'s index is an accessor for exactly this reason, in exactly these
  words -- a row that moved is the same row, so telling it where it sits has to be
  a signal it reads. `Show` pays the same tax now, over a `State` holding the last
  present value, written before the early return because a value that moved while
  presence held is the case that early return is taken for. It is never cleared,
  which needs no guard: the only thing that can read it is a branch, and a branch
  exists only while presence held. What the accessor does _not_ do is make a
  build-time read live -- the build runs untracked, so reading it in an effect is
  the one way to follow a value, which is `For`'s contract said again and is pinned
  rather than left to be assumed.

  Found by **using** it rather than by writing it, which is the whole of SIG-118:
  `demos/renderer/02-tasks.js` wanted a detail pane over the task being inspected,
  which is the shape of every detail pane, error banner and selected row there is,
  and it was the first code in this repository to ask `Show` for a value it then
  had to **follow**. Counted rather than guessed at, and counted twice, because the
  first draft said "six of the seven" and the second "fourteen" and both were
  wrong: there are **seventeen** uses on `main` -- **nine** object calls
  (`01-app.js`, `counter-elements.js`, `animation.test.ts`, and six in
  `renderer.test.ts`) and **eight** template or JSX spellings (`counter-jsx.tsx`,
  `counter-tag.js`, three corpus entries, two in `jsx-types.tsx`, and
  `tag.test.ts`) -- and **sixteen** of them pass a boolean or a length comparison
  and ignore the argument entirely. The seventeenth does use it, inside a test
  about retrying a throw, where the branch really is rebuilt -- so even the one
  reader of that argument could not have seen the staleness. The split is written
  out rather than only the total, for the reason the toolchain's dependencies are:
  a number nobody can re-derive is a number that goes stale quietly, and this one
  went stale twice before it was derived at all. The three ordering bugs `For` cost were found by writing `For`;
  this one needed somebody to want something from it.

- **`For` keys by the item, and an index is an accessor.** Identity rather than
  position, because position keying rebuilds every row after the first change,
  which in a terminal moves the focus ring out from under whoever was typing. A
  row that moved is the same row, so telling it where it now sits has to be a
  signal it reads rather than a rebuild -- the rebuild would throw away the thing
  keying exists to keep. An item that appears twice is two rows, so the
  bookkeeping is a queue per key: two equal primitives in a list are a list with
  two entries in it, not a bug to refuse.
- **`For` moves only the rows off a longest run already in order, and reads each
  key's queue through a cursor (SIG-345).** Placement used to walk the target
  order and move every row not at its index, which is "out of place" by
  _position_ -- and by that measure taking the first row to the end puts every
  other row out of place, so it was n-1 `insertBefore` calls where one would do,
  each a removal and an insertion that both search the host's children: quadratic
  for a one-row move. `place()` reads where each kept row sits in the host now,
  takes a longest increasing run of those positions with `longestIncreasing()` in
  `src/util/`, leaves the rows on it alone, appends the rows after the last one
  that stays in order, and moves the rest backwards from there, each in front of
  the row that follows it. That is the fewest moves there are, and it is what
  Inferno and Vue 3 do (Solid's reconcile does not use one). The tail is
  appended rather than walked because a review round measured the walk: on a
  first mount nothing stays, so every row went in front of the one after it --
  index 0 of the children, a splice that shifts everything behind it -- and a
  200,000-row mount went from 388ms to 4,781ms, 100,000 from 216ms to 1,244ms.
  With the append it measured 351ms against 379ms for the old placement, and
  `should never put a row in front of the first child` pins it by asking every
  `insertBefore` whether it was handed the first child: 2,999 times of 3,000 on
  the walk, and never now. Positions come off the host
  rather than off the rows' previous indices, so what is placed against is what is
  on screen. The queue per key is unchanged and so is which copy a key hands out --
  the first one held -- but it is read through an index rather than `shift()`,
  which was O(k) for a key held k times. Measured on `box(text, text)` rows, median
  of seven, before and after (both timings on a loaded machine; the move counts
  are the point):

  | n      | first to end                  | swap ends                 | last to front         |
  | ------ | ----------------------------- | ------------------------- | --------------------- |
  | 1,000  | 999 moves, 1.27ms → 1, 1.24ms | 999, 0.95ms → 2, 0.54ms   | 1, 0.28ms → 1, 0.40ms |
  | 4,000  | 3,999, 6.37ms → 1, 1.77ms     | 3,999, 6.88ms → 2, 1.79ms | 1, 0.94ms → 1, 1.80ms |
  | 16,000 | 15,999, 857ms → 1, 12.8ms     | 15,999, 535ms → 2, 15.0ms | 1, 16.6ms → 1, 14.8ms |

  A list of one repeated primitive reconciled against itself went from 146ms,
  1,030ms and 3,054ms at 20,000, 40,000 and 80,000 to 22ms, 36ms and 43ms. What is
  still quadratic is a reorder that really does move most rows -- a reverse is n-1
  moves and must be -- because each `insertBefore` searches the children; that is
  the element API's cost and not this one's. The tests count `insertBefore` and
  never time anything: first to end, swap ends, last to front, a reverse, an
  insert, and a seeded shuffle whose bound is exact (n minus the longest run,
  computed the quadratic way). Run against the old placement, three of them fail
  -- 99 moves where 1 and 2 belong. The cursor's test pins what a cursor has to
  keep -- every copy kept, none built, moved or disposed, and a shrink letting go
  of the copies past the end -- and, since `shift()` gave the same answers and
  cost only time, also spies on `Array.prototype.shift` across the reconcile and
  asserts it is never called: nothing else on that path shifts an array, and
  putting `shift()` back fails it with 9,886 calls.

- **Nothing dirty means no frame, and no frame means no timer.** The scheduler is
  asked for a frame by a signal write or by a tree mutation, sets one timer, and
  a frame that finds nothing to do sets no other -- so a CLI that prints one line
  never starts a loop. Frames coalesce to `frameMs`, thirty a second, because
  pacing matters more here than on the web: every frame is bytes down a pipe that
  may be a network, and a spinner, a progress bar and a clock all quantize slower
  than that anyway.
- **A tree mutation asks for a frame, which is why `createTree()` takes a
  callback.** Not every change comes from a signal: a key handler that calls
  `setText()` directly is the ordinary case, and without this it is invisible
  until something else happens to draw. The tree already recorded it; the
  callback is only what turns recording into asking.
- **A structural change forces layout, and the restyler cannot say so.** It
  answers for what a _style_ change implies and for nothing else, while two other
  things move boxes: a text that was edited or a `raw` that re-measured, which is
  `marks.layout`, and a child added, removed or moved, which is `marks.children`.
  Found by a `For` that reordered its rows correctly and drew them in the old
  order -- the elements were where they should be and the frame had nothing
  telling it to lay out again.
- **A media query is asked about the screen, not about the canvas.** The
  difference matters in exactly one case and it is the one that would otherwise
  be a loop: an auto-height canvas is as tall as its content, so resolving
  `@media (min-height: 10)` against it lets a style decide a height that decides
  that style. "How much screen is there" has an answer nothing in the frame can
  move. Read again on resize, along with the full re-match a resize already
  forces.
- **An auto-width canvas is given a width, so that the backend stops following
  the terminal.** It reads backwards and it is the point: an inline canvas built
  without a width erases and resizes _itself_ on every resize, and an auto-width
  one is already re-measured and resized by the frame -- so a spinner twelve
  columns wide blinked off and back on every time the window changed by a column
  it was not using. A canvas that is neither auto nor fixed is left to follow the
  terminal, because nothing else would move it.
- **An auto-height canvas is laid out again where it reached further than it
  measured.** The same second pass `renderToString()` takes and for the same
  reason. What that reason _was_ is the common case SIG-125 has since closed: a row
  whose children flex was measured with each child offered the whole content box
  and placed with each given a share, so a prompt's question that wrapped to two
  lines in the share it got was one line in the room it was offered, and the canvas
  reserved one row with the second clipped off the bottom. The pass stays because a
  measure is still a guess in the ways that entry lists -- a declared width that
  overflows, and a percentage against a containing block nothing has settled --
  and because the alternative is trusting an estimate over the tree that was
  actually arranged. `arrangedExtent()` asks the arranged tree rather than asking
  for another estimate. It can only grow the canvas, never shrink it, so a frame
  that measured right pays one comparison -- and since SIG-130 it does not grow it
  for rows a clip hides, which is what had every spinner, bar, prompt and table in
  a clipping layout holding blank rows of the user's scrollback open.
- **And laid out again for what the layout told a size it did not know about, which
  is a different question behind the same shape.** That one asks how tall the
  answer came out; this one asks who needs rebuilding now that there is a box
  to read. `settleResized()` is the loop and both frames call it -- this one
  and `renderToString()` -- so a resize cannot be answered in one and not the
  other. What makes it the frame's rather than `arrange()`'s is the restyle it
  has to do in between, and the renderer drains the tree's marks a **second**
  time to narrow that to what the handlers touched, then shows the animator
  that settle so that an animation on a row the handler built starts at all;
  see "Windowing a long list" in `src/components` for the two defects that
  said so. `Element.onLayout` (SIG-221) is dispatched in the same loop, after
  `onResize`, and is what lets a tooltip follow a scrolled anchor in the frame
  that scrolled it -- `Renderer.onFrame()` cannot, since it fires before the
  layout and reads the boxes of the one before. It costs nothing on a frame of an app that has no `onResize`
  or `onLayout` handler anywhere in its tree, which is every app with no windowed
  list or shown tooltip in it: `arrange()` asks the question only of an element carrying the hook, so
  the collector is empty and there is nothing to dispatch or lay out again.
  Not "no box changed size", which is what this said and is a different claim
  -- a windowed list's **first** frame always collects, because nothing has
  been told anything yet.
- **An auto-height canvas is measured, not laid out and read back.** That was the
  first answer and it is wrong in the way that matters: a root with no declared
  height fills whatever it is given, so `box.height` after a pass at the screen's
  height _is_ the screen's height -- two rows of content reserved twenty-three
  rows of terminal. `measureSubtree()` asks what a node would want if it could have
  whatever it wanted, which is the question, and it replaced a two-pass arrange
  that was both slower and wrong.
- **`dispose()` finishes the region, which it had always claimed to do and did
  not.** An inline backend holds its rows until it is told otherwise, and with
  the anchor goes the arithmetic that says where the frame's top is relative to
  the cursor -- so a `console.log()` after `dispose()` moved the real cursor and
  left that arithmetic describing somewhere else. The erase the region does on
  its way out then started two rows _inside_ the frame and cleared downwards,
  taking the log line with it and leaving the top two rows of a box on screen,
  which is how it was reported. `backend.done()` is exactly the documented
  behaviour -- the frame stays in the log, the cursor goes below it -- so the
  teardown calls it, and ordinary output afterwards lands where it looks like it
  will. Not on the failure path: there the caller wants the frame gone, and
  `fail()` calls `stop()` itself. The order is the consequence worth knowing:
  erasing means `backend.stop()` _before_ `dispose()`, because afterwards there
  is no anchor for an erase to be relative to and a `stop()` on the other side
  quietly does nothing.
- **`onDispose()` is for what the owner tree cannot reach, and it fires first.**
  SIG-219. What a component body creates already goes with its owner; what was
  handed the renderer from outside -- a toast raised in a key handler, a binding
  on a router the app goes on owning -- had nothing to tell it the screen was
  gone. The shape is `onFrame()`'s: one function per subscription, an
  unsubscribe back, dispatched over a copy with a membership check, a throw
  reported to `onError` without stopping the rest or the teardown. It fires at
  the top of `teardown()`, after `disposed` is set and **before** the owner tree
  and `backend.done()`, so a handler still has the whole tree to take its own
  part out of -- a modal puts the focus back on an element that is still mounted
  -- and `mounted` already reads `false`. It fires on the failure path too,
  since a failed renderer is just as gone. What a handler throws is reported
  once the screen is back, with what the owner cleanups threw -- see "An
  `onError` that throws cannot keep the screen" below, which moved both.
- **`Renderer.owner` is the root owner, so that something holding only the
  renderer can build under one.** SIG-335. `onDispose()` is for what the owner tree
  cannot reach, and this is the other half: a dialog's `body` function is built
  from a key handler, which has no owner, and a branch of the **root** is one that
  runs its effects through this renderer's own factory -- a signal it reads asks
  for a frame -- and is disposed with the renderer even if nothing else disposes
  it. A branch made with `createRoot()` instead would have the default factory, and
  an update to it would wait for somebody to flush. It is read through a getter
  because the renderer object is built after `createRoot()` returns, which is also
  why it is never `undefined` by the time anyone can read it. It is the owner and
  not a disposer: a caller disposes the branch it made, never this.
- **A handler given to a renderer that has gone is called at once.** The other
  answer was a no-op, and it is the wrong one for every caller there is: a toast
  raised from a promise that settles after the renderer went would keep its
  timer, which is the leak this exists to close. It is `onCleanup()`'s rule for
  a disposed owner, and it also settles what a handler subscribed by another
  handler mid-dispatch gets -- `disposed` is already true, so it runs at once
  rather than joining a set the loop has copied. Its throw is reported rather
  than raised, so one rule covers a handler whenever it runs. So every caller
  subscribes **last**, after whatever the handler would undo exists. Who
  subscribes is the toast, the modal, the debug overlay and `enableSelection()`;
  the tooltip was checked and does not need to, which its entry says. Sabotage:
  eleven breaks across the seam and its four callers, all caught.
- **A failure puts the terminal back before it says why, and stops.** A CLI that
  dies on the alternate buffer with the cursor hidden has eaten the user's shell,
  and a message printed into a half-drawn frame is unreadable anyway -- so the
  order is teardown, `backend.stop()`, `Terminal.restore()`, and only then the
  error handler. Stopping is the other half: a renderer that reported and carried
  on would throw the same frame away thirty times a second, so the first failure
  ends the loop and the report happens once.
- **An `onError` that throws cannot keep the screen, and what it throws is
  raised rather than dropped (SIG-348).** The teardown reported each dispose
  handler's and each cleanup's throw from inside itself, ahead of
  `backend.stop()` and `restore()`, so an `onError` that rethrew left the
  renderer failed and unmounted on the alternate screen with the cursor hidden.
  Its throw then came back through `runFrame()`'s catch to a `fail()` that had
  already failed and returned, so `frame()` returned normally and nothing was
  said. The mount catch and `dispose()` had the same shape. Now `teardown()`
  collects what the app's code threw instead of reporting it, and what
  `backend.done()` throws on a `dispose()` along with it. The failure path's
  `release()` runs the teardown, `backend.stop()` and `restore()` each whatever
  the others threw, the way `runApp()`'s `finish()` runs its steps. Every error
  then goes to `onError`, the teardown's first and the failure last, each one
  whatever `onError` did with the one before. What `onError` threw is raised from
  the call that was reporting: `frame()`, `render()` for a first frame, or a
  timer, which makes it an uncaught exception over a screen that is back.
  **Except for a failure that arrived through an effect's flush (SIG-660).** That
  is `scope.setErrorHandler((error) => fail(error))`'s, and what `fail()` raised
  used to travel out of the effect flush and so out of the frame. The effect scope
  now catches a handler's throw and writes the default report (`Error in effect:
  ...` and `Error in effect error handler: ...` on the real stderr, exit code `1`),
  so such a frame returns normally, a frame timer raises nothing, and a mount body
  that failed through a flush hands `render()` no throw. `onError` still hears the
  failure and the screen is still given back first. Everything that does not come
  out of an effect's flush -- a frame handler, a layout, the mount body's own
  throw, the teardown, `dispose()` -- is raised as before. Reversing the other
  half was considered and refused: raising from a frame timer is the uncaught
  exception SIG-660 is about, and a caller of `frame()` was never promised the
  throw of an effect, which the layer below reports and does not rethrow. See
  `src/signals/AGENTS.md`.

  **And a second one, for a frame that fails on its own timer (SIG-674).** SIG-660
  left a frame handler, a layout and an `onMount` callback raising, because they
  throw out of `settle()` into `runFrame()`'s catch and not through a flush -- and
  on the frame timer that is the same uncaught exception, measured with fake
  timers: all three made `vi.advanceTimersByTime()` throw what `onError` threw, and
  `onTimerError()` heard nothing. The deciding difference is the one SIG-660 drew,
  stated for a frame: **whether there is a caller to raise to**. The timer has none,
  so `requestFrame()` is the only thing that says so (`runFrame(true)`), and there
  `fail()` hands each report to `handOver()` -- the signals layer's rule, written
  once -- instead of `raise()`: `onError` still hears every report the failure
  makes, the teardown's and the failure's, after the screen is back, and what it throws is written as `Error in frame error
  handler: ...` after `Error in frame: ...` for what it was given, with the exit
  code set. `frame()`, the first frame of `render()` and `dispose()` have a caller
  and keep raising: the throw is theirs to catch, and `frame()` is the documented
  way to run a frame by hand. So the rule is "no caller, no raise" and there are
  two kinds of carve-out for it (an effect's flush, a timer's frame), not a change
  of the rule. The teardown on `dispose()` and the mount body are not frame
  failures on a timer and are untouched. `tell()` is what keeps the original error:
  a frame handler's or a mount callback's throw is reported through it, and it
  records what `onError` threw for which error (`told`). That throw goes on to fail
  the frame, where it is the only thing `runFrame()` is handed, so on the timer it
  is written with the error it threw for and not handed back to `onError` a second
  time: `onError` hears each error once. (A frame handler's or mount callback's own
  error is heard during the frame, before the teardown, as it always was.) An `AggregateError` carrying both was the
  first answer and was refused -- it changed what `frame()` raises in the `failed`
  case from what `onError` threw to a wrapper nobody threw, and it showed `onError`
  its own throw again. From `frame()` nothing changed: `fail()` still gives the
  throw to `onError` a second time, as before, and raises what that throws.

  **And an `onError` that throws for one error does not end the hearing of the
  rest of the frame's (SIG-682).** That parenthetical used to say that when
  `onError` throws for one, "the rest of that loop is abandoned -- a later mount
  callback's error is never written", as unfixed. `drainMounts()` has already run
  every callback and spliced them out, so the errors after the first were in nobody's
  hands once `settle()`'s loop exited on the throw, and a frame handler's throw ended
  the dispatch so the handlers after it never heard the frame, against the documented
  rule that a handler that throws is reported and the rest still run. Now `tell()`
  records what `onError` threw (`told`, a list) and does not throw itself;
  `dispatchFrame()` and the mount drain each hand over **every** error and then
  `failTold()` fails the frame with the first throw. The order is `report()`'s rule
  already: each error goes to `onError` whatever it did with the one before, so
  `onError` hears each error once, in the order thrown. On the timer
  `reportOnTimer()` writes one `Error in frame: ...` and `Error in frame error
  handler: ...` pair per error, in that order. With a caller, `fail()` hands
  `onError` each throw it made, as it always handed it the first, and what that
  throws is raised: one throw as itself and several as an `AggregateError`, which
  is the rule above and not a new one -- so `frame()` raises an aggregate when
  `onError` throws for two errors and the error itself when it throws for one. A
  `runFrame()` says whether what it caught is `told`'s (`fromTold`) rather than
  `fail()` guessing from the value, which is `undefined` for a handler that throws
  nothing and could equal an effect's failure when `onError` throws something shared.
  In the `failed` branch, from `frame()`, what `onError` threw for several errors
  is raised the same way -- an `AggregateError` for several -- without being handed
  back to `onError`, as the single throw already was. frame handler that runs after an earlier one's `onError` threw runs on a frame
  that is about to fail, which is the cost of the rule and was chosen over a
  handler silently not hearing its frame.

  `runFrame()`'s `if (failed)` branch is not dead, which was the question SIG-660's
  builder left. SIG-660 made an effect's flush no way into it, and what remains is
  an `onMount` callback or a frame handler that calls `flush()` itself: an effect
  fails inside it and `fail()` reports and gives the screen back, then the
  callback's own throw reaches an `onError` that throws, with `failed` already set.
  Replacing the condition with `false` fails both tests of that in
  `test/renderer/on-error-frame-timer.test.ts`, which is what was missing: nothing
  exercised it. On the timer it is written, from `frame()` it is raised as itself.
  One throw is raised as itself and several as an `AggregateError`. `runFrame()`
  rethrows anything it catches once `failed` is set when it has a caller, which
  is what `fail()`'s reporting or the two paths above can produce. The mount
  catch still hands the caller the body's
  error, and wraps it in an `AggregateError` with `onError`'s throws only when
  there are some. That aggregate carries the body's message in its own and the
  body's error as its `cause`, because a writer that renders one line per error
  shows only an aggregate's message. It does nothing more when a flush inside the body has already
  been through `fail()`, so the terminal is restored once. `dispose()` reports
  after `backend.done()` and raises from `dispose()`, so the order "screen back,
  then say why" is now true of all three, and a handler's throw on `dispose()`
  is reported after the region is finished rather than before. A throw from
  `onError` does not cut the remaining reports short.

  `runApp()` never lets a custom `onError`'s throw reach `render()`. Its wrapper
  catches what the handler threw and reports it through the default writer. A
  frame that failed on the frame timer would otherwise raise from the timer: an
  uncaught exception that ends the process before `finish()`'s microtask runs.
  The screen was back, but the router was never stopped and `exited` never
  settled, which breaks "every route out ends the app the same way". The first
  version of this change did exactly that and review caught it. The same catch
  covers `finish()`'s own reports and a rejected `detect()`, so a throwing
  `onError` under the runner is reported and the code stays what it was.

  **No component has a timer of its own that calls `frame()`, and one had a resize
  listener that did (SIG-683).** SIG-674's follow-up asked whether the components
  that mount over `mountLive()` had a hole the renderer's timer does not, by calling
  `mounted.frame()` from an interval. None does, and the four sites it named were
  each read: `spinner.ts`'s is the `text` setter, `typewriter.ts`'s is `append()`,
  `multi-progress.ts`'s is a bar's `stop()` and `prompt.ts`'s is the answer's own
  frame -- calls a caller makes, which is the caller `frame()` raises to. What the
  spinner, the task list and the typewriter's timers do is write a signal, and the
  frame that write asks for is the one `requestFrame()` arms, which is
  `runFrame(true)` already; the decrypt effect does the same through `timed()`.
  Measured with fake timers over a terminal whose writes fail and an `onError` that
  throws, for the spinner, the typewriter and the decrypt effect: nothing is
  raised, `onError` hears the failure, and `Error in frame: ...` and `Error in
  frame error handler: ...` are written (`test/components/on-error-timer.test.ts`);
  changing `runFrame(true)` back fails all three. So there is no second entry on
  `Mounted` for a timer to call: `Renderer.invalidate()` is already the way to ask
  for a frame without a caller. **The task list's `terminal.onResize()` listener was
  the one that did call `frame()`**, found by review round 1: a resize that
  reflowed a running row raised what `onError` threw into the terminal's dispatch,
  where nothing catches it -- measured, `AggregateError: Errors thrown by onError`
  out of `emit('resize')`. It bumps the version and calls `invalidate()` now.
  **`decrypt.ts`'s `leave()` was the other one, and is fixed (SIG-691).** It runs
  `frame()` and `done()` in the tail of the `done` promise, whose rejection is the
  documented channel for a caller that awaited it -- and was an unhandled rejection
  for one that did not, since `start()` returns the decrypt and awaiting is
  optional. Measured first, with fake timers over a terminal that fails once the
  last timer has fired and an `onError` that throws: one `unhandledRejection`,
  carrying what `onError` threw. Decided by Chris: **hand over if unheard**. `done`
  rejects for whoever waits on it, and for nobody else the failure is written by
  `handOver()` -- `Error in decrypt: ...`, the exit code set -- which is the rule
  every other path with no caller already follows. See "A `done` nobody is waiting
  on" in `src/components/AGENTS.md` for how unheard is told.

  **The input router is the fourth place the rule is written, and the one that sits
  below the renderer (SIG-693).** `createInput()`'s `failed()` called `opts.onError`
  bare from the stream's `data` listener, a paste's flush, a sequence's deadline
  timer and a resize listener -- four entries with no caller -- so a standalone
  router whose `onError` threw raised from each, measured with fake timers.
  `runApp()` never had it: its handler catches its own. It asks `handOver()` now,
  imported from `signals/effect.js` where it is defined, not from this module's
  re-export: `input` is a layer under the renderer and would otherwise import
  upward for a function the renderer itself takes from signals. One definition, two
  paths to it. `runApp()`'s wrapper is unchanged and still the first thing to see
  the throw; `handOver()` is what a router with no wrapper has. See "A handler that
  throws is the router's to catch" in `src/input`.

- **A frame that failed stops being a frame.** An effect that throws is
  _reported_ by the scope's error handler rather than thrown through it, so the
  flush returns normally and the rest of the frame ran over a renderer that had
  already given the screen back -- painting onto the restored terminal, and
  draining mount callbacks against an owner whose cleanups had all run. The
  handler cannot throw instead, because the signals layer is explicit that an
  error in an effect is never rethrown; so the frame asks whether it is still
  alive after the flush. That is the only place it can be asked, and it is why
  `runFrame()` checking on the way in was not enough.
- **A renderer gets its own effect scope, and sharing the module's was a trap.**
  A scope holds one scheduler and one error handler, so a second `render()`
  installed its frame loop over the first's: the first then painted nothing ever
  again, an effect that threw in _either_ tore down whichever had installed last
  -- restoring the terminal out from under the one still running -- and disposing
  one put back the handlers it had saved rather than the ones in place. The
  default is now a scope of its own, and it costs nothing, because
  `createEffect()` asks the owner it was created under for the factory rather
  than reaching for the module.
- **A branch builder that throws undoes its own half, and getting there took
  three orders.** Both control components had the same shape of bug and an effect
  caching what it threw is what made each permanent: the branch never retries
  until a dependency changes, and the recorded state says it has nothing to do.
  `Show` first committed presence _before_ the branch existed, so a `children()`
  that threw left `showing` claiming a branch that was not there and the next
  truthy `when()` returned early. Moving the commit after the build fixed that
  and left the inverse: the old branch was still torn down first, so `showing`
  kept the _old_ presence while what it named was already gone, and going back
  the way it came returned early to an empty host. So `Show` builds first and
  touches nothing on screen until it has something to put there -- which is also
  the only order where a failure needs no undo. `For` cannot do that, since its
  reconcile is a list, so it rolls back instead: every branch it made, _including
  the one it was part way through_, and every index it had already moved, because
  a row left reading a position the failed pass never placed it at paints the
  wrong number at the old spot. Its `fallback` is inside the rollback too -- built
  after `rows` was committed, it was the one branch outside it, and with the list
  already empty `each()` never changes again and the effect never retries. And it
  is **built before any row is removed** (SIG-1468): a rollback cannot put a
  disposed row back, so inside it but after the removals, a `fallback` that threw
  left the box empty.
- **A cleanup written inside an effect body is raised, not collected.** The
  owner tree collects what a teardown threw, because one failing cleanup must not
  leave the rest of it undone -- and the composite the _signals_ layer holds is
  not a teardown, it is that layer's cleanup, which it reports on a re-run and
  raises at `dispose()`. Handing it the array swallowed the throw: an
  `onCleanup()` in an effect body, which is where an unsubscribe belongs, failed
  in silence, while the same call one line up in the component body was reported.
- **A context scope opened inside an effect body belongs to that run (SIG-344).**
  `provideContext()` makes a child owner of the component and builds under it
  through `runWithOwner()`, which detaches what `fn` builds from the run at both
  levels -- correctly, for `For` and `Show`, whose branches outlive a run. Here
  nothing outlived it on purpose: every re-run left one more scope behind, its
  effects live and its `onCleanup()`s waiting for the whole tree to go. Measured,
  five writes to the outer effect's dependency left six inner effects -- six runs
  and six sinks for one write -- and none of the five stale scopes' cleanups had
  run, where a plain nested `createEffect()` gives one, one and five. So during
  an effect run the scope's disposer is pushed onto that run's cleanups, and it
  _throws_ what the scope's cleanups threw, which makes it reported exactly as
  the run's own cleanups are: to the error handler on a re-run, out of
  `dispose()` where somebody asked. Outside a run it is the component's, as
  before. `runWithOwner()` itself is unchanged, because a borrowed owner is the
  case where the caller means the lifetime to be the owner's.

  It is pushed **before** `fn` runs, and the reason is a throw rather than order.
  The first write-up said order, and order is the same either way: `fn` runs
  inside `runWithOwner()`, which clears `runCleanups`, so nothing it does can
  land in the run's list between the two -- moving the push after `fn` left every
  test passing, which a review found. What it does guard is `fn` throwing into a
  body that catches it: registered after, the throw skips the registration and
  the scope, with whatever `fn` built before the throw, is a scope nobody holds.
  `should dispose the scope with the run when what it built threw and the body
  caught it` is that case.

- **A run that throws still runs what it registered before the throw (SIG-344).**
  A run's cleanups are handed to the signals layer as the composite the run
  returns, and a run that throws returns nothing -- so its list went out of scope
  with it. An `onCleanup()` written above the throw never ran, not on the next
  run and not at unmount: an effect that threw on one of three runs ran two of
  three cleanups. It predates the scope entry above and is the same leak through
  it, which is how a review found it: a scope opened by `provideContext()` in a
  run that then threw lived until the tree went, so six writes with every other
  run throwing left four inner effects, four runs and four sinks for one write,
  where a plain nested `createEffect()` gives one and one. So the run wrapper
  catches what the body threw, runs the list then -- after the owner is put back,
  so nothing a cleanup does registers into the run it is undoing -- and throws
  on. What reaches the signals layer is unchanged in the case that existed before:
  the body's own error, as itself. Where a cleanup throws too, it is an
  `AggregateError` of the body's error first and then the cleanups',
  `Errors in a failed effect run and its cleanups`, since dropping either would be
  the silent failure the cleanup entry above was written against. What an app
  sees changes only where a cleanup that never used to run now throws: an
  `onError` that matched on the type of the run's own error is handed an
  `AggregateError` there instead, with that error first in `errors`. A failure
  nested inside another -- a cleanup whose own failed run is raised from it --
  nests the aggregates the same way; `element/index.ts`'s focus write and
  `app.ts`'s teardown report open one level and no more. The `async` refusal goes
  through the same catch, because by the time it throws the body has registered
  whatever it registered, and the cleanups run after the owner is put back, so a
  cleanup that registers another sends it where the effect was created rather
  than into the list being walked. Both are pinned: moving the refusal out of the
  `try`, or running the list with the run still current, each fails its own test.
- **`provideContext()` opens a scope something disposes, in the two places it
  still did not (SIG-425).** The SIG-344 entries tie a scope to the effect run
  that opened it; two more shapes left one nothing would ever dispose, both
  reproduced on `main` before the fix. **Under an owner that is already disposed**
  the scope was a fresh, live child of a parent nothing will walk again, and it
  was how an effect got past the refusal a bare `createEffect()` makes there:
  five calls left five live effects, five sinks and five children on the dead
  owner. It is born disposed now and taken back off the parent it registered
  with -- not a throw. `fn` still runs and still reads the value, and what it
  starts starts nothing and what it registers runs at once, which is the answer
  `createBranch()` and `onCleanup()` already give under a disposed owner, and a
  throw would have made `provideContext()` the one entry point that refuses where
  every other one declines. The scope keeps its parent, so `useContext()` inside
  it still sees the outer scopes. **Inside a bare signals `effect()`** there is
  no run list: `runCleanups` is this file's, and a bare effect never sets it, so
  the scope was unowned by `runWithOwner()` and a re-run left one more behind
  (six runs, six scopes, six sinks for one write; no cleanup had run). The scope
  is handed to the signals layer the way a child effect is, through
  `adoptIntoRun()` in `src/signals/effect.ts`, which adds a disposer to the set
  the running body's children are held in -- so it is disposed before the next
  run, and at `dispose()`, and what it throws is reported on a re-run and raised
  from the disposer, as the run's own cleanups are. That is the same answer as a
  plain nested `effect()`, which is what the ticket's second question asked.
  `adoptIntoRun()` is not exported from `signals/index.ts`: it is the owner
  tree's, and it is a no-op where nothing is running or inside `unowned()` --
  which is every `createRoot()`, `createBranch()` and `runWithOwner()` -- so a
  root opened in a bare effect keeps what it builds, as one must. The renderer's
  own effects are unchanged: their run list is tried first, but only where it is
  the innermost run's -- a bare `effect()` created in one of their bodies never
  clears `runCleanups`, so its first run put the scope into the outer run's list
  and it lived as long as that effect did (found by review). `runOf` records
  which signals-level run the list belongs to and `currentRun()` names the
  innermost, and where they differ the scope is adopted instead. Where there is
  no signals-level run at all the list is still used, because that is
  `unowned()` inside the body, which sets the signals parentage aside and leaves
  the run's list alone -- the first version of this treated it as a stale list
  and leaked a scope per re-run in that shape (found by the second review).

  One limit is the signals layer's and is left as it is: when a bare effect is
  stopped, its children are disposed by a loop that stops at the first throw, so
  a scope whose cleanup throws leaves the effect's later scopes, and its own
  cleanup, undisposed -- exactly what a plain nested `effect()` whose cleanup
  throws already does there. A re-run reports instead and carries on. Changing it
  is a change to how every effect is stopped, which is not this ticket's.

- **An owned effect stopped by hand is taken off its owner (SIG-344).** The
  disposer went onto `owner.cleanups` and stayed there after the caller had
  called it -- a closure over the computed, the body and its cleanups -- so an
  owner as long-lived as the app root, borrowed by a handler that starts and
  stops effects, grew without bound: **+218 MB over 200,000 cycles and +655 MB
  over 600,000** under `--expose-gc`, all of it given back when the root went,
  and a flat line after. `createEffect()` now hands back a disposer that splices
  its own entry out, searched from the end because the effect stopped is usually
  the newest, and spliced rather than tombstoned so the list is exactly the
  registration order and the teardown stays its reverse. A `Set` was refused for
  the same reason: the list is shared with `onCleanup()`, whose entries must
  keep their place between the effects, and a callback registered twice must
  run twice. The one time it does not splice is while the owner is being
  disposed: `runAll()` walks the list by index, and a cleanup stopping a sibling
  must not move the entries under the walk; the list is cleared after the walk
  anyway and the second call is a no-op. The structural test reads the length
  of the list rather than a heap, which is what a regression would change.
- **One definition each of "throw one error, or an `AggregateError` for several"
  and of the refusal of an `async` effect body (SIG-344).** The first was written
  seven times -- `signals/graph.ts`, `element/focus.ts`, `element/index.ts`'s
  focus write, the router's `onEnd()` dispatch in `input/index.ts`, and three in
  this directory's `owner.ts` -- and the second twice, in `signals/effect.ts` and
  `owner.ts`, with the same messages. The ticket counted five; the last two were
  found by a review's grep. They are `raise()` and `refuseAsync()` in
  `src/signals/raise.ts`, which imports nothing and is not re-exported -- a module
  of its own rather than `graph.ts` because `element/index.ts` and
  `element/focus.ts` are on `@ttylabs/sigil/element`'s graph, and reaching them
  through `graph.ts` would put the signals graph behind an entry that carries
  none of it; the leaf was a 294 B chunk as of this change. Each site passes its
  own message, byte for byte what it threw before. `components/tasks.ts` always
  aggregates, even one error, so it is a different rule and is left alone.

  The rule had one more copy, found by SIG-701: a private `raise()` inside
  `renderer/index.ts`, beside the one the owner-tree sites in `owner.ts` already
  imported, which threw the same three answers with `'Errors thrown by onError'`.
  It is gone and the renderer passes that message to the shared one. A typed
  aggregate, so a test could tell this case from any other `AggregateError`, was
  considered and refused: several stay a plain `AggregateError`, and a test pins
  the message (`on-error-frame-timer.test.ts`). `element/index.ts`'s tree-callback
  throw was the same rule written inline with `'More than one tree callback
  threw'` and goes through `raise()` too. What stays its own, on purpose: the
  catch in `render()` around the body's mount aggregates the body's error with
  what `onError` threw, with a `cause`, whenever `onError` threw at all -- one
  throw included -- which is a different rule -- and `components/tasks.ts` aggregates a
  list without `failFast` however few it holds.

- **A frame does not start from inside a frame.** `frame()` called from an effect
  re-entered `settle()`, and the flush it runs is a no-op while one is already
  draining -- so what the inner frame actually did was take the outer frame's
  marks and paint a half-settled graph, after which the outer frame found nothing
  left to draw. The frame already running is the one that finishes.
- **A disposed owner starts nothing new.** `runWithOwner()` is for a callback
  that outlived the body that registered it -- a key handler, a promise landing
  -- which is exactly the case where the owner may be gone by the time it runs.
  An effect created there would have no component to keep up to date and nothing
  that would ever dispose it, so it is not created. A cleanup registered there
  runs immediately instead, because nothing else ever will and a cleanup that
  never runs is the subscription the owner tree exists to cancel. A branch asked
  for there comes back already disposed, so that what runs under it starts
  nothing either -- a live branch parented onto a disposed owner is one nothing
  will ever walk again.
- **What a branch's cleanup threw is reported, not dropped.** `Show` and `For`
  dispose branches and are in no position to do anything with a throw, and
  `disposeOwner()` hands its errors back rather than raising them -- so they went
  nowhere. The root owner carries a sink that `render()` fills with `onError`;
  where there is none, they are raised, because a `createRoot()` with no renderer
  over it has nowhere to put them and silence is the one answer that is always
  wrong.
- **`Marks` grew a fifth question, and it is the one about an element that is no
  longer here.** `Restyler.forget()` was written for the leak it describes -- an
  unmounted subtree stays reachable for the life of the restyler, which in a TUI
  that shows and hides a panel is unbounded -- and nothing called it, because
  nothing knew what had been removed: `marks.children` names the _parent_, and by
  then the child is already gone from it. `removeChild()` records the child, and
  the frame forgets the ones that ended it detached. Ended, rather than were
  removed: `insertBefore()` is a move and a move is a removal followed by an
  insertion, so forgetting everything recorded would throw away the resolved
  style of every row a `For` reordered.
- **The restyler is on the handle for reading, and nobody calls `touchSheets()`
  from outside any more (SIG-307).** It was exposed because a stylesheet swapped at
  runtime had no other way to say that every rule is stale. The renderer now
  subscribes to the cascade with `cascade.onChange()` when it mounts and lets go
  in `teardown()`, and any `add()`, `remove()` or `replace()` marks everything
  stale and asks for a frame: a swap from a key handler is safe, and it arrives by
  the clock like any other change. A cascade shared by two renderers tells both.
  The animator is told in the frame, after the restyle, through a flag the
  listener sets -- see "Transitions and keyframe animations" in `src/style`.
- **An `onMount` throw is reported and the renderer stays up.** A mount callback
  is not the frame: it runs after one, its throw says nothing about whether what
  is on screen is right, and tearing the app down over it is a worse answer than
  saying so.
- **A `raw` whose paint follows what it reads is `trackedRaw()`, a helper here,
  and `raw()` itself stays untracked (SIG-477).** A paint runs inside the frame,
  and the frame runs untracked, so a signal a paint read was one nothing listened
  to: every `raw` that drew from state paired its paint with an effect that read
  the same signals again and called `invalidatePaint()` -- a second list of the
  paint's inputs, kept by hand, whose omission no screen showed for as long as a
  text beside the raw changed in the same frame. `trackedRaw(options, props)` is
  `raw()`'s signature with the paint run inside a `Computed`, a `Watcher` that
  marks the element for paint when anything that paint read moves, and both let go
  by the owner it was built under. What the **last** paint read is the whole list,
  so a branch that stops reading a signal stops being repainted for it.

  It is a helper rather than what every `raw` does, for four reasons, any one of
  which would have been enough. The element tree does not load the graph today,
  and `renderToString()` paints raws -- a help screen is one -- so tracking in
  `raw()` would put `Computed` and `Watcher` on every `--help`. Nothing in
  `src/element` knows an owner, so a `raw` built for `renderToString()` outside one
  would subscribe with nothing ever to release it; the renderer is where disposal
  already lives. The hot path: every `raw` in the library -- the scroll box's track
  and thumb, the pane's edge, the image -- paints from plain fields and reads no
  signal, and would pay for listening to nothing. And `renderToString()` has no
  frame to ask for, so a mark there lands on a tree that records nothing; under an
  owner it is released with the owner, outside one it never is, which is the rule
  `createEffect()` already follows and is said so in the TSDoc.

  A computed **per paint**, and the previous one disposed after the new one has
  read. One kept and forced to re-run would need a write to force it -- a private
  counter bumped from inside the paint, which is a write during a frame and an
  error inside a derivation that happened to be painting -- or a `dispose()` before
  each run, which drops every source's last live sink and fires `unwatched` then
  `watched` on every frame for a signal that never went away. Watching the new one
  before reading it and releasing the old one after keeps a source read by both
  live throughout: `should keep a source watched across paints that read it again`
  fails the moment the order is swapped. The watcher fires once and is re-armed only
  by the next paint, so a burst of writes is one mark and a raw nobody paints any
  more -- taken out of the tree by hand while its owner lives -- is told at most once.
  Told, not released: what its last paint read keeps it as a sink, `watched`
  subscriptions included, until the owner goes, which is what the effect beside a
  plain `raw` did too. A watcher is told when something _may_ have changed, so a
  `Computed` the paint read that settles on the value it had still repaints the
  element once -- a frame's paint, where the effect it replaces would have settled
  and done nothing. Neither was worth a second mechanism.

  **The computed is read untracked, and the caller is handed the paint's reads
  instead.** A paint is reached from outside a frame too: `renderToString()` inside
  an effect or a `Computed`. Read tracked, the computed made that caller its sink,
  and a later write had the caller's settling refresh it -- running the old closure
  into the painter of a paint that was over, answering "unchanged" because its
  value is always `undefined`, and leaving the watcher spent with no paint to
  re-arm it, so the string stayed on the second value for good. Untracked, and
  then each source the paint read is read again for the caller when one is
  evaluating, which is exactly what a plain `raw` would have left it depending on.
  Found by review round 1, as was an owner disposed **during** a paint -- its
  cleanup let the computed go while it was still reading, and what it read after
  that put edges back that nothing would take away -- which the paint now
  releases on its way out. Both are pinned in `trackedRaw()`, and the first one
  through a `Computed` the paint reads, because a caller reading a `State`
  directly is marked dirty by it and never asks the computed anything.

  Review round 2, over that fix, found its own two holes, and the answer to both
  is ordering. The cleanup emptied the computed's sources while it was still
  painting, so the caller was handed an empty list and kept the string from that
  paint; the cleanup now leaves the computed it finds mid-paint to the paint, and
  the paint takes the list of what it read before it lets anything go. And an
  `unwatched` callback that threw while the previous computed was let go skipped
  everything after it -- the computed the owner left, and the caller being handed
  its reads -- so each release step catches on its own and what they threw, with
  what the paint threw first, is raised once all of it has run: `raise()`, the
  rule a teardown already follows everywhere else.

  **A tracked paint may not write a signal**, and that is the graph's own rule
  rather than one added here: it is a derivation of what it read, a `Computed`
  refuses a write, and the frame reports `A Computed may not write to a signal`. A
  paint that wrote what it read would otherwise repaint itself on every frame for
  as long as the app ran. The measure was **not** tracked at first, on the reading
  that no `raw` here sized itself from a signal; `decrypt` did, and SIG-486 tracks
  it -- the entry below.

  What it costs, measured on an Apple M5 Pro on node 24.18.0 as of this change, by
  `scripts/benchmark-tracked-raw.mjs` over a column of one-row raws each reading
  one signal, three runs at each of 50, 500 and 2,000 raws on a machine running
  other work: a plain `raw` painted at 0.5 to 0.8 us a raw, the same tree with a
  hand-written effect beside each at the same, and `trackedRaw()` at 0.9 to 1.5 us
  -- 1.5x to 2.1x the paint walk (at 500, medians of 0.25 to 0.34 ms against 0.45
  to 0.70 ms). About half a microsecond a raw a painted frame, which for the
  treemap it was written for is noise against a 33 ms frame, and for a plain
  `raw` is nothing at all, since `raw()` did not change. The script's other
  column, a write, the flush and the next paint over a tree that records marks,
  says the same: the change itself costs about nothing either way, and what a
  tracked raw adds is its paint.

  The hand-written pairs were swept with `grep invalidatePaint`. The disk usage
  example's map view is the pattern exactly, and moved; its swatch reads no signal
  and stayed `raw()`. The library's own calls are not the pattern and stayed:
  `number()`, the prompt's field and `TextArea` call it from an imperative
  `draw()` after a key, with the state in plain variables rather than signals, and
  the pane's edge from a class toggle. `decrypt.ts` was the nearest, an effect over
  `state.frame` -- and it also called `invalidateMeasure()` on the cipher beside the
  plain layer, so it stayed until the measure was tracked as well, and moved with
  SIG-486. See `trackedRaw()` in `test/renderer/renderer.test.ts`, and
  `examples/disk-usage/test/map-view.test.ts` for the map on its own.

- **`trackedRaw()` tracks its measure too, and what it follows is the last
  measure at each width (SIG-486).** A measure runs in the layout, which is as
  untracked as the paint, so a `raw` whose size followed state still needed an
  effect beside it calling `invalidateMeasure()` -- `decrypt`'s cipher had one --
  and leaving it out went unnoticed until the state changed the size with nothing
  else relaying out in the same frame. Each measure now runs in a `Computed` of
  its own, a second `Watcher` calls `invalidateMeasure()` when anything it read
  moves, and the owner lets go of both kinds. A second watcher rather than the
  paint's, because the two marks are different answers -- a layout mark measures
  again and a paint mark does not -- and a signal both read is marked twice,
  which the frame coalesces since a layout mark repaints everything.

  **The list is per width, not the last call's.** A layout asks a measure more
  than once and uses more than one answer: `flex.ts` asks at the width the
  element will be placed at for the height and at the room it was offered for the
  basis, and the renderer asks `measureSubtree()` before `layoutTree()`. A measure that
  read one signal at a narrow width and another at a wide one would lose the first
  under "last call wins", so a computed is kept per width asked, each replaced by
  the next measure at that width. Once anything moves, the next measure lets every
  width go and starts the list again, so a width no layout asks for any more is
  not kept as a reason to relay out past the next change; without that, a resize
  drag would hold a computed for every width it passed through until the owner
  went. Until something moves it still does: a measure that reads a signal and is
  asked at every width of a drag holds one computed per width -- 300 widths, 300
  sinks on the signal, measured by review round 1 -- and the next change lets all
  but one go. That is bounded by the columns a terminal has and costs at most one
  layout too many, and it is deliberate: dropping a width early to cap the list
  is the one thing that can lose a reason to relay out, which is the defect this
  exists for, while holding it costs memory. A measure
  that read no signal at all keeps nothing, so a constant one -- the treemap's --
  holds no edges, and pays only for building and letting go of its computed. Kept
  per width rather than tied to a layout pass because there is no pass to tie it
  to: `measureSubtree()`, `layoutTree()` and the pane's own `measureSubtree()` each ask, and
  none of them tells the element it is starting.

  The rest is the paint's, said once more: watched before it is read and the one
  it replaces let go after, so a source both read stays live (`should keep a
  source watched across measures that read it again`); read untracked, with the
  caller handed what was read, so `renderToString()` in a derivation takes its new
  height (`should leave a caller that tracks the measure reading what the measure
  read`); left to the measure when the owner goes during it; and a measure that
  writes a signal is refused. Each of those, the per-width list and the restart
  was sabotaged and its test failed.

  What it costs, measured on an Apple M5 Pro on node 24.18.0 as of this change
  with eight other builds and test runs going on the same machine, by the same
  `scripts/benchmark-tracked-raw.mjs`, which now times `arrange()` as a `layout`
  column and whose measure reads the row's signal (`static` makes it read
  nothing). Three runs at each size, per raw per layout: a plain `raw` at 0.35 to
  0.38 us at 500, 0.43 to 0.59 at 50 and 0.34 to 0.44 at 2,000; `trackedRaw()` at
  0.72 to 0.75, 0.94 to 1.05 and 1.10 to 1.35 -- 1.6x to 2.3x the layout walk at
  50 and 500, 3.1x to 3.4x at 2,000. About 0.4 us a raw at 500 and 0.8 to 0.9 us
  at 2,000 for each layout that asks it, which is fewer frames than paint: a layout
  happens on a layout mark and a paint on any. That is the steady state -- the
  column is laid out with nothing written in between -- and a layout after the
  raw's own signal moved also lets the previous widths go, which is not timed
  apart. The ranges are one machine's under load and are narrower than the noise:
  review round 1, at a load average of 21, saw 2.5x and 3.1x at 500 and 2.65x at
  2,000, 1.33 to 1.37 us against 0.44 to 0.53. A measure that reads nothing is
  0.29 us against 0.57 at 500. The paint columns are SIG-477's within the spread
  (0.44 to 0.67 us plain, 0.81 to 1.51 tracked), and `raw()` did not change, so a
  plain `raw` still pays nothing for any of it.

- **What is deliberately deferred, and why it is not an oversight.** Whether
  `main()` grows a way for a command's `run()` to return a view is the parser's
  surface rather than the renderer's, and it wants the component rewrite (SIG-76)
  to say what a view is first. Async components are the harder one: a prompt is
  inherently async and `select()` returns a promise, so "render a tree" and
  "await an answer" have to be reconciled -- and doing it before anything has been
  ported would be a guess with nothing to check it against. `runWithOwner()` is
  the seam either will use, which is why it is public now.

- **`render()` is split along the five seams that had a narrow interface, and the
  rest is one closure on purpose until somebody has a reason** (SIG-788). It was
  one function of 1,262 lines -- `index.ts` was 1,877 -- holding several state
  machines that talked through shared `let`s, and nothing in it could be tested
  without a terminal, a canvas, a restyler and a tree. It is 811 lines now, and
  the five that came out each took an explicit context, a module of their own and
  a test that builds no renderer, with the code moved verbatim so each comment
  stayed with its rule. `SIG-398` did the same to `createInput()` (see "Input and
  focus" in `src/input`), and the rule it recorded held here too: **list what each
  one reads from the closure before choosing a context**, because the context is
  that list and nothing the ticket would have guessed. What the closure held, and
  what each read:

  | state machine        | its state                                    | what it read from the closure                                                                                                                                                                  |
  | -------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | the media context    | `refined`, `chosen`                          | `opts` (four options), `terminal`, `cascade`, and `disposed`/`failed`. It writes out through `publishMedia()` only: `restyler.touchMedia()`, `animator.touchMedia()`, `full`, `requestFrame()` |
  | the frame timer      | `scheduled`, `timer`, `dueAt`, `last`        | `clock`, `frameMs`, `disposed`/`failed`, and `runFrame()` to call. `runFrame()` and `unmount()` each touched the timer's state directly                                                        |
  | the error reporter   | `told`                                       | `onError`, and nothing else                                                                                                                                                                    |
  | the layout           | `resized`                                    | `root`, `backend`, `terminal`, `autoHeight`, `autoWidth`                                                                                                                                       |
  | the frame stats      | `stats`, `frames`, `excluded`                | `root`, `backend.canvas.stats`, `clock`, `gatherStats`, and what `settle()` had in hand                                                                                                        |
  | the failure path     | `disposed`, `failed`                         | everything: the timer, both handler sets, `offResize`, `offCascade`, the scope and the scheduler and handler it saved, `owner`, `backend`, `terminal`                                          |
  | the settle           | `full`, `repaint`, `sheetsMoved`, `settling` | everything the above read, and `selected`                                                                                                                                                      |
  | the selection        | `selected`, `repaint`                        | the settle and the resize listener read both; a paint pass draws it                                                                                                                            |
  | the two handler sets | `frameHandlers`, `disposeHandlers`           | `tell()`, `failTold()`, the stats, and the teardown                                                                                                                                            |

  The first five came out:

  - `media.ts` is **`createMedia()`**: the scheme chain, what a reply refined, the
    raise-only rule for a level, and the rule that says whether something is a
    _change_. Its context is `cascade`, `terminal`, `options` (the app's four, read
    on every call and never copied), **`live()`** and **`changed()`**. `changed()` is
    the one call back out and is told rather than asked, because what a moved
    context implies -- a full re-match, the animator, `full`, a frame -- is the
    renderer's and is the same for a resize, a scheme and a reply. `live()` is
    `!disposed && !failed`, because those are `let`s and a value passed in would
    freeze them.
  - `frame-timer.ts` is **`createFrameTimer()`**: the pacing arithmetic, the rule
    that a request wanting a frame sooner replaces the one pending, and the one
    timer. Its context is `clock`, `frameMs`, `live()` and **`run(onTimer)`**. The
    two other places that touched its state became two calls: `begin()` is what the
    frame does as it starts (drop whatever was pending, note when it ran) and
    `cancel()` is what the unmount does.
  - `reporter.ts` is **`createReporter()`**: what `onError` threw for each error a
    frame told it, the failure those make, and the two ways it is written when
    nothing is on the stack to catch it. Its context is `onError` alone, which is
    why it came out cleanest. `fail()` stays in the closure: it ends the renderer,
    and gives the screen back before asking this to say why.
  - `layout-pass.ts` is **`createLayoutPass()`**: sizing an auto canvas from its
    content and arranging into it, and the `resized` set that is cleared at the
    top of it. Since SIG-1344 it arranges from what the last frame kept, and sizes the
    canvas from the measurements that layout left: "A canvas that follows its content is
    laid out from what the last frame kept" in `src/layout`. Its context is `backend`, `terminal`, the two `auto` flags and
    **`root()`**, which is a function because the tree does not exist when the
    pass is built.
  - `frame-stats.ts` is **`createFrameStats()`**: the frame count, the excluded
    subtrees and the one walk. Its context is `canvasStats()`, `clock`, `gather` and
    `root()`. `FrameStats` itself stays in `index.ts`, where it is documented and
    exported, and this imports it as a type, which is the cycle `selection.ts`
    already has.

  **The names a caller of them uses survive in `render()`** as aliases of what came
  out -- `requestFrame`, `publishMedia`, `readMedia`, `layoutInto`, `tell`, `report`
  and the rest of the reporter -- so an entry that says "`publishMedia()` does ..."
  still names something in the function it describes. What does not survive is
  what only the module used: `countTree()`, `scheme()`, `motion()`, `refined`,
  `chosen`, `dueAt` and `scheduled` are written in `frame-stats.ts`, `media.ts` and
  `frame-timer.ts` now, and prose that names one (this file and `src/components`
  still say `countTree()`) means that one. It is still correct about what they do.

  What stays is deliberate and is the follow-up list rather than an oversight.
  **The failure path** (`fail()`, `release()`, `teardown()`, `unmount()`) touches
  everything in the table above and a context for it would be the closure's
  own variables handed over one at a time. **The settle** (`settle()`, `animate()`,
  `drainMarks()`, `runFrame()`) is the closure's spine: it reads nearly every `let`,
  and `animate()` closes over `sheetsMoved`, which the cascade listener sets from
  outside. **The selection** is two `let`s and a few lines read by the settle and
  the resize listener, and its interface would be wider than the code. **The
  handler sets** are a `Set` and a loop that calls `tell()`. Taking any of these out
  now would be a new way to say what the closure already says.

  **Not edited: `renderer.test.ts` and the rest of `test/renderer`**, which are the
  proof the move changed nothing -- 434 tests pass unchanged. The five new files
  pin the units' own contracts: `media.test.ts`, `reporter.test.ts`,
  `frame-timer.test.ts`, `frame-stats.test.ts` and `layout-pass.test.ts`, each
  sabotaged (see below). Two things were measured rather than assumed. **Cost**: the
  system monitor's stress workload, interleaved before and after on a shared
  machine, is frame p50 4.11 to 4.31 ms before and 4.10 to 4.31 ms after, with the
  p99 inside the same spread -- the extra call a request or a record costs is not
  visible. **Size**: the renderer entry is 36 modules and 185,911 B before and
  186,975 B after, 1,064 B for five factories' return objects, far from the ceiling
  in `test/dist.test.ts`.

  What each test is not vacuous about, by the sabotage that fails it. In
  `media.ts`: swapping `chosen` and the app's scheme fails two; recording a reply's
  scheme only where it differs fails "remember a scheme that agreed"; dropping the
  `level > 0` re-check fails "judge raise-only against the level on screen", and
  `>=` for `>` fails "not publish a level the screen already has", which are the two
  halves of "asked again after the await". In `frame-timer.ts`: dropping the
  `clearTimeout` of the replaced timer, `cancel()` leaving `scheduled` set, and
  `begin()` not noting `last` each fail one. In `reporter.ts`: `failTold()` taking
  the last throw instead of the first, `tell()` rethrowing, and `report()` ending its
  loop at the first throw each fail. In `layout-pass.ts`, not handing `arrange()`
  the `resized` set on either path, and not clearing it, each fail one.

  **What survives is recorded rather than hidden**, because "each sabotaged" would
  say more than was found. Equivalent or unreachable: `Math.min(offered, ...)` on an
  auto width, which no input found reaches since the measure is offered `offered`,
  and `reporter.clear()` at the end of `runFrame()`, which fails the unit test but
  no renderer one -- as `told = []` was before the move, a non-empty `told` means
  the frame is about to fail and a failed renderer runs no further frame, so it is
  declared and pinned on the unit only. **Not pinned by the units, and not pinned
  before the move either**: in `layout-pass.ts` the second `arrange()` where the
  arrange reached further than the measure (pinned only by `renderer.test.ts >
  should still reserve rows for overflow nothing clips`), the re-measure at the
  settled width, and `offered` ignoring `autoWidth`; in `frame-timer.ts` the
  `timer.unref()` (pinned by `animation.test.ts`) and the `Math.max(0, ...)` on the
  delay. A unit that reproduced the first two needs a layout where a row's flexing
  children wrap differently in their share than in the room they were offered,
  which is the renderer's fixture and not a thing to rebuild here.

#### Whether the explicit control flow is tolerable, and what the answer is worth

SIG-78 asked whether `Show` and `For` in place of an `if` and a `.map()` are
tolerable in real code or merely defensible in a design document, and SIG-118
asked it again because nothing had answered it. The answer is **yes, with one
real defect and five frictions**, and the evidence is weaker than the ticket
wanted -- which is worth stating first, because it is the part a later reader
needs in order to know what to re-ask.

- **The toolchain could not be the vehicle and was not made into one.** SIG-118
  named three, and `@ttylabs/cli` is the one that cannot work: it imports neither
  `/renderer` nor `/signals`, because a build tool's output is **static** --
  `report.ts` builds one tree per report and hands it to `renderToString()`, and
  there is nothing to react to. Making it reactive to tick the box would answer an
  ergonomics question with a rigged example, which is the opposite of what the
  ticket is for. The Titanium port (SIG-31) is the vehicle that would answer the
  question as asked, since the question is about somebody who did not design the
  API having to use it; it was out of scope, so what is written down here is a
  substitute and is labelled one.
- **A demo is weaker evidence, and the usual reason did not apply.** The ticket's
  own objection is that a demo author reaches for whatever the docs show. Here
  there was nothing to reach for: **no README documented either component** -- not
  the root one, not `packages/sigil/README.md`, not `demos/README.md`, whose only
  occurrence of the word was `Show help for a command` inside a sample help screen
  -- so the only prose about them was the module comment in
  `src/renderer/control.ts` and the entries above, and learning the shape of
  `ShowProps` meant reading the source.
  That is a finding in its own right and the cheapest one here to fix; the README
  section `demos/README.md` now carries is half of it.
- **`demos/renderer/01-app.js` was not evidence either, which is why the ticket
  was right that nothing had exercised them.** It uses both, and `git log` puts it
  in the **same commit as the renderer** -- framework-author code written beside
  the thing it demonstrates. It is also the narrowest possible exercise: a flat
  list, append and pop, one boolean toggle. No reorder, which is the whole reason
  keying exists; no row-local state, which is what keying buys; no nested control
  flow; no derived list; and no `Show` over a value, which is where the defect
  was.
- **So the vehicle is `demos/renderer/02-tasks.js`, and it is driven by hand.**
  It holds state while it is on screen -- each row owns an expansion flag and a
  move counter that nothing above it can see -- and it exercises the five things
  nothing else did: reorder, row-local state surviving one, a `Show` inside a
  `For` row, a filtered list into `each`, and a `Show` whose `when` produces a
  value. It is in the class of demo `demos.test.ts` cannot drive, since that
  spawns with stdin ignored, so it takes the no-terminal branch there and was
  exercised through a spawned child preloaded to answer `isTTY` -- the technique
  `packages/cli/test/output-forms.test.ts` already uses, with enough of a screen
  model to read the frames back. Every claim it makes was read off those frames.
- **What it found is one defect, and it is the entry above.** `Show` handed
  `children` a value and kept the branch, which is the one incoherent pairing of
  the two. It is fixed, pinned twice, and it is the argument for the ticket
  existing: three of the bugs `For` cost were found by _writing_ `For`, and this
  one needed somebody to want a detail pane.
- **What it found that is _not_ a defect** was checked and left alone, because a
  composition that works is worth knowing about too. `onMount` fires for a row
  built forty frames in. A row that arrives and leaves inside one frame is never
  built at all, which is coalescing rather than a dropped cleanup. An inner
  `Show`'s branch is disposed with the row around it. A `Show` whose `when` reads
  `index()` follows a reorder. `For` nests in `For`, `Show` nests in `Show`, a
  reconcile over the same array identity builds nothing, and remove-and-reorder in
  one pass places correctly.
- **What the sabotage pass found that the demo did not: the `untrack()` around
  `For`'s row builder is load bearing and nothing asked about it.** A row body that
  reads a signal **directly** rather than in an effect -- a theme, a terminal
  width, a date format -- is read while the reconcile's own effect is evaluating,
  so without the `untrack()` the whole list re-reconciles every time that signal
  moves. Measured on one row and one signal: two reconciles where there should be
  one, which at a hundred rows is a hundred-row walk for a value one row looked at.
  It has a test now, and so does its sibling in `Show` -- which this entry first
  claimed was **not** a guard, on the strength of a sabotage that survived. A
  review round refuted that, and it was right. Deleting `Show`'s `untrack()`
  subscribes `Show`'s own effect to whatever the builder read, so an unrelated
  signal change re-evaluates `when` -- and `when` is where **presence** comes from,
  which is the one answer a conditional must not take from somewhere else. What
  hid it is that the early return on an unchanged presence swallows the re-run, so
  nothing on screen moves for the obvious fixture and what has to be counted is
  the `when` evaluations. Both guards are pinned now, the second one named for the
  condition rather than for the picture.

  The lesson is the one this file already records twice and reached a third way: a
  **negative** claim about all inputs cannot be established by a sabotage that
  survived. "No test failed" is a statement about the tests. The honest move when
  one survives is the one the entry below takes -- name the input that would make
  the guard matter -- and here the first draft reasoned forward from the survival
  to a mechanism instead, which is exactly the error the `isFinite` entry under
  the animator is written down for.

- **And the demo guard that was wrong in four files, which is a recorded rule that
  was only ever fixed where it was found.** AGENTS.md already says a demo that
  reads keys needs a terminal on **both** sides, because `createInput()`
  refuses to exist unless stdin and the terminal's output are both terminals
  -- the entry is under "Asking the terminal what it is" in `src/terminal` and
  it was written when `01-capabilities.js` had exactly this bug. It was fixed
  there and nowhere else. Measured by spawning each demo with stdin faked as a
  TTY and stdout left a pipe, which is what `| cat` from a terminal is:
  `renderer/01-app.js`, `renderer/02-tasks.js`, `element/03-focus.js` and
  `style/03-animation.js` each drew part of a frame to the pipe and then
  exited **1** with an `InputError` stack over a minified module. All four
  guard both sides now. `demos.test.ts` cannot see it, for the reason that
  entry already gives -- it spawns with stdin `'ignore'`, so every demo takes
  the no-terminal branch -- and the half of this that is a finding rather than
  a fix is that `demos/README.md` was documenting the broken command.
- **And the focus test it found to be saying nothing, which is the discipline
  rather than an aside.** `should keep the focus on a row that moved` first
  asserted the focus and the ring straight after the reorder, and the guard it
  exists for -- `reconcileFocus()` leaving alone an element that _ended_ attached,
  since placing a row is `insertBefore`, which is a removal followed by an
  insertion -- is only consulted **when a key arrives**. So removing that guard
  left the test green: nothing had asked. One `input.feed('z')` after the move is
  the input that makes it matter, and with it the sabotage fails that test and no
  other in either file. The demo had been right about the behaviour all along,
  because `J J J` is three keys.
- **The five frictions, which are the honest answer to "where is it worst".**
  First and worst: **the wrapper tax is paid per use and cannot be inferred**.
  Both components return a `box` because there is no fragment, so every `Show` and
  every `For` must be told the layout the branch would have had -- and in a row
  containing a `Show` containing a `For` that is three wrappers and three `props`
  objects, each of which is silently wrong rather than loud if forgotten. This
  file already records that a `For` whose rows should stack writes
  `'flex-direction': 'column'` on the `For`; what using it adds is that the rule
  does not stay in your head at the third nesting level, and the failure is a
  layout that looks nearly right.

  It is **measured** rather than asserted, because the demo written to answer this
  question paid it wrong: a row's notes are a `Show` whose only child is a `For`,
  and `.notes` -- the class carrying the indent -- went on **both** wrappers, so
  every note was indented twice. Four columns became eight, nothing overflowed,
  nothing threw, and it read as a design choice until a review round counted the
  columns. That is the whole of the complaint in one artefact: the layout a branch
  would have had has to be restated at every level because there is no fragment,
  each restatement is a separate chance to say it twice or not at all, and neither
  mistake is loud. A fragment, or a `display: contents`-shaped box, is the one
  change to this API that would pay for itself; it would not remove the thunks or
  the accessor, which are the parts that are merely verbose rather than wrong.

  Second: **the concise effect body this file calls "the spelling worth
  encouraging" is a type error for most of the element API**, and the mechanism is
  worth writing down because it is not obvious. `createEffect`'s parameter is
  `() => void | Cleanup`, and TypeScript's rule that a function returning anything
  is assignable to a signature returning `void` applies to a bare `() => void` and
  **not** to a union with it -- so the union is what gives that leniency up. Every
  element setter returns `this` for chaining, so
  `createEffect(() => label.setText(x))` does not compile while
  `createEffect(() => a.set(b.get()))` does, and the runtime ignores a non-cleanup
  return either way. Deliberately left alone rather than fixed here: the workaround
  is a pair of braces, the failure is a compile error rather than a wrong answer on
  screen, and both ways to widen it cost something real --
  `(() => void) | (() => Cleanup)` would accept an `async` body, which the current
  type catches and the runtime can only throw about, and a conditional generic that
  keeps both is a signature nobody reading it would understand. Loud and
  inconvenient beats silent and wrong, which is the whole of why this is a note and
  `Show`'s value was a fix. It is invisible in the demos because they are `.js` and
  nothing type-checks them, while JSX is the canonical template syntax -- so an app
  meets it on its first effect and this repository never had to.

  Third: **whether `each` is reactive is invisible at the call site**, and the demo
  has one of each a hundred lines apart. `each: () => item.notes` over a plain
  array gives an effect with no dependencies, so it runs once and never again,
  while `each: visible` re-reconciles whenever the filter or the list moves -- and
  nothing in either spelling says which. Both are correct here, because the notes
  really are fixed; what the pair shows is that the distinction is carried entirely
  by what the thunk happens to read.

  Fourth: **a signal write does not rebuild the tree until a frame settles, so an
  app that wants to act on the new tree in the same handler has to force one.**
  Collapsing the demo's list with `Show` disposes every row, and the focus goes
  with them -- which the ring will not repair, correctly, because nothing focused is
  a legitimate state and the element it would repair _to_ is exactly what has gone.
  So the app puts the focus back itself, and the obvious spelling does not work:
  `listOpen.set(true)` followed by `input.focus.next()` focuses nothing, because
  `set()` only marks the branch stale and `focusables()` walks a tree that still has
  no rows in it. A `view.frame()` in between is the answer. Nothing here is wrong --
  it is the deferred frame this file argues for at length, met from the one
  direction that is not obvious -- and it cost the demo a dead `space` key until
  somebody pressed `n n space`.

  Fifth, and smallest: the focus ring is `input.focus.next()` rather than
  `input.next()`, and no demo called it before this one, so the first guess was
  wrong and the type error was the only thing that said so.

- **How strong this is.** It is a positive result from one app written by somebody
  who had read the renderer's source, which is the weaker of the two things the
  ticket asked for. What it does establish is narrower and still worth having: the
  control flow survives the compositions an app actually reaches for, the one
  place it did not was found within a day of somebody wanting something from it,
  and the frictions above are specific enough to act on. What it does not
  establish is that an author who had only the README could get there -- the
  README had nothing, and that is now the cheapest thing left to improve before
  SIG-31 asks the question properly.

- **`Context<T>` is branded, because stripping its `id` made it structural
  (SIG-1228).** `id` is `@internal` and `stripInternal` drops it from the published
  declarations (SIG-1110), after which `Context<T>` was `{ readonly defaultValue: T }`
  and an app could pass the literal `{ defaultValue: 'x' }` to `provideContext()` or
  `useContext()`: it type-checked and then failed at run time, because that object
  never went through `createContext()`. The interface now has a member keyed by
  `declare const contextBrand: unique symbol`, which is a type and not a value --
  nothing is stored under it, `createContext()` casts what it builds, and no run-time
  path changed. A `unique symbol` key is what survives the strip, since it is written
  out in the declaration beside the interface. Two things to know before touching it.
  The doc comment on that `declare const` must not contain the text `@internal`:
  `stripInternal` matches the tag anywhere in a comment, and a first draft that
  mentioned it in prose had the declaration removed from `dist/` while the
  interface still named it -- `contextBrand` unresolved, which `skipLibCheck: true`
  hides and `skipLibCheck: false` reports. And a source-level test cannot pin the
  brand by a literal without `id`, since in source `id` is required and refuses it
  anyway; `test/renderer/context-brand.test.ts` pins a literal that carries an
  `id` and nothing else, and `should refuse a plain object as a context to an app
  compiled against them` in `test/dist.test.ts` compiles an app against the built
  declarations, where the brand is all there is. Both were sabotaged -- the member
  removed, and `@internal` written into the comment -- and each failed.
  The brand is a type, so a context from a **second copy** of the package is a type
  error where it used to be structurally compatible (a review measured TS2741 both
  ways over a byte-identical copy); at run time it still works, since only `id` and
  `defaultValue` are read. That is deliberate and matches "Two copies of the runtime"
  in `src/extensions/AGENTS.md`: a peer dependency means one copy, and a context is
  one thing a foreign copy should not be handed.

### Running an app: `runApp()`

SIG-276. `src/renderer/app.ts`, published as `@ttylabs/sigil/app`. Every interactive
demo assembled the same seven steps by hand -- both ends a terminal, `createInput()`,
a cascade, a backend, `render()`, a quit key, and the teardown -- and Ink's whole
first page is `render(<App />)`. `runApp(component, opts)` is those steps once, and
returns an `App`: `exit(code = 0)`, `exited` (a `Promise<number>`), `input`, `view`,
`terminal`, `interactive` and `running`. `useApp()` and `AppContext` are how a component reaches
it.

- **A subpath of its own, which is the exception the root file asks to argue for
  itself, and the argument is the graph.** The runner is the one module that needs
  the renderer, the router and the framework sheet at once, and the renderer keeps
  the other two off its graph on purpose -- `renderer/index.ts` imports
  `capabilities.js` rather than the router for exactly this reason. Measured when
  the first review round's fixes landed: `renderer.mjs` was 160,695 B over 24
  modules and `app.mjs` 201,365 B over 26. The app graph added the router chunk
  (14,423 B), `theme.mjs` (23,669 B) and the runner itself (2,834 B), and it left
  out the 256 B `renderer.mjs` entry shim, because `app.mjs` imports the renderer
  chunk directly -- so 14,423 + 23,669 + 2,834 - 256 = 40,670, which is the
  difference. Folded into `renderer` that was about 25% more on every spinner and
  prompt; folded into `input` it is the whole renderer
  on a router; folded into `components` it is a 455 KB graph to start an app built
  from `box` and `text`. The source sits in `src/renderer/` and the entry points at
  it, which is the `coerce` shape: a subpath named for what an app
  imports, a file kept beside the code it composes. `dist.test.ts` pins the split
  with a router string, a framework-sheet selector and the runner's own message,
  each absent from `renderer.mjs`'s graph and present in `app.mjs`'s, so neither half
  passes by a rename.
- **`useApp().input` is an `InputRouter` and `runApp().input` is not (SIG-1270).** The
  router is `undefined` for one reason only: an app that refused to start, with no
  terminal on both ends. That app never calls its component, so a body -- which is the
  only place `useApp()` can be called -- always has one. `useApp()` therefore returns
  `App & { readonly input: InputRouter }`, a narrowing with one cast behind
  it, where the one provider of `AppContext` in the repository is the line in `runApp()` that
  comes after the refusal has returned (`AppContext` is public, and an embedder that provides
  it with an `App` of its own may leave `input` out, which is what the check below is for). What `runApp()` returns keeps `InputRouter | undefined`,
  because that is where a refusal shows, and `AppContext` itself stays `App | undefined`
  for the component that works with or without an app. **`useApp()` checks what the cast
  promises (SIG-1385):** an `app.input` of `undefined` throws `SIGIL_APP_WITHOUT_INPUT`, after
  the `SIGIL_USE_APP_OUTSIDE_APP` check, because `AppContext` is public and an embedder's
  app with no router would otherwise be a `TypeError` far from the cause. A runtime
  `=== undefined` and no change to a type: `runApp()` can never trip it, and what it returns
  keeps `InputRouter | undefined`. `app.input?.` still compiles
  on the narrowed handle, so nothing broke; the examples, demos and docs that used it
  inside a body lost the `?.`, and so did the guards that threw on `undefined`. The test in
  `test/renderer/app.test.ts` is a type test, so `pnpm check` is where it fails: it assigns
  `useApp().input` to an `InputRouter`, and `app.input` from `runApp()` carries an
  `@ts-expect-error`.
- **A full-screen app starts from one block of four imports, and nothing re-exports
  (SIG-1270).** `/app`, `/element`, `/renderer` and `/signals` are four subpaths for the
  reason SIG-1226 gives -- each export has one home -- and a hello world needs one thing
  from each. A barrel would be a second home for all of them, so the cost is paid in
  documentation: the block is written once, in `docs/full-screen-apps.md`. The skill must
  carry the same text, and what `sigil new --tui` writes and `examples/hello` import must
  take only the names the block lists, from the subpath it lists them under, wherever they
  take one from those four (a scaffold also imports `/components/panel`, `/template` and the
  like, which the block does not cover)
  (`packages/cli/test/import-block.test.ts`, which reads the block out of the guide rather
  than carrying a copy of it). A scaffold imports only the names it uses, since an unused
  import is a lint error, so it is held to the block's names rather than to its text.
- **Full screen by default, inline with `fullscreen: false`.** An app owns the
  screen and gives it back exactly as it was, which is what the alternate buffer is;
  inline is for the tool that wants its last frame left in the log, and it follows
  its content's height the way a `render()` with no height does -- the renderer
  builds that backend itself, since an injected one is never auto-sized.
- **The router is built before the component, over a host box, so `useApp().input`
  exists in the body.** A router's `root` is fixed when it is built, and the
  component's own root does not exist until its body has run, so the runner builds a
  host first -- `box({ class: 'sigil-app', 'flex-direction': 'column' })` -- builds
  the router over it, and appends what the component returns. That is the whole
  reason for the host, and it is what lets a control take the focus ring at build
  time if SIG-278 settles that way. A column, so a root with no size of its own
  takes the whole width as a block would; `flex-grow: 1` on it fills the screen.
  And `.sigil-app > * { min-height: 0 }`, in a sheet of the runner's own between
  the theme and the app's sheets, so that it also _stays_ on the screen: the root
  is a flex item, a flex item's automatic minimum is its content, and a column root
  taller than the screen kept that height -- `flex-grow` can only grow it -- so its
  bottom rows were drawn nowhere. The system monitor found it with more cores than
  rows, and every app would have had to know to write the rule. A sheet rather than
  an inline style because an app sheet's own `min-height` on the root has to win,
  and the selectors tie, so the later sheet does. A `cascade` passed whole goes
  without it, which is what passing one whole means.
  `view` is the one thing a body cannot have, because the body is how the renderer
  gets its tree: reading it then throws, naming `onMount()`, rather than answering
  `undefined`.
  **It is there for an `onMount()` of the first frame, though** (SIG-603): that
  frame is painted inside `render()`, so the callbacks drain before `render()` has
  returned and `view` was still unassigned -- the error told a reader to read it in
  the one place it threw, and an effect created there that read it died on its first
  run and never ran again. `render()` hands the renderer to `RenderOptions.onReady`
  before it paints, and the runner keeps it in `building`, which the `view` getter
  falls back to. A separate variable rather than assigning `view` early, so that every other reader
  of `view` -- `reportError()`, `hold()`, `finish()` -- sees what it saw before; no
  difference from assigning it early was observed (round 1 compared full-screen and
  inline apps), so this is the conservative choice and not a fix for a fault. See `test/renderer/app.test.ts`.
  **After a failed build, the message says the app failed to start** (SIG-612): a
  `view` kept from `useApp()` outlives the build, and "read it in `onMount()`" is untrue
  once no renderer will ever exist and no `onMount()` will ever run. The catch under
  `render()` sets a flag the getter reads; the other two messages are unchanged. It
  says "failed to start" and not that the body threw, because that catch also takes
  what the runner does after the body (a `quitKey` that is not one key). It is plain
  English like its two siblings: its reader is a developer holding a stale handle, and
  `src/i18n` leaves developer errors untranslated (the ticket asked for `__`, which
  that decision refuses).
- **The mouse surface is late-bound, because the router asks where the canvas is
  the moment it is built.** That is before `render()` has made the backend, so the
  first ask finds nothing and answers the way a terminal that said nothing does --
  the origin is unknown and the next report asks again -- and every read after that
  is the backend's own. The alternative was building the backend before `render()`,
  which an inline app cannot do without losing the auto height above.
- **The quit key is Ctrl-C, the first function binding, and 130 -- and it is not `q`
  and not Ctrl-D (SIG-749).** Raw mode makes Ctrl-C a key rather than a signal, so
  something has to bind it, and binding it before the component runs puts it ahead of
  every binding the component makes and ahead of the tree -- a focused field or an
  open dialog cannot swallow it. 130 because that is what a shell reports for a
  program Ctrl-C interrupted, and raw mode is the only reason this was a key instead.
  `q` is not in the default for the same reason it works: a function binding sees
  every key, so a default `q` would be a letter no text field could type. `quit` takes
  a predicate, or `false` for an app that ends itself. **`q` is `quitKey`, a different
  option on a different layer** -- see the next entry.

  **Ctrl-D was in the default, through `isAbort()`, and is not.** It is end of input,
  which is not an interrupt, and the one element that reads it as such is a line
  editor: a `Repl` ends on Ctrl-D at an empty line with `onExit('eof')` and the
  process answers `0`, while the runner's binding took the key first and ended the app
  with `130`, so `onExit('eof')` was unreachable in any full-screen app and every app
  that placed a `Repl` would have had to know to pass its own `quit`. The alternative
  was keeping Ctrl-D as a **fallback** the way `q` is, so a focused element that
  handles it gets it first. It was refused, and the reason is that it is a second
  mechanism for a key an app with no line editor gets nothing from: a text field
  focused in a form reads Ctrl-D as delete-forward, so under a fallback the key would
  quit the app or not depending on where the focus happened to be, which is the
  invisible-state trap the `q` entry exists to avoid, and it would need its own exit
  code, 0 or 130, with neither one right (it is not the app choosing to go and it is
  not an interrupt). Ctrl-C alone has one answer wherever the focus is. The cost is
  that an app with no line editor no longer quits on Ctrl-D, that a prompt run over
  the app's router (`router: app.input`) now sees Ctrl-D itself and rejects as
  cancelled -- or, for `multiline()`, submits -- where the app used to end first, and `quit` is the
  option for one that wants it: `(key) => key.ctrl && (key.name === 'c' || key.name === 'd')`,
  which is `isAbort()`, and passing that restores the old default exactly. Every
  caller was read for it -- no example, demo, website capture or test sent Ctrl-D to
  end a `runApp()`; the demos that call `isAbort()` do so in their own `createInput()`
  handlers and are not touched. `isAbort()` itself is unchanged, since the prompts
  still mean Ctrl-D as "give up". Pinned by `should leave Ctrl-D to the app, which is
  end of input and not an interrupt`, which focuses an element that reads Ctrl-D and
  asserts it arrives and the app is still running.

- **`quitKey` is `q` by default, a fallback, and 0 (SIG-308).** The reason above
  for keeping `q` out of `quit` was that no layer existed that a text field
  outranked; `InputRouter.fallback()` is that layer, and the runner registers
  `quitKey` on it, described as `quit` -- through `__` and in lower case, as every description the framework lists is, and `'quit'` is already in `src/i18n/keys.ts` -- with a priority of 9 so a narrow key-help
  footer drops anything else first. So a field that takes `q` keeps it and every
  other focus, nothing focused included, quits on it. It ends the app with `0`
  rather than 130 because a `q` is the app choosing to go and not an interrupt.
  `quit` is unchanged: it is checked
  first, still 130, and a `quit` predicate that claims `q` wins (`should take a quit
  key of the caller choosing` is still true). `quitKey: false` registers nothing
  and frees the key; the option is one key, so a spec of two throws as `fallback()`
  does.

  Registered **inside the render callback, after the component's body**, for two
  reasons that decide against the obvious place beside the router. A key-help
  footer reads the fallbacks in registration order, and quit goes last where an
  app puts it (the system monitor's footer is `... t theme · q quit`). And a spec
  that cannot be a key throws there exactly as a body that throws does: `render()`
  has given the screen back and the catch under it stops the router and settles
  `exited` with 1, where a throw beside the router would have needed a copy of that
  teardown. Pinned by `should refuse a quitKey of two keys, with the terminal given
  back`.

  **It changes what an existing app does, and every caller was read for it.** An
  app that bound `q` itself -- `bind('q', ...)`, or a function binding -- gets the
  key first and nothing moves: `demos/renderer/01-app.js`, `demos/element/06-panes.js`
  and `examples/hello` all do and are left as they are, their binding now
  redundant and harmless. An app whose elements take `q` as a character keeps it. An
  app whose `q` meant something else and is not stopped anywhere would now quit; none
  in the repository does, and `quitKey: false` is the opt-out. A prompt run over the
  app's router swallows every key while it is up (its binding stops the event first),
  so `q` typed into a prompt does not reach the fallback.

- **`exited` is an exit code -- Chris's decision, and the reason is the design
  rather than the type.** `exit(code = 0)` settles it with `code` -- an integer, or it
  throws a `TypeError` at the call, the rule `commandLine().end()` shares (SIG-767); the quit key with
  130; a failure that ended the app with 1, after `onError` has written it; the
  refusal below with 1; a throw from the component's body with 1, though it also
  propagates; stdin ending with 129, 128 plus `SIGHUP`, since a terminal that went
  away is a hang-up, or 1 if it ended in an error, which is reported through
  `onError` like every other failure; and `view.dispose()` from the app's own code
  with 0. There is no generic value. Passing return values up
  through layers of commands and contexts is the Vercel CLI's mistake -- every layer
  coupled to the shape of the one below -- and `process.exitCode` is global state, so
  `runApp()` does neither: it touches neither `process.exitCode` nor `process.exit()`
  and resolves the code. Making it the process's is the app's one line,
  `process.exitCode = await runApp(App).exited`, and inside a command's `run()` the
  same line with nothing returned, for the reason the parser's output-formats entry
  gives: what `run()` returns is the command's answer and is serialized under
  `--format`. **The cost is real and is stated rather than hidden: an author who
  ignores the resolved code exits 0**, after a Ctrl-C or a failure as much as after
  a clean exit. An app that wants a stateful `App` class with an `exitCode` property
  builds one on top. It never rejects, for `main()`'s reason: what awaits this is a
  bin script, and an unhandled rejection dumping a stack over a terminal just given
  back is the wrong default.
- **A failure goes to `onError`, whose default writes one line through the backend
  and sets no exit code.** `renderError()` rather than `errorHandler()`, because the
  latter also writes `process.exitCode`, which is the global this module leaves
  alone -- the 1 is `exited`'s to carry. Through the backend rather than to stderr,
  which is the one way it differs from `render()`'s default: a full-screen backend
  holds a line written while it owns the screen and writes it once the main screen is
  back, so an `onMount` or a frame handler that threw is read afterwards instead of
  drawn into a frame. A failed frame has stopped the backend before it is reported,
  and a stopped backend writes straight through. What is reported while `render()`
  is still running waits in a queue and goes through the backend once there is one,
  because the first frame is painted inside `render()`. Whether a failure ended the
  app is **asked** of the renderer, through `Renderer.failed`, rather than inferred
  from its reports. The first answer inferred it -- a report arriving while the
  renderer was unmounted was the failure -- and that cannot tell a failed frame from
  a cleanup that threw during an unmount somebody chose: both reach `onError` from
  an unmounted renderer, in the same order, through the same teardown. A flag the
  runner set around its own `dispose()` covered `exit()` and missed a
  `view.dispose()` the app called, which settled 1 for the app ending itself the
  moment a cleanup threw. Only the renderer knows which of `fail()` and `dispose()`
  tore it down, so it says: `failed` is set before `fail()`'s teardown starts, so an
  `onDispose()` handler can already read it, and stays `false` for a `dispose()`.
- **Every route out ends the app the same way, each with its code.** `exit()`, the
  quit key, stdin ending, `view.dispose()` and a failed frame -- the last two through
  `Renderer.onDispose()`, which fires on both. A throw from the component's body
  propagates from `runApp()` with the router stopped and the terminal back, which is
  `render()`'s rule: there is a caller on the stack, and inside a command's `run()`
  that caller is `main()`, which renders it and sets the code itself. It **also**
  settles `exited` with 1, because `useApp()` hands the body the handle, and a
  caller that catches the throw and awaits it waited forever -- `finish()` returns
  early once `running` is false, so no later `exit()` could settle it either. A
  sheet or a theme that fails to parse throws the same way, and it is parsed
  **before** the full-screen canvas is built: that canvas subscribes to resizes the
  moment it exists and only its `stop()` lets go, so building it first left a
  listener on stdout holding the canvas for the life of the process, one per
  caught retry. Stdin ending in an error is reported through `onError`, held by
  the backend and written once the screen is back, rather than leaving a 1 with no
  line beside it -- and it is flagged as the failure, so it beats a code `exit()`
  already latched, which its own `exit(1)` could not do as the second call. That
  includes an error whose **event** was still on its way: `destroy(err)` sets
  `errored` at once and emits on `nextTick`, so an `exit(0)` and a destroy in one
  turn had the teardown's microtask take the router's listener off first, and the
  emit then found nobody -- an uncaught exception, crashing a CLI after the screen
  was back, on the way out of a quit it handled. The router owns that guard, under
  "A router stopped over a failed stream" in `src/input`: it tells `onEnd()` from
  inside `stop()`, which `finish()` calls before it reads the code, so the error is
  reported once and the code is 1 whichever of the two orderings it arrived in --
  and only to the app whose router was listening when stdin failed: the next app
  over the same dead stdin chooses its own code. A
  signal is the terminal's own restore handlers, as it always
  was; the runner adds none.
- **A handler of the app's that throws is a failure like a frame that throws
  (SIG-524).** A key, a mouse report, a paste, a resize or a sequence's deadline
  reaches app code from the router's `data` listener, where a throw was an
  uncaught exception over the alternate screen. The router hands it to the
  `onError` that `runApp()` gives it, and the app ends the way a failed frame ends
  it: `exited` settles 1, whatever `exit()` had latched, and the error is reported
  once the screen is back -- by `finish()`, after the teardown, with what the
  teardown threw -- rather than from inside the handler, so that a custom
  `onError` that writes does not draw on the alternate screen. The router is
  stopped at once rather than at the teardown a microtask away, so the rest of the
  read runs none of an app that has failed, and only the first failure is
  reported: it is the renderer's rule that the first failure ends the loop. It
  shares `inputFailed` with stdin ending in an error, the other failure the
  renderer does not know of. The router's half is under "A handler that throws is
  the router's to catch" in `src/input`. Stopping the router there can itself
  throw: for a stream failure still on its way, `stop()` tells the `onEnd()`
  handlers and raises what they threw, and an `onError` that throws is not caught
  again, so that throw would have left the `data` listener as the very exception
  this is for. So it is caught and kept, with the stream error those handlers were
  told of, and `finish()` reports both after the failure that ended the app --
  opened up if several handlers threw, as the teardown's are.
- **The teardown is the renderer, the router, then `restore()`.** The router is the
  half `restore()` cannot do -- raw mode comes back through either, but a `data`
  listener left on stdin holds the process open after the last frame -- and
  `restore()` is the guarantee: a cursor the app hid itself is one no backend owes
  back. The first two are in the reverse of the order they went up, and that is
  tidiness rather than a dependency; the opposite order changed nothing observable.
  **Each step runs whatever the one before threw, and `exited` settles whatever any
  of them threw.** `running` is already false by then, so nothing else could settle
  it, and the router's `stop()` calls `onEnd()` handlers the app registered: one
  that threw used to skip `restore()` and leave `exited` pending forever. What a
  step threw is reported after every step has run, so it reaches a screen that is
  back -- each error once, as itself, with an `AggregateError` from several
  `onEnd()` handlers opened up, because the default writer's line for an aggregate
  is its own message and says that handlers threw rather than what -- and it does
  not change the code -- a teardown that throws is the cleanup
  rule's case, not a failure that ended the app. The settle comes before those
  reports rather than after, which nobody awaiting it can tell apart, since a
  continuation runs on a later microtask; and it leaves an `onError` that throws
  with nothing to stop the settle.
- **`exit()` runs the teardown on a microtask, and the first code wins.** Called
  from the component's body, a synchronous teardown ran before `render()` had
  finished, so the app reported itself gone while `render()` went on to mount, enter
  the alternate screen and paint. A microtask lands after `runApp()` has returned
  whichever context it is called from. A second call does nothing, so a quit key and
  a button arriving together settle `exited` once, with the first. **A failure
  beats an intentional code, though**, and the deferral is why that has to be said:
  an `exit(0)` from the body leaves the first frame to run, and that frame can
  fail, which `fail()` reports and `onDispose()` answers with an `exit()` the first
  call's guard swallowed -- so a crash settled 0, after printing the crash. The
  code is therefore read in `finish()`, as the failure's if one ended the app and
  the latched one otherwise. A cleanup that throws during an **intentional**
  unmount is reported and does not count, since the app was already going by an
  `exit()` that chose its code -- Chris's decision, taken over letting a teardown
  failure beat the code too. Intentional means `exit()`'s teardown and a
  `view.dispose()` the app's own code called, which is the same decision reached by
  another door: both settle with the code that was chosen, 0 for the dispose, and
  `Renderer.failed` above is what makes the rule hold for both. A cleanup that
  throws while a failed frame tears down is part of that failure, which settles 1
  either way.
- **No terminal on both ends is a refusal -- Chris's decision.** Where stdin or the
  output is not a terminal, inline as well as full screen, `runApp()` builds no
  router and no renderer, never calls the component, draws nothing, writes one line
  to stderr through `onError` and settles `exited` with 1 at once. A single frame of
  a full-screen app in a pipe is not useful output, and a refusal a script can detect
  is. A terminal handed in is asked the same question, which is how a test runs one:
  `createTestTerminal()` claims to be a terminal on both streams, and one built with
  `inputTTY: false` or `isTTY: false` is refused like a pipe. The provisional first
  answer -- one inline frame and exit 0 -- is gone with its tests. The two demos on
  the runner exit 1 with that line when piped, and `demos.test.ts` lists them beside
  `04-prompts.js`, which is the same rule for a prompt.
- **`detect` is on by default here and nowhere else.** The rule against probing is a
  CLI paying a round trip to print one line; an app is the long-lived interactive
  program that rule was never about, and the first frame does not wait for the
  answer. **It is not asked of an app already going.** `exit()` from the body, or
  from an effect or an `onMount` of the first frame -- which `render()` also runs --
  leaves the teardown a microtask away, and the renderer's own guard against
  probing a renderer that has gone reads `disposed`, which is not set yet. The probe
  writes XTVERSION and DA1 the moment it is asked, so the terminal answered onto a
  stdin the router stopped reading a microtask later, and the reply landed in the
  shell. A quit while a probe of an app that stayed up is still in flight -- a
  window as long as the terminal takes to answer, a few milliseconds -- is the same
  reply arriving late, and is left: the queries are already written,
  and nothing short of holding the teardown for the deadline would take them back.
- **An app says it has finished loading with `ready()`, and `whenReady` is what a
  caller waits on, because nothing outside an app can tell (SIG-847).** The
  cloud-shell recording waited a fixed 250 real milliseconds for its command tree,
  a bound, and one run in about 150 came out different under load. `App.ready()`
  is the method and `App.whenReady` the promise, the shape `exit()` and `exited`
  already have, on the one handle that `useApp()` and `runApp()` both give: a
  second hook would be a second context for a field of the first, which is the
  entry below's reason. **Opt-in, and the framework waits on nothing.** An app that
  never calls it leaves `whenReady` pending while it runs -- a timer standing in
  for the call would be `bootMs` again, a bound where the app can give a
  guarantee -- so only a caller that asked `whenReady` is waiting, and one that
  cannot be sure the app calls it races its own deadline, as the recorder does.
  **It resolves a boolean and never rejects.** `true` for the call and `false` for
  an app that went without making it, through every road `exited` settles by --
  `exit()`, the quit key, stdin ending, a failed frame, a throw from the body and a
  refusal to start -- because those all go through the one `settle()`, which says
  `false` first, so a route added later cannot forget it. Resolved rather than
  rejected for `exited`'s reason (what awaits it is a script, and an unhandled
  rejection over a terminal just given back is the wrong default) and with a value
  rather than `void` because the waiter needs to tell "loaded" from "gone": a
  recorder that went on to record an app that exited before loading would write a
  file of nothing. A promise settles once, so the second call and a call after the
  app has gone are no-ops by construction and a `ready()` that arrives after the
  `false` cannot turn it into a `true`; one that lands between `exit()` and the
  microtask that tears down is a `true`, the app having said it before it was gone.
  Covered by `ready() and whenReady` in `test/renderer/app.test.ts`.
- **One hook, `useApp()`, and it throws outside an app.** `useInput()` would be a
  second context for a field of the first. Throwing rather than answering
  `undefined` is because a hook every caller has to guard is a hook nobody guards;
  a component that works with or without an app reads `useContext(AppContext)`.
- **`app.cascade` and `app.setTheme()` (SIG-307).** The runner builds the cascade
  before the component runs, so `app.cascade` -- also through `useApp()` -- is there
  in the body, unlike `view`; it is the one passed as `cascade` where there is one.
  Changing it restyles the app on its own. `setTheme(theme)` takes a `Stylesheet`,
  source text or `undefined`, replaces the theme sheet the runner put in the
  cascade in place (adding one where there was none, removing it for `undefined`),
  and throws before swapping if the source does not parse. It **throws where the
  app was given its own `cascade`**, saying to use `cascade.replace()`, because the
  runner cannot know which sheet of a cascade it did not build is the theme. A
  refused app has neither, and both throw naming the refusal as `view` does --
  before the `cascade` option is looked at, because a refused app has no cascade
  whatever it was given. The
  theme sheet is parsed in `runApp()` and handed to `themedCascade()` as a sheet,
  because a cascade finds a sheet by identity and the one `themedCascade()` parsed
  for itself would not be findable. `src/theme`'s "Switching a theme at runtime"
  has the semantics, including that a sheet not at origin `theme` is refused; the
  system monitor's `t` is `app.setTheme()` and no longer
  scopes its themes under a class on the host.
- **Resize is not something the runner owns.** The renderer re-matches and re-lays
  out on a resize already, and the full-screen backend follows the screen by
  itself, so there is nothing to wire.
- **The debug overlay is one line on top rather than an option.**
  `enableDebugOverlay(app.view, { input: app.input, log: app.logs })`. An option would put the
  overlay's scroll box and log ring on every app's graph for an instrument most
  never open, or make the option an `await import()` whose handle arrives late.
- **The console is captured while the app runs, and replayed only when the app
  fails (SIG-310).** A `console.log()` from the app or a library it calls wrote
  straight into the alternate screen, and the next frame's diff does not know
  those cells changed, so the line stayed as garbage until something repainted
  over it. `runApp()` now calls `captureConsole()` into a ring it owns, 1,000
  lines, before the component's body runs, and exposes it as `app.logs` (on
  `useApp()` too). Nothing reaches the screen while the app runs. `console:
  false` turns it off; so does a capture the app installed itself before
  `runApp()`, which the module-level latch refuses -- the runner **leaves that
  one alone** and `app.logs` is `undefined`, because the patch is global and one
  of the two has to own it. Nothing is patched for a refusal either: an app that
  never draws has nothing to protect.

  _Full screen replays on failure and discards on success._ A failure writes the
  ring to the main screen once it is back: in order, `log`, `info`, `debug`, `dir`
  and `dirxml` to stdout and `warn` and `error` to stderr, as `console` would have
  printed them, with **no level prefix** and before the error report. If the ring
  dropped lines, a stderr note first says how many
  (`5 earlier console lines were dropped (the last 1000 follow)`). **Code `0`
  discards the ring** -- the lines were the app's own scrollback and nothing needs
  explaining. **So does 130, and that was a decision revised in review.** It first
  replayed, on the reading that 130 is what a shell reports for a program somebody
  had to interrupt. The user's decision is the other one: Ctrl-C is the habitual
  way out of a healthy interactive app, so replaying on it would put an app's
  chatter on the screen every time it was quit, and an app that has hung never
  reaches its quit binding in the first place, so 130 is not the code a hang
  produces. Every other non-zero code replays, 129 (the terminal hung up) included,
  to a screen that may not be there. An app's own `exit(130)` is the same number
  and discards too. What counts is the code `exited` settles with, read in
  `finish()` after a failure has been given its say (`replayable()`).

  _What "a crash" covers._ A throw from the component's body (the catch in
  `runApp()`), a failed frame, and **the process ending under a running app**: an
  uncaught throw, an unhandled rejection, a `process.exit(n)`. The last is one
  `exit` listener on the real `process`, attached with the capture and removed by
  `finish()` and the body-throw path, which calls `terminal.restore()` (idempotent,
  so the screen is back whichever handler ran first), puts the console back and
  replays by the process's own exit code. Putting the console back is the part that
  was a defect and not a gap: an `exit` handler of the app's own that logged wrote
  into a ring nobody would read. It is a listener of the runner's rather than a hook
  on `Terminal` because the terminal's restore path is shared by every caller and
  runs on `restore()` called by `fail()` in the middle of a failure, where a replay
  would be early. **A signal is not covered, and the docs say so:** the terminal
  restores on `SIGTERM`, `SIGHUP` and `SIGINT` and re-raises, and the process dies
  by the signal without an `exit` event, so there is no point at which to replay;
  adding a signal listener of the runner's own would change whether the signal
  still kills the process, which is the terminal's entry to settle. The test is a
  spawned child over the built runner, for the reason the TypeScript routes are.

  _Three edges of the `exit` handler, found by the second review round._ **It is
  prepended** (`process.prependListener`), because listeners run in registration
  order and a handler the app registered before `runApp()` would otherwise log
  into the ring this is about to discard, or have its line replayed as ring
  content. **It writes synchronously**, through the stream's file descriptor
  (`writeAll()`, `EAGAIN` retried for up to five seconds, any other error ending the
  write quietly): an `exit` handler runs with no event loop to finish a write that
  could not complete at once, so a replay into a pipe whose reader was behind was
  cut off at exactly the pipe's 65,536 bytes. The terminal has no synchronous write
  of its own to reuse -- its exit restore is a few bytes through `stream.write()` --
  so this is the only one; a stream with no descriptor (a test terminal's) is
  written the ordinary way. The test uses a shell pipe and not a spawned child's
  `stdio: 'pipe'`, which is a socket pair and delivered the whole replay with the
  loss still in place. **And it writes `early`** after the reports, the order the
  body-throw path uses. The probe that was reported for this one (`mount A broke`
  lost beside a `process.exit()` in a second `onMount`) does not reach it: mount
  errors are collected and reported after the whole batch has run, so that report
  was never made. What does reach `early` is a line an inline app logged while
  building, which is what the test pins.

  _The lines go ahead of the error report, which took three moves._ A failed frame
  is reported by `fail()` after it has stopped the backend, and that happens
  **before** the teardown microtask `finish()` runs on. The first answer settled the
  failure inside an `onDispose()` handler, which does run inside `fail()` before
  the backend stops -- and review found what that costs: the dispose handlers run
  **before** `disposeOwner()` runs the cleanups, so the ring was written before a
  cleanup that logged, then `fail()` reported, then `finish()` wrote that tail
  after the report. The second answer is the one that holds: with the default
  reporter the report is **held in `reports`** like every other, so `fail()` stores
  it, and `finish()` writes the lines, the cleanups' among them, and then the
  report. The `onDispose()` settle survives for a custom `onError` only, because
  such a handler writes wherever it likes the moment it is called and the only way
  to put the lines ahead of it is to write them first; a cleanup that logs during
  that teardown lands in the tail after it, which is the best a handler the runner
  cannot hold allows. A first frame that failed inside `render()` has already gone
  when the handler is registered, and its report is held by then, so the lines go
  first there too. Every other route (`exit(n)`, stdin ending) settles in
  `finish()`, once the screen is back and the writes can go straight out. And
  **reports made while the app is up wait in the runner** rather than in the
  backend's held buffer: a report held there is older than the lines the ring
  replays, so the mount error that was thrown early would have printed _above_ the
  lines logged after it. A clean exit writes them with no lines.

  _What a custom `onError` logs through `console` is a report, not a log line._
  The capture took it into the ring, which a clean exit discards -- an
  `onError: (e) => console.error(...)` and an `onMount` that threw made the error
  vanish on `exit(0)` -- and a handler called while the app was up would have been
  writing into a ring rather than the screen. A counter around the custom call
  (`reporting`) makes the ring's `onPush` treat a line pushed inside it as a report:
  held with the others, written after the replay on **any** code, and remembered in
  `diverted` so a failed exit does not replay it a second time. It stays in the
  ring, so `app.logs` and the overlay still show it. It never reaches the alternate
  screen: nothing the handler logs does.

  _The console goes back after the teardown, not before._ A cleanup that logs
  while the tree unmounts is captured like everything else, and a second pass of
  the replay writes that tail (only the entries past the last written one, with no
  second note). It is put back on every way out: `finish()`, a body that throws,
  and the refusal never takes it.

  _What goes past the backend is ended here (SIG-1506)._ A backend ends its lines
  with CRLF on a screen, and the replay and the reports are written after it has
  gone, so `direct()` and `flush()` ask `crlfFor()` of the stream each line goes
  to: a bare `\n` there staircased on a screen with no line discipline to add the
  return, and a redirected stream keeps its bytes.

  _Inline writes each line as it arrives and holds nothing._ "Inline" is
  `fullscreen: false`, whatever backend was injected, because it is the option
  that says there is an "above". Each entry goes through `backend.write()` --
  clear the region, write above it, repaint -- to stderr for `warn` and `error`.
  The ring is still kept, so `app.logs` is there and the overlay can show it; it
  is the ring's `onPush` that does the echo, a hook added to `createLogRing()`
  for this because a wrapper around `push()` would have to split a write into
  lines the way the ring does and say it twice -- and the same hook is how a custom
  `onError`'s output is told from the app's. A line logged during the first
  frame, before the backend is returned, waits in the same queue the early
  reports do. Nothing is replayed on failure: it is all out already.

  _The ring and the patch moved to `src/components/console-capture.ts`._
  `debug-overlay.ts` is a scroll box, a pane and a stats line, and the recorded
  reason the overlay is not an option on `runApp()` is that an app which never
  opens it must not carry it -- which the runner now needs the ring and the patch
  of. So those two live in a module that imports nothing of the renderer, the
  element tree or the sheet, and the overlay re-exports them: the surface of
  `@ttylabs/sigil/components` is unchanged. The cost to `app.mjs` was one 1,351 B
  chunk (the whole graph reads 209,538 B over 29 modules as of this change), and
  `dist.test.ts` pins that the pane's strings stay off it. Overlay and runner are
  paired by the app, as the overlay's entry records: `log: app.logs`.

  _Out of scope, and said so in the README._ A bare `process.stdout.write()` and a
  child process's stderr are not the console and still write into the screen.
  `trace` is not patched and is captured anyway, which this entry first had wrong:
  Node builds the stack and hands it to `this.error()`, so it arrives as `error`
  lines, one per frame; `table`, `group`, `time`, `count` and `assert` end in `log`
  or `warn` the same way. `dir()` and `dirxml()` are the two that do not, and
  wrote into the alternate screen past the patch -- found by review, which put
  `process.stdout.write` under a spy and called each method. They are patched now,
  as `log`, with `inspect()` and `customInspect: false` and the caller's options
  the way Node does it, without the colour its stream would have chosen.
  **Overlapping apps:** the capture is one global latch, so an app that starts
  while another holds it gets `logs === undefined`, is not captured, and once the
  first exits its lines reach its own screen. That is the rule for a capture the
  app installed itself, applied to the second runner, and not an error. A live log file to
  `tail -f` from another terminal is a follow-up.

  _Sabotage, fourteen by hand over `app-console.test.ts`:_ the console not put
  back, replaying on a clean exit, no settle in the `onDispose()` handler, reports
  not held, everything to stdout, no dropped note, no inline echo, `console:
  false` ignored, no `written` cursor, no replay on a body that throws, a 500-line
  ring, 130 treated as clean, and inline replaying. Thirteen were caught; the
  fourteenth, a separate `settleFailure()` for the first-frame case, changed no
  answer and was deleted.

  _Sabotage, round two, nine over the review's fixes:_ the `onDispose()` settle for
  the default reporter again, the divert off, the diverted lines replayed twice,
  `dir`/`dirxml` unpatched, `dir` not through `inspect()`, 130 replayed, no `exit`
  listener, the `exit` handler not putting the console back, and the `exit` handler
  replaying on any code. All nine were caught.

  _Sabotage, round three, four over the exit-path fixes:_ no `early` flush,
  `on` instead of `prependListener`, the write through `stream.write()` again, and
  `writeAll()` giving up on `EAGAIN`. All four were caught.

- **Sabotage, in two passes.** The first was twenty-three, with nine survivors: six
  were made to fail by a new test -- the router left listening (twice: on exit and
  on a body that throws), `restore()` dropped, a synchronous `exit()`, an error
  written straight to the terminal while mounted, and `paste: false` ignored -- and
  two were deleted: a `view.frame()` after a non-interactive `render()`, which had
  already painted, and a `running` guard on a probe's rejection, which a stopped
  router cannot produce. The second, after the exit codes and the refusal, was
  thirty-four: fifteen new and nineteen of the first re-run against the new code.
  Thirty-two were caught. One survivor was dead code and is gone -- a `!exiting`
  clause on the failure flag, which `exit()`'s own guard already made irrelevant --
  and the other is the teardown order, declared above. The third, for the first
  review round's four defects, was seven, every one caught: settling the latched
  code over a failure, dropping the unmount guard on the failure flag, the body
  throw left unsettled or settled with the latched code, the canvas built before
  the cascade, and the stdin error dropped or written straight to the terminal.
  Two lines that survived were deleted as unreachable: flagging a stdin error as the
  failure, and resetting the unmount guard after the one teardown there is. **The
  first was wrong to delete**, and the second review round found it: the reasoning
  was that the flag only mattered with an `exit()` latched and its teardown not yet
  run, a microtask an event cannot get in front of. An event emitted synchronously
  in the same turn as the `exit()` does get in front of it -- and one that cannot,
  `destroy(err)`'s `nextTick`, was not harmless but uncaught. A sabotage that
  survives is evidence that no test reaches the line, which is a claim about the
  tests before it is one about the code; the flag is back, with both orderings
  pinned. Stopping a runner-built backend
  in the body-throw path, on top of the reordering, was considered and left out
  for the same reason: reading `render()` from its first line to its `try` around
  the component found nothing that throws once the canvas is built. The fourth, for
  the second round's three, was eight, with one survivor: the router's guard also
  taking itself off on `'close'`, which nothing reaches because a guard is only left
  for an error not yet heard, and that error is emitted exactly once -- so it is
  gone. Caught: the stdin error not flagged, the router not delivering the pending
  error, no guard (an uncaught exception, as well as two failures), the router
  delivering an error it already heard, `failed` reading true after any dispose,
  `finish()` ignoring `view.failed`, and a probe for an app already going. **That
  pass missed the routers that come after**, and the third review round found it:
  every test of the guard used the one router that had been listening, so nothing
  asked what a later router over the same stream did with the `errored` left on
  it. The fifth, for the third round's three, was six, every one caught: claiming
  an error the stream carried at attach, a guard per router, `onEnd()` dispatch
  without a `try`, dispatch that swallowed instead of rethrowing, `finish()` steps
  not isolated, and `finish()` dropping what a step threw. One line was deleted
  before the pass rather than by it: taking a stream back out of the guarded set,
  which a stream destroyed once can never need. The sixth, for the fourth round's
  two -- an app started between a stdin `destroy(err)` and its emit crashed on the
  way out, and a different `'error'` spent the guard -- was eight, every one caught,
  under "A router stopped over a failed stream" in `src/input`; the attach tick
  survived the first run of it and is pinned by a test of its own.
- **A `colorLevel` the app names is final, and a `detect()` reply never raises it
  (SIG-508).** `runApp({ colorLevel: 1 })` drew the first frame at 16 colors and
  then at truecolor once the terminal answered the probe, so an app that asked for
  16 got more -- and the treemap demo's `1` argument only held because it also
  passed `detect: false`, which was the only way to stop the reply raising it
  and also turned the whole probe off, a `detect: { background: true }` with it. The renderer's own comment on `refined` had argued the other way for a
  reason that is true of `mountLive()` and not of this: every built-in passes
  `opts.colorLevel ?? ansi.level`, the environment's own guess in the caller's
  clothes, so a named level there has to stay refinable. Nothing fills in
  `runApp()`'s on anyone's behalf -- only the app sets it, which is the reason
  `colorScheme` is already not overruled by a reply. So the bit is the caller's to
  say: `RenderOptions.pinColorLevel`, which `runApp()` sets exactly when
  `opts.colorLevel` is named and `mountLive()` never sets. **Which callers' levels
  are final: `runApp()`'s, when named; nobody else's.** A pinned level still sends the probe, so whatever
  `detect` asks for is learned -- the background with `detect: { background: true }`,
  which is off by default, as it was -- and the version reply is read; only the raise is withheld, and `refined.colorLevel` is simply
  never recorded, which is what leaves the chain in `readMedia()` on
  `opts.colorLevel`. `Capabilities.colorLevel` from `app.view.detect()` still reports
  what the terminal said, and an app that passes the environment's own guess as its
  `colorLevel` has named one: omit it to be refined. An app that names no level is refined exactly as before, and
  raise-only protecting a level of zero is untouched. Chosen over
  `detect: { level: false }` because that makes every app that wants both a level
  and a background say so twice, and over making a named level final everywhere
  because that would stop `mountLive()` from ever being refined. Pinned by
  `a colorLevel the app named` in `test/renderer/app.test.ts` and, for the
  renderer's half, `should not raise a level the caller pinned` in
  `test/renderer/renderer.test.ts`; reverting the one line in `runApp()` fails the
  first.
- **Not done:** an `App` handle to a router the caller built, since the host is
  what makes the router exist at build time. Capturing `console.log()` while the
  app owns the screen was on this list until SIG-310 -- see the entry above.
- **A styled crash report does not stall `runApp()`; a failed assertion over it
  stalled vitest (SIG-868).** `app.test.ts` stalled under `FORCE_COLOR=1` with SIG-822's
  `beforeEach` stubs removed, burning one core with every timeout silent, and what
  it looked like was a write that never drains. It was not one. Measured:
  `renderError()` over a 200,000-newline message takes a few milliseconds at 20,000
  newlines and tens at 200,000, and the whole app 250 to 560 ms at 200,000, with 3.2 MB
  written to the test terminal in 200,001 styled lines -- `FORCE_COLOR` outranks the
  TTY check, so color is on, and `styledStack()` styles each line of the message
  separately. The stall was in the
  file's one test that asserted the _plain_ form (SIG-342's), as
  `expect(term.output).toContain(...)`: styled, the expectation cannot match, the
  assertion fails, and vitest builds a line diff of two 200,000-line strings, which
  is roughly quadratic (3 s at 16,000 newlines, 20 s at 64,000, about 3 minutes at
  200,000) and runs synchronously after the test function has already thrown, so
  `testTimeout` has nothing to fire on and an outer `timeout 100` kills it first --
  it reads as a hang and is a very slow failure. The
  other 124 tests pass under `FORCE_COLOR=1` without the stubs. Nothing in
  `src/` changed. The `beforeEach` stays, because it is what makes the plain
  expectations true wherever the suite runs; what changed is that the test now says
  `output.includes(...)` `toBe(true)`, so the same failure is `false` in
  milliseconds, and a sibling states the styled form on purpose. The rule for a test
  of anything that produces a large output is that it asserts a boolean, a count or
  a length, rather than comparing the output with `toBe()`/`toEqual()`/`toContain()`
  against another large value: the expensive case is both sides large and differing
  on most lines (4.9 s for `toBe` and `toContain` at 32,000 lines, 6.8 s for `toEqual`
  over 32,000 elements), and a short needle in a large haystack is cheap. The large
  `toBe()` comparisons that remain differ near their end if they regress, and fail
  fast.

### A full-screen performance budget (SIG-290)

Nothing measured a full-screen app that changes on every frame, which is what btop
is: `benchmark-paint-cull.mjs` and `benchmark-virtual-list.mjs` each measure one
layer, and `FrameStats` describes a frame without saying whether it was a good
one. The workload is `examples/system-monitor/stress/`, the ceilings are
`examples/system-monitor/test/stress.test.js`, and the runs, the profiles and the
Ink and OpenTUI comparison are in
[docs/history/a-full-screen-performance-budget.md](../../../../docs/history/a-full-screen-performance-budget.md).
Run it with `pnpm build && node examples/system-monitor/stress/benchmark.js`.

- **The workload is the monitor's screen built from the shipped components, fed by
  a machine that does not exist.** 200 by 60. A `DataTable` of 1,000 processes
  sorted by CPU, where every row is a new object on every reading and two
  processes exit and two start, so the table re-sorts and re-keys on every frame.
  The four live charts each take a sample a frame: a `Sparkline` fourteen rows
  tall, a two-series `LineChart`, a vertical `BarChart` of sixteen cores, and a
  `Gauge`. The machine is seeded, so a run is the same run every time.

  It lives beside the system monitor rather than in `packages/sigil/scripts/`, for
  three reasons. It imports `@ttylabs/sigil` by name, so it measures `dist/`, the
  way the other benchmarks do on purpose, and the suite runs the same module with
  no second copy. Its machine is shaped as the sampler's `Snapshot`, so the same
  readings feed the monitor's own `App` through `SystemContext`, the seam the
  monitor's tests already replace. That puts the monitor and the screen built from
  the components side by side on one input. And it reuses the monitor's `formatBytes()`
  rather than writing a second one.

- **"At 30 and at 60" is the renderer's own clock, and the frame's cost is measured
  without it.** `measurePaced()` runs the app with `frameMs` at the rate and feeds a
  reading at the same rate, which answers whether the loop keeps up -- after a
  warm-up that fills the charts' history, which a figure of bytes needs (SIG-1256).
  `measureFrames()` steps and paints frame after frame with nothing in between,
  which gives the frame's own time, bytes and allocation. That number does not
  move with the rate: a frame at 60 does the same work as one at 30, and only the
  room around it differs. The output goes to a terminal that adds up the bytes and
  drops them. A test terminal would parse every byte into its screen model inside
  the frame that wrote it, and the parse would be timed as the frame's.

- **The figures, as of SIG-907 (re-measured at `8c260977`).** Taken on node
  26.10.0 on an Apple M5 Pro (18 cores, macOS), with a load average of 34 to 74
  from other agents' builds and suites running beside it. So these are a busy
  machine's figures: six runs, and the spread is given. The table that stood
  here was SIG-290's and described a frame that is gone. That frame restyled
  about 900 elements and allocated 21.4 MiB, and SIG-378, SIG-379, SIG-381,
  SIG-392 and SIG-454 each took some of it away, each recorded beside its own
  change.

  | stress, as of SIG-907 | figure                                                                  |
  | --------------------- | ----------------------------------------------------------------------- |
  | frame, p50            | 2.97 to 3.30 ms                                                         |
  | frame, p99            | 3.98 to 4.92 ms                                                         |
  | bytes a frame         | 3.9 KiB at p50 and 4.3 KiB at most; 16.3 KiB for the mount              |
  | allocated a frame     | 8.6 MiB (9.01 to 9.10 MB); the GC is 4 to 5% of the frames' time        |
  | tree                  | 1,047 to 1,071 elements; a frame resolves 13 to 51 and changes 11 to 59 |
  | style table           | 7 styles after the mount, 7 after 331 readings, no sweep                |
  | paced at 30           | 29.0 to 29.2 frames a second, event loop 12 to 19% busy                 |
  | paced at 60           | 57.8 to 58.4 frames a second, event loop 22 to 29% busy                 |

  **The tree row is a distribution and not one number.** `benchmark.js` prints the
  last frame's `FrameStats`, which is 13 resolved and 17 changed and is not typical.
  Over the 300 measured frames, which are the same on every run because the machine is
  seeded, resolved is 13 at the least, 35 at p50, 43 at p90 and 51 at most, and
  changed is 11, 30, 37 and 59. That is about 3% of the tree restyled in a frame,
  where SIG-290's was 88%. SIG-454's entry quotes 18 to 28 and 11 to 23 for the same
  quantities, which was not reproduced here (the first 60 frames alone span 14 to 51),
  so those two ranges are not used.

  **SIG-454 printed 8.0 MiB and 7.9, and the frame was 8.6 at `8c260977` because of
  SIG-900.** The p50 of
  `total_allocated_bytes` over 300 frames, two runs of each, was 8.25 to 8.28 MB at
  `e0cbbd5b` (SIG-454's merge), 9.02 to 9.05 at `e25baa74` (SIG-900's, the next
  commit), and 8.99 to 9.08 at the two after it, so nothing since has moved it. That
  is about 0.8 MB a frame, 9 to 10%, and it came with a layout change. This entry
  does not explain it, and it is a ticket for the layout side.

  The frame was about a fifth of the 16.7 ms budget at 60 frames a second, and paced p99
  ran 5.0 to 8.9 ms with the loop 22 to 29% busy. Both rates painted within a frame or
  two a second of the readings that arrived, and what fell short of 30 and 60 is
  `setInterval` drifting. SIG-290's run
  had a p50 of 9.56 to 10.31 ms, a p99 of 13.62 to 16.27, and the loop 60 to 68% busy at
  60, with a paced p99 of 23.67 ms once in four runs. The margin it described for a
  slower machine is wider than it was.

  The monitor as written, stand-ins and all, on the same machine (it draws with the
  shipped components since SIG-383, and the figures for both are in
  `examples/AGENTS.md`): 2.49 to 2.63 ms
  at p50, 3.55 to 3.78 ms at p99, 6.0 KiB a frame, 6.4 to 6.5 MiB allocated, and 251
  elements with 92 changed and 112 restyled in the last frame, and 112 resolved on every
  one of 300 frames, 45% of its tree where `stress` is 3%. It was four fifths of the
  stress frame at `8c260977` where it had been a third, because the stress frame fell by
  more than the monitor did.

- **The suite holds counts, about twice over, and no time.** Eight ceilings at
  about twice what was measured, the `dist.test.ts` rule:

  - the bytes of the mount, which paints all 12,000 cells;
  - the bytes of each frame, where a frame that repainted the screen is about
    17 KiB;
  - the cells painted each frame;
  - the elements, where a table that stopped windowing is about 11,600;
  - the elements a frame restyles (SIG-922), where a restyle that matched the whole
    tree again is about 900;
  - the style table's size, with no sweep;
  - the table's `format` calls each frame;
  - the elements the charts alone change in a frame (SIG-379), because beside the
    table they are a share of a count it dominates.

  The format count is the one that says a 1,000-row table costs what its window costs. It
  was 123 a frame, three formatted columns for 41 rows, and formatting every new
  row instead is about 3,100.

  Each is a count, and each is the same count everywhere. The machine is seeded,
  the glyphs are fixed with `ascii: false`, so a Windows runner that draws ASCII
  measures the same screen, and the colour level is fixed at 3. The counts were
  identical on node 24.18.0 and 26.10.0, and a test asserts that two runs write
  the same bytes, because a count that moved between runs would make its ceiling
  a guess.

  **The elements restyled have a ceiling on the whole screen now (SIG-922), and it is 100.** It had none because about 88% of the tree was restyled every frame, so twice
  that would have allowed a full re-match. That reason went with SIG-392: a frame
  resolves 13 to 51 of 1,056 elements (SIG-907), so twice the most is 100, about a tenth
  of the tree, and a frame that restyled it all again is about 900. The measurement is
  the most over 300 frames (after 30 to warm up) and not over the 60 the test runs, which
  reach 41, and not `benchmark.js`'s last frame, which is 13: a ceiling set from either
  would sit under frames the workload really draws. Nor is 51 the most there is: 2,500
  frames reach 55, and the test's own frames go down to 10, so "13 to 51" is the
  300-frame window's. The ceiling is twice 51 and holds with room over all of them. It is asserted on every frame, as `resolved` in
  `FrameStats`. Sabotaged by making the restyler walk the whole tree (`wanted` always
  `undefined` in `Restyler.update()`), which fails it at 1,043 a frame and the
  table's own ceiling at 656. Making the restyler non-incremental
  does not move the count: it changes where the walk goes and not what it restyles, so
  that is not a regression this ceiling can see. The table alone is held to 60
  (SIG-378). The ticket also called the test's element count of 1,059 stale against
  the tree's 1,056, and it is left at 1,059: the tree is 1,056 in the benchmark's last
  frame, 1,047 to 1,071 over its 300 measured frames (the table's row) and 1,043 to 1,059
  over the test's 60, so 1,059 is what the test measures. The table said 1,056, which is
  one frame of the range and not the range (SIG-927).

  **There is no time ceiling.** The suite runs its projects in parallel, CI runs on
  nine machines slower than this one, and the layout fuzzer already times out only
  under that load. A wall-clock ceiling loose enough to hold there would let a
  five-fold regression through, so it would not be a budget. The counts catch a
  change in kind, and the benchmark is for a change in degree.

  **Allocation is not in the suite either.** It is measured with V8's
  `total_allocated_bytes`, which node 26.10.0 reports and 24.18.0 does not, so the
  benchmark prints `n/a` there. Where it is reported, the figure is V8's and moves
  with the engine.

  The sabotage pass was six breaks, all caught. A canvas that always repaints
  everything failed the frame bytes. A table that formats every new row failed
  the format count. A window that holds every row failed the element count. A
  segment background that varies by length failed the style table and nothing
  else. A segment colour from a module counter failed the bytes and the
  repeatability test. An unseeded machine failed the repeatability test alone.

- **Ink and OpenTUI, in a throwaway project and in no manifest.** The same seeded
  machine and the same sort, at 200 by 60. Each draws the rows that fit, since
  neither has a windowed table, and the charts are sigil's own string charts set
  in a text node. The cpu chart there is the one-row `sparkline()`, against the
  stress workload's fourteen rows. Re-run for SIG-923 against the frame SIG-907
  measured: node 26.10.0 on the M5 Pro, sigil at `8d643bd7` (which is `8c260977`'s
  source, since SIG-907 changed no code), Ink 8.0.0 and `@opentui/core` 0.8.3 as
  SIG-290 ran them, the scripts as the history file prints them. Six rounds, each
  running all six in turn, on a machine other agents were building on: the load
  average was 8 at the start of the first round and 83 at the start of the fifth,
  and every time here is that machine's. So the times are ranges, and the figures to
  trust are the bytes and the allocation, which hardly moved between rounds.

  | renderer, version                       | frame p50        | bytes a frame | allocated        |
  | --------------------------------------- | ---------------- | ------------- | ---------------- |
  | sigil, stress workload                  | 3.02 to 7.34 ms  | 3.9 KiB       | 8.6 to 8.7 MiB   |
  | sigil, the monitor's stand-ins          | 2.62 to 5.31 ms  | 6.0 KiB       | 6.4 to 6.5 MiB   |
  | Ink 8.0.0, React 19.3.1                 | 7.22 to 27.46 ms | 15.6 KiB      | 15.2 to 15.4 MiB |
  | Ink 8.0.0, `incrementalRendering`       | 9.25 to 23.59 ms | 11.0 KiB      | 20.5 to 20.6 MiB |
  | OpenTUI `@opentui/core` 0.8.3, node FFI | 2.63 to 8.46 ms  | 16.0 KiB      | 5.6 MiB          |

  Paired within a round, which is the comparison a loaded machine permits, the stress
  frame was ahead of Ink in six rounds of six (Ink took 1.1 to 4.8 times as long, a
  median of about 2) and ahead of Ink's incremental mode in six of six. It was behind
  OpenTUI's test renderer in five of six, by 1.0 to 2.3 times (a median of 1.3 over
  all six), and ahead of it in round 2, where the load rose from 8 to 23 between the
  stress run and OpenTUI's. Against the CLI renderer, the one whose bytes are in the
  table, it was ahead in two rounds, 2 and 4. The
  monitor's stand-ins were level with OpenTUI, ahead in five rounds and behind in one.
  The times above are those rounds' spread and not a measurement of either framework's
  speed; the bytes were identical in every round and the allocation moved by at most
  0.2 MiB.

  **The comparison changed because its input did, and that is worth knowing before
  reading the allocation column.** Both scripts draw the charts with sigil's own
  string charts, so a change to `barChart()`, `lineChart()` and the rest moves Ink's
  and OpenTUI's figures with no change to either. They did: the four charts alone
  allocated 8.8 MiB a frame at `8ef43a29` (SIG-290's merge) and allocate 5.4 MiB now,
  and that is almost all of OpenTUI's 5.6 MiB, whose own part is about 0.2 by subtraction (0.3 to 0.4, measured, below). OpenTUI at
  SIG-290 allocated 9.0 MiB, and the same script over `8ef43a29`'s `dist/` reproduces
  exactly that, 9.0 MiB and 16,356 B, so the method repeats and the drop is the charts'.
  The CLI renderer's bytes moved from 16,356 to 16,376 for the same reason, the chart
  text.

  **SIG-290's 41.4 MiB for Ink was a dependency of Ink's, and not Ink or the charts
  (SIG-926).** The same script over the same `dist/` gave 18.5 MiB in SIG-923, with
  Ink's bytes exactly as they were, and the gap was the same 22.9 MiB in both of Ink's
  modes. Ink 8.0.0 and React 19.3.1 pin nothing below them: Ink asks for
  `@alcalzone/ansi-tokenize` as `^0.3.1`, and 0.3.2 was published on 2026-11-16, five days
  after SIG-290 merged ("avoid repeated style allocations and diffs within character
  runs"). `npm install --before=2026-11-10` gave the tree SIG-290 had and differed from a
  fresh one in that package alone, and installing 0.3.1 beside a fresh Ink reproduces
  SIG-290 to the digit: over `8ef43a29`'s `dist/` Ink is 41.3 to 41.4 MiB and
  incremental 46.6 to 46.7, where 0.3.2 gives 18.5 and 23.8 to 23.9. Over today's `dist/`
  it is 38.0 against 15.1 to 15.2, and 43.2 against 20.4, so the tokenizer is 22.8 MiB a
  frame in each. SIG-290's Ink figures were right for the Ink it had; a re-run today
  is on 0.3.2, so the install line takes `@alcalzone/ansi-tokenize@0.3.2` beside the
  other three to hold it. React's development build, which `NODE_ENV` unset selects, was
  the other lead, and it is 1.5 to 1.6 MiB (13.6 against 15.2) and not 22.9. The scripts
  never switched it off, in SIG-290 or since, so it is in both.

  **Pinning the charts leaves the frameworks, and it moves the conclusion (SIG-927).**
  The scripts now draw each frame's four charts once, before anything is timed, from
  a machine of their own, and the frame writes those strings in; nothing a build of
  sigil's charts does is in a frame, and the strings are the same text. Run over
  `8ef43a29`'s `dist/` and over the current one, Ink is 10.0 MiB and OpenTUI 0.3 to
  0.4 both times, with the charts drawn live or read back from a file written once, so
  a re-run compares the frameworks and not sigil's charts. Two sets of three rounds with the
  unpinned scripts in each (the first on a quiet machine at load 5, the second with
  the load falling from 56), the stress frame at 3.21 to 3.36 ms and 8.7 to 8.8 MiB beside
  them in five of the six, and 6.54 in the one that started at load 56:

  | frame p50 and allocation    | charts drawn in the frame          | charts pinned                     |
  | --------------------------- | ---------------------------------- | --------------------------------- |
  | Ink                         | 7.38 to 9.04 ms, 15.1 to 15.2 MiB  | 5.07 to 6.01 ms, 10.0 MiB         |
  | Ink, `incrementalRendering` | 9.41 to 10.10 ms, 20.4 to 20.5 MiB | 7.20 to 7.92 ms, 15.2 to 15.3 MiB |
  | OpenTUI, test renderer      | 2.76 to 3.10 ms, 5.5 to 5.6 MiB    | 0.72 to 0.74 ms, 0.3 to 0.4 MiB   |
  | OpenTUI, CLI renderer       | 2.69 to 2.99 ms, 5.5 to 5.6 MiB    | 1.83 to 1.86 ms, 0.3 to 0.4 MiB   |

  The bytes did not move, 15,955, 11,265 and 16,376. So the charts were about 5.2 of
  OpenTUI's 5.5 to 5.6 MiB, nine tenths, and 2.0 to 2.3 of its test renderer's 2.8 to 3.0
  ms; for Ink they were 5.2 MiB and 2.3 to 2.5 ms. What that does to SIG-923's conclusion is
  the part worth reading twice. Paired within a round, the stress frame is 1.5 to 1.8
  times faster than Ink, where it was 2.2 to 2.8 times with the charts in Ink's frame (SIG-923's
  median was about 2), and allocates 87% of what Ink's does where it was 57%; but against OpenTUI's test renderer it is **4.3 to 4.7 times slower** where
  SIG-923 had it about 1.3 times, and against the CLI renderer about 1.8 times. The
  charts were hiding OpenTUI's frame, which is a pool of text renderables rewritten in
  place and a frame whose own cost is 0.7 ms. This is still not a like-for-like frame:
  sigil's draws the charts as live elements, with a windowed table of a thousand rows
  behind it, and OpenTUI's is handed the strings. The unpinned figures are what an app
  sees when it uses sigil's string charts in either framework, and the pinned ones are
  what each framework costs; neither is the other's.

  So sigil's components are faster than Ink's frame in every paired round (about twice
  as fast at the median, where SIG-290 had them about 20% ahead, and 1.5 to 1.8 times
  with the charts pinned), write about a quarter of its bytes, and allocate a little
  over half as much with the charts in Ink's frame and 87% of it without them. Against
  OpenTUI they were 1.0 to 1.2 times its test renderer's frame with the charts in it
  (SIG-923's six rounds had a median of 1.3), and are not with them out.
  Two things moved the time ratios, and one is not the frameworks': the stress frame
  fell from 9.75 to 10.31 ms to 3.0 to 7.3 on a busier machine, and Ink's and OpenTUI's
  frames fell too, from 12.53 to 12.95 ms and 5.30 to 5.43 to 7.2 and 2.7 at the
  fastest, which was probably because both build their charts with sigil's string
  charts. That is what the pinned run measured: the charts are not in the frame, and
  the allocation says so too. OpenTUI's rows are a pool rewritten in
  place, the shape of the monitor's stand-ins, and the stand-ins, on their own screen,
  were level with it unpinned and are 3.5 to 3.7 times its test renderer's frame
  pinned. What separates the components from the stand-ins is building
  elements, not painting them, and SIG-378 and SIG-379 are filed against exactly that.
  sigil writes the fewest bytes of the four, which is the cost this file's frame
  pacing was written to keep down.

  **The install is a lockfile and the frames are alike (SIG-932, SIG-933).** The scripts and
  the install were files, in `docs/ink-opentui/`, which was not a workspace member and was
  copied out and installed there with `npm ci`; the Ink half is `benchmarks/suites/tui/`
  now (SIG-1280), installed in place by `benchmarks/`'s own `pnpm-lock.yaml`, and the OpenTUI
  half was dropped, because its renderer is native. See "The TUI suite" in
  `benchmarks/AGENTS.md`. The lockfile pinned the whole tree
  by hash, where the install line above pinned three packages and left Ink's dependencies
  to drift, as `@alcalzone/ansi-tokenize` did. It is a lockfile rather than
  `npm install --before=<date>` because a date resolves from the registry's publish times
  on the day and a lockfile names each tarball by its hash. A fresh install today gives the
  tree SIG-927 ran on (tokenizer 0.3.2), which is not SIG-290's (0.3.1). The frame is alike
  from both sides. sigil is handed the strings Ink and OpenTUI are handed
  (`createStress({ strings })`, four text panels with no padding), because they have no chart
  to give a live frame of their own; and Ink and OpenTUI sort a thousand rows in the frame
  (`sortRows()`), because sigil's `DataTable` does and theirs had been sorted by the feed
  outside the timer. The three screens were printed and compared: the first rows are the
  same ids, in the same order, and the chart panels are the same text. Two defects the
  comparison had were found that way and are fixed: sigil's strings wrapped in a padded
  `Panel`, and Ink laid out 41 rows in a panel with room for 40 and lost one from the middle.
  Not alike, and not meant to be: sigil's table is a component (a sort indicator, a
  selection column and a scrollbar), where the others write rows by hand because neither
  ships one; Ink's strings are coloured and sigil's bytes are not comparable; and each
  framework's frame ends where it ends.

  Twenty-two rounds in four sets, the load average at the start of each between 6 and 83, so
  the times are ranges and the allocation and the bytes are the figures to trust. Paired
  within a round, over the twenty rounds that leave out the two where sigil's own frame
  tripled:

  | with the same work in the frame | frame p50                             | allocated        | bytes a frame |
  | ------------------------------- | ------------------------------------- | ---------------- | ------------- |
  | sigil, the strings              | 2.5 to 4.7 ms (2.5 to 3.1 when quiet) | 6.2 to 6.3 MiB   | 3.5 KiB       |
  | Ink, development build          | 1.9 to 2.7 times sigil's, median 2.2  | 10.0 to 10.1 MiB | 15,955 B      |
  | Ink, production build           | about 1.4 times sigil's (set D)       | 8.4 to 8.5 MiB   | 15,955 B      |
  | Ink, development, incremental   | 2.4 to 5.1 times sigil's, median 3.0  | 15.3 to 15.4 MiB | 11,266 B      |
  | Ink, production, incremental    | about 2.1 times sigil's (set D)       | 13.7 MiB         | 11,266 B      |
  | OpenTUI, test renderer          | 1.0 to 4.4 times faster, median 2.8   | 0.4 to 0.5 MiB   | (no output)   |
  | OpenTUI, CLI renderer           | 1.0 to 3.7 times faster, median 1.9   | 0.4 to 0.6 MiB   | 16,376 B      |

  **Ink's React is the development build whenever `NODE_ENV` is unset, which every figure
  here and since SIG-290 has been, and it is the one input the lockfile does not pin.** It is
  about a third of Ink's frame (5.4 to 6.3 ms against 3.5 to 4.4 on the same readings, and
  10.0 MiB against 8.5), so `run.sh` clears it for the runs that have always been quoted and
  runs Ink again with `production`, and a comparison that says what sigil costs against Ink as
  an app would run it says 1.4 times and not 2.2. The OpenTUI rows are wide because its frame
  is a millisecond and a neighbour moves it, and its CLI renderer's p50 comes in two sizes
  from run to run (about 1.0 to 1.4 ms and 1.7 to 2.2). The allocation column is V8's heap
  only: what OpenTUI's native side allocates is not in it, and reading the counter costs
  about 0.1 MiB, a quarter of OpenTUI's figure, so the gap below is understated.

  So **when the work is the same, sigil's frame is about 2.2 times faster than Ink's
  development build and 1.4 times faster than its production one (3.0 and 2.1 for
  incremental), about 2.8 times slower than OpenTUI's test renderer and about 1.9 times
  slower than its CLI renderer**, allocates 62 to 74% of Ink's and twelve to sixteen times
  OpenTUI's, and writes a fifth of the bytes. SIG-927's 4.3 to 4.7 times was about 1.3 of
  live charts, about 1.1 of a sort OpenTUI had not been paying for (0.11 ms of its 0.9), and
  about 3 of the frameworks and the machine's drift between days; so the claim in the
  paragraph above that sigil's components are faster than Ink's holds, and the one that they
  match OpenTUI does not, in either form. The live charts are 1.2 to 1.5 times the frame
  with the strings, 8.0 MiB against 6.2. Where the 6.2 goes is the open question: four text
  panels of changing strings are 1.2 ms and 2.2 to 2.3 MiB, and the table is 1.6 ms and 4.9
  to 5.3 MiB (the parts sum to more than the whole, which was not looked into), against
  OpenTUI's whole frame at 0.9 ms and 0.4 MiB. The rounds, the split and the checks are in
  the history file's last section.

- **What the measurement found.** One fix was small and clearly correct, so it
  was made. The rest are tickets.
  - **Every border cell was split by `Intl.Segmenter`.** `paintBorder()` paints
    an edge one cell at a time, and `graphemes()` sent each box-drawing character
    to the segmenter. A string of one code unit is one cluster now, without
    asking. That took 1.5 to 2 ms off the p50, about 16%, with the bytes
    unchanged. See "One code unit is one cluster" in `src/width`.
  - **A live `DataTable` rebuilt every row on screen on every update** (SIG-378),
    because a replaced item rebuilds its row. The table alone was 6.8 ms of the
    frame. Fixed, and not the way the ticket first read: see "The table's share"
    below.
  - **A live chart builds a new element for every segment of every row on every
    sample** (SIG-379). The charts alone were 6.2 ms. Its texts are rewritten in
    place now, and the charts alone had fallen to about 2.6 ms by then through
    SIG-381, so the rewrite took them to about 2.55 ms, changed elements from 447
    to between 11 and 35 and allocation from 6.4 to 5.2 MiB a frame. What is left is not
    elements, and is recorded under "Live charts" in `src/components`.
  - **A frame allocated 21.5 MiB**, most of it in restyling and laying out what
    the two above built (SIG-381). That took it to 14.8 MiB and the frame's p50
    from about 8 ms to about 6.5 ms on the same machine, over a main that had
    moved to 22.1 MiB in between; the figures are under "Stylesheets and the
    cascade" in `src/style` and "Layout" in `src/layout`, and the table that
    stood here then was left as it was measured.
  - **Porting the monitor onto the components waited for SIG-378 and SIG-379**
    (SIG-383), which are both done. When this was written the port would have made it about three times
    slower per frame.

- **The table's share (SIG-378), and what the fix had to be.** `createStress({ charts:
  false })` is the table alone and `benchmark.js` runs it as a third workload, `table`.
  Interleaved with the code before the change, five runs each, on node 24.18.0 on an
  Apple M5 Pro with a load average of 10 to 30 from other builders (so a busy
  machine's figures; allocation is `n/a` on 24):

  | workload, frame after frame | before                    | after           |
  | --------------------------- | ------------------------- | --------------- |
  | table alone, p50            | 3.78 to 4.32 ms           | 1.76 to 2.10 ms |
  | table alone, p99            | 6.80 to 9.12 ms           | 2.68 to 3.57 ms |
  | table alone, elements       | 627 changed, 630 restyled | 0 and 0         |
  | table alone, GC             | 10% of the time           | 5%              |
  | stress (with charts), p50   | 5.98 to 6.29 ms           | 4.23 to 4.57 ms |
  | stress, elements            | 898 changed, 930 restyled | 447 and 476     |

  One run of the stress workload before was 13.8 ms and two after were 7.5 and 8.4 ms,
  which is the load. The stress screen's remaining 447 changed are the four charts, and are
  SIG-379's. The ceilings in `stress.test.js` did not move: every count it holds is
  the same to the byte, because none of them counts what was built -- they count
  what a frame **writes** and what is on screen, which the change leaves alone. What
  does separate the table is the elements a frame changes and restyles, so
  `should write a reading into the rows on screen, building and restyling none` holds
  them for the table alone at 60 each, a tenth of the rebuild: zero has no "about
  twice", and the sabotage that makes the table's hook decline fails it with 627.

  **The first fix was the ticket's and it measured nothing.** Updating a replaced
  row's cells in place and keeping the scroll box's rows keyed changed 44 elements
  instead of 627, halved the GC and left the frame at 4.05 ms, because the re-sort
  still moved the slots and a moved child restyles every row in the window
  (`touchChildren()` marked the parent's subtree, and still does where a sheet reads
  position -- SIG-1339 narrowed it to the children it had not resolved). Sorted by pid, where nothing moves,
  the same hook made the frame half as long. Which is the finding: **the cost of a
  re-sorted live list is moving rows, and the cost of a replaced one is building
  them**, and only doing neither is fast. See the list view's entry in
  `src/components`.

  What is left of the table's 1.8 ms is whole-tree layout on a changed text (SIG-771)
  and `DataTable`'s measuring of rows it has not seen, per the profile: `layoutInto`
  about 38%, `measureUncached` and `makeItem` the top of it, then the table's own
  `measure()` at about 15%.

  **`measure()` formats O(rows in view) on a live table now (SIG-815).** It remembered the
  row objects it had measured, and a reading replaces every one, so it formatted a
  thousand cells a frame; it remembers the rows' keys and measures a row it has not
  met and the rows on screen, which the entry under "A data table" in `src/components`
  records with what it costs a column. Interleaved with the code before the change,
  six runs each of `--only table --seconds 1`, on node 24.18.0 on an Apple M5 Pro
  with a load average of 21 to 28 from other builders (allocation is `n/a` on 24,
  with or without `--expose-gc`):

  | table alone, frame after frame | before          | after           |
  | ------------------------------ | --------------- | --------------- |
  | p50                            | 1.74 to 1.91 ms | 1.48 to 1.68 ms |
  | p99                            | 2.58 to 3.79 ms | 2.15 to 2.92 ms |

  About 0.3 ms, which is the 15% the profile said. One run of each at a load of 50 to
  90 read 3.65 and 3.15 ms before and 2.16 to 3.27 after, which is the load and is
  left out of the range. The suite holds the count and not the time: `should measure
  only the rows in view when a reading replaces every row object` formats a thousand
  rows in the first reading and ten or fewer in each one after, and the sabotage that
  asks every key to be new again fails it with the whole thousand. `charts` is the
  fourth workload, the charts alone, for whoever works on those next (SIG-818).

### A frame writes back what the restyler settled (SIG-392)

`settleStyles()` walked every element on every frame, and so did the restyler
before it, so a frame with nothing dirty cost O(tree): 5.1 ms at 16,000 rows on
the `runApp` harness, and a 30 fps spinner in a large app paid it thirty times a
second. `packages/sigil/scripts/benchmark-frame.mjs` is the harness (a column of
n rows each `box(text, text)`, median of seven frames) and
`test/renderer/settle-styles.test.ts` is the same claim as a **count** of
elements touched, which is the form that does not depend on the machine.

- **The write-back is `Update.settled` and nothing else, for an incremental
  restyler.** An element's `style`
  is written in two places, the settle and the animator, and an element neither
  touched already holds the right one. What this costs is that **nothing else
  may write `element.style`**, and **every insertion must be marked**, which
  `drainMarks()` does: a restyler built without `{ incremental: true }` keeps the
  full walk and the full write-back, and is what `resolveStyles()` callers get.
  A writer elsewhere would be undone by the old walk
  on the next frame and is now simply permanent, which is the invariant a new
  caller has to know.
  The same goes for `view.restyler` and `view.tree`, which are public: calling
  `update()` or `resolveStyles()` on the first, or `take()` on the second, now
  leaves an element the frame was never told about with the style it had, where the
  full walk healed it next frame. Nothing in the repository does, and the two
  fields' docs now say so.

- **The animator now has to hand the base style back, and that is the part
  somebody will remove.** The old walk wrote the base over every element each
  frame, so an animation that ended was undone by the next settle without anyone
  asking. `animate()` puts the base back on an element `tick()` reports as moved
  that has no presented style left. Without it a bar easing to twelve cells
  stops at eleven for good. Pinned by `should hand the base style back on the
  frame its last override goes`.
- **The presented style still goes back on after the second settle, and that
  rule is unchanged.** `settleResized()`'s settle writes the base only over what
  it re-resolved, then `animate()` presents every animating element, so an
  element the second settle did not touch keeps its presented style and one it
  did is presented over its new base. See "Windowing a long list" in
  `src/components`.
- **The colour depth is written with the style and from `settled`, not from
  `paint`.** Same reason as the entry in `src/style`: a depth change puts nothing
  in `paint` for an element with no colour in it, and a `raw` painting colours of
  its own would draw at the old depth. Pinned by `should give a re-resolved
  element the new colour depth when its style came out equal`.
- **What is out of scope is layout, and it is SIG-771.** (Done since: see
  "Incremental layout" in `src/layout/AGENTS.md`; what follows is the state of
  things when this entry was written.) `layoutInto()` still
  runs over the root for any `marks.layout` or `marks.children`, so a `setText()`
  on one leaf is still O(tree): 4.5, 17 and 86 ms at 1,000, 4,000 and 16,000
  rows, unchanged by this. The ticket asked whether incremental layout was in
  scope, and the answer was no -- it is a design change (a persistent measure
  cache invalidated up the ancestor chain, and a rule for what is a boundary),
  where this was a write-back. SIG-771 is blocked on this one and re-measures on
  its result. Two walks that remain are not on the idle path: `countTree()` runs
  only when something observes `FrameStats`, and `paint()` only on a frame that
  painted.
- **Measured** (ms, median of seven frames, range across three rounds, on a
  machine other builders were loading):

  | rows   | idle frame, before | after | `setProp` color, before | after |
  | ------ | ------------------ | ----- | ----------------------- | ----- |
  | 1,000  | 0.13 to 0.26       | 0.00  | 0.14 to 0.33            | 0.01  |
  | 4,000  | 0.61 to 1.15       | 0.00  | 0.65 to 0.94            | 0.01  |
  | 16,000 | 4.51 to 4.86       | 0.00  | 4.29 to 5.04            | 0.01  |

  The two columns went flat. The third column, `setText`, did not move and is
  not meant to.

- **`Update.settled` stays required, and `countTree()` stays a walk (SIG-778).**
  Two leftovers of the entry above, both settled by leaving the code alone and saying
  why.

  `settled` is a required field on the exported `Update`, so a restyler or a test
  double that builds one by hand stops type-checking. That is the intent. Optional
  with "every element" for an absent field is the full walk the field exists to
  avoid, and it would make a restyler that forgot to report what it touched look
  exactly like one that touched everything: correct, and O(tree) on every frame with
  nothing to say so. A required field makes that restyler fail where it is written.
  Nothing in the repository builds an `Update` apart from `Restyler#update()`, and
  `resolveStyles()` callers never read it: `paint.ts` reads `settled` only for a
  restyler built `{ incremental: true }`, and walks the root for any other. So the
  change is one an external double meets at its own type-check and nowhere else.
  Recorded as a type change rather than papered over.

  `countTree()` runs on every frame of an app that passes `gatherStats: true` to
  `runApp()`, which is what the debug overlay needs and is off by default, and it is
  not made incremental. `elements` would need
  a count kept by every insertion and removal, on the path `Element#adopt()` made a
  loop for SIG-776, with each excluded subtree's size subtracted and kept current as
  that subtree changed; `changed` is cheap on its own, since it is the marked sets
  filtered by an ancestor test. A counter on the hot path of every app, to speed up
  one that has `gatherStats` on, is the wrong trade, and the cost is small enough to
  write down: with `gatherStats` on, an idle frame and a one-prop frame went from
  0.00 ms to about 0.03, 0.12 and 0.72 ms at 1,000, 4,000 and 16,000 rows (three
  elements a row, so about 15 ns an element), and `setText`, which already paid
  layout, did not move beyond noise. `node packages/sigil/scripts/benchmark-frame.mjs
  --stats` reproduces it. Medians of seven frames over three rounds on a machine
  other builders were loading: read the shape, which is linear in the tree, and not
  the digits.

### The owner path on a coded diagnostic (SIG-902)

A coded error (SIG-534) raised while a component is running carries a line saying
which component, `in <App> > <Item> > effect`, between the sentence and the link.
Solid prints the same line. What follows is what each part is, because most of it
looks like a choice and is a constraint.

- **A component now has an owner of its own, and that is the cost of the path.**
  Before this, a component body ran under whatever owner was current -- the root,
  a `Show` branch -- so there was no owner that stood for _a component_ and
  nothing to hang a name on. `runComponent()` in `owner.ts` makes a child owner
  per component call and runs the component under it, and `emitComponent()` in
  `template/ir.ts` is the one caller: the JSX runtime and the `ui` tag both reach
  a component there. A `render()` root takes the name directly (`nameOwner()`)
  rather than being given a child. `runApp()` passes `render()` a wrapper, which
  carries the app's name (`Object.defineProperty(root, 'name', ...)`), so a path
  starts at `<App>` and not at `<anonymous>`.
- **The scope is `provideContext()`'s scope, and it is the same code.** Both go
  through `scoped()`, because "who ends this child owner" has one answer: inside
  an effect body it belongs to that run and is disposed when the body runs again,
  and elsewhere it ends with its parent. A component built by an effect is
  therefore not left behind by each re-run, which is pinned. A component called
  with **no owner** is called as it always was, with no scope made: nothing would
  dispose one, and the answer for a template built outside any root (a test, a
  `renderToString()`) is the same as before. `scoped()` also allocates no
  disposer closure where there is no run to join, which is most components.
- **What changed about disposal order, and it is recorded as the decision rather
  than undone.** A component's cleanups and effects used to be registered with
  whatever owner enclosed it, so a root's own cleanups ran as one list in the
  reverse of the order everything was registered, components interleaved with the
  rest. They are on the component's owner now, and an owner disposes its
  **children first, last-built first, and then its own cleanups in reverse**. The
  same tree measured both ways -- a root with `onCleanup('root')`, a parent that
  registers `first`, builds components `A` then `B` (each an `onCleanup` and an
  effect cleanup), then registers `last` -- ran `root, last, B-effect, B,
  A-effect, A, first` before and runs `B-effect, B, A-effect, A, last, first,
  root` now. Three differences, and these are all of them: a cleanup an owner
  registered itself runs **after** its components' however late it was
  registered (which is the rule the walk's own comment gives, "a child's cleanup
  may read something the parent's is about to tear down", and was only true of
  `Show` and `For` branches); a component's own cleanups are one group and are
  not interleaved with its parent's; and siblings are last-built first, which is
  the order they were built in, undone, and is the order Solid's `cleanNode()`
  uses. Sibling order was first-built-first in the first version of this change
  and was flipped, because it made one list undo in reverse and its children
  undo forwards; flipping it changed the order of every branch owner too
  (`Show`, `For` rows, context scopes), and no test in the repository, the
  examples' recordings or the demos pinned the old forward order of those.
  `test/renderer/owner-order.test.ts` pins the new one, each case sabotaged.
  What the walk does when a cleanup disposes a sibling it has not reached yet is
  also pinned there: the children are a list threaded through the nodes
  (`firstChild`, `lastChild`, `prevSibling`, `nextSibling`) and a node taken
  out keeps its own `prevSibling`, so a walk standing on it goes on to the
  sibling before it, and `disposed` is what skips it. Four further consequences
  that review round 1 found, none of which a test in the repository depends on:
  a component built under **`unowned()` inside an effect body** now dies when
  that body re-runs, which is the rule `provideContext()` already followed and
  which the cached row of an app that reuses a component across runs would
  notice, and so would a `getOwner()` it captured and borrowed later with
  `runWithOwner()` after the re-run; a **pure component called repeatedly under a
  long-lived borrowed owner** (an app's key handler borrowing the root) leaves an
  empty child owner on that owner each time, where it used to leave nothing --
  build under a `createBranch()` and dispose it, as `Show`, `For`, the modal and
  the scroll box do; and the **nesting depth** a call stack allows is about
  halved (831 components against 1,612 on the dist, measured by bisecting for a
  `RangeError`), still above the 600 or so where layout refuses a tree (SIG-863).
  Detaching an owner that ended up empty was considered for the second and
  refused: `onMount()` queues a callback that runs under the component's owner
  after the frame, and an owner taken off its parent would not dispose what that
  callback starts.
- **A disposed owner that is still held keeps earlier-built siblings in memory,
  and that is a known limit (SIG-1469).** The `prevSibling` link above is frozen
  when the node is taken out, so a reference to a dead owner reaches the nearest
  sibling built before it that was still in the list then, from that one the
  nearest still there when _it_ was taken out, and so on, however many of them
  are disposed later. How much that is follows the order of disposal: disposing
  a whole tree goes last-built first, so holding the last of a hundred rows keeps
  the other ninety-nine, while rows dropped oldest first leave nothing behind.
  What stays is the owner objects and what a context scope holds (the value
  `provideContext()` set), not their cleanups or their effects. The owner's
  `parent` is kept too, so a held owner deeper in a dead branch keeps each
  ancestor and each ancestor's chain, up to the root with its error sink, effect
  factory and any `onMount()` callbacks never run. It needs somebody to hold the owner, which
  in practice is a `getOwner()` captured for a later `runWithOwner()`: an app
  drops the reference in the `onCleanup()` of the component that captured it,
  and does nothing with it afterwards. The link stays because a disposal walk, or
  a cleanup that disposes siblings, can be standing on a removed node and goes on
  through it, and nothing records whether a walk is under way. `nextSibling` is
  cleared because nothing reads it, and keeping it made a list that appends one
  row as it drops the oldest grow without end.
- **The framework's own components keep their names in the package that ships.**
  The build minifies, so `For` in `dist/` was `<B>` and `Show` `<R>` in a path.
  `tsdown.config.ts` passes `COMPONENT_NAMES` -- every capitalized exported function in
  `src/`, thirty-one today, `Show`, `For`, `Loading`, the components that take props, and
  `Fragment`, which is never called -- as `mangle.reserved`: a binding that already
  carries a reserved name keeps it, so `.name` is what the source says, and nothing
  else in the bundle is touched. The list is `src/renderer/component-names.ts`,
  written out because a published package has no `src/` to scan and the toolchain
  has to read it (SIG-940), and `test/component-names.test.ts` holds it to the
  source both ways, so a component added tomorrow fails there until it joins.
  `keepNames: true` was measured first and refused: it names every function in
  the bundle and cost **+10.1% on `renderer`** (196,936 to 216,923 B by
  `staticGraph()`), **+10.3% on `template`**, +13.7% on the root entry, +16.5% on
  `signals`, +9.4% on `element` and a median of +9.2% over the 130 entries, up to
  +142% on the smallest. Reserving the thirty-one cost at most **+0.06%** on any entry
  (`components` 796,499 to 796,973 B) and nothing on `signals`, `element` and the
  root; `renderer` is +7 B. **That held for the package as it ships and not for an
  app `sigil build` made**: the toolchain bundles `@ttylabs/sigil` into the app and
  minifies the lot, so a built app's path read `in <tt> > <cn> > <et> > effect` for
  `Screen`, `For` and `Item` (review round 1, measured by building one). SIG-940
  fixed it: `COMPONENT_NAMES` is exported from `@ttylabs/sigil/renderer` and
  `bundle.ts` passes it as `minify.mangle.reserved`, which cost 67 to 150 B
  (under 0.03%) on four examples and nothing on one that uses no component. Names an
  app wrote are its own and are as written where its bundler keeps them, which
  `sigil build` does not -- and whether it should is recorded under "The build
  keeps the framework's component names" in `packages/cli/AGENTS.md` (SIG-941). `test/dist-component-names.test.ts` imports the
  built entries, asks every component the source declares for its name, and
  builds an owner path through the built `For`; sabotaged with an empty
  `reserved`, both fail (`Badge is "h"`, and `<For>` not found in the path).
- **The name is a function reference, read when an error asks.** The owner stores
  the component function and `.name` is read inside `describeOwners()`, which runs
  only from `diagnostic()`. Nothing is built per call, so the path costs a field
  write plus the owner. Measured, on node 26.10.0 and the stress benchmark
  (`examples/system-monitor/stress/benchmark.js`, three runs each way, on a
  machine other builders were loading): allocation a frame is **identical**
  (7.9, 5.0, 3.9 and 5.9 MiB for `stress`, `table`, `charts` and `monitor`), and
  frame p50s overlap. That is expected rather than lucky: a component's body runs
  once, so the benchmark's frames never call one. The cost is at mount, and a
  micro-benchmark shows it -- 2,000 rows of three components (6,000 calls) with a
  reactive text in each leaf, p50 of 80 mounts after 30 warm-ups, three runs each
  way: **5.4 to 5.6 ms on main, 6.5 to 6.6 ms with the first version of this
  change, 6.3 to 6.4 ms now**. Owners are made lean -- the children are a list
  through the nodes and not a `Set`, a cleanup array is a one-element literal
  where the first cleanup arrives (a push onto an empty array reserves seventeen
  slots), and what only a root or a context scope has is one `data` field and not
  four -- and that is where the gain came from and where it stopped. **What is
  left is the garbage collector and not the code**: with `--max-semi-space-size=128`
  so that no scavenge happens, main is 4.39 to 4.40 ms and this is 4.47 to 4.49
  (+2%), and the gap at the default size is the scavenger copying one live owner
  per component, each of which has to survive until its component goes. A fast
  path that skips `runWithOwner()` for the ordinary case was written, measured
  at 0.05 ms and removed, because it duplicated what that function sets aside for
  1%. Read the remaining ~15% as the price of an owner per component and not as
  nothing.
- **The signals layer cannot import this, so the path is registered, not
  imported.** `diagnostic()` is in `util/` and is called from `signals/`, which
  `owner.ts` imports. `util/diagnostic.ts` holds a slot, `setOwnerPath()`, and
  `owner.ts` fills it when it loads. So an error raised where the renderer is
  loaded carries a path, and one raised in an app that uses `@ttylabs/sigil/signals`
  alone has no owner tree to describe and carries none -- which is also true of
  every code raised outside an owner (a parser error, `useApp()` outside an app).
  Measured with `staticGraph()` as of this change, on every one of the 130 entries
  against main: median +0.36%, `signals` 11,256 to 11,337 B, `element` 124,531 to
  124,612 B, the root 29,016 to 29,097 B, `renderer` 196,234 to 197,330 B and
  `template` 206,383 to 207,569 B (+0.56%), against ceilings set about 2x over;
  the largest is `components/control`, 15,108 to 16,884 B (+11.8%), a small
  entry that is mostly the owner code the three control-flow components bring The slot is the whole
  of the signals entry's share, and `escapeControls()` is imported by `owner.ts`
  and not by the helper, so it joins no entry that did not have it.
- **The last segment is `effect` and nothing else, because that is all the owner
  tree knows.** An effect body of this tree on the stack is `inBody > 0`, so it
  says `effect`. A computed has no owner -- the graph knows one is being
  evaluated and the tree does not -- so there is no `computed` segment, and a
  `SIGIL_COMPUTED_WRITE` raised in a computed an effect read says `effect`: the
  effect that was running, which is the one to look at. An effect with no owner
  (a bare `effect()`, or `createEffect()` outside any root) has no path, and an
  effect under a `createRoot()` that names no component says `in effect`. Owners
  that are not components -- the branch a `Show` or `For` mounts, a context
  scope -- are not named and are left out. **`effect` is also missing in two
  places**: an effect created with the signals layer's bare `effect()` inside a
  component body reports its first run as the component alone and later runs as
  nothing, because only this file's `createEffect()` is an owner's effect; and a
  component that an effect body builds reports as the component, with no `effect`,
  because `runWithOwner()` puts the body's depth aside for what it builds. A name
  is not escaped for `>`, so a component named `A> > <B>` prints as two
  segments; it is the developer's own name and the line is a hint.
- **`refuseAsync()` is called before the owner is put back**, in `createEffect()`'s
  body wrapper. It was called after, so the one coded error whose whole subject is
  an effect would have named the component the effect was created in and not said
  there had been an effect. Same throw, caught by the same `catch`.
- **Every name goes through `escapeControls()` where it is read into the
  message** (SIG-412): a component's `name` is the app's, and a function's name
  can be set to anything. An unnamed one is `<anonymous>`. A path is cut at the
  nearest twelve components with `... >` for the rest, since a message that
  names four thousand is not a path. Escaping is in `describeOwners()`, and a
  name that cannot be read at all is swallowed in `diagnostic()`, because the
  error being built is the one that matters.
- **A compiled template calls `runComponent()` too.** `sigil build` printed
  `callee({...})` for a component and so skipped `emitComponent()`, which left a
  built app's components with no owner. `packages/cli/src/template/emit.ts` prints
  `runComponent(callee, {...})` now, the same call `emitComponent()` makes, and
  `runComponent` is exported from `@ttylabs/sigil/template` beside the other
  leaf helpers the emitter imports. It changes the generated output of every
  component call by one wrapper and no import that app did not already have: `ir.ts`
  imported the owner module before this. `this` is no longer the receiver for a
  `<${obj.Part} />`, which is the answer the interpreter already gave, and a callee
  that is not a function fails inside `runComponent()` as `e is not a function`
  where `(Panel)({...})` named the callee. Pinned in
  `packages/cli/test/emitters.test.ts` by the same component raising a coded
  error through both emitters and the path being equal; sabotaged by printing the
  old call.
- **The message layout has one reader, and it is `splitDiagnostic()` (SIG-913).**
  The layout is `[CODE] sentence`, an optional `in ...` line, then
  `See <guide>#<anchor>`. Adding the `in` line found four places that took the
  message apart with a pattern each -- `oneLine()` in `packages/cli/src/build/discover.ts`,
  `GUIDE_LINE` in `compile-templates.ts`, the `sentence()` test helper and an inline
  copy in `emitters.test.ts` -- and a reader that knew only the guide line left the
  owner path in the middle of a sentence. The layout is now defined once, beside the
  writer in `util/diagnostic.ts`, and published to the toolchain from `@ttylabs/sigil/internal/toolchain`
  (it was on `@ttylabs/sigil/error-handler` until SIG-1222);
  all four use it, and `sentence()` and the emitters test lost their patterns.
  It reads from the end and by shape, so a sentence whose last line begins `in `
  is left whole, and answers `undefined` for what is not a coded message (an
  escaped one has no newline left to find). `test/diagnostic-layout.test.ts`
  reads what the real writer wrote under a component and outside one;
  `discover.test.ts` and `compile-templates.test.ts` run `oneLine()` and the build's
  escaping over a message that carries a real owner path. A new reader asks the
  function; a pattern of its own is how this was four.
- **Pinned in `test/renderer/owner-path.test.ts`**: the order and names through
  both syntaxes, `<anonymous>`, an escaped name, no line outside an owner or for
  a bare effect, the elision, `runApp()`'s name, and a component's disposal with
  its parent and with the run that built it.

### Every frame is marked with synchronized output (SIG-1446)

`BEGIN_SYNC` (`CSI ? 2026 h`) goes in front of what a frame writes and `END_SYNC`
(`CSI ? 2026 l`) after it: the full-screen canvas, the inline one and the live region, so
everything `runApp()` and the built-in components draw. A terminal that knows the mode
shows the frame whole. `sigil mcp` holds a wait open for the same markers (SIG-1445).

- **They are written without asking the terminal.** Run by hand on 2026-12-31 with
  `node packages/sigil/scripts/sync-output-probe.mjs`:

  | terminal                                  | answers DECRQM | tears with the markers | an unended frame is shown after |
  | ----------------------------------------- | -------------- | ---------------------- | ------------------------------- |
  | iTerm2 3.7.10                             | supported      | no                     | 1.0 s                           |
  | Cursor's terminal 3.36.19 (says `vscode`) | supported      | no                     | 1.0 s                           |
  | Windows Terminal                          | supported      | no                     | 0.0 s                           |
  | Terminal.app 488.9                        | nothing        | yes, as without them   | 0.0 s                           |
  | Tabby on Windows                          | unknown mode   | yes, as without them   | 0.0 s                           |
  | the older Windows console                 | unknown mode   | yes, as without them   | 0.0 s                           |

  None drew anything for a marker it did not know, so asking first would cost a round trip
  and buy nothing. A program that died inside a frame came back to the shell's prompt in
  all six. **Not run:** Ghostty, kitty, WezTerm, Alacritty, foot, VS Code itself, the Linux
  console, tmux, GNU screen, and anything over ssh.

- **A frame is one write with both markers in it** (`syncFrame()`), and not two calls
  around one. Nothing of ours can then run between them: no signal handler, no `exit`, no
  throw. That is why there is no `begin()` and `end()` on `Terminal`.
- **There are two ways to be inside a frame all the same, and `writeTo()` watches for both**
  by the two ends of each chunk it writes to stdout. One is a write that broke off. The
  other is a line for stderr above a region, which is three writes on two streams, with the
  last in a `finally`. `restore()` and the stop for Ctrl-Z write the end before they put
  anything else back. `SIGKILL` cannot be answered, and leaves it to the terminal.
- **The erase belongs to the frame that draws again.** An inline canvas used to write it by
  itself, on a resize and before a line written above, which is a screen with the region
  gone. It is kept in `pending` and goes out in the next present; `stop()`, `done()` and a
  Ctrl-Z write it if there is none.
- **Nothing is marked where the output is not a terminal**, and a frame that changed nothing
  still writes nothing. There is no option and no environment variable to turn it off, since
  no terminal was found that needs one.
- **The markers are 16 bytes a frame and no time that matters.** Ten interleaved processes a
  side on an M-series Mac, with a stream that encodes what it is given as a real one does,
  medians: every cell of 80x24, 68.8 us before and 60.2 after; one cell full-screen, 7.98 and
  8.05; one cell inline, 0.63 and 0.70; a live region's line, 0.15 and 0.19; a line above it,
  0.21 and 0.22. A stream that only counts `length` says the full frame got 3 us slower: the
  new code joins the string, which the encoding otherwise does.
- **Tests:** `test/terminal/sync-frames.test.ts`; `a frame cut in half by a write that failed`
  in `test/terminal/signals.test.ts`, in real processes; and `split-app.mjs` in
  `packages/cli/test/drive-frame-pty.test.ts`, a sigil app whose frames arrive in halves.
