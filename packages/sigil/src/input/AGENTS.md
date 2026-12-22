# `packages/sigil/src/input` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Input and focus

- **One thing owns stdin, and it is the router.** Every prompt used to set raw
  mode, attach its own `data` listener, decode, and put it all back -- which
  works exactly as long as there is one prompt. Two at once fight over the
  stream and neither can see what the other consumed. The router reads, decodes
  through `decodeKeys()`, and dispatches; components subscribe rather than
  listen. The holding-a-split-sequence machinery is the prompt's, moved rather
  than rewritten: `pendingLength()` says what could still be the start of a
  longer key and `ESCAPE_TIMEOUT` is what makes a lone Escape a key rather than
  a wait with no end.
- **A router refuses to exist where stdin is not a terminal.** `PromptError`'s
  rule generalized: a prompt with nobody to answer it fails loudly rather than
  hanging, and a router exists to read keys -- so one that never can is a bug in
  the app rather than a state to carry through every dispatch as a branch. An app
  that runs without input does not build one.
- **`canReadKeys()` is that rule, and the only spelling of it.** It was written
  inline five times -- `createInput()`, both prompt engines, `editor()` and
  `page()` -- and published once a caller in another package needed to ask it
  _ahead_ of a prompt: `sigil package` fetched the runtime releases its picker
  offers before `select()` found nobody there, so a CI job reached npm and
  nodejs.org to print `--runtime is required` (SIG-304). A copy of the rule in
  that command would have been one that can disagree with the prompt's. It lives
  here rather than in `components` because input is the lower layer and the
  router is its first reader. `createInput()` still tests `stdin === undefined`
  beside it, for the type checker, since a boolean cannot narrow.
- **Bindings, then the focused element, then its ancestors, then the fallbacks,
  then the default -- five layers since SIG-308.** A binding sees every key first,
  which is where quitting belongs: an app that cannot be quit because a focused
  input swallowed Ctrl-C is the failure the order exists to prevent. Tab is _last_,
  so a component that wants it -- a completion, a cell in a grid -- keeps it by
  stopping the event rather than by asking to be excluded from something. The
  five are: function bindings (`bind(fn)`), sequences (`bind('g g', fn)`, which
  includes a one-key `bind('q', fn)`), the focused element and its ancestors'
  `onKey`, the **fallbacks** (`fallback('q', fn)`), and the Tab default. "A
  fallback is the layer under the tree" has the reasons.
- **A fallback is the layer under the tree: an app-level key that a focused
  element outranks (SIG-308).** The order above had no place for `q` to quit an
  app: `bind('q', fn)` is a sequence, consulted before the focused element, so it
  quits while somebody types a word into a field; and an `onKey` on the root is
  reached only by bubbling, from a focused element, so with nothing focused no key
  reaches it at all -- the system monitor put its keys there and made sure
  something was focused first, which is the workaround this replaced. A fallback is
  after the focus walk and before the Tab default: a field that takes `q` stops the
  event and the fallback never sees it, anywhere else `q` falls through, and it is
  **the one layer that runs when the walk is empty**, because it asks nobody.

  Decided, and each is the answer to a question the ticket left open:

  - **It is the router's, as `input.fallback(key, handler, help?)`.** It is about
    dispatch order and the router owns that; the runner is a caller (`quitKey`).
    The disposer has `bind()`'s shape. The handler is handed the **key** and not an
    event, for the reason a sequence handler is: a key that matches is claimed, so
    there is nothing to stop.
  - **One key per fallback, modifiers allowed, and a spec naming two throws
    `KeySpecError`** the way a leader does. A sequence stays in the trie, which is
    consulted before the tree; a fallback sequence would need its own pending
    state, its own deadline and an answer for what a half-entered one does to the
    focus walk, for a case no caller has. The lookup is a `Map` on `formatKey()`,
    the one spelling the trie is keyed by.
  - **A key that matches is claimed, and every fallback on it runs.** The Tab
    default does not also see it: a fallback on `tab` is the app saying Tab means
    something else, and moving the focus too would be two things for one press.
    Several on one key all run, in the order added, over a copy and a membership
    check -- the rule every handler set here follows, so one added **by a fallback**
    during the key does not receive it and one removed during it is not called. A
    fallback added earlier in the same dispatch -- by an `onKey` that did not stop
    the key, or by a function binding that only watches keys -- is simply there when
    this layer is reached, and does receive it; the trie layer behaves the same
    way, and the copy is taken where the layer starts. And a router a
    handler stopped runs no more of them, `fire()`'s fourth place. Two
    registrations of one function are two entries (each is wrapped), so a
    disposer takes off its own.
  - **A pasted key never reaches it.** The rule sequences already follow, for the
    same reason: content cannot drive a binding. `should never see a pasted key,
    and should not be cancelled or advanced by one` pins it.
  - **`bindings()` lists fallbacks after the scoped entries, which is their
    dispatch order,** and `describe()`'s third argument (`into`) is the same function with a
    set of its own to write into -- a separate set rather than a sort key on a
    public record. A fallback applies wherever the focus is, so it is listed
    wherever the focus is. **With a text field focused the footer still shows
    `q  quit`, and pressing `q` there types it.** The router cannot know in
    advance whether the focused element will take a key -- an `onKey` is a function
    and says nothing about which keys it is for, which is the whole reason
    `describe()` exists and can drift -- so the listing is the keys that _fall
    through_ in general and not a promise about this focus. Accepted, as the
    ticket decided; guessing would mean the router asking the field.
  - **`bindings()` and a key-help footer needed no change.** Both read the same
    list, and `should list a described fallback after the scoped entries` is the
    pin.

  What this does not change: the Ctrl-C guarantee (function bindings are still
  first), the Tab rule (a component keeps Tab by stopping it), and `onKey` being
  one function on the element. Under "Key sequences", "the order is function
  bindings, then the trie, then the focused element, then the Tab default" is that
  entry's own statement and is true with the fallbacks between the last two.

- **An event is stoppable, or a text input's Left is also the list's "previous
  item".** The key reaches the focused element and every ancestor after it, and
  the only thing that can know the key was meant for the input is the input.
- **`onKey` is one function on the element, not a list of listeners.** The same
  argument the parser's hooks settled on: a list reads as though order mattered
  between entries nobody wrote, and a component that wants two things to happen
  writes one handler that does both.
- **The ring is rebuilt from the tree on every move rather than kept.** It
  reorders itself as the tree does, and there is nothing to keep in agreement --
  a couple of hundred elements walked on a keystroke is not a cost worth a cache
  that can be wrong. It skips a `display: none` subtree, read off the _resolved_
  style rather than the prop, because there is nothing on screen there to move
  the focus to.
- **Focus is a signal, and the `:focus` state is what it writes.** The signal is
  what a frame reacts to; the state is what the cascade matches, which is what
  makes an input that highlights when focused zero lines of component code. One
  source with the other derived, rather than two things to keep in agreement.
  Since SIG-278 both are written, with the scroll into view, before any
  `onFocusChange` runs: a handler told between the writes saw the two disagree
  and could finish the move twice. The rules are under "A focus handler is told
  after the move has committed" in `src/element`.
- **Nothing focused is a legitimate state.** An earlier version repaired the
  focus on every key, which also _grabbed_ it when there was none -- so the first
  Tab landed on the second element, because the first key had quietly focused
  the first. Repair is only for the element that has gone.
- **A focused element that is unmounted hands focus on by position.** Dropping it
  into nothing reads as an app that stopped responding: every key then goes to
  the bindings and the fallbacks and nowhere else. What is kept is where it sat in the ring, not
  which element it was, because the element is exactly what has gone.
- **`focusable` and `tabindex` are reserved props, and `selectable` joined them.**
  Everything a prop names that this list does not is a style property, and the
  cascade refuses one it does not know -- so a typo is an error rather than a value
  nothing reads. A `tabindex` implies `focusable`, because giving something a place
  in the ring and then leaving it out of the ring is not a thing anybody means. The
  list is `class`, `focusable`, `id`, `key`, `selectable` and `tabindex`; what
  `selectable` is for, and why it is not a style property, is under "Selection and
  the clipboard".
- **A negative `tabindex` is focusable and out of the ring (SIG-277).** The entry above
  says giving something a place in the ring and then leaving it out is not a thing anybody
  means, and a pane's edge is the case that does mean it: a pointer's handle that a click
  focuses, so that the arrows land on it, and that a Tab must not stop on. It is the web's
  rule and the one place this differs from a plain `tabindex`. `focusables()` leaves out an
  element whose `tabindex` is below zero and still walks into its children; the element is
  `focusable` all the same, so click-to-focus and `focus()` reach it.

  **A Tab from it carries on from where it sits, not from the top.** The first version said
  it started the ring over because `step()` treated an element not in the ring as no
  position, and a review round pointed out that is not the web's rule: with the ring
  `[tree, editor, log]` and a sash between the first two, Tab went to `tree` and Shift-Tab to
  `log`. `ringPosition()` is the answer for an element that is mounted and not a stop: the
  index of the first ring member after it in document order, so Tab goes to that one and
  Shift-Tab to the one before it, wrapping at the ends. The same function is `lastIndex`, so
  unmounting a focused sash hands the focus to a neighbour and not to `ring[0]`. An element
  that is no longer in the tree has no place and starts the ring over, as nothing focused
  does. `openModal()`'s close puts the focus back on an element it took it from if that
  element is not in the ring and is still in the same tree -- it used to look for it in the
  ring only, and took the focus to the top of the app.

  **An element that stops being displayed gives up the focus, whatever the ring says.**
  `reconcileFocus()` repaired only an unmounted element, so a pane collapsing around a
  focused row left the focus on a `display: none` subtree and the next arrow key went to
  something nobody could see. It asks the element and every ancestor now, and it is
  about display and not about the ring, so a drawn element outside the ring keeps the
  focus -- `should leave the focus on a drawn element that is outside the ring` is the
  guard for that direction. A browser blurs an element when it stops being displayed
  and so does this, to the position it held.

  **When the repair happens, exactly.** The first version repaired on the next key only,
  and a review round found what that leaves wrong between the collapse and the key:
  `bindings()` still lists the hidden element's scoped keys, so a key-help footer shows
  them; `focus.current`, `onFocusChange` and `:focus` have not moved; and a paste, which
  never asked, goes to the hidden element. It happens at three times now, in this order of
  preference:

  1. **In the frame, after the layout.** `reconcile()` is the public form, and `runApp()`
     calls it from its host's `onLayout`, which a frame dispatches after the restyle and
     before the paint. That is the earliest the resolved style can say an element is
     hidden, and it is before anything has read the focus -- the key help, `:focus` and
     the handlers all agree with the screen. An app that draws its own frames with
     `render()` and `createInput()` calls `input.reconcile()` itself, or lives with the
     other two.
  2. **At a key.** `route()` asks before it dispatches, as it always did for an unmount.
     A Tab that arrives on a focus this call has just repaired is that Tab's answer: the
     repair put the focus on the stop that took the hidden one's place, and stepping on
     from there skipped it (`step()` is not called again after a repair it performed).
  3. **At a paste.** `flushPaste()` asks first, which it never did -- for an unmounted
     element either.

  Between a collapse and the frame, "hidden" is read from the resolved style **and** from
  an inline `display` prop, because the first is as old as the last frame and the second is
  current the moment it is written. A component that hides its own body writes the prop at
  once (`Pane` does, from every move it makes), so a collapse and the key typed after it
  in one input read -- no frame, no effect between -- do not reach the hidden element.
  What is not covered is a stylesheet or a class that hides an element, in that same
  window: it is hidden when the frame has run. `Pane`'s own `collapsed` state written from
  outside is the same, until its effect runs.

  **...and an inline `display` that is not `none` is read as current too, which is the
  other direction of the same window (SIG-384).** `displayed()` had the hiding half: a
  prop that hides is current the moment it is written. Showing was left to the frame, so
  a handler that showed a box and moved the focus into it lost the focus to the next key
  in the same read -- `:pods` typed fast or pasted is `:` and four keys in one chunk, and
  the four went to the table -- because the resolved style still said `none` and the
  repair took the focus away from a box nobody could yet see was shown. It is one rule
  per element now, walked up the ancestors: the prop says `none`, hidden; the resolved
  style does not say `none`, shown; the style says `none` and the prop says `flex`, shown
  **unless an `!important` rule of a sheet says `none`**, since that outranks every prop
  and is the one thing a prop cannot show. The prop is read as the word (trimmed, any
  case) and anything but `none` and `flex` -- `inherit`, a value the style would refuse --
  is no answer at all, so the resolved style stands, as it did before. `initial` and
  `unset` are `flex`, since `display` does not inherit. A prop that is **cleared**
  (`setProps({ display: undefined })`) is no prop, so a box it hid stays hidden to the
  router until a frame: a handler shows a box by writing `flex`. Nor is a hide under an
  `!important` `display: flex` current -- an inline `none` is read as hidden at once
  while the frame draws the box -- which is how it was before this and is left, for the
  reason the important rule is asked about only where the style says `none`.

  **One rule is behind the ring as well as the repair.** `hidesItself()` is asked by
  `displayed()` and by `focusables()`, so a box just shown is in the ring in the same
  read: the first version had the repair read it and the ring not, and a Tab after the
  show went to a stop outside the box the focus had just been put in.

  The important rule is asked of the cascade, for that one property, as it is now
  (`Cascade.important()`; the style `AGENTS.md` has it): not read off the
  `CascadeResult` the last frame kept, whose `locked` set is as old as the frame and would
  miss a class added since, and not by resolving the whole style, which is the frame's
  work done for one answer. It is asked only where the style says `none` and a prop says
  otherwise, so a key against a tree that is all drawn matches nothing. The router cannot
  import the cascade -- `scroll.js` is imported by name for the same reason, and the
  input barrel is deliberately light -- so it is `InputOptions.hiddenBySheet`, which
  `runApp()` fills from its own cascade. An app that draws its own frames and has an
  important `display` in a sheet passes it; without one a shown element is shown, which is
  the right answer for nearly every app, since an `!important` display is rare.

  **Every router the framework builds over a tree passes it, and the answer is written
  once (SIG-661).** The first version left the limit standing for the prompt and the pager,
  which build routers of their own, on the argument that nothing shipped declares an
  important `display`. That was the wrong line to draw: a user theme is exactly where one
  comes from, and the pager and the prompts take `theme` and `sheets` like everything else,
  so under `.gone { display: none !important }` a box with an inline `display: flex` was a
  Tab stop nobody could see. `hiddenBySheet(cascade)` is exported from this module beside
  `createInput()` -- it takes the cascade as a type only, so the barrel stays light, and it
  has to live in a published subpath because a prompt and the pager are registry entries,
  whose relative imports are rewritten to subpaths -- and `runApp()` (through a getter, its
  cascade being built after its router), `page()` and the prompts' router all call it. The
  prompt gets the cascade from `Mounted.cascade`, which `mountLive()` already held. The
  one router built over no tree, the line-mode prompts' (`runLine()`), has no element to
  ask about and passes nothing. `test/components/hidden-by-sheet.test.ts` is the guard,
  over the pager and a prompt: a focusable box with an inline `flex` under an important
  `none` is not in `router.focus.ring()`, and both fail without the option.
  `should keep the focus put in a box shown in the same read as the keys that follow` and
  its neighbours in `test/input/input.test.ts` are the guards, and the log browser's, the
  file manager's and the editor's own one-read tests are the end-to-end ones: each had a
  forced `app.view.frame()` after showing something and none has one now, which is how
  the sabotage was run -- restoring the old rule fails all three.

- **A paste arrives whole, and bracketed paste joins the restore list.** Without
  the markers a pasted block arrives as though it had been typed, so a newline in
  the middle of an address is Enter and a text input submits half of it. With
  them the router holds what is between `ESC [ 200 ~` and `ESC [ 201 ~` -- across
  chunk boundaries, since a paste splits like anything else -- and hands it over
  as text. Nobody wanting it whole is not an error: it is then typed in, which is
  what a terminal that cannot bracket a paste sends anyway. `Terminal.restore()`
  turns the mode off for the reason it leaves the alternate screen: a CLI that
  dies with it on hands the user a shell that puts `ESC [ 200 ~` into every
  paste, which has to be reset by hand.
- **A marker splits like the paste does, so each is looked for across the
  join.** The entry above held the _content_ across chunk boundaries and asked
  for each marker in the current chunk alone, and the test split only the
  content -- so a read that ended `ESC [ 20` and one that began `1 ~` was a paste
  that never ended, and every key after it, Ctrl-C included, became content for
  the life of the process. That is not a contrived split: a macOS pty hands over
  at most 1022 bytes a read, so pastes of 1011, 1013, 1015 and 2035 bytes hung,
  measured on a real pty (SIG-247). The end marker is now searched for in the
  last few characters the paste holds plus the new chunk -- one short of the
  marker's length, which is all a marker can straddle -- and the paste is kept
  as a list of reads and joined once, when it ends. The first version searched
  `pasting + rest` from just short of the join, which reads as linear and is
  not: the concatenation is a V8 cons string, and `indexOf` flattens it, so
  every read copied the whole paste and 8 MB in 1022-byte reads took **2.3s**
  against **3.4ms** now. Starting the search late saved the scan and not the
  copy, which is the half that cost. `should hold a large paste in time linear
  in its size` is the pin, with a budget an order of magnitude from both
  answers -- 16 MB is about 5ms now and was about 11s. The start marker's first
  half is never in the paste buffer, because nothing is pasting yet: it is in
  `held`, since every prefix of `ESC [ 200 ~` is a key that might not be whole
  and `keys()` keeps it for the next read. So the start is looked for in `held`
  plus the chunk, and `held` is taken only when a marker really is there -- a
  tail that starts nothing goes back through `keys()` exactly as before, which
  is also why this needed no buffer of its own: the one that holds a partial key
  already holds a partial marker. A split start used to type the marker and the
  whole paste in as keys. Pinned in `test/input/input.test.ts` at every split
  position of both markers, each followed by a Ctrl-C that has to arrive.
- **A paste whose end marker never comes is released, and a start marker is one
  only while the terminal is bracketing (SIG-402).** The entry above fixed the end
  marker that was there and split; this is the one that is not there at all. A tmux
  detach or a dropped ssh session mid-paste loses it, and a stray `ESC [ 200 ~` on
  stdin never had one -- and either way every later byte, Ctrl-C included, was held
  as content without bound, so the app could not be reached from the keyboard
  again. Measured before the fix: `ESC [ 200 ~ abc`, then Ctrl-C 20ms later, and no
  handler heard anything however long the clock ran. Three rules, all in
  `consume()`:

  - **A held paste is released by an idle timeout or a size cap, whichever comes
    first.** `PASTE_TIMEOUT` is 1000ms of _no bytes_ -- each read restarts it, so it
    is idle time and not a deadline from the start, and a large paste arriving
    slowly over many reads is one paste however long it takes in all. A second
    because the failures point the way `ESCAPE_TIMEOUT`'s do: too short cuts a real
    paste and types the rest in as keys, where a newline is Enter, and too long only
    delays getting out of a paste that is already broken. The router already
    assumes a terminal does not stall `ESCAPE_TIMEOUT` inside its own sequence, and
    this is twenty times that. `PASTE_LIMIT` is 32 MiB of UTF-16 code units, for
    the stream that never goes idle: twice the 16 MB paste `should hold a large
    paste in time linear in its size` pins as arriving whole, far above anything
    pasted on purpose (Windows Terminal asks before more than 5 KiB), and a ceiling
    on memory -- 32 MB as one-byte strings, twice that two-byte. The read that
    reaches the cap is included rather than split, so the bound is the cap plus one
    read.
  - **What was held is delivered as the paste it was, and what follows is keys.**
    It was bracketed, so it is content however it ended; dropping it would lose
    what somebody pasted, and typing it in as keys would undo what bracketing is
    for. The paste is over _before_ it is flushed, so a handler that feeds a key
    reaches the keys. An end marker arriving after a release is a key sequence like
    any other and decodes as an inert `unknown`. What this cannot tell apart is a
    human: a Ctrl-C pressed inside the wait is a byte, so it is held with the paste
    and restarts the wait -- the ticket's own Ctrl-C at 20ms is pasted content,
    typed in as a pasted key when nobody takes the paste whole, which a function
    binding such as `runApp()`'s `quit` still hears. The way out is the first key
    after a second of quiet, so somebody pressing Ctrl-C faster than once a second
    is held for as long as they keep doing it. A release also cannot tell a
    half-arrived end marker from content, so one split across a stall of a second
    is delivered as the last bytes of the paste and its other half typed in --
    the cost `ESCAPE_TIMEOUT` already accepts for a CSI split across a stall.
  - **`ESC [ 200 ~` starts a paste only while `Terminal.bracketedPaste` is true.**
    A terminal brackets only once it has been told to, so a marker nobody asked
    for is a key -- it decodes as `unknown`, and the bytes after it are keys. Asked
    of the terminal rather than of the router's own `paste` option, because the
    question is whether the terminal is bracketing: a router built with
    `paste: false` under an app that turned the mode on still reads a paste, and
    one whose mode was turned off under it stops. `bracketedPaste` is a getter
    added to `Terminal` for this, beside `closed`, since `enableBracketedPaste()`
    answers only whether _this call_ turned it on. Nothing in the suite fed a
    marker to a router that had not turned the mode on except `should read nothing
    more once it has stopped`, which stops on the Ctrl-C in front of it, so no
    existing test moved.

  The held escape tail is the fourth thing, and it is under "Key sequences"
  below, beside the Linux console's F-keys whose hold it interacts with. Pinned
  in "a paste whose end marker never arrives", "a start marker with bracketed
  paste off" and "a key held when a paste begins" in `test/input/input.test.ts`.

- **A held key sequence is cut at `HELD_LIMIT`, and read as `ESCAPE_TIMEOUT` would
  have read it (SIG-439).** `keys()` holds a read that ends where a longer key
  could continue and joins it to the next, and every read measured the whole of
  `held + input` again from its start, with nothing bounding `held` the way
  `PASTE_LIMIT` bounds a paste. So a sequence that stays unfinished across many
  reads cost the square of its length, with the event loop blocked for all of it.
  Measured in 1 KiB reads: 100,000 `ESC` bytes took 86ms, 500,000 took 1.2s and
  1,000,000 took 8s -- all of it `pendingLength()` -- and `ESC [` followed by a
  million `1`s took 664ms. The `indexOf(PASTE_START)` over `held + rest` in
  `consume()` re-reads the same tail and is bounded by the same cut. Only garbage
  on stdin reaches it, such as binary data written into a raw-mode terminal,
  which is also why no _key_ a terminal writes is near the figure.
  SIG-408 made the decoder linear in a run and left this per-read term.

  **The decision is a cap rather than a resumable scan, and what it costs is
  stated.** The scan could have resumed where the last read stopped, which keeps
  the key stream identical for every input. It is refused because the reader is
  not a loop over one state: an `ESC` run, a CSI's parameters, a control
  string's payload and the Linux console's `ESC [ [` are four resumptions, each
  of which has to stay in agreement with `decodeKeys()` over the same bytes --
  the disagreement `pendingLength()` exists to prevent -- and `pendingLength()`
  is a published export whose signature would have grown a hint. A cap is one
  comparison, and nothing under it decodes differently: a run of exactly
  `HELD_LIMIT` `ESC` bytes and an `a` is the one Alt-`a` it always was.
  `HELD_LIMIT` is 16 KiB of UTF-16 code units, far above any real sequence, and
  the bound is on the cost _per read_ (what is held plus what the read brought),
  so a stream of any length is linear in its size.

  **A held control string is exempt from the cap, and its search resumes
  (SIG-550).** A reply to a query is not a key and can be long: an OSC 52
  clipboard read is the size of the clipboard, and 40,000 base64 characters held
  with a query outstanding was delivered whole before this and typed into the
  focused field, one `unknown` and 22,600 characters, by the first version of the
  cut -- the route `armExpiry()` refuses a held reply, reopened (review round 1).
  So the cut asks whether the tail is a control string and leaves one held. What
  that left was an unterminated OSC or DCS payload costing the square of its
  length: 1,000,000 units in 1 KiB reads was about a second, measured at 1.4s
  once the paste search below is counted, and `pendingLength()` alone read 489
  million characters for it. It is linear now, and the one state it needed is
  the one the paragraph above called cheaper than the other three: where the
  search for the string's end stopped.

  `keys()` remembers that `held` is an unterminated string (`heldString`, with the
  `strings` option it was read under) and, while a later read leaves it so, asks
  `hasStringEnd()` only about what arrived since, with the last byte of what was
  held in front because an `ST` that is `ESC \` can split between reads. Nothing
  walks the held tail again: the answer is that the whole of `joined` is still the
  one pending read it was, which is what `pendingTail()` would say over the same
  bytes under the same `strings`. A read that does end it, or one made under a
  different `strings` -- a query settled between the two, when `ESC ] ;` stops
  being a string at all -- goes through `pendingTail()` from the start, once, and
  a payload that finds its end costs one walk of its length rather than one per
  read. `hasStringEnd()` is `stringEnd()` with a name, so there is still one
  definition of where a control string ends; `pendingLength()` and
  `pendingIsString()` keep their signatures, since each is now a half of
  `pendingTail()`, which `keys()` asks once rather than walking twice.

  What makes it linear and not merely cheaper is that nothing reads `held` to ask.
  A search over a concatenation flattens it first, and so does indexing it or
  taking the end of it, so the same square was in `consume()`'s `indexOf` for a
  paste's start marker -- over `held + rest` on every read, 82ms for the same
  million where the walk had been a second -- and in the byte of the held tail the
  resumed search needs. `heldEdge` is the last five characters of `held`, which is
  all a marker or a terminator can straddle, kept beside it and extended from the
  read rather than cut from the join. The paste search therefore looks at the
  edge and the read and not at all of `held`: a marker that was whole inside
  `held` was found by the read that brought it, so only one across the join is
  new. The one case that differs is a marker inside a held tail from before the
  terminal began bracketing, which is a marker inside an OSC payload and was never
  a paste a terminal wrote. Measured end to end, 1,000,000 units in 1 KiB reads
  went from 1.4s to 2ms, and 4,000,000 from 23s to 9ms.

  **It stays unbounded in size, and that is decided.** A string held with a
  query outstanding has no limit: `HELD_LIMIT` exempts it and nothing else
  replaced it, as was true before SIG-439, and SIG-550 made it cheap to hold
  rather than bounded. It is held until a terminator arrives, the query's own
  deadline settles it, or the key timer flushes it where no query is
  outstanding, so the memory is whatever the terminal sends inside that window.
  A cap would have to say what a string past it is -- released as an `unknown`
  key as the other sequences are, which types its payload into the focused
  field, or dropped, which needs a way to discard a string until its terminator
  -- and neither is free. With the cost linear there is no measured harm left
  for a cap to answer, so on 2026-11-22 it was left unbounded on purpose, and
  `PASTE_LIMIT`'s 32 MiB is the figure to start from if a real source of
  unbounded input ever turns up. Do not add one without that.

  **At the cap the tail is released as keys, not dropped and not made text.** A
  tail longer than `HELD_LIMIT` is read as final, the reading `expire()` gives a
  tail nothing followed: a run of `ESC` is one Alt-Escape and an unfinished CSI is
  one `unknown`, each carrying every byte it took in its `sequence`, so nothing
  is lost and nothing becomes a typed character. This is the precedent
  SIG-402 set for a paste -- handed over as what it was, with what follows read
  fresh -- with the difference that a paste is content and this is a key that
  never finished. The cost is the one `ESCAPE_TIMEOUT` already accepts: a
  sequence cut where it did not end, so the remainder of a CSI parameter run
  arrives as keys, typed into a focused field a character at a time. Held rather
  than released early would make the next read cost the square again, and that
  trailing run is the garbage the cap exists for. The cut is made by the read
  that crosses it, so a run arriving in one read larger than the limit is
  released at once instead of waiting fifty milliseconds.

  Pinned by counting the characters `pendingTail()` is asked to read, summed
  over every read, in `test/input/held-limit.test.ts`: a count rather than a
  clock, because a threshold in milliseconds flakes under the load the suite runs
  in. It asserts the per-read bound, that twice the run costs about twice the work
  for both a held `ESC` run and a held CSI parameter run, and that the cut
  changes nothing at the limit and releases one key past it. Sabotaged by
  removing the cut: five of the eight fail, the key-stream ones among them.

  The held string is pinned the same way, under "an unterminated control string"
  in that file: the characters `pendingTail()` and `hasStringEnd()` are asked to
  read, for an OSC, a DCS, an OSC under Alt and one under a run of `ESC`
  (1,000,983 for a million units where the walk was 489,218,631), the characters
  `indexOf()` is asked to read for the paste marker, and the same keys and replies
  as the whole stream at every one or two places the reads could split --
  `ESC` and `\` included. Sabotaged four ways, each failing what it should and
  nothing else: no resume, the whole string searched, `consume()` searching all of
  `held`, and no byte of overlap; and a fifth, ignoring the `strings` the string
  was held under, which only the test of a query that settles between two reads
  catches.

  `heldEdge` and `heldString` mean something only while `held` is not empty, and
  `expire()`, `consume()` and `stop()` empty it without touching them, so the
  `held !== ''` in the resume's condition and in `consume()`'s `lead` are what
  stop a flushed tail being continued. Each has its own test, found missing by
  review (a stale `heldString`, a flushed string resumed, a stale edge making a
  paste start): neither was reached by a stream that ends in an expiry.

- **A paste is offered to the tree before the router's own handlers, which is
  the mouse's order and not the keys'.** `Element.onPaste` on the focused element
  and then on each ancestor, and `onPaste()` sees what none of them stopped; what
  nothing stops is typed in as before. Bindings go first for keys because a
  focused input must not swallow Ctrl-C, and a paste has nothing of that shape --
  content cannot quit anything. What the other order cost was concrete: an
  app-wide handler registered at startup took a paste meant for a text field the
  app opened later, and inside a modal that handler is one _under_ the dialog
  (SIG-215). A router handler is now the fallback for a paste nothing focused
  wanted, the way `onMouse()` is for a report the tree did not claim. Nothing in
  the package set `onPaste` on an element before this, so no existing behaviour
  moved. What it leaves open: a prompt run over a **borrowed** router takes its
  paste through `onPaste()`, so a text field focused in the app's tree under it
  would take the paste first -- the keys are the prompt's, by its binding, and
  the paste is not.
- **A router puts back only the raw mode it turned on.** `setRawMode()` reports
  whether it was the call that changed anything, which is the rule `hideCursor()`
  and `enableBracketedPaste()` already follow -- a prompt inside a full-screen app
  that is already raw must not take the app out of it when the prompt is
  answered, because the app is still reading keys and what it gets back is a
  cooked stream that echoes.
- **One thing owns stdin, and a prompt will borrow it.** `PromptOptions.router`
  is what makes the rule true in an app that prompts: an app that already has a
  router -- a full-screen one, which needed one to have a focus ring at all --
  hands it over, the prompt binds to it, and the prompt takes only its own
  handlers back off. A prompt with no router builds one, which is correct only
  because nothing else is reading at the time; that is the ordinary case and it
  is not every case, and two prompts at once over two routers would both read
  every key.
- **The stream ending is the router's to report, for the reason keys are.** A
  prompt waiting on a key has to be told when none will ever arrive, or it waits
  forever -- and that is a question about stdin, which the router owns. A
  listener of its own for that one event would be the private stdin handling the
  router exists to replace, kept alive for a single case. `onEnd()` fires for the
  stream ending and for it erroring, since what a caller does about either is the
  same thing.
- **A router stopped over a failed stream reports the failure and guards the event
  still on its way.** SIG-276, review round 2. `destroy(err)` sets `destroyed` and
  `errored` at once and emits `'error'` on `nextTick`, so a router stopped in
  between -- `runApp()`'s teardown runs on a microtask, which is exactly that gap --
  took its listener off an error already in flight. The emit found nobody, and an
  `'error'` with no listener is an uncaught exception: a CLI crashed after its
  screen was back, on the way out of a quit it handled. So `stop()` asks whether the
  stream was destroyed with an error its own listener never heard **and did not
  already carry when this router attached**, and if so does two things. It tells `onEnd()`, **last**, with everything else put back -- raw mode
  included, so a handler writing the error writes it to a cooked terminal -- because
  the stream failed while this router was listening and only the event was due
  later, so the failure is the router's to report as it would have been a tick
  sooner. And it leaves a guard on `'error'` that takes itself off when the emit
  arrives, which is the terminal's `EPIPE` rule in `src/terminal`: put back what you
  attached, and not while what it was there for is still in flight. Not a listener
  left on for good, which is the leak that rule was written about.

  **Whether the error is in flight is a fact about the stream, and the first
  version kept it per router.** `errored` stays set after the event, so a router
  attached to a stream that had already failed -- the next app over the same stdin,
  the next prompt -- read the same `errored`, had heard nothing, and claimed it: it
  re-reported an error that had ended somebody else, beat that app's own `exit(0)`
  with a 1, and left a guard for an emit that was never coming again. That guard
  then swallowed a genuine later `'error'`, and on `process.stdin`, which lives as
  long as the process, one accumulated per router until the max-listeners warning.
  So a router records at attach whether the stream already carried an error, and
  never reports one it did. And the guard is one per stream, kept in a
  module-level `WeakSet`, because there is one emit and every listener sees it:
  two routers that were both listening are each told -- each would have heard it a
  tick sooner -- and leave one guard between them.

  **"Carried at attach" is not "already emitted", and the fourth review round
  found the router that confused them.** One attached in the turn between a
  `destroy(err)` and its emit -- with no earlier router, so nothing had put a guard
  up -- was the emit's only listener, and its `stop()` took that listener off and
  left no guard: the crash, back, for an app started on a stdin that had just
  died. So the two questions are answered separately. **Told** is about when the
  stream failed: never for an error carried at attach, and the router's own
  listener ignores that error's emit too, so a router attached after a failure
  gets the same answer -- not told, its own code -- whichever side of the emit it
  stops on. **Guarded** is about whether the emit is still to come: known at once
  where a router saw it go by (a second `WeakSet`), and otherwise by a
  `process.nextTick` queued at attach, which runs after `destroy()`'s own because
  that was queued first -- no stream internals asked. Its limit is one-sided: a
  router that attaches after an emit no router saw and stops in the same turn,
  before its tick, leaves a guard nothing will take off -- at most one per stream,
  because of the first set, and transparent, below.

  **The guard comes off with its own error and no other.** It used to come off with
  the first `'error'` of any kind, so a different one in that tick -- including one
  an `onEnd()` handler raised from inside `stop()` -- spent it, and the destroy
  error then crashed. A different error is passed through as though the guard were
  not there: rethrown from the emit where the guard is the only listener, which is
  what the emit does with nobody listening, and left to the other listeners where
  there are any. Swallowing it was the alternative, and it hides a real failure
  behind a mechanism that exists to stop one crash.

  **`onEnd()` runs every handler, and what they threw goes on once they have** --
  one error as itself, several as an `AggregateError`, which is the signal graph's
  `raise()` and the owner tree's rule. It is called from inside `stop()`, and
  `stop()` from inside somebody's teardown, so a handler that threw used to cut the
  loop and that teardown short together: `runApp()` lost its `restore()` and never
  settled `exited`. Rethrown rather than swallowed, because the router has nowhere
  to report it and the caller of `stop()` does; and every error rather than the
  first, because the first alone dropped the others without a word. `runApp()`
  opens the aggregate up and reports each error once, as itself.

  What is **not** guarded is a stream destroyed after `stop()`: that error belongs
  to whoever reads the stream next, and the router has let go of it as it found it.
  Nor is a stream nobody destroyed -- a paused stream reads nothing, so it raises
  no read error of its own. `destroyed` and `errored` are optional on
  `InputStream`, and a stream without them is never guarded, which is the old
  behaviour. Pinned in `test/input/input.test.ts`, and through the runner in
  `test/renderer/app.test.ts`, which also starts a second app over the failed
  stdin both after the emit and in the turn before it.

- **Resize is the router's to carry and the renderer's to mean.** The event
  belongs with the other one a terminal produces, so an app subscribes in one
  place for the two halves of one frame. What it _means_ -- re-evaluate the width
  and height media queries, re-lay out, repaint whole rather than diff against a
  grid that described a different screen -- is a frame's, and is deliberately not
  decided here.
- **A handler set is dispatched over a copy _and_ a membership check, because
  the two directions want opposite things.** A handler registered while an event
  is being dispatched does not receive that event, and one removed during it is
  not called -- and a bare `for..of` over the `Set` gives only the second, while a
  snapshot on its own gives only the first. Without the copy, a component that
  binds a key in response to being focused has that new binding see the very key
  that focused it, and whether it does depends on where in the iteration it
  joined. Without the check, the copy re-runs a handler that has just
  unsubscribed: a one-shot binding fires twice, and a dialog torn down by Escape
  still hands Escape to the handlers it was tearing down. The rule reads as the
  copy alone right up until it is written down, which is how the terminal's
  resize notify came to carry a comment justifying the snapshot by the one case
  the snapshot breaks -- both are fixed, and both halves are pinned by a test
  that fails when either is removed. Bindings, paste handlers, resize handlers,
  and `Terminal.onResize()` all say it the same way. See
  `test/input/input.test.ts`.
- **The mouse is the router's too, and the Kitty keyboard protocol is what is
  left of that list.** Two decisions were taken in advance so that the mouse could
  be added without either layer moving -- the event type is `KeyEvent` rather than
  `Event` so a mouse event could join it, and `:hover` parsed and matched nothing on
  the explicit ground that the selector engine must not assume it never will -- and
  both held. The Kitty protocol is the same shape of answer, opt-in by query, and
  is now read and asked for (SIG-854): see "Reading Shift-Enter" below.
- **A binding is a key or a sequence of them, and the order between the two is
  the Ctrl-C guarantee.** `bind(fn)` sees every key before anything else does;
  `bind('g g', fn)` is consulted after every one of those and before the focused
  element. "Key sequences" below has the trie, the pending state, the two
  deadlines and why the alternatives to that ordering are worse.
- **A handler that throws is the router's to catch, once per entry, and where it
  goes is the caller's (SIG-524).** Every handler an app writes -- a binding, an
  `onKey` or `onMouse` on an element, a fallback, a sequence, `onMouse()`,
  `onPaste()`, `onResize()` -- is called from inside the stream's `data` listener
  or one of the router's timers, so a throw nothing caught was an uncaught
  exception over a terminal on the alternate screen with the cursor hidden and the
  mouse reporting: the message went to a screen the process was about to leave, and
  nothing ended the app or settled `exited`. The policy is the one `runApp()` already has for a frame
  that throws -- the terminal goes back, the error is reported once, the app ends
  with 1 -- rather than a third rule: reporting and carrying on was refused because
  an app whose handler threw has no known state, and the renderer's own reason is
  that a failure that carried on would throw the same thing thirty times a second.
  The router cannot end an app, so `InputOptions.onError` is where the throw goes,
  and `runApp()` is what hands it one. `route()` (a key, and a mouse report, which
  arrives through it), `flushPaste()`, a sequence's deadline and each `onResize()`
  handler are the four entries and each has one `catch`, so a new handler site
  inside any of them is covered and a new entry from outside is the thing to
  check. A throw ends that event's delivery -- an element's `onMouse` that throws
  does not bubble to its ancestors -- and the router goes on with the rest of the
  read, since which handler comes next is not what failed.

  **Without `onError` a throw escapes as it always did**, which is a choice and not
  an omission: a bare router has nobody to report to, and a caller that wants a
  different answer asks for one. The one thing that
  reads that escape is a test's: the timers' callbacks (the Escape hold, a
  sequence's deadline, the paste timeout) are armed through `timed()`, which hands
  a throw to a function on the **stream** under
  `Symbol.for('@ttylabs/sigil/input/timer-error')` where `createTestTerminal()`
  put one, and rethrows otherwise -- so a **new timer** is armed through it too
  (SIG-631; the reasoning is in `src/testing/AGENTS.md`, and the function is `src/util/timed.ts`'s, which the components whose timers call app code share, SIG-642). **What it does not cover, stated rather than left
  to be found:** a handler that returns a promise which rejects -- the router never
  looks at a handler's return value, so an `async` `onSelect` fails as an unhandled
  rejection, and the handler's own `catch` is where that is dealt with; and
  `onEnd()`, which is called from the stream's `end` and `error` listeners and from
  `stop()`: `stop()` raises what its handlers threw, by the rule recorded under "A
  router stopped over a failed stream", and the listeners hand it to `handOver()`
  (SIG-697, below). A failure `runApp()` was holding when its component
  body then threw is not reported either: the body's error is what the caller gets.
  `feed()` is not an entry of its own. It reaches
  `route()` and is guarded there, so a throw from a handler a handler fed is
  reported at that event and is not rethrown through the `feed()` call.

  **An `onError` that throws is handed to `handOver()`, and does not escape
  (SIG-693).** This used to say it "is not caught again, which is the router's rule
  for every callback it hands a failure to" -- and it was not, so a standalone
  `createInput({ onError })` whose handler threw raised from the stream's `data`
  listener, a paste's flush, a sequence's deadline timer and a resize listener,
  every one of them an entry with nobody on the stack. Reproduced with all four
  before the change (the plain `Error` `onError` threw came
  out of `feed()`, `vi.advanceTimersByTime()` and `term.resize()`), and `runApp()`
  was never affected because its handler catches its own. `failed()` is the same
  "no caller, no raise" rule the effect scope (SIG-660), the renderer's frame
  (SIG-674) and the prompt (SIG-683) already follow, and it asks the one function
  that writes it, `handOver()` in `src/signals/effect.ts` -- imported from there
  rather than from `renderer/`, since `input` sits below the renderer and the
  signals layer is where the function is defined and where this module already
  imports `State` from. What reaches stderr is `Error in input: <what the handler
  threw>`, then `Error in input error handler: <what onError threw>`, and the exit
  code is set to 1 if it was not already; an `onError` that rethrows what it was
  given is one line. The router goes on with the rest of the read, as it does for
  an `onError` that returns. **`onEnd()` was still outside the rule, and is inside it now (SIG-697),
  below.** **Without `onError` it is unchanged**: the throw escapes, for the reason
  above. Pinned in `test/input/input.test.ts`.
  What `runApp()` does with it is under "Running an app: `runApp()`" in
  `src/renderer`. Pinned in `test/input/input.test.ts` and
  `test/input/mouse-router.test.ts` for the router and `test/renderer/app.test.ts`
  for the terminal being given back.

  **An `onEnd()` handler that throws, from the stream's own listener, is handed
  over as well, and `stop()` still raises (SIG-697).** The sentence above left it
  out, and it was the same hole: `ended()` ran every handler from `onStreamEnd` and
  `onStreamError` and raised what they threw, which out of an event emitter is an
  uncaught exception -- a CLI crashing on its own stdin closing, over whatever
  screen it had. It is `endAll()` now, which runs the handlers and **returns** what
  they threw, and its two callers differ in the one way that matters: the listeners
  hand each error to `handOver()` (`reportEnded()`), because nothing called them,
  and `stop()` raises, because somebody did. Each error is its own call rather than
  one aggregate, as `failed()` makes it, so an `onError` hears them one at a time
  and the default writes a line for each: an aggregate's message says only that
  several threw. **The handler is `onError` where there is one, and a rethrow where
  there is not** -- unlike `failed()`, which raises without one, because `failed()`
  has an entry that may be a caller's (`feed()`) and these two do not. `handOver()`
  over a rethrow is the default report, one line `Error in input: <what it threw>`
  and the exit code set to 1, so a bare router no longer crashes on it. Through
  `runApp()` that means an `onEnd()` handler of the app's that throws as stdin ends
  is a failure of the app like any other handler's (its `onError` ends it with 1),
  where it used to escape -- the first failure only, as for any handler: `runApp()`'s
  own `onEnd()` is registered first, so for a stream that _errored_ it has already
  recorded the stream's failure and an app handler's throw after it is dropped
  with the other failures that follow the first, where for a clean end it is the
  failure. Pinned in `test/input/input.test.ts` and, for `runApp()`, in
  `test/renderer/app.test.ts`.

  **`stop()` runs every step and raises what failed once the last has run
  (SIG-699).** It ran them in a row with no protection, so a terminal write that
  threw -- the bracketed-paste reset on a closed stream, which is the ordinary case
  -- skipped everything after it: mouse tracking left on, hover highlights left
  drawn, and the stream failure `stop()` was about to tell `onEnd()` about lost.
  `stop()` is called from somebody's teardown, which a throw also cut short. The
  order is unchanged and is the one the steps are written in -- the paste's end,
  the sequence, raw mode off, the paste reset, the mouse reset, the hover states,
  and `onEnd()` last, so that a handler writing the error writes it to a cooked
  terminal -- and each is attempted whatever the one before it threw. What they
  threw goes through `raise()` once, with what the `onEnd()` handlers threw in the
  **same flat list**: a write that failed and a handler that threw both reach the
  caller, once each, as one `AggregateError` where there are several, which
  `runApp()`'s `finish()` opens up and reports one at a time as it already did for
  the handlers alone. The aggregate's message is `Errors in onEnd() handlers` when
  only handlers threw, which is what it always said, and `Errors while stopping the
  input router` once a step did. Not guarded, and left alone: the listeners coming
  off and the guard going on, which write nothing. Pinned in
  `test/input/stop-fails.test.ts`. The mounted component's `stop()` is the same
  rule in `src/components/mount.ts` and is recorded under "A prompt whose terminal
  write fails" in `src/components`.

- **`createInput()` is split along its two narrowest seams, and the rest is one
  closure on purpose until somebody has a reason** (SIG-398). It was one function
  of about 2,400 lines holding five state machines that talked through shared
  `let`s -- sequences, focus, the mouse, paste, and the terminal's replies -- and
  nothing in it could be tested without building the whole of it over a stream.
  The two that had the narrowest interfaces came out, each as a factory taking an
  explicit context, each in a module of its own, each with a test that builds no
  router:

  - `sequence-matcher.ts` is **`createSequenceMatcher()`**: the pending
    sequence, its one deadline, and the step that offers a key to the trie. It
    owns the trie (`bind()` is `addBinding()` over it) and the `sequence` signal.
    Its context is three things, which is the whole of what the closure read: the
    router's `stopped`, asked after every handler a sequence runs; `timed`, the
    wrapper a timer's callback goes through; and `failed`, where a throw from the
    deadline goes. `sequenceTimeout` rides in the same object and is normalised
    **in the module**, so the fall-back and the clamp are asserted on the unit.
    `SEQUENCE_TIMEOUT` moved with it and is re-exported from `index.ts`, which is
    where it is still named.
  - `replies.ts` is **`createReplies()`**: the set of outstanding queries, the
    claiming of a decoded sequence as a reply, and `query()`. Its context is
    `stopped`, `write`, and **`idle()`**, which it calls when the last query
    settles. That one is the only call back into the reader: a control string held
    on a query's behalf goes back on the key timeout, and that is the reader's
    tail and the reader's timer, so the decoder says _when_ and the router does
    it. The reader asks two things of it, `decoding()` and `outstanding`, and is
    handed one back.

  **The context is not `{ dispatch, schedule }`**, which is what the ticket
  suggested before anybody had read what the closure used. Neither unit
  dispatches a key -- the matcher is handed one and says whether it claimed it --
  and a `schedule` would have been a second way to say `timed`, which already is
  the rule `util/timed.ts` owns. The shape follows what the code read.

  What stayed in `createInput()` was deliberate and was the follow-up list rather
  than an oversight -- and **SIG-786 and SIG-787 took all of it but the router
  object that wires them**, in the three entries below: **the chunk reader** (`consume()`, `keys()`, the held tail and
  its escape timer, `expire()`), which is interleaved with the paste markers and
  cannot come out without the paste; **paste**, **the mouse** (hover, capture,
  routing), **focus**, and the router object that wires them. The decoder was not
  the reader on purpose -- "terminal-reply decoding" in the ticket is the half
  that decides _whether a decoded sequence is somebody's reply_, which has a
  narrow interface, and not the half that decides _where a read ends_, which does
  not. `test/input/sequence.test.ts`, `capabilities.test.ts` and the rest were
  **not edited** in the move, and are the proof it changed nothing; the two new
  files pin the units' own contracts. `render()` in the renderer has the same
  shape and is not touched.

- **The chunk reader and bracketed paste are one module, `chunk-reader.ts`**
  (SIG-786), and the two came out together because they cannot be separated: the
  start marker flushes the key held in front of it and the end marker hands
  control to handlers before the bytes after it are read, and `closeOut()` is
  what keeps either from reading past the other. **`createChunkReader()`** owns
  the held tail and its edge, whether the tail is a control string, the reply
  wait's start, the paste being held with its tail, length and idle timer, and
  the escape timer; its functions are `consume()`, `keys()`, `armExpiry()`,
  `expiryFor()`, `expire()`, `releasePaste()`, `endPaste()`, `closeOut()` and
  `flushPaste()`, moved without a line of them changing but the name by which
  each reaches the router. Its context is seven things, which is the whole of
  what the closure read:

  - `stopped()`, asked between keys and between chunks;
  - `bracketed()`, which is `terminal.bracketedPaste` and is asked of the
    terminal on every chunk and not of the router, for the reason the line in
    `consume()` gives;
  - `timed`, the wrapper a timer's callback goes through, and `failed`, where a
    throw from a paste's delivery goes;
  - `route(key)`, which is the router's `route()` and so is where a reply, a
    mouse report, a binding and the focused element are tried;
  - `deliverPaste(text)`, which **stays in the router**: it reads the focus,
    `pasters` and `dispatch()`, and is the half of a paste that is about who
    receives it. The reader keeps `flushPaste()`, the catch around it, because
    what a paste's delivery throws goes to `failed()` and not back through a
    `write()`;
  - `replies`, the decoder, which the reader asks `decoding()`, `outstanding`
    and `settleSatisfied()` of. The two are built in the order decoder, then
    reader, with the decoder's `idle()` reaching the reader lazily, because each
    needs the other and neither is called while the router is being built.

  What the router asks of the reader is `consume()` for a chunk and for `feed()`,
  `holding` for the held-keys probe, and `discard()` and `endPaste()` for
  `stop()`, which are the three lines it used to write over `timer`, `held` and
  `endPaste` directly, in the same order. `idle()` is the one call back from the
  decoder (SIG-398's seam) and is the reader's because it is the reader's timer.
  `ESCAPE_TIMEOUT`, `PASTE_TIMEOUT`, `PASTE_LIMIT` and `HELD_LIMIT` moved with
  the code that waits on them and are re-exported from `index.ts`, where they
  are still named, the way `SEQUENCE_TIMEOUT` is. `test/input/chunk-reader.test.ts`
  builds a reader over a function that records its keys and a fake clock, and
  none of `input.test.ts`, `held-limit.test.ts`, `capabilities.test.ts` or the
  rest was edited, which is the proof the move changed nothing.

  Two things the sabotage pass showed and the unit does not pin, both
  equivalent rather than missed. The `if (stopped)` at the top of `consume()` is
  covered by the loop condition and the check after it, so removing it changes
  nothing; it is kept because it is the sentence the comment above it says. And
  reading the keys before a start marker as `final` is redundant with the
  `closeOut()` after it, which flushes whatever they left held on
  `ESCAPE_TIMEOUT`'s reading before the paste begins -- what makes the order right
  is that `closeOut()` and `final` are each enough, and the test that pins the order fails only when both go.

- **Focus is `focus-ring.ts`, and it takes the tree and one thing to tell**
  (SIG-787). **`createFocusRing()`** owns the `current` signal, the move
  (`writingTo`, `moves` and the `moveFocus()` call with its three steps), the ring
  and `step()`, `lastIndex`, and the repair `reconcileFocus()` -- and, with them,
  the module-level helpers that say what is drawn and what a Tab stops on
  (`focusables()`, `ringPosition()`, `hidesItself()`, `displayed()`, `attached()`),
  which nothing else in `index.ts` read. `FocusRing` moved with it and is
  re-exported from `index.ts` as a type, so that the module does not import the
  one that imports it. Its context is three things, and they are the whole of what
  the closure read:

  - `root`, the tree the ring is walked over;
  - `hiddenBySheet`, read off the context **at each use** and not once at build,
    because the router's own `opts.hiddenBySheet` was read at each use; the router
    hands it over as a getter on `opts`;
  - `clearSequence()`, which is the matcher's `clear()`: a half-entered sequence
    does not survive a move of the focus, and the matcher is the other module.

  What the router asks of it is `focus`, which is the router's public `focus`,
  and `reconcile()`, which a key, a paste and `router.reconcile()` ask. `current`
  is `focus.current`. `test/input/focus-ring.test.ts` builds a ring over an
  element tree and a counter standing in for the matcher; none of `input.test.ts`
  was edited. Compared by identity there, through `same()`: `toEqual()` on an
  element does not see its private fields, so `toEqual([early, last])` passed with
  the order reversed, which the sabotage pass showed.

  One mutant the unit does not kill, and that is equivalent rather than missed:
  `attached(at, root)` in `step()` only separates an unmounted element from one
  that hangs off the root and is not a Tab stop, and for the unmounted one
  `ringPosition()` answers `0` because it is not in the document order -- which is
  exactly where the start-over branch lands.

- **The mouse's routing is `pointer.ts`, and `mouse.ts` stays the grammar**
  (SIG-787). **`createPointer()`** owns the chain under the pointer (`hovering`),
  the capture (`pressed`), the probe latch (`locating`), the router-level mouse
  handlers (`mousers`), and the functions that turn a report into events:
  `routeMouse()`, `deliver()`, `bubble()`, `setHover()`, `overhear()`,
  `relocate()`, `onCanvas()`, `common()`, `focusFromPress()` and `takeMouse()`.
  The event types (`MouseEvent`, `MouseHandler`, `MouseSurface`, `MouseOptions`)
  moved with it and are re-exported from `index.ts` as types. It is called
  `pointer.ts` and not `mouse-router.ts` because `test/input/mouse-router.test.ts`
  is the existing suite for the router's mouse and a second file of that name would
  say the move had replaced it. Its context is five things, which is the whole of
  what the closure read:

  - `mouse`, the options the router was built with, **or `undefined`**: a pointer
    is built for every router, as the closure always carried the guards, and
    without options it claims a report and routes nothing;
  - `root`, the tree a report is hit-tested against;
  - `stopped()`, asked before a probe is sent;
  - `cursor()`, which asks the terminal where the cursor is and is
    `queryCursor(router)` in the router -- the canvas learns where it sits by
    asking through the router, which owns stdin;
  - `focus(element)`, because a press that nothing stopped focuses the nearest
    focusable element under it, which is the one write the mouse makes outside
    its own state.

  What the router asks of it is `take()`, which `routeKey()` tries after the
  reply decoder and before the dispatch, `onMouse()` for `InputRouter.onMouse`,
  `hovered` for `InputRouter.hovered`, `locate()` for the one probe a router sends
  as it starts, and `forget()`, which is the three lines `stop()` wrote over
  `hovering` and `pressed` and hands back who was hovered so that `stop()` still
  clears each `:hover` under its own `attempt()`. The tracking mode itself
  (`enableMouse()`, `disableMouse()` and `hadMouse`) stays in the router: it is a
  terminal write with a restore order, and the pointer writes nothing.
  `test/input/pointer.test.ts` builds a pointer over an element tree and a canvas
  that is a plain object; none of `mouse-router.test.ts` was edited.

  One mutant the unit does not kill and that is equivalent: `setHover(inside ?
  ancestry(under) : [], ...)` -- `under` is already `undefined` off the canvas, so
  the `inside` conjunct is the same answer said twice, which the click's own
  comment records for its own guard.

### A listener at each move of the focus (SIG-1371)

`input.focus.current` is a `FocusSignal`: a `State` with `onMove(listener)` on it, which
calls the listener once per move the ring commits, with the element that had the
focus and the one that has it, and returns what removes it. A signal is read at most
once per frame by anything that reacts to it, so two Tabs before a frame are one
change of value to an effect and two moves to the person pressing them; the form's
`touchOnLeave()` is the reader that needed the second (see "Every field left is
touched" in `packages/sigil/src/form/AGENTS.md`). It is a subclass of `State` rather
than a second thing handed beside it, so `input.focus.current` is still the one
object an app already passes and nothing it wrote changed; and it is `/form`'s
structural `FocusSource` rather than a type `/form` imports, which is how the input
stack stays out of that entry.

- **Called at the commit, with the focus that really moved.** In the `then` step of
  `moveFocus()`, after `current.set()` and before the scroll into view and before any
  `onFocusChange` is told, so a listener reads `current` and finds the new element and
  writes an ordinary state. The previous element is read off `current` before the
  write and **not** off `focus()`'s own `previous`, which is the element a move this
  one superseded was writing towards: a mark callback that moves the focus while
  `one -> two` is written makes it `one -> three`, and `two` never held the focus, so
  nothing is announced for it. `should name the element that really had the focus when
  a move was superseded` fails with `previous` put back.
- **One call per move, not per frame and not per value.** A `focus()` onto the
  element that already has it returns before anything, as it always did, so it says
  nothing -- and so does a superseded move that ends where the focus already was
  (`one -> two`, with the mark callback putting it back on `one`): `was !== element` is
  asked at the commit, because `focus()`'s own early return compares against the
  element the open move is writing towards. A handler of `onFocusChange` that moves the focus on makes a move of its own
  and is announced in order.
- **Every listener is called, and what they threw is raised after.** `lastIndex` is set
  before the listeners are called and the scroll into view runs after them, in a
  `finally` and only if no move began meanwhile: a listener's own bug cannot skip the
  scroll, a listener that moves the focus leaves the ring's position and the scroll on
  what it moved to, and an `onScroll` handler that moves the focus is announced after
  the move it was scrolled for rather than before it, with `current` still agreeing
  with the call. What a listener threw and what the scroll threw are raised
  together, one bare and more as an `AggregateError`, so neither hides the other. What was thrown is raised the way `moveFocus()` raises everything else, once the
  move is whole.
- **A move a listener makes is queued, and told after the one being told (SIG-1374).**
  SIG-1371 announced it at once, which was recorded here as a limit: a listener
  registered after the one that moved the focus heard the nested move before the move
  it was moved out of, and listeners that kept moving the focus round a cycle ran out of
  stack, where `onFocusChange` is queued and bounded by `MAX_TELLS`. Both limits are
  gone, by the same shape `focus.ts` in `src/element` has. `announce()` appends the
  move to a queue and, if a drain is already running, returns: the drain tells every
  listener the first move, then the next, so every listener hears the moves in the order
  they **committed**, the nested move after the whole of the one that made it. What a
  move is told is fixed at its commit -- the `was` read off `current` before the write
  -- so a move queued behind others still names the element that really had the focus
  then, and `current` has by the time it is told moved on, which is the same thing
  `onFocusChange` says of its own queue. The list of listeners is copied
  for each move rather than for the drain, so a listener that stops itself or another
  takes effect from the next queued move on.

  The bound is per element moved to, `MAX_ANNOUNCEMENTS` (100) in one drain, for the
  reason `MAX_TELLS` is per element: a chain that only moves on announces each element
  once however long it is, where a cycle announces the same one again and again. Reached,
  the moves still waiting are **dropped** -- listeners miss them, as an element
  `onFocusChange` gave up on is forgotten -- and the drain raises `SIGIL_FOCUS_MOVES_UNSETTLED`
  among what the listeners threw. It is a code of its own and not `SIGIL_FOCUS_UNSETTLED`,
  whose guide is about `onFocusChange` handlers and whose fix it would misdirect. The
  drain is released in a `finally`: a latched queue is silent, every later move committing
  and telling nobody.

  What the queue does not change is the order of the commit itself. A nested move
  commits inside the listener that made it: `current`, `lastIndex` and its scroll into
  view all happen then, so the scroll of a nested move runs **before** that move is
  announced -- the one place SIG-1371's "announce, then scroll" reads the other way round,
  and only for a move made from a listener, whose caller asked to move there and has no
  announcement to wait on. The outer move still scrolls after it was announced, and not
  at all when a nested move superseded it. Errors are raised the way they were: what every
  listener of every queued move threw, and what the scroll threw, together.
  `should tell every listener the moves in the order they committed`, `should stop
  listeners that move the focus round a cycle` and `should announce moves again after a
  cycle was stopped` hold it, sabotaged by letting a nested `announce()` drain at once, by
  raising the bound, by keeping the queue and by never releasing the latch.

- **Disposal is the subscriber's.** There is no owner in the input stack to dispose a
  listener, so `onMove()` hands back its unsubscribe, which is what `onCleanup()` is
  given.

### Key sequences

A binding was one key, so `g g`, `Ctrl-X Ctrl-S` and a leader key were all
unexpressible. `src/input/sequence.ts` is the grammar and the trie,
`InputRouter.sequence` is the pending state, and the whole of the router's half
is one step inside `dispatch()` between the function bindings and the tree.

SIG-112 was two halves and is now one: the **command palette** went to
SIG-134, because sequences were fully specified and are a prerequisite for a
palette anyway, while the palette had an unresolved packaging question --
runtime or `sigil add` -- that deserved deciding on its own terms. Which is
also why there is no description and no group on a binding: whether bindings
are _listable_ is the same question about the same registry as the palette's,
and deciding it twice is how the two come to disagree. SIG-134 decided it and
**refused** it, under "Bindings are not listable" in `src/components` -- so
the absence here is settled rather than pending.

- **A function binding sees every key, and that is the Ctrl-C rule.** The order
  is function bindings, then the trie, then the focused element, then the Tab
  default -- so **no keystroke whatsoever can make a function binding
  unreachable**, which is the sentence this file already carries about a focused
  input said again about a half-entered sequence. It is the ordering that
  guarantees it rather than anything about Ctrl-C, which is what makes it
  checkable: `should not eat ctrl-c, which a binding sees before any of it` feeds
  a `g` that really is pending and then the abort.

  The two alternatives were both considered and both are worse. **Excluding
  Ctrl-C from sequence consumption** fixes the named instance and not the class:
  it is a special case for one key, it leaves `q`, Ctrl-D, Ctrl-Q and Escape --
  which are how most apps are actually quit -- exactly as swallowable, and it
  makes `ctrl+c ctrl+c` unbindable for an app that wanted a confirm-to-quit.
  **Any bound key winning over a pending prefix** is worse still: `g` bound and
  `g g` bound means the lone `g` would win every time, so the disambiguation the
  ticket is about would be deleted to protect one key, and `<leader> f` would be
  unenterable in any app that also binds `f`. That is the feature being removed
  rather than guarded.

  What the trie guarantees instead, stated positively: **a pending sequence
  claims a key only where the app bound a continuation on it.** Anything else
  ends the sequence and is then offered from the root, so it reaches the
  focused element and the Tab default exactly as it would have. So nothing is
  swallowed that the app did not itself name -- and the one case that _is_
  swallowed, `g ctrl+c`, is the app having written Ctrl-C as the second key of a
  sequence, which it chose. `should claim ctrl-c only where the app bound it as a
  continuation` pins that rather than leaving it to be discovered.

- **And a key that reached the trie and did not continue the sequence _answers_
  the question the deadline was waiting on, rather than throwing it away.** `g`
  bound and `g g` bound, `g` then `x`, means `g` -- which is what vim does and
  the only reading that does not silently lose a keystroke the user deliberately
  made. The first version discarded the pending `g`, so the deadline became the
  **only** way to reach a bound `g` rather than the fallback for when nothing
  follows: pressing anything at all inside half a second lost it. Found by
  following a review finding about unbinding mid-wait down to the commoner case
  underneath it, which is the shape worth recording -- the reviewer's own case
  needs a disposer called mid-sequence, and this one needs two ordinary keys.

  At the node reached and no further. Committing an **ancestor** would mean
  deciding that the keys after it were spent on nothing and then saying what
  becomes of them, which is a typeahead replay rather than a rule -- so `g` bound
  and `g a b` bound, pressed `g a x`, commits nothing, exactly as before. Escape
  and Backspace sit **above** this rather than below it, which is the whole
  distinction: those are the user saying "forget it", where a key is the user
  saying which of the two they meant. So does a key a function binding
  **stopped**, for a second reason as well as that one -- it never reached the
  trie, so the question is still open, and something else has claimed that
  keystroke, so running a binding of ours in the same breath is not what anybody
  asked for. All four are pinned.

- **A key a function binding _stopped_ ends the pending sequence, and only a
  stopped one.** Something else acted on that key, so a `g` after it must not
  complete `g g` across it -- the user typed `g`, then a key that did something,
  then `g`. Found by the first run of the tests rather than by reasoning: the
  Ctrl-C test asserted the sequence was gone and it was not, because a stopped
  event returns before the trie is reached. Only where the binding _stopped_ it,
  because a binding that merely watches every key -- which is what a keystroke log
  or a redraw-on-keypress is -- has observed rather than acted, and cancelling
  there would make a sequence unenterable in any app that has one.

- **The deadline is ten times `ESCAPE_TIMEOUT`, because the asymmetry points the
  other way.** That one waits for _bytes from a terminal_, which arrive in
  microseconds unless the link is slow, and its failures are "too short types a
  stray character into somebody's answer, too long makes Escape feel late". This
  waits for _a human finger_, two orders of magnitude slower, and its failures
  are: too short and a deliberate `g g` fires `g` twice, which is the silent wrong
  action and the half that entry is written to protect against, while too long
  makes a bound `g` feel broken, which is the annoyance half. Fifty milliseconds
  would fire `g` twice for essentially everybody, so the trade is taken in the
  direction that does not act wrongly.

  Five hundred rather than a number fitted to anything: vim's `timeoutlen` is
  documented at 1000ms and Emacs waits indefinitely, so those are the two poles
  and this sits between them. It arises only where an app bound **both** a key and
  a sequence starting with it, which is the app choosing the ambiguity, so
  `InputOptions.sequenceTimeout` is how one that knows its own bindings picks.

  A value that is not a finite number at or above zero falls back, which is the
  typewriter's own rule, and a **finite** one past 2^31-1 is _clamped_ -- the same
  trap one step along, since node stores a delay as a signed 32-bit integer and
  reads anything larger as `1`. So `sequenceTimeout: 2147483648` asked for 24 days
  and fired in a millisecond. Clamped rather than thrown away, because a caller
  who wrote one meant "as long as possible" and the ceiling is the nearest answer
  there is, where the default would be _shorter_ than what they asked for. Found
  by review.

- **A node that is a prefix and _not_ a binding waits with no deadline at all.**
  Emacs' answer, and the right one for the same reason: there is nothing to
  disambiguate, and any key that does not continue the sequence has already
  cancelled it -- so a deadline there would throw a half-entered sequence away
  while the user was still reaching for the second key. Which means a leader key,
  the shape everybody wants, costs no timer: `should wait indefinitely where there
  is nothing to disambiguate` asserts the timer count rather than the behaviour,
  because the behaviour is the same either way until the clock moves.

  So `take()` has three shapes and only the third waits: no children is an exact
  match with nothing to decide and fires at once, children and no handler is a
  pure prefix, and both is the ambiguous case. Firing the unambiguous case on a
  deadline instead would make `bind('ctrl+s', save)` -- a one-key sequence, which
  is the ordinary ergonomic use of this -- half a second late.

- **Which shape a node is gets asked again when the deadline fires, because the
  _trie_ can move under it.** The node and the keys are captured rather than read
  back, on the ground that the pending state moving is what clears the timer --
  and that comment denied something it should not have: a **disposer** called
  while the deadline is running edits the trie, and taking the handler off the
  very node the timer was armed for leaves a pure prefix, which waits with no
  deadline at all. Firing an empty handler set there threw the pending sequence
  away for nothing, so `g` with `g g` still bound needed starting again. Found by
  review. The pending state and the timer still cannot part, which is why only
  the handlers are re-read.

- **`take()` is handed its trail rather than reading one off the pending state,
  and the ambient version was measurably wrong.** The second call site offers a
  key from the **root**, where the trail has to be empty whatever `entered` holds
  -- and the commit just above it runs the caller's code, which can start a
  sequence by calling `feed()`. Measured: `g` committed, its handler fed a `d`,
  and the outer `d` was then taken with the inner one still in `entered`, so **one
  keystroke left a pending `d d`** and the `d d` binding fired with three keys.
  Found by re-reading the commit path rather than by a review round, and it is the
  shape this file keeps deleting -- two readers of one ambient variable, where
  passing it makes the function answer for its arguments.

- **A pending node whose path was unbound is nothing pending, and the disposer
  cannot say so.** `sequence.ts` knows nothing about the router on purpose, so
  `reaches()` is asked on the next key instead -- a walk of two or three `parent`
  links, and only while something is pending. It has to ask whether each parent
  still **names** the child rather than whether the walk reaches the root, because
  a prune clears the parent's entry and never the `parent` link. Left out, the
  status line went on showing a sequence that no longer existed and the Escape
  after it was swallowed by the ghost. Also found by review.

- **Escape clears and Backspace pops, and both sit _under_ the rule rather than
  over it.** A continuation the app explicitly bound on either one wins, which is
  the same call Tab already gets: a component that wants it keeps it by stopping
  the event. Nothing is stuck either way, which is what makes that safe -- a key
  that does not continue the sequence has already ended it, so there is no state
  to be trapped in and Escape is a convenience for the pending display rather than
  an escape from a trap. Both are consumed when they act, because cancelling was
  the job; a modifier makes it a different key, so Alt-Escape is not the cancel and
  Alt-Backspace is not the pop, which is "delete the word" in a text field.

  A pop is deliberately **not** re-armed even where what is left is a binding as
  well as a prefix: Backspace is the user editing the sequence, and committing the
  shorter binding on a deadline after an explicit undo is the opposite of what they
  asked for.

- **A focus change invalidates, and one caused by a completing sequence costs
  nothing.** A sequence half-entered into a log pane must not complete in the
  editor beside it, because the second key was typed at something else. Cleared in
  `focus.focus()` before the `:focus` states move, so an effect woken by one
  already reads the pending sequence as gone -- and `reconcileFocus()` goes through
  the same call, so a pane unmounting under a half-entered sequence invalidates it
  too. The completing-sequence case is free rather than special: `fire()` is handed
  the keys and the pending state is already clear before a handler can move
  anything, which is `Show`'s own order -- commit, then run the caller's code --
  and it is also what lets a handler that _feeds more keys_ start from a clean
  state.

- **A pasted key neither advances a sequence nor cancels one.** What is between
  the markers is content by definition, which is the rule a capability reply inside
  a paste already follows -- so a pasted `gg` must not fire a `g g` binding, and a
  paste arriving mid-sequence must not be able to cancel one either. Both halves,
  because a guard on the advance alone would let content end a sequence, and content
  must not drive a binding in either direction. The second half is the one a
  careless `!paste` gets wrong and `should not cancel a pending sequence, even typed
  in` is what fails for it.

- **Two pending states, two deadlines, and no byte both could claim.** `held` in
  `keys()` holds **bytes that have not become a key yet** and is owned by
  `ESCAPE_TIMEOUT`, or by a query's deadline for a control string; the pending
  sequence holds **keys that have already been decoded** and is owned by
  `SEQUENCE_TIMEOUT`. A byte is in exactly one of the two and it moves from the
  first to the second by being decoded, so the ownership is structural rather than
  careful -- `ESC [` sitting as half an arrow key is not a key the sequence can be
  offered, and the sequence's own keys are long past the decoder.

  Both deadlines can be armed at once and they are independent, which the tests
  assert as a timer count. What follows from the two **numbers** rather than from
  anything written down is that the key deadline is the shorter, so a held partial
  always becomes a key before a sequence commits -- and the key it becomes is then
  offered to the sequence like any other. That is the right way round: the
  sequence's deadline exists to guess what the user meant, and a key that has
  actually arrived is not a guess. Both orders are pinned, the second by an app
  that chose a shorter `sequenceTimeout`.

  The consequence worth knowing is that a bare Escape costs `ESCAPE_TIMEOUT`
  before it can cancel anything, because a chunk ending in `ESC` is held whatever
  else is true -- a terminal sends Alt-x as `ESC` then `x` in one write. That is
  the existing asymmetry rather than a new one, and it is why every test about
  Escape here needs a clock.

- **The stream _ending_ leaves the pending sequence alone, and `held` is the
  precedent.** `endAll()` deliberately does not tear the router down -- `onEnd()`
  exists so the app decides, and the ordinary thing it decides is `stop()`, which
  clears -- and it leaves the half-arrived **key** and its deadline exactly where
  they are too. So a pending sequence is treated the same way: an exact match that
  is also a prefix still commits on its deadline, which is right, because the
  deadline means "nothing followed" and nothing ever will. What is left over is a
  pure prefix held by an app that was told the stream ended and did not stop the
  router, which is one state class rather than a second mechanism for the router
  to decide on the app's behalf.

- **Tab is claimed by a continuation the app bound on it, which is the Tab rule
  one layer along.** `g tab` bound means `g` then Tab fires that binding and the
  focus does **not** move, because the trie is consulted before the tree and the
  Tab default is after both -- which is the same answer "a component that wants it
  keeps it by stopping the event" already gives. With no such binding, Tab ends
  the sequence like any other key and then moves the focus, and the focus move
  finds nothing left to invalidate.

- **There is no fourth place to ask whether the router stopped.** The question is
  asked at `consume()`'s entry, in its paste loop, and between the keys of a chunk,
  and the one timer this added is cleared by `stop()` the way the key timeout is --
  so it cannot fire into a router with no listeners left, which is asserted as a
  timer count of zero. What _did_ need asking is inside `fire()`, where a sequence
  bound twice whose first handler quits must not reach the second; and a completing
  sequence that stops the router stops the chunk it was in, through the check
  `keys()` already makes between keys.

- **The pending state is a signal, and `hovered` is a getter for the reason it
  is not.** That one is a plain getter because the `hover` state it writes already
  marks the tree and asks for a frame; a pending sequence writes no element state at
  all, so nothing else here would ask for the frame that redraws the status line.
  And it has to be a signal rather than a redraw-on-keypress, because **a sequence
  committing on a deadline is not a key** -- which `10-sequences.js` shows: press
  `g`, wait, and the status line clears itself with nothing having been typed.

  The empty value is one shared frozen array, so clearing a sequence that is
  already clear is not a write: `State.set()` compares with `Object.is`, so a fresh
  `[]` would make every focus move ask for a frame to redraw a line that has not
  moved. Frozen for the reason every initial value in the property table is --
  `readonly` is a TypeScript fiction at run time, and one caller splicing what the
  signal published rewrites what every reader sees.

- **One canonical spelling does both jobs, which is what makes the trie a
  `Map`.** `formatKey()` is what a spec parses _to_ and what a decoded key is
  looked up _by_, so a lookup is a string hash rather than a scan over patterns --
  and a status line showing `ctrl+x` and a trie keyed by `ctrl-x` is two
  vocabularies whose parting is a binding that reads correctly and matches nothing.
  Asserted against the **decoder** rather than against literals: what has to hold
  is that `formatKey()` of what the terminal sent equals `formatKey()` of what the
  app wrote, and a pair of literals could agree while both were wrong about the
  bytes. `Key.sequence` is deliberately not part of it, because `ESC [ A` and
  `ESC O A` are the same Up.

- **The modifiers are stripped as prefixes rather than split on `+`.**
  `'ctrl++'.split('+')` is three pieces and two of them are blank, so a splitter
  has to decide which blank is the key; stripping has nothing to decide, so
  `ctrl++` is the `+` key held with Ctrl and `ctrl+-` is the `-` key. The loop ends
  on `indexOf` answering `-1` specifically rather than on `plus < 1`: the second
  reading asks whether the token minus its last character is a modifier, and for
  `ctrlX` it is -- which strips nothing and goes round again. The
  repeated-modifier check happens to turn that into the wrong _error_ rather than a
  hang, which is the masking this file records elsewhere, so the test asserts the
  **message**. A `+` at position zero needs no test of its own, because the lookup
  answers for the empty string.

- **A spec that cannot be a key throws where it is written.** The rule a `...`
  hint on an option and a keyword the layout engine ignores already follow, and two
  of the refusals are the ones somebody will actually type. `shift+a` is refused
  **naming what to write instead**, because the legacy encoding never reports shift
  for a plain character -- Shift-A arrives as `A` with the flag clear -- so it is a
  binding that can never fire; `shift+tab` is kept, because that is the one place a
  terminal really does report it. And `ctrl+X` is **normalized** to `ctrl+x` rather
  than refused, because the byte is the same one either way and `readOne()` names a
  letter from `code + 0x60`: the two spellings are one key press, so normalizing is what
  they mean rather than a rewrite of what was asked for.

  What it cannot check is whether a terminal can _send_ what a spec names.
  `ctrl+space` is NUL on most terminals, which the decoder reads as
  Ctrl-backtick, and the legacy encoding has no spelling at all for a great many
  pairs -- that is the limit the Kitty keyboard protocol exists to lift rather than
  something this grammar can enumerate, so it is written down rather than
  pretended about.

- **Three keys the decoder misnamed, and what each reading is now (SIG-361).**
  Each made a key a spec could name and nothing could fire.

  - **0x1c to 0x1f are Ctrl-`\`, Ctrl-`]`, Ctrl-`^` and Ctrl-`_`.** `code + 0x60`
    is right for 0x01 to 0x1a, the letters, and for NUL's backtick; past ESC the
    keys are their characters plus 0x40, and from 0x60 they came out as `|`, `}`,
    `~` and DEL. So `ctrl+\` and readline's `ctrl+_` undo parsed, normalized and
    never matched. The spec side needed nothing: lower-casing leaves the four
    alone. 0x1b is untouched because it never reaches that branch -- it is ESC.
    **The old names now never fire, and nothing says so.** `ctrl+|`, `ctrl+}`
    and `ctrl+~` still parse -- each is a character with Ctrl, which the grammar
    cannot refuse without knowing what a terminal can send -- but no byte decodes
    to them any more, so an app that bound one because it was what 0x1c to 0x1e
    used to arrive as has a binding that silently stopped. That is the price of
    the decoder saying what the key is; the binding to write is the key's own
    name, `ctrl+\`, `ctrl+]` or `ctrl+^`.
  - **A held `ESC [` or `ESC O` that nothing followed is Alt-`[` or Alt-Shift-`O`.**
    The router holds either as the start of a CSI or SS3, which is what lets a
    split `ESC [` + `A` become Up, and its `expire()` flushed it as `unknown`,
    while `ESC ]` and `ESC P` -- introducers too -- came out as their Alt keys.
    `DecodeOptions.final` is how `expire()` says nothing more is coming, and it
    changes exactly that one reading: a longer unfinished sequence such as
    `ESC [ 1 ;` is still `unknown`, because it stopped arriving rather than being
    pressed. `keys()` never passes it, so the hold is what it was, and a held
    control string is not touched -- that is `readString()`'s, asked first, and its
    wait still belongs to the query (`src/terminal`). What it costs is **any**
    CSI split right after its `ESC [` and stalled past `ESCAPE_TIMEOUT` -- a
    reply, a mouse report, a bracketed paste's start marker -- whose introducer
    now dispatches as Alt-`[` where it was an inert `unknown`, with the rest then
    arriving as keys exactly as before. Neither is a key a text prompt inserts,
    but Alt-`[` is one a binding can match where `unknown` was not; the stall
    itself is the cost "`ESCAPE_TIMEOUT` still owns a half-arrived CSI" already
    accepts. A run of ESC bytes is decoded the way it was -- the outer ESC is Alt
    over whatever the inner read is -- so `ESC ESC [` flushed is now Alt-`[` and
    `ESC ESC [ [ A` is Alt-F1. How consecutive ESCs nest was left to SIG-408, which
    settled it by changing nothing: a run collapses to one Alt wrap over the last
    ESC's reading, in a loop rather than a recursion (see "A run of `ESC` bytes is
    counted in a loop" in `src/components/AGENTS.md`). A late capability reply
    split mid-payload is SIG-403's, and will interact with this reading rather
    than being settled by it.
  - **`ESC [ [ A` to `ESC [ [ E` are the Linux console's F1 to F5.** The CSI
    reader takes the second `[` as a final byte, so F1 was an unknown sequence and
    a literal `A` typed into the field. `readEscapeAt()` reads one more byte after
    `ESC [ [` and names A to E from `LINUX_CONSOLE`, a table beside `SEQUENCES`
    that `KEY_NAMES` also reads (its names were already there). With nothing after
    the second `[` yet, the sequence is pending, so a split read holds it like any
    other; flushed, it is the `unknown` it always was. `ESC [ [` and any other
    byte keeps today's reading, an unknown `ESC [ [` and then that byte. Holding
    it had one interaction with a paste, settled by SIG-402 and recorded next: a
    held tail survived across a bracketed paste and joined what followed it.

  Pinned in `test/components/keys.test.ts` and, through the router, in "keys the
  decoder misnamed" in `test/input/sequence.test.ts`.

- **A key held when a paste begins is flushed in front of it (SIG-402).** `keys()`
  holds whatever might still be the start of a longer key for `ESCAPE_TIMEOUT`, and
  a paste beginning inside that window left it held across the paste -- so it
  joined what followed the paste. `x ESC [ [`, then `ESC [ 200 ~ hi ESC [ 201 ~ A`,
  read `x`, the paste, `f1`: an F1 nobody pressed, after the paste, where before
  the Linux console's F-keys it read `x`, `unknown`, the paste, `A`. A held `ESC [`
  made the `A` an Up the same way, and a held Escape made it Alt-A with the Escape
  gone; all three measured before the fix. The bytes in front of a start marker
  in the same read are now decoded as **final** -- `keys(input, true)`, which
  holds nothing and reads an unfinished tail the way `expire()` does -- before
  the paste begins. **Read rather than dropped**, because the marker is proof and not a guess: a terminal writes a
  paste whole and between its own sequences, so nothing more of the held key is
  coming, and the reading is the one `ESCAPE_TIMEOUT` would have reached fifty
  milliseconds later -- `ESC [ [` is `unknown`, `ESC [` Alt-`[`, a lone ESC Escape.
  Dropping would throw away a key somebody pressed: an Escape just before a paste
  is still an Escape, in front of the paste. The order is the bytes' order, so the
  key reaches the handlers before the paste does. A handler that stops the router
  on that key stops the paste too: it is never begun, so no idle timer is armed
  into a router with no listeners.

  **What a handler that `feed()`s while a marker is being read can rely on**
  (review rounds 1 and 2). Both markers hand control to handlers before the bytes
  after them are read -- the start marker flushes the held key, the end marker
  delivers the paste -- and a handler's `feed()` is read on the spot. What it
  left open then met the bytes after the marker, at four sites: an unfinished
  paste fed from the flushed key's handler was begun over, its text dropped, its
  timer left to cut the next paste short and to fire after `stop()`, its tail
  left to complete a false end marker; an unfinished paste fed from the end
  marker's handler took the bytes after the marker as its content, so
  `paste, Ctrl-C` never reached `runApp()`'s `quit`; and a partial key fed from
  any of those handlers stayed in `held` and joined the bytes after the marker,
  so `ESC [` and an `A` read as Up. Each measured before its fix. The rule is now
  one function, `closeOut()`, that both markers call before reading on: it
  releases a paste a handler left unfinished as its own paste, since held text
  is delivered, and flushes a held key as `ESCAPE_TIMEOUT` would, since the bytes
  after the marker are not its continuation -- in a loop, because closing either
  runs handlers that can feed again. So the contract is: **what a handler feeds
  is read before the bytes after the marker, in full, and is closed before they
  are** -- a key is a key, a paste is a paste, and nothing it leaves open reaches
  across the marker. The end marker's path ends the paste _before_ delivering it,
  as a release does, so a key fed there is not added to a paste already handed
  over. A handler that feeds an unfinished paste from every paste it is handed
  loops forever, which is the handler's to not do.

  **A queue was measured first and refused.** The uniform answer would be to make
  a re-entrant `feed()` wait until the read under way finishes, as though its
  bytes arrived after that chunk -- which makes all four impossible by
  construction. It moves one test `main` pins: `should offer a key from the root
  with a trail of its own` in `test/input/sequence.test.ts`, where a `g` binding
  feeds a `d` and `gd` must leave one pending `d`; queued, the fed `d` is read
  after the typed one and `d d` fires. That is the contract "a key a handler
  feeds is routed before the rest of the chunk", which a remapping binding --
  `bind(key, () => input.feed(DOWN))` -- can depend on, so changing it for every
  handler inside a paste ticket is the wrong place to do it. Nothing else in
  `packages/sigil`'s suite moved under the queue, apart from the round-1 tests
  written for the synchronous order. `releasePaste()` asks `stopped` as well, a fourth
  place beside the three "There is no fourth place" names, for the paste's own
  timer; it is **unreachable today** and survives its sabotage for that reason,
  and is kept because a timer outliving its paste is what round 1 found
  happening.

  **Final rather than flushed, because the hold itself was the opening** (review
  round 3). The first version decoded the bytes before the marker as usual and
  flushed what `keys()` held afterwards -- but `keys()` stores its tail in `held`
  _before_ it routes the keys ahead of it, so a handler among those keys that fed
  anything had its bytes joined to a tail the marker in the same read had
  already proved finished: `x ESC` with the `x` binding feeding `A` read Alt-A,
  `x ESC [` with it feeding `Z` read Shift-Tab, and feeding `200~IN` made the held
  `ESC [` a start marker and `IN` a paste nobody bracketed. Each measured before
  the fix. Reading those bytes as final decides the tail before anything is
  routed, so nothing is held for a feed to join; it is one parameter at the one
  site a marker proves the bytes whole, and a tail with no marker after it in the
  same read still waits for `ESCAPE_TIMEOUT` as before. The order is the
  synchronous one the pinned sequence test keeps: a key a handler feeds is routed
  before the rest of the chunk, so `x ESC` and a fed `A` read `x`, `A`, Escape --
  the Escape is behind the fed key, but it is an Escape. `closeOut()` is still
  needed after it, for what a handler feeds rather than for the tail: its held
  branch now catches only a partial key fed from a handler, and both branches
  fail their sabotage. Outside a marker the router has always joined a fed key to
  a tail held in front of it -- `x ESC` with no marker after it and a fed `A` is
  Alt-A, on `main` as here -- because without the marker nothing proves the tail
  finished; that is the ordinary pending-key rule and is left alone.

  Pinned in "a paste a handler feeds while a paste is beginning", "what a handler
  feeds while a paste ends", "a key a handler feeds while a paste begins" and "a
  key a handler feeds from the bytes before a start marker" in
  `test/input/input.test.ts`, and through `runApp()` in
  `test/renderer/app.test.ts`.

- **`KEY_NAMES` is derived from the decoder's own three tables.** The rule
  `COLOR_PROPERTIES` and `INHERITED` already follow: a hand-written list beside
  `SEQUENCES`, `LINUX_CONSOLE` and `CONTROLS` is a second list to keep in
  agreement, and a name added to a table without the list is a key no spec can
  bind with nothing to say so.
  Filtered to the names of more than one character, because `CONTROLS` maps
  Ctrl-C's byte to `'c'`, which is the letter rather than a name -- a one-character
  name and a character are the same answer reached two ways. A single token is a
  **character** by code point rather than by code unit, so an emoji is one key and
  not two halves of one, which is `readOne()`'s own rule.

  A guard refusing `unknown` by name was written and **deleted for being
  unreachable**: it is produced inline rather than out of either table, so it is
  not in `KEY_NAMES` and the name check already refuses it. The property is
  asserted instead, so the day somebody puts it in a table it fails rather than
  going quiet.

- **The disposer prunes, which is not tidiness.** A node left behind with no
  handler and no children is still a child of its parent, so it is still a prefix
  -- and a prefix is what holds a key back, so unbinding `g g` would leave `g`
  waiting for a second key for the life of the process. Asserted through the
  _timing_: with `g g` gone, `g` fires at once rather than after a deadline. A
  second call does nothing, and the fixture that shows why is the one where the
  path is **partly** pruned and then rebuilt -- with `g a` and `g b` bound,
  removing `g a` leaves the `g` node alive for `b`, so rebinding `g a` hangs a new
  node off that same live parent and a stale disposer called again would delete the
  rebinding. The obvious bind-off-off fixture cannot see it, because there the whole
  path is pruned and the stale node's parent is detached from the trie.

- **A leader is one key, declared once, and it joins _patterns_ rather than
  strings.** What the helper buys over writing ``bind(`${leader} f`, …)`` is that
  an app moving it from Space to Comma edits one line rather than every binding,
  and that the spec is checked as a single key where it is named rather than as the
  first token of each sequence. `dispose()` is "put back what you attached", which
  is worth having because the point of a leader is that one object holds many
  bindings.

  Joining the patterns is what makes `leader.bind('', fn)` an error rather than a
  binding on the leader **by itself**, which is what shipped for a round: built by
  interpolation the spec is `"space "`, whose blank token `parseKeys()` drops, so
  one key is left and the "names no key" error that `parseKeys('')` raises never
  happens -- and pressing Space fired the handler at once. Found by review, and the
  fix removes the re-parse rather than guarding it, which is the shape to prefer:
  there is no longer a string for a token to vanish out of.

- **A sequence handler is handed the keys and nothing else.** A value rather than
  a stoppable event, which is what `onResize()` and `onEnd()` already take: there is
  nothing for it to stop, because the key that completed the sequence was consumed
  by the sequence and the tree never sees it, and a second binding of the same
  sequence is a second thing the app asked for rather than something to cancel. It
  is still dispatched over a copy **and** a membership check, which is the rule
  every handler set in this module follows -- a sequence whose handler rebinds the
  same sequence is exactly the case that rule exists for, and both halves are
  pinned.

- **`bind()` is one method with two signatures rather than two methods.** The
  function form is the one that must stay ahead of everything, and putting the
  sequence form on the same name is what makes that order readable at the call site:
  an app writes `bind(fn)` for the key it must never lose and `bind('g g', fn)` for
  the rest. A spec with the handler forgotten throws a `TypeError`, because
  registering a sequence that consumes the key and does nothing with it is strictly
  worse than the binding not existing -- and the overload refuses it at the call
  site, which is the better half of that.

- **Forty-two sabotages, forty-two caught, and five of them needed a test written
  for them.** Thirty-nine deletions -- twenty-nine over the first version and ten
  more over the guards the review rounds and the re-read added -- plus the three
  **reorderings** round two's own list named, which a pass built out of deletions
  could not express: firing before the reset in each of the two places the
  caller's code runs, and a re-arm after a pop, which is a line _added_ rather
  than removed. Every one of the ten and all three of those were caught first
  time, which is what arriving with a test does. The harness reported two patterns
  as **stale** on the way through, which is the guard this file records it for
  earning its keep a third time: both went stale when `take()` grew a parameter,
  and a pattern that silently matches nothing is a green suite reading as "the
  guard is not load bearing". Every one of the five was a guard whose _fixture_ could not
  reach the branch it was named for, which is the shape this file keeps recording:
  the loop's `-1`, the second removal, the deadline taken off when a key extends a
  sequence, a modified Backspace, and a pop of the only key leaving nothing pending
  rather than leaving the root as the node. That last pair is the subtlest, because
  the two readings publish the same empty list and look up the next key in the same
  place -- they differ only in whether the Escape and Backspace defaults still
  apply, so an Escape after the pop is swallowed by a sequence that had ended. One
  guard was **deleted** rather than tested, which is the `unknown` entry above, and
  one condition was simplified for the same reason -- `plus <= 0`'s zero half,
  whose answer the modifier lookup already gives.

- **And the second round found prose and fixtures, which is what pointing it at
  the skipped files is for.** It was told not to re-attack round one's premises
  and to go at round one's own "not examined" list first, and every finding came
  from there. **Three were sentences**: the demo and the `demos/README.md` both
  said that with `g` and `g g` bound, _anything_ else inside the window fires `g`
  -- which is false of the three keys that are the whole of the exception, Escape,
  Backspace and a key a function binding stopped; `sequenceStep()`'s own docblock
  still said "anything else **cancels** the sequence", describing the version
  before the commit landed; and the sequence timer's comment justified not
  unref'ing it with "the router holds stdin resumed for as long as it runs", which
  stops being true between the stream ending and a `stop()` that never came. The
  first and second are the exact hazard this file keeps naming -- a body aligned to
  that docblock is the discarded-keystroke defect put back -- so that paragraph now
  says it is load bearing.

  **And four fixtures that could not reach the branch they were named for**, each
  verified by running the sabotage round two said would survive. The paste test
  stopped the paste in its handler, and a stopped paste returns before any key is
  dispatched, so deleting the `!paste` on the advance left it green -- nobody
  taking the paste whole is what puts the keys through the dispatch. The
  focus-handler test asserted the keys the handler was **handed**, which are
  captured either way, so firing before the reset passed; what bites is a handler
  that reads the **signal**. The deeper-pop test bound no ambiguous leftover, so a
  re-arm written as "only where there is a handler" survived it. And the
  stopped-key test asserted only the absence of a commit, not that the sequence was
  cleared. All five of those sabotages now fail a named test.

  One of round two's claims was **wrong** and is worth recording as the cost of a
  round: it read a pending `ctrl+x` as a binding and a prefix "via `ctrl+x
  ctrl+s`". Being the prefix of a binding does not make a node a binding, which is
  the distinction the three shapes are about -- so the demo's note was right and
  only its comment overclaimed.

- **What two review rounds found, which the sabotage pass could not.** The first
  round produced three confirmed findings and a coverage list, and every one
  of the three is a shape a pass built out of deletions is blind to by
  construction: a comment that **denied** something true -- the timer's "the
  two cannot part", where the trie can -- a guard whose **ceiling** was wrong
  rather than absent, and a validation that was **bypassed** by the one caller
  that built its spec by interpolation. None is a deletion of a line that is
  there, which is the boundary this file records from the selection work and
  the windowing work both. Following the first of them down found the worse
  case underneath it, which is the commit-on-cancel entry above, and that one
  was a defect in the **behaviour** rather than in a guard. The pre-existing
  re-entrancy finding is the entry under "Asking the terminal what it is" in
  `src/terminal`, since it is reachable from a bare `bind()` handler and has
  nothing to do with sequences.

- **The matcher is `src/input/sequence-matcher.ts`, and everything above is true of
  it unchanged.** The order in `dispatch()` -- function bindings, then the trie --
  is still the router's; what moved is the pending state, the timer and the step
  (SIG-398, recorded under "Input and focus" above). `test/input/sequence-matcher.test.ts`
  pins the entries here that need no router: the three shapes of `take()`, the
  commit at the node reached, the trail handed rather than read, the clamp, and
  a disposer called under a running deadline.

### Reading Shift-Enter: the Kitty keyboard protocol and modifyOtherKeys

The chat example (SIG-715) wanted Shift-Enter for a new line and used Alt-Enter,
because nothing in this directory read a terminal that could say which it was:
legacy Shift-Enter is the byte Enter is, and `CSI 13 ; 2 u` and
`CSI 27 ; 2 ; 13 ~` were read as nothing. SIG-854 reads both, and asks for the first
where the terminal says it can send it. **The key an app binds is `'shift+enter'`.**

- **Decoding does not wait to be asked.** Both spellings decode whether or not this
  router requested either, which is the half that costs nothing and cannot be wrong
  in a way a user sees: a terminal that sends them was told to by somebody -- the app
  that spawned this one, the user's own `modifyOtherKeys` setting, a multiplexer --
  and a program reading them as nothing is the failure the ticket opened on. They are
  one function, `readCoded()` in `src/components/keys.ts`, because
  `CSI code ; modifiers u` is both the Kitty protocol and xterm's `formatOtherKeys` of 1
  and the mask is one bitmask in all three. Two readers of it is how a terminal that
  speaks one would come to disagree about Ctrl-C with one that speaks the other, and
  **Ctrl-C has to agree**: with the flag on a modified key is no longer a control byte,
  and `CSI 99 ; 5 u` must be what `0x03` was or a prompt cannot be escaped.
- **Names are the legacy encoding's, so one binding works wherever the key can be sent.**
  A letter held with Ctrl is lower case with `ctrl` set, as `readOne()` names it; Alt and
  Shift over a letter is the capital with **no** shift flag, which is what `ESC A` has
  always decoded to and what `parseKeys()` tells a caller to write; Shift over a key
  that is not a character -- Enter, Tab, Backspace, Space -- is `shift`. A character
  with no case keeps the flag it arrived with, so `alt+shift+1` is neither `alt+1` nor
  `alt+!`, because a terminal says only the unshifted code unless it was also asked for
  alternate keys. Left as a known limit rather than guessed at.
- **A key a `Key` has no field for is `unknown`, and is not the nearest thing.** Super,
  Hyper and Meta (mask bits 8, 16 and 32) are not Alt: reading Cmd-A as Alt-A fires an
  `alt+a` binding on a key nobody pressed, which is worse than a key that fires
  nothing. The same for the keypad keys this has no name for (KP_BEGIN, the keypad's
  Insert), the media keys and the modifier keys themselves,
  which live in the private-use block, and for a release (`:3`) -- this never requests
  the flags that send one, so one that arrives is somebody else's leftover state and
  not a second press. The lock bits, 64 and 128, are ignored: a caps lock is not a
  modifier the user meant. `CSI ? flags u`, the query's reply, has a `?` where a key has
  a digit, which is what leaves it to the reply table.
- **Asking is opt-in, and a query goes first.** `InputOptions.keyboard` and
  `runApp({ keyboard: true })`. The router writes `CSI ? u` and pushes
  `CSI > 1 u` only if the terminal answers: a terminal that never heard of the push
  is not guaranteed to ignore it, and the one outcome nobody can undo from here is a
  mode left on -- after which Ctrl-C reaches the shell as `CSI 99 ; 5 u`, the line
  discipline never sees a `0x03`, and the user has a terminal that cannot interrupt.
  Off by default for the mouse's reason: an app that wants Shift-Enter is the one to say
  so, and it is not on for the app that never asked for it. The ticket says "request the
  protocol where the terminal supports it", which could be read as on by default; the
  cost of that reading is every `runApp()` app taking a mode its author never chose, so
  it is the app's call. Listed under "Decisions to confirm" on the PR.
- **One flag, the first.** "Disambiguate escape codes" and nothing else. It is the
  smallest request that makes Shift-Enter, Ctrl-I against Tab and Ctrl-Shift-letter
  distinct, and it leaves a key that produces text as the text it always was -- a
  program reading `a` still reads `a`. The flags that report releases (2), every key
  as an escape code (8) and text as code points (16) change what a plain letter looks
  like for every reader of the stream. A _push_ rather than a set, because the stack is
  what makes the pop restore what was there before.
- **No DA1 sentinel on this query, which is the reverse of every other probe's
  rule and for a reason.** A sentinel's reply ends every query waiting on a device
  reply, and `runApp()` has its own `detect()` batch outstanding beside this one: that
  batch's DA1 can arrive first and end this probe before the terminal had answered it.
  So it waits on its deadline instead, which is a timer that holds nothing open and, for
  a terminal without the protocol, 250ms in which an `ESC ]` is read as the start of a
  reply rather than as Alt-] -- `queryCursor()`'s own trade. `DetectOptions.keyboard` puts the same query inside the
  batch, where the sentinel is the router's own, for a caller that wants
  `Capabilities.keyboard` and nothing turned on.
- **Taken back where the router is told to, and where it is not.** `stop()` pops it,
  only if this router pushed it -- a mode somebody else pushed is theirs. A signal and a
  crash reach it through the terminal's restore list, with the alternate screen and the
  mouse: see "Asking the terminal what it is" in `src/terminal`, which records the one
  thing that is particular here, that each screen has a stack of its own.
- **Escape is a sequence of its own once the flag is on, and that is the point.**
  `CSI 27 u` decodes to `escape`, and nothing waits `ESCAPE_TIMEOUT` over it. It does not
  make the held-ESC machinery unnecessary: the router cannot know the flag took.
  What the flag takes away is worth saying too: Ctrl-M, Ctrl-H and Ctrl-[ are `ctrl+m`,
  `ctrl+h` and `ctrl+[` instead of Enter, Backspace and Escape, and Ctrl-Space is
  `ctrl+space` rather than the Ctrl-backtick the NUL byte decodes to -- that is the
  disambiguation working, and a binding written for the legacy name does not fire for
  an app that opted in. The keypad's Enter and navigation keys are named as the keys
  they are, because the flag is what makes a terminal send them as codes -- and it
  sends the keypad's digits and operators as codes too, so those decode, with no Ctrl
  or Alt held, to the character they type as both name **and** sequence. That is the
  one key whose `sequence` is not the bytes that arrived, and deliberately:
  `typedText()` inserts only a key whose name is its own sequence, so a digit named `1`
  over the escape would still type nothing, and the numpad would be dead for exactly
  the apps that opted in. Held with Ctrl or Alt one keeps its raw sequence and is named
  as the character, so `ctrl+1` matches it; Shift on a digit is dropped, as the legacy
  encoding drops it. Found in review of PR #795.
  `src/vt/keys.ts` re-encodes a key from what it _is_ and so hands a child the bytes a
  legacy terminal would, which means a Shift-Enter into a `Vt` is a plain Enter -- unless the
  child pushed Kitty flags, which the emulator now answers (SIG-829, `src/vt`).
- **Whether it was granted is `InputRouter.keyboard`, a `State<boolean>` (SIG-859).**
  The chat wanted to name the key that works in the terminal it is in, and nothing exposed
  the answer: the router asks, pushes and forgets, and `Capabilities.keyboard` is the
  probe's, which `runApp()` does not hand an app. The smallest thing that says it is one
  field on the router the app already holds. It is a signal and not a getter because the
  answer arrives after the first frame -- `sequence` is the same shape for the same reason
  -- so a footer reading it is redrawn when the terminal answers, where a plain boolean read
  at the first frame would say Alt-Enter in every terminal for ever. `true` is exactly "this
  router pushed the mode": it is set where `hadKeyboard` is and back to `false` where the
  pop is, so a terminal that never answers, an app that did not ask, and a stream that is
  not a TTY are all `false`, which is the answer an app wants for "can I tell the user to
  press Shift-Enter". What it does not say is that a terminal which sends `CSI 13;2u` for
  another reason -- the user's own configuration, a multiplexer -- would also be heard:
  decoding does not wait for it, and an app that names a key from this names the one it
  knows works. It follows the router and not the screen, so it stays `true` across the
  moment between leaving one screen and the push on the next that `Terminal.keyboardProtocol`
  describes.
- **What was not done.** `modifyOtherKeys` is decoded and **not requested**: it has no
  reliable query (`CSI ? 4 m` is answered by xterm and few others), and the terminals
  that speak only it are the ones the legacy fallback is already kind to. `ctrl+shift+a`
  is still refused by `parseKeys()` -- "a terminal does not report shift with a
  character" was true of every terminal when it was written and is now true of every
  terminal without the flag; a binding that is silent on the others is the trap the
  refusal exists for, so lifting it is its own decision. Neither was needed for
  Shift-Enter.
- **Which terminals send what: recorded from each project's documentation, not
  measured here**, because measuring one needs the terminal and there is none in this
  repository. Kitty protocol: kitty, Ghostty, WezTerm, foot, Alacritty (0.13), iTerm2
  (3.5), Rio. modifyOtherKeys: xterm, and anything emulating it. Neither, as far as
  those projects say: Terminal.app, and a multiplexer that is not passing extended keys
  through. Anything that sends neither
  sends Shift-Enter as Enter, and `shift+enter` never fires there -- an app that binds it
  gives Enter its other meaning too, which is the same advice `parseKeys()` gives for
  `ctrl+space`. The PR for SIG-854 lists what to try by hand, which is where a
  terminal's real answer gets recorded.

### The mouse

Enable `1002` plus `1006`, translate the report into the canvas, hit-test the
arranged tree, and dispatch target-then-ancestors. `src/input/mouse.ts` is the
report, `src/element/hit.ts` is the hit test, `Terminal.enableMouse()` is the
mode, and the routing is the router's.

- **Only SGR (`1006`) is read.** The legacy X10 encoding writes a coordinate as one
  byte of `32 + n`, so it runs out at column 223 -- an ordinary width on a wide
  monitor, and a failure that looks like the app ignoring clicks down the
  right-hand side. There is no reason to accept an encoding that cannot describe
  the screen it is reporting about, so a terminal too old for SGR reports nothing
  rather than reporting the left two thirds of itself.
- **The decoder already framed a report as one read, and that was not luck.**
  `isParameter()` reads the private-use `<` because it was widened to, for exactly
  this: ended at the `<`, `ESC [ < 0 ; 1 ; 1 M` left `0;1;1M` to be typed into
  somebody's answer a character at a time. Nothing in the decoder had to change.
- **A report is dropped whether or not anybody asked for tracking**, which is the
  rule a reply nobody is waiting for already follows: it is not a key. A terminal
  some other program left in a tracking mode, or one still reporting after this
  router turned the mode off, would otherwise put `<35;40;12M` in an answer.
- **`1003` is opt-in and `:hover` costs it or nothing.** `1002` reports presses,
  releases and motion while a button is held; `1003` reports **every cell the
  pointer crosses**, for as long as the app runs, over what may be an ssh link. So
  `:hover`, `mouseenter` and `mouseleave` are tracked only under `motion: true`.
  Writing them from a press instead would be worse than not writing them: with no
  motion to clear it, a hover set by a click sticks to whatever was clicked until
  something else is. With it off, `:hover` matches nothing -- exactly what it did
  before there was a mouse, so no sheet changes meaning by turning tracking on.
  The alternative was turning `1003` on by itself wherever some rule uses `:hover`,
  and it is refused: a sheet is one of two consumers, since a `mousemove` handler
  wants motion just as much and no scan can see one, and sheets are swapped at
  runtime, so the wire cost would come and go underneath the app.
- **Translation is the backend's, because a canvas does not know where it sits.**
  Every coordinate a canvas deals in is relative to its own top-left and a report
  is absolute. Full screen is free: the alternate buffer starts at the origin.
  Inline knows how many rows it reserved and not which screen rows those are --
  the log above it moves -- so it asks, with a cursor position report, and
  `origin` is `undefined` until it has. What it costs is one report per re-anchor,
  which is the invalidation list the anchor already had: a resize, a line written
  above the region, an eviction. The router asks once at the start so the common
  case never loses a click, and lazily after that; one probe is outstanding at a
  time, or a pointer dragged across a canvas that has forgotten itself would write
  a cursor query per cell.
- **A reply is checked against the anchor it was asked about.** A cursor report
  comes back a round trip later, so the position it names is where the cursor was
  when the query went out -- which is why `locate()` captures the row rather than
  reading it after the await, since frames in between move the cursor. A
  _re-anchor_ in between moves the origin too, and then the answer describes a
  canvas that is somewhere else, so `unanchor()` bumps a generation and a reply
  that does not match it is thrown away. Both halves are sabotage-checked.
- **`origin`, `toCanvas()` and `locate()` are required on `CanvasBackend`, not
  optional.** Optional members mean a router that branches on their absence, and a
  backend that silently cannot translate is a mouse that silently does not work.
  There are two backends and both answer; an app with a custom one gets a compile
  error naming what to add, which is the loud failure. It costs such an app nothing
  to satisfy the router on its own either, since `MouseSurface` is structural.
- **The asking is the router's and the arithmetic is the backend's**, because one
  thing owns stdin: a reply arrives interleaved with what the user is typing. So
  `locate()` takes the probe rather than making the query, and `MouseSurface` is a
  structural interface naming the four things the router wants from a canvas rather
  than an import of `CanvasBackend` -- the shape `InputStream` and `OutputStream`
  already take there.
- **The clip is carried on the arranged tree rather than computed during paint.**
  A box clipped by an ancestor's `overflow` is not hittable where it is clipped,
  and the hit test needs the _same_ rectangle paint drew inside -- two walks
  intersecting one chain is two answers to one question. So `arrange()` writes
  `element.clip`, and paint draws each element inside it. That reads as though it
  needed `Painter.clip()` to replace rather than intersect, and it does not:
  nothing in the paint walk leaves a clip in effect between elements, so the
  ambient clip is always empty when it asks, and intersecting with nothing is what
  an already-intersected rectangle wants. `undefined` where no ancestor clips,
  which is the common case, so it costs no allocation.
- **`paintOrder()` and `contains()` live in `hit.ts`, though `paint.ts` is paint
  order's primary reader, and the reason is a bundle.** The mouse gave the router a
  reason to reach into the element tree, and reaching it through `element/paint.js`
  for two lines of arithmetic put the layout engine, the cascade and the canvas
  behind `@ttylabs/sigil/input`: measured at **29.4 kB of static import graph before
  and 92.9 kB after**, paid by an app that wanted a key router and no rendering at
  all. `hit.ts` imports nothing but a type, so it was 33.0 kB and the 3.6 kB of
  that is the mouse itself. The import therefore points from paint to hit rather
  than the other way round, which reads backwards and is the lighter module
  winning. One
  implementation either way, which is the part that matters. `should not drag the
  drawing stack in to import the key router` is the ceiling, at about 3x, with the
  markers chosen for what survives minification -- an exported name and a string
  literal, never a name that is only ever called.
- **The hit test is reverse paint order, and `paintOrder()` is exported for it.**
  Topmost first is that list backwards, and a second implementation of "which
  child is on top" is a hit test that disagrees with the screen. Children are
  asked before the element's own box and _not_ gated on the point being inside it,
  because a child with `overflow: visible` is drawn outside its parent and is
  hittable there. `visibility: hidden` skips the element and not the subtree, the
  way paint does, because it inherits. A box with no background is hittable, which
  is CSS -- transparent is not absent -- and there is no `pointer-events` to say
  otherwise, deliberately: nothing needs one, and a property that parses and does
  nothing is worse than one that does not exist.
- **A press captures the pointer, and that is what makes "dropped rather than
  clamped" affordable.** A report outside the canvas rect really is dropped -- a
  click on the log above the region is not the app's -- and on its own that
  strands every component that tracks a press: the release arrives outside, is
  dropped, and a drag waits for a `mouseup` forever. So while a button is held,
  the motion and the release go to whatever the press landed on wherever the
  pointer got to, which is the web's implicit capture and is what makes a
  draggable scrollbar possible. The consequence is that `x` and `y` may be outside
  the canvas on a captured event, exactly as `clientX` is during a drag.
- **A press is never a captured event**, which is not pedantry: it is what
  _creates_ the capture, so reading one sent a second press for a button already
  held to whatever the first one landed on rather than to what is under the
  pointer now. Found by a test, and it is the only bug this ticket's own tests
  turned up in it.
- **A drag is not an event, and the wheel needed no motion.** Press, move and
  release are three events a component already gets, and what a drag _means_ -- a
  threshold, an axis lock, a grabbed handle -- differs per component. The wheel
  turns over whatever is under the pointer, and the ticket's worry that this
  needed `1002` motion to know was unfounded: a report _is_ a position, so a turn
  carries its own coordinates and is hit-tested with no tracking at all.
- **`mouseenter` and `mouseleave` are dispatched along the difference between two
  chains, not bubbled.** It is the one place the dispatch differs by kind, and it
  has to: moving from a child to its sibling leaves the child and enters the
  sibling and does not leave their parent, which the pointer never left -- a
  bubbling leave would say it did, which is precisely why the DOM has two
  spellings of this event. Leave fires innermost first and enter outermost first,
  which is the DOM's order.
- **`:hover` is set on the whole chain, and it is derived rather than stored
  twice.** In CSS the pointer is inside every box that contains it, so a
  `.row:hover` rule has to match the row when the pointer is over the text inside
  it. One source -- the hit test -- with the state derived from it, which is
  exactly how focus works. The states are written before any handler is told, so a
  handler reading `element.states` sees the answer rather than the question.
- **There is no bindings-first step.** That ordering exists for keys so a focused
  input cannot swallow Ctrl-C, and there is no mouse analogue of being unable to
  quit -- so `onMouse()` runs **after** the tree, which is the useful position
  anyway: everything the tree did not claim, _including_ the reports that landed on
  no element at all, which nothing in the tree can see. Stopping a `mousedown`
  there suppresses click-to-focus, which is the mouse's default action the way Tab
  is a key's. `current` is `undefined` for those handlers, because the event is
  past the tree.
- **Click-to-focus leaves the focus alone where nothing under the pointer is
  focusable.** A browser blurs there; this does not, because what that comes to in
  a terminal is the keyboard stopping working because the pointer brushed a
  border, and a click that landed on nothing focusable said nothing about focus.
  Moving focus is what the ring is for.
- **A stopped `mouseup` does not cancel the derived `click`, and finding that out
  took a demo.** Stopping an event stops it _bubbling_; it does not cancel a
  different event, which is the DOM's rule. The first version gated the click on the
  mouseup, and `05-drag.js` walked straight into it: a slider stops the mouseup
  because it owns the drag, and then silently lost the clicks it also wanted -- with
  nothing to point at, since the two spellings look identical from outside. A
  component that wants neither stops both, which is discoverable in a way the other
  way round is not. `should follow a release that something stopped, because they are
  two events` is the guard, and its sibling asserts the click is still stoppable
  itself.
- **A click lands on the nearest box containing both ends.** A press on the text
  inside a button and a release on the button's padding is a click on the button,
  which is the DOM's rule and what everybody expects. A release off the canvas
  needs no guard of its own: there is nothing under it to have anything in common
  with, and an `inside` conjunct written here was deleted again because the suite
  stayed green without it.
- **The hover states are cleared when the router stops, and the focus is not.**
  Nothing will ever clear them otherwise -- the reports have stopped -- so a
  highlight would outlive the tracking that produced it, which is a wrong cell on
  screen forever. Silently, because dispatching into a component while the router
  is being torn down is a worse rule. The asymmetry with focus is the point: focus
  is the app's and survives a prompt borrowing the stream, while hover is the
  pointer's and the pointer has gone.
- **The tracking mode is the loudest entry on the restore list.** A shell left in
  one puts `ESC [ < 35 ; 40 ; 12 M` into whatever the user types next every time
  they move the pointer over the window, which has to be reset by hand -- worse
  than the paste markers and much worse than a hidden cursor. `1006` goes on
  before the tracking mode and off after it, so there is never a moment in which
  the mouse is being reported in an encoding nothing reads, and the mode that was
  turned on is the mode that is turned off.
- **What turning it on takes away is text selection**, and that is stated in the
  demo and in the module docs rather than left to be discovered. A terminal
  reporting the mouse stops doing its own selection, so an app that enables
  tracking has, from the user's point of view, broken copy and paste; shift-drag
  overrides it in most terminals and not all. That was the argument for the
  selection ticket being a follow-on rather than an independent nice-to-have, and
  it is now answered under "Selection and the clipboard" -- `enableSelection()` is
  how an app gives it back, and the iTerm2 alt/option entry below is why the escape
  hatch was never enough on its own.
- **An inline app's mouse is a profile setting away from being switched off
  entirely, and nothing can detect that.** iTerm2 has
  `KEY_RESTRICT_MOUSE_REPORTING_TO_ALTERNATE_SCREEN_MODE` -- "Restrict Mouse
  Reporting to Alternate Screen Mode", default `@NO`
  (`sources/Settings/iTermProfilePreferences.m:1204`) -- and
  `-[PTYSession xtermMouseReporting]` (`PTYSession.m:7076-7084`) reads it: off the
  alternate screen, a profile with that on reports **nothing**, whatever modes the
  app set. So an inline mouse canvas can come up with tracking enabled, the modes
  acknowledged by DECRQM, and not one report ever arriving -- which looks exactly
  like a broken app and is a setting. Found while reading iTerm2 for SIG-128,
  unverified against a real terminal because it is a preference rather than a
  claim about bytes; `terminal-probe.mjs --mouse` is where somebody can settle it,
  since a probe that reports nothing at all in step three on one profile and
  everything on another is the A/B. The full-screen backend is the answer for an
  app that cannot live without the pointer.
- **A write that failed is swallowed along with a terminal that said nothing**, and
  the two are not the same thing. `InputRouter.query()` rejects over a failed write
  on the ground that a broken stream is not a quiet terminal; `relocate()` runs
  inside the stream's `data` listener, where there is nobody to tell and a frame
  must not come down over a mouse move -- so a stream fault costs the mouse and
  nothing else, silently. Written down because it cost a debugging round: the
  screen model in the test suite threw over the `CSI 6 n` it had not been taught,
  and that is where the throw went. The model now models the request as nothing,
  which is what it is -- it changes no cell, and the answer arrives on the input
  stream.
- **`terminal-probe.mjs --mouse` is where the claims only a terminal can settle
  went, and there are more of them here than anywhere else in the stack.** Every
  one is about what a terminal _sends_ rather than about what this reads: whether
  yours answers in SGR at all, whether `1003` is implemented here, whether a click
  past column 223 survives, whether DECRQM will say the modes took, and whether the
  inline origin arithmetic comes out right on a screen nothing simulated. Eight
  steps, each with its own `the claim:` line, and the last of them is the one no
  test can reach: a real inline canvas learns its row from a real cursor report,
  and clicking the target it drew has to report the cell it is drawn in.

  Two things it can say that are worth knowing before reading it. The X10 fallback
  is worse than "breaks past 223" here, because stdin is decoded as UTF-8 and a
  byte past 127 is not a character at all -- so it breaks at column 95. And the
  `1002`-against-`1003` step is an A/B rather than a description: it counts the
  motion reports each mode produces, which is what `:hover`'s wire cost looks like
  as a number on the terminal you are actually using.

  Driving it found a bug in itself, which is the argument for driving it: it read
  `backend.origin` _after_ `backend.done()`, and giving the rows back is exactly
  what makes the origin unknown again -- so it printed `<unknown>` beside a press
  that had translated perfectly, two lines contradicting each other.

- **A router chooses its surface and its tracking mode when it is built, and one
  router per step is a mode that flickers.** The first version of `--mouse` built
  seven, and what that came to on the wire was **fourteen mode changes in under two
  seconds**, twice inside the same millisecond -- measured by capturing every
  `ESC [ ? 100n h/l` the probe wrote. A mode that goes on and off seven times is
  indistinguishable from an app that has lost track of whether it turned one on,
  so it was worth fixing whatever else was true. Reported from a real terminal,
  which is the only place it could have been.

  What this entry used to say next, and what SIG-128 took out, is that iTerm2's
  offer to turn mouse reporting off was iTerm2 spotting the churn. It was not:
  there is no mode-churn heuristic anywhere in iTerm2, the dialog is an echo
  detector, and the entry below is where that is settled with a citation. The
  giveaway was already written down -- the dialog survived this fix -- and it
  should have been read as the attribution failing rather than as a second cause.

  The fix separates the two halves. The **surface** does not need a new router, so
  it delegates to a `target` the probe swaps -- which is what lets the
  inline-origin step share the router every other step uses. The **tracking mode**
  genuinely does change once, so the `1003` step moved to the end. Four mode
  changes now: on, the one switch, off. An app has no such problem, because an app
  has one router; a probe that demonstrates every mode is the one caller that has
  to think about it.

  The step that swaps the surface asks `backend.locate()` itself rather than
  letting the router find out lazily. That is the documented contract rather than
  reaching past it -- `locate(probe)` takes the probe because the router owns stdin
  -- and it is what keeps the step honest: the lazy path costs the report that
  discovers the origin is unknown, and a step whose first click does nothing is a
  step nobody trusts the rest of.

- **A write that does not go through the backend moves an inline canvas and not
  its origin, and with the mouse on that is silently wrong coordinates.** The
  anchor is a row the canvas learnt once; a `console.log()` or a bare
  `process.stdout.write()` underneath it scrolls the screen, so the frame walks up
  while the canvas goes on believing where it started -- and every report then
  translates to a cell a few rows below the one you clicked. `backend.write()` is
  the way to put a line above a live region precisely because it erases, writes and
  reserves the rows again, which throws the anchor away and makes the next report
  re-learn it.

  This is the already-recorded `console.log()`-after-`dispose()` hazard with a
  sharper edge: there the _erase_ was wrong and you could see it, here the
  arithmetic is wrong and everything looks fine. Reported from iTerm2 against the
  probe's own origin step, in the exact words the mechanism predicts -- the target
  stopped taking clicks and the last few printed lines took them instead, because
  that is where the canvas still thought it was. The step paints its feedback into
  the frame now, which is what a live region is for.

- **iTerm2 overrides mouse reporting with alt/option, not shift.** Which key gets
  selection back is the terminal's own and is nothing an app can influence or
  detect, so the probe asks rather than asserting: shift in xterm and most of what
  followed it, and **alt/option in iTerm2, where shift does nothing at all**. Worth
  having written down because the first person to hit it assumes the app broke, and
  because the "shift-drag overrides it in most terminals and not all" this file
  already said turns out to have iTerm2 on the wrong side of it.
- **Every report that arrives prints something, and that is enforced in `live()`
  rather than left to each step.** It was reported three separate times before it
  was taken as a rule, which is the part worth recording: both motion steps
  summarised at the end and printed nothing while they ran, and the wheel step
  printed only the _first_ turn of each direction, so it went quiet after up and
  down however much anybody scrolled. All three were reported as doing nothing,
  which is the correct reading of a screen with nothing on it -- and all three were
  working perfectly.

  Fixing them one at a time was the wrong shape, because the next step to go quiet
  would have been the next report. So what a step's own `render` declines to
  describe now gets a fallback line, and silence means what it should: that no
  report arrived at all, which is itself a finding. The `1003` step is unreadably
  fast on purpose -- that is what the wire is carrying, and a step that summarised
  it would be describing the cost rather than showing it.

  One step opts out, and it is the one that must: the inline-origin step holds an
  anchored canvas, and a write underneath it scrolls the frame out from under the
  origin it learnt. It draws its feedback into the frame instead, which is the
  entry above, seen from the other side.

- **iTerm2's offer to turn mouse reporting off is an _echo_ detector, and it was
  the probe printing the report that armed it.** The entry this replaces said the
  dialog -- "Looks like mouse reporting was left on when an ssh session ended
  unexpectedly or an app misbehaved. Turn it off?" -- was unresolved, and guessed at
  the **main screen**, on the theory that an app which legitimately wants the mouse
  is almost always on the alternate buffer. The guess was wrong in both directions
  and the source settles it (iTerm2 master `91411f5`, 2026-09-30):

  - `-[PTYSession writeMouseReport:]` (`sources/PTYSession/PTYSession.m:14245`)
    calls `detectTurdsForReportData:type:` for **every report iTerm2 sends**, gated
    on the `AutodetectMouseReportingStuck` advanced setting -- **default `YES`**,
    and its own description is the whole answer:
    _"Automatically detect when mouse reporting got stuck on? This watches for
    parts of mouse reporting control sequences being printed to the screen"_
    (`sources/Settings/iTermAdvancedSettingsModel.m:373`).
  - `detectTurdsForReportData:type:` (`PTYSession.m:14258`) reduces the report to
    its **printable residue**: drop the `ESC` and the two bytes after it --
    `if (c == 27) { // Shells generally swallow esc and two characters after it,
    then echo the rest. ignoreCount = 3; }` -- then every byte under 32, keep the
    last 32 of what survives, accumulating onto the previous detector's residue
    while that is under 100ms old. For `ESC [ < 0 ; 41 ; 13 M` the residue is
    `0;41;13M`.
  - `if (string.length > 6)` it arms `[_expect expectRegularExpression:[string
    it_escapedForRegex] ... deadline:[NSDate dateWithTimeIntervalSinceNow:0.1]]`
    (`PTYSession.m:14300-14312`).
  - Expectations are matched by
    `-[PTYTriggerEvaluator reallyCheckTriggersOnPartialLine:...]`
    (`sources/Triggers/PTYTriggerEvaluator.m:173-183`) against
    `stringLine.stringValue`, unanchored -- the **text the program printed**. Only
    printable characters reach that line, through `terminalAppendString:` and
    `terminalAppendAsciiData:`
    (`sources/VT100Screen/VT100ScreenMutableState+TerminalDelegate.m:58,84`), so
    the escape sequences an app writes never count.
  - A match reaches `didDetectTurdOfType:` (`PTYSession.m:14320`), and if
    `_xtermMouseReportingEverAllowed && terminal.mouseMode != MOUSE_REPORTING_NONE`
    it offers (`turnOffMouseReportingOrOffer:`, `PTYSession.m:18243`).

  So the condition is: **the program prints a mouse report's own digits within
  100ms of iTerm2 sending it.** Nothing in that chain reads the alternate screen.
  The one place it could have -- `triggerEvaluatorShouldUseTriggers`
  (`VT100ScreenMutableState.m:7567`), which turns triggers off in interactive apps
  -- falls through to the profile's `Enable Triggers in Interactive Apps`, which
  **defaults to `@YES`** (`iTermProfilePreferences.m:1281`), so the detector runs
  on the alternate buffer too. Nor is it a rate: one armed report is enough, and a
  press in the very corner is never armed at all, because `0;1;1M` is six
  characters and the guard is `> 6`.

  The probe was doing exactly the thing that defines a stuck mouse. Its raw step
  printed `"ESC [<0;41;13M"`, which holds `0;41;13M` verbatim, inside the 50ms its
  own drain timer takes -- so iTerm2 was reading the stream correctly and the one
  caller entitled to print a report was the one caller that must not. It prints
  `"ESC [ < 0 ; 41 ; 13 M"` now, which is how this file spells a sequence anyway.
  `should not be printed verbatim by the probe, which iTerm2 reads as a stuck
  mouse` in `packages/cli/test/mouse-echo.test.ts` is the guard, and it
  **transcribes** the residue rule rather than hard-coding it -- with both sides
  of each boundary asserted, which the first version was not: it had length 6
  false and length 8 true and nothing at 7, so `> 6` could have become `>= 8`
  with the suite green, and no fixture reached the 32-byte cap at all. A
  threshold asserted on one side is the same defect as a test that passes with
  the thing it is named for deleted; it just takes a boundary value rather than a
  deletion to see it.

  That change also claimed the step's own line (`every raw line holds "ESC [ <"`)
  was now literally true of the lines under it, and it was not. `tap` records
  every chunk, and the chunk holding the `q` that _ends_ the step is one -- so
  every raw step on every run printed `raw "q"` last, which holds neither
  `ESC [ <` nor the legacy `ESC [ M`. Two halves to that. The quit chunk is not
  recorded, through an `onMatch` on `untilKey()` that runs inside the router's
  dispatch -- which precedes the tap on that chunk, because the router's `data`
  listener was attached first, and is why it cannot be done after the await. And
  the claim is narrowed to a raw line **of a report**, because a key the reader
  presses mid-step is still shown and no suppression should hide it: an arrow key
  prints `ESC [ A`, which is a line the unqualified claim could never have been
  true of either.

  Measured rather than reasoned, by stripping the escape sequences out of each
  one's real output and searching it for the residue: `04-mouse.js`, `05-drag.js`
  and `06-panes.js` put **no** residue on screen -- they print `(39, 11)` -- and
  the probe's raw step put one there for **every** report that arrived. Which also
  retires the discriminator the old entry proposed: `06-panes.js` being quiet would
  have proved nothing, since it is quiet for printing coordinates rather than for
  being full screen.

  What it leaves for an app author is a real constraint rather than a sigil bug: a
  debug overlay, a log line or a `--verbose` dump that writes a report's bytes
  where the user can see them will be offered this dialog, on any iTerm2 with the
  default settings, and the terminal is right to offer it. Print what the report
  _meant_, not what it _was_; if the bytes are the point, space them out.

- **"Never" on that dialog is stored under a key nobody would have looked for, and
  the catalog it was looked for in is the wrong mechanism.** The dialog's three
  buttons are Yes / Always / Never, and Never writes
  `[[iTermUserDefaults userDefaults] setBool:NO forKey:@"NoSyncTurnOffMouseReportingOnHostChange"]`
  (`PTYSession.m:18405-18408`, with the key at `PTYSession.m:247`) -- in
  `com.googlecode.iterm2`, since `+[iTermUserDefaults userDefaults]` is
  `NSUserDefaults standardUserDefaults` unless a custom suite is in play
  (`sources/Settings/iTermUserDefaults.m:99-113`). So **clearing it is
  `defaults delete com.googlecode.iterm2 NoSyncTurnOffMouseReportingOnHostChange`,
  with iTerm2 quit first**, because it writes prefs on the way out and would
  otherwise put the value back; or Settings → Advanced → "Always turn off mouse
  reporting when host changes?" → back to **Unspecified**, which is the same key
  exposed as a tri-state (`iTermAdvancedSettingsModel.m:777`). `nil` there is what
  means "ask", which is why deleting the key is the un-suppress rather than setting
  it to anything. The _other_ key worth clearing is
  `NoSyncNeverAskAboutMouseReportingFrustration`, because it is read as a gate on
  this dialog too (`PTYSession.m:14248` and `14324`) even though it is set by a
  different nag about Cmd-C.

  It is not in `NoSyncSuppressedAlertsCatalog`, and that is a fact about the
  mechanism rather than a flush that had not happened: that catalog tracks
  `iTermWarning` modals -- "Tracks alerts (iTermWarning) that were auto-answered
  because the user previously chose 'remember my choice'"
  (`sources/Infrastructure/iTermSuppressedAlerts.swift:5-8`) -- and this is an
  `iTermAnnouncementViewController`, the banner that slides down inside the
  session. Announcements keep their suppression in their own keys and appear in no
  catalog, so the right place to look for any of them is the `kTurnOff...UserDefaultsKey`
  constants at the top of `PTYSession.m`.

- **The same dialog has a second door, and no sigil app can reach it.**
  `maybeResetTerminalStateOnHostChange:` (`PTYSession.m:18280`) offers it when
  shell integration reports a **host change** with tracking still on -- the
  genuinely stuck case the wording is written for. It is gated on
  `previousHostName && ![previousHostName isEqualToString:host.hostname] &&
  !viaSSHIntegration && !bothLocalhost` (`PTYSession.m:18226-18229`), so a local run
  never reaches it. Worth writing down because it is why the wording mentions ssh
  at all, and because it means a sigil app that really does leave tracking on after
  dying over ssh gets told -- which is the restore list working from the far side.
  iTerm2 says the two doors itself, in the comment over the announcement's
  identifier: _"This used to be only for host change but now it also runs off an
  expectation"_ (`PTYSession.m:251`). The expectation is the echo detector, and the
  stale name is why the user-defaults key reads `OnHostChange` for a dialog that a
  local run with no shell integration can still raise.

- **There is no mode-churn heuristic in iTerm2, so the churn entry above was right
  about the bug and wrong about the dialog.** Grepping every user-facing string
  that mentions mouse reporting finds three and only three:
  `PTYSession.MouseReportingLeftOn`, which is this one and whose only two triggers
  are the echo detector and the host change; `NaggingController.MouseReportingFrustration`
  (`sources/PTYSession/iTermNaggingController.m:501`), a different sentence about a
  drag followed by Cmd-C; and `PTYSession.HorizontalScrollInfo`
  (`PTYSession.m:21988`), which is informational. Nothing counts mode changes. So
  fourteen mode changes in two seconds was a real bug and worth the fix on its own
  terms -- a mode that flickers is a mode nobody can reason about -- but the
  sentence attributing the dialog to it was a guess, and the fact that the dialog
  survived the fix is what should have been read as the guess failing rather than
  as a second cause.

- **The mode-transition discipline was audited on the wire and is exactly what this
  file claims.** Not read and reasoned about: each demo and the probe were spawned
  over streams that answer `isTTY`, with `process.stdout.write` wrapped to record
  every `CSI ? Ps h` and `CSI ? Ps l` with the millisecond it was written at.
  `04-mouse.js`, `05-drag.js` and `06-panes.js` each write **four** mouse-related
  transitions and no more -- `1006h`, `1003h`, then `1003l`, `1006l` -- so `1006`
  goes on before the tracking mode and off after it, nothing is turned on twice,
  and nothing is turned off that was not on. `06-panes.js` adds `1049h`/`1049l`
  around them and asks for no cursor report, which is the full-screen origin being
  free. The probe writes **eight**, because it builds two routers: `1006h 1002h`,
  then `1002l 1006l 1006h 1003h` inside one millisecond for the `1003` switch, then
  `1003l 1006l`. That is the "four mode changes" this file already records, counted
  the way the fourteen were counted -- **tracking**-mode changes, two per router --
  and the encoding's four ride along with them. Written out because the two counts
  are of different things and the next reader should not have to work out which.
- **The end-to-end test is the half nothing else can say.**
  `test/input/mouse-router.test.ts` hands the router a canvas that already knows
  where it sits, which is the only way to test the routing rules on their own;
  `test/renderer/mouse.test.ts` puts a real renderer over a real inline backend
  over the screen model, answers a real cursor report from the model's own cursor,
  and asserts that a report naming a screen cell reaches the element painted
  there. Neither replaces the other.
- **The demo's own `q` key is the interaction worth showing.** `03-focus.js` quits
  on `q` only when nothing is focused, because there it is a character somebody
  may be typing into a field. `04-mouse.js` cannot afford that guard: click-to-focus
  means a click leaves something focused, so the guard made `q` stop working the
  moment you clicked anything -- which it did, until it was run.
- **Three demos, and each one is for a claim the others cannot make.**
  `04-mouse.js` is hover, click-to-focus and the wheel over an inline canvas.
  `05-drag.js` is the capture, which is invisible until something is dragged past
  the edge of the region -- and it is the demo that found the `mouseup`/`click`
  conflation above. `06-panes.js` is the full-screen backend, where translating a
  report is free, spent on the three things the hit test claims: a scrolled box is
  where it is drawn, a clipped one is not hittable where it is clipped, and a
  `z-index` overlay is hit before what it covers. None of them can be driven by the
  demos test, which spawns with stdin ignored, so each takes the no-terminal branch
  there and was exercised by hand through a faked TTY that answers the cursor
  request -- without that answer the canvas never learns its row and every report is
  dropped, which is the demo behaving correctly and looks exactly like a broken one.
- **An overlay whose only opacity is a background is transparent at colour level
  zero**, which is degradation working and reads as a broken demo. `06-panes.js`
  fills its overlay with three lines of text as well, so the stacking order is
  legible on a terminal with `NO_COLOR` set. Worth knowing before drawing anything
  that has to cover what is behind it: the fill is a `background-color`, and level 0
  drops colour.
- **The router counts presses, and there is no double-click event (SIG-1242).**
  `MouseEvent.clicks` is the number of presses of one button, on one cell, each within
  `DOUBLE_CLICK_MS` of the one before: `1` for a press on its own, then `2`, `3` and on for as
  long as they keep coming. It is on a `mousedown`, on the `mouseup` that ends it and on the
  `click` that follows, all with the count of the press they belong to, and `undefined` on
  everything else (motion, the wheel, a release whose press the router never saw). It is counted
  at the press, on the **cell** and not the element -- a terminal's double-click is two presses on
  one cell, and a text view needs the cell, since two presses a cell apart are two words -- and
  measured press to press, not from the release, which is the DOM's. `performance.now()` is the
  clock, for `chunk-reader.ts`'s reason: it cannot go backwards, so a wall clock stepped back
  cannot make two presses an hour apart a double-click. The count is the router's because the
  question it answers has two askers that cannot share a component: `TerminalView` selects a
  word on the second press and a line on the third, which the single-interval counting below
  does not say, and `enableSelection()` is a router-level handler with no component to count in.
  It is deliberately only a count: whether the second press means anything is the handler's, which
  is the reason the entry below left counting to each component, and `Pane`, `ListView` and
  `Treemap` still count their own because what a second click is on each differs. The number
  they and the router read is the same one, which moved into `pointer.ts` and is re-exported from
  `@ttylabs/sigil/input` unchanged. Pinned by `a count of presses in a row` in
  `test/input/mouse-router.test.ts`.
- **There is no double-click event, and there is one number for what a double-click
  is (SIG-280).** The router reported a `click` and no count (it counts presses now,
  SIG-1242, in the entry above), and a count carried on every event for the few
  components that want one was not worth it -- `Pane` counted
  its own edge's against a private 400ms. `ListView` was the second component to
  want one and the tree will be the third, so the number moved here as
  `DOUBLE_CLICK_MS`, published from `@ttylabs/sigil/input`, and both count against
  it: two components with two numbers is two mice. Counting stays each component's,
  because what a second click _is_ differs -- the click that ends a drag of the
  pane's edge is not a click on anything, and a list's second click activates
  without undoing the toggle the first one made.

- **An element can hear a drag it does not hold, by asking: `hearsDrags`
  (SIG-501).** The capture above sends every move of a drag to what the press
  landed on, and an element the drag crosses was told its `mouseenter` and
  `mouseleave` and nothing between them. SIG-492 found the cost: a `Treemap` the
  drag crossed reported the tile the drag came in over, and the right one only at
  the first move after the release. An element that sets `hearsDrags` is now also
  handed each move of somebody else's drag while it has `:hover`, as a
  `mousemove` addressed to itself. The capture is not touched, and the change is
  only additive: the holder gets the same moves and the same release as before,
  first, and an element that never set the field is told exactly what it was.

  What the web does, since the router borrows from it, is three different things,
  and this is the third. Plain mouse events have no capture: during a held drag a
  `mousemove`, `mouseover` and `mouseout` go to whatever is under the pointer.
  Pointer Events' `setPointerCapture()` sends every pointer event to the capture
  target and fires the boundary events as though the pointer stayed inside it, so
  nothing else hears anything. HTML drag and drop suppresses the mouse events and
  tells the element under the pointer `dragenter`, `dragover` and `dragleave` while
  the source holds the drag. The router already took the target from pointer
  capture and `:hover`, enter and leave from plain mouse events (SIG-106);
  `hearsDrags` is the drag-and-drop half, an element under the pointer hearing a
  drag it does not own, opted into per element rather than given an event family.

  - **Opt-in, because a move with a button held means "my drag" to a component
    that has one.** Delivered to every element under the pointer, it would reach
    every `onMouse` in every app, and the scroll bar is the warning: with its own
    drag in progress it takes any event carrying a position. Off by default, so
    nothing that did not ask is told anything new, and the scroll box, the slider
    and the panes' edges are untouched.
  - **A `mousemove`, not a new kind.** "A drag is not an event" above holds:
    adding a `dragover` would widen an exported union every `onMouse` switches over
    for the sake of the one element that asked, and that element reads a move.
    It can tell another's drag from its own by whether it had the press **of
    `event.button`**, not by whether it had a press at all: a capture is per
    button, so an element holding the right button's press is still handed the
    left button's drag over it (review round 1). `should hand another button's
    drag to an element holding a press of its own` pins it.
  - **Addressed to the element itself, not bubbled, and not seen by the router's
    handlers**, the way `mouseenter` is addressed: an ancestor that did not ask
    must not be told, and the router's handlers have had this report's move
    already, from the holder -- one report is one move to them, which `should leave
    the capture as it was, and the router hearing each move once` counts.
  - **An element on the holder's own path is skipped**, since the holder's move
    bubbled through it and a second copy would be one report heard twice -- and if
    something below stopped that move, it stopped it from reaching the ancestor,
    which is what stopping means. The path is read once, before anybody is told,
    because a holder's handler may move itself out of the tree, and read again
    afterwards it would be shorter than the path the move went along -- one
    ancestor told twice (review round 1).
  - **After the holder, and whether or not the holder stopped its move.** The
    holder owns the drag, so it goes first; and stopping an event stops it
    bubbling without cancelling another one, the rule the click already follows.
  - **Under `mouse.motion` alone, read off the hovered chain.** Without `1003`
    there is no leave, so a move heard over the element would be the last thing it
    was told about the pointer -- the hover-from-a-press refusal above, in another
    form. Reading the chain `setHover()` just wrote, rather than hit-testing again,
    is what makes the moves fall while the element has `:hover`, which its own
    enter and leave bracket. Not quite "between the events": where an ancestor
    stopped the `mouseenter`, `setHover()` tells nobody further in, and the element
    has `:hover` unannounced -- which is also how an ordinary move then reaches it,
    so the overheard one is no different (review round 1, recorded rather than
    changed).
  - **A drag nobody holds counts as somebody else's.** A press on no element --
    past the tree's edge, inside the canvas -- still captures, and its moves reach
    the router's handlers alone. An element that asked hears them over it, since
    they are not its own either way.
  - **The moves and nothing else.** The release is the holder's, which is what
    ends its drag, and a drop -- the element under a release hearing it -- is a
    different question nobody has asked yet. The ticket was the motion.
  - **A field, not a prop.** A reserved prop is a name across `ElementProps`, the
    template types and three tests pinning the lists, for something only a
    component that owns `onMouse` decides. It can become one when an app asks.

- **`:hover` keeps following the pointer during a drag (SIG-501), and that was
  settled rather than left.** The ticket asked whether it should, and it already
  did: since SIG-106 the hover chain is written from the report whatever is held,
  and `should follow the pointer during a drag, while the target stays captured`
  pins it. Pointer capture would pin it to the holder instead, and that is
  refused. Every sheet with a `:hover` rule would change meaning during a drag;
  the drag-and-drop shape of a row lighting as something is dragged over it is the
  useful one; and the hovered chain is what bounds the moves `hearsDrags` hands
  out, so the two halves agree about where the pointer is. A holder that wants to
  stay lit while it is dragged off itself knows it holds the drag, because it had
  the press, and can say so with a class.

### Selection and the clipboard

What SIG-106 took away, SIG-107 gives back. The argument is not that selection is
a nice feature: **mouse tracking removes the terminal's own selection**, so an
app that enabled it has, from the user's point of view, broken copy and paste --
and the escape hatch is weaker than the ticket assumed, because this file already
records that **iTerm2 overrides tracking with alt/option and shift does nothing
there at all**. Which key gets selection back is the terminal's own and is nothing
an app can influence or detect, so an app that wants it has to have its own.

`src/canvas/selection.ts` is the model, `src/element/selection.ts` is which cells
may be copied, `src/terminal/clipboard.ts` is OSC 52, and
`src/renderer/selection.ts` is the gesture.

- **A selection is two cells over the painted grid, not a range over the element
  tree.** The tree version is to walk the texts between two elements and
  concatenate, which gives semantically tidy text and needs a **reading order for a
  flexbox tree**, which flexbox has not got: a `row-reverse` of three texts has no
  answer, and an absolutely positioned overlay sitting on top of a paragraph has a
  worse one. The grid is what the user is pointing at, it already knows what a wide
  cluster is and where its continuation went, `toLines()` was already here, and one
  cell pair gives both a linear and a rectangular selection with no second model.
  What it costs is that the text is **laid-out** text -- a wrapped paragraph copies
  with its wrap points in it -- which is what selecting from a terminal has always
  given you.
- **It spans the whole canvas rather than the nearest clipping box, which is the
  first question the ticket left open.** Scoped is more useful in a two-pane layout
  and is also where the grid model stops being a grid model: an anchor that belongs
  to a box has to carry an element identity, and then the selection is a tree
  reference after all -- with no answer for an anchor in one pane and a focus in
  another, or for a box that scrolls or unmounts mid-drag. What scoping was _for_
  is already answered twice over from the same two coordinates. **Block mode** is
  the real need: a rectangular drag down one pane copies exactly that pane's
  columns, which is asserted end to end -- an alt-drag down the demo's left pane
  copies `alpha\nbravo\ncharlie` and none of the right one. And
  `selectable={false}` is the answer for a pane that must never be copied at all.
  So: the whole canvas, with two narrower mechanisms doing the job scoping was
  wanted for.
- **There is no default binding for copy, which is the second question.** Ctrl-C
  is the abort, and the binding order exists precisely so that an app cannot become
  unquittable -- a framework that made Ctrl-C mean copy _whenever something was
  selected_ would be that failure wearing a condition, which is worse than the
  unconditional version because the same key then does two things depending on
  invisible state. Ctrl-Shift-C reaches a terminal as the same `0x03` Ctrl-C does
  without the Kitty keyboard protocol, which SIG-854 reads where an app asks for it
  and which still is not what a default can lean on: a framework claiming the key
  would be claiming one most terminals cannot send. And there is no
  third convention a terminal app can rely on. So `enableSelection()` binds nothing
  for it and `handle.copy()` is what an app calls; the demo picks Ctrl-Y, which is
  the app's choice rather than the framework's. It keeps vi's yank mnemonic while
  being a chord a text field cannot swallow, which a bare `y` is not, and it
  arrives on every layout with nothing configured -- which the two keys nano uses
  do not. nano's `^6` is _Set Mark_ rather than copy, and it reaches a terminal as
  `0x1E` only because `^` sits on the 6 key, so a layout that moves `^` sends
  something else or nothing; nano's copy is `M-6`, which decodes cleanly here as
  meta with a name of `6` and then depends on the terminal mapping Option to Esc+,
  a per-profile setting on macOS. Both are hearable and neither is portable.
- **`copyOnRelease` is a boolean, off by default, and the release that ends a drag is the
  one trigger an app can claim without a key (SIG-856).** The first caller to need a copy
  with no binding was an example whose every chord was taken: Ctrl-C quits, Ctrl-Shift-C is
  that byte again, and the line editor reads most of the rest. A terminal's own "copy on
  select" is also release, so it asks nothing to be learned. It is a boolean and not a
  callback because the thing it does is `copy()`, which already takes its options from
  `clipboard`: a function would be a second way to say what the first already says, and an
  app that wants something else on release has `onMouse()` and the handle. **Only a release
  this driver's own press began copies.** The first version in an example keyed on "a
  selection exists", and probes found that a lone left release, or one whose press had
  shift held, re-copied what an earlier drag left behind -- text the user did not just
  select, read at that moment off cells the text might have scrolled away from. So a
  `pressed` flag is set by an unshifted left press and read-and-cleared by every left
  release, both **before** the shift test: a shifted release ends the press all the same, and
  a shifted press is not one of ours and ends one still standing, which a release the driver
  never heard (a text area stops it) leaves. A resize clears it with the anchor, so the
  gesture ends in one place.
  It is not `anchor`, which is left standing after a release so that `extend()` has a mode
  and so cannot say whether a button is down. A click copies nothing for the reason it
  selects nothing: the press clears the selection and the first motion makes one -- and there
  is no check for a selection beside it, because `copy()` already refuses an empty text, which
  is also what keeps an OSC 52 from clearing a clipboard. Pinned
  in `test/renderer/selection.test.ts`: the drag, the click, the lone release, the
  shift-led release, off by default, and `clipboard` applying.
- **Shift-arrow _is_ bound, and the asymmetry is about what can be heard.** A
  shift-arrow is a distinct sequence -- `CSI 1 ; 2 A` -- that nothing else claims,
  where no copy chord is; so the keyboard half is real and the copy half cannot be.
  It acts **only while nothing is focused**, which is the rule `03-focus.js`
  already follows for its own `q`: a binding is ahead of the focused element, and
  shift-arrow inside a text field is that field's. With no selection it starts one
  at the canvas's own origin, which is the only cell this layer can name without
  inventing a caret nothing else reads.
- **The highlight is a style override applied at paint time, and nothing is ever
  written into the cells.** `Painter.overlay()` re-styles a run of cells the tree
  has already drawn, and it is called last inside the same `backend.render()` -- so
  the highlight is recomputed from the live selection on every frame and `paint()`'s
  own `clear()` is what removes the last one. The alternative is to write it in as
  though something had painted it, after which it survives into the next frame's
  diff and a selection that moved leaves the old one behind.
- **`CellBuffer.restyle()` carries a style to the other half of a wide cluster,
  and that is the grid's rather than a caller's.** `put()` writes one index to both
  halves and the **diff draws the lead and skips the continuation**, so a style
  written to one half alone is a style the terminal is never told about: the glyph
  comes out in the other half's style and the highlight vanishes. Reading it from
  either half gives the same answer for the same reason, so a selection that
  touched either cell highlights the cluster whole -- which is also what extraction
  does, by growing a run left onto its lead. Pinned twice: as a unit, and by a
  **replay against the model terminal** in `diff.test.ts`, which is the only place
  the overlay meets the diff.
- **`overlay()` takes a run rather than a rectangle, because the one rule it needs
  is about a row.** Visiting a continuation after its lead applies the transform
  twice, and the transform is **not idempotent**: it toggles. A selected wide
  cluster therefore came out _not_ highlighted. So a continuation is skipped unless
  it is the run's first cell, where its lead sits outside the run and `restyle()` is
  what reaches it. `should not invert a wide cluster twice` is the guard.
- **The highlight toggles reverse video rather than setting it.** Setting the bit
  makes a selection over a run an app already drew `inverse` invisible, which is the
  one case a highlight exists for; toggling it un-inverts that run, which is what a
  terminal's own selection does to one.
- **Nothing is drawn at colour level 0, and the selection still copies.** The rule
  the prompt caret already follows said one layer along: at level 0 the seven
  attributes go too, so a reverse-video highlight would be the one sequence
  `NO_COLOR` could not switch off. The two ways to reach level 0 are a pipe and
  `NO_COLOR`; the first has no interactive selection and the second is a user who
  asked for no attributes. What is lost is the highlight and nothing else --
  `selectionText()` and `copy()` answer the same either way, which is asserted as a
  pair in one test, because a vitest worker's own level is 0 and a test that only
  asserted the absence would pass with the guard deleted. Inventing something else
  at level 0 -- brackets, a marker glyph -- is refused for a sharper reason than the
  degrader's: it would write _characters_ into the grid, which the selection would
  then copy.
- **The level is read in the renderer rather than in the canvas, which keeps the
  canvas ignorant of colour the way it already is.** `canvas/selection.ts` emits
  whatever style it was handed, exactly as `colorParams()` does; the renderer is
  where `cascade.media.colorLevel` already lives.
- **A selection change is a repaint and not a layout, so it is its own flag.** The
  restyler answers for what a _style_ change implies and `Marks` for what the tree
  recorded; a selection is neither an element nor a style, so nothing either of them
  holds can say it moved -- and `full` is the wrong flag, because it forces a layout
  and no box has moved. `repaint` is the third input to `needPaint`, beside
  `marks.paint` and `update.paint`.
- **A resize throws the selection away.** The cells it named describe a screen that
  no longer exists, which is exactly why the canvas discards both buffers there --
  so keeping a cell pair across one would name whatever the re-layout happens to put
  at those coordinates. Dropped rather than mapped, because there is nothing to map
  it through: the content moved and may have rewrapped.
- **The _gesture_ has to go with it, and clearing one and not the other put the
  selection straight back.** The renderer holds the selection and the driver holds
  the anchor, which is a cell of the same grid -- so a resize that cleared only the
  renderer's half left a drag still in progress writing the selection back from the
  pre-resize cell on its very next motion report, with the highlight and
  `selectionText()` both returning and anchored where nothing is any more.
  `extend()` read the same stale anchor. So `enableSelection()` subscribes to
  `input.onResize()` and clears the anchor, which ends the gesture: `mousemove` is
  gated on the anchor existing, and a release is a `mouseup` the driver ignores. The
  **anchor and nothing else** -- a `view.setSelection(undefined)` here as well would
  be a second mechanism for a thing the renderer already owns, which is the masking
  recorded two entries below. The unsubscribe is "put back what you attached", the
  rule the `EPIPE` guard and every restore-list entry already follow, and it has an
  assertion of its own because what it leaves behind is a handler rather than a wrong
  pixel.

  **"Every other path is gated on the anchor" is one path wider than the code, and
  the honest version names the way out.** `extend()` falls back to
  `view.selection?.anchor`, which is what makes it work after a bare
  `view.setSelection()` and is worth keeping for that -- so during the resize
  fan-out itself, an **app** handler on `input.onResize` that calls `extend()`
  before the renderer's own clear has run reads the stale selection and writes it
  back, and the `anchor ??=` beside it resurrects the anchor too. Nothing in the
  framework calls `extend()` in that window, and once both clears have run there is
  neither an anchor nor a selection to fall back to, so the next shift-arrow calls
  `begin(0, 0)` rather than reading a cell of the old grid -- which is the half that
  is guaranteed and is pinned by `should begin fresh rather than from a stale anchor
  when extend follows a resize`. The other half is an app doing it to itself, and is
  recorded rather than guarded: the alternative is clearing the renderer's half from
  the driver as well, which is exactly the second mechanism the paragraph above
  refuses.

- **The sabotage pass found none of that, and the reason is the method's own
  boundary rather than a slip.** Twenty-six guards were each deleted and each
  failed a named test, which is a true statement about the guards that **exist** --
  and a pass built out of deletions cannot find a guard nobody wrote. This one was
  found by review. The near miss is sharper than a missing test, and worth knowing
  as a shape: `should clear the selection on a resize` is **correct for what it
  claims** -- it is the renderer's rule, it calls `view.setSelection()` directly,
  and sabotaging `selected = undefined` fails it. What it cannot see is the
  _driver_, because it installs none; the gap was the **crossover**, one layer's
  event against another layer's state, and neither file's tests had a reason to
  reach for it. The audit that followed is the useful half: every test in the
  overlay block asserts a renderer claim through a renderer call, and every test in
  the driver block asserts a gesture through `input`, so the scopes were right and
  the crossing was simply absent. A sabotage pass answers "is this guard load
  bearing"; it never answers "is a guard missing", and reading it as the second is
  how a review round finds something a green suite did not.

  Three more rounds of review found four more of exactly that shape, which is what
  makes it a rule rather than one anecdote: `inSelection()` against
  `selectionRuns()`, `selectable` asked at a cluster's two halves, `extend()`'s
  fallback against the gesture's anchor, and `visibility: hidden` on the mask with
  no test. Every one is either two readers of one rule or a rule with no reader at
  all, and a deletion-based pass can see neither -- it asks whether the code that is
  there is load bearing, and all four were about code that agreed with itself.

- **A scroll under a selection clears it, and the highlight is never moved with the text
  (SIG-875).** `enableSelection()` was on in the chat and cloud shell examples, and a wheel
  notch over their `ScrollBox` moved the text and left the highlight on the same screen
  cells -- which then marked text the user never dragged over. What was copied stayed right,
  because it was read when the drag ended; only the paint was wrong. The choice was between
  clearing and anchoring the selection in content coordinates, and the second is the tree
  reference the grid decision above refuses: it would need an element identity, an answer
  for a box that scrolls differently from the one beside it, and one for a box that
  unmounts. Clearing is also what a terminal commonly does when its own screen scrolls under a
  selection (not every one: some keep it attached to the text), so it is a familiar
  answer rather than a surprising one.

  **The renderer hears it from the tree, not from the router.** The scroll box stops the
  wheel before the router's own handlers run, so the driver never sees it -- and a driver
  that did would still miss `scrollBy()`, a dragged thumb, a key, `scrollIntoView()` and a
  `scrollTo()` an app writes by hand. `Element.scrollTo()` is the only writer of `scroll`, so
  it records the element under a new `scrolled` mark, which is kept apart from `layout`
  (a scroll marks both) because `layout` cannot say _why_: an edited text lands there too,
  and only a scroll moves what is under a cell pair. `drainMarks()` reads it and drops the
  selection and asks for a repaint. The renderer's own `selected` is the thing cleared,
  with no second clear in the driver, for the reason the resize entry above gives.

  **`scrollTo()` is not the only way to write the mark any more (SIG-888).** Text can move with
  no offset to change -- a column kept by hand, a pager that drops as many rows as it appends,
  a view a paint brings back -- so `Element.moved()` records `scrolled` too, and
  `scrollTo(x, y, { carried: true })` leaves it out for an offset that moved with its text.
  The renderer also looks at the set once more **after `paint()`** and before the highlight
  is laid over the cells, so a move said from inside a paint clears the selection in that
  frame. Both are recorded under "The element tree" in `src/element/AGENTS.md`.

  **A layout that moves a viewport clears it too (SIG-897).** Text can also move with nobody
  scrolling and nobody saying so: a sibling above grows. `arrange()` records each viewport
  whose origin moved, with the box it had, and the renderer judges that after the layout
  against the same selection runs; see "A layout moves a viewport and nobody scrolled it" in
  `src/element/AGENTS.md`. The late look's own box is **this** frame's, which is where a
  paint left the viewport -- the comment on `scrolledUnderSelection()` used to say it was the
  last frame's for both callers. Unlike a scroll, a viewport that ended the frame where it began
  is skipped: two layouts of one frame are the frame's, not a person's wheel.

  **Only a box that overlaps the selection clears it.** The test is the viewport's `box`,
  and its `clip` where an ancestor clips it, against the rows `selectionRuns()` says the
  selection covers. A log scrolling in one pane leaves a single-row or block selection in
  another alone; a linear selection that spans rows covers whole rows between its ends, so a
  scroll anywhere on one of those rows clears it. The box is the one the last frame laid out,
  which is the one the highlight was painted over. A viewport with no box has never been
  laid out and nothing was painted under it, and one an outer viewport has scrolled out of
  sight has an empty clip: nothing it scrolls moves a cell on screen. Deliberately not
  asked: whether the offset ended where it started within one frame, or whether the element
  clips at all. A wheel up and down between two frames clears, and so does a `scrollTo()`
  on a box that does not clip -- both are cheap to say and nothing does either.

  **What it costs, said plainly.** A box that scrolls on its own -- a log that follows its
  tail, a chat that appends -- clears a selection over it on every append, so text cannot be
  held selected in a stream. `copyOnRelease` is the answer there, and it copies what the
  drag **last showed** rather than what is selected at the release (SIG-881). Both of the
  limits SIG-875 first recorded here are gone, and two pieces of driver state did it.

  **The driver learns the selection went by looking at it, not by being told.** It keeps the
  `Selection` it last handed the renderer, `shown`, and compares it by identity with
  `view.selection` at the top of every mouse event and in `extend()`. A selection that is
  no longer the renderer's was dropped -- by a scroll, or by anything else that cleared it --
  and the driver ends the gesture it belonged to by dropping its `anchor`, which is the
  part of the resize rule that is the driver's own. No new member on `Renderer`, no
  callback, and no `setSelection(undefined)` in the driver: the renderer's `selected` is
  still cleared in one place. A notification would have had to say who cleared and why, for
  a drop the driver can already see by comparing two references. Only a selection the driver
  showed can be found gone, so a press and a scroll before the first motion leave the
  anchor alone -- nothing was cleared, so there is no selection that went out from under
  the drag.

  **A drag the scroll cut off stays cut off.** The next motion report does not select, and
  neither does the one after: further motion has no anchor to select from, which is the
  rule a resize already gives, rather than a re-anchor at the cell under the pointer. A
  re-anchor would make a drag over a log that appends a series of fragments, each cleared
  by the next append, and would put the anchor where the person did not press. The next
  press begins a drag of its own. A direct `extend()` after a drop begins afresh at the cell it
  is given, instead of reading the old anchor, **in the mode of the selection that was
  dropped** (SIG-887): a block stays a block, whether a scroll or a resize took it. The mode
  is read off the dropped `Selection` at the moment the driver notices (`reconcile()` still
  has it as `shown`), kept as `dropped`, and cleared by `clear()` and a left press, the two ways to
  have neither a selection nor an anchor without a drop to be noticed (anything else that puts
  a selection up replaces it on the next drop) -- so it cannot reach a selection it was not
  the mode of. It was linear before, which dropped a block selection to a linear one under the
  keyboard's hands for no reason anyone recorded. One after a selection that was **not**
  dropped is unchanged. Shift-arrow starts from
  the selection's focus and begins afresh when there is none, so it is unaffected.

  **What the release copies.** With `copyOnRelease` the driver reads `selectionText()` in an
  `onFrame()` handler, which runs at the top of a frame **before** `drainMarks()` drops the
  selection: the cells are the last frame's, which is what the person was looking at, so it is
  the text they saw under the selection. It is read on **every** frame while a press is down
  and the selection is the driver's, and not once per selection: text that changes in place
  under a held selection (a reply streaming into a line the pointer rests on) is then
  followed up to the frame that drops it. That is a read per frame rather than per motion
  report, and an app without `copyOnRelease` registers nothing and pays nothing. A selection
  set since the last frame is read over that frame's cells, before it was ever painted. At
  the release, when the renderer has **no** selection and a text was kept, the kept text is
  copied -- once, for the press that made it, and whatever the pointer did in between; a
  selection standing, the driver's or one the app put up itself, is read live, as before. `kept` is reset by the next left press and by
  `clear()`, so a click after a lost release copies nothing and an app that cleared the
  selection on purpose is not overridden by text from before. A release the driver never
  heard leaves `pressed` standing, as it always did, and the frame handler goes on reading:
  a later lone release would copy what a drop took, where it used to copy nothing -- which the
  router's `paired` now stops for a release an element stopped (SIG-899, below). **Closed
  where the driver can tell, and recorded where it cannot (SIG-887).** The ticket suggested
  clearing `pressed` when a drop is noticed, and that is refused: a drop noticed and a
  release that follows it is exactly the legitimate case SIG-881 exists for -- the append
  that cut the drag short, then the release that copies what the drag last showed -- so
  clearing there would undo it, and the driver cannot tell that release from a lone one,
  because both are a release after a drop with a press behind it. What does tell them apart
  is a report that the button is **up**: motion with nothing held (`button` undefined, which
  `MouseOptions.motion` turns on and `1002` does not report) ends the press, so the lone
  release after it copies nothing (`kept` is reset by the next left press and by `clear()`).

  **Why the release goes missing, and what removed most of it (SIG-899).** The release the
  driver never hears is the one an **element stops**: `deliver()` ends the router's walk at a
  `stop()` that is not `{ router: true }`, and a `TextArea`, a slider and a scroll box's thumb
  each stop the release of their own drag. The driver heard the press
  (nothing stops that) and never the release, so `pressed` stayed set. The router had still
  ended the press -- it deletes it from its own table before it dispatches -- so it is the one
  that knows the next release is lone, and now says so: `MouseEvent.paired` on a `mouseup`
  is `false` for a release with no press behind it. The driver copies only where the press it
  heard is ended by a release the router says is paired (`pressed && paired !== false`), and a
  lone release ends the press without copying. That is the router's bookkeeping used where the
  driver's was stale, and it needs no change to any component: the components were left
  stopping their own releases, because `stop({ router: true })` on each would have put every
  drag in front of every router handler, and a selection would then begin over a text area's
  own selecting. The release after a **noticed** drop still copies, since it is paired.
  `paired` is absent on an event something other than the router built, and the driver reads
  absent as paired, so a test double that never says is not made lone.

  **What is left, recorded.** A release the **terminal** never sent -- the button let go
  outside the window, over the terminal's own scrollbar, or by a terminal that does not report
  a release over a split -- never reaches the router either, so the router's table holds the
  press as well and the next release arrives paired: under `1002` tracking nothing says the
  button is up, and that lone release copies what the drag last showed. The next left press
  resets it, as it did. Motion with nothing held, where `MouseOptions.motion` is on, still
  ends the press. It is not closed because there is no report to close it with; the choice
  was between this and giving up SIG-881's copy-after-drop. Pinned both ways in
  `test/renderer/selection.test.ts`, `test/renderer/mouse.test.ts` and
  `test/input/mouse-router.test.ts`. A resize ends the gesture and
  copies nothing, as it did: the grid the text was read from is gone. `handle.copy()` is
  unchanged and still reads what is selected now, so after a drop it copies nothing --
  `kept` belongs to the release.

  What is still the cost: a selection over a stream is still cleared on every append, so it
  cannot be held; and an app that clears the renderer's selection itself with
  `view.setSelection(undefined)` during a drag is read as a drop, because the two cannot be
  told apart by the reference. Its drag ends and its release copies the text kept from the
  last frame. `handle.clear()` is the way to say it meant to. See `a selection under a scroll
  box that scrolls` in `test/renderer/selection.test.ts`.

- **Trailing blanks go per line, and a cell nothing may copy comes out as a
  blank.** The first is the reason `renderToString()` already gives: a region padded
  out to the pane's width is one nobody can paste anywhere useful. The second is the
  less obvious half -- dropping an uncopyable cell would pull the text on either side
  together and misalign every line that crossed one, while a blank keeps the shape
  and the trailing-blank rule removes it where it was at the end anyway. A wide
  cluster nothing may copy becomes two blanks, for the same reason.
- **`selectable` is a reserved prop, which changes the list this file records.** It
  was `class`, `focusable`, `id`, `key` and `tabindex`; it is six now, and
  `template/props.ts` says so in the same place. It is _not_ a style property, and
  that is the decision rather than an omission: nothing about it changes what a cell
  looks like, so it is not in the cascade's vocabulary -- and putting it there would
  let a **theme** decide what the user may copy, which is not a thing a colour sheet
  should be able to say. It costs the inheritance the cascade would have given for
  free, which is the walk below.
- **It defaults to true on `text` and false on `raw`, and it inherits.** A
  sparkline or a half-block image is a wall of block characters nobody wants in
  their clipboard, which is the whole reason the prop exists; an explicit value wins
  for the element and everything under it, so a `selectable={false}` on a pane means
  the pane.
- **And a `raw` that really does draw characters says so where it is built, through
  `RawOptions.drawsText`, which changes that default rather than answering over the
  top of it.** The decrypt component is the reader and the entry under "A decrypt
  effect" has the measurement: `selectable: true` on such an element is an _answer_,
  so it beats everything above it and a pane marked `selectable={false}` had its
  decrypt copied anyway. On the options rather than as a third prop value because it
  is a property of what the painter draws rather than of what a caller wants -- a
  raw cannot forget what it is, and it keeps a sheet out of deciding what may be
  copied, which is why `selectable` is a reserved prop rather than a style property
  at all.
- **Only `text` and `raw` write to the mask, which is the part that reads as a gap
  and is not.** They are the two host types that draw _content_, so in paint order
  the last one painted at a cell decides. Every element stamping its own box is the
  obvious alternative and is wrong for a transparent `box` overlapping a `raw`: it
  paints nothing there, the sparkline is still what is on screen, and it would have
  marked those cells copyable. What that leaves outside the question is a box's
  background and its border, which stay copyable -- they are blanks and box-drawing
  characters, which a terminal's own selection hands over too, so `selectable` means
  content rather than decoration.
- **`selectableAt()` answers `undefined` where there is nothing to exclude, and
  that is a fast path rather than a claim.** A tree with no `raw` and no
  `selectable` has a mask of all ones, which is an allocation and a lookup per cell
  to say what `undefined` says for free. It is pinned anyway, because the predicate
  being absent is observable. The `display: none` skip beside it **is** a fast path:
  measured, `arrange()` gives such a node a zero-area box and gives its children no
  box at all, so the walk writes nothing either way -- it is kept for the cost and
  because paint and the hit test ask the same question in the same place.
- **OSC 52 is a write and not a mode, so it is not on the restore list.** That
  settles the other thing the ticket flagged. Nothing is turned on, so there is
  nothing for `restore()` to put back -- unlike the paste markers and the tracking
  modes beside it, which a CLI that dies leaves a shell wearing. Asserted rather
  than reasoned: a copy followed by `restore()` writes nothing.
- **There is no success to claim, and `written` is named for what it can say.** A
  terminal does not answer an OSC 52 -- no reply, no DECRQM, no second query that
  says whether the first landed -- several refuse it by default, and tmux needs
  `set -g set-clipboard on` and may put the text in a tmux buffer instead. So
  `ClipboardCopy.written` means the bytes reached the stream, which is the strongest
  true statement available, and it is false only for a refusal or a stream whose far
  end has gone.
- **"Several refuse it by default" is iTerm2 out of the box, which is the sharpest
  form of the entry above.** `AllowClipboardAccess` defaults to `@NO`
  (`iTermPreferences.m:726`), and `screenCopyStringToPasteboard:`
  (`PTYSession.m:20258`) notes the attempt and _then_ reads it, returning without
  copying when it is off -- so the refusal is silent to the app: the bytes went out,
  `written` is true, and nothing reached the pasteboard. That is `written` doing the
  job it is named for rather than a hole in it, and it is why the demo's answer is
  to paste somewhere and find out. iTerm2 does announce the denial itself, behind
  `noSyncSuppressClipboardAccessDeniedWarning` (`PTYSession.m:19895`), which is the
  diagnostic worth having: a copy that never arrives _and_ no denial banner is that
  warning having been suppressed earlier, not a write that was allowed. Read out of
  the source at `91411f5` and deliberately not claimed of any running profile --
  what a given one has set is a question only that machine answers, which is what
  `--clipboard` is for.
- **iTerm2 nags on a drag followed by Cmd-C, and copying is what disarms it.** A
  third announcement, separate from the two the mouse section catalogues: a state
  machine of its own, `iTermMouseReportingFrustrationDetector`
  (`sources/TryingTooHard/iTermMouseReportingFrustrationDetector.m`), arms on a
  **reported** mouse-down, a reported drag, and a reported mouse-up with
  `clickCount == 0`, and fires on Cmd-C from there -- "mouse reporting has prevented
  making a selection. Disable mouse reporting?" (`iTermNaggingController.m:497`).
  Any other keypress resets it to Ground, so the trigger is exactly a drag and then
  Cmd-C with nothing in between, and it is iTerm2 being right again: with tracking
  on there is no selection for Cmd-C to take. What makes it worth recording rather
  than merely surviving is that **iTerm2 offers a cooperation hook and this feature
  already satisfies it** -- `screenTerminalAttemptedPasteboardAccess`
  (`PTYSession.m:19890`) calls `didCopyToPasteboardWithControlSequence`, which puts
  the detector back to Ground, and it runs _before_ the permission gate, so even a
  refused OSC 52 disarms the nag. An app that copies the way this one does is
  rewarded for doing it, and the answer to the banner is the app's own copy key
  rather than Cmd-C. Reported from a real iTerm2; the condition is read from the
  source.
- **A key binding cannot get round that one, so do not reach for one.** Remapping
  Cmd-C to send the app's copy key looks like the fix and is not: `keyDown:` on
  `PTYTextView` feeds the mouse handler before the keyboard handler
  (`PTYTextView.m:767-768`), so the detector sees the Cmd-C whatever the bindings
  say, and the app's OSC 52 arrives a round trip later -- after the banner. The
  remap makes Cmd-C copy and still nags. An option-drag is the way out that works,
  because a drag the terminal keeps for itself is never reported and the detector
  never arms at all.
- **That banner's "Stop Asking" is shared with the echo detector's.** It sets
  `NoSyncNeverAskAboutMouseReportingFrustration` (`iTermNaggingController.m:523`),
  which is the key `PTYSession.m:14248` and `14324` also read as a gate on the
  "mouse reporting was left on" dialog -- so suppressing this one suppresses that
  one too. The mouse section records the sharing from the other end; this is the end
  that sets it.
- **The control-character guard is in the encoder, not in the caller.** An OSC runs
  until its terminator, so a control character in the payload ends the sequence
  early and the rest reaches the terminal as commands -- the same injection
  `assertLink()` refuses for a hyperlink URI. Base64 closes it by construction,
  which is _why_ OSC 52 is base64; the point of putting it in the encoder is that
  there is one way to build the sequence and it always encodes, so a caller cannot
  opt out of the safety by handing over something raw. The assertion under it is a
  tripwire for the day somebody adds a verbatim option, and is unreachable today.
  `ESC \` terminates rather than BEL, which is the rule `canvas/style.ts` already
  keeps for OSC 8.
- **Over the cap it refuses by default and truncates only when asked.** A terminal
  handed too much drops the **whole** sequence silently, so sending and hoping is the
  one answer that cannot be observed: a caller who asked for 80 kB and got nothing
  has no way to find out. The refusal is visible; `truncate: true` is the deliberate
  other half, and it cuts on **grapheme cluster** boundaries, because a cut inside a
  cluster is a lone regional indicator or an orphaned mark -- not what anybody
  selected, and in the surrogate case bytes no decoder can read. Code points are not
  the unit and a test says so: a flag is two four-byte indicators, and a five-byte
  budget takes neither.
- **An empty text writes nothing rather than an empty payload.** OSC 52 with an
  empty payload _clears_ the clipboard on most terminals, and "copy nothing" is not
  a request to throw away what the user copied an hour ago. So it is a refusal the
  caller can see, which is also what makes Ctrl-Y with nothing selected say so in
  the demo rather than silently wiping.
- **`CLIPBOARD_LIMIT` is 74,994 and the probe found the derivation to be one byte
  out.** It is what every other OSC 52 tool uses, derived as a 100,000-byte ceiling
  over base64's 4-for-3 -- and the nine bytes of `ESC ] 5 2 ; c ;` and `ESC \` put
  the whole sequence at **100,001**, which `--clipboard` printed on its first run.
  Kept anyway, because being the same number as every other tool is worth more than
  nine bytes against a cap nobody will state: it is a guess about other people's
  software, several of them capping far lower, and `limit` is there for a caller who
  has measured their own. Pinned at 100,001 rather than at the ceiling, so the
  comment and the test say the same true thing.
- **Reading is not implemented and is not an omission.** `ESC ] 52 ; c ; ? ST` asks
  the terminal to send the clipboard back on stdin, which is a remote process
  exfiltrating whatever the user last copied -- which is why it is disabled by
  default nearly everywhere and why it should be. Paste arrives through bracketed
  paste, which the router already reads and which the user has to actually perform.
- **A shift-drag is left alone.** Where a terminal honours shift as the override
  this never sees the report at all; where it forwards one with the bit set, acting
  on it would put a selection of ours underneath the terminal's own. Either way the
  user's muscle memory is the terminal's to serve. Alt is what makes a drag
  rectangular, which is Windows Terminal's and iTerm2's spelling -- and in iTerm2 an
  alt-drag never reaches the app, because alt is what gives you the terminal's own
  selection there, which is the terminal doing the job rather than this failing to.
  `block: 'ctrl'` is xterm's spelling, for an app that wants the mode reachable
  everywhere. A `TerminalView` takes a Shift drag over a child that has the mouse itself,
  and a plain one over a child that has not (SIG-826, in `src/vt/AGENTS.md`) -- and in copy mode
  a plain one over any child, which is the way in for the hosts that keep Shift (SIG-1242).
- **A press clears and records; the first drag report is what selects.** A click
  with no drag therefore leaves nothing selected, which is what a terminal does --
  and it is why the anchor is kept in the driver rather than as a one-cell selection
  nobody asked for. Selection needs no `motion: true`: a held button's motion is
  what `1002` already reports, so this costs no `1003` and gives up only `:hover`.
- **A keyboard extension is clamped and a drag is not.** A press captures the
  pointer, so a drag's focus may legitimately be outside the canvas and
  `selectionRuns()` clamps it to the edge -- which is what the user means by it. An
  arrow key has no capture to honour, and an unclamped focus walking further off the
  edge every keystroke is a selection that looks stuck for as many presses as it
  took to get there.
- **`inSelection()` is asked of `selectionRuns()`, because two readers of that
  clamp disagreed.** It had arithmetic of its own over the raw endpoints, and what
  it did not have is the clamp in the entry above: on a 10x4 grid an anchor at
  `(5,2)` with a focus at `(3,-5)` makes row 0 the selection's **first** row, so
  its run starts at column 3 -- while the predicate still read row 0 as a _middle_
  row, since `y > start.y && y < end.y` is true of a row the clamp promoted, and
  filled it edge to edge. Measured over every cell rather than argued: three cells
  on that selection, two more for a focus _below_ the grid, and one in each mode
  for a same-row pair whose two ends both sit right of the edge, where the runs
  cover the last column and the predicate covers nothing at all.

  **Kept rather than deleted, and derived rather than taught the clamp.** Nothing
  in `src/` calls it, which is the decision to take rather than a reason to
  dismiss it: `Command.file` and `BundleResult.generated` were both removed for
  being exported, unread and wrong if read, and what separates this from those is
  that the question has one right answer which `selectionRuns()` already holds. So
  the fix is not to copy the clamp into the second reader, which is the shape that
  drifted in the first place -- it is to stop having a second reader. Membership is
  a walk over the runs now, which is the rule `isSgr()` and `readRoutes()` already
  follow and is what makes the agreement structural instead of a coincidence. It
  costs a run list per point query, which at terminal scale is nothing, and it
  costs the signature a `height`: the grid is what membership needs, because the
  height is what decides which row is first. The `Cell` is truncated the way
  `createSelection()` truncates its own, so the type means one thing at both entry
  points, and `NaN` matches no run.

  **Whether a drag can reach it was disputed, and the trace says yes.** The
  reviewer's narrowing -- that the disagreement needs both ends past the same edge,
  since a press outside the canvas is dropped -- is right about the press and wrong
  about the conclusion: a press _inside_ is the ordinary case, so the anchor is
  always on the grid, and the first counterexample above is exactly an on-grid
  anchor with an off-grid focus. Three links, each already pinned or documented: a
  captured move is dispatched while `!inside`, which `should report a captured
  position even where it is off the canvas` asserts; `toCanvas()` is a subtraction
  with no clamp, so an inline canvas anchored at row 10 reads a report at screen
  row 3 as `y = -8`; and a drag is deliberately unclamped where a keyboard
  extension is not. What is **not** claimed is that any of it was user-visible --
  with no caller, the divergence was a wrong answer waiting for its first one,
  which is the whole argument for fixing the contract rather than the symptom.

  **And its test was vacuous at the boundary, which is the third instance of that
  shape on this branch.** `should agree with the runs it is the per-cell form of`
  built both endpoints inside the grid, which is the one case the clamp cannot
  matter in, so it stayed green with the clamp removed _and_ with the old
  predicate in place. It walks five off-grid pairs now, in both modes, over every
  cell. The sabotage is worth reading for what it says about the fix: the old
  predicate fails the off-grid test on the reported cell, while removing the clamp
  fails `should clamp a focus the capture let wander off the canvas` and **not**
  the agreement test -- which is the fix working rather than a gap, since with one
  implementation a clamp both readers share cannot be caught by asking whether
  they agree.

- **A run that begins on a continuation is asked about its lead, and that was the
  same two-reader shape one layer down.** `selectionText()` grows such a run left
  onto the lead and asks `selectable` there, because a cluster is one character and
  that is where it is; `overlay()` asked its transform at the continuation the run
  began on. They agree wherever a wide cluster's two cells share a bit, which is
  the ordinary case -- `put()` refuses a cluster whose continuation does not fit, so
  one cannot straddle a clip edge -- and the mask is written per element over
  rectangles that _can_ part them: a `raw` whose box covers the continuation's
  column and which paints nothing there, which is exactly what `Dots` and `Pixels`
  do with a cell nothing was drawn in, leaves the cluster on screen with the lead
  marked copyable and the continuation not. Copied and not highlighted, or the
  reverse. So `overlay()` names the cluster's lead to the transform -- `restyle()`
  already carries the style to both halves from either, so nothing else had to
  move -- and the test asserts the two readers _agree_ for both spellings of a
  disagreeing mask rather than asserting either answer, because which cell is asked
  is the claim.
- **`visibility: hidden` is the mask's rule as well as paint's, and it had no test
  of its own.** It inherits, so paint skips the element rather than the subtree and
  a descendant that sets `visible` is drawn -- which the mask has to do too, or
  copying and drawing disagree about a hidden box's visible child. Both halves are
  pinned now: a hidden `raw` excludes nothing, because there is no wall of block
  characters on screen to keep out of the clipboard, and a `raw` that sets
  `visible` inside a hidden box excludes its cells however hidden the box said it
  was. A coverage gap rather than a wrong answer, and the one-line kind worth
  closing because the rule is not what anybody guesses.
- **A canvas resize the _frame_ asked for keeps the selection, and for an
  auto-width canvas that is a known limit.** `terminal.onResize` is what drops it,
  while `layoutInto()` calls `backend.resize()` -- which discards both grids --
  without going near it. For the auto-height second pass that is right: the pass
  repaints the same frame at a taller canvas, so the cells a selection named are
  where they were. The leftover is an **auto-width** canvas whose content width
  changes while a selection is held, where the coordinates then name whatever the
  reflow put there. Left alone deliberately: clearing on every canvas resize would
  drop selections that are still perfectly correct, and the frame has no way to say
  which of the two it just did. Recorded because it is the kind of thing the next
  person rediscovers as a bug.
- **`Canvas.cells` is exposed for reading, and extraction is why.** A selection is
  text read back off the frame that was painted, and `toString()` is the wrong shape
  for it: it trims and joins, where extracting a region has to ask cell by cell and
  know which half of a wide cluster it is looking at. It is the back buffer, which
  `paint()` clears and fills, so between frames it is what is on screen. Nothing
  stops a caller painting through it -- the grid is a class with public methods --
  and what that costs is a frame the next `paint()` wipes with the diff never having
  been told, which is the trap `present()` copying forward rather than swapping
  already records.
- **The two lookup tables here are null-prototype and nothing else, which is one
  half of a convention rather than both -- and a sabotage pass is what settled
  it.** `ARROWS` maps an arrow key's name to a step and `TARGETS` maps a selection
  to its `Pc`, and both had a prototype **and** an `Object.hasOwn` beside them,
  which is what Conventions asks for. Removing either failed nothing: with the
  prototype gone the `hasOwn` still refused `constructor`, and with the `hasOwn`
  gone a falsy check over a null-prototype table answered the same. That is the
  masking this file already records from the JSX source-type pinning, and the
  reason the convention does not apply whole is that its second half is about the
  **write** side -- `lookup['__proto__'] = name` going through an accessor and
  being dropped -- which a constant nobody writes to cannot have. So one
  mechanism, and removing it now fails a named test in each file. What it closes
  is worth knowing: `constructor` is a truthy function, so a key of that name was
  a step whose `x` is `undefined` and a focus of `NaN`, and a target of that name
  would have put `function Object() { ... }` inside an OSC sequence.
- **`terminal-probe.mjs --clipboard` is the whole of what only a terminal can
  settle, and this is the layer with the least left over.** Every other probe mode
  checks something a model could be wrong about; here **nothing at all** can be
  verified from inside the process, because there is no reply. A test can assert what
  `clipboardSequence()` builds; nothing in a test can say whether your terminal
  honours it, where it caps the payload, whether tmux passes it through or swallows
  it into a buffer, or whether the primary selection means anything where you are.
  Seven steps, each with its own `the claim:` line and each writing one payload for
  a human to paste: the environment that decides the rest, an ordinary copy, a
  payload full of control characters that must arrive literally with no title
  changed and no beep, three sizes to find the real cap by hand, the refusal and the
  truncation over it, the primary selection, and the read that is not implemented.
  It needs no `finally`, which is the restore-list entry above read from the other
  side.
- **The screen model learnt OSC 52 rather than being worked around.** It
  swallowed every control string, which is right for the ones that change no cell and
  wrong for the one a test has a reason to assert -- so it decodes the payload and
  records it per selection, which is what makes the model say what the _user_ would
  get rather than what the sequence looked like. It models a terminal that honours
  the write, which is the half only the probe can check.
- **The end-to-end test is the half nothing else can say, and it is the mouse
  file's.** `test/renderer/mouse.test.ts` already has a real renderer over a real
  inline canvas over the screen model with a real cursor report answered from the
  model's own cursor; a drag is one more thing to feed it. So a report naming a
  _screen_ cell translates through the learnt origin, selects the cells that were
  painted there, and the bytes reach a terminal that decodes them -- `world`, from
  `ESC [ < 0 ; 7 ; 2 M` and a drag to column 11.
- **The demo is `demos/element/07-selection.js`, and it is the answer to the
  warning the other three carry.** `04-mouse.js`, `05-drag.js` and `06-panes.js` each
  say that turning tracking on takes text selection away; this one gives it back,
  and it is the fourth demo that cannot be driven by `demos.test.ts` for the reason
  the others cannot. Driven by hand through a faked TTY that answers the cursor
  report, which is also how the two claims a reader would doubt were checked: an
  alt-drag down one pane copies `alpha\nbravo\ncharlie`, and a drag across the
  braille sparkline copies **nothing at all** -- every cell of it is unselectable, so
  the line comes out as blanks, the trailing-blank rule empties it, and the copy is
  refused as empty. Which is the `selectable` default doing exactly what it is for,
  and reads as a broken demo until you know that.
- **`stop()` is called for you when the renderer goes.** SIG-219. The router is
  the app's and outlives the renderer, and the shift-arrow binding **stops** what
  it handles, so a selection left wired up after `view.dispose()` went on taking
  those keys from a router the app still owns, for a selection nothing would
  paint. It subscribes to `Renderer.onDispose()` last, so one wired over a
  renderer that has already gone takes nothing at all, and `stop()` unsubscribes.

- **A drag inside an open modal selects, because a stop can end the tree and leave the
  router to hear it.** SIG-876. The modal's backdrop ends every mouse event but a press
  inside the panel, so the selection -- a router `onMouse()` handler, which runs only for
  what the tree did not stop -- saw the press and set an anchor and then never heard the
  move or the release: a help dialog was the one thing on screen a reader could not copy.
  `event.stop({ router: true })` is the narrow change: it ends the walk of the tree, so the
  root and everything above the stopper hear nothing, and the router's own handlers still
  run. `stopped` reads `true` to them, and a router handler that calls `stop()` stops the
  ones after it as it always did. The modal uses it for a left `mousemove` and `mouseup`
  whose target is not the backdrop, which is the capture saying the press began inside the
  panel: a drag that began on the backdrop has the backdrop as its target and is stopped
  outright, so it selects nothing and a pointer moving with nothing held reaches nobody.
  What the router hears is a drag the root cannot see, which is a wider leak than the press
  alone and a narrower one than letting the events bubble: the press already reached the
  root, because stopping it would suppress click-to-focus. Any router `onMouse()` handler
  hears the drag as well as the selection, which is what a router handler is. Covered by
  `should let a drag that began in the panel reach the router` and its neighbours in
  `test/components/modal.test.ts`, and `stopping the tree and not the router` in
  `test/input/mouse-router.test.ts`. Two limits, recorded rather than closed: the target
  is the capture's, so it names the panel only for a press the router saw -- a left-held
  move whose press was off the canvas or predates tracking is the same one a drag outside a
  modal already is; and `stop({ router: true })` on a `mousedown` still suppresses
  click-to-focus, and the first stop in a handler wins.

  **A drag that ends on the backdrop is not a click outside** (SIG-880). The release is
  still a click on the backdrop, because a click goes to the nearest box holding the press
  and the release, and a `closeOnClickOutside` modal used to close on it: someone
  selecting text who overshot the edge lost the dialog. A click now carries
  `MouseEvent.origin`, the element the press landed on (the capture's target, set only
  on a `click`), and the backdrop closes only when it is the backdrop itself. A first
  attempt had the backdrop remember the last press it heard; it was dropped because a
  child that stops the press and the release -- a scrollbar thumb -- hides both from the
  backdrop, so a stale claim from an aborted backdrop press closed the modal on a later
  drag out of the panel. Reading it off the click needs no state to go stale. The limit: a
  press that began on the backdrop and is released on the panel is still a click on the
  backdrop and still closes, since the click names no release. Covered by `should leave
  the modal open when a drag that began in the panel is released on the backdrop`, its
  neighbours in `test/components/modal.test.ts` and `should say where the press
  landed` in `test/input/mouse-router.test.ts`.

### Describing a binding

- **A description is read by a listing and by nothing in dispatch.**
  `bind(keys, handler, { description, group, priority })` and `describe(keys, {
  description, scope })` add a record to a set that `bindings()` reads; the trie,
  the function bindings and `onKey` are exactly what they were, so no existing
  binding or test moved. A binding with no description is not recorded. The
  records are frozen and the key is stored as `formatKeys()` prints it, the one
  spelling the trie and `sequence` already use.
- **`bindings()` is the focus-scoped read, and it is reactive.** It reads the
  focus signal and a revision counter, so an effect or a computed that calls it
  re-runs when the focus moves or a description is added or removed. Order is
  dispatch order: unscoped entries, then scoped ones from the focused element
  outwards, registration order within a tie (`sort` is stable), then the
  `fallback()` ones (SIG-308). A scope the focus is not inside is not listed, and
  with nothing focused only unscoped entries and fallbacks are.
- **There is no scoping on `bind()` itself, and `scope` on `describe()` is
  documentation.** Only an element's `onKey` is focus-scoped today, and it is a
  function; `describe()` is the declaration of what it handles and can drift from
  it. Making a _binding_ fire only inside an element would change dispatch, and
  would need an answer for a pending sequence whose focus moves.
- **A refused description leaves nothing registered.** The handler is added to
  the trie first so the spec is parsed once, and taken back off if the
  description throws -- otherwise `bind('q', fn, { description: '' })` would throw
  and still quit the app. The disposer of a described binding removes both.
- **Measured: the `input` entry grew by 861 B (13,272 to 14,133 B for its chunk)
  as of this change.** The ceiling in `test/dist.test.ts` is 100 KiB over the whole
  graph and is untouched.
- **While an overlay holds every key, `bindings()` is a different list, and the
  overlay says which** (SIG-374). A dialog or an open menu takes every key with a
  function binding that stops it, so the app's `c`, `r` and `q` are not a guess
  about whether a field will take them -- the footer's accepted case above -- but
  keys known to be dead, and the git client's commit dialog listed `c commit · r
  refresh · q quit` over a message that was swallowing each. `hold(element)` is the
  declaration: it lists nothing and dispatches nothing, and its `describe()` is
  what the overlay answers itself. While one is open, `bindings()` is the **top**
  hold's own entries, then the scoped entries whose element is inside it and that
  the focus is inside too -- a key an element in a dialog handles is still live,
  since the overlay hands it on -- and **not** the app-wide entries or the
  fallbacks. One rule in `bindings()` rather than one per component: the router is
  the only thing that reads every source, and `holdInput()` in
  `src/components/overlay.ts` is the one place a modal and a menu already say they
  hold the input, so it makes the call. The last hold is the one listed, so a menu
  over a dialog shows the menu's keys and the dialog's again when it goes. The
  alternative -- leaving the app's entries out and listing nothing -- was refused:
  Chris's call (2026-11-17) was that the overlay describes its own keys, which is
  also what tells a reader how to get out. Reactive through the same revision
  counter, and `release()` bumps it, so a footer follows an overlay opening and
  closing with no second mechanism. `test/input/bindings.test.ts` has the router's
  half.
- **`describe()`, the disposer it returns, `focus.focus()`, `next()` and
  `previous()` run untracked, whole.** `describedRev.set(describedRev.get() + 1)`
  made an effect that described keys depend on the list it had just written and
  re-run forever (SIG-306); `step()` read the focus and then moved it, so it
  cycled the ring 101 times, and `focus()` read the element it was taking the
  focus from, so an effect that focused something took it back whenever anything
  else moved it. `bindings()` still reads the revision tracked, which is the whole
  point of it. The rule, and why untracking only the self-read is not enough, is
  under "A method that writes, and can be called from an effect" in `src/signals`;
  `test/input/bindings.test.ts` is where these are enforced.

- **Every export of `./input` is documented, and none was unexported (SIG-1223).**
  40 of 43 value names had no mention in `README.md`, and the ticket's rule was
  to document a name or unexport it where nothing outside the package imports it.
  Nothing was unexported, for two reasons. `addBinding`, `createTrie`,
  `parseMouseReport`, `parseCapabilityResponse`, `parseReportedColor`, `requestMode`
  and `requestPaletteColor` have no caller outside this directory, but each is a
  pure function over a documented grammar -- the one place a program that is not
  the router can reuse the router's own reading, and the one place a test can
  assert on it without a terminal -- so they are API that nothing happens to call,
  where the thing that would be unexported is plumbing. And the names that copied
  components import (`DOUBLE_CLICK_MS`, `isAbort`, `formatKey`, `canReadKeys` and
  the types) can never move, so a second rule for the rest would have been a list
  to keep. The sections are "Key specs, sequences and a leader", "`InputError` and
  `KeySpecError`", "The types an app names", "How long the router waits" and
  "Asking the terminal what it is" under `sigil/input`, with the mouse's types
  beside "The mouse".
- **`InputError` and `KeySpecError` are documented as plain `Error`s, and that is
  what they are.** Neither is a `CLIError`: both are the program being wrong
  (building a router where nobody can type, a spec that cannot be a key), so an
  uncaught one is a crash by the rule in the root file, and the README says so and
  points at `canReadKeys()` as the question to ask first rather than at a `catch`.
  `runApp()` asks it and answers with a `CLIError` of its own. `StyleError` is
  SIG-1224's.
