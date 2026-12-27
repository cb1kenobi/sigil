# `packages/sigil/src/testing` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Testing helpers, and the faked TTY our own suite proves you need

We test ourselves exhaustively and shipped nothing for the person building on
us. The argument was never that `main()` is hard to call -- it is that this
suite is the evidence that getting it right is non-obvious, and every bit of
that knowledge was undiscoverable from outside this repository.
`src/testing/` is `@ttylabs/sigil/testing`: `runCommand()` over the real
`main()`, `runOnTerminal()` for the spawned child with faked `isTTY`,
`createTestTerminal()` plus `KEYS` for a prompt with no pty, and `Screen`.

- **A test runner's streams are pipes, which is the whole feature.** A vitest
  worker's stdout and stderr have no `isTTY` and no `columns`, so everything
  that asks about a destination gets the same answer -- not a terminal, no
  colour, the fallback width -- and that is the one case that cannot fail. **A
  suite can be entirely green and say nothing at all about what a user's
  terminal gets.** It is not hypothetical here: `report.ts`'s split between a
  laid-out form and a one-line form had every test pass while only the piped
  half had ever been looked at, and a regression in the other half shipped and
  was written down as verified. An app author will not derive that; they will
  write a test that passes at 80 columns with no colour and believe it.

- **It is a subpath of the runtime, and the measurement says that costs
  nothing.** A `@ttylabs/test` on its own version line was the alternative and
  is refused by the argument the registry already records: an app depends on
  `@ttylabs/sigil` at an exact version, so helpers that ship beside it always
  match the `main()` they run and the `Terminal` they fake, while a separate
  package could be a release ahead of the runtime under test -- which for
  `runCommand()` means running a `main()` that is **not the app's**. Two more
  reasons against, each one this file already records elsewhere: `packages/*` is
  the glob the workspace, turbo, vitest's `projects` and the coverage `include`
  all read, so a third package joins all four silently; and a second manifest is
  a second release gate for a thing whose whole job is to agree with the first.
  The first version of this said "three more" and listed two, which is the kind
  of count this file keeps finding stale.

  What a subpath costs is that it is permanent public surface on the package
  every app depends on at **run time**, so the question is the one the palette's
  packaging was decided on: the transitive static import byte weight of each
  entry's own graph, which is what an unbundled app actually loads. Measured
  before and after: the root entry went **7,553 B to 7,532 B** over the same six
  modules -- 21 B _less_, which is a shared chunk boundary moving and is noise --
  against a 20 kB ceiling. `testing.mjs` was **44,328 B over fourteen modules**
  when that was measured and is **48,740 B over fifteen** now, which is the
  figure `dist.test.ts` carries and the reason to re-measure rather than read
  either of them here. It is reached only by a file that imports it, which is a
  test file. The components entry moved 238,535 to 238,700 B for the same reason
  the root one did. So the cost to an app that answers `--version` is zero, and
  `should not load runOnTerminal to import the package` is what keeps it zero --
  with the presence half beside it, because a test that only asserts an absence
  passes forever the day the symbol is renamed.

- **Three of them are asserted through the published subpath as well as through
  `src/`, which is the half the runtime's own suite cannot check.** Everything in
  `packages/sigil/test/testing/` reaches these through vite, so it proves the
  source and says nothing about the `exports` map, the bundle, or whether
  `runCommand()` still reaches the `main()` that was bundled beside it.
  `packages/cli/test/testing-helpers.test.ts` imports by name, which is where a
  test that needs `dist/` belongs -- and it is the file the end-to-end claim is
  in anyway.

- **`runCommand()` is `main()`, and a reimplementation would be a second answer
  to what a parse means.** A helper that called `parse()` and then the command's
  `run()` would have to decide, again, that help outranks a missing required
  option, that `--version` is answered before the command runs, that a schema
  which declares commands and was given none prints help, and what a thrown
  value does to the exit code -- every one of which is a decision `main()` took
  and that this file carries the argument for. So the tests for it are mostly
  _that it is `main()`_: they would fail for a reimplementation and they pass for
  free over the real thing.

  What it adds is the three things `main()` writes to the process rather than
  returning, which is right for a bin script and useless to a test. Both
  `write`s, patched and put back in a `finally`. The **exit code**, read and then
  restored -- left alone, a test for a failing command sets the _test runner's_
  exit code and a green suite reports a crash, which is why `command.test.ts`
  has an `afterEach` asserting it for every test in the file. And the **parse state**, which
  `main()` does not return at all (SIG-1227): it resolves with a `RunResult`.

- **The state comes off the schema's own hooks, wrapped rather than replaced.**
  `main()` used to return `(await run()) ?? state`, which hid the state behind a
  command's value and answered `undefined` for an error before the command ran;
  it resolves with a `RunResult` now and the state is still only in the hooks. `afterParse`
  is where it is read, because that fires after `processArgs()` and
  `processOptions()` have written `state.argv` and before anything judges it --
  which is the window that hook exists for, and it means a _failing_ parse still
  reports the values it produced. What is kept is the state **object**, so a
  write made later is in what this reports. `beforeError` is the second wrap and
  it is what puts the error object on the result, which is worth having because
  a message is translated and `instanceof` is not.

  Wrapped is the composition this file documents for a hook that is one function
  rather than a list -- read what is there and call it first -- and a
  `beforeError` that returns a replacement still replaces, because its return
  value is passed straight back: a helper that reported the original would be
  reporting something the app under test never raised. On a **copy** of the
  schema, because a schema is an ordinary object an app exports once, so a
  mutation would leave the wrap behind for every later run in the process.

- **A throw is not swallowed, and `errorHandler: false` is why.** That setting
  means the caller handles it, so a helper that caught it would be a second
  answer to what the setting means. What it costs is the captured output on that
  one path, which is the honest trade: pass no `errorHandler: false` and read
  `err`, `code` and `error`.

- **The capture is taken off again, not assigned back** (SIG-542). `runCommand()`
  replaces `process.stdout.write` and `process.stderr.write` and restored them by
  assigning what it had read, which for a stream whose `write` comes from its
  prototype is the prototype's method -- written back as an **own** property. An
  own `write` is how `writeOut()` tells somebody's capture from the real stream,
  so after the first run `main()` wrote its help, its version and its JSON through
  the unchecked stream path for the rest of the process. It records whether the
  property was own and deletes it when it was not; a `write` the stream held
  itself is put back as one. See `test/testing/command.test.ts`.

- **Two at once is refused rather than queued, and SIG-963 weighed the queue
  and kept the throw.** `process.stdout.write` is process-wide, so two runs would
  each capture a share of the other's output, which is not a failure anybody would
  read as one. What a queue would buy, and what it would cost, was set out when
  the ticket asked:

  - **What `it.concurrent` users get from a queue is serial execution under a
    parallel-looking name.** vitest runs the cases of one file in one worker, and
    `runCommand()` patches that worker's streams, so a queue would run them one
    after another and the suite would be no faster for the keyword. A reader of
    the file is told otherwise. The throw is the one place that says so.
  - **A queued case waits behind a hung first call, and the wait is charged to
    the wrong test.** vitest's per-test timeout starts when the case starts, so
    the second case, which did nothing wrong, times out with `Test timed out`
    and no word of the first one's still holding the streams. The throw fails at once and says the streams are held, which is a
    message a person can act on. It fails a later case too when a hung one
    never released them, and the message says so. A queue would need its own
    deadline and its own message to do as well, which is a second timeout
    policy on top of vitest's.
  - **The other halves of the guard are not a reason either way.** Under vitest's default isolation files run in
    separate workers, each with its own streams and its own `running`, so
    nothing here crosses a file; with `isolate: false` a run that hangs in one
    file refuses the next file's. And `runOnTerminal()` spawns a process of
    its own, patches nothing and is what most of the repository's `it.concurrent`
    cases use (the rest spawn with `node:child_process`), so the advice `it.concurrent` users need is a different helper rather
    than a slower one. No wrapper beside `runCommand()` shares the guard.
  - **No caller wants it.** SIG-963 searched `examples/`, `demos/` and every
    package's tests: every `it.concurrent` there reaches a spawned child, and not
    one calls `runCommand()`. The rule is that a feature nothing needs is designed by guessing, so a
    queue is not built for a caller who has not turned up.

  The fix is one word in the test file, and the message now says which: await
  each call, and write `it()` rather than `it.concurrent()`. A queue is still the
  answer if a caller ever shows up whose cases really are independent and whose
  first call cannot hang, and it would be `runCommand()`'s to add, not a wrapper's.

- **`disableConsoleIntercept` is the day-one detail, and it is measured.**
  vitest replaces the `console` methods so it can attribute output to a test,
  and a command that writes with `console.log` then reaches the reporter instead
  of the capture. Measured on the scaffolded app with its command switched to
  `console.log`: with the option on, two tests pass; with vitest's default,
  `ran.out` is **empty** and the test fails on a command that works perfectly.
  `sigil new` writes the config, with the reason in it.

- **`runOnTerminal()` spawns the real program and fakes three fields, because a
  pty is a dependency taken for a boolean.** What a program reads about its
  destination is `isTTY`, `columns` and `rows` on a stream, so the child is the
  real program over real pipes with an `--import` preload defining those with
  `Object.defineProperty` -- an assignment rather than a definition is a write to
  a property a piped `process.stdout` never declared, and what that does is not a
  thing to depend on. A `data:` URL rather than a file, so there is no temporary
  path to clean up and nothing platform-specific about where it lives.

  SIG-288 measured what a real one would cost and deferred it to a package of
  its own, built when the terminal element needs it -- see
  [docs/history/a-pty-package-outside-the-zero-dependency-core.md](../../../../docs/history/a-pty-package-outside-the-zero-dependency-core.md).
  That package would not change this entry. This module ships inside the
  zero-dependency core, so it can never import one.

  Two traps come with it and both are the fixture's to close. **The environment
  decides the colour, not the stream**: a stream claiming to be a terminal with
  no `TERM` behind it still detects level 0, so a test asserting colour would be
  asserting the one thing that cannot happen -- and a CI runner sets `CI` and
  `GITHUB_ACTIONS`, either of which decides the level for a destination that
  claims to be a TTY, so the same test would assert a different colour on a
  laptop than on each of CI's nine combinations. Every variable the detection
  reads is cleared and `TERM` is set when a stream claims to be one. **Chunks
  split mid-character**: a `data` event is a `Buffer` of whatever arrived, so the
  buffers are concatenated and decoded once rather than per chunk, which is where
  a `U+FFFD` in an assertion comes from -- pinned by 40,000 astral clusters,
  which is well past any pipe buffer.

  The colour variables are cleared **case-insensitively**, which is a Windows
  spelling rather than belt-and-braces: `process.env` is case-insensitive there
  and a spread of it is an ordinary object, so a `Ci` the OS handed over survives
  `delete env.CI` and the run would be deciding from a variable it meant to
  clear, on one platform of the three. Over-clearing is the safe direction --
  nothing reads a lowercase `ci`, and `env` puts back anything a run needs.

- **It writes nothing to the child's stdin unless asked, and a prompt is still
  not what to spawn it for.** This entry said it writes nothing, ever, and gave
  the reason: a prompt needs keys delivered over time and the far end held open,
  and write-and-close reports the stream ended. The reason stands and the
  absolute does not -- `stdin: true` is the opt-in, and "Typing into a spawned
  program" below is what it is. `createTestTerminal()` is still the answer for a
  prompt, because it is in-process with no clock; the spawned handle is for a
  whole program.

- **`runOnTerminal()` never throws, so every refusal is a rejection.** It was an
  `async` function and is not one now (see "Typing into a spawned program"), but
  the rule stands: a function
  that returns a promise and _sometimes_ throws synchronously is one a caller has
  to guard twice, and `.catch()` is the guard they will write. Exactly one of
  `run` and `source` is refused where it is written, because two answers to "what
  is being run" have no right one to pick between and a silent preference is a
  run that ignored half of what it was handed. No `shell`, because a shell means
  quoting rules that differ per platform over arguments a test wrote as strings.

- **A prompt is drivable in-process, and that is what the `proc` stub is for.**
  `run()` rejects outright when either end is not a terminal -- which is what
  stops a build hanging on a question nobody can answer, and is also what makes a
  prompt untestable from a runner -- and what it reads _from_ a terminal is bytes
  on an `InputStream`. Both are satisfiable by objects. The one detail nobody
  guesses is that `createTerminal({ proc })` takes a stub rather than
  `process`: a terminal installs `exit` and signal handlers and an `EPIPE` guard
  per stream, and a suite builds a great many terminals -- which is how
  `live.test.ts` came to leave eleven listeners on the **real** `process.stderr`
  and trip node's leak warning over streams those tests never meant to touch.
  Pinned by building twelve and counting the process's own listeners.

- **`press(...chunks)` sends each argument as one read, which is the distinction
  a prompt acts on.** A terminal delivers a keystroke as its own read and a paste
  as one read holding many characters, so `press(KEYS.up, KEYS.enter)` is two
  keystrokes and `press('chris')` is one read of five characters -- one method
  rather than a `press` and a `type` that differ in a way nobody could guess
  from the names. `paste()` is genuinely different and is its own method: a
  newline inside a bracketed paste is content where a typed Enter submits.

- **The surface lost a `frame` and a `written`, and both were traps rather than
  conveniences.** The harness this grew out of has a `frame` meaning "the last
  row anything was drawn on", which is the whole of a one-line component -- a
  spinner, a progress bar -- and is a trap for anything taller: `ui.frame` on a
  three-row list answers its last row, which nobody would call a frame.
  `lines.at(-1)` is that, spelled so nobody misreads it. `written` was `output`
  split into the chunks it arrived in, and a byte claim reads the stream. Both
  came off while checking that the README's examples were literally true, which
  is the cheapest review there is: what it caught first was a snippet reading
  `ui.lines` _after_ an arrow key and printing the pointer on the row it had left.

- **A size is refused and a delay falls back, which is two rules because they are
  two kinds of value.** `src/testing/numbers.ts` has both and is not re-exported,
  because a second spelling of "is this a count" beside the runtime's own would be
  API nobody asked for. A width is the caller's whole statement about the screen,
  so silently using 80 hides the mistake -- and it is refused by **asking** rather
  than by comparing, since every comparison against `NaN` is false: a
  `Screen(NaN, 8)` builds no rows, places a cluster into an array that grows under
  it, and reports a column nothing is at. A fraction is refused rather than
  floored, which is the rule a fractional length already follows. A `timeout` is
  the other kind and takes the rule every timer option here already has: a value
  that is not a finite number at or above zero is not an instruction, and a
  **finite** one past 2^31-1 is clamped rather than thrown away, because node
  stores a delay as a signed 32-bit integer and reads anything larger as `1`. Both
  reachable from a test file, which is where somebody writes
  `columns: process.stdout.columns` -- `undefined` under a runner.

- **`KEYS` is a written-out union rather than a `Record<string, string>`.** The
  bytes are not guessable and getting one wrong is a test that presses nothing
  and passes -- an unrecognised CSI decodes to a key whose name is its own
  sequence, and a prompt types nothing for it. With a `Record`, `KEYS.pagedown`
  is `undefined` and pressing `undefined` is a read of the word; with the union
  it is a type error. Frozen, because it is exported and a caller that wrote to
  it would change what every test in the process presses. `ctrl()` is arithmetic
  rather than a table -- the sixteen a prompt reads are no more special than the
  ten it does not -- and it refuses anything that is not one ASCII letter,
  because there is no byte for Ctrl with a digit and answering something would be
  a key nothing can press. `shiftTab` is the one shifted key, and that is not an
  omission: the legacy encoding has no spelling for shift with a plain character.

  What pins the bytes is the **decoder**, over every entry rather than four of
  them: `decodeKeys()` of what `KEYS` sends has to be one key whose
  `formatKey()` is the name it is filed under. A pair of literals could agree
  while both were wrong about the bytes, which is the rule the sequence grammar
  already keeps -- and the expectation is derived from the entry's own name, so
  `shiftTab` is checked as `shift+tab` without a second table to go stale.
  All fifteen pass, which is worth knowing: the four that had literals were the
  four nobody would get wrong.

- **A throw out of a key handler leaves the test terminal's stdin working, and
  the test still sees it (SIG-619).** A router with no `onError` lets a throw
  escape its `data` listener, which unwinds through the `PassThrough`'s own
  `push()` and leaves the transform half-way through a chunk. That stream never
  recovers: every later write is buffered and no `data` is emitted again, Escape
  included -- so in a test it is indistinguishable from the app being stuck,
  which is what SIG-600 spent a review round on before finding it was the harness
  and not the menu. Under `runApp()` it is SIG-524's throw and ends the app, so
  only tests are affected.

  Two fixes were open. **Routers built over the fixture getting an `onError`** is
  refused because the fixture does not build the router -- a test calls
  `createInput({ terminal })` itself, so there is nothing to hand an option to --
  and because an `onError` that reports and carries on is a _second answer_ to what
  a throw means, where the router's own is that without one it escapes. **The stdin
  surviving the throw** is the one taken: `createTestTerminal()` catches a throw
  where the `data` listener is called, which leaves the stream whole, and
  `write()` hands it back once the write has finished. So nothing is swallowed and
  nothing moves: `press()` rejects with the handler's own error and a direct
  `stdin.write()` throws it, from the same call as before, and the next key is
  delivered. Only a `data` emitted _inside_ a `write()` is caught. A throw from
  anywhere else -- a lone Escape, which the router holds for `ESCAPE_TIMEOUT` and
  dispatches from a timer, a sequence's deadline, or a stream resumed with chunks
  queued -- has no call to hand the error back through, and `press()` does not
  reject for it. A **timer's** throw is the next entry's (SIG-631); a stream
  resumed with chunks queued is still an uncaught exception as it always was,
  with the stream whole afterwards. What the router drops after a throw is the router's own
  rule and is unchanged: the rest of that read (`press('ab')` with a handler that
  throws on `a` never dispatches `b`), and a second `data` listener added after
  the router never sees the chunk. A router **with** an
  `onError` never reaches any of this: the throw is the router's, handed on, and
  nothing escapes.

  A test that provokes a throwing callback therefore needs no `onError` to keep
  the session alive, and a `rejects.toThrow()` on the `press()` is the way to say
  that it threw. Pinned in `test/testing/throwing-handler.test.ts`; the sabotage
  is removing the `survivesAThrow()` call, which fails the first two tests there
  with the second key never seen.

- **A throw from one of the router's own timers reaches the test through
  `onTimerError()`, and with none registered it is uncaught as it always was
  (SIG-631).** SIG-619 covers a `data` emitted inside a `write()`. The router also
  acts from timers -- the hold on a lone Escape, a key sequence's deadline, and a
  paste that never ended, five places that arm one between them -- and a throw from one has no `write()` to come
  back through: `press()` resolved after its own `tick()`, long before a 50 ms
  hold fires, so it cannot reject for it.

  The two shapes the ticket named were a rejection of the `press()` that started
  the timer and a hook on the fixture, and the hook is the one taken because the
  rejection is not available: there is no promise left to reject, and making
  `press()` wait out `ESCAPE_TIMEOUT` would change what it costs every test to
  catch the few that throw. `ui.onTimerError(handler)` returns an `off`, and the
  router's `timed()` wrapper around those callbacks hands the throw to a
  function the fixture put on the stream under
  `Symbol.for('@ttylabs/sigil/input/timer-error')` -- a registry symbol, because
  the testing entry imports nothing of the router's and a shared constant would
  have made it. The router reads it **where the throw happens**, so a handler
  registered after `createInput()` is the one asked.

  **The hook exists on the stream only while a handler is registered, and that is
  the load-bearing half.** A router with no hook lets the throw go as before, so a
  test that never asked still fails on the uncaught exception rather than passing
  over an error nothing reported; the alternative, collecting errors into an
  array by default, would have turned a loud failure into a silent one for every
  existing test. A router **with** an `onError` never reaches the hook: the throw
  is the router's and goes there, which is the rule above. Nothing about an app
  moves -- under `runApp()` the stream carries no such property and a timer's
  throw is SIG-524's, as it was. A handler registered here that throws replaces the
  original error and the handlers after it are not called, which is the rule an
  `onError` that throws already follows; the router does not catch it again. A
  **new timer** in the router has to be armed through `timed()`, or its throw is
  uncaught whatever a test registered -- the five sites are each pinned.
  Only entries a timer starts are wrapped; a key,
  a paste or a resize still has its caller to go back through.

  Pinned in `test/testing/throwing-handler.test.ts`; the sabotage is making
  `timed()` ignore the hook, which fails the tests that name a timer, and
  unwrapping any one arm site fails its own.

- **A component's own timer reaches `onTimerError()` too, through the same
  `timed()`, when it calls a function the app supplied (SIG-642).** SIG-631 stopped
  at the router. A component arms timers of its own, and the ones that run app code
  were an uncaught exception in a test exactly as the router's were. The list was
  confirmed by reading every `setTimeout` and `setInterval` under `src/`, not by
  the grep the ticket started from, and it is **three components**:

  | Component                               | What the timer runs         | The app's callbacks in it                                                |
  | --------------------------------------- | --------------------------- | ------------------------------------------------------------------------ |
  | `toast.ts`, the timeout                 | `close('timeout')`          | `onClose`                                                                |
  | `clock.ts`, the redraw and the deadline | `bump()`, `arm()`, `finish` | `now`, read by `spent()` and `left()`                                    |
  | `decrypt.ts`, each step                 | `step()`                    | `now`, `random`, and `onDone` where `decryptReveal()` is called directly |

  **The seam is `timed(on, run)` in `src/util/timed.ts`, which is the function the
  router's own `timed()` now calls**, with `TIMER_ERROR` beside it for the fixture
  to set. A component has no router and so no `stdin` of its own, but every one of
  these takes `terminal`, and `terminal.stdin` is the stream `createTestTerminal()`
  put the hook on -- so each arms its timer with `timed(opts.terminal?.stdin, ...)`
  and a test hears the throw by building the component over `ui.terminal`. That is
  a **condition rather than a given**: the clock and the decrypt need a terminal to
  be live and so have one, but a toast does not -- `showToast(app.view, { message,
  onClose })`, which is how every example calls it, passes no `terminal`, and its
  throw was **not heard** until SIG-653. Measured, not read: `runApp()` over
  `ui.terminal`, a handler registered, a throwing `onClose`, and the handler heard
  nothing.

  **SIG-653 closed it without a new property on `Renderer`.** `render()` records
  the terminal's `stdin` on the root owner it builds (`hearTimersOn()` in
  `src/util/timed.ts`, under a `Symbol.for` key for the reason `TIMER_ERROR` is
  one), and `timed()` accepts an **owner** as well as a stream: it reads the hook
  from the first of the owner and its ancestors that has one, where it is
  _thrown_ rather than where it is armed, as it always did. `Renderer.owner` was
  already public, so the toast takes `host.owner` and `decryptReveal()` takes
  `getOwner()`, and neither is handed a terminal. `ToastHost` gained an optional
  `owner` -- a type naming what a renderer already has, so nothing a caller
  writes changes. A toast's own `terminal` still wins, then the renderer's, then
  the owner the call was made under, which is what a bare element host has.
  Refused: a `terminal` on `Renderer` (a public property for a test seam, and one
  more thing for every `Renderer` implementer to supply), and a context read with
  `useContext()` (a key handler, which is where a toast is raised from, has no
  owner to read it under). **The clock is left as it was**: it draws and ticks only
  where the terminal it was given is live, and the process's one is not under a
  test, so a clock with no `terminal` arms no redraw and has nothing to hear.

  `timed()` is a leaf, a module of its
  own rather than a line in `util/timer.ts`, so that the config entry, which reads
  that one for `MAX_TIMER_DELAY`, does not carry it. It is re-exported from
  `@ttylabs/sigil/renderer` beside `MAX_TIMER_DELAY` for the reason recorded under
  "Where each lives" in `src/components/AGENTS.md`: an ejected toast, clock or
  decrypt imports it from the subpath it already imports, and the copy loads
  nothing more. `DecryptRevealOptions` gained an optional `terminal` for it, which
  is `MountOptions`' own and is what the facade already spreads in.

  A throw that is heard stops that timer rather than re-arming it, as an uncaught
  one ends the process: a clock's or a decrypt's `done` does not settle after it,
  so a test that registered `onTimerError()` asserts on the error and does not
  `await` the promise.

  **A component given no terminal, outside a renderer on a test terminal, is an
  uncaught exception, as it was.** The
  default is the process's, whose stdin carries no hook, and that is the right
  answer for an app and for a test that never asked. The hook is read where the
  throw happens, so `onTimerError()` may be registered after the component is built.
  **A new component timer that calls an option is armed through `timed()`**, or its
  throw is uncaught whatever a test registered; the four arm sites (the toast's timeout, the clock's redraw and deadline, the decrypt's step) are each pinned in
  `test/testing/component-timer-throws.test.ts`, and unwrapping any one fails its own.

  **Left out, and why.** Each of these was read, not skipped:
  - `typewriter.ts`'s timer runs no app code. `pace` is the app's and is asked for
    every chunk up front, inside the effect body, which is where its throw is
    already reported (the comment above `held` says so); the timer only writes a
    signal and arms the next.
  - `tooltip.ts`'s timer calls `show()`, which builds a bubble from a string and
    appends it, and runs no callback of the app's. `area` and the bubble's `props`
    handlers run later, from a layout or an event, and a throw there has its own
    path. It **can** throw: `props` is validated when the bubble is first built,
    which with a `delay` is inside the timer, so `props: { href: 'a\x1b' }` is a
    `TypeError` from it. That is a value refused rather than app code running, and
    the same refusal a `delay` of `0` raises from the call that hovers, so a test
    meets it at the hover; it is recorded so the sentence above is not read as "this
    timer cannot throw".
  - `spinner.ts`'s and `tasks.ts`'s intervals write a frame signal, and `tasks.ts`'s
    `pause()` resolves a promise. There is no callback of the app's to throw.
  - Not components: the renderer's frame loop (a throw from a frame is SIG-524's and
    `runApp()`'s `onError`), the config watcher's debounce and probe, and the update
    check's worker timeout, each of which has an error path of its own.
  - **An effect is not a timer, and a throw from one is not uncaught in a test, unless
    the handler it goes to throws (SIG-654).** A component whose callback runs from an
    effect -- the clock's `format`, read by `clock.text` -- throws there, and that is
    the signals layer's reporting and not `onTimerError()`'s. Measured with a clock
    whose `format` answers until a later tick and then throws, advanced with fake
    timers over a test terminal. An effect's error is reported and never rethrown
    (`src/signals/AGENTS.md`), so a test hears it where it already could:
    - **`runApp()`**: its `onError`. With none, the app's own error report is drawn on
      the screen and the app stops. A throwing `onError` is caught there too.
    - **`render()`**: its `onError`. With none it is the default error handler, which
      writes `Error: ...` to the real stderr, sets `process.exitCode` to `1` and
      leaves the screen empty -- the other way round from `runApp()`. A throwing
      `onError` was raised out of the frame that ran the effect, which on a frame
      timer is an uncaught exception and was **not** `onTimerError()`'s -- measured
      by advancing fake timers over a `render()` whose `onError` throws, where the
      advance itself threw and `onTimerError()` heard nothing (SIG-660). It is
      the signals layer's default report now, below, and `onTimerError()` still
      hears nothing, which is asserted.
      A frame handler, a layout or an `onMount` callback that fails on a frame
      timer under a throwing `onError` was the same uncaught exception, measured
      the same way, and is written the same way since SIG-674 (`Error in frame:
      ...`, `Error in frame error handler: ...`, exit code `1`), pinned in
      `test/renderer/on-error-frame-timer.test.ts`; `frame()` called by the test
      itself still raises, since it has a caller.
    - **A bare effect**, flushed in a microtask: `setErrorHandler()`, or the
      `createEffects()` scope's own. With none it is `Error in effect: ...` on the
      real stderr and `process.exitCode` set to `1`, a line a test passes over -- so a
      test that provokes one registers a handler and asserts on it, and one that does
      not leaves the exit code on the worker.
    - **A handler that throws** -- `setErrorHandler()`'s, a scope's, or `render()`'s
      `onError` -- is not uncaught either, since SIG-660. It was the one exception
      here: `drain()` did not guard it, so it landed in the microtask as an uncaught
      exception, measured by SIG-654 and left unpinned. The effect scope now skips a
      handler that throws and writes the default report for both errors (`Error in
      effect: ...` for the effect's, `Error in effect error handler: ...` for the
      handler's), so a test that wants to hear a handler's bug reads the real stderr
      and the exit code, the same as for an effect with no handler. The decision and
      the reasons are under "An error handler that throws" in
      `src/signals/AGENTS.md`.

    Nothing was added to the test terminal: a second hook beside `onError` would be
    two answers to one question, and `onTimerError()` is for a throw with no call to
    come back through, which an effect's has. Pinned in
    `test/testing/effect-throws.test.ts`: each bullet's `onError` or handler and its
    default, and the throwing handler's under a bare effect and under `render()`'s
    frame timer; the unguarded drain fails the last two, and rethrowing from the
    default handler fails the rest through vitest's unhandled-error report.

- **A lone Escape is waited for by asking the router, not by sleeping past its
  timer (SIG-695).** The router holds an Escape for `ESCAPE_TIMEOUT` on a real
  `setTimeout`, and a test that slept `ESCAPE_TIMEOUT + 30` was asking a loaded
  runner to fire two timers in order within 30 ms: it did not on a Windows node 22
  job, and the screen was read before the Escape had been applied. The ticket named
  nine sleeps spelled `ESCAPE_TIMEOUT + 30`, and the sweep found the same wait
  spelled `80` and `100` in four more tests, three example fixtures and four
  demos, which a grep for the constant could not: all of them go through the
  helper now. A larger margin only moves where the machine has to be busy for it to
  fail. `pressEscape(term)` presses it
  and `settleKeys(term)` waits for the router to have no key it is still holding,
  and neither has a margin: they return when the router has decided and not
  before, however late that was.

  **The question is asked of the router itself, through a set on the stream.**
  `createTestTerminal()` puts a `Set` on its stdin under
  `Symbol.for('@ttylabs/sigil/input/held-keys')`, the way it puts `onTimerError()`'s
  hook there and for the reason that one is a registry symbol: the testing entry
  imports nothing of the router's. `createInput()` adds a probe to it where there is
  one, `() => held !== ''`, and takes it out in `stop()`; a router over a real
  stream finds nothing and does nothing, so no app carries a property or a branch
  for this beyond one read. Asked of `held` and not of the timer, because a held
  key waits on no timer while a query owns the wait, and "no key held" is the
  condition that is true then too. A terminal with no router, or one that has
  stopped, answers at once.

  **It waits on real timers, and says so rather than hanging.** It polls every
  millisecond with the `setTimeout` it was loaded with, ahead of any
  `useFakeTimers()`, and reads its deadline off the `performance.now()` bound at
  load: a fake `Date` stands still, so a deadline read off it never arrives, and
  an earlier version that counted 3000 one-millisecond turns was found by review
  to be 3.4 s on a Mac and potentially far more on Windows, where a 1 ms timer is
  not 1 ms. Under fake timers the hold never ends by itself, so after three
  seconds (`settleKeys(term, ms)` takes another, and a value that is not a
  positive number is the default, as `tick()` treats a count) it throws naming
  that, rather than the
  test's own timeout saying nothing. A test that fakes the clock advances it, as
  `group.test.ts` and `palette.test.ts` do; those were never the sleeping kind and
  are untouched. It ends on `tick()`, since the router decides synchronously but a
  prompt acts on a key through a promise chain.

  **What it replaced in the editor was a limit, and the limit is gone.**
  SIG-690's `pressEscape()` faked `setTimeout` for the length of the key, which
  discarded any timer the app armed inside the window and was due after it. The
  shared one fakes nothing, so a key that arms a toast or a debounce keeps it.

  Pinned in `test/testing/settle-keys.test.ts`, which makes the defect
  deterministic: every `ESCAPE_TIMEOUT` timer is armed six times late, a sleep of
  `ESCAPE_TIMEOUT + 30` returns with nothing seen, and `settleKeys()` returns with
  the Escape applied. The sabotage that was run, before the last sites were
  converted: `settleKeys()` returning at once, which failed 37 tests in the package
  (button, menu, menubar, dropdown, modal, both text controls, chart-live, the
  throwing-handler test and three of its own) and 32 across five examples, every
  converted site among them. A fake `stdin` of a test's own gets the same answer by
  carrying the set (`test/components/helpers.ts` does), and a stand-in with none
  returns at once, which is a wait that does nothing.

> Moved: _What the sabotage pass found over the helpers_, _What the first review round found, and what it got wrong_, _What the second half of the first round found: the screen model_, _What the second review round found, and it was almost all the tests_, _Reading the prose against the code, which is where the rest of it was_, _Two of the tests were weaker than their names, found by reading them_, _What re-reading the code found that neither the pass nor a reviewer did_ — see [docs/history/testing-helpers-and-the-faked-tty-our-own-suite-proves-you-n.md](../../../../docs/history/testing-helpers-and-the-faked-tty-our-own-suite-proves-you-n.md).

#### The screen model's wide-cluster defect is fixed, not documented

`test/canvas/screen.ts` moved to `src/testing/screen.ts`, and the limitation
this file recorded about it is **gone** rather than written into the public
docs. What it said was that the model advances one column per character, so a
picture over a row holding a wide cluster is not to be trusted -- and the
sentence under "The extraction, and what it was allowed to touch" in
`src/components` that said so has been corrected.

- **It was worse than one column per character: it was one per code unit.**
  `output[i]` indexes code units, so `日` took one column where a terminal gives
  it two, an astral cluster was written as two lone surrogates into two cells,
  and a combining mark took a cell of its own. Shipping that to an app author as
  "the model a frame is replayed against" is shipping a picture that is wrong
  about any row with one wide character in it -- which for a CLI with a Japanese
  locale is every row.

- **So it reads grapheme clusters, measured with `cellWidth()`, and a wide one
  leaves a `''` continuation.** The same convention `CellBuffer` and
  `fake-terminal.ts` already use, for `CellBuffer`'s own reason: without the
  marker there is no answer to "what is in column 40" for a row holding one wide
  character, and every read after it is a column out. `cellWidth()` rather than
  `graphemeWidth()` because the grid and the diff both take two as the most a
  cluster can occupy -- asking what a cluster _contains_ put `fake-terminal.ts` a
  column right of where the diff said the cursor was, which is a mistake already
  made once here. `cellAt()` is the accessor that makes a wide-cluster claim
  assertable at all, since a row read as a string says what the user sees and
  cannot say which column anything starts in.

- **Overwriting either half of a cluster takes the other with it**, which is
  `CellBuffer.#breakCluster()`'s rule one layer up and for the same reason: half
  a glyph is not a state a screen can be in, and a row that kept the survivor
  reads a column wider than itself. The erase paths go through the same repair,
  because writing a space over a continuation and erasing one are the same thing.
  A resize that truncates a row repairs too, since the continuation can be
  exactly what `pop()` took.

  Which turned up a second thing the first fix got wrong: the caret record has to
  go with the cluster it was marking, and the cell that goes is the **lead's** --
  one column left of the continuation being written over, which is a cell the
  write itself never touches. So `#put()` clears the record against every cell it
  changed, the repaired ones included, rather than against the ones it wrote.
  Found by a test, not by reading.

- **The one place it parts company with the grid is a wide cluster with one
  column left.** `CellBuffer` **refuses** it and lets a blank take the column,
  because a grid is a fixed rectangle an app owns; a terminal has a next row and
  wraps the cluster onto it, so that is what this does. The two models answer
  different questions and this one is about a screen. On a screen one column wide
  there is no row it fits on and it is dropped, which is the one answer that
  leaves no half glyph and does not loop looking for one.

- **The existing suite is the regression suite and it did not move.** Which is
  the check a refactor of a shared harness gets, and it is stated as a diff
  rather than as a count, because the counts grew while this was being written
  and a figure nobody can re-derive is the stale snapshot this file keeps finding:
  the whole change to the model's four existing readers -- `backend.test.ts`,
  `components/helpers.ts`, `renderer/mouse.test.ts` and `renderer/renderer.test.ts`
  -- is **four import lines**, and not one assertion in any of them moved.
  Checked with `git diff main...HEAD` over those four rather than inferred from a
  green suite.

  The model's own diff is a larger thing than that, and it grew in two steps: the
  cluster work plus `cellAt()`, an import path and a `' '` spelled as `BLANK`,
  and then the twelve the review round found -- `ESC[H`, `K` and `J`'s modes, the
  held partial sequence, four `lastInverse` cases, the resize cursor, the
  mode-change wrap, the saved-cursor clamp and the dimension guard. The sentence
  this replaces listed only the first step and was substantially false by the end
  of the branch. The text run is segmented up to the next control character rather
  than asking `graphemes()` for the whole remaining string per cluster, which is
  the same answer and is linear rather than quadratic in the length of a frame.

- **`ESC[H` was the one cursor move with no clamp, and it lost every frame after
  it.** Found by walking the hostile inputs rather than by a test: `A`, `B` and
  `C` all clamp, and this set the row to whatever the parameter said -- so
  `ESC[99999H` put the cursor on row 99998, every write after it landed on a row
  that does not exist and was dropped by `#put()`, and the cursor never came
  back. Silent, and every later frame lost. Pre-existing, and it ships now, which
  is what made it worth fixing rather than noting.

  Its **column** parameter was ignored with it: `ESC[5;10H` is row 5 column 10
  and was taken as row 5 column 0. Nothing in this library emits the
  two-parameter form -- the only `H` it writes is a bare `ESC[H` -- so that half
  is for a caller pointing the model at their own output, which is what shipping
  it means.

- **It throws on a sequence it does not model, and the docs say so.** That is
  how it says it has no answer rather than quietly getting a row wrong, and it
  is the same policy the `default` branch already had. Walking the inputs
  confirmed the rest: a tab, a `BEL` and a `NUL` each take no cell rather than
  reaching a row a test reads as a picture; a ZWJ family, a flag and an astral
  character are each one cluster at their real width; an erase that cuts into a
  cluster takes both halves; and a huge or absent parameter on `A`, `B` or `C`
  clamps. A lone surrogate does get a cell, which is the model being faithful to
  what was written rather than a defect -- a terminal draws something there too.

- **What it still does not model is styling, bar reverse video.** That is a
  limitation rather than a defect and is documented where a caller meets it --
  the Testing guide, since SIG-323: a claim about _colour_ belongs in a `runOnTerminal()` run, where a
  real styler writes real sequences a test can read. `lastInverse` is the one
  exception and stays the one exception, because a prompt's caret _is_ styling and
  the cell under it holds the same character either way. An erase still leaves the
  record in place, which is what it always did and is why the doc says a test
  asking whether a caret went away reads the bytes.

#### What is deliberately out, and one finding that is somebody else's ticket

- **No stdin writing in `runOnTerminal()`** was the position when this was
  written, and SIG-309 reversed it: see "Typing into a spawned program".
- **No rewrite of `output-forms.test.ts` onto the fixture.** It would be the
  strongest possible proof that the helper is sufficient for the hardest real
  case here, and it is the regression suite for the two output forms: a refactor
  that needed a test moved is a refactor that changed behaviour, and that one is
  nine hundred lines of exactly the claims nobody should risk weakening inside a
  ticket about helpers. `packages/cli/test/testing-helpers.test.ts` makes the
  narrower claim instead -- the shipped helper is enough to have caught the
  regression that shipped -- against the real binary over the real fixture.
- **No `runRender()` or any helper for `renderToString()`**, which takes its
  width and its colour level as arguments and is already testable from anywhere.
  A helper over a function that needs no helper is API for its own sake.
- **No assertion helpers.** `expect(ran.out).toContain(...)` is the runner's job,
  and a `expectOutput()` of ours would be a vocabulary to learn that works with
  one runner.
- **No demo under `demos/`.** Those are runnable examples of what an app _does_,
  spawned by `demos.test.ts` and read by somebody looking at a terminal; a
  testing helper has nothing to show there. What it has instead is the
  documentation, which is most of the value of the ticket -- the README section
  then, the Testing guide since SIG-323 -- and the scaffold, which puts a working
  one in front of every new app.

- **A root schema's `run` was never dispatched, so `sigil new --single`
  scaffolded an app that did nothing -- reported here and fixed in SIG-150.**
  Found while writing `command.test.ts`, whose first fixture put `run` on the
  schema the way the scaffold does. `main()` ran the command that **matched**
  and the root is never one, so `main({ schema: { name, args, run } })` parsed
  argv, wrote nothing, ran nothing and exited zero. Measured: the as-scaffolded
  single app answered `demo world` with **no output at all**, while the same app
  with the `run` moved into a hidden `default` command answered `hello world`.

  Deferring it was right and the avoidance it cost is the part worth keeping:
  the generated test covered the **multi** layout end to end and asserted
  `--help` for the single layout, which did work, with the measurement written
  down beside it rather than the broken path quietly skipped. What the deferral
  then bought is visible in the fix: `main()` dispatching a root `run` reads as
  a change to every app's semantics and is not one, because a `run` that never
  ran has no behaviour to preserve -- an argument nobody had made while this
  entry was the only place the defect was written down. The full rule is under
  "`main()` dispatches a `run` on the schema" in the root `AGENTS.md`, and the
  single layout's generated test now asserts the greeting the way the multi
  layout's does.

  Its `--help` is wrong in a second way that is **not** fixed and is not this:
  `Usage: demo [options] <command> [who]` names a `<command>` when the only
  commands are the two the framework adds, because the registry is never empty
  and the usage line reads the registry. Left alone deliberately -- it is a
  question about what help prints for an app with no commands of its own, which
  is help's to answer and not a dispatch rule.

### Typing into a spawned program, waiting for a frame, and the colour level (SIG-309)

The examples harness and the system monitor's tests hit the same three limits.
`runOnTerminal()` faked the child's output and never wrote to its stdin, so the
harness mounted each root in-process and the monitor's builder fell back to
`script(1)`; there was no way to wait for a frame, so tests slept 50ms and
polled a screen until it stopped changing; and `createTestTerminal({ colorLevel })`
did not reach `render()`, so the level was said twice. None of them needed a
dependency.

- **Stdin is a terminal the same way stdout is, by the same preload.** The
  child's `process.stdin` gets `isTTY: true`, a `setRawMode()` that accepts the
  call, returns the stream and records the mode on `isRaw`, and the far end is a
  pipe held open. `createInput()` asks `isTTY` and calls `setRawMode` optionally,
  which is all a real app does with stdin, so the whole of the
  `examples/` entries run unmodified: `main()`, the schema, `runApp()`, the
  capability queries going out unanswered. It is the same `defineProperty` module
  rather than a second mechanism, for the reason `streamsOf()` records for the
  other two.

- **It is `stdin: true`, an option of its own, and `tty: true` does not imply
  it.** Stdin has been `/dev/null` since this was written, and a program that
  reads it to the end gets end-of-file at once; on a pipe nobody closes it hangs.
  So the default must not move, and `tty` is about output (`FakeableStream` is
  still `stdout | stderr`). A test that wants both writes both. TERM is set for
  either, since a stream claiming to be a terminal with no `TERM` behind it
  detects level 0.

- **The handle is the promise.** `runOnTerminal()` returns a `Promise` carrying
  `press()`, `paste()`, `waitFor()`, `kill()`, and the child's `screen`,
  `viewport`, `lines` and `output`, because a full-screen program ends when it is
  told to, so the handle has to exist before the promise settles. `await
  runOnTerminal(...)` is what it was, and `.rejects` still works, since it is a
  real promise. It stopped being an `async` function to do this, which is the
  decision the "`runOnTerminal()` never throws" entry above protects the _reason_
  for: every refusal is still a rejection. A refusal is a rejected handle whose
  methods reject with the same error, rather than a handle with nothing on it or
  a synchronous throw. The names and the key vocabulary are
  `createTestTerminal()`'s -- `press(...chunks)`, `paste()`, `viewport`, `lines`,
  `output`, `KEYS`, `ctrl()`, `alt()` -- so one test reads the same in-process
  and spawned, and `checkChunks()` and `bracketed()` are shared so the
  refusals say the same thing.

- **Order is promised and read boundaries are not.** In-process, `press('a', 'b')`
  is two reads, because a `PassThrough` emits synchronously from `write()`. Over
  a pipe the kernel may hand the child two writes as one read, and does so more
  often than not for writes made back to back: measured, `press('a', KEYS.up,
  ctrl('c'))` reached a child as `a`, then `ESC [ A ETX` in one read. Nothing the
  router or a prompt does depends on it -- it joins a held tail with the next
  read and serialises a chunk's keys through one queue -- and `paste()` is the
  distinction that is observable. A test that asserts on read boundaries over a
  pipe is asserting on the kernel; the spawn tests join the bytes instead.

- **`press()` resolves when the bytes are on the pipe, not when the program drew
  what they caused, and that is `waitFor()`.** The program paints on its own
  clock and the only thing this process sees is bytes. `waitFor(text | RegExp)`
  looks at the viewport and at the main buffer of the **replayed screen** --
  never at the raw bytes, because a frame is a diff and the bytes of a repaint
  hold no text a reader could match. It rejects, with the screen in the message,
  if the program exits first or `timeout` (5s) passes, and clears its timer
  either way. Every check reads from the start of the text, so a `g` or `y`
  pattern can be reused and keeps its own `lastIndex` (SIG-1481), and a `y` one
  matches only at the very start of that text. The `ready` detector in `quiet-forms.test.ts` looked for a `?` in
  the bytes and was fired by `ESC [ ? 25 l`; reading the screen cannot be.

- **The live screen decodes as a stream and survives what it does not model.**
  A `StringDecoder` feeds the model, so a character split across two `data`
  events is not a `U+FFFD`, while `RanOnTerminal.out` is still concatenated and
  decoded once. The model throws on a sequence it has no answer for, and a throw
  in a `data` handler is an uncaught exception in the test runner; so it is
  caught, remembered, and rethrown from `viewport`, `lines`, `screen` and
  `waitFor()`, where the test is reading. `screen` is guarded too because a model
  that stopped listening during teardown leaves `alternate` and `cursorHidden`
  frozen at what they were, and a test asserting the screen was given back would
  be answered by it.

- **`Screen` models the questions a program asks, as nothing, and only those.**
  Before its first frame an app asks what the terminal is -- `ESC [ c`,
  `ESC [ > q`, `ESC [ ? 2026 $ p`, `ESC [ 14 t`, `ESC [ 6 n` -- and the model
  threw on the first, which for output replayed as it arrives was the first thing
  every full-screen app wrote. The CSI pattern reads the four markers and the
  intermediates now, so a sequence can be told from the plain final byte it
  shares, and `QUESTIONS` lists by marker, intermediates and final the ones known
  to change no cell: `> c`, `= c`, `> q`, `$ p`, `? $ p`, `SP q`, and the kitty
  keyboard `> u`, `< u`, `= u`, with the plain `c`, `t` and `n` in the switch.
  Everything else with a marker or an intermediate **throws**, as it did before
  any of this. The first version passed all of them -- `if (marker || intermediate)
  continue` -- and the reviewer's probe found what that swallowed: `$ z`
  (DECERA, erase a rectangle), `$ x` (DECFRA, fill one), `SP @` (SL, shift
  columns), `' }` (DECIC) and `! p` (DECSTR, a reset that shows the cursor), each
  a sequence that changes cells and each a screen that quietly disagreed with the
  terminal. `$ t` and `$ r` (DECRARA, DECCARA) were worse: their final byte is the
  window operation `t`, so a switch keyed on the final alone would have taken them
  for a question. The list is what sigil sends (`c`, `> c`, `> q`, `$ p`, `6 n`,
  `14 t`, `16 t`) plus what any program might and no cell moves for; a question
  that is missing from it is a loud failure naming the sequence, which is the
  right way round. The harness runs its entries with `detect` on, so the queries
  go out and nobody answers, which is the real case for a CI run with no terminal.

- **`Screen.mouse` is the state the terminal is in, and not a log of what was
  asked (SIG-616).** Three booleans -- `buttons` (`?1002`), `motion` (`?1003`)
  and `sgr` (`?1006`), the only mouse modes sigil writes -- read the way
  `alternate` and `cursorHidden` are: on at `h`, off at `l`, so an app that handed
  the mouse back reads all `false`. That is the property a test wants twice, once
  while the app runs (`waitFor()` the first frame, read it) and once after it
  quit, and it is why it is not a history: a history cannot say "handed back",
  which is the half of the claim an app that leaves the mouse on a user's shell
  breaks. It is read **while the app runs** because the enable is written before
  the first frame, which is what lets one `waitFor(/\S/)` be the whole
  synchronization. A mode list (`ESC[?1000;1002h`) is split, so a sequence that
  names several is read as each; anything but those three is ignored, as every
  private mode this model does not keep always was, and `1000` in particular is
  not modelled because nothing here writes it. `mouse` is a getter returning a
  fresh object, so a value held across a write does not follow the screen, and
  there is nothing to assign: the model's own writes are the only thing that
  moves it. Before this the example tests each copied a harness to read
  `ENABLE_MOUSE_*` off the child's bytes with `indexOf`, which asserted the
  sequence was written and said nothing about the state it left.

- **What it cannot give a program, and does not claim to.** No mode: nothing is
  cooked or raw, nothing echoes, Ctrl-C is a byte and not a signal. Raw mode is
  recorded on the **child's** `process.stdin.isRaw`, which the parent cannot read;
  a side channel back to the parent (a fourth fd) was refused for a mode that the
  screen model already shows the effect of -- an app that leaves the alternate
  screen and shows the cursor again has run its teardown, which is what restoring
  raw mode rides on. No `resize()`: a child learns its size from `stdout.columns`
  and a `SIGWINCH` that does not exist on Windows. The window size is the one
  `columns` and `rows` set for stdout; a terminal's input has no size to agree
  with.

- **`frame(app)` paints a frame now, and does not wait for one.** The clock is
  `FRAME_MS`, about 30 a second, so a key leaves the screen as it was until the
  next tick, and so does anything an `onMount` wrote. Three shapes were available
  and two refused:

  - `await term.frame()` on the test terminal. The terminal can only see bytes
    written, and a frame that finds nothing dirty writes none, so it would hang
    exactly when the answer is "nothing changed". It also has no way to know there
    is an app at all.
  - An awaitable that resolves on the _next_ frame the renderer paints. Same hang:
    a program with nothing dirty never schedules one.
  - **Forcing one**, through `Renderer.frame()`, whose own doc says "settles and
    paints a frame now, whatever the pacing says". That is deterministic and
    costs no wall clock, which is what removed `settled()` -- two frame periods of
    polling per mount -- from the harness. It takes the app (or the renderer
    `render()` returned), checks `running` first because `view` throws for an app
    that refused, and takes one `tick()` on either side: before, so a key's
    promise chain has run; after, so the effects the frame ran have.

  **A claim this ticket was opened on did not survive measurement:** that a key
  pressed before the first frame reaches no focused element, because the first row
  takes the focus in `onMount`, after the first frame. In-process, `onMount` runs
  synchronously at the end of `render()`, `hello`'s focus exists before any frame,
  and a key pressed straight after `runApp()` counts -- removing the leading
  `frame()` from the guide's test fails nothing. What lags is the screen, by a
  tick, and anything an `onMount` _wrote_ to a signal, which lands in the frame
  after the first paint (`frame.test.ts` pins that one). The old guide paragraph
  saying otherwise is rewritten.

  What it does not do is cover a handler with async work of its own, which is
  `await frame(app)` again: the monitor's `settle()` calls it four times, for a
  sampler that resolves, a state write and the frame it asks for. A spawned
  program paints on its own clock and is `waitFor()`.

  `frame.ts` imports `App` and `Renderer` as **types only**, so it adds nothing to
  `testing.mjs`'s static graph.

- **The colour level is the terminal's.** `Terminal` gained an optional
  `colorLevel`, `TerminalOptions` a matching one, and `render()` reads it between
  an explicit `colorLevel` option and `supportsColor()`: `refined ?? opts ??
  terminal ?? environment`. `runApp()` hands its options to `render()` so it
  inherits it. A test terminal sets it from its own `colorLevel`, **0 by default**,
  which is the `ansi` it already built -- so the level is said once, where it was
  said twice (the monitor's `mount()` passed it to both). An explicit option still
  wins, because a caller who names a level has decided, and the detect reply still
  refines it upward, since `refineColorLevel()` refuses to raise off 0 and nothing
  else changed.

  **A real terminal is unchanged**, and that is what the optional field is for:
  `createTerminal()` without a `colorLevel` leaves it `undefined` and the renderer
  asks the environment as it always did. A getter that detected from the
  terminal's own `env` and stream was the alternative and was refused, because it
  would change what a custom `createTerminal({ stdout })` answers for every app
  that builds one. `frame.test.ts` pins both halves, with `FORCE_COLOR` standing in
  for the environment. The cost, which is deliberate, is that a test terminal at
  its default now renders at level 0 where it used to take the worker's
  environment, which `FORCE_COLOR` in a CI runner could make anything: that is the
  nondeterminism this file records everywhere else. The components
  too, which the first version left: `opts.colorLevel ?? (opts.ansi ??
  defaultAnsi).level` was spelled out at 23 sites and beat the terminal's level
  with the environment's, so a prompt handed `terminal: ui.terminal` and no `ansi`
  -- the README's own `select()` example -- wrote colour on a level-0 test terminal
  under `FORCE_COLOR=3`. They all call `colorLevelOf()` in
  `components/color-level.ts` now: a named `colorLevel`, then a handed `ansi`, then
  the terminal's, then the environment's (`log`'s own stream detection, for the
  one caller that has one). A view builder whose options carry no `terminal`
  passes none, and is unchanged. `color-level.test.ts` imports the prompt after
  setting `FORCE_COLOR`, because the default styler reads its level once.

  **One caller depended on the old order, and said so in a comment**:
  `website/scripts/lib/home-scenes.mjs` drove prompts through
  `createTestTerminal()` under `FORCE_COLOR=1` on the claim that "a terminal handed
  to it is not asked". It is now, so the captured home screens lost their colour
  until the scenes built their terminals at `ansi.level` -- the level the process
  came to -- which is the same screens by the stated rule instead of by the
  accident. `colorLevelOf` is exported from `@ttylabs/sigil/components/color-level` (it was on the barrel until SIG-1266 kept that to what an app calls) because
  `sigil add` copies components out and a sibling file would not travel; the
  website's component list files it under helpers.

- **A failed test must not leave a child behind, and must not be told twice.**
  A test that fails at a `waitFor()`, or at an assertion before `await run`,
  never reaches the line that would end the child, and the child lives until the
  run's own timeout -- 30 seconds by default, 120 in `quiet-forms` -- while the
  base promise then rejects with nobody listening. The reviewer's probe: an
  unhandled rejection at 1.5s from a test that had failed at 0.2s. Three things
  follow, and none of them is a kill on the library's own initiative, which would
  end a program the caller meant to keep:
  - **The tests end their children.** The two migrated tests hold the spawned work
    in `try { ... } finally { run.kill() }`, which is safe after the exit. That is
    the rule for any test that can fail between starting a run and awaiting it,
    and it is in `runOnTerminal()`'s doc comment.
  - **A method that delivers the run's own failure takes the base promise off the
    hook, and no other rejection does.** `waitFor()`, `press()` and `paste()` mark
    the run handled only when the error they reject with _is_ the run's `failure`
    (the spawn error, or the kill for time), so that failure is reported once,
    through whichever API reached it first. The first version marked the run
    handled whenever any method rejected, and round 2 found what that hid: a test
    that expects a wait to fail, catches it, and walks away from a child that is
    killed for time later -- or a `press()` refused for want of `stdin: true` --
    had its run's real failure silenced for the whole run. A method's own refusal,
    or a wait that timed out, says nothing about the run, so a later failure is
    still reported. A refused handle is the exception that proves it: its method
    rejects with the base promise's own error, so it always marks it. `await run`
    still rejects, since marking a promise handled does not settle it differently.
    Marking after the base has already rejected is skipped, since it cannot help
    and only prints Node's "handled asynchronously" warning (the one sabotage
    that survives, because a warning is not something a test observes).
  - **The cause is told to a pending wait before the run rejects with it.** A
    `cwd` that is not there is `spawn ENOENT` as an event, and `waitFor()` said
    "the program exited before the screen showed", which names nothing that
    happened: nothing ever ran. A spawn error and a kill for time are recorded as
    the run's `failure`, handed to every pending wait before the base promise
    rejects, and returned to a later `press()` or `waitFor()` in preference to
    "already exited".

- **Sabotage: fifteen against the helpers, all caught, and two survivors in the
  harness that are said rather than hidden.** `frame()` not painting, and without
  its `running` check; `setRawMode` absent from the preload, `isTTY` absent on
  stdin, and `setRawMode` not recording; the `StringDecoder` replaced by per-chunk
  decoding; `waitFor()` reading the bytes instead of the screen, and its timer left
  uncleared; `tty` implying `stdin`; the model's error left to throw from the
  `data` handler; `Screen` throwing on a query again; `render()` ignoring the
  terminal's level, the terminal's beating an explicit option, and the test
  terminal not passing its level on; and `press()` not waiting for the write. Two
  of those were found by writing the sabotage rather than the test -- the
  screen-versus-bytes one and the timer one had no test until the pass asked.
  In the examples: `hello`'s trailing `frame()` removed fails, the harness's
  spawned `stdin: true` turned off fails, the monitor's `settle()` without its
  `frame()` fails 24 tests. **Survived:** the leading `frame()` in `hello`, which
  is why it is gone, and `mount()`'s call, which is kept for the first example
  whose mount draws something and is said so in `examples/AGENTS.md`.

  **Review round 1 added** the failure paths above, the explicit question list,
  the guarded `screen`, `colorLevelOf()`, and a spawned example test that waits on
  the app's own frame clock (`hello`'s Enter, then `waitFor('1 press')`) because
  `frame()` forces the frame and no in-process example test exercises the clock
  any more. Their sabotage pass is in the commit message.

### The Testing guide is the documentation, and it is run (SIG-323)

`packages/sigil/docs/testing.md` is where these helpers are documented, at
`/docs/testing` on the website, and it is a guide rather than a reference:
each helper with the problem it solves, and a recipe for a command's output
and exit code, an error, what a terminal changes, what is on the screen, a
prompt, and a full-screen app.

- **The README's `## Testing` section is a summary and a link.** Kept under its
  heading, so `#testing` and the table of contents still land, and cut to a
  list of the helpers because two full descriptions of one helper are two that
  can disagree. `should name every export in the Testing guide` in
  `packages/cli/test/testing-helpers.test.ts` moved with it: every export and
  every declared field has to be named in the **guide**, and only where its
  prose names it as an inline code span. A fenced example does not count,
  because the guide's own `sync` command calls `bar.tick()` -- the same hole the
  README version had with `tick`, `alt` and `ctrl`, and the reason the match is
  no longer a bare `includes()`.
- **Its examples are tests, so the replay runs them.** `guides.test.ts` writes
  each `// <path>` block and runs each `$ my-cli` line, as it does for Getting
  started, and a `$ npm test` line is now a step of its own: the app's own
  vitest, linked into the scaffold beside `@ttylabs/sigil`, over every file the
  guide has written by then. It has to exit `0`, and the summary lines the
  transcript shows have to be in its output in that order -- a summary carries a
  start time and a duration, so the transcript elides with `...` and the
  comparison cannot be the exact one a run gets. Getting started's `$ npm test`
  is checked by the same rule now, where it used to be on the skipped list. The
  worker's own `VITEST*` variables are taken out of the environment first, so
  the nested run is the app's suite rather than a confused worker of ours, and
  the website's capture script skips these steps, since there is no fixed
  output to capture. Sabotaged both ways: a test on the page asserting `7` for a
  sum of `6` fails the step and names `sum.test.ts > prints the total`, and a
  transcript claiming `16 passed (16)` fails it on the summary line.
- **The nested vitest names its reporter and runs with `NO_COLOR`.** vitest picks
  both from the environment: under a coding agent std-env's `isAgent` makes it
  `minimal` and plain, and anywhere else -- CI included -- it is `default` and
  coloured, because tinyrainbow colours unless `TERM` is `dumb` and never asks
  the stream. So the first push matched locally and found none of the summary
  lines on all nine CI jobs. `--reporter=default` and `NO_COLOR` make it one
  answer, checked in both environments, and both sabotages still fail in the
  CI-like one. The app's own tests are unaffected: `runOnTerminal()` clears
  `NO_COLOR` in its child, and a test terminal reads no environment.
- **A `$ npm run build` line is replayed too, and its summary line is the claim
  (SIG-1011).** SIG-994 made the build write `dist/extension.mjs` beside the
  executable and the page went on saying `dist/my-cli.mjs` alone, because the
  line sat on the skipped list and nothing ran it: a reviewer found it by reading.
  It is a step of its own, `build`, which runs `sigil build` from source over the
  app the guide has written by then -- what the scaffold's `build` script runs, with
  no `@ttylabs/cli` installed in the app, which the build does not need -- and has
  to exit `0` with the transcript's lines in its output, in order. The transcript
  elides the table of files with `...`, since it carries a size per file and moves
  with every change to the runtime, so what is compared is the line under it: how
  many commands were built and which files were written, which is the part that
  went stale. Whole lines, so a summary naming one file where the build wrote two
  fails. It is not a `run`, so the website's capture skips it and its transcripts
  are unchanged -- there is no fixed output to capture, and nothing on the site
  draws a build's colour. `SKIPPED` lost the line in both guides that show it
  (Getting started and Extensions), and `BUILDS` says how many each guide shows, as
  `NO_TESTS` does for tests, so a guide whose build stopped being replayed fails.
  What is still skipped is every other `$` line that is not the app's bin: `npx`,
  which needs a network, and the lines a guide names in `Guide.illustrations`.
  The replay's `NODE_PATH` is cleared, because pnpm's shims set it to their private
  hoist directory and whether the build can resolve `typescript` would then be the
  machine's answer; `environment()` drops it, measured by running the guide test
  with `NODE_PATH` pointing at `packages/cli/node_modules`.
  Sabotaged by putting the old line back, `4 commands into dist/my-cli.mjs`, which
  fails the step.
- **The replayed build type-checks, because the scaffold has the compiler (SIG-1029).**
  The first version ran the build over an app with no `typescript`, so it printed
  `Not type-checked` and went on, and the page's claim that the build type-checks the
  app was never held to anything. `prepare()` now links `typescript` and
  `@types/node` into the app's `node_modules`, as it does `vitest`, from where this
  package resolves them -- the workspace, so no network, and the versions the toolchain
  already holds. The build step asserts the output does not say `Not type-checked`, and
  `should type-check the app` writes a type error into `src/` and expects the build to
  exit `1` naming it, so a compiler that stopped being found fails twice. Sabotaged by
  deleting the `typescript` link: both build steps, the check step and that test fail.
- **`node dist/<bin>.mjs` and `npm run check` are replayed too (SIG-1030).** A `bin`
  step runs the bundle the build wrote, over the app as the build left it, and is
  compared whole -- the page's `--help` and `--version` are the one place a reader sees
  what the build changed. A `check` step is `sigil check`, compared whole, with the keys
  `Guide.checkWithout` names taken out of the app's `package.json` for that run alone
  and put back: Extensions shows what the check says about a manifest with no
  `description`, and the app `sigil new` writes has one, so that step runs over a
  variant of it rather than the scaffold. Both must exit `0` as well as print the page's
  text, since a warning is not a failure. A `bin` case picked out with `-t` runs the
  nearest earlier build first when `dist/` is not there. Neither is a `run`, so the website's capture
  skips both and its transcripts are unchanged. `BINS` and `CHECKS` say how many each
  guide shows, as `BUILDS` does. What stays skipped is `node dist/my-cli.mjs stub hi` in
  Extensions, in `Guide.illustrations`: its output names
  `/home/you/my-cli/extensions/stub`, the path on the reader's machine, and the app it
  describes is one the page shows and never builds.
- **A transcript's `...` is the only thing that hides a line (SIG-1030).** The
  comparison used to be a subsequence: the lines the page shows had to be in the output,
  in order, with anything between them, so a summary that moved, or a note printed after
  it, passed. `mismatch()` reads the transcript as blocks separated by `...`: each block
  has to be in the output as a run of whole lines, one after the other, and the blocks in
  the order shown. A transcript that does not open with `...` starts where the output
  does, and one that does not end with it ends where the output does -- so a build's
  summary has to be its **last** line, and a `Not type-checked` note after it fails. The
  end is not anchored for `$ npm test`, whose summary is followed by a start time and a
  duration that the pages leave out without a `...`; adding a trailing `...` to three
  guides to anchor one assertion would have shown a reader a line that says nothing.
  Unit-tested against the moved summary, the extra line between two, and the trailing
  note, and sabotaged by editing a guide's build line, `--version` and check summary,
  each of which fails its own step.
- **A guide imports a component from its own subpath.** SIG-330 made
  `@ttylabs/sigil/components/<file>` the recommended import, and `guides.test.ts`
  refuses a guide block that imports from the barrel, as the website already
  does for the component pages' examples.
- **`agent-friendly.md` is replayed, and needed four things the other guides did not
  (SIG-1393).** It is the guide a program is most likely to read. A trailing
  `< /dev/null` is dropped from a step's argv, since every step's stdin is already
  there. `Guide.exits` holds each run to the exit code the prose claims, which no
  transcript shows. `$ npx sigil reference --skill` is a `reference` step, run from
  source and compared whole (its summary opens with a blank line, so the page shows
  one). An `md` block with `title="<path>"` has to quote whole lines of the file that
  step wrote, each on its own rather than as one run, since the page picks rows of a
  table. The page was reordered rather than given a hidden fixture: its `schema`
  transcript is of `deploy`, so `deploy.ts` has to come before it, for a reader too.
  Its `sigil mcp` session is a `text` block and not a shell transcript, so
  `guides.test.ts` sends the calls to a real server over `examples/hello` and matches
  what the page shows under each, reading the pid as the page's. It waits for the
  status line and reads the screen rather than trusting `app_keys`' settle on a loaded
  machine, and it is skipped on Windows, where ConPTY says where the cursor was last.
  The `sh` blocks (`npm install`, `claude mcp add`) need a network or another
  program and print nothing.
- **It sits third in `GUIDE_SLUGS`, after Getting started and Building a
  full-screen app and before the parser reference.** Its recipes test both
  kinds of app those two build, and both end in a "Test it" section that points
  here, while the parser is a reference rather than a step in the reading
  order.
- **The full-screen recipe is written on SIG-309's helpers, which it had waited
  for.** The first version waited 50 ms for a frame and could only mount the
  component in-process, because `runOnTerminal()` had no TTY stdin. Now the
  in-process test paints with `frame(app)`, and a second test spawns the real
  `my-cli counter` with `stdin: true`, types into it and reads its screen with
  `waitFor()` -- which is the only one of the two that runs the command the
  user runs. The guide absorbed the README's SIG-309 text when the README
  section became a link: the `stdin` option, the handle, `frame()`, the
  terminal's `colorLevel`, and what a spawned run still cannot model.

### The suite removes every directory it makes

SIG-208. `file-picker.test.ts > should leave the root for its parent unless
confined` failed in four of eight full runs and passed every time on its own.
The flake was the symptom. The cause was the rest of the suite: tests in every
package made directories under `os.tmpdir()` and never removed them, and the
test that flaked was the one that read tmpdir itself. On the machine where it
failed, tmpdir held **520,146 entries**, 312,506 of them `sigil-yaml-` and
195,491 `sigil-xml-`. One run of the four projects left **811**: 510, 277, 4
and 20. macOS clears `$TMPDIR` only on reboot, so they piled up across every
pre-commit hook and every local run.

- **Each package has a `test/temp.ts` with `tempDir(prefix)`, and a
  `test/setup.ts` that removes what it made in an `afterAll`.** `setupFiles` in
  each package's `vitest.config.ts` runs that file before every test file, so
  the hook is registered on each file whether or not the file remembers to. A
  helper module that registered `afterAll` at its own top level would also
  work under vitest's default isolation. Under `isolate: false` it would be
  evaluated once per worker, so only the first file would get the hook. A setup
  file is re-run for every file either way.
- **Removal is per file, not per test.** `afterEach` would remove a directory a
  `beforeAll` made, or one made at module level like `runtimes-cache.test.ts`'s
  `box`, before the second test could use it. Per-test isolation already comes
  from each test getting a directory of its own from `mkdtemp`. Removing it
  between tests was never what kept two tests apart. A test whose directory is
  heavy and its own may still remove it as it finishes, with `removeTempDir()`
  in its `onTestFinished` -- not `afterEach`, which is the file's and would
  reach every other test's directory too. `new-tui.test.ts` does it for each app
  it scaffolds and builds (SIG-426): sixteen of them were half of what that
  file's `afterAll` had to remove, and that hook ran past 10 seconds on Windows
  with every test green.
- **A test that removes its own directory reaps its children first, the whole
  tree of each.** When a test times out, vitest aborts its `signal` and runs
  `onTestFinished` straight away, with the test's `await` still pending. So
  the removal has to wait for the children itself: `new-tui.test.ts` keeps each
  child's promise, which settles only on `close`, and its hook awaits them
  before it removes anything. Settling on `close` is the point, which is why
  `spawn()`'s own `signal` option is not used: it rejects at the abort, with
  the child still alive. And ending the child alone does not end what it
  started. A nested `vitest run` uses forked workers, and killing that vitest
  with SIGTERM or SIGKILL on macOS left its worker running under pid 1,
  measured with `ps`. On Windows, where killing a process kills only that
  process, the abort runs `taskkill /pid <pid> /T /F`, which walks the tree by
  parent pid. POSIX has no such call, so `endTree()` reads the tree from `ps`
  and walks it: each process found is sent SIGSTOP before the next look, so
  none can start another in between, and once a look finds nothing new every
  one of them gets SIGKILL. The SIGKILL is in a `finally`, so a look that
  fails still kills everything already stopped; a stopped process would hold
  its directory and never close. A look that fails -- `ps` missing, exiting
  non-zero, killed by its 5-second timeout, or listing nothing -- throws
  naming `ps` rather than reading as a tree with no descendants, which would
  kill the root alone and leave its workers in the directory. That error is
  what the child's promise rejects with, and the hook fails the test with it
  once the directory is removed. `ending a process tree` pins both halves with
  a real root and child, failing the first look and the second; taking the
  `finally` out leaves the root stopped, and taking the checks out leaves
  nothing thrown, and each fails it. Timing out all twelve variants at 250, 350, 450 and
  550 ms left no directory and no process in one, and from 350 ms up every
  abort was a nested vitest's. The first version, which passed the signal to
  `spawn()`, left an orphaned worker at 350 and at 400 ms. A child that never
  closes holds the hook until `REMOVAL_TIMEOUT`, which fails the test and
  leaves the directory to the `afterAll`.
- **The children stay in the suite's own process group, so a Ctrl-C reaches
  them.** Killing a group would be one call, and the second version did it: the
  child spawned `detached` and `process.kill(-pid)` on an abort. Review found
  what that cost. A terminal's Ctrl-C is SIGINT to its foreground group, and a
  detached child is in a session of its own, so the SIGINT never reached it.
  Nothing passed it on either. vitest's main process answers SIGINT by exiting
  a millisecond later without stopping anything it spawned (the logger's
  `addCleanupListeners()`). The `forks.js` workers install no handler at all.
  `@ttylabs/cli` runs its tests in `threads`, and a worker thread is sent no
  signal events: a `process.on('SIGINT')`, `SIGTERM`, `SIGHUP` or `exit` handler
  in a test file never ran when the main process was interrupted, so there is
  nowhere for a test to clean up from. Measured with a nested test that waits
  two minutes, by sending SIGINT to the whole run's group as a terminal does:
  with `detached`, ten processes (five nested vitests and their workers) were
  still running five seconds later, in the app directories. In the suite's
  group, none were. This is how the suite behaved before SIG-426, and a SIGTERM
  sent to the vitest process alone still leaves its children running, as it
  always has. Directories a Ctrl-C leaves behind are a separate thing: no
  `afterAll` runs after one, with or without this.
- **A directory removed early is checked again when the file ends.**
  `removeTempDir()` remembers what it removed, and `removeTempDirs()` fails the
  file over any of it that exists again, after removing it a second time. A
  cleanup that cannot see its own failure is a leak nobody hears about. Proved
  by sabotage: with the reaping taken out, the full `new-tui.test.ts` failed
  on four apps `written to after it was removed`, and nothing was left. It only
  sees a write that lands before the file ends; one after that is what `pnpm
  test:leaks` is for.
- **Removal is asynchronous and concurrent, with a budget of 60 seconds.**
  `REMOVAL_TIMEOUT` in `temp.ts`, given to the `afterAll` in each `setup.ts`.
  `rmSync` over every directory in turn put each one's retries end to end, and
  vitest counts a slow synchronous hook against its 10-second default as well,
  which is the timeout `new-tui.test.ts` hit on Windows after every test had
  passed: Defender scans what a test has just written, so removal there is
  slow. Run together, one directory waiting out its retries no longer holds up
  the rest. The budget is a bound on a hang and not on speed: a directory that
  cannot be removed is not a hang, because `rm` stops retrying and throws.
- **Each directory is tracked, and none of them are nested under a shared
  root.** A per-worker root removed in `afterAll` was the other proposal. It
  saves nothing, because a recursive `rmSync` of one root unlinks the same 510
  directories that 510 calls do. It would also change every path. A path one
  level deeper is a longer path, and two things here already depend on length:
  the file picker's question line, below, and Windows' 260-character limit
  under a `node_modules` tree a cli fixture builds. With `tempDir()` the
  directory is the same one `mkdtempSync()` made before, with the same prefix.
  The only change is that something removes it.
- **One copy per package, not one shared helper.** The packages are
  separate packages. `@ttylabs/cli`, `@ttylabs/mcp` and the config stores reach
  `@ttylabs/sigil` only through its `exports` map. `@ttylabs/sigil/testing` is
  published API for apps, and a helper that needs vitest's `afterAll` does not
  belong in a module that is runner-agnostic on purpose. A file outside every
  package would sit outside each package's `tsconfig` `include`. The file is
  about fifty lines, and the five copies (cli, the two config stores, mcp and sigil)
  are identical so they can be diffed.
  **The examples are not given one, and keep their own removal (SIG-1093).**
  Twenty-odd tests across ten examples write `rmSync(dir, { force: true,
  maxRetries: 5, recursive: true })` by hand, and `examples/disk-usage` and
  `examples/file-manager` each have a `tempDir()` of their own in `fixture.ts`.
  An example is a workspace member that is not published and has no
  `test/temp.ts` or `setup.ts`. Ten more copies of a fifty-line file, each with
  a `setupFiles` entry, costs more than the literal it would replace, and the
  shared alternative is the file outside every `include` that this entry
  refuses. So `examples/` was not edited. The two `fixture.ts` copies of
  `tempDir()` are the one place an example already has a helper, and are a
  follow-up.
- **A directory that cannot be removed fails the file.** `rm` gets
  `maxRetries: 5` for Windows, where a directory a child has just let go of can
  answer `EBUSY` or `EPERM` for a moment. After that the error is thrown. A
  cleanup that swallows its own failure is a leak nobody hears about, and that
  is the failure this exists to stop.
- **Not every `mkdtempSync` was converted.** The sites that already removed what
  they made, in a `finally` or an `afterEach`, were left alone. Only the leaking
  sites moved to `tempDir()`: the config stores' `helpers.ts` and three stray
  calls, `updates.test.ts`, `terminal/signals.test.ts`, and six cli files.
  Rewriting correct cleanup for consistency would be churn, and
  `pnpm test:leaks` is what holds the line from now on.
- **A directory holding an executable a test ran is not removed by the test
  (SIG-1086).** `update-check.test.ts` packaged a real binary into an `out`
  directory and removed it with `rmSync()` the moment `spawnSync()` returned.
  That call had no `maxRetries`, so it tried once, and on Windows a `.exe`
  that has only just exited is still open to whatever scans it: `EBUSY` on the
  file or `EPERM` on the directory, on about one run in several, and always on
  a test that had passed. The cause was not a worker outliving the binary, which
  was the first suspicion: a compiled binary checks in process
  (`checkInProcess()`), so `spawnSync()` returning is every process there is.
  The fix is to make those directories with `tempDir()` and say nothing more, so
  they go in the file's `afterAll` with the retries `remove()` gives `rm`, long
  after the scan, rather than to add a retry loop of the test's own. The cost is
  the binaries (about 100 MB each) living until the file ends rather than their
  own test. `removeTempDir()` was not used because it removes at once, and
  whether its five retries outlast the scan was not measured; deferring to the
  end of the file does not depend on it. The scan itself is an inference from
  the errors, not something observed. A test that runs a binary it built and
  cannot say that for its own retries should defer the same way.
- **A packaged binary a test runs is given a cache of its own, and is never run
  against a server that is real (SIG-1091).** `update-check.test.ts` ran two
  packaged binaries, `wrapped-declared` and `confirmed-declared`, whose
  `sigil.json` declared a GitHub checker for `acme/mycli`, and read nothing
  they printed: both only asserted what `sigil package` had said. Measured by
  running one with `DEBUG=sigil:*` and scratch `XDG_CACHE_HOME` and
  `UPDATE_CACHE_DIR`: **it did reach the network**. `Checking in process
  (github)...` and then a 404 from api.github.com, so every run of the suite
  asked GitHub about a repository that does not exist. **It did not write a
  cache**, and the reason is luck rather than design: a hand-called `check()`
  with no `cacheDir` has no cache file, and the automatic check, which does use
  `cache()`, is skipped before it starts because stderr is not a terminal.
  `HTTPS_PROXY` does not stop it either (measured: the request still went out), so
  there is no environment variable that keeps a binary off the network and the
  only thing that does is the address its checker names. The suite's fetch guard
  cannot help: it is in this process and the binary is another one.

  So the two cases no longer run the binary (`run: false`), and every case that
  does is run by `packageApp()`, which is the only call that spawns a packaged
  binary in that file and replaces the two `packaged()` helpers each `describe`
  carried. It gives the binary `XDG_CACHE_HOME` and `UPDATE_CACHE_DIR` in a
  directory of its own, and **refuses to run one whose `sigil.json` names a real
  server** -- a checker that is not `none` and whose address is not
  `https://127.0.0.1:1`, which is every `github` one, since `sigil.json` has no `apiURL`. A checker an entry
  declares in code names `apiURL: 'https://127.0.0.1:1'`, so the three cases
  that declare one would be refused a connection if a check ever started, and
  none does today: the automatic check is skipped without a terminal and the
  hand-called `check()` reads no schema checker. Sabotaged four ways: dropping
  `run: false` from the two cases throws from `packageApp()`; dropping
  `XDG_CACHE_HOME` from the environment fails `should point every cache a
  packaged run could use at a directory of its own` (which asks `cache()` where
  the binary would keep its file); dropping `env` from the spawn fails `should
  hand the binary the environment packagedEnv() made`; and a second
  `spawnSync()` of a binary fails `should run a packaged binary in one place
  only`, a read of the file's own source because a case that spawns for itself
  is exactly what this is guarding against. What is not covered: an entry that
  names a real server in code, which is a review's to see, and `auto-declared`,
  whose declaration is now a
  loopback `custom` one because any declaration does for what it asserts.

- **`package-command.test.ts` follows the same rule, and only for what ran
  (SIG-1092).** Its `out` and every scratch directory in it come from
  `tempDir()`, so no `afterEach` removes anything. A directory a test wrote and
  ran nothing in -- an app copy, a `sigil build` output, a stub `node` or `bun`
  script -- is left to the file's `afterAll`. The three tests that compile a
  binary of about 100 MB and never run it (`should leave only binaries`, the
  macOS-only mixed-set signing test, and `should count the same utility rules`)
  call `removeOutWhenDone()`, which is `removeTempDir()` in `onTestFinished`:
  the retries are the ones the file always had, and the wait the deferral exists
  for has nothing to wait for.
  The binaries left to the end of the file are the ones that **ran**: the Node
  SEA one in `the bundle it embeds` and one per runtime in `the binary`. That is
  three at about 100 MB, plus the two `a package after a build into its out`
  cases that were already deferred and are read, not run -- five, so about
  500 MB at the file's end. Deferring every `out` would have made it seven or
  eight on a machine with Bun, which is past the point of removing early
  instead. A CI runner has no Bun, so it holds three at most, and only on the Node 26
  jobs: node 22 and 24 cannot build a SEA, skip every compiling test, and hold
  none.
  Searched first: of the 60 most recent failed `Test` runs (23 November to 11
  December), 49 logs name `package-command.test.ts`, every time as passing, and
  the one `EBUSY` or `EPERM` a removal raised is the `sigil-upd-pkg-` one SIG-1086
  fixed. So this applies a rule before the race was seen here, and one green run
  cannot show it removes a risk that never appeared.
  A test that needs `out` **absent** -- the refusals, which assert
  `existsSync(out)` is false -- calls `removeTempDir(out)` at its start, which
  is the removal it always made, with the retries now in one place. A test must
  not remove `out` and make it again: `removeTempDirs()` fails the file over a
  directory that exists after it was removed, which is why `should leave a
  previous release alone` removes nothing and writes into the empty `out` it
  was given.
  The three early removals cannot reap a child first, as the entry above asks of
  `new-tui.test.ts`: `sigil()` runs in this process and its compiler is not a
  handle the test holds. A test that times out has its hook run while the
  package is still writing, so the file also fails with `was written to after
  it was removed` -- on a test that had already failed, and with the directory
  removed again rather than left.
- **A hand-written `maxRetries: 5` is a copy of `remove()`'s decision, and the
  ones in `packages/*/test/` are gone (SIG-1093).** `examples.test.ts`,
  `diff-lines-patch.test.ts` and `package-command.test.ts` wrote
  `rmSync(dir, { force: true, maxRetries: 5, recursive: true })`, so a change
  to how the suite removes a directory was a change in several places and a new
  test copied whichever one it found. Each directory is a `tempDir()` now.
  What was **not** moved: `bootstrap.test.ts`'s removal of a directory it makes
  with `mkdirSync()` inside the package -- there on purpose, since the test is
  about which files `tsc` reads under the package, so it cannot be under the OS
  temp directory and is not something `tempDir()` makes; and the roughly 160
  plain `rmSync()` calls with no `maxRetries`, which copy no decision and are
  the churn "Not every `mkdtempSync` was converted" says to leave. `cli.test.ts`
  was out of bounds for this change and holds none of the literal anyway.

Two leaks were not a missing cleanup, and they are the ones worth remembering.

- **`updates-auto.test.ts` removed its cache before the check had read it.**
  After a command that fails, `main()` does not wait for the update check,
  which is correct, because the notice is skipped. But `check()` awaits
  `compiledHost()` before it reads the cache, so `afterEach` removed the seeded
  cache first. The check then found nothing fresh, recreated the directory, and
  spawned a worker that fetched `mycli` from the **real npm registry** and
  wrote the answer into a directory nothing would remove again. That happened
  two times per run, from a file whose header says every case is offline. The
  file now wraps `check()` through `vi.mock` to remember each promise, and both
  `afterEach` hooks await them before removing anything. The wrapper changes
  nothing the check does.
- **A detached worker writing after the file has finished is safe.**
  `updates.test.ts`'s fire-and-forget case returns before its worker has
  written. The worker never creates the cache directory, which is the
  parent's job (`check()` makes it before spawning). So a write that lands
  after `afterAll` fails in the worker and leaves nothing behind. A write that
  lands before it is removed with the rest. `maxRetries` covers the moment in
  between, when a recursive `rmSync` can meet `ENOTEMPTY`.

**The file picker's fixture is one level below a directory the test owns.**
Left from the root goes to its parent and the picker reads and stats it. With
the fixture straight under tmpdir, the parent was tmpdir itself, so the test's
cost was the machine's tmpdir size: 549 ms of `until()`'s 2,000 against 520k
entries on an idle machine, and past the deadline under a full run's load. The
parent now holds `root/` and nothing else. The test asserts the listing is
exactly that, and that `readdir` was never handed `tmpdir()`. The same change
widened its screen to fit the fixture's path. The question line is the
directory being browsed, cut from the left when it does not fit, and a fixed
120 columns failed six tests outright once `TMPDIR` was a long path. That was
the second way the test depended on the machine, and nobody had seen it because
macOS's own tmpdir is short.

**`pnpm test:leaks` is the guard, and it is a script because a test cannot be
one.** A test that counted tmpdir before and after would count every other
process on the machine as well, and it would flake the moment two runs
overlapped. `scripts/temp-leaks.mjs` builds with the build half of the root
`test` script, then runs one project at a time with `TMPDIR`, `TEMP` and `TMP`
pointed at an empty directory of its own. That makes the count exact, and it
also reaches the children a test spawns, which an `afterEach` cannot see. It
prints what was left grouped by prefix, which names the test that made it, and
it exits 1. One project at a time, so that a leak is charged to the package that
made it. The measurements and the sabotage passes are in
[docs/history/the-suite-removes-every-directory-it-makes.md](../../../../docs/history/the-suite-removes-every-directory-it-makes.md).

**CI runs `pnpm test:leaks`, in a job of its own on Linux and Windows
(SIG-1164).** The script existed and no workflow ran it, so a leak was found
only by whoever ran it by hand -- SIG-1131 found one that way. The `leaks` job
in `.github/workflows/test.yml` runs it on `ubuntu-latest` and
`windows-latest`, on node 26, with `fail-fast: false`, and the job fails
because the script exits 1. It is not a step in the nine-job matrix: a leak is a
missing cleanup, which is missing on every node version, so nine runs would
answer one question nine times. The two platforms are the ones whose cleanup
differs -- Windows refuses to remove what something still has open -- and macOS
is left out, as the slowest of the hosted runners and one whose cleanup is
Linux's. It runs on GitHub's runners only, so nothing in it needs the
self-hosted rules the matrix job follows. `should run pnpm test:leaks in a job
that fails the workflow on a leak` in `packages/cli/test/cli.test.ts` holds
the job to that: the command, both platforms, and no `continue-on-error`.

- **The job is red for a failing test as well as a leak.** The script exits 1
  when a project leaks or its run fails, since a failed run's count cannot be
  trusted, and the log says which: `the run failed` against `N left behind`. So
  it is two more runs of the suite that a timing test can fail under load.
- **Cost, measured on the PR's own runs.** The job takes 8.3 to 10.2 minutes on
  Linux and 9.5 to 9.8 on Windows, against 8.8 to 9.8 and 11.0 to 11.1 for a
  matrix job on the same two platforms, and about 19 runner-minutes together on
  top of the matrix's roughly 83 (about 23%). It runs beside the matrix, and
  each of its two jobs is shorter than the slowest matrix job on the same
  platform, so the wall clock of a run does not move while runners are free.
  The suite runs once more because the script runs without coverage and one
  project at a time, which is what makes its count exact.
- **The first run found three leaks, and they were real.** All on Windows.
  `compile-cleanup.test.ts` and `completion-live-interrupt.test.ts` made a
  directory at module level in a file whose tests are all skipped there, and a
  file with no test to run runs none of its hooks either -- `setup.ts`'s
  `afterAll` included, and an `afterAll` of the file's own -- so nothing removed
  it. Reproduced on macOS with a file of one `describe.skip`: the directory
  stayed. Each now makes it only where something runs. The third is
  `trash.test.ts` calling `recycle()` in compile mode, which loads its library
  from a directory of its own under the temp directory and leaves it to the sweep
  an hour later, so every such call left one (four, in two tests). Those two tests
  now point `TEMP` and `TMP` at a directory of their own, which is also where the
  sweep test now makes the directories it plants, rather than the runner's.
- **The script read its own summary through a colour escape.** CI sets
  `FORCE_COLOR`, which wrapped `Tests` in an escape, so every project printed
  `(no summary)` and a run that passed nothing looked the same as one that passed
  everything. It runs vitest with colour off now.
- **Sabotaged on the PR:** a test that `mkdtempSync()`s a directory and never
  removes it failed the job on both platforms, naming
  `@ttylabs/mcp: 1 left behind` and the prefix (run 49729014866).

**A spawned tool's compile cache is the leak no test writes (SIG-422).**
`pnpm test:leaks @ttylabs/cli` reported one `node-compile-cache` left behind,
and no test in the repository makes one. The suite spawns package managers:
`cli.test.ts` runs `pnpm pack --dry-run` in each package, and `new-tui.test.ts`
runs `npm run dev` and `pnpm run dev` against a two-file fixture. The leak is
the package managers' own startup call, made by every one of those processes.
pnpm 12 (`bin/pnpm.mjs`) and npm 11 (`lib/cli.js`) both call
`module.enableCompileCache()` on startup, and with no directory that is
`join(os.tmpdir(), 'node-compile-cache')`. So any child that runs a modern node
CLI writes into the tmpdir. In an ordinary run that is the machine's shared
cache, which the outer `pnpm test` has already made. Under `test:leaks` it is a
new directory nobody removes. tsdown, rolldown and vite make the same call, and
`packages/sigil`'s two tests that run `pnpm build` when `dist/` is missing reach
tsdown through it.

- **The fix is `NODE_DISABLE_COMPILE_CACHE=1` in `test.env`, in the vitest
  config of each package whose tests spawn anything.** That is `sigil` and
  `cli`. The other three spawn nothing. It reaches every process a test spawns
  that inherits `process.env`, and the package managers' own call then returns
  `DISABLED`. A spawn site that builds its env from nothing has to add it
  itself. vitest makes the same choice for the v8 coverage provider, "in
  workers and any process they spawn". It sets the variable itself whenever
  coverage is on with a provider other than istanbul, after it merges the
  project's `env`. So a `pnpm coverage` run already had the cache off, and
  `pnpm test` and `pnpm test:leaks`, which run without coverage, are the runs
  that leaked.
- **Disabling was chosen over redirecting.** `NODE_COMPILE_CACHE=<a tempDir()>`
  would also keep the directory inside one the suite removes. But that variable
  turns the cache **on** for every node process that reads it, including the
  scaffolded app's own `node` and the built bins the suite spawns, which never
  asked for one. Disabling changes only the processes that opted in, and the
  cache changes only how fast they start. Measured on node 24.18: `pnpm pack
  --dry-run` went from 216 to 270 ms with a warm cache and with none, and
  `npm --version` from 51 to 54 ms, across the dozen or so such spawns in a
  run.
- **`compile-cache.test.ts` in each of the two packages is the regression
  test, and it reads the config rather than trusting a child.** The `leaks`
  job runs `test:leaks` now (SIG-1164), but this test is the one that names the
  config line, so it stays. CI's matrix runs `pnpm coverage`, where vitest disables the cache on
  its own, so a child reports `DISABLED` whether or not the config says so. The
  first version of the test only spawned a child, and review round 1 found it
  could not fail in CI. So the first case imports the package's own
  `vitest.config.ts` and asserts `test.env`. The second spawns a node that makes
  pnpm's call with its tmpdir pointed at a `tempDir()`, which proves the
  variable has the effect claimed. With the line removed from both configs,
  `pnpm test` fails both cases in each package, and `pnpm coverage` fails the
  config case and passes the spawned one. With it restored, both runs pass.

### A test that timed out says how long it really took (SIG-1204)

Vitest reports a test that times out as having taken its limit -- `Test timed
out in 10000ms`, a duration of 10,000 -- and stops waiting while the work goes
on. SIG-1167 set 90 s and 30 s budgets for Windows tests whose real length on a
stalled runner nobody knew, because no log held it: the only real numbers it
had were two cases whose work was a chain of synchronous spawns, which cannot be
stopped, so they ran to the end and vitest printed what they took (30.4 s and
31 s). `test/timeout-report.ts` is a setup file in every package's
`vitest.config.ts`, and every line it writes starts with `[timed-out test]`.

**Where to look in a CI log: the `Run tests` step of the `Test on ...` job,
searching for `[timed-out test]`.** The lines are written straight to file
descriptor 2, so they appear where the work happened and not after the
reporter's summary, and a run with no timeout has none of them.

- **What vitest 5.1.2 lets a setup file see, and what it does not.** A reporter
  (the main process) gets `onTestCaseResult` with a duration equal to the limit
  and an error, and nothing after: it never sees the body again. A setup file
  gets `beforeEach`, `afterEach`, `afterAll` and `aroundEach` in the worker, and
  in `afterEach` the test's `result.errors` holds the timeout. `aroundEach` is
  handed the test's context and runs its `beforeEach`, its body and its
  `afterEach`, which is how a later `spawn` is charged to that test (SIG-1210).
  When the limit fires, vitest aborts the test's `signal`, runs `onTestFinished`
  and `afterEach` **at once, with the body's promise still pending**, and goes
  on to the next test. The promise itself is not reachable: `test()` stores the
  handler inside `withTimeout(withCancel(withAwaitAsyncAssertions(withFixtures(handler))))`
  in a `WeakMap`, and `runner.runTask` and `onBeforeTryTask` are handed only that
  outer function. So a reporter cannot do this at all, and `aroundEach` still
  cannot see the body's promise: it is given a function that runs the body, not
  the promise the body returned.
- **The worker does not live long enough to see a stall end, which is the
  finding the rest follows from.** A thread is torn down when its file's last
  hook has run. A test with a 500 ms limit and a 1.5 s body, followed by one with
  a 200 ms limit, ended its file 0.7 s after it started: the body was never seen
  to end. So `afterAll` holds the file open while anything it stopped waiting
  for is unfinished: for as long as a child of what it stopped for is running,
  up to `WAIT` (60 s after the file's last test), and for `GRACE` (3 s) after
  the last one of those has exited, which is long enough for a chain of spawns
  to start its next and short enough that a body only waiting on a promise,
  which nothing here can see end, costs 3 s and not a minute. The children that
  keep it open are the ones a stopped test or hook started (SIG-1210). That
  costs a **failing** run, and a run with no timeout nothing, which is the only
  run it exists for. The hold is bounded by `WAIT`, and `afterAll`'s own
  timeout is `WAIT` plus ten seconds, so it can never be what fails a file. It is also why `afterAll` takes `({}, suite)`: vitest reads a suite
  hook's first parameter for the fixtures it names and refuses a rest element, a
  plain identifier, and every name nothing defines, so the empty pattern is the
  one that works and `no-empty-pattern` is switched off for that line.
- **Three things are seen, each for what it is.**
  1. **A child process**, by `ChildProcess.prototype.spawn`, which `spawn`,
     `exec`, `execFile` and `fork` all go through. Each is recorded with its
     start, and `exit` and `close` listeners end it; there is no `error`
     listener, because that is the one that changes behavior (node stops
     throwing for an unhandled one). When a test is stopped the children it had
     started are named with how long each had run. A child that was running then
     is named again when it exits, and so are the first three the body starts
     afterwards. The rest are not a line each. When the hold ends, one line
     says how many more exited after the stop and names the slowest three, the
     same bound as a synchronous line, and it stands alone rather than reading
     as the next clause of an exit line. A body that polls with a short-lived
     child would otherwise write one line per spawn for the whole of `WAIT`
     (SIG-1210). Which test started it is the store
     `aroundEach` entered, so a child started after the stop is still that
     test's. This is the
     number the Windows stalls are about: a `git`
     that sat for 40 s. A command is written by the program's name and cut at 120
     characters, and every control and format character in it or in a test's name
     is written as `\uXXXX`, so a line is one line and starts with the prefix.
  2. **The body's own end**, by an accessor on `task.promises`, which vitest reads
     once, right after a body returns, to wait for an assertion nobody awaited.
     That read is the one place a body's end can be seen after its timeout has
     failed it. A body that makes an assertion vitest tracks (`.resolves`,
     `.rejects`, `expect.poll`) reads the same property while it runs, and then
     writes it or pushes onto it, so a read is judged one microtask later
     (SIG-1211): such a body's reads are not taken for its end. The clock starts
     in this setup file's `beforeEach`, which runs before the test file's own,
     so a slow `beforeEach` of the file's is counted in a
     body's time though vitest's limit does not count it.
  3. **A synchronous body** needs no listener for its own end: it cannot be
     stopped, so vitest finds it overdue only when it returns, and the line says
     how long it took. `spawnSync`, `execFileSync` and `execSync` do not go
     through `ChildProcess.prototype.spawn`. Replacing those exports does not
     reach an `import` of them, and `execFileSync` does not call the exported
     `spawnSync`, so the wrapper is on `process.binding('spawn_sync').spawn`,
     which is the one function all three call. That binding is a deprecated
     internal (DEP0111). Checked on node 22.23.5, 24.18.0 and 26.14.0: under
     default flags one wrapper sees all three, and a `spawnSync` with
     `shell: true`, and prints no warning. `--pending-deprecation` prints the
     warning once per worker. `--permission` throws `ERR_ACCESS_DENIED` on the
     lookup. The lookup and the replacement sit in `try`/`catch` and the wrap
     is skipped unless `spawn` is a function, so a node that removes the
     binding, or a run that refuses it, leaves synchronous children unnamed
     and does not fail the file. A synchronous spawn blocks the worker, so the
     time is that wrapper's own clock. They are named on the line the body
     already gets, including one that awaited before or after the call: on
     "the body returned" when the whole body is synchronous, on "stopped" for
     ones that had already exited when the test was stopped, and on "the body
     finished" for ones it ran after the stop (SIG-1210). A retry's line names
     that attempt's children, because each attempt keeps its own list on the
     store rather than on the task (SIG-1210). A line names the slowest three
     and a count of the rest, the same bound as the children that have already
     exited. The line is also written for a body that was ended by its own `afterEach`.
- **A child is charged to the test that started it, across `await`s and after
  the test was stopped (SIG-1210).** `aroundEach` in the setup file runs that
  test's `beforeEach`, its body and its `afterEach` inside an `AsyncLocalStorage`.
  The store is the attempt, not the task: a retry reuses the task, and the
  abandoned attempt's continuation keeps the store it was entered with, so a
  child it starts afterwards stays on its record and the next attempt lists only
  its own. Vitest 5.1.2 invokes the hook that way, and a continuation of the
  body keeps the store after the hook has returned, which is when a timeout has
  already abandoned the promise: a `spawn` there still names the test, so a
  chain's next child is counted against it and `GRACE` only has to cover the
  gap before that spawn. The accessor on `task.promises` is redefined by each
  attempt, and a read or a write is applied to the attempt in the store. The
  attempt that installed the accessor is only the fallback, for a read in
  nobody's store. An earlier attempt's body, ending after the next one was
  stopped, therefore finishes its own record, and the later attempt keeps the
  children it starts afterwards (SIG-1210). Concurrent tests each enter their
  own store, so a timeout lists only that test's children. The hold waits for
  those, and for a timed-out suite hook's children. A suite hook runs outside
  the store. What it is charged is every child still running that no stopped
  test owns: one it started itself, and one a test that passed started, which
  an `afterAll` is there to wait for. A child of a test this file already
  stopped for stays with
  that test. A child some other test started does not keep the file open, unless
  a suite hook timed out, which is charged every such child. A passing run
  still prints nothing. Pinned by the chain, concurrent, hold, synchronous,
  mixed, retry, afterAll, many-sync, poll, leftover, retry-chain and assertions
  fixtures in `timeout-report.test.ts`.
- **What it does not see.** A body that **throws** after its limit is never seen
  to end, because nothing is read after a throw; it ends with "not seen to
  finish in N s", which is a floor, and so does a body that made a tracked
  assertion. Something that is neither a child process nor an `await` that
  returns -- a `fetch`, a file system call -- shows only as a body that ended or
  did not. A callback runs in the async context that created it, so a child it
  spawns is charged to that test. That is nobody when the callback was created
  in `beforeAll` or at module level, and when the test that created it has since
  finished: its `afterEach` has run and it was not stopped, or its body was seen
  to finish. A shared queue or pool a test creates and then times out on keeps
  that test's context, so a later test's work through it is charged to the
  stopped test, and that child can hold the file under the stopped test's name.
  That is the limit. A child charged to nobody does not hold the file, unless a
  suite hook timed out and was given it. Attribution used to be by start time,
  which charged a child to whichever test was running (SIG-1210). A hook
  (`beforeAll`, `beforeEach`) has no body to see, so it is reported with the
  children that were running for it, from the end of its file for a suite hook.
  An `afterAll` inside a `describe` that times out is reported too: this file's
  `afterAll` runs after that hook and names the children it was waiting on. A
  test file's own `afterEach`, or an `afterAll` at the top level of the file,
  that fails stops vitest running the rest, and this file's runs last, so a
  timeout in one of those is not reported. A test that passes on a `retry` says
  so once, for the attempt that timed out, and a test marked `fails` is left
  alone. A tracked assertion (`.resolves`, `.rejects`, `expect.poll`) reads
  `task.promises` exactly as vitest does when a body returns, and then writes
  the list when there was none or pushes onto it when there was, in the same
  synchronous run (SIG-1211). So a read is judged one microtask after it
  happens and not as it happens: a write, or a list whose length or last
  member has changed, says it was an assertion's, and only a read that nothing
  followed is the end of a body. Three lines that used to be wrong are right
  or a floor now, each with a fixture in `assertions.fixture.ts` that was
  shown to fail first. A body whose first tracked assertion came after its
  limit (the `expect` on the test context; the global one is handed no test
  once vitest has moved on, and tracks nothing) printed "the body finished"
  at the assertion, 0.6 s into a body that ended at 1.2 s, because the write
  that said so came after the line was written. A retry whose earlier attempt
  left a list on the task has a second attempt whose assertion only pushes,
  with no write to see, and printed "finished" at the assertion too. That is
  `task.promises` carried across attempts, and is not a read that lands on the
  wrong attempt, which the store has handled since SIG-1210 and
  `retrychain.fixture.ts` pins. And a file's own `afterEach` that asserts, after
  a synchronous body returned late, wrote the list and took back the correct
  reading, so the line said the body was still running; the first read now wins
  and a write no longer undoes it. What it still cannot tell is said as "not
  seen to finish", which is a floor: a splice by an earlier
  attempt's assertion settling in the microtask after a body's end is read as
  an assertion, and an `afterEach` that
  asserts while a stopped body is still running looks like the body's own
  assertion, so that body's end is not claimed. None changes a result. A line
  is written with `writeSync()`
  and tried again for a moment on `EAGAIN`, which a full non-blocking pipe
  answers; one that still fails is dropped, since a closed stderr is no reason
  to fail a test. Written to fd 2, a line can also land in the middle of
  vitest's live summary on a terminal, which is only ever seen locally. `isolate:
  false` would keep the first file's state for the next: no config sets it.
  An example has no vitest config of its own, and a directory project inherits
  nothing from the root, so the `examples/*` glob left an example's timeouts
  unreported. The root config now makes each example directory an inline project
  with `extends: false` -- the default `extends` re-loads the root config, and
  with `SIGIL_TEST_DURATIONS` set that puts the durations reporter on the
  example, which a directory project does not have -- and gives it this one
  setup file by its absolute path, because a setup path is resolved from the
  project root and an
  example's root is its own directory (SIG-1209). The report is the root run's.
  Every example's `test` script is `vitest run` with no config, and a vitest
  started in the example directory loads no setup file, so a timeout there
  prints only the limit. That was accepted: no example gains a config it does
  not otherwise need, and CI runs the root. An inline project does not consult
  a config file in the directory, which is what `resolveDirectoryConfig` did
  for the glob, so the static test fails when an example directory holds one of
  the twelve `vitest.config.*` or `vite.config.*` names vitest 5.1.2 searches
  for. The name and the root are the
  manifest's name and the example directory, which is what the glob resolved.
  `SIGIL_NO_TIMEOUT_REPORT` leaves the file off those projects, which is how the
  test compares a passing example with it and without it. Timing is measured on
  the worker's event loop, so a synchronous stretch in the same file delays an
  `exit` event and makes a child look as long as the stretch.
- **It changes nothing about a result and prints nothing on a passing run,
  and both are asserted.** `timeout-report.test.ts` runs a vitest of its own
  over `test/fixtures/timeout-report/`, whose limits are 300 ms (one hook has its own)
  and all but one of which stall on purpose, with the setup file and without it, and
  compares the two runs' results test by test; a run of a passing file asserts that no line was
  written. The same comparison is made for one example, `@ttylabs/example-hello`,
  through the root config, and a run of that example with its limit cut to 1 ms
  has to print the lines, which is what fails if the inline projects stop naming
  the setup file. The nested run's results and vite's cache go to a `tempDir()`,
  since both default to the working tree. It also drops `SIGIL_TEST_DURATIONS`.
  The stalled run passes no `--reporter`, so a variable that survived would add
  the durations reporter and write the file the outer CI run writes; the
  variable is set on the inherited environment first, naming a file in that
  directory, and the test requires the file to be absent. Cost on a passing
  run: per test, one accessor, one `WeakMap` entry and the store `aroundEach`
  enters; per spawn, two listeners. `AsyncLocalStorage` on node 22 is built on
  async hooks. 300 tests of 20,000 `await`s each took 165 ms without the store
  and 540 ms with it on 22.23.5, and 140 to 150 ms either way on 26.14.0; the
  `renderer`, `components` and `layout` suites together (8,048 tests, node 22)
  took 7.6 s without and 8.0 to 8.3 s with.
  Measured as three alternating runs with and without it, on a run of 2,629 tests (1.34, 1.02 and
  1.24 s without; 1.17, 1.05 and 1.00 s with) and on three spawning files (35.77,
  35.85 and 35.72 s without; 35.75, 35.90 and 35.60 s with); the difference is
  smaller than the spread.
- **A child's figure counts from when `spawn()` returned, so a test of it cannot
  ask for the child's length (SIG-1244).** `child.start` is read after
  `ChildProcess.prototype.spawn` has returned, which is after the child has begun:
  the child's own timer starts once node has booted in it, and the figure is short
  by however much longer than that boot the loaded parent took to reach its next
  line. On a loaded macOS runner that was long enough for a child told to run 1.2 s
  to be reported as running 1.1 s, twice on one day, against a floor of 1.2. The
  figure is printed to a tenth, so nothing finer is asked of it. Not reproduced
  locally: 30 children at once under 150 busy loops on 18 cores came out at 1195 to
  1272 ms for a 1200 ms child, so the cause is read from the code and not from a
  measurement of the runner, and the lag has no bound a test can name.

  So the check that matters does not name one. `afterall.fixture.ts` times its own
  child from the line after `spawn()` returns to an `exit` listener it prepends, which
  runs before the report's, and writes that to stderr; that interval is inside the
  report's whatever the load, and the test requires the report's figure to reach it
  to within the tenth. Its hook has a limit of 800 ms where the config's is 300 ms,
  and its child runs 1.5 s, so a figure counted from the stop is 0.8 s short of the
  fixture's own, which a tenth cannot hide and 300 ms nearly could. The other
  tests of an exit line take `atLeastRunning(ms)`, the child's length less 0.3 s,
  where they had the length itself with 50 ms and a boot to spare. Those are
  presence checks with a loose floor now, and the afterAll check is the one that
  catches a figure counted from the wrong place. Sabotaged: counting from the stop
  (`- watched.limit`) failed it alone, with `expected 0.7 to be greater than or equal
  to 1.432`. A real 150 ms stall before the report reads its clock left every test
  passing, and a 600 ms one failed four siblings and not this check, whose floor is
  the fixture's own interval and moves with the stall. (Adding 150 to the clock
  without stalling is not a lag, since the fixture's interval does not shrink with it.)

- **A decision to confirm: the hold.** Without it the worker is gone before most
  stalls end, and a stall that ends after the file has is the usual case.
  Dropping it leaves the line at "stopped at its limit" plus a floor. `WAIT` is
  `SIGIL_TIMEOUT_REPORT_WAIT` (milliseconds) for the test of this file, which
  gives its fixtures two seconds.

### Every test's duration is kept in CI, in a file and not in the log (SIG-1217)

The console reporter prints a case's time only when it is 300 ms or more, or when
its file failed. So for a fast case "the median" read off a job log is the median
of its **slow** runs, and every run under 300 ms is invisible -- which each of
SIG-1167, SIG-1206, SIG-1208 and SIG-1215 had to say beside its table, and each
wrote its own log parser to get as far as it did. Every `Test on ...` job now
keeps all of them.

**Where to look: the `test-durations-node<N>-<OS>-a<attempt>` artifact of a run,
kept 14 days, and `node scripts/test-durations.mjs` to read a range of them.**
`node scripts/test-durations.mjs --runs 40 --os Windows --node 22 --file
upgrade-options` downloads the artifacts with `gh`, keeps them under
`--dir`, and prints per case, per OS and node: how many samples there are of it (one a job, bar a name two cases share), its median,
its 99th percentile, its slowest and the run that slowest was in, and how many
times it failed. Its header says the rest of what a number is.

- **A reporter, switched on by an environment variable, in the root config.**
  `SIGIL_TEST_DURATIONS` names the file; the `Test` workflow sets it to
  `runner.temp/test-durations.json`, and the root `vitest.config.ts` adds
  `scripts/test-durations-reporter.mjs` to `reporters` only when it is set. The
  alternative was a flag on the `pnpm coverage` line, and it would have said the
  same thing in the workflow, but a person could not turn it on locally without
  copying a long command, and a flag in a workflow step is a thing a later edit to
  the step drops without anything failing. Either way `reporters` **replaces**
  vitest's list rather than extending it, and the list is not just `default`:
  vitest's own is `default` (`minimal` under an agent) plus `github-actions` on
  Actions, which is where the failure annotations come from. So the config spreads
  `configDefaults.reporters` and adds its own after, and a run without the variable
  has no `reporters` key at all and is exactly the run it was. Compared by hand, line
  for line (times removed), with the variable set and not, under an agent's
  environment and with `GITHUB_ACTIONS=true`: no difference. `test-durations.test.ts`
  asserts the list the root config gives in each case, and that a run of the
  fixtures prints the same with the file named and without it.
- **A small reporter of ours and not vitest's `json`.** Measured on the same 596
  tests: the built-in reporter wrote 178,759 bytes (18,809 gzipped) and this one
  54,011 (10,083 gzipped). The built-in keeps the failure messages, which the log
  has, an absolute path for every file, which differs by machine, and a start and
  an end time for every case. This one keeps the project and the path of a
  file once, and per case its describe path and name, a state, a duration to
  0.01 ms and its retries. It is `onTestRunEnd`, so it sees every module of every
  project and the run's reason, and it is one file of under a hundred lines with no
  dependency.
- **A failure to write never fails the run.** The reporter catches, says so on
  stderr and returns; the upload step has `if-no-files-found: ignore`, so a run
  killed before vitest ended is a job that has no artifact and not one that went
  red over it. The step runs `if: ${{ !cancelled() }}`, so a job whose tests
  failed uploads: that is the job worth reading.
- **The name carries the attempt.** A re-run of a job uploads into the same run and
  an artifact name cannot be used twice there, so `-a1`, `-a2`. The script treats a
  re-run as a job of its own, which is what it was.
- **What it costs, measured on CI.** **Size.** A job's artifact was 530,183 to 538,013 bytes
  (zipped) on all nine jobs of run 49339722726, about 4.8 MB for the run; the file is
  2,863,904 bytes (528,937 gzipped) for the 25,617 tests of a local full run. At 14
  days of retention and the runs this repository makes, that is a few hundred MB
  held at any time, which is the size to watch, and the reason the file is the small
  one: vitest's `json` would have been about 7.7 MB a job on the same count (300
  bytes a test against 90). **Time.** The `Keep test durations` step took 1 to 2 s on every
  job. The `Run tests` step took 305 to 802 s across them, inside what the same step
  took in each of the eight runs before it (Windows 22/24/26: 535-854, 572-935 and
  462-721 s; Linux 425-688, 434-666 and 425-636 s; macOS 309-841, 318-869 and 568-910
  s), so the job time the reporter adds is below what two runs of one job differ by
  on a shared runner and cannot be read off job times at all. What it does itself
  is in the file: `cost` is the milliseconds it spent reading the results, 10 ms for
  the 25,617 tests above. It is one pass over results vitest holds already, one
  `JSON.stringify` and one write, after the last test, so a run that is slow or hung
  is no slower for it.
- **What it does not keep.** Hooks (`beforeAll` and its kind) have no case to hang
  a time on and are in no file; a test file's time is kept, and it contains its
  hooks. A skipped or todo case is in the file with state `s` and no time, and the
  script leaves it out of every statistic. A case that timed out is a sample at its
  limit, because that is all vitest knows -- the line SIG-1204's setup file writes
  to the log is where its real length is. Only the `Test` workflow's matrix writes
  one: the website's tests and `sources.test.ts` run elsewhere and do not.
  `examples/*` projects are in it, since the run is the root one.
- **Tested.** `packages/cli/test/test-durations.test.ts` runs a vitest of its own
  over `test/fixtures/test-durations/` (a pass, a nested pass that waits 60 ms, a
  failure, a skip, a todo and a retry) and reads the file back, and runs the script
  with `--offline` over a directory it writes, 100 samples of one case among them,
  so that the median, the nearest-rank 99th percentile and the slowest are each a
  different number. Sabotaged: the percentile's rank, a state mapped wrong, and
  the config's list each fail one test.

- **A file is judged once, as it is read, and a bad one is left out whole (SIG-1440).** One
  `null` in `modules` used to end all of the tables with no name of the file. `faultIn()`
  in `test-durations.mjs` asks for what a table reads and every version of the reporter
  wrote: `platform` and `node` as text, `reason` as text where there is one, and per module
  `project`, `file`, a finite `ms` and `tests`, per case a name, a state and a finite `ms`.
  What came later (`notes`, `runner`, `runnerEnvironment`, a case's fifth element) is not
  asked for and is ignored where it is not what it should be. The file is named on stderr,
  escaped, with the first bad key, and the exit code stays 0, as for a file that is not
  JSON. A bad entry is not dropped by itself, because a job with some of its cases missing
  reads as a job that did not run them, and its count of excused checks as too low. A bad
  entry of `.jobs.json` is silent and names no runner, as an unreadable file is. **A new
  value a table reads is added to `faultIn()`**, unless its reader already takes anything.

#### The durations file keeps what a test said about itself (SIG-1305)

A case has a fifth element, a list of strings, **only when it has something to say**: the
reason a test gave to `ctx.skip(reason)` (vitest's `result.note`), and the strings in
`task.meta.notes` for a test that wants a note kept without skipping. Most cases have no
fifth element, so a file without one is the file it was and is no bigger. The format is
not bumped: `scripts/test-durations.mjs` reads the first three elements by position and
ignores what follows, and a reader that predates the element reads the new file
unchanged. `scripts/platform-skips.mjs` is the other reader, and counts a note that holds
the phrase "the platform delivered no event", and lists apart a note holding "the second watcher
heard nothing about a write that was published" -- what both are for is under "A check that
was excused is counted" and "A wait that succeeded while the second watcher heard nothing" in
`packages/sigil/src/config/AGENTS.md`.

- **The second reporter was the thing refused, and a second file with it.** The file
  already has every test's state and a skip's note is one more fact about the same
  test; a reporter of its own would be a second pass over the results with its own
  failure to write and its own upload. A case with a note is a handful a run.
- **Meta rather than an annotation.** A passing test that needs a fact kept
  (`demos.test.ts`, for a demo step the platform excused) uses `task.meta`, which
  vitest carries to the reporter in the main process. It is typed `TaskMeta`, an open
  interface, so a test casts it where it sets `notes`. Anything in `meta.notes` that
  is not a non-empty string is dropped, so a test cannot put anything but text in the file.
- **A note survives a retry.** A note set by a first attempt that failed stays on the row
  when the retry passes, so a count over retried tests errs towards too many. No project
  here sets `retry`, and a project that does should read the count with that in mind.
- **A file that keeps notes says so (SIG-1308).** The format is not bumped, but the
  document has a top-level `notes: true`, because a count read from the notes needs to
  tell a file from before them (no data) from one that excused nothing (0), and the cases
  cannot: a test with nothing to say has no fifth element in either. `hasCount()` in
  `scripts/platform-skips.mjs` reads it, and `test-durations.mjs --platform-silent` is
  its caller; see "The count over runs" in `packages/sigil/src/config/AGENTS.md`.
- **A file names its runner (SIG-1310).** `runner` is `RUNNER_NAME` and `runnerEnvironment` is
  `RUNNER_ENVIRONMENT` (`github-hosted` or `self-hosted`), top-level beside `notes`, each
  written only when the variable is a non-empty string -- a run on a person's machine has
  neither key, and an empty variable is not a name. The format is not bumped, under the rule
  the entry above already states: the reader takes `modules` and the first three elements of a
  case by position and ignores a key it does not know, so a file with two more keys is the
  file it was to every reader that predates them, and a reader that wants them asks for them
  and treats their absence as "an older file". Both are kept because a hosted job's
  `RUNNER_NAME` is a VM named for that one job (`GitHub Actions 1000058407`), which would make
  a row of every run; the environment is what says to read it as `github-hosted`. The workflow
  did not change: the variables are the runner's and a step's environment inherits them, which
  `platform-skips.mjs` already relied on for its own line, and `pnpm coverage` runs vitest
  directly and not through turbo, whose strict environment mode would have filtered them. The
  reporter runs in vitest's main process, which is where the environment is read. The reader's
  side is under "The count over runs" in `packages/sigil/src/config/AGENTS.md`.
- **`--notes` prints the notes themselves (SIG-1326).** The count in `--platform-silent` is
  one phrase's worth of them, and a note with its own phrase (the blind-canary one, SIG-1311)
  had to be read out of a downloaded artifact with a hand-written `jq`. `node
  scripts/test-durations.mjs --notes --runs 40 --os macOS` lists every note of the selected
  runs, one row each: run, OS, node, runner, the test (`file > name`) and the note with its
  whitespace folded to one line, newest run first. Decisions, each over what
  `--platform-silent` already does so that the two read alike:
  - **Everything an artifact holds is escaped before it reaches the terminal (SIG-1403)**, in
    all four tables and in every line on stderr. An artifact is written by whatever ran in its
    job, on any branch, so a platform, a runner, a test's name or a parse error that quotes the
    file could retitle the reader's window or draw over the table. Each cell goes through
    `printable()`, which folds whitespace and then calls `escapeControls()`, before it is
    shortened or measured, so `--width` and the columns count what is printed. The helper is
    imported from `packages/sigil/src/util/escape-controls.ts`, the source rather than
    `dist/`, so the script still needs no build. That holds while the module imports nothing
    with a `.js` specifier, which node's type stripping does not rewrite, and
    `test-durations.test.ts` runs the script, so it fails if that changes. `--json` is left as
    `JSON.stringify()` writes it, which escapes C0 and not C1 or a bidi control.
  - **Every note, not only the platform-silent ones.** A note is what the reporter keeps it as,
    a non-empty string; the reader filters nothing by phrase, which is the point of it, and
    `--test` or `--file` is how a reader narrows to one test. A job that left none has no
    row, and a file from before the notes simply has nothing to list.
  - **The runner is found the way `--platform-silent` finds it**: the file's own `runner`,
    then the run's `.jobs.json` (asked of `gh` once and kept, for a file that names none),
    then `?`. Both modes call one function for it, `runnerFor()`, and `gh api` is asked for
    the jobs under `--notes` exactly when it would be under `--platform-silent`.
  - **`--os` and `--node` as the other modes; `--file` and `--test` as the durations
    table**, matched case-insensitively against `project file` and the test's name.
    `--top`, `--sort` and `--files` mean nothing here and are not used (`--sort` is still checked), `--width` shortens the test column
    and `--json` prints the rows with the file, state and attempt as well.
  - **The summary line counts the filtered set.** `--os` and `--node` decide which jobs are
    in, and the line says that many jobs and as many notes as there are rows -- it is the
    count of the table under it. `--platform-silent`'s own line had said `artifacts.length`
    for its jobs, which is every file read whatever the filter said; it is the sum of the
    rows now, and a test pins both. `--file` and `--test` narrow the notes and not the jobs.
    The durations table's own line had said every file read (`artifacts.length`) too and was
    left alone here as being about cases; SIG-1328 made it the jobs `--os` and `--node` kept,
    from `collect()` the way `collectNotes()` returns `jobs`, so `--os macOS` over a run of nine jobs
    says 3 and not 9. A job `--file` or `--test` leave no row of still counts, as under
    `--notes`, and `--files` changes the rows and not the jobs.
  - **Newest run first is a sort and not the order the runs were named in**: an id grows
    with time, so `--notes` sorts on it and then on OS, node and attempt (node and attempt newest first, so a re-run precedes the first attempt), and
    keeps a job's own notes in the order its file has them. A run named by hand in any
    order comes out the same.
  - **It is a table of its own and is refused with `--platform-silent`.** Two tables in one
    run would be two summary lines over different sets, which is the confusion this ticket
    was filed over.
- **Tested** by two more cases in `test-durations.test.ts`'s fixtures (a skip with a
  reason and a pass with two notes), which assert the fifth element is there for those two
  and absent for a plain skip, and by `platform-skips.test.ts` for the reader.

**A website-only pull request skips the matrix, so each read of the site has a place
(SIG-1482).** `scripts/ci-scope.mjs` skips the package jobs for a change under `website/` alone,
and its hand-kept list was missing files that package tests read, so such a change could pass and
then fail on `main`. A test that reads named files has them in `PACKAGE_READS`; a test that reads
whatever is there (`git ls-files`, then every source, markdown file, tsconfig or test) runs in
the `check` job instead, because listing `website/src` would run nine jobs for most website
changes. `should know every test that can read the website` in `ci-scope.test.ts` is the
tripwire: it writes down, per file of the package and example tests, the string literals that name `website` or run
`git ls-files`, and a new one fails. It is not a proof. It does not see a walk from the
repository root that does neither, a path built from a literal already written down, or what a
program a test starts reads. The last is why the type-check hash test is in the `check` job by
name: `tsc --listFilesOnly` compiles any `.ts` the website's tsconfig includes, and one outside
the directories `website/turbo.json` hashes fails it.

### A Windows runner stalls once, about eleven minutes after it boots, and it is the Storage Service (SIG-1219)

Windows CI jobs now and then ran a stretch of tests at a fraction of their
speed, and timing budgets set in SIG-1167 and SIG-1215 were sized to an unknown
number of seconds of it. The one cause that was found and reproduced is a burst
by Windows' Storage Service, once per boot, which slows the OS disk that the
tests' temporary directories are on. It lasts 22 to 56 s, and the stalls in the
logs run longer than that and are not all explained by it (the second bullet).
All figures are as of 2026-12-14.

- **How often, and how long.** Read from 2,356 distinct Windows jobs logged
  between 2026-12-09 and 2026-12-14 (every `windows-latest` job of the logs held
  for SIG-1206 and SIG-1215), of which 1,019 started after 20:00 UTC on 12-10 and
  printed at least a hundred test files -- the set used, because the Bun-gated
  tests were skipped on node 22 and 24 before about 19:00 on 12-10 and the jobs
  before that looked slow, with the hour after left out to be safe. A stall is a window of at least 15 s in which the
  files running took on average more than three times their median for that node
  and day, over at least three files. By that definition **46 of 1,019 jobs
  (4.5%) had one**: median 19 s, 90th percentile 90 s, longest 316 s; of at least
  30 s, 10 jobs (1.0%) with a median of 89 s; those are 50 windows in the 46
  jobs. The `pnpm coverage` step is the
  only one that stalls: of 2,212 `pnpm install` steps one was slow, and
  `pnpm lint` and `pnpm type-check` did not.
- **Not what it looked like.** Node version (3.7%, 5.5%, 4.3% for 22, 24 and
  26), runner image (3.6% on 20261129, 4.6% on 20261207), day and time of day
  made no difference that a sample of this size can show, and a window is
  shared with another job's only as often as chance would put one there (4 of 50
  against 4 expected), so it is a property of one VM and not of the network or
  of GitHub's side. It starts a median **8.4 minutes after the job's log
  begins** (31 of 50 between 8 and 10 minutes, the other 19 between 3 and 11),
  which is about eleven after the VM boots for the burst below. **What the burst
  does not explain:** it lasts at most 56 s while a window reaches 316 s, and it
  was seen in most jobs of the probes (15 of 16, 9 of 12, 3 of 4 controls) while
  a stall was found in 4.5% of the logged ones, which fits a burst that costs
  something only when files that make small files and processes run through it,
  and says nothing about the long ones. The longer windows and the ones outside 8
  to 10 minutes are unattributed, and a stall in a job does not mean this burst. The CPU model changes the length of a whole job -- the test step
  ran in about 450 s on an EPYC 9V45 and about 700 s on a 7763 -- and has
  nothing to do with a stall.
- **It is not a freeze.** The windows are selective: files that make many small
  files and processes in `os.tmpdir()` (`path.test.ts`, `install.test.ts`,
  `config/write`, the completion installers, `command.test.ts`) ran over their
  median 3 to 9% of the time, and a file that is only CPU work (`app.test.ts`,
  `build-command`, `highlight`) essentially never did. Inside a window the
  non-victim files with at least 2 s of work ran at a median of 0.96 times their
  usual duration against 4.14 for the victims. A heartbeat on a 50 ms timer saw
  no gap over 250 ms in any probe job, so the VM was not paused.
- **Where it is: the OS disk.** `%TEMP%` is on `C:`, which is a network
  attached premium disk, while the workspace and `RUNNER_TEMP` are on `D:`, a
  local NVMe. A probe timed a small-file round trip (create a directory, three
  writes, a rename, a read of the directory, remove it) every second on each:
  `C:` mean 5.6 to 16 ms with outliers up to 1.4 s, `D:` mean 0.9 to 1.8 ms with
  almost none over 100 ms. In the 16 jobs that had a burst, a ten-second tick of
  the probe that overlapped it averaged 26.6 ms on `C:` against 7.9 ms
  outside it and 1.2 ms on `D:` both times. Repeated passes over the 14 files
  that stall most gave **49 slow runs of 2,100 (23.3 per 1,000) with `TEMP` on
  `C:` and 4 of 3,122 (1.3 per 1,000) with `TEMP` on `D:`**.
- **What runs: `svchost` hosting `StorSvc`.** `typeperf` showed one `svchost` at
  65 to 145% of a core for 22 to 56 s with the disk at 20 to 47 MB/s and 10 to
  20 ms latency, in 15 of 16 jobs; a sampler that lists the hosted services of
  any process over 40% CPU named it, in 9 of 12 jobs of the next probe. Slow
  file runs during one: **140 of 588 (24%), against 53 of 15,330 (0.35%) outside
  any burst**, 24 jobs. It begins 10.8 to 11.3 minutes after the VM boots in
  every job that had one.
- **Stopping it removes it, and tasks of those names are not what starts it.**
  In 12 jobs, four each: with `Stop-Service StorSvc -Force` and `sc.exe config
  StorSvc start= disabled` at the start, **no burst in 4 of 4 and 11 slow runs of
  3,038 (3.6 per 1,000)**; control, a burst in 3 of 4 and 42 of 3,080 (13.6 per
  1,000); with every scheduled task whose path or name matched
  `Defrag|Storage|DiskCleanup|DiskFootprint|Maintenance|Retrim|Idle` disabled, a burst in 4 of 4 and 50 of
  2,688 (18.6 per 1,000). What started the burst was not found: Task Scheduler's
  log did not name a task, and the Volume Shadow Copy service started at the same
  moment in the one job that was looked at. The 11 slow runs left coincided with
  `TiWorker` and `taskhostw` activity in one job, which is the same shape from a
  different service and not measured further.
- **Not the cause: Defender.** The image has real-time protection off, tamper
  protection off and `C:\` and `D:\` excluded, in the jobs of every probe (the
  control arms and the others), with nothing to turn off.
- **What `test.yml` does about it.** A Windows-only step, on GitHub's runners
  and straight after checkout, disables and then stops `StorSvc`; it fails the job
  if it cannot, so that an image that stops allowing it is seen rather than
  skipped. The alternative, setting `TEMP` and `TMP` on `D:`, took the
  slow runs from 23.3 to 1.3 per 1,000 without touching a service (against 3.6 for
  the service stop, from a different probe, and it would also have sidestepped
  the `TiWorker` residue), and was left out because it moves what every test exercises from the disk a user's
  machine has to one it does not. A **decision to confirm** is whether to keep
  the service step, since it is a change to the runner's own configuration
  and it was measured on victim files over eleven minutes, not on a full suite
  over a week.
- **What it means for the budgets.** A test on a Windows runner can lose
  22 to 56 s to the burst, 7 to 10 minutes into a job, and a stall longer than
  that to something else, and `dependencies.test.ts`, the
  process-tree tests and anything that spawns a PowerShell are the likeliest to
  be there. A budget of under a minute is below a stall, which is what
  SIG-1198's failed attempt looked like (a timeout at 10.2 minutes into the job
  beside two detected windows, though a second at 13.4 minutes was not
  explained). SIG-1212 and SIG-1213 were not shown to be this: their
  timing fits, and no probe reproduced those symptoms. SIG-1162 was not this either, and was
  explained: it is a PowerShell started detached, which ends at once (the entry on it in
  `packages/sigil/src/extensions/install/AGENTS.md`).
  The four slow first reads of the process listing that SIG-1127 and SIG-1213 recorded (17.2 s, past 20 s and
  two of 40 s) were 9.5 to 12.9 minutes into their jobs, beside files that ran at 1.5 to 31 times their
  usual duration in the same minutes, one of the four on node 24; two start inside the 3 to 11
  minutes this entry found, and two are later and unattributed. The tests read the table with Bun now
  (SIG-1166), which does not ask WMI, and "The listing is read with Bun on Windows" in
  `packages/sigil/src/extensions/install/AGENTS.md` has the figures.
- **The two files that failed on a spawn are given the budget a `git` test is
  (SIG-1235).** `spawn.test.ts` (`runOnTerminal()`) and the `closed-pipe.test.ts` of
  `@ttylabs/cli` kept vitest's 10 s, and five runs of four cases failed in three PRs on
  2026-12-15, 6 to 13 minutes into a Windows job: in `spawn.test.ts` after 10.1, 14.5,
  15.0 and 16.4 s (the 14.5 and 15.0 are one case on two jobs, the one about an infinite
  timeout), and the registry listing of `closed-pipe.test.ts`
  after 13.1 s. Their median is 49 ms to 0.5 s (284 jobs of the 31 runs whose durations
  CI kept, read with `scripts/test-durations.mjs`), and others passed at 4.7 to 8.6 s,
  so a failure is where a stall landed on a case and not a bad case. Every top-level
  `describe()` of both files is given 90 s, which is about five times the slowest and
  above the 22 to 56 s burst.

  Two time limits sat inside those cases below it and would have failed first:
  `runOnTerminal()` kills a run after 30 s, and `waitFor()` gives up after 5 s, so a
  child that took 8 s to print `ready`, or to exit, would still fail a case whose budget
  was raised. The cases give the run and the nine waits on a child 60 s (a local
  `runOnTerminal()` in `spawn.test.ts` supplies the first, and `SHOWN` the second), and
  the watchdog of `closed-pipe.test.ts` is 60 s, so that a child that never answers is
  reported by its own message before vitest's. The waits that are left on the 5 s
  default are ones that reject at once or whose expiry is the point.

  **A decision to confirm: the cases about the default.** A case that is about a timeout
  passes its own and keeps it, and that includes the four that are about
  `runOnTerminal()`'s own default (`timeout: 0`, NaN, infinite, negative), one of which
  is the case that failed twice. They keep the 30 s default, 1.8 times the slowest
  answer and below a stall that lasts the 22 to 56 s of the burst, because the default
  is what they test and a test does not change a shipped default. A spy on the timer
  that arms the watchdog, to give them 60 s as well, was left out as more machinery than
  a cap on four cases that run a child for milliseconds.

  The numbers are written in each file beside the constant, not shared, because each
  says where it came from and neither file is the other's. `the budget of the cases
  above` in `spawn.test.ts` fails a top-level `describe()` with no `timeout:
  SPAWN_TEST_TIMEOUT`, and was sabotaged by taking it off one; `closed-pipe.test.ts` has
  no such check. Setting the constants to 1 ms made 55 cases fail with `Test timed out
  in 1ms`, in `describe.each` and `it.each` as well, so the option reaches them. Other
  `runOnTerminal()` users (`packages/cli/test/quiet-forms.test.ts`,
  `hung-up-terminal.test.ts` and others) were not measured and are not changed.

### Three processes that exit 1 with nothing to say, once, are not a stall and have nothing to key a retry on (SIG-1236)

Job 153022747588 (run 49678923179, PR #1161, node 26, Windows) failed two tests and a
test file inside 25 s: `spawn.test.ts` in `packages/pty` saw its host exit with status 1 and
empty stdout and stderr (`should let the process exit once a child it ran has ended`, a
`node` running `fixtures/done.mjs`); the git client's setup ran `git commit -q -m first` in a
fresh repository and got status 1 and empty output (`examples/git-client/test/app.test.ts`);
and vitest reported `Worker exited unexpectedly with exit code 1 during started state` for
`packages/pty/test/emulator.test.ts`, which is a forked worker dying before it ran a test.
The pull request changed TypeScript types only and the rerun passed. All figures are as of
2026-12-16.

- **It happened once.** Every `windows-latest` job of every attempt of the 1,000 most recent
  `Test` runs (2026-12-09 06:51 UTC to 2026-12-16 04:45 UTC) was fetched with
  `runs/<id>/jobs?filter=all`, which is the part that is easy to leave out: the default
  list is the latest attempt only, and a failed first attempt is replaced by its rerun --
  the first sweep, about 2,000 jobs in, found nothing for that reason, and the failed job was
  not in it. That is 3,197 distinct jobs with a log (2,111 passed, 172 failed, 914 cancelled
  with a partial one), and 67 more cancelled before a step ran. Each log was searched for
  `Worker exited unexpectedly with exit code`, `Command failed: git`, a serialized error of
  `status: 1, signal: null, output: [ null, '', '' ]` and `spawn.test.ts:358`: **one job
  matched, the one above, and it matched all four.** The other 171 failed jobs were read
  by their failing tests and none is this; the nearest, a `write EAGAIN` out of the pty
  tests on 2026-12-11 (five jobs) and `should hang up the session when the host exits
  without ending the child` in seven, three of them with a host that exited 0 and wrote
  nothing, are a different failure: status 0 and not 1, all of them one branch,
  `sig-336-pty-package`, in 90 minutes while that test was being written.
- **It is not the Storage Service stall (SIG-1219).** That job ran the step that stops
  `StorSvc` (`Get-Service` printed `Stopped  Disabled` at 23:58:48), so the burst that
  section describes cannot have been under it. And the files that ended between 5.9 and
  8.8 minutes into it ran at 0.7 to 1.3 times their median, the median taken from the
  failed jobs' logs for every file with at least eight of them and 300 ms of work, where a
  stall is more than three times: nothing in that job was slow in the window. The one
  file over three times its median at any point (`bash.test.ts`, 15.2 s against 2.4 s,
  10.2 minutes in) is not an event: its newer fixture tests, which exercise the retry
  below, take about 15 s in every recent job (the log holds no `add_item`), and a median
  over a week of logs is wrong for a file whose tests changed in that week. A process failing to start rather than
  running slowly is also a different symptom from a slow disk: nothing in the logs shows one slow.
- **The three have no output in common to key on, and that is what rules a retry out.**
  SIG-1212 retries a Git Bash only when it exited non-zero **and** its stderr holds
  `fatal error - add_item (`, which is a line, written by the thing that failed, naming the
  failure. Here there is no line. A retry would have to be keyed on "exit 1 and nothing
  written", and that is also what a test asserting a failure looks like: a host that exits
  1 on purpose is a fixture, and `git diff --quiet` exits 1 silently on a difference. A
  retry that cannot tell its fault from the thing it tests is the one
  defect worse than the flake. The worker is not reachable from a test at all: vitest
  reports it as an unhandled error of the run, and `retry` re-runs a failed test and not a
  dead pool. Each case is a different process (`node`, `git.exe`, a vitest fork), so there
  is no one place a retry could go either, and 1 completed job in 2,283 (about 0.04%)
  does not pay for three.
- **What it is, and what is not known.** Three unrelated programs that start a process
  each, none of which had an error to write, inside 25 s, 7.3 minutes into the job, with the
  other two Windows jobs of the same run (node 22 and 24, other VMs) passing: a short
  fault in starting processes or in inheriting their standard handles on that VM, and so a
  runner fault, is the reading that fits. It is **not shown** -- there was no probe on the
  runner, no memory or handle figures, and nothing in the log between 00:05:38 and 00:06:11
  but the tests -- so the entry says unattributed rather than runner. One thing does point
  at a start that failed rather than a command that ran and found nothing: the git client
  pipes stdout (`stdio: 'pipe'`), and a `git commit -q` that had run with nothing staged
  prints `nothing to commit` there, so an empty one did not get that far. The three
  do not share a program either: `git.exe` is not `node`, so nothing about how a `node` is
  started, coverage's included, accounts for all of them.
- **If it comes back.** A second occurrence is what would justify measuring: a probe step
  that records free memory, the commit charge and the handle and process counts every
  second, as the SIG-1219 probes recorded the disk, so that a job that fails like this
  shows what the VM was doing. Search the logs the way the first bullet does, with
  `filter=all`, before deciding it is the same thing. Nothing is changed in the suite for it
  now, and the three tests' own messages are left as they were: `spawn.test.ts` is
  SIG-1203's, and a message that only says "empty" is accurate.

### `npm run` that printed nothing, five times in 615 macOS jobs, is reported now and has no cause yet (SIG-1263)

**`a script that runs with arguments > npm > should hand %j to the script as given`
in `packages/cli/test/new-tui.test.ts` failed with `expected undefined to be
'["ops"]'` and an empty message, and the message could not say why.** The
assertion's message was `stdout + stderr` of a `spawnSync` that had no bound, and
that string is the same whether npm never started, was killed, ran out of time or
exited without running the script. It reports the command, the exit status, the
signal, the spawn's own `error`, the pid, the elapsed time and both streams (with
their lengths, so an empty string and a missing stream differ) through `spawnReport()`, and
the first line says outright whether the process exited, was killed by a signal,
did not start, or was ended by its bound. The bound is `SCRIPT_SPAWN_TIMEOUT`, 45 s,
under a `SCRIPT_TEST_TIMEOUT` of 60 s: a synchronous spawn is not one vitest can time
out, because its timer runs in the thread that is blocked. The spawn's bound has to be
below the test's, or vitest's timeout is what is reported and none of the above is; both
are raised from the 10 s default so that a package manager on a loaded runner has room
to be slow and still be answered for. Sabotaged by giving the spawn
a 1 ms bound (`was ended after its 1 ms bound after 1 ms`, `error: ETIMEDOUT`) and by
pointing it at a node that kills itself with `SIGABRT` (`was killed by SIGABRT after
88 ms`, `status: null, signal: SIGABRT`). The assertion is not loosened.

- **It is five occurrences in 615 jobs, and all five are the npm half.** Every job of
  the 200 most recent `Test` runs (2026-12-16 10:10 to 2026-12-18 06:50 UTC), every
  attempt, was fetched with `runs/<id>/jobs?filter=all` and each failed macOS job's log
  searched for the test: 615 macOS jobs, 29 of them failed, **5 are this test**. One npm
  case failed in each, and the other two npm cases and all three pnpm cases passed:
  `node 22` on 12-16 (`yojimbo-3`, `["ops","--help"]`, 576 ms), `node 22` on 12-17
  (`yojimbo-3`, `["ops","--help"]`, 559 ms), **`node 26`** on 12-17 (`yojimbo`,
  `["--help"]`, 418 ms), and `node 22` twice on 12-18 (`yojimbo`, `["ops"]`, 263 ms;
  `yojimbo-2`, `["--help"]`, 240 ms). A failing case took as long as a passing one, so
  npm started and ended. It is not node 22's npm 10.9.9, which is what the ticket first
  read: node 26 has its own npm. All three runner slots are in it, so it is not one of
  the three. The sweep has to ask for every attempt: the default job list is the latest
  one, and run 50239574444 reads as a success because its rerun passed.
- **Nothing measured here reproduces it.** About 11,000 `npm run dev -- ops` under
  npm 10.9.9 on node 24 locally, up to 40 at a time, with 36 busy processes beside them, with
  24 started at the same instant every two seconds, and sharing one npm cache: one
  `SIGABRT` after 209 ms and an empty output, in the first 600 spawns, and then none in
  the rest -- including a run with `--report-on-fatalerror`, which wrote no report. That
  one is not attributed either (nothing in the repository sends `SIGABRT`; macOS wrote no
  crash report). On the runner, from a probe on this ticket's draft pull request that ran
  in every `Test on ... macos` job beside the whole suite: 3,600 npm spawns, then 12,000
  npm and 12,000 `node` spawns in twelve files at once, then 1,800 npm and 1,800 `node`
  at the same wall-clock second in all three jobs (which is what the same test file at
  the same moment in three jobs does) -- **no failure in any of them**, at a median of
  about 420 ms. At the rate the sweep above found, 0.27% of the npm spawns the test makes,
  17,400 would have failed about 47 times. So it is not a rate per spawn under load, not
  three jobs sharing `~/.npm` (which every probe did), and not three starting npm at
  once.
- **What is left is what the real test has and a probe does not.** It is in one file,
  among 226 tests that spawn builds and end process trees, 48 s into it, with the file's
  other tests and the other files' in the neighbouring workers. The file's own
  `endTree()` is ruled out: it is synchronous, it runs in the worker thread that a
  `spawnSync` blocks, and it is called only when a test aborts, which none of the five
  jobs had. What can signal an npm in that window is another file's worker, which the
  pool runs in parallel in the same process, calling `process.kill()` on a pid it stored,
  or the operating system. The five failures do not say which, and the report will.
- **No retry, because there was no condition to key it on.** SIG-1236 refused one for the
  same reason: an npm that ended with nothing printed is also what an npm that mishandled
  `--` looks like, and the test exists to check that. A retry would also have taken away the
  only thing that could say what this is, since the next failure was the first one with a
  report. **The report then gave it a condition, and there is one retry now** (below).
- **The report's answer: `SIGABRT`, early, and nothing written.** One recurrence in the 638
  macOS jobs after the report went in (job 155740099535, `yojimbo`, node 24, 2026-12-19):
  `npm run dev -- ops --help` `was killed by SIGABRT after 206 ms`, `status: null`, `error:
  none`, both streams empty -- the same as the one local failure at 209 ms. A node or npm
  that aborts on its own usually prints why before it does, so an abort with an empty stderr
  is either a signal from outside or an abort below node's own reporting, and neither is
  found. It is not another worker killing a stale pid: nothing in the suite sends
  `SIGABRT`, only `SIGKILL`, `SIGTERM` and `SIGINT`.
- **One more start for exactly that, and for nothing else.** `abortedSilently()` in
  `new-tui.test.ts` is the key: killed by `SIGABRT`, no error from the spawn, both streams
  the empty string, in under `SILENT_ABORT_WITHIN` (1,000 ms; the CI one was 206 and the
  local one 209). It cannot hide the thing the test is for, because a manager that ran the script
  without its arguments exits on its own and has a `status`, and a spawn its own bound ended
  carries `ETIMEDOUT` and `SIGTERM`. The test starts again once, writes the first attempt's
  report with `console.warn` so that a retried pass still leaves the fault in the job log
  (search for `after a silent abort`), and a second failure fails with both reports. An
  abort later than a second, or one that wrote anything, fails at once, as before. Pinned
  by `a silent abort`, which holds the key to every neighbour it must not match. The cause
  is still open; a third report, or a rate that climbs, is the reason to go back to it.
- **If it comes back, read the first line of the message.** `was killed by SIGKILL`,
  `SIGTERM` or `SIGINT` points at another file's worker killing a stale pid (those are the
  only signals the suite sends), or at the runner; `SIGABRT` or `SIGSEGV` with something on
  stderr at node or npm crashing and saying so; `exited 0` with empty output at npm doing
  nothing; `was ended after its 45000 ms bound` at the machine. Search a job log for `to the
  script as given`, with `filter=all` for a rerun's first attempt.
- **The bar this entry first set for a retry -- the same line repeating, and naming a
  runner fault -- is not the one the retry above meets, and it was replaced deliberately.**
  The line has been seen once on CI and once on a laptop, so it does not name the runner.
  What justifies it instead is that the key cannot match what the test is for, which every
  neighbour of it in `a silent abort` holds, so a retry costs the test nothing it checks. It
  applies to pnpm and vlt as well as npm, though only npm has shown it, because the key
  is not about the manager. The cost is the evidence: a retried pass does not fail a job, so
  the rate is read from **passing** jobs' logs now, by searching every macOS job for `after
  a silent abort` and not only the failed ones as the sweeps above did. Sabotaged by faking
  a silent abort for npm's first attempt (the case passed and the warning was printed) and
  for both attempts (it failed with `the first attempt, which was started again` and both
  reports), and reverted.

### A run that goes silent is ended, and says which file (SIG-1254)

**A suite whose worker blocks in a synchronous call is silent until somebody cancels
it, because every timeout vitest has is a timer in the thread that is blocked.** Run
49925382676 (PR #1206), job 153874827416, `Test on node 24 and macos-latest` on the
self-hosted `yojimbo-3`, printed its last result at 23:04:11 UTC and then nothing for 4 h
17 min, until it was cancelled at 03:21 (`The operation was canceled.`); the cleanup
step ended one orphaned `node` (pid 85793). The job had no `timeout-minutes`, so its
limit was GitHub's six hours.

- **The file was `packages/cli/test/runtimes-picker.test.ts`.** Vitest prints a file when
  the whole file finishes, so the hung one is the one that started and never reported.
  The log reports 650 files; the node 22 and node 26 macOS jobs of the same run, on
  `yojimbo` and `yojimbo-2`, report 651 (the project, the file and the count, compared
  by `comm`), and the one missing is that file. Those two ran it in 468 and 531 ms
  (14 tests). No duration file exists for the attempt: the reporter writes it at the end
  of a run (`onTestRunEnd`), and this run never ended.
- **Why vitest never timed it out, and what 5.1.2 has instead.** `testTimeout` and
  `hookTimeout` are timers in the worker thread, and a synchronous call that does not
  return stops the thread's timers with it, so the test neither passes nor fails. Read
  from `dist/` of 5.1.2: `teardownTimeout` bounds the pool's close and prints `close
  timed out`, which is after the run; the `hanging-process` reporter lists open
  handles when a run has ended and the process has not, which a blocked worker inside
  a run is not; there is no per-file timeout, worker heartbeat or watchdog among its
  options. So the reporter below is ours, and it is a reporter because the main
  process is the one place still free to do anything.
- **The cause was not found, and what was ruled out is the entry's other half.** The
  file spawns ten children: five `writeExecutable()` calls (a `/bin/sh -c 'cat > "$1"'`
  fed on stdin) and the five runs of those stubs by `installed()`. `installed()` has
  a 120 s `timeout`; `writeExecutable()` had none, which makes it the only unbounded
  synchronous call in the file, and a `sh` that does not exit is the suspect. It
  was **not reproduced**: 72 runs of the file, 12 at a time, with six `node` busy loops
  beside them on this 18-core machine, none hung. It is a suspicion with a bound on it,
  not a diagnosis, and the orphan `node` the cleanup ended was not identified: a
  child still running would have been a `sh` or a stub, and the listing in the log
  names only `node`.
- **`writeExecutable()` takes a `timeout`, 20 s by default, and fails naming the file**
  (`Could not write <path>: sh did not finish in 20000 ms`). Killed with `SIGKILL`.
  It is pinned by a write to a FIFO nobody reads, which is a `sh` that really does not
  exit and makes the call hang without the limit (a sabotage that removes the limit
  does not fail the test, it never returns, which is the point of the next bullet).
  The shell runs `exec cat`, because the signal reaches only the process
  `spawnSync()` started: macOS's `sh` forked for a bare `cat > "$1"`, so each run of
  that test left the child blocked on the FIFO for ever, and 228 of them had collected
  on one machine (SIG-1540). The test asks `ps` that nothing naming its FIFO is left.
  The other synchronous spawns in the suite are left as they were: about 160 call
  sites, nearly all of them over a child that exits, and `copyExecutable()` still waits
  for a copy with no limit unless a caller gives one (SIG-1149). Bounding each is
  not a ticket's worth of edits; making the next one name itself is.
- **`scripts/test-stall-reporter.mjs` ends a run in which nothing has happened for
  `SIGIL_TEST_STALL_MS`, and names the test.** `Test` sets it to 600000. Every
  lifecycle event the reporter is sent (a file queued, collected, started or ended, a
  suite, a test, a hook) is a sign some worker is alive, and a worker that is merely
  slow still finishes one inside ten minutes: the slowest file in a run of CI was
  211 s (`app.test.ts`, Windows) and a running suite finishes a test every few tens of
  milliseconds (25,617 tests in 305 to 802 s of the `Run tests` step, over eight workers). When the limit passes it writes, to descriptor 2, which files had
  started and not ended, the files still queued (a worker blocked while loading one is
  the only way to still have any), the processes below vitest from `ps` with state and age
  and, labeled, those reparented to pid 1 that are still in vitest's process group, no older
  than vitest and not one of its ancestors (a `sh -c 'cmd &'` leaves one, holding the pipes a
  worker's `spawnSync()` waits on). The group is not the run's alone: a runner started as a
  service can be its leader with a parent of pid 1, and the first version of this rule
  killed that process, which is the one a reporter exists to free. Round 2 reproduced it with
  a group leader standing in for the runner, and `should not end the process that started the
  run` keeps one under the run. "Reparented to pid 1" is the CI case (a service, a container);
  a user session on Linux has a subreaper of its own, and there the orphan is not found, which
  is only a missing line in the report. On
  Actions an `::error` annotation; ends the processes it listed with `SIGKILL`, since
  one that outlives the run holds the step's pipes open and is the same hang one level
  up; and then **kills itself with `SIGKILL`** and not `process.exit(1)`. Review found
  that `process.exit()` stops and joins every worker thread, and a thread blocked in a
  read of a FIFO, or in a spawn on a pipe a reparented process holds, cannot be joined: the
  exit never returned, and the run was as silent as before with a report above the silence
  (reproduced: still alive after 25 s under `pool: 'threads'`, which every package but `pty`
  uses). The report is a synchronous write and is out first, so nothing is lost, and `pnpm`
  fails the step. Measured on a fixture with a 1.5 s limit it ends in about 2 s where the
  block is a minute, for a child it can list, a FIFO read and an orphan alike. In watch
  mode it arms nothing. The Windows path (no listing; `taskkill /T /F` on its own tree, then
  the same `SIGKILL` as a last resort) was read and not run by hand; the `child` fixture
  runs on the Windows jobs, which is what exercises it. It does not write the durations file, because nothing can
  after the kill.
- **It names the test through a note the worker writes, not through vitest.** The first
  version kept the running test from `onTestCaseReady`, and the report said "nothing
  the reporter was told of" for a test that was plainly running: vitest sends task
  updates to the main process in batches, and the batch holding "this test started" is
  still in the worker when the worker blocks. So `packages/sigil/test/timeout-report.ts`,
  which every project already loads, writes `<project> <file> > <describe> > <test>` to a file
  named for its pid and thread id in a directory the reporter makes
  (`SIGIL_TEST_STALL_DIR`) in `beforeEach`, and empties it in `afterEach`. It is one
  synchronous write, which is what gets out of a thread about to block, and nothing at
  all when the reporter is not on, so a local run does not pay it. The reporter reads
  the non-empty notes when it fires and removes the directory when the run ends and on exit.
  A block inside a `beforeAll` has no test to name and is the file only, and so is one
  in a concurrent test (`it.concurrent`), whose siblings overwrite and empty the worker's one
  note.
- **Switched on by the environment, like the durations reporter.** The root
  `vitest.config.ts` adds it to `reporters` beside `configDefaults.reporters` (the
  default one, and `github-actions` on Actions) when `SIGIL_TEST_STALL_MS` is a
  positive number, and a run that sets neither variable has no `reporters` key. The
  alternative, always on, would end a local run that has a laptop asleep for ten minutes.
  `should give every test.yml job a limit, and end a silent run, well inside six hours`
  in `packages/cli/test/cli.test.ts` fails when the workflow stops setting it.
- **The jobs have limits too, which is the net under the reporter.** `timeout-minutes`
  is 45 on the matrix job and the leaks job (the same suite, one project at a time),
  30 on `Check` and 10 on `Changes`. Of the 221 successful `Test on ...` jobs in the last
  40 runs of the workflow the median took 10 minutes and the slowest 17 (Windows, with
  coverage), so 45 is 2.6 times the slowest and an eighth of the six hours. The same test
  asserts every job has one, and that none is over an hour.
- **Tested.** `packages/cli/test/test-stall.test.ts` runs a vitest of its own over
  `test/fixtures/test-stall/` (a file whose test blocks in a `spawnSync` of a child that
  lives a minute, in a read of a FIFO at a path the test made, so the suite's own cleanup removes it, or in a
  `spawnSync` of a shell that leaves a `sleep` behind, and a file that passes; each in a
  process group of its own, and one more run under a reparented group leader) and checks that it
  ended by a signal or a failing code, that it ended in
  under 50 s, the test's full name, the child in the process listing, that the file
  that did not block is not named, and that the same fixtures with nothing blocking
  pass and print nothing; and it asks the root config for its `reporters` in each
  combination. Sabotaged: with `writeExecutable()`'s limit removed, the FIFO test hangs
  and the reporter ends the run in 6 s naming `should end a shell that never finishes`
  and the two `sh` processes; with the reporter's `process.kill(process.pid, 'SIGKILL')`
  removed, the FIFO and orphan runs hang until the fixture's own minute is up and the
  file fails at its `beforeAll`; with the workflow's `timeout-minutes` or a limit of 60 ms
  removed, the workflow test fails naming the job or the number.

### A wait is for what will happen, and a fixed one is for what must not (SIG-1172)

**A test that waits for something to happen waits for the thing, and a test that
says something does not happen waits a fixed time, because there is nothing to
wait for.** SIG-1144 counted about 200 tests that sleep a real time and then
assert, and left the count there. This is the sorting it asked for, and the rule
that sorts them.

A fixed delay before an assertion that something **has** happened is a guess at
how long a runner takes, and a loaded one is free to overrun it -- the delay
passes on the author's machine and on nine CI combinations, and fails on the
tenth. `until()` in `test/until.ts` is the replacement: `vi.waitFor()` at a 5 ms
interval, bounded at 8,000 ms so that it ends under `testTimeout` and a check
that never holds fails with the assertion last seen. It is the one definition;
`components/helpers.ts` re-exports it in place of its own 2,000 ms copy, so every earlier
caller got the wider bound. The examples cannot import from `packages/sigil/test`
and say the same thing with `vi.waitFor()` in their own file.

What stays fixed, and is meant to:

- **Asserting that something did not happen**: a stale lookup that is not drawn,
  a held lock that a second holder does not take, a theme swap that changes
  nothing, a process that does not exit. A frame or a delay that **might** have
  produced it is what gives the absence a meaning, so those keep their wait and
  say so (the `frames()` and `frame()` helpers in `app.test.ts` and
  `autocomplete.test.ts` now say it in their doc comments).
- **A wait for ordering rather than time**, `setTimeout(resolve, 0)` and the 5 ms
  yield after a `frameMs: 0` frame: timers run in order of expiry, so a timer set
  after the one under test cannot fire before it.
- **A guard against a hang**, which is only ever waited out by the defect. These
  were one second (`completion-live-hosts`, `command-line`) and 200 ms (`pager`'s
  `settled()`), and are five seconds, with the timer `unref()`'d in the first two and
  cleared in the third: a run that comes back does so in
  milliseconds, so the longer bound costs a passing run nothing and stops a slow
  runner being reported as a hang.

What was converted instead of waited for, by what it was really about:

- **A frame the renderer paces**: wait for what is on the screen
  (`app.setTheme()`, `page()`, the autocomplete prompts, the colour level and
  scheme a reply teaches).
- **Two timers whose order the test depends on**: a gate by hand. `i18n.test.ts`
  held overlapping `main()` calls open with 80 ms, 40 ms and 30 ms delays and
  started the other one after 20; each is a deferred now, released once the other
  has said it is running. `resource.test.ts` answers its two loaders by hand in the
  order that matters, and `fr` in the overlapping `setLocale()` case lands after
  `setLocale('de')` has settled, and not after a longer delay.
- **A holder that must be in first**: the lock file says so (`taken()` in
  `lock.test.ts`, which was `sleep(30)`).
- **An event that arrives after a turn of the loop**: the thing reporting it
  (`terminal.closed` in `terminal/signals.test.ts`, a marker file in the `.load`
  loop of `examples/ts-repl`).

**Checked by making the thing waited for slow, not by hoping the runner is.** The
frame timer in `app.test.ts`'s `two()` and in the `page()` tests was set to 150 ms
(it is 1 ms and 0): the old files failed 13 tests, 10 of the `setTheme()` ones and
3 of `page()`, and the converted files passed all of them. The sabotage is an
edit to the test's own options and not to a source file, since what is under test
is the wait.

Left as they were, and why, for the next reader of the list: lower-bound
comparisons over a real sleep (`after-run*.test.ts`, `sleep-sync.test.ts`) cannot
fail in the direction load pushes; polling loops with their own deadline
(`watch-real`, the examples' `until`, `lock-processes`) already wait for the
thing; and a handful wait for something nothing reports -- `upgrade.test.ts`'s
150 ms "into the lock's wait", `base-checkout.test.ts`'s 200 ms for a process to
exist, `settle-keys.test.ts`'s sleep past a late escape, `mouse-echo.test.ts`'s
drain, the `ts-repl` pipe and no-exit waits -- which need a seam in the code and
not a smarter test. The files other tickets own were not touched and were left for a follow-up,
which is SIG-1241, below, and which found `base-checkout.test.ts` needed no seam.

**The files other tickets owned, sorted, and the waits said to need a seam (SIG-1241).**
Nearly every site in them was already the right kind of wait, and four were not
(the four converted below). No source file changed: none of the waits said to
need a seam did, and the reasons are the entry.

- **Converted.** `testing/spawn.test.ts`'s two waits for a run killed for time
  (450 and 350 ms past a 300 and a 200 ms timeout) are `until()` on the unhandled
  rejection the kill raises -- `unhandledDuring()` hands its body the list as it
  fills, and its trailing 100 ms stays, since that is the absence of a second one.
  `vt/grandchild.test.ts`'s flood test, which waited a second, waits for the loop's
  tick on POSIX, where it is expected, and keeps the second on Windows, where it
  is expected **not** to come. `extensions/spawn.test.ts`'s `exists()` was 400
  looks 25 ms apart that fell through to the assertions when the count ran out.
  `scripts/base-checkout.test.ts`'s 200 ms `for a process to exist` is a marker
  file the stopped program writes as its first act: the fixture says it is there,
  which is the seam a program the test writes itself can have for nothing.
- **A fixed wait, and the reason.** `upgrade.test.ts`'s 150 ms is into a lock's wait,
  and nothing reports that a caller is waiting for one; the only seam that could
  is an option on `upgradeExtension()`, which no app has a use for and which would
  be a public API decided to serve a test. Too short a wait there is a **vacuous
  pass**, not a flake, because the first check refuses a removed record in the same
  words. `settle-keys.test.ts`'s sleep past a late escape is the thing shown not
  to work against a router whose timer is made six times late, so it is the point.
- **Already right, not changed**: every wait in `packages/pty/test/` is a poll with a
  deadline, a synchronous `Atomics.wait` that blocks the host on purpose, or a
  window for what must **not** arrive after the exit (`sleep(250)`); the install
  `dependencies.test.ts`'s are budgets spent for real, a stop that outlasts a
  timeout, a stand-in install that takes time, and a `later(800)` that a manager
  is not killed; `runtimes*.test.ts`, `executable.ts`, `git-client`'s `settle()`,
  `timeout-report.ts` and `closed-pipe.test.ts` are polls or watchdogs. The
  layout, markdown, scroll-box and terminal-view tests hold no wait at all.
  `pty/test/emulator.test.ts` has its own 10 ms poll with a deadline, where the
  rest of the repository has `until()`: `@ttylabs/pty` depends on `@ttylabs/sigil`
  and cannot import a helper out of its `test/`.
- **Left to the tickets that own them**: `vt/spawn.test.ts` (SIG-1247) and
  `examples/ts-repl/test/entry.test.ts` (SIG-1248).

### What each entry loads at import, and what it only asks for (SIG-328)

SIG-326 put the PNG codec, and `node:zlib` with it, on `@ttylabs/sigil/components`
so that `imageView()` could decode bytes, and moved that entry's ceiling from 448
to 640 KiB to fit. SIG-328 audited every published entry for the same shape --
something only some callers need, loaded by all of them -- and made the safe
changes. The full before-and-after, the A/B runs and the sabotage passes are in
[docs/history/what-each-entry-loads-at-import.md](../../../../docs/history/what-each-entry-loads-at-import.md).

- **One reader of the graph, shared by the test and the script.** `staticGraph()`
  moved out of `test/dist.test.ts` into `test/static-graph.ts`, beside
  `graphBytes()` and `staticBuiltins()`, because a test file cannot be imported
  from outside vitest and the audit had to read the graph the ceilings read.
  `scripts/entry-cost.mjs` prints the table below from it: modules, bytes and the
  builtins each graph imports statically, plus the median wall clock of an
  `await import()` in a fresh node and the builtins `process.moduleLoadList`
  says that import really loaded. Bytes are not the whole story -- `node:https`
  is 3.6 ms and almost no bytes of ours. Re-derive with it rather than reading
  the figures here, which are as of this change.

- **`staticBuiltins()` reads the minifier's spelling only, `from"node:x"`.** The
  update worker is baked into `updates.mjs` as text, and its own imports sit in
  a string literal where they load nothing; a looser pattern reads them as
  imports of the chunk that holds them. `should not read an import that is only
  text in a string` asks that of a module written for it, because the shipped
  chunk stopped being able to: the worker's one remaining import is `node:fs`,
  which the chunk also imports for real, so review round 1 found the old check
  passing for a reader of either spelling. `should still see a static import` is
  the presence half that stops the reader going blind without anyone noticing.

- **Measured, as of SIG-328, on node 26.10 on arm64 macOS.** Medians of 41
  interleaved fresh-process imports of the old and new `dist/`, since a single
  run of the table moves by a millisecond with whatever else the machine is
  doing; `index` is the control.

  | entry        | modules | bytes before → after | import ms before → after | what stopped loading                      |
  | ------------ | ------: | -------------------- | ------------------------ | ----------------------------------------- |
  | `index`      |       8 | 12,326 → 12,326      | 3.03 → 2.95              | nothing (control)                         |
  | `components` |      38 | 473,733 → 473,873    | 15.33 → 14.08            | `zlib`, `child_process`, `worker_threads` |
  | `config`     |       9 | 39,397 → 39,414      | 5.92 → 3.76              | `crypto`                                  |
  | `png`        |       5 | 14,609 → 14,676      | 3.16 → 2.53              | `zlib`                                    |
  | `updates`    |       4 | 18,332 → 18,536      | 6.18 → 2.55              | `https`, `tls`, `http`, `child_process`   |

  The chunk `main()` imports for `updateCheck`, which every run of such an app
  pays whether or not its cache is fresh, went from 6.90 to 3.42 ms. The XML and
  YAML stores inherit the `config` figure and `@ttylabs/screenshot` the `png`
  one, since each reaches the builtin only through those subpaths.

- **A builtin needed only inside a function is `process.getBuiltinModule()`,
  and that is the whole change.** It is synchronous, so `decodePng()`,
  `encodePng()`, every write and `imageView()` kept their signatures, and it
  returns the same module object a static import binds, so `vi.spyOn(https,
  'get')` still sees the worker's call. It is core on the `engines` floor (node
  22.3 added it; the floor is 22.19) and was verified in bun 1.2.23, 1.3.14 and
  1.4.4 -- the update worker is piped into bun on one path, and it fetched over
  https on all three. What moved is when the builtin loads: the first
  `decodePng()` or first save pays it once, and nothing that used to throw at
  import throws later instead, since asking a runtime for one of its own core
  modules does not fail. Six call sites: zlib in `src/png/`, `crypto` in
  `config/atomic.ts`, `https` in the update worker, `child_process` in
  `updates/index.ts` and `components/editor.ts`, `util` in the debug overlay.

- **Two things it is not for.** A builtin a test replaces with `vi.mock()`:
  `getBuiltinModule()` does not go through the module graph, so it would bypass
  the mock silently. That is why `node:fs/promises` stays a static import in
  `components/path.ts`, which the path prompt, the file picker and the tree read
  directories through, and in the config module, at about 0.3 ms -- six test
  files mock it. And a builtin used at module level: the debug
  logger's `class StdioStream extends Writable` needs `node:stream` when the
  module evaluates, and `debug()` is called at load by every logger and returns
  a `Console`, so `node:console` and `node:stream` stay on every entry. They
  cost about 0.35 ms, and taking them off would mean returning something other
  than a `Console` or a Proxy, which this repository does not use.

- **What stayed static, and why.** The codec's **code**, about 10 kB of the
  components entry: `imageView()` decodes when the view is built so that a bad
  file throws where the caller can catch it, and loading the codec later would
  make that asynchronous or move the error into a frame -- both refused in
  src/components/AGENTS.md. Everything else the ticket named was already lazy:
  the update check is one `import()` inside `main()`, completion and the
  installer sit behind the parse chunk's `import()`s, and help and the parser
  are behind `main()`'s. Prompts, the debug overlay, the QR encoder, markdown
  and the editor are **components** and live in the components barrel; the
  largest, the QR encoder, measured 10,255 B of it when SIG-136 added it. `@ttylabs/sigil/testing`'s `child_process`
  is a test helper's. `os`, `path` and `fs` are loaded by node before user code
  runs, or cost nothing measurable.

- **`sigil build` shakes the codec's bytes away, and it was keeping its
  builtin.** A one-spinner app built with `sigil build` carried no codec at all
  -- 192,891 B over seven files against the barrel's 473,733 over 38 -- but it
  still imported `node:zlib`, `node:os` and `node:child_process`: the encoder's
  deflate options were an object at module level reading `constants`, the
  editor built a signal-name table in a loop at module level, and a tree-shaker
  cannot drop a member read or a loop it cannot prove pure. Both are inside
  functions now, the encoder's `TextEncoder` is marked pure, and the same app's
  entry graph imports `console`, `fs`, `path` and `stream` and nothing else.
  Built, it went from 36.3 to 35.4 ms of wall clock; run unbundled from
  `node_modules`, 40.2 to 38.7. So the build does not make this moot, and the
  unbundled app is the one that pays most. `packages/cli/test/build/shake-builtins.test.ts`
  builds the app and an image-drawing twin as its presence half.

- **Every entry has a ceiling now, at about 2x.** Most had none, so an entry
  could double with nothing saying so. `CEILINGS` in `test/dist.test.ts` holds
  the rest, each beside what it measured as of this change, and
  `should hold every published entry to a ceiling` reads the manifest, so a new
  subpath without one fails naming itself. The entries with a test of their own
  keep it: `coerce` went from 24 to 16 KiB and `suggest` from 8 to 3, to meet the
  2x; `index`, `config`, `input` and `png` were already under it. The components
  ceiling stays at 640 KiB, 1.38x, because what this change took out of that
  entry was time and not bytes.

  **SIG-635 re-measured all of them, and the figures had drifted both ways.**
  Left at what SIG-328 and SIG-330 measured, the ceilings sat from 1.0x to 2.3x
  of what their entries were, apart from the tiny ones rounded up to a whole KiB:
  `i18n-keys` was already over its own and failed on `main` (it doubled, which is
  the generated key table), most of the component subpaths had grown about 10%
  and were at 1.8x, a few had grown more (`internal/routes`, `treemap`,
  `debug-overlay`, `scroll-box`, at 1.4x to 1.5x), and a few had shrunk by 5% to
  14% and were at 2.1x to 2.3x (`border-label`, `overlay`, `element`, `note`).
  Each ceiling is `ceil(2 * measured / 1024)` KiB now, measured with
  `staticGraph()` after `rm -rf dist registry && pnpm build --force`: a clean
  build is not needed for the figure itself, since the graph only follows
  imports from the entry, but a stale `dist/` is what inflates the test count
  beside it. The figure beside each ceiling is as of that change. The 2x is the
  point, not a tolerance to fit tightly: an entry that is open to growth in a pull request (the diff view,
  a chart, a QR code) should not need its ceiling moved to land it.

- **The lazy loads are pinned twice, statically and at run time.** `should not
  import ... at load` asserts each builtin is absent from the entry's static
  imports and still asked for through `getBuiltinModule()`; `should load none of
  them` imports the built entry in a fresh node and reads `moduleLoadList`. The
  second exists because a `getBuiltinModule()` at **module level** loads the
  builtin as surely as an import and is in no import list -- which is what the
  encoder's options object would have been with its `constants` spelled
  `zlib().constants`. Each half was proved by putting the import back: every
  sabotage type-checked and failed the tests it should.

- **Recommended rather than done, because each changes a public API.** Per-
  component subpaths -- done since, by SIG-330, under "A subpath per component"
  in `src/components/AGENTS.md`, which also taught `staticGraph()` to follow a
  `../` specifier out of `dist/components/` and added `shippedModules()` for the
  checks over every shipped file: in a scratch build with a spinner as an entry of its own,
  that entry was 194,707 B over 29 modules and 8.4 ms to import, against 475,138
  over 41 and 15.4 ms for the barrel in the same build, so an unbundled one-spinner app would pay about half -- but that is new
  public surface on the package every app depends on, and the split would have to
  be decided for 50 modules at once. And an `imageView()` that takes only RGBA,
  with `decodePng()` left to the caller, which would take the codec's 10 kB off
  the barrel and is a breaking change to a component one release old.

- **The testing entry now imports the effect machinery, for `resetEffects()` (SIG-954).**
  It had loaded none of it. As of that change `testing.mjs` went from 71,325 B over 34
  modules to 81,540 B over 36 (the signals chunk and the graph under it), about 1.3 ms of
  import, with `async_hooks` and `fs` already in its builtins from before. It is the one
  helper here that reaches into the runtime's own module state, which is why it is the
  only one that must share a module instance with the app under test: a built app and the
  testing entry import the same shared chunk, so they see one default scope. The decisions
  -- where the reset lives, what it does mid-flush and to a stalled scope, what it reports --
  are in `src/signals/AGENTS.md`.

- **What each component import evaluates, as of SIG-1340.** Statically, an import of
  `components/spinner` reaches 48 files and 259 KB, `progress` 46, `table` 27 files and
  176 KB and `prompt` 61 files and 320 KB, and the cost of each is the compile of that
  text plus a per-file resolve and read of about 0.1 ms, not evaluating it: stamping the
  start and end of every chunk's top level put the whole built app's under 1 ms in total.
  The graphs are wide because `components/note.ts` is imported by about thirty
  components for three helpers, `unicodeSupported()`, `labelLine()` and `formatLine()`,
  which brings `note` and `border-label` (two files, 3 KB) into every one of them
  including the spinner and the table. Moving the helpers to a leaf module would drop
  two files from each and is entangled with the registry, since an ejected component
  imports its siblings from `@ttylabs/sigil/components`; it is a follow-up, not part of
  SIG-1340. The one change that ticket made to a graph every entry shares is
  `debug()` handing a namespace `DEBUG` did not enable one shared silent console
  (`src/debug/AGENTS.md`), which moved the four imports by nothing measurable: 60
  interleaved fresh-process runs at load 14 read spinner 35.6 -> 35.6 ms of CPU,
  progress 35.5 -> 35.4, table 28.9 -> 29.0 and prompt 39.5 -> 39.7 -- ratios of
  1.000, 0.997, 1.003 and 1.005. What does shorten them is a different shape of
  `dist/`, recorded under "Tried and not taken" in the help entry.

### A self-hosted runner's disk, and reading fseventsd when the watcher fails (SIG-1313)

**The Mac mini that runs the `Test on ... macos-latest` jobs ran out of disk on
2026-12-19, and nothing said so until a job failed with `ENOSPC` in the middle of a
test.** The first `ENOSPC` in a job log was at 07:19:43Z; the disk was freed and the
machine rebooted at about 15:40Z. SIG-1306 then read the Data volume going from 105.6
GB to 103.4 GB free over about two hours of reruns, roughly 1 GB an hour during a burst
of 16 pull requests' macOS jobs. What follows is the part of SIG-1313 that lives in this
repository; the rest is on the machine, which an agent cannot reach, so the figures
below are what Chris measured there on 2026-12-23.

- **The step.** `Report free disk space`, the last step of the `test` job, runs
  `scripts/runner-disk.mjs` on `$GITHUB_WORKSPACE` and `$RUNNER_TEMP` with
  `if: always() && runner.environment == 'self-hosted'`. It prints the free space of the
  volume each is on, appends a table to `$GITHUB_STEP_SUMMARY`, and prints a
  `::warning::` for a volume with **under 20 GiB** free (`MIN_FREE_GIB`). 20 GiB is about
  80 hours of the 1 GB an hour above, which is a warning a person has time to act on and
  not one that fires on every job of a healthy machine. Two paths on one volume are one
  line and one warning, which is what the two are on the Mac mini.
  - **It reports and does not clean.** The machine has three runners under one home and
    they share it, so a step that pruned `_work` or `/var/folders` from inside a job
    would be one job deleting what another is using. A prune is a thing the machine does
    on a schedule, below.
  - **It cannot fail the job.** `continue-on-error: true` on the step, and a script that
    exits 0 whatever happens: a `df` that is missing, refuses the path, hangs past 30 s or
    prints something this cannot read, and a summary file that cannot be written, each
    become a line saying so. A volume it could not read is reported as unreadable and is
    never counted as having room. `packages/cli/test/runner-disk.test.ts` holds each of
    those, and holds the step: last in the job, self-hosted only, `always()`, and the one
    place the script is run.
  - **What it cannot do is be read.** A `::warning::` is an annotation on the run page and
    a summary is on the job's page, and nobody opens either for a job that is green. It is
    there for the person who is looking at a run, not a monitor; an alert that reaches
    somebody is the machine's own (the last list below).
  - `df` on APFS reports the container's free space, which can differ from what is
    reclaimable: local snapshots and purgeable space are counted as used. A volume that
    looks full to `df` and is not is a question for `tmutil listlocalsnapshots /` and not for
    this script.
- **What filled it was the suite's own folders in `$TMPDIR`, left by runs that were
  canceled (SIG-1315).** Free space at the end of a job went 90.8, 79.9, 69.6 and 46.9
  GiB over the four days from 2026-12-19, about 14 GiB a day. Measured as the runner user
  on 2026-12-23: `$TMPDIR` held **33.4 GiB**, 12.6 of it in 5,144 `sigil-ext-deps-*`
  folders and most of the rest in the output of `sigil package` tests, and 7,964
  `sigil*` folders holding 21.0 GiB had not changed for a day. The suite removes what it
  makes in an `afterAll`, which a killed run never reaches, and `test.yml` cancels a run
  whenever its pull request is pushed to again: 230 of the 532 runs since 2026-12-19.
  Reproduced on one file: `dependencies.test.ts` run to its end left 0 folders, and the
  same file interrupted part-way left the 40 it had made.
  - **So the `test` job's `TMPDIR` on a self-hosted runner is `$RUNNER_TEMP/tmp`**, set
    by the step after the checkout. That directory is one runner's own, and the runner
    empties it before a job's first step and again at its end (`TempDirectoryManager.cs`
    in `actions/runner`, which skips a file it cannot delete), so what a canceled run
    left goes with it and no job deletes what another of the three is using. The path is
    63 characters where `/var/folders/...` was 49; no test binds a Unix socket by path,
    whose limit on macOS is 104. A hosted runner is a fresh VM and is left alone.
  - **Not covered:** the `bench` job, which is on another machine, is started by hand and
    is never canceled by a push; and a pinned demo, which `packages/cli/test/demos.ts`
    runs with `TMPDIR=/tmp` so that its output is the same everywhere, and which can
    leave a small folder there if it is killed.
  - The daily cleanup below is then for what was in `$TMPDIR` before this, and for a
    folder made outside a job.
- **Where to look for what grows, on the machine.** Measured on 2026-12-23 with each
  figure per runner: `_work/sigil` 1.0 to 1.3 GiB, `_work/_temp` 1.95, `_work/_tool`
  0.59, `_diag` 0.42 to 0.47; and `~/Library/Caches/sigil` 0.21 for all three. None of
  them was what grew.
  - `<runner>/_work/<repo>/<repo>`: the workspace. `actions/checkout` runs `git clean
    -ffdx`, which removes `node_modules`, `dist` and `.turbo` between jobs, so it should
    not grow; the `.git` directory does.
  - `<runner>/_work/_temp` (`$RUNNER_TEMP`): the durations file, pnpm's `setup-pnpm` and
    the `HOME` given to `setup-bun` are all in it. The runner empties it for each job.
  - `<runner>/_work/_tool` and `_actions`: the node versions `setup-node` downloads, one
    per matrix entry, and every action's checkout. They are cached on purpose and grow
    with each bump of an action or of `bun-version`.
  - `<runner>/_diag`: the runner's and each job's own logs.
  - The pnpm store, which is under `_work/_temp` with the `setup-pnpm` that owns it and
    so is emptied with it. This said `~/Library/pnpm/store`, shared by the three and the
    likeliest to grow; there is none there.
  - `~/Library/Caches/sigil` and `~/.bun/install/cache`, `~/.npm/_cacache`: the runtime
    cache of `sigil package`, bun's, and npm's. Written by the tests that build or install.
  - `$TMPDIR` under `/var/folders/*/*/T`: until SIG-1315, what the suite makes and removes
    ("The suite removes every directory it makes") and what a run that was killed before
    its cleanup left behind. SIG-1254's orphaned `node` is the kind of job that does it.
- **The cleanup to schedule, from a `launchd` job as the runner user and not from a job.**
  A job's limit is 45 minutes (`timeout-minutes`), so a folder **a job made** in which
  nothing has changed for a day is not in use by any job. Both halves of that matter, and
  the first version of this entry had neither:
  - **Only what a job makes.** `$TMPDIR` is the temp folder of every process the runner
    user runs -- the runner listener, `launchd` agents, `com.apple.*` items -- and the job
    limit says nothing about those, so the cleanup takes a runner's `_work/_temp`, which only
    jobs write, and in `$TMPDIR` only the names the suite makes: `sigil*`, which 656 of the
    665 temporary-folder prefixes in the tree started with when this was written.
  - **By the newest file inside, not the folder's own time.** A folder's mtime moves when
    an entry is added or removed directly in it, not when a file deeper down is written,
    so a top-level folder something is still writing into can look a day old.
  - Daily, run first with `echo` in front of `rm` and read:
    `find "$TMPDIR" -mindepth 1 -maxdepth 1 -user "$USER" -name 'sigil*' | while IFS= read -r d;
    do [ -z "$(find "$d" -mmin -1440 -print -quit)" ] && rm -rf "$d"; done`, and the same over
    each `_work/_temp` without `-name`. `-mmin -1440` is "changed in the last 24 hours",
    said in minutes because `-mtime` rounds to whole days (`-mtime +1` is 48 hours, not one
    day). Checked against BSD `find` on a scratch folder: a `sigil-` folder whose own time
    was nine days old but held a file written that minute was kept, and a folder with another
    name was not considered.
  - Weekly: `_diag` logs older than a week, and `pnpm store prune` while no job is
    running, since a prune that removes a package an install is reading fails that install.
    The runner supports a job-completed hook (`ACTIONS_RUNNER_HOOK_JOB_COMPLETED` in the
    runner's `.env`) for cleanup that has to happen between jobs; none is needed here, and
    it is the place to start if one is.
  - An alert that reaches somebody: the same job can run `scripts/runner-disk.mjs /` and
    mail or notify when its output holds `::warning`.
- **If the watcher failures return, how to read what `fseventsd` saw.** The macOS
  `fs.watch` failures of SIG-1302 ran from about 02:46Z until the disk was fixed, and
  their cause is not established: SIG-1306 could neither show nor rule out disk pressure
  because the runner user cannot read `fseventsd`'s log (`log show` says `Operation not
  permitted`, `log stream` says `Must be admin`) or run `fs_usage`, which needs root. The
  first step is counting them, with SIG-1305's summary line and SIG-1308's
  `--platform-silent`; only a count above zero is a reason to do any of this. The
  constraint on every option is the same, and it is what a self-hosted runner is: **it
  runs this repository's pull request code as the runner user** (and a fork's too, if somebody
  approves a run that edits `.github/` and the job-started hook below is not installed), so whatever the runner user can read or run, every
  pull request's code can read or run, at any point in a job and not only in the step
  meant to. Nothing below is safe because of where the workflow calls it.
  - **Unified-log access for the runner user.** The runner user would be made an admin,
    or given the log-reading entitlement some other way. Refused: admin is far wider than
    reading one daemon's log, and the whole system log is then readable by pull request
    code, which holds paths and messages of everything else on the machine.
  - **A narrow `sudoers` rule for `fs_usage -w -f filesys`.** Gives live, per-call
    detail, which is the only option that does. It also hands pull request code root for
    that command: a rule over `fs_usage` itself lets any job run it at any time and read
    **every process's** file activity, and one with a wildcard in its arguments is a root
    shell. If it is ever taken, the rule names a root-owned wrapper script, in a directory
    the runner user cannot write, that runs `fs_usage` with the one fixed argument list
    under `timeout`, and nothing else; and only with the sudoers line reviewed by someone
    who has read this paragraph. Held back for the case where a live trace is the only
    thing that would answer.
  - **An admin `log collect` (or `log show`) on a schedule.** A `launchd` daemon, as
    root, runs one fixed command every ten minutes and writes a text file of only the
    `fseventsd` lines (`log show --last 20m --predicate 'process == "fseventsd"'`, which
    filters while it reads and so needs no archive) into a directory the runner user can
    read and cannot write. Pull request code is given no privilege at all: it can read
    one file of one daemon's messages, which is the same thing the job wanted. The cost is
    that it is after the fact and at ten-minute grain, so a job reads the lines from the
    time window it ran in; and that `log show --predicate` as root was not tried here.
    **This is the recommended one.** The job's step, `if: failure() && runner.environment
    == 'self-hosted'`, would copy that file's window into the summary; it is not in the
    workflow, because nothing has failed since the disk was fixed.
- **What has to be done on the machine, and by whom: Chris.** In order: measure the places
  above (done on 2026-12-23, SIG-1315); schedule the daily and weekly
  `launchd` jobs above; set an alert on the runner-disk output; and, if
  `--platform-silent` counts a platform-silent skip after this, install the `log show`
  daemon and add its step. None of it is needed for the workflow step to work.

### A job-started hook keeps a fork off the self-hosted runners (SIG-1401)

**Nothing in a workflow keeps a fork off the self-hosted runners.** A `pull_request` run uses
the pull request's own copy of the workflows, so a fork can remove the `runs-on` guard in
`test.yml`, or add a workflow that names the labels. That reaches every registered runner, the
Linux machine's included, which `test.yml` does not use. The one gate in GitHub is the approval
button, already at its strictest (`all_external_contributors`): approving a fork's run means
running it on these machines unless its diff leaves `.github/` alone.

**`scripts/runner-job-started.sh` is the hook that refuses such a job on the machine.** The
runner runs the script named by `ACTIONS_RUNNER_HOOK_JOB_STARTED` before a job's steps. What
GitHub documents
([running scripts before or after a job](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/run-scripts)):
a `.sh` script is run with `bash -e` (or `sh`) as the runner user, it gets the default variables
and the event at `GITHUB_EVENT_PATH`, it has no timeout, and a non-zero exit fails the job.

- **A non-zero exit does not stop the job, so a refusal kills `Runner.Worker`.** This is read
  from the source of `actions/runner` (`StepsRunner.cs`) on 2026-12-23 and not from the docs,
  which say a failing hook prevents the job from running. The hook is an ordinary step that
  fails, and every later step is still asked its condition: one with `if: always()` or
  `if: failure()` runs, and so does an action's `pre:` script. The workflow's author chooses
  those, so for a hostile workflow `exit 1` alone stops nothing. The worker is the process that
  runs the steps and it is the hook's parent, so killing it ends the job; the listener then
  reports a crashed worker as a failed job (`JobDispatcher.cs`) and takes the next one.
- **Only the direct parent is looked at.** The tests run the script inside a runner's own job,
  so a walk up the ancestors would find that job's worker and kill it. It follows that the
  script has to be what `.env` names, and a hook that was there before is run _by_ it, through
  `RUNNER_GUARD_NEXT_HOOK`, not the other way round. When its parent is not `Runner.Worker`, a
  job it lets through says so in a warning, which is how to check an install.
- **It fails closed.** The kill is in an `EXIT` trap, so a failed command, or a signal before
  it has decided, refuses as a fork does. A canceled job or a job timeout does not signal the
  hook, whose condition is `always()`; a runner that is shutting down does. A push, a schedule and a manual run are let through, since each takes
  write access to cause. A pull request run (and `pull_request_target`, a review, a
  review comment) is let through only when `pull_request.head.repo.full_name` equals
  `GITHUB_REPOSITORY`, and a `workflow_run` only when its `head_repository` does. The name is
  compared rather than `fork` read, so a missing or null head repository is refused by the same
  line. **Every other event is refused**, `issue_comment` and `merge_group` included: a stranger
  can cause some, and no workflow here runs on any on a self-hosted runner. A new self-hosted
  workflow with another trigger has to add it to the script.
- **It takes no tool from the runner's `PATH`**, which holds directories the runner user can
  write. It sets `PATH=/usr/bin:/bin` and reads the event with the `jq` there: macOS 15 and
  later ship one, and on Linux it is the distribution's package. With no `jq`, pushes, schedules
  and manual runs still pass and every pull request is refused.
- **The workflow cannot set the hook's environment.** The runner gives a hook the `GITHUB_*`
  and `RUNNER_*` variables and its own process's environment, and not a workflow's `env:`
  (`JobHookProvider.cs`), so a fork cannot reach it through `BASH_ENV` or `PATH`.

**Installing it, which is Chris's to do, on every runner of both machines.** Take the script
from your own checkout of `main`, never from a runner's `_work` directory, which holds whatever
ran last. Run these as an administrator, not as the runner user.

```sh
# macOS (on Linux: -g root, and `sudo apt-get install jq` if /usr/bin/jq is missing)
sudo install -d -o root -g wheel -m 755 /usr/local/libexec/sigil-runner
sudo install -o root -g wheel -m 755 scripts/runner-job-started.sh /usr/local/libexec/sigil-runner/
ls -ld /usr/local /usr/local/libexec /usr/local/libexec/sigil-runner
/usr/bin/jq --version
```

Every directory that `ls` lists has to be owned by root and writable by nobody else; Homebrew on
an Intel Mac gives `/usr/local` to a user, and then the script goes somewhere that is root's.
Then in each runner's directory, in the file `.env`:

```
ACTIONS_RUNNER_HOOK_JOB_STARTED=/usr/local/libexec/sigil-runner/runner-job-started.sh
```

Where `.env` already sets `ACTIONS_RUNNER_HOOK_JOB_STARTED` (at least one runner has a
`job-started.sh`), replace that line with the one above and keep the old script as the next hook:

```
RUNNER_GUARD_NEXT_HOOK=/the/path/the/old/line/named/job-started.sh
```

It runs with `bash -e` and the runner's own `PATH`, only for a job that was let through, and its
exit status is the hook's. Restart each runner while it is idle: in its directory,
`./svc.sh stop && ./svc.sh start` (on macOS as the runner user without `sudo`, on Linux with
it), or restart `run.sh` where it is run by hand. The path in `.env` must hold no space: the
runner passes it to `bash` unquoted.

**Checking it.**

1. As the runner user, by hand. It has to print the `Job refused` line, then the `Job not
   stopped` warning (its parent is your shell), and exit 1:

   ```sh
   cd "$(mktemp -d)"
   echo '{"pull_request":{"head":{"repo":{"full_name":"stranger/sigil"}}}}' > event.json
   GITHUB_EVENT_NAME=pull_request GITHUB_REPOSITORY=cb1kenobi/sigil GITHUB_EVENT_PATH=$PWD/event.json \
     bash -e /usr/local/libexec/sigil-runner/runner-job-started.sh; echo "exit $?"
   test -w /usr/local/libexec/sigil-runner/runner-job-started.sh && echo 'WRITABLE, fix it'
   ```

2. Run a job on each runner and open its `A job started hook` step. It has to say
   `Job allowed: ...` and have **no** `Runner hook cannot stop a job` warning. No warning is
   what shows the parent check matches the real worker.
3. Once, to see a refusal on a real runner, which neither check above does: from a second
   account, open a pull request from a fork whose only change is a workflow that runs on each
   machine's labels and has one step, `run: echo ran` with `if: always()`. Approve it. The job
   has to fail with `ran` never printed. Close it afterwards.
4. After an update of the script, copy it again: nothing updates the installed copy.

**What it leaves open.**

- **`.env` is writable by the runner user**, and so are the runner's programs, its `.path` file,
  its service definition, `~/.jq`, which `jq` loads, and, with Homebrew, the `bash` the runner
  picks to run the hook. So the
  hook stops a job before the job runs anything, and does not protect a machine where hostile
  code has already run as the runner user: that code can take the hook out for the next job.
  `sudo chflags schg .env` (Linux: `sudo chattr +i .env`) stops the line being edited and not the
  rest, since the runner's directory is the user's. A machine that has run code it should not
  have is rebuilt.
- **A hook that does not start refuses nothing.** A wrong path, a script that was deleted or one
  the runner user cannot read fails the step, and the `always()` steps run. Check 1 and 2 after
  any change to the machine.
- **A refused job may not say why on GitHub.** The worker is killed with the hook's output just
  written, so the job can show only a crashed runner. The reason is then in the runner's
  `_diag` logs. Neither the kill nor what GitHub shows has been run on a real runner; the tests
  run the script under a process named `Runner.Worker`.
- **The runner downloads and unpacks every action a job `uses:` before the hook runs.** Nothing
  in them is executed, and a stranger's files are on the disk.
- **A refusal whose parent check fails stops nothing** (`ps` not answering, or a runner that
  one day puts a process between the worker and the hook). The warning on allowed jobs is the
  only sign.
- **This repository's own pull requests are let through**, a dependency bot's among them
  where one reaches the machine (below).

`packages/cli/test/runner-job-started.test.ts` runs the script over event files, under a fake
worker for the kill.

**A Dependabot pull request runs on the hosted image (SIG-1402).** Its branch is in this
repository, so the fork test let it through and no approval applies: a compromised release of a
development dependency ran on a machine that keeps its state and later runs `main`'s jobs, before
anyone had read the change. The token is read-only and secrets are withheld, so what it gained
was a place on the machine and not a way to publish. `runs-on` in `test.yml` now asks
`github.event.pull_request.user.login`, the pull request's author, which stays `dependabot[bot]`
after somebody else pushes to the branch, as `github.actor` would not. It costs three hosted
macOS jobs for each update, at a median of 14.4 minutes. What it does not cover: a merged update
is `main`, which runs self-hosted on the push and in every pull request after it, and these
updates have been merged within hours of opening; a `Benchmarks`
run somebody starts by hand on a Dependabot branch, which is that person's choice; a pull request
somebody else opens from a Dependabot branch; and another bot that pushes branches here, which
would need its own name. The job-started hook lets these through, being this repository's own.
`should keep a fork and a dependency bot off the self-hosted runners` in
`packages/cli/test/cli.test.ts` evaluates the expression over each event, and names the
jobs whose `runs-on` says `self-hosted`, so that a new one has to answer the same question; a job
that reached a machine by its other labels alone would not be listed.
