# `packages/sigil/src/signals` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Signals

- **The read is recorded after the refresh, not before.** `Computed.get()`
  refreshes and then calls `track()`, because what a consumer records is the
  producer's _version_ and a computed being read for the first time is about to
  change it. Recording first stored a version the producer had already left
  behind, so the dependent re-ran once spuriously after every first read -- the
  cache off by one rather than exact. It looks like an ordering
  nicety and it is the difference between caching and not. Pinned by "should not
  re-run a dependent when its own value did not change" in
  `test/signals/signals.test.ts`.
- **`watched` and `unwatched` are about being observed, not about being read.**
  A signal read only by a computed that nothing watches is not live and its
  `watched` never fires. Liveness is counted and propagates transitively through
  computeds, which is more work than firing on the first reader -- and it is the
  only version that makes the callbacks usable for what they are for:
  subscribing to something external for exactly as long as something is
  rendering. Firing on any reader would subscribe on behalf of a computed that
  nobody will ever read again.
- **A recompute sweeps its old dependencies afterwards rather than clearing them
  first.** Clearing up front is simpler and makes a source that is read both
  before and after lose its last live sink and immediately regain it, firing
  `unwatched` then `watched` for a dependency that never went away. Anything
  that subscribes in those callbacks would tear down and rebuild a subscription
  on every recompute.
- **A `Computed` that writes, that reads itself, or a `Watcher` callback that
  touches the graph all throw.** Each makes the result depend on evaluation
  order, and laziness is precisely what makes evaluation order unpredictable --
  the same program gives different answers depending on who read what first.
  Merely discouraging them means the bug surfaces later, somewhere else.
- **An effect may write a signal; a `Computed` still may not.** Reacting to a
  change by setting something else is most of what an effect is _for_ -- focus
  moving, a resize landing on a width, a dirty bit going up -- and banning it
  would have made the whole layer useless to the renderer. The ban on a
  _derivation_ writing stands, because a derivation has an answer and a write
  makes that answer depend on evaluation order. An effect has no answer. An
  effect body is a `Computed` carrying an internal `effectBody` marker, which is
  the only thing that lifts the ban.
- **A flush drains until nothing is dirty, not once.** It follows from the
  above: an effect that writes can dirty an effect that already ran this pass,
  and stopping after one pass would leave that one a frame behind. The watcher is
  re-armed _before_ each pass, so a write made during one is found by the next.
  There is a bound, because two effects each writing what the other reads would
  otherwise spin forever with nothing said about which two. The bound stops the
  drain and only the drain; the entry below is what stops the scheduler.
- **A flush that gave up re-arms silently, and the flush it had already asked
  for does nothing.** The bound leaves the cycling effects dirty, which is
  correct, and a bare `watch()` re-arm announces whatever is dirty, which is
  also correct -- and together they are a livelock. The give-up announced the
  cycle, the announcement scheduled a flush, that flush gave up and announced it
  again: `Effects did not settle` once per microtask with the event loop never
  idling, and under a synchronous scheduler an unbounded recursion out of the
  `set()` that started it, because `flushing` is back to `false` by the time the
  `finally` re-arms. So `Watcher.rearm()` arms without looking, and a `stalled`
  latch -- set by a drain that gave up, cleared by the next notification --
  makes the flush that the failed drain's own writes already asked for a no-op.
  Armed is not deaf: a later clean-to-dirty transition anywhere in the scope is
  still heard, and the first thing the next drain does is `getPending()`, so the
  effects left dirty are retried by it. The one thing that changes what a drain
  would do and announces nothing is a _disposal_ -- which is how a caller breaks
  a cycle -- so disposing while stalled takes the latch off and announces what is
  still pending. Without that, an effect the give-up left dirty swallows every
  later write to it, since propagation stops at a node already dirty, and the
  flush that would have caught it is the one the latch refuses. A disposal made
  from _inside_ the drain that gave up -- by an effect body, or by an error
  handler that shuts the cycle down -- counts too, and telling it from the
  scope's own churn is what took two attempts. A cycling drain disposes effects
  all by itself, because an effect re-running tears its children down first, so
  "something was disposed while draining" fires on every pass of a drain going
  nowhere and cannot, by counting, tell breaking the cycle from the cycle
  running -- three ways of counting were tried and each was the storm again one
  level slower. The question is not how many but _who_: the machinery knows
  exactly which disposals are its own, because it is the one making them, so
  `teardown` brackets `runCleanups()` and a disposal raised inside it is not
  evidence of anything. What is left is a disposal the caller made, which is the
  one thing that changes what the next drain would do and announces nothing of
  its own. It clears the latch for exactly one retry: if the cycle really was
  broken the retry settles, and if it was not, the next give-up latches again
  with no new disposal to clear it. An
  effect dirty for an
  innocent reason during a failed settle is not stranded by it -- every pass
  runs everything pending, so it ran a hundred times -- and a `flush()` the
  _caller_ asked for is never refused, since breaking the cycle by disposing an
  effect announces nothing and that call is how they find out it worked. The
  error rate settles at once per failed settle rather than once per `set()`: a
  burst of writes is already coalesced into one flush, and the report belongs to
  the flush that could not settle. A drain that _threw_ takes the same exit,
  which is the same failure one level up -- announcing work whose report throws
  asks for that throw forever. What could throw out of one was the error handler,
  and it no longer can: see "An error handler that throws" below. See
  `test/signals/effect.test.ts`.
- **The bound counts work passes, not loop iterations.** The check for "anything
  left?" happens at the _start_ of a pass, so the last pass's own work was never
  looked at: a chain needing exactly `MAX_PASSES` passes did all of it, settled,
  and was reported as a cycle anyway -- with the right values sitting there
  already computed. Ninety-nine was clean, a hundred was a lie, a hundred and one
  was the truth. A false "did not settle" is a lie of exactly the kind that
  erodes trust in the true one, so the loop asks once more before it reports.
- **A flush refuses to drain into a run that has not finished.** An effect body
  may write, and a synchronous scheduler flushes that write where it happens --
  which during an effect's _first_ run is from inside the `get()` that is running
  it. The drain then reached that very computed and asked it for the value it was
  in the middle of producing: `A Computed may not read itself`, once per pass, a
  hundred times, on top of the one report a cycle actually deserves. The
  `flushing` guard never covered it, because an initial run is not part of any
  drain. `bodies` is counted across the whole run rather than around the body
  alone -- the body returning is not the run finishing, and the commit and the
  dependency sweep come after it -- and the refused flush is asked for again on
  the way out, since clearing `queued` had left nothing else to ask. Nested
  creation unwinds to the outermost run first, which is why it is a count rather
  than a flag.
- **A cycle between two scopes is bounded by the chain, since `MAX_PASSES`
  cannot see it.** The pass bound is per scope by construction: two scopes
  writing what the other reads settle in a pass or two each, announce the other's
  work on the way out, and neither ever reaches its own bound -- so it spun
  forever reporting nothing at all, which is the failure the bound exists to
  prevent one level up. A flush asked for while any scope was already flushing is
  _chained_, counted across scopes, and a hundred and one of them in a row is
  reported and stalled the same way an in-scope cycle is. Recorded when the flush
  is queued rather than when it runs, because a microtask flush runs after the one
  that scheduled it has finished and by then there is nothing left to ask. A flush
  nobody was mid-flush for starts the count again, so ordinary reactivity never
  approaches it. The synchronous spelling of this cycle is a nest rather than a
  chain -- each write lands on a run further up the stack that has not committed
  -- and it is caught by the outer scope's `MAX_PASSES` instead. It used to damp
  itself out silently, because a notification to a computed that was mid-run was
  swallowed by its own commit; that was a defect, and it is the entry below.
- **A write that lands on a run in progress leaves that run stale, and it runs
  again.** A running node is already marked -- DIRTY, from the refresh that
  started it -- so propagation, which stops at a node at least as invalidated as
  it is about to be marked, stopped there, and the end of the run then marked it
  `CLEAN` over a value computed from what the source held _before_ the write.
  That is how a `Show` whose branch's own effect cleared `when` kept showing the
  branch, and a `For` whose row's effect removed the row kept drawing it: the
  branch is built inside the control-flow effect's run, so the write landed on
  exactly that run. So a running node is told separately -- `stale`, recognised
  by `seen` being set, which is what "running" already means -- and what reads it
  hears at once, the way it would from a clean node, which is what schedules the
  re-run and what keeps a reader from trusting the version the run is about to
  commit. The run ends `CHECK` rather than `DIRTY`, because the write may have
  landed before the read that saw it, and `sources` holds the version each read
  recorded: a body that writes a signal and then reads it is not run again, and
  one that read it first is. It is glitch-free for the reason the rest of the
  graph is -- it changes what a run in progress is told and nothing about the
  order anything recomputes in. The cost is that an effect writing what it read
  -- `s.set(s.get() + 1)` -- is now a cycle the bound reports, where it used to
  run once and stop with its value behind; that was the same defect looking
  settled. See `test/signals/effect.test.ts`, and `Show` and `For` in
  `test/renderer/renderer.test.ts`.
- **A disposed effect never re-subscribes, even from its own body.** An effect
  that disposes itself is still running, and every read the body makes after the
  `dispose()` goes through `track()` against that running computed and hooks the
  edge straight back up -- a sink on the signal that no watcher would ever drain,
  which is the leak `dispose()` exists to close. The body releases the computed
  again once it returns, in a `finally` because a body that throws after
  disposing itself re-linked just the same, and tears down whatever it made after
  the disposal -- the cleanup it returned and any child it created -- since that
  belongs to a run nothing will ever tear down. Kept to the body rather than
  taught to `track()`, because a read is the graph's business and whether an
  effect is alive is the scope's. See `test/signals/effect.test.ts`.
- **A scope's own notification while it is draining asks for no flush, because
  it was being counted as a chain.** Each pass begins with a bare `watch()`, and
  a bare re-arm that finds work announces it -- so every drain with anything to
  do asked for a second flush from inside the first, which `requestFlush()`
  rightly reads as chained. Under the microtask scheduler that follow-up runs at
  once, finds nothing, and the chain resets, which is why the suite never saw
  it. Under the renderer's frame loop it runs a frame later, and a signal
  written faster than a frame -- a progress bar fed per chunk, a log tail, a
  mouse drag -- has always been written again by then, so every frame was a
  link and the hundred-and-first tore the renderer down for a cycle that did
  not exist. The flush asked for was never needed: the drain loops until quiet,
  so whatever the re-arm announces is work this same drain does next. Not
  requesting it, rather than requesting it unchained, is the fix that keeps the
  guard honest: a queued unchained flush leaves `queued` set, and a genuinely
  chained request from another scope arriving behind it is then swallowed and
  the follow-up resets the count -- the cross-scope cycle reaching nothing
  again. Only the drain is quieted: the `finally` re-arm runs after `flushing`
  is cleared, so what a caller's disposal leaves pending still asks, and so does
  a write from anywhere once the drain is over.
  See "the settle guard under the frame loop" in
  `test/renderer/renderer.test.ts`, which pins both directions under the real
  frame scheduler.
- **An error in an effect is reported, never rethrown.** Under the default
  microtask scheduler a rethrow lands in a microtask nobody catches: Node prints
  a raw stack and kills the process, skipping `main()`'s error handling, the
  `beforeError` hooks, and any chance of putting the terminal back -- the exact
  opposite of the rule that a CLI shows a message and not a stack. Errors go to
  `setErrorHandler()`, whose default writes the message and sets the exit code,
  and which the renderer replaces with the real handler. The watcher is re-armed
  either way: one bad effect silently ending all future reactivity is worse than
  a loud failure.
- **An error handler that throws is skipped, and the default report says both
  (SIG-660).** The rule above stopped at the handler: `drain()` called it
  unguarded, so a handler from `setErrorHandler()`, from a `createEffects()` scope
  or a renderer's `onError` that threw escaped a microtask as the raw stack and
  dead process the rule exists to prevent -- measured by SIG-654, recorded in
  `src/testing/AGENTS.md` and not pinned until this. Every site that hands the
  handler an error -- an effect's throw, a cleanup's, the cycle report of a
  drain and of a chain of flushes -- goes through `deliver()` in
  `createEffects()`, which catches what the handler threw and writes the default
  report: what the effect threw, which the handler did not take, then what the
  handler threw as `Error in effect error handler: ...` (each of an `AggregateError`'s, which is how the renderer's handler raises several), so neither is lost. A handler that took the error and threw over a later one still has the first written again: a handler that throws is taken not to have handled what it was given. It is
  the rule a `beforeError` hook that throws already follows (logged, skipped, the
  next one runs), and the alternative, a deliberate crash, was refused because a
  handler is the one place nobody is catching: the throw would be uncaught
  whatever the app did, over a terminal the renderer may not have given back. A
  handler that rethrows exactly what it was given is one error and is said once.
  The default report itself is called directly and never guarded: it writes a
  line, and a stream that cannot take one has nowhere left to say so. Because the
  handler's throw no longer ends the drain, the effects after it still run in that
  pass, where it used to abandon them and stall. The renderer is the consequence
  worth knowing: its handler is `fail()`, which raises what `onError` threw, and
  that used to be what carried it out of an effect's flush and so out of
  `frame()`. It is the default report's now -- see "An `onError` that throws
  cannot keep the screen" in `src/renderer/AGENTS.md`. Pinned in
  `test/signals/effect.test.ts` (`an error handler that throws`), over each of the
  four sites and the microtask, and in `test/testing/effect-throws.test.ts` for a
  clock's effect; every case fails with the guard removed. The rule is written
  once, as `handOver()` in `effect.ts`, which `deliver()` calls and which the
  renderer calls too for a frame that fails on its own timer (SIG-674), with its
  own lead on the lines -- `Error in frame` -- so that a layout failure is not
  reported as an error in an effect. It is not exported from the signals entry.
  It is exported from `@ttylabs/sigil/renderer`, beside `timed()`, because the
  prompt is a registry component and may import only what the package publishes
  (SIG-683): `report()` is where a prompt's `onError` runs with nothing to catch it.
  The input router's `failed()` imports it from `effect.js` directly, since it is
  not a registry component and sits below the renderer (SIG-693).
- **The default report prints a crash as `crashes` says, by asking the `main()`
  call's slot (SIG-905, SIG-906).** `main()` and `runApp()` printed a built app's crash as
  one generic line, and the default report printed `${what}: ${message}` whether
  the app was built or not -- so an effect outside `runApp()` that threw showed an
  end user the author's message, and since SIG-534 its `[SIGIL_...]` code and a
  path into `node_modules`. Older than SIG-534: any error an effect threw. The
  handler cannot import the error renderer (this entry is small, and `__` and the
  styler are not), so it asks through the per-call slot `runCrashes()` already
  reads: `main()` puts `effectCrashLine()` from `util/crash-line.ts` in it beside
  `crashes`, and `write()` in `effect.ts` asks `runCrashLine()`. That is the
  same function the renderer applies, so the sentence is the one `humanText()`
  prints and not a copy, and the whole error goes to `DEBUG=sigil:error` as
  `errorHandler()` logs it. The reader is in `util/run-slot.ts`, a leaf, and
  not in `output.ts`: importing `output.ts` put `node:fs` in this entry, which
  `runSlot()` there does not (`output.ts` reads the slot through it now, too, so
  the key is written once): the entry is 11,078 B over 5 modules as of this change,
  with no `node:fs` and no `output.mjs`. What it decides, and does not:
  - **Same rule as `main()`'s printing for what is a crash.** A `CLIError` or a Node
    system error is a report and keeps its message (`Error in effect: <message>`),
    and a system error's message is escaped as `main()` escapes it, since it quotes
    the person's own path (SIG-906: it was not, and a control character in a path
    reached the terminal raw, from source and built alike); anything else, a thrown string included, is a crash
    and is `Error: Something went wrong...` when the call's `crashes` is
    `'message'`. The lead `Error in effect` is dropped for the generic line, which
    names no error and no place. The same `write()` is behind `Error in frame` and
    `Error in input` (`handOver()`, `reportBoth()`), so those fallbacks follow it,
    and `reportBoth()` says the generic line once however many errors it names.
  - **Outside a `main()` call, and from source, the whole message, as before.** A
    script that uses signals and never calls `main()` has no slot and no answer, and
    nothing at run time can say it was built: the build says so, through `main()`.
  - **The call's slot, captured when the effect is created (SIG-906).** The slot
    is an async context, which a flush inherits from a `queueMicrotask`, a timer or
    an `await` started inside the call, and does **not** inherit from an event
    listener: a listener runs in its emitter's context, so an effect flushed from a
    `process.stdin` or signal listener, or from an emitter created outside the call,
    asked a call that had gone and printed a built app's whole message (SIG-905
    narrowed this and left it; measured then, and again over a real built app in
    `crashes-build.test.ts`). `effect()` now takes `runSlot()` where it is made,
    keeps it beside the effect's computed in a `WeakMap` the drain reads, and hands
    it to the report, which asks that slot: `crashLine(error, slot.crashes)`. It is
    the slot **object** and not what it said, so `crashes` is still read when the
    error arrives and a nested call that says otherwise is answered for by its own
    slot, which it inherits from when it says nothing. An effect made inside another
    effect's body takes its parent's when the call's is gone, so a parent that re-runs
    from a listener does not hand its children none. An effect created outside any
    call, and not inside one that has a slot, has none and asks the running call when
    it errors, as before -- which includes one first created inside a listener; one created
    in a call that has finished prints what that call said, which is the app's own
    answer and is right for a long-lived effect. The scope's own errors -- an
    unsettled flush -- belong to no effect and ask the running call. What this costs
    is one `globalThis` lookup and a `WeakMap` entry per effect, and the entry is
    8 modules and 12,388 B as of SIG-906, 865 B of it the two leaves the escape
    uses; the ceiling row in `dist.test.ts` had said 9,268 since SIG-635 and says
    12,388 now.
  - **The other error paths keep it too (SIG-918).** SIG-906 gave `handOver()` and
    `reportBoth()` an optional trailing slot and nothing passed one, so three paths still
    asked whichever call was running when the error arrived -- none, from a listener:
    - **The fallbacks of the renderer, the input router and the prompts.** `Error in frame`,
      `Error in input`, `Error in prompt` and `Error in decrypt` are written from a stdin
      listener or a frame timer a listener asked for. Each takes `captureSlot()` where it is
      made, in the call -- `render()`, `createInput()`, the prompt's `run()` and
      `runLine()`, and a decrypt's `createDecrypt()` and each `start()` (SIG-934) -- and
      hands it back when it reports.
      `captureSlot()` is `runSlot() ?? bodySlot`, the one definition the effect's own
      capture uses now, and is exported from `effect.ts` and from
      `@ttylabs/sigil/renderer` beside `handOver()` for the same reason (a prompt is a
      registry component and may import only what the package publishes). The prompt
      names the type as `ReturnType<typeof captureSlot>` so an ejected copy imports no
      internal module. A router or a prompt made outside any call has no slot and asks the
      running one, as an effect does.
    - **A handler that wraps the previous one.** `setErrorHandler()` returns the handler
      that was in place, and the default report is handed an error and nothing else. So
      `handOver()` puts the slot in a module variable (`delivering`) around the handler
      call and puts the outer one back, and `report` reads it: `previous(error)` called
      from inside a wrapper keeps the answer, through any number of wrappers. **Limit:**
      only a call made while the handler runs, until SIG-931, whose entry follows.
    - **The scope's own diagnostics.** `SIGIL_EFFECTS_UNSETTLED`, from a drain that gave up
      or a chain of flushes that never ended, belongs to no effect, so it had no slot. It is
      given `lastSlot`: the slot of the effect the scope ran last, which in a cycle is one
      the cycle was going round. Held until the next effect runs, one object. A scope that
      has run no effect has none and asks the running call.
      A wrapper's own `handOver()` without a slot inherits the delivery's rather than clearing
      it (`slot ?? outer`). Every path above has a test of its own in
      `test/signals/effect-crash-paths.test.ts` (SIG-930), the effect, the wrapped handler and
      the flush that never settled also built in `crashes-build.test.ts`, and each fails when its capture is replaced with `undefined`:
      the decrypt's two captures, the `MAX_CHAIN` diagnostic's `lastSlot`, and `runLine()`'s
      capture. Four shapes are worth knowing before writing another:
      - **A decrypt is driven from an effect body a listener re-ran**, because that is where
        `captureSlot()` is `bodySlot` and not `runSlot()`. A decrypt created and started
        directly in the call does not need its capture, measured with it removed: a promise
        reaction keeps the async context of the `.then()` that made it, so `runSlot()` is the call's
        by the time the report is written. The capture only adds something where the decrypt is made or started
        with a `bodySlot` and no running call, or where its promise chain was made outside the
        call that starts it.
        Its screen is made to fail with the decrypt's text a space, which has nothing to hide, so
        it finishes on its first frame and the teardown it queues is what throws.
        **The slot is taken at `createDecrypt()` and again at every `start()`, and a `start()` with
        no call to ask keeps the one it has (SIG-934).** It was taken in `begin()`, which runs at
        `createDecrypt()` and at a restart after a finished run, and the comment said "where
        `start()` runs in the call", which is not true of a first run: that never goes through
        `begin()` at `start()`. Two shapes printed a crash's whole message in a built app for
        it, each with a case of its own that fails with the old code: one made in the call, run to
        the end there and started again from a listener, where `begin()` ran with no call and
        took nothing; and one made before any call and started inside one, whose chain was made
        outside it and which took nothing at all. The listener's `start()` finds no call and
        keeps the one it already has -- the one an earlier `start()` took, or failing that the one
        the decrypt was made with, which is all a decrypt made inside an effect body a listener
        re-ran has, since a promise chain made in the call keeps its async context and a re-run
        body's does not -- as a long-lived effect keeps its own; the
        outside-made decrypt takes the one it is started in. The `??` is the whole rule, so
        a decrypt made in one call and started in another reports for the later one, which is
        what asking the running call would have said. It is read when the report is written, from
        a variable, rather than per run (the `??`, the `start()` line and the creation capture each have a
        case that fails when that one alone is taken out): a `start()` while a run is still going moves it for that
        run too, which is the call the decrypt is being driven from and the same answer.
      - **The chain case needs two scopes of its own**, made in the call with `createEffects()`,
        since the default scope settles in `MAX_PASSES` and gives up as the drain case. A scope
        has the default microtask scheduler, under which each flush finishes before the
        next starts, which is what makes the flushes a chain and not a nest. (Giving each scope a
        no-op scheduler while it is made and the default after was tried and changes nothing.)
      - **The line prompt fails on the line it writes after the answer**: `select()` with
        `accessible: true` writes `Chosen: ...` once answered, through `release()`, and a write
        that throws there is a late error for `lateError()`.
      - **Every case disposes what it made, in an `afterEach` (SIG-936).** The default scope is
        shared by every case in the file, and a cycle left alive there was reported again by the
        next case that flushed anything in that scope -- the decrypt case's own
        `go.set(true)` -- as a second line, which SIG-930 fixed for the cycling case with a loop at
        the end of it. That held for one helper and for a case that reached its last line. So a case
        says what it made, `own(stop)`, the moment it makes it, and `afterEach` stops all of it, last
        made first, whichever way the case ended: the effects, the scopes' effects (disposing what
        a stalled scope holds is what lets it settle, so the chain case leaves none stalled), the
        routers, the renderers and the decrypts. A stop that throws is collected and the rest still
        run; the `afterEach` throws them together afterwards, so a case that leaves something
        that will not stop fails rather than leaking into the next. Run shuffled and in parallel,
        and sabotaged by taking `own()` off the cycling case's effects, which fails the file in
        every seed tried. A decrypt's frame alone did not do it.

        **The cleanup is checked as well as run (SIG-953).** Three things were left out of it.
        _What a stop writes._ The stops run with the `stderr` spy still installed, and the
        `afterEach` waits a `setImmediate` and then fails with what was written during them:
        a stop that reports instead of throwing used to go unnoticed, and a disposal that
        queues a flush reports from a microtask, after a synchronous check would have looked.
        Checked after the stops and not by restoring the spy first, because restored first the
        report goes to the real `stderr`, which fails nothing and prints in the middle of the
        run. Only what is written from the mark taken before the stops is looked at, since the
        case's own output is its assertions' to read. _What nobody owned._ `resetEffects()`
        (SIG-954, below) runs after the stops and its count has to be `0`; a case that made
        an effect without saying so fails by name, and the reset has stopped it for the next
        one. _Prompts._ `ownPrompt()` hands a prompt an `AbortSignal` the `afterEach` aborts. A
        prompt still pending when its case ends was measured to hold the `data` and `end`
        listeners on the case's input stream and to release both on the abort; it holds
        **nothing in the default scope**, since a renderer builds a scope of its own unless
        it is handed one, so the reset has no prompt's effects to find and the abort is what
        stops it. The local `EventEmitter`s are deliberately not registered: one is referenced
        by its case alone, its listeners write to a `State` that is the case's too, and nothing
        global holds either, so there is nothing for a teardown to stop -- the effects those
        listeners feed are what `own()` takes. Sabotaged each way: a stop that writes to
        `stderr`, an effect made with no `own()`, and a prompt never answered, which each fail
        the case that made them and no other.
  - **Every path SIG-918 gave a slot is also built, and what a built case cannot reach
    (SIG-935).** `crashes-build.test.ts` runs a real built app and a source run of each, and
    the unit cases of SIG-918 and SIG-930 are now there for the decrypt (`effect-decrypt`), the chain of flushes
    (`effect-chain`), the line prompt (`effect-prompt`), the raw prompt (`effect-prompt-raw`),
    the input router (`effect-input`) and the renderer's frame fallback (`effect-frame`), each a
    command in `test/fixtures/crash-app/commands/`. Each is made in the command and driven from
    the emitter `index.ts` made before `main()` opened its slot, which is what a stdin listener
    is -- the same rule `effect-listener` follows. The five that need a terminal share
    `fake-terminal.js`, **beside** `commands/` and not in it, since a module in `commands/` is a
    route. It is `createTerminal()` over a `PassThrough` stdin and a stdout object whose `write`
    can be made to throw: the only way a built app can have a screen that fails on cue, since a
    spawned process has `stdio: ['ignore', 'pipe', 'pipe']` and so no TTY to give a renderer.
    Sabotaged one at a time, by replacing the capture with `undefined` in `src`, rebuilding and
    running the file: `render()`, `createInput()`, `run()`, `runLine()`, a decrypt's `begin()`
    (as it was before SIG-934; its two captures are the decrypt entry below) and the `MAX_CHAIN` diagnostic's `lastSlot` each fail their own built case and no other.
    (Replacing the effect's own `slotOf.get()` instead fails five, the cases where an effect
    or a scope reports from a listener.)
    - **The frame case holds the process open itself.** The frame timer is `unref()`ed (a real
      app is kept alive by its stdin, not by what draws for it), so a command whose only pending
      work is a frame lets the process exit before the frame is written, and the case prints
      nothing. It holds an interval and clears it half a second after the listener's write.
    - **The decrypt has three shapes built (SIG-956).** `effect-decrypt` is the one that
      already worked: started inside an effect body a listener re-ran, where `captureSlot()`
      is `bodySlot`. The two SIG-934 added are `effect-decrypt-restart`, made in the call,
      run to the end there with `await decrypt.start().done` and started again from the
      emitter's listener, and `effect-decrypt-outside`, started inside the call but made by
      `index.ts` (`OUTSIDE_DECRYPT=1`, through `spaced-decrypt.js`) before `main()` opened its
      slot -- a command module is not somewhere to rely on being outside the call. Each mirrors
      its unit case in `effect-crash-paths.test.ts`. Sabotaged by reverting `decrypt.ts` to
      its state before SIG-934 (the capture back in `begin()`), rebuilding and running the
      file: exactly those two built cases fail, and their source cases and everything else
      pass. A decrypt made inside an effect body a listener re-ran and started by a later
      listener (`remade`) stays a unit case: it is the one the creation capture is for, and
      none of the three built cases reaches that capture.
    - **The listener poll stops, so a command that died early fails on its own error
      (SIG-955).** `index.ts`'s poll for `LISTENER` holds the process open, and a command
      that threw before attaching one left it running until `spawned.ts`'s 30 s kill -- the
      test then failed on the timeout and said nothing of what the command printed. It stops
      once `process.exitCode` is set (`main()` sets it for a failure) or after `LISTENER_WAIT`
      milliseconds, 5000 by default (a value that is not a number is the default), for a command
      that returned without either; the poll then lets go, and a command that holds the process
      open itself, as `effect-frame` does until its listener clears it, is still its own to end. `effect-early` throws before its listener and `effect-silent`
      returns without one, built and from source. Sabotaged by taking both stops out, all four
      cases fail on vitest's 10 s timeout and not on the 30 s kill; with only the deadline
      out the two `effect-silent` cases fail. With only the exit code out the `effect-early`
      cases would pass by the deadline in about 5 s, which is why they set `LISTENER_WAIT` past
      vitest's timeout: with it, only the exit code can end them in time, and they fail on the
      timeout without it.
    - **Not built, and why.** The variants of a path that share its one capture -- an input
      router's `onEnd` handler, a layout or a teardown that throws -- stay unit cases: a built
      case for each would prove the same `captureSlot()` again. `runApp()` itself is not driven,
      because it refuses without a terminal and the spawn helper gives none; its fallbacks are
      the renderer's and the router's, which are built here over a terminal of the case's own.
  - **A wrapper that calls the previous handler later keeps it too (SIG-931).** SIG-918's
    `delivering` covers a call made while the handler runs, and a wrapper that keeps
    `previous` and calls it from a timer, a promise or a listener is past that: the
    `finally` has put the outer value back, and the default report asked the running call,
    which from a listener is none -- so a built app printed the crash's whole message.
    Measured over a real built app in `crashes-build.test.ts`, which printed
    `Error in effect: [SIGIL_SECRET] ...` before and the generic line after. The slot has
    to travel with the error and not with the delivery, so `handOver()` records it in a
    `WeakMap<object, RunSlot>` keyed by the error (the effective slot, `slot ?? outer`, and
    only when there is one), and `report` asks `slotOf(error) ?? delivering`. The error's own
    answer comes first, so a deferred call that lands during some other error's delivery is
    not answered for by that one. Decided over:
    - **The handler takes the slot as a second argument, `(error, slot?)`.** Rejected: a
      wrapper already written as `previous(error)` gets nothing from it and has to be edited,
      and `RunSlot` is an internal type that would have to become a published name for the
      sake of a hand-off nobody should write by hand.
    - **A symbol property on the error, as `ErrorState` does.** Rejected for this: it writes to
      an object the app may have frozen or shared, and a frozen error is exactly where it
      would silently do nothing. A `WeakMap` is invisible, writes nothing, and is gone with
      the error.
    - **`setErrorHandler()` returns a `previous` bound per delivery.** Rejected: what is
      returned is one function for the lifetime of the handler, and a delivery is a
      property of one error. Binding it would mean a new function per error, which a wrapper
      that kept the first one -- the case at hand -- never sees.

    A wrapper written as `previous(error)` needs no change. **Limits**, both narrow and
    both written in the README: a thrown primitive has no identity to key on, so a deferred
    call for one asks the running call as it did before -- from a listener, in a built app,
    its message is printed whole, which is the cost of not widening a public type (SIG-937,
    below); and an error handed to `previous` that is a different object (`new Error(..., { cause })`)
    is a different error and has no entry; a synchronous `previous(newError)` is still
    covered, by `delivering`. The slot recorded is `delivering ?? runSlot()`: the effect's
    captured one, else the call running when the error is handed over, so an effect made
    outside any call and a reused error object (a module-level singleton) are answered for
    by the latest delivery that had a call and not by an older one. A delivery with no call
    anywhere records nothing and leaves an older entry for that object standing, since
    clearing it would take the answer away from a deferred slot-less `handOver(previous,
    ...)` of the same error. The same error object handed over under two calls' slots is
    answered for by the later one. Covered by
    `test/signals/effect-deferred-previous.test.ts`: a timer, a promise and a listener, a
    frozen error, an effect made outside any call, a reused error, and the string limit.

    **The rule is that an effect throws `Error` objects (SIG-937).** It is documented, in
    the README's effect section and here, and the handler type stays `(error: unknown) =>
    void`: SIG-931 rejected the second argument as its main mechanism for the reasons above,
    and widening it only for primitives would publish `RunSlot` and ask every wrapper to pass
    it on, for a value nobody should be throwing -- a thrown string has no `name`, `stack`,
    `code` or `cause` to report either. What a primitive
    gets is the other half of the rule: a deferred call for one asks the running call, and from
    a listener in a built app that is none, so its whole message is printed where an `Error`'s
    one generic line would have been. A call made inside the delivery is still covered, by
    `delivering`, primitives included. The pin is `should print a thrown string's whole
    message when its handler is called later, because the rule is to throw an Error` in
    `effect-deferred-previous.test.ts`; if a later change makes it print the generic line,
    the limit is gone and this paragraph and the README's should go with it.

  - **The one thing it does not read is `builtCrashes`.** That symbol on the schema is
    what `handleError()` falls back to when `settings` cannot be read (SIG-821), and
    the slot is deliberately not filled from it. So a built app whose `settings` is
    not an object, or whose `crashes` is a typo, prints an effect's whole message
    while `main()`'s own errors print the generic line. That app's `main()` refuses
    its settings, so no command runs and no effect is made inside it; the case is
    reachable only by an effect scheduled before the refusal, which there is none of.
  - **The exit code is untouched**: `process.exitCode ||= 1` whichever line is written,
    where `errorHandler()` would have used the error's own `exitCode`. A custom
    `setErrorHandler()` is not asked at all, and so is not told anything.
    Pinned in `test/signals/effect-crashes.test.ts` and, over a real built app, in
    `crashes-build.test.ts` (`packages/cli`).
- **An effect whose first run throws stays live when something will dispose it,
  and is torn down when nothing would (SIG-611).** The first run is the only one
  whose throw goes to the caller of `effect()` rather than to the error handler,
  and it used to end the effect unconditionally: unwatched, its edges dropped,
  so a signal it had read before throwing never ran it again. A later run that
  threw kept its edges, so the same body behaved differently depending on which
  run it failed on -- and `app.view` inside an `onMount()` of the first frame
  threw once and then went quiet for good (SIG-603), with nothing saying which
  signals it had lost. The teardown is right for exactly one case, which is the
  reason it was written: a throw hands back no disposer, so an effect nobody
  holds that stays watched leaks for the life of the process. Whether somebody
  holds it is the question, and there are two ways to say yes. An effect created
  inside another effect's body is in that effect's `children`, which its next run
  and its disposal empty, so it is kept. And `effect(fn, { adopt })` hands the
  disposer to the caller _before_ the first run, which is what the renderer's
  `createEffect()` does with its owner -- the owner's cleanups are disposed with
  it, so an effect made in an `onMount()` or a component body is kept and goes
  with the component. The throw still reaches the caller in both, so a failed
  component or a failed `onMount()` is still reported by whoever ran it. A bare
  top-level `effect()` with neither has no one to dispose it and is still torn
  down, **by design and not a gap**: the only alternative is a leak, and the
  caller is told by the throw itself. `adopt` is not a way to opt out of
  disposal -- an adopter that never disposes leaks it, as it would any other.

  Two limits are known and left. An effect kept through a throw is held for
  as long as its owner is: a handler borrowing the root through `runWithOwner()`
  that creates one which throws, five times, holds five live effects until the app
  ends, because the caller got the throw and not the disposer that would take
  each off the owner. That is what a component's own effects are too, and the
  effect is reported on each later throw rather than hiding. And an `async` body is
  refused only _after_ its first run, so under an owner it is now kept and run
  again on each change, refused each time; before, the refusal ended it after one.
  Both are a programmer error already reported by the throw. An owner disposed
  during a throwing first run counts as gone, so the effect is disposed with it
  rather than kept; a first run that does not throw and disposes its owner is
  registered on a dead owner and stays live, which it did before this and still
  does -- the caller holds the disposer.

  It does not touch the run guard. Keeping the effect adds no run: the first run
  has already happened, the effect holds the same edges a throwing later run
  keeps, and a flush reads it as `CLEAN` holding the cached error exactly as
  before. So an effect that throws on every run does not loop -- it runs once per
  change to a signal it read, and is reported once per run, which is what a
  throwing later run was already doing. One that writes the signal it read before
  throwing is the existing cycle, bounded by `MAX_PASSES`. See
  `an effect whose first run throws after reading a signal` in
  `test/signals/effect.test.ts`, `an owned effect whose first run throws` in
  `test/renderer/renderer.test.ts`, and the `onMount()` one in
  `test/renderer/app.test.ts`.

- **A `flush()` run from inside a notify callback is allowed; a read from the
  callback itself is not.** A scheduler may run its flush synchronously, which is
  what a frame loop driving its own timing does. That is only compatible with the
  callback's ban on touching the graph because the flush is the work the callback
  _scheduled_ rather than the callback -- which is what `outsideNotify()` marks.
  Without it a synchronous scheduler threw out of the `set()` that triggered it
  and left the watcher disarmed for the life of the process.
- **An effect created inside another effect's body dies with it.** Otherwise a
  component that creates an effect while rendering leaks one per render, and
  nothing above can see them to clean up. The initial run is `untrack`ed for the
  same reason: without it the child registers as a dependency of the parent.
- **`Computed.dispose()` exists and the proposal has no such thing.** Garbage
  collection would be enough if the edges pointed the other way, but a source
  holds its sinks in a `Set`, so a long-lived signal keeps every computed that
  ever read it reachable. An effect that is disposed has to say so.
- **An effect that returns a promise throws; any other non-cleanup return is
  ignored.** A promise stored as the cleanup is called on the _next_ run and
  fails with "previous is not a function", one run later and nowhere near the
  mistake -- and tracking stopped at the first `await` anyway. Everything else is
  let through, because `effect(() => a.set(b.get()))` is the spelling worth
  encouraging and a concise arrow body returns whatever its last call did.
- **A recompute marks its sources rather than swapping the map.** `sources`
  stays whole for the whole run -- the old set plus whatever has been read so
  far -- and is swept at the end against a per-run `seen` set. Swapping in an
  empty map is the obvious implementation and it breaks liveness: `incLive` and
  `decLive` walk `producerSources()`, so anything that changes a computed's
  liveness _while it is evaluating_ -- an effect disposing itself, a watcher
  added from inside a body -- walks a half-built set and leaves the counts
  wrong. It surfaces much later, as an `unwatched` that never fires or one that
  fires while something is still watching.
- **A recompute commits its value before it sweeps, and a sweep that throws
  leaves the computed dirty.** The sweep is the half of `#run()` that runs user
  code again -- dropping a source fires its `unwatched` -- and it used to run
  from inside the `finally`, which had already set the state to `CLEAN` and had
  not yet written `#value`. So a callback that threw escaped the caller once and
  then every read after it handed back the value from _before_ the recompute,
  clean, with nothing left to say the run had happened: a `get()` that throws is
  a bad frame, a `get()` that quietly answers last frame's value forever is a
  bug nobody can see. Each edge is now removed on its own, so one throwing
  callback does not leave the sources after it in the walk still holding an edge,
  and the errors are raised together the way `State.set()` raises a watcher's.
  `dispose()` had the identical shape and the identical fix: a throw there took
  the rest of the release with it and skipped `sources.clear()`, so the computed
  stayed reachable from every source after the first -- the leak `dispose()`
  exists to close. See `test/signals/signals.test.ts`.
- **The dirty-after-a-failed-sweep rule is a derivation's, and an effect body is
  exempt.** A derivation is a pure function of what it read, so the retry costs a
  recomputation and buys a cache nobody has to trust. An effect body has already
  run and already written whatever it writes, and a flush reads anything not
  `CLEAN` as still pending -- so marking one dirty ran it a second time in the
  same flush and turned one write to a counter into two. The re-run is the
  observable thing there rather than the price of being careful. See
  `test/signals/effect.test.ts`.
- **A liveness walk happens before its callback, not after.** A `watched` or
  `unwatched` that throws then leaves the counts consistent and only its own
  error escapes. The other order skips the walk entirely and strands every
  source one short, after which no later watcher can make them live again.
- **No graph walk is bounded by the native stack, and a read that runs out of it
  caches nothing.** Marking (`propagate()`), liveness (`incLive`/`decLive`) and
  settling a `CHECK` node all recursed one frame per level, and a chain a few
  thousand computeds long -- a running offset per row of a long list -- ran out
  part-way through. The read threw, which was loud. The write was the defect: the
  version was bumped, the upper part of the chain marked and the lower part not,
  and every later write stopped at the first node already marked, so the tail
  served its old value forever with no error. Liveness is now a loop over an
  explicit stack; marking and settling recurse for the first `SHALLOW` (64)
  levels and carry the rest of the subgraph over an explicit stack, because a
  fully iterative walk cost a tenth on a small write and a quarter on settling a
  long chain -- the bound is what matters, not where it sits. The order is the
  recursion's on both sides: depth first, a subgraph finished before its next
  sibling, one per-sink rule (`invalidate()`) for both halves of a write. So a
  write needs about `SHALLOW` frames of its _caller's_ stack and no more however
  deep the graph is; one made with less can still run out mid-walk, which is the
  caller's stack rather than the graph's depth. The explicit-stack settle marks
  what it is asking about, and reaching a marked node again -- a cycle among
  `CHECK` nodes, which a disposed computed read again by what it used to read
  makes -- throws `A Computed may not read itself`. The recursion found that
  cycle by running out of stack at once; an unguarded loop pushed until the heap
  ran out, a crash rather than an error.

  What cannot be flattened is a body: a `DIRTY` link reruns its body, and a body
  reading a `DIRTY` source nests inside it. So reading the tail after a write
  that dirties a few links works at any depth -- everything above them is
  `CHECK`, and asking is flat -- while a fresh chain, or one where a write
  dirtied every link (every row's height changing at once), is evaluated one
  body inside the next and can run out. There, running out is the one throw that
  is not cached: it says how deep the stack was, not anything about what the
  computed reads, and cached it was permanent -- the link that hit the limit
  stayed clean holding the error and no edge to the source whose read never
  finished. So a derivation it passes through is left `DIRTY` with nothing
  committed or swept, and the reader gets `Computed chain too deep`, with the
  engine's error as its `cause`. Reading the chain from the bottom up works at
  any depth -- **outside any computed or effect**, at top level or before the
  effect is made, which the message says too: inside the body that caught the
  error, every link on the path that failed was cut short in that same read and
  is not run again until the next (the second rule below), so the steps are
  refused. The state is marked only after the commit, so a run that the stack
  ran out in anywhere -- the catch and the commit are both reached cold at the
  edge -- stays `DIRTY` rather than `CLEAN` over nothing, which once read back
  `undefined` for good. Three smaller rules keep that sound:

  - **A run cut short stays `incomplete`, and a write passes through it once.**
    It is `DIRTY`, which ordinarily says its subgraph has been told, and here
    nothing has: what read it was handed an error, not a write. Without this an
    effect that read through such a node never heard of the chain again however
    readable it became. A derivation whose sources ran out while it was only
    asking them is `CHECK` and never ran, so the failed read marks it too -- and
    a write passes through it whether it finds it `CHECK` or raises it to
    `DIRTY`: one to a source it reads directly does the second, and stopping
    there left its effect on the cached error (found in review). The
    read is still recorded on the way out, so the reader has an edge to what it
    could not read -- at version `-1`, one nothing is ever at, because the
    reader's answer came from a read that never finished: recorded at the
    version the node was still at, a chain that came back to the value it held
    before the failure looked unchanged, and a catching reader kept its fallback
    and a plain effect never ran again. Passed through _once_, clearing the mark,
    because a diamond of such nodes walked every path rather than every node: a
    write that takes a millisecond never returned.
  - **Within one outermost read, a run cut short is not run again.** A retry
    starts no shallower than the run that failed, so it fails again, and a body
    that reads the same source twice -- or two sources sharing the chain below --
    retried a whole subchain per level: work that doubled with every level the
    edge cut through, millions of runs for a chain `main` read in two thousand.
    It rethrows instead, and the next outermost read tries afresh.
  - **The engine's overflow is the chain's only under more than `CHAIN_DEPTH`
    (64) computeds evaluating one inside the next.** A chain runs out hundreds or
    thousands deep. With fewer, the overflow is cached under the engine's
    message as it always was -- right for a body's own runaway recursion, whether
    read from the top or from inside another computed. It is a **known limit**
    for a short chain read by a caller whose own stack is all but spent: the
    error is cached on the link it reached, and a fresh chain has no edges yet
    for a write to come back along, so it stays until the link is disposed.
    Measured on chains of 10 and 40 links read at every frame of an unwinding
    overflow: most failures stayed failed after a write, with no wrong value,
    where `main` kept the same failures and handed back a few wrong values
    besides. An ordinary `RangeError` is cached too.

  An effect is never left dirty by any of this, for the reason a failed sweep
  exempts it: a flush treats anything not `CLEAN` as pending, so it would be run
  and reported on every pass. It caches the error and is reported once, whether
  its own body ran out or asking its sources did before the body could run, and
  it keeps its edges, so it runs again when a write reaches it once the chain can
  be read.

  **A body that catches the error is not second-guessed, and a chain whose links
  catch it is not guaranteed.** What a catching body returns is an answer like
  any other and is cached, with the edge recorded on the way out, so a write that
  reaches what it failed to read reaches it. At the very edge of the stack the
  engine can raise the overflow at the call into `get()` itself, before any of
  the graph's code runs to record that edge, and the fallback is then cached with
  none. **The wrong result is silent and permanent**: measured with the
  reviewer's sweep, a 30,000-link chain whose every link catches is left with
  wrong links at about two stack sizes in three, and an effect on its tail ends
  at a number like 481 or 977 instead of 30,200, with no error reported and no
  later write correcting it. `main` crashes on the same sweep. Closing it took a
  pessimistic counter of unfinished reads and a fixed headroom probe before
  deep bodies, and a review found each one broken in turn -- fallbacks left
  dirty re-ran exponentially, the probe shrank once optimized -- so the
  guarantee was narrowed instead. Read a deep chain from the bottom up, outside
  any computed or effect, rather than catching inside it. See
  `test/signals/deep-chain.test.ts`.

- **The `passonce` child asserts its read ran out, and does not pad its links
  (SIG-1137).** Its test is about a write passing once through nodes a failed
  read left incomplete, and a read that finishes leaves none: the second write is
  then quick for the wrong reason and the test passes testing nothing. The
  scenario prints `threw=deep` (or `none` or `other`) straight after the read,
  before the write that could hang, and the test asserts it first with a
  `precondition not met` message, so a finished read fails as that. It is not
  padded like the in-process tests, because the child's own margin is wide: at
  `--stack-size=900` the longest diamond one read finishes was measured at 1,736
  to 2,498 links in a cold child, up to about 3,200 in the scenario itself (node
  22, one run in seven), and at most about 7,200 once warmed, on node
  22.23.5, 24.18.0 and 26.14.0, against 30,000 -- 4 or more where the in-process
  chain had 1. Nothing in `src/signals` changed. Sabotaged both ways: a chain of
  1,000 fails the precondition, and removing `sink.incomplete = 0` from
  `invalidate()` -- the write walking every path again -- passes the
  precondition and fails the timing, the hang the child exists to survive.

- **A test that needs a read to run out of stack makes each link heavy; it does
  not make the chain long (SIG-1135).** How many links one read gets through is
  the stack over what V8 makes a link cost in frames, and that moves as the graph
  warms up. Measured in a vitest worker: the longest fresh chain one read finishes
  is about 5,600 links the first time and, once the same code has run a few times,
  24,000 to 41,000 depending on the node version and the run. So `DEEP` of 30,000
  sat between the two, and five tests in `deep-chain.test.ts` failed, one of them
  with `expected 30000 to be -1` -- the read finishing -- on some runs on some machines and never
  in CI. Lengthening the chain moves the line and keeps the dependency, and costs
  the 10 s limit SIG-861 lowered it for. Instead each body of a chain meant to be
  unreadable runs inside `weigh()`, a hundred nested frames, which costs stack in
  proportion to the chain whatever the tier: about 260 to 310 links the first time
  and 390 to 485 warm on node 22, 24 and 26, a margin of about 60 against 30,000. Each such
  test asserts the read really ran out (`expectTooDeep()`, or its own
  `precondition not met` message) before it asserts what follows, so a read that
  finishes fails as that rather than as a wrong value. Nothing in `src/signals`
  changed. A read **in steps** from the top level has to keep each step inside the
  stack the same way, which is `STEP`. The guarantees themselves are unchanged and
  are recorded in the entry above.
- **The stack those tests were measured on is checked by the first of them, not
  set by the config (SIG-1138).** The margin of about 60 above is the 4 MB a
  worker thread gets by default, and `vitest.config.ts` says `pool: 'threads'`
  and nothing about a stack: vitest 5.1 passes a worker no `resourceLimits`, and
  a `--stack-size` in a worker's `execArgv` is a V8 option node does not take per
  thread, so there is no setting to write. The forks pool is a main thread with
  V8's own default of about 1 MB, where one read finishes 55 to 114 padded links
  (93 to 97 on node 26.14.0; 55 to 114 across 22.23.5, 24.18.0 and 26.14.0, the
  cold figure on 22 being under 64) and the graph's `CHAIN_DEPTH` of 64 is the next thing away. So the first test
  of the file measures, with `longestRead()`, the most padded links one read
  finishes here -- doubled and then bisected over fresh chains of a few thousand
  links at most, three times so that the last is warm, about 30 ms -- and fails
  naming the figures when it is under `MIN_LINKS` (128, twice the 64) or when
  `DEEP` is under `MIN_MARGIN` (20) times it. Measured in `vitest` on this
  machine: 391 to 485 links on node 22.23.5, 24.18.0 and 26.14.0, so 62 to 77
  times and 3 times the floor; `--pool=forks` gives 55 to 114 across the three and fails the first
  bound on each; a 30 MB main thread (`ulimit -s 65520` first, since macOS's 8 MB
  makes `--stack-size=30000` a SIGSEGV) gives 3,071 to 3,767 and fails the second,
  in about 0.3 to 0.6 s, with the other nineteen tests still passing -- the 20 is
  a margin, not the edge. It
  runs first and is not a `beforeAll`, so that its message is the first failure
  in the report. Windows is unmeasured: node's thread stack default is the same
  4 MB there and the figures should not move much, but the thresholds have a
  factor of three on each side because nobody has seen one.
- **A bare `watch()` re-arm looks for what went stale while it was disarmed.** A
  watcher is only told about a node going from clean to dirty, and propagation
  stops at a node already dirty -- so a computed left dirty across a re-arm is
  never announced again: the next write walks into it, finds it dirty, stops,
  and the watcher waits forever. Only a _bare_ re-arm checks; a computed is
  dirty from construction, so checking while signals are being added would
  announce every newly watched computed as a change. A holder that _gave up_
  wants the opposite and calls `rearm()`, which is the entry above.
- **A cleanup that throws on a re-run is reported, not rethrown.** Letting it
  escape the effect body before `fn()` has read anything makes the sweep drop
  every dependency, leaving the effect alive, watched, and deaf to the signals
  it was watching -- a cleanup failing should not silently unsubscribe the effect
  from the world. At `dispose()` it does throw, because there the caller asked.
- **Replacing a scheduler hands it any flush the old one was given.** A
  scheduler that was asked and is then thrown away without running takes the
  pending work with it, which reads as reactivity having stopped.
- **A source dropped in the same run that the computed gains a watcher fires
  `watched` and then `unwatched`.** Known and left alone: the counts end
  correct, and avoiding the transient means deferring every liveness change to
  the end of a run, which is a larger redesign than the flicker is worth.
- **An unwatched `Computed` that is dropped is not collected.** Edges are strong
  and bidirectional, so a long-lived `State` keeps every computed that ever read
  it reachable through its sink set. The proposal solves this with generation
  numbers; we have `Computed.dispose()` instead, and `effect()` calls it. A bare
  `new Signal.Computed()` that is read once and dropped leaks its edge until the
  source dies. Known, and it matters most in exactly this project's target -- a
  long-running TUI -- so it gets revisited if a real graph ever grows large
  enough to notice.
- **Effects come in scopes, and the module-level ones are a default scope.**
  `createEffects()` gives an independent watcher, scheduler, queue, and error
  handler. One global scheduler is a trap the moment there is more than one thing
  driving frames -- two canvases with different loops, a library using sigil
  inside a host that also does, or two tests in one file where the first leaves a
  scheduler that never ran and the second is dead before it starts.
- **A test can reset the default scope: `resetEffects()`, from `@ttylabs/sigil/testing` and
  nowhere else (SIG-954).** The default scope is one per process and had no list, so an
  effect made inside a component or by a helper the test never saw outlived its case and
  reported into the next -- how SIG-930 found a cycle reported twice. Decided:
  - **It lives on the testing entry, and the scope is reached through a `WeakMap`, not
    through `Effects`.** `createEffects()` registers each scope's reset in a module-level
    `WeakMap<Effects, () => number>`, and `effect.ts` exports `resetDefaultEffects()`, which
    only `src/testing/effects.ts` imports. A `reset()` on `Effects` was rejected: that type
    is public and every app that builds a scope would hold a method that disposes it. It is
    on neither the signals nor the renderer entry (a test asserts no export of either
    matches `/reset/i`). The reset leaves the scheduler and the error handler alone: each
    of `setScheduler()` and `setErrorHandler()` already returns what it replaced, and a reset
    that restored them would take away one a whole file installed on purpose.
  - **What it holds is the effects with nothing around them.** Each scope keeps a `Set` of
    its top-level disposers, added after the first `watcher.watch()` and removed by
    `dispose()`. An effect made inside another's body is in that one's `children` and goes
    with it, so the list reaches everything without counting a child twice or disposing it
    before its parent. Cost: one `Set` entry per top-level effect, held for as long as the
    watcher already holds the effect, and 336 B on the signals entry as of this change. An
    effect made inside a body of **another scope's** effect has that effect as its parent
    and is not in this scope's list; it goes when its parent re-runs or stops.
  - **It stops each through its own `dispose()`, last made first.** So cleanups run, a stalled
    scope is lifted by the code that already lifts it, and a mid-flush call is the case
    `dispose()` already handles: an effect disposed while it is still in the drain's snapshot
    does not run again (sabotaged by deleting that guard, which fails the mid-flush case,
    with the resetter itself still running to its end). Nothing here knows about the chain
    limit: `flushChain` is across scopes and is zeroed by the next flush nobody was mid-flush
    for, and a stalled scope with no effects left has nothing a stall could refuse. A scope
    that gave up on a cycle or on a chain is covered by a case each, which are honest about
    what they prove -- that nothing reports again and a new effect runs -- since taking
    the lift out of `dispose()` changes neither, so the stall is unobservable once its
    effects are gone. A cleanup that makes an effect while it runs leaves it standing and in the
    set, so the next reset finds it: one pass over what was there, and no `roots.clear()` at the
    end, which dropped such an effect from every later reset (review round 1). Called from inside
    an effect body, that effect is the body's child and goes when the body ends.
  - **It reports by returning the count, and by throwing what a cleanup threw.** `0` is "this
    case left nothing"; `expect(resetEffects()).toBe(0)` is the leak check, and the file this
    was written for does it in its `afterEach`. Writing to a stream was rejected, because the
    caller may have a spy on it -- which is the very file whose cleanup now fails on a write.
    A cleanup that throws does not stop the other top-level effects: all are stopped and an
    `AggregateError` follows, as `own()` does. The guarantee is for the top level (review round 1):
    `dispose()` runs an effect's children without a `report`, so a throw from a child's cleanup ends
    that effect's teardown at that child -- the later children and the effect's own cleanup are
    skipped and keep running, which is what its own stop function has always done and what a reset
    inherits. Collecting there would mean threading a report through every child's disposer, a change
    to `dispose()` for every effect, so it is not done.
  - **The testing entry pays for it: +10,215 B over two modules (the signals chunk and the graph
    it is built on), 71,325 B over 34 modules to 81,540 B over 36 and about 1.3 ms of import, as of
    this change.** The entry loaded none of the effect machinery before, and the ceiling (118
    KiB) holds with room. A dynamic `import()` inside an `async resetEffects()` would take
    it back for a caller that never resets; it is not done because the function is synchronous
    by nature -- a test calls it from inside a flush -- and the entry is a test file's, paid
    once, which is the rule the entry already states. Covered by
    `test/testing/reset-effects.test.ts`.
- **Coalescing is about how many times an effect runs, not whether it runs.** A
  signal written to `1` and back to `0` before the flush still re-runs its
  effects, once, with the value it settled on. Nothing records what a signal held
  before a burst, and both writes were real changes when they happened.
- **A method that writes, and can be called from an effect, runs untracked --
  the whole body.** The rule is that the caller is left subscribed to nothing it
  did not ask to read. `n.set(n.get() + 1)` is the loud case: run inside an effect
  it subscribes that effect to the signal it is about to change, and the effect
  re-runs on its own write until the scheduler gives up after 100 passes. A toggle
  (`open.set(!open.get())`) is the same and never converges, 101 runs measured. The
  quiet case is every other read on the way to the write -- the total a clamp
  looks at, whether a clock was running, a tracker that re-reads the value just
  written, the text a `skip()` measures -- because each leaves the caller
  subscribed too, so a later write from outside re-runs the effect and the effect
  writes again: a second `tick()`, a bar added twice, a clock that pauses itself
  the moment something starts it, a focus taken back. Reading only the
  self-referencing signal untracked stops the loop and nothing else, which is
  what the first version of this fix did and what a review found.

  So the body of the method is `untrack()`ed, not the one line. A read-only getter
  is the opposite and stays tracked: reading is what an effect is for. SIG-306 was
  `describe()`, found by the system monitor describing its keys from inside an
  effect; the rest came from an audit of every read-before-write in `src/`, and
  what they have in common is only that an app can call them from one. **Which
  methods those are is not listed here, because a list goes stale; the
  `runsOf()` tests are where it is enforced** -- `test/runs-of.ts` runs a call
  from an effect, then makes a write from outside, and asserts the exact run
  count. Exact because a count of "fewer than N" is how a third run hid. A new
  public method that writes gets one.

  Not every write method needed it: measured on the unfixed code, a single bar's
  `write()`, `stop()` and `text`, a group's own `done()`, `write()` and `stop()`,
  and a task log's `message()` leave their caller re-run by nothing, and were
  left alone. That is what `runsOf()` measures, and SIG-321 found it is not the
  same claim: a bar's `text` and a task log's `message()` did leave an edge, to
  the renderer's own effect that their frame drained -- the entry below, and the
  renderer's, not the methods'. A handler is not an effect, which is the only reason
  `collapsible.ts`'s toggle is safe as it stands. Nor does a later read in the same
  run "settle" a write: that a read after the write happened not to loop is an
  accident of `track()` overwriting the version it recorded, and the subscription
  is made all the same.

- **A flush reads the effects it drains untracked, for the reason an effect's
  first run already was.** A flush runs wherever somebody calls it, and a
  renderer's `frame()` called from an effect -- a spinner's `start()` or
  `text = ...` from one -- is another scope draining while the caller's body is
  the one tracking. Each `computed.get()` in the drain made the caller a sink of
  that effect. Nothing on screen showed it, which is why SIG-306's audit passed it:
  an effect returns `undefined`, so a caller re-validating one finds it unchanged
  and does not re-run. It still holds the edge, and its own scope's next flush runs
  the other scope's effect for it -- outside any frame, whether or not that scope
  was ever asked. `effect()` already said this about the run made where it is
  created; the drain is the same read made later. Covered by `a flush called from
  inside another scope's effect` in `test/signals/effect.test.ts`.

  So a test of the SIG-306 rule asks two questions, and `test/runs-of.ts` has one
  helper for each. `runsOf()` counts what the caller sees; `sourcesOf()` asks the
  graph how many signals the caller was left reading, which is the only way to
  see an edge to an effect. **Exactly zero**, for the reason the count is exact.
  The fix for a component's method is usually not in the method: SIG-321's three
  leaks were in the renderer and in this drain, and the renderer's half is under
  "A root and a frame run untracked" in `src/renderer/AGENTS.md`.

- **`@internal` strips a member from the declarations, and a class does not say
  `implements` for what it stripped (SIG-1110).** `stripInternal` was set nowhere,
  so the build emitted 37 `@internal` members into the `.d.mts` files as ordinary
  public, writable fields: `version`, `sinks`, `liveCount`, `sources`, `state`,
  `stale`, `incomplete`, `refresh()` and `notify()` on `State`, `Computed` and
  `Watcher`; `CellBuffer`'s `rawChars()`, `rawStyles()`, `rawOccupied()` and
  `styleView`; `Context.id`; and three i18n functions. Removing a typed public
  field after 1.0 is a breaking change, so it is settled before it.

  **tsdown's declaration pass honours it.** `isolatedDeclarations` is on, so the
  declarations are `rolldown-plugin-dts`'s over `oxc`, not `tsc`'s, and that plugin
  reads `compilerOptions.stripInternal` from the build's tsconfig -- so it is set in
  `tsconfig.build.json` and nowhere else. `tsconfig.json` is what the type-check and
  the tests read, and it still sees every member; only what ships is stripped.
  Moving the members to `#private` was not needed.

  **The tag is a substring match.** The emitter drops a declaration whose comment
  contains `@internal` anywhere -- a sentence that says a function is "not marked
  `@internal`" strips it too, which is how `inEnglish()` was lost on the first try.
  Write "internal tag" in prose.

  **Stripping a member leaves what named it.** `declare class State<T> implements
  Producer` came out with the members of `Producer` gone and `Producer` itself not
  exported, which is TS2420 for any app compiling without `skipLibCheck` and was
  invisible to this repository, which compiles with it. So the three classes say
  nothing after their name now, and the use sites that ask for a `Producer` or a
  `Consumer` check it structurally, as they did.
  `packages/cli/test/declarations.test.ts` compiles every published declaration
  entry, this package's and the other packages', with `skipLibCheck: false` so
  the next one is found (SIG-1233). It lives there rather than in `dist.test.ts`,
  which reads one package: a test under `packages/sigil/test/` that opened
  another package's `dist/` fails when only `@ttylabs/sigil` has been built.
  `dist.test.ts` still fails if any of this package's `.d.mts` files holds the tag.

  **What is published for the toolchain.** `inEnglish()` is imported by name by
  `@ttylabs/cli` (`src/reference/markdown.ts`, `test/reference.test.ts`), so it carries no
  internal tag and is in the declarations as it was -- but it is on
  `@ttylabs/sigil/internal/toolchain` and no public subpath since SIG-1222.
  `saveLocale()` and `mountContext()` were imported only by files inside this package, were
  stripped from the declarations, and were still exported from `dist/i18n.mjs`; SIG-1221
  took them off the entry altogether -- see "A nested `main()`" in `src/i18n/AGENTS.md`.
  No ejected component's registry entry uses any of the three.

  The website's module pages are drawn from the declarations, and every run-time
  export of a subpath has to be on its page: the `STRIPPED` list that excused the two
  names above is gone with them, so a name stripped from the declarations and left on
  an entry fails `website/test/modules.test.ts` again.

  **`Context<T>` is structural in the published types.** Its `id` is `@internal`
  and stripped, so the declaration is `{ readonly defaultValue: T }` and an app can
  hand a literal of that shape where a context is asked for; before, the required
  `id` refused it. The signal classes stay nominal through `#private`. Accepted for
  now rather than branding the type; a brand would be a change to what `createContext()`
  returns.

**`effect()`/`resource()` and `createEffect()`/`createResource()` are two families, and the
difference is documented rather than renamed (SIG-1271).** The first pair is on `signals` and
has no owner: it lives until the disposer it returned (or `resource().dispose()`) is called. The
second is on `renderer`, belongs to the current owner and is disposed with the component. The
names stay, because the signals layer sits below the owner tree and `effect()` is the TC39-shaped
name; the README's `sigil/signals` section opens with a two-row table, the `sigil/renderer`
section points back at it, and the skill carries the same table. The coded diagnostic for a
bare `effect()` in a body, which the first version of the ticket proposed and the second left
out, is the entry below (SIG-1382).

**A bare `effect()` or `resource()` called while a component body runs throws
`SIGIL_BARE_EFFECT_IN_COMPONENT` (SIG-1382), with `unowned()` as the way out.** Decided to
throw rather than warn: a bare effect made in a body is never ended by the component, so it
keeps running against a tree that is gone, and a warning is the form that gets ignored until the
app leaks. Five decisions came with it.

- **How the signals layer knows.** One module-level boolean in `effect.ts`, set by
  `runAsComponentBody()` and read by `refuseBareInComponent()`. Neither is on the entry
  (`signals/index.ts`), like `adoptIntoRun()`, so only a module that imports `effect.js` by path
  can set it, and in practice that is the renderer: `runComponent()` in `renderer/owner.ts`
  and the root call in `render()`. The layer reads a boolean and imports nothing, which is the
  direction the dependency runs. It is the same seam `setOwnerPath()` is for the path line.
- **What "in a body" means: the synchronous call of the component function, under an owner.**
  Not an effect's body, first run or later: the boolean is cleared for the length of one, so a
  bare `effect()` there is the effect's child and ends with it, the same on every run (a flag
  left up for the first run, which is inside the component's call, would throw on the first and
  not on the second). Not a callback after the body returned, which no boolean is up for:
  `onMount()`, a key handler, a timer. A component called with no owner, which
  `runComponent()` simply calls, is not marked either: there is no tree for an effect to
  outlive, and `createEffect()` there makes an unowned one too.
- **`unowned()` and `runWithOwner()` both opt out**, because `runWithOwner()` calls `unowned()`:
  both are the caller saying whose the lifetime is. `runWithOwner()` does not make a bare
  `effect()` owned -- measured: it still runs after the owner is disposed -- so the guide says
  the effect is the caller's to end there too. So does every scope that goes through it, which means a
  bare `effect()` written directly inside a `provideContext()`, `Show` or `For` callback is not
  caught, and a component those scopes call re-marks the boolean. `runApp()` wraps the app's
  function in `provideContext()`, so it marks that call itself in `app.ts`. The check is a guard
  for the common mistake and not a proof. A cleanup that runs synchronously inside a body (a
  disposer called there) sees the boolean still set: contrived, and left.
- **`resource()` is refused only without an `effect` option.** `createResource()` passes
  `createEffect` and is the owned form; a resource that names its own effect has said whose it
  is. The check is at the top of `resource()` so the message names `resource()` and not the
  `effect()` it would have called.
- **The renderer's fallback is the unguarded function.** `createEffect()` with no root scope
  made its effect with the public `effect()`, which is the one thing in `src/` that called a
  bare `effect()` from a component body, by design. It calls `defaultScopeEffect()` now, the
  same function without the check. That was the audit's only finding: no other `effect()` or
  `resource()` call in `packages/*/src`, the registry, the examples, the demos or the website is
  reachable from a component body (the demos that call one are scripts). The audit left out
  `benchmarks/`, which is its own pnpm root, and CI found the one there: `tui.test.mjs` made the
  stress timer's slow effect inside `App`. It is made beside the state now, outside the body,
  because it is the machine's and must run after the write rather than in the frame, which a
  `createEffect()` does not -- measured, the frame-alone median went from a fraction of the
  effect to the whole 25 ms of it.
  Cost: one boolean read on a bare `effect()`, and a save, a clear and a restore of it around each
  effect run.

### A resource: an async value, built on the graph and not in it

`resource()` (`src/signals/resource.ts`) and the renderer's `createResource()`
(SIG-532) are a key, a load that runs from it, and the last thing the load said.
Nothing in `graph.ts` knows about them: the proposal's graph is synchronous on
purpose, switching to a native `Signal` is an import change, and a resource is
three `Computed`s over one `State` plus one effect, so it moves with whichever
graph is underneath. The decisions, each of which was a "to settle" on the ticket:

- **Two functions, not one.** `resource(() => key, (key, signal) => load)`, not
  `asyncComputed(async (signal) => ...)`. An async body tracks what it reads
  before its first `await` and nothing after, which is the trap `refuseAsync()`
  exists for on effects, and it fails the same way: a read after the `await`
  works until the day it changes and nothing re-runs. The key function is
  synchronous, so tracking is exactly what it reads, and the load is `untrack`ed
  so that a signal it happens to read cannot start another load. Refused rather
  than offered beside the other: two spellings of one primitive is how one of
  them comes to be the one people write.
- **A read before the first value is the initial value, never a throw.**
  `undefined`, or `{ initial }`, typed accordingly (`Resource<V | undefined>`
  without one). A "not ready" error a `<Loading>` boundary catches was the third
  option and is not built: it needs the boundary to mean anything, the examples
  get their value from `pending()` and the held value alone, and an error a
  reader has to know to catch is a worse default than a value it can ignore.
  `<Loading>` was written over `pending()` without a change here (SIG-793): see
  "The renderer" in `src/renderer/AGENTS.md`.
- **`get()` rethrows the last error and `error()` reads it without the throw.**
  The error is kept like a `Computed`'s, held until the next load settles rather
  than cleared when it starts -- a held error is the same rule as a held value --
  and `pending()` is what says one is running. A rejection with `undefined` is
  replaced by an `Error`, because `error() !== undefined` is how a caller asks.
  An effect that has to react to a failure reads `error()`, which notifies by
  `Object.is` -- two failures with one primitive reason are one change; one that reads
  `get()` in a tracked scope is being handed a throw, as it would be by a
  `Computed`.
- **`latest()` reads the held value and never throws, so a view can show the last
  good value with the error beside it** (SIG-796). `get()` rethrows while an
  error is held, and `error()` had no counterpart for the value, so a pane that
  wanted both -- the old listing, and a line saying the refresh failed -- could
  not have them. It is not a second way to read: it is the value `get()` returns
  when nothing is held against it, tracked through the same `Computed`, so it
  re-runs a reader exactly when the value changes and says nothing when a load
  fails -- a failure leaves the value alone, and `error()` is what notifies of
  that. Named for the value being the _latest answer_ rather than the current
  one, which is what a held value is while a load runs. Before the first answer
  it is `initial`, like `get()`. Without it the answer was to hold the value
  in a `State` beside the resource and write it from the load, which is the
  counter-and-flag bookkeeping the resource exists to remove. Pinned in
  `test/signals/resource.test.ts`, with a sabotage for each of "does not
  throw" and "tracks".
- **A superseded load never reports, and "superseded" is one fact.** Each run of
  the effect owns one `AbortController`, and the effect's cleanup aborts it, which
  runs before the next run and at disposal. A load that lands is the answer only
  if its controller was not aborted, so there is no counter, no token and no
  `disposed` flag: aborted is exactly superseded or disposed -- plus one more
  test, because the effect that aborts runs up to a frame after the key changed
  under the renderer: a load that lands in that gap is dropped if the key has
  moved on from the one it started with (`moved()`, which reads the key
  untracked), found in review. `pending()` is still `false` in that gap, since
  nothing has started the next load. It is dropped
  whether it resolved, rejected -- `AbortError` included -- or never looked at
  the signal. The signal fires on a load that has already finished too, when it
  is superseded or the owner goes; the loader may hold it past its own promise,
  as a response body read later does.
- **The effect is the caller's to choose, which is how it is owned.**
  `signals` sits below the owner tree and cannot import it, so `resource()` takes
  `{ effect }` and defaults to the module's `effect()`, and `createResource()` is
  that with `createEffect()`: the load starts in the app's own scope, under its
  scheduler and error handler, and the owner's disposal disposes it. A resource
  made with the default effect and no owner is the caller's to `dispose()`.
- **No `refetch()`, and the same key does not load again (SIG-794, 2026-12-05).**
  The key is a
  `Computed` read with `Object.is` (or `{ equals }`), so a key that recomputes to
  the same value starts nothing. To load again, make the key a new value: an
  object built per request, or a counter in the key. A method would be a second
  way to start a load that has to agree with the first about what is pending.
  Decided rather than only deferred: no caller needs one. The examples that reload
  already put a counter or a per-request object in the key (the git client's
  `revision`, the disk usage scan's `{ again }`), so the pattern is what the
  README's `resource()` section documents, with an example, and a `refetch()` waits
  for a caller it does not serve. Any
  `refetch()` has to abort the load in flight exactly as a key change does, so that
  "aborted means superseded or disposed" stays one fact.
- **A disposed resource is frozen, not reset.** It keeps its held value, its
  error and whatever `pending()` said, and starts nothing: the owner it belonged
  to is gone, and writing three signals on the way out is work for readers that
  are going too.
- **Not done:** the autocomplete race of SIG-529, which is a component's own
  `onSearch` rather than a resource's. The git client's diff loads were the other
  half, and SIG-791 did them: the loader runs inside its serialising `queue()`
  rather than beside it, handing the queue its `AbortSignal` so that an overtaken
  job is dropped before it starts. See "The git client" in `examples/AGENTS.md`.

The acceptance test is `examples/file-manager`: its `opening` token, its
`reading`/`again` loop and the `disposed` checks after every `await` in the reads
are gone. What is left of `disposed` there guards a toast and the change chain,
which are not reads. Pinned in `test/signals/resource.test.ts`.

### Coded diagnostics for developer errors (SIG-534)

A developer error is one raised for misusing sigil's own model, and it carries a
stable code, a link and a repair guide. This is where the signals and the
renderer started, because they are the two layers whose errors an app author
meets most and whose messages say least about where to look. The helper is
`diagnostic()` in `src/util/diagnostic.ts`, the table is `DIAGNOSTICS` in
`src/util/diagnostic-codes.ts`, the guide is `docs/errors.md`, and the root
`AGENTS.md` has the rule in three sentences. What follows is why each part is
what it is.

- **The error is the class the site threw, with a `code` on it.** A `TypeError`
  stays one, a `RangeError` stays one, and there is no new class: Node does it
  this way (`ERR_INVALID_ARG_TYPE` on a `TypeError`), and a class would be a
  second thing for `catch` and `instanceof` to ask. The code is `SIGIL_` plus
  upper snake case, which keeps it apart from `ENOENT` and `ERR_...` -- the
  handler treats an error as a system error only when it also has a string
  `syscall`, which none of these has -- and from a `UsageError`'s lower kebab
  case. `--json` reads `code` off a `CLIError` and nothing else, so a crash's
  code never reaches it.
- **The code and the guide line are in `err.message`, and nowhere that renders
  it.** An agent meets these in a vitest failure or a stack trace, where
  `renderError()` never runs. The layout is `[CODE] <the sentence the site
  already wrote>`, a newline, an `in <App> > <Item> > effect` line **when an owner
  is current** (SIG-902; see "The owner path on a coded diagnostic" in
  `src/renderer/AGENTS.md`), and `See node_modules/@ttylabs/sigil/docs/errors.md#code`
  with the code lower-cased. The sentence is kept whole so a message still says
  what it said, and existing tests that matched it still match. One link and
  not two, and a path into the installed package and not a URL: the site is
  not hosted, and agent material points at the version that raised the error
  (SIG-533). Nothing is stripped for a built app: `main()` prints a crash as one
  generic line (SIG-602), so its end user never sees the code. The default effect
  error handler follows that too, inside a `main()` call (SIG-905, below), so an
  effect outside `runApp()` that throws a coded error does not show it in a built
  app.
- **Code reads the `code`, never the sentence.** The one place that matched a
  message was `TreeListView()`, which rewords the graph's refusal of a write
  inside a `Computed` for its own caller and compared `err.message` to it; it
  reads `code === 'SIGIL_COMPUTED_WRITE'` now, which is what a prefixed message
  would have broken. The same goes for an app: switch on `err.code`.
- **A key of the table, not a string.** `diagnostic(Class, code, message,
  options?)` takes a `DiagnosticCode`, so a mistyped code fails the type check.
  The table maps each code to a **title**, a short sentence naming the mistake
  that `docs/errors.md` repeats at the top of the code's section, word for word;
  that is what keeps the table something a test can hold the guide to, where a
  list of bare codes could only be counted. It is a module of its own and the
  helper imports it as a type only, so no bundle contains a title: measured, the
  helper adds 355 B to `@ttylabs/sigil/signals` and the renderer entry, 169 B to
  `/element` (which reaches `refuseAsync()`), as of this change. If a titled
  table ever shows up in a `dist/` module, a value import has crept in.
- **A `CLIError` or a `UsageError` cannot be given one.** The helper's class
  parameter is constrained to errors whose `code` is `undefined`, and both of
  those have a `code` of their own, so `tsc` refuses the call; the test that says
  so is a `@ts-expect-error`, which is the only way to assert a type. A user
  error addressed to the person running the program gets no link into
  `node_modules`, which is the line SIG-602 drew.
- **What gets a code, and what does not.** Misuse of the model: an `async`
  effect, a write the graph refuses, a read of itself, a chain too deep, effects
  that never settle, `useApp()` outside an app, a theme at the wrong origin, a
  stylesheet in two roles, and an `App` property read when it does not exist.
  **Not** a function checking its own arguments: `runApp()`'s `quitKey` check
  stays a plain `TypeError`, as the PNG codec's and the trash's do, because
  "this argument is the wrong type" has no repair guide beyond the sentence
  that says it -- except the size `layoutTree()` and `measureSubtree()` are given, whose guide says what to round or leave out (`SIGIL_LAYOUT_SIZE`, in `src/layout/AGENTS.md`). Not `raise()`, which rethrows what a callback threw, or
  `resource()`'s `A load failed with no reason`, which is the app's loader
  rejecting with nothing. Not the engine's own `Maximum call stack size
  exceeded`, which `chainTooDeep()` replaces with a coded one.
- **`SIGIL_EFFECTS_UNSETTLED` is delivered, not thrown, and is coded anyway.**
  Its two sites build an error and hand it to the effect error handler, which is
  where a cycle between effects is reported. The rule is what the error is
  about, not how it travels.
- **A value an error echoes is still escaped where it is thrown** (SIG-412):
  `readTheme()` quotes the sheet's `origin` through `escapeControls()`, because
  a sheet from plain JS can carry any string. The owner path the ticket also
  asked for (`in <Root> > <PreviewPane> > effect`) is SIG-902 and is done: the
  names are escaped the same way, in the owner tree. The parser's schema errors
  are SIG-903; templates, elements, styles and components are SIG-904.
- **`test/diagnostics.test.ts` is the agreement.** Every code has a section in
  `docs/errors.md` that opens with its title and every section is a code; every
  code is raised somewhere in `src`, only ever as an argument of `diagnostic()`
  with a plain error class (which is also the check that no `CLIError` carries
  one) or as the right side of a `.code ===` comparison; each code is raised from its real site as the class the
  site always threw. A literal is matched by the table's own names, because
  `SIGIL_COLOR_SCHEME` and the other environment variables are `SIGIL_` strings
  too. The guide's headings are the code itself, so the anchor is the code in
  lower case under GitHub's slug and the website's, both of which keep `_`;
  `website/test/guides.test.ts` checks the website's half.
