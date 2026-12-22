# `packages/sigil/src/form` — deliberate decisions

These are the decisions about this directory. Claude Code loads this file when
it works with files here; other agents should read it before changing anything
in this area. The root [AGENTS.md](../../../../AGENTS.md) holds the rules that
apply everywhere and still applies in full.

## Deliberate decisions — do not "fix" these

### A form's state: values, what was saved, checks and touched

`createForm()` and `touchOnLeave()` on `@ttylabs/sigil/form` (SIG-338), extracted
from `examples/settings/src/form.ts`, which SIG-293 wrote and left there until
something else wanted it. The settings screen and the login dialog are both
written over it, using different halves -- one saves and reverts, the other only
checks and submits -- and the example imports it from here now, with its own
behaviour unchanged and its own tests passing.

- **Its own subpath, `/form`, and not a component's.** It has no elements in it,
  so it is not under `components/`; it is a shape of signals, and a form that is
  not drawn by sigil's controls at all can still use it. What it imports is the
  signal graph and the owner tree -- `createEffect()` from `renderer/owner.js`,
  not from `renderer/index.js` -- and `Element` as a type only. Measured as of
  this change: 12,984 B over five modules, which is `signals` plus the owner,
  against `app` at 231,980 B; the ceiling in `test/dist.test.ts` is what stops an
  import of the renderer's index, a component or the terminal from joining it
  unnoticed. Chris's decision on the ticket (2026-11-17) was `/form`, a subpath
  of its own.

- **`touchOnLeave()` comes with it, with the signature it had, and takes no
  router.** It is the one part that reads the focus, and what it needs of it is
  `FocusSource`, a shape -- `{ get(): Element | undefined; onMove?(listener) }`,
  which `input.focus.current` is -- so the published type names that and not
  `InputRouter`, which would have put the input stack in the entry. It is called
  in a component body and the owner disposes it (see the next entry for how it
  listens). The reason it exists at all is unchanged from the example:
  `TextField` owns `onFocusChange` and refuses it in `props`, so a field's
  leaving is read off the router. A control that is not in the map it is handed
  is nothing to touch, and arriving never touches: touched means _left_ once,
  because an error that appears at the first key is about a value nobody has
  finished.

- **Every field left is touched, however many moves land in one frame, and that is
  a listener and not an effect (SIG-1371).** `touchOnLeave()` was an effect over
  the focus signal, which keeps the last element it saw and touches that field when
  the focus has moved on. An effect runs at most once per frame, so it compared the
  focus of one frame with the focus of the next and saw none of the moves between:
  **out and back** (email, name, email) never touched the email, and **through**
  (A, B, C) touched A and never B -- which a fast Tab-Tab produces, and which left
  B's error hidden until B was focused and left again. Keystrokes were never lost,
  since a key reaches the focused control as it is read; what was lost is the
  `touched` flag, which decides when an error first shows. Chris's decision was
  that a fast typist must lose nothing, so every field left is touched.

  The focus ring writes `current` once per move, synchronously, so every move is
  visible at that moment and the effect was the only thing discarding them.
  `input.focus.current` is a `FocusSignal` (`src/input/focus-ring.ts`): the `State`
  it was, plus `onMove(listener)`, called once per committed move with the element
  that had the focus and the one that has it, and returning its unsubscribe.
  `touchOnLeave()` subscribes and hands the unsubscribe to `onCleanup()`, so the
  owner disposes it as it disposed the effect. **This entry still imports nothing
  from `input/`**: `FocusSource` is declared here as a shape, `onMove` is optional
  on it, and the ceiling in `test/dist.test.ts` did not move.

  What a bare `{ get() }` gets is **today's behaviour, documented as a limit**,
  and the published signature did not change: a source with no `onMove` is read in
  the effect, once per frame, and a field the focus passed through between two
  frames is not touched. Refusing it was the alternative and would have broken a
  signature for a caller (a test double, a focus of an app's own) the ticket's
  analysis did not need broken; a source that can say it has `onMove`, and one that
  cannot is told so in the type's own words. The effect path is kept exactly as it
  was, and `should leave a source with only get() read once per frame` pins it, so
  nobody mistakes it for the supported shape.

  Where the listener is called is the ring's `then` step, after `current` names the
  new element and before the scroll into view and any `onFocusChange`: it reads the
  committed focus, and what it writes is an ordinary write. See "A listener at each
  move of the focus" in `packages/sigil/src/input/AGENTS.md`. `touch()` is idempotent,
  so touching a field again on every leave costs nothing, and arriving still touches
  nothing: touched means left once.

- **`touchOnLeave()` returns what stops it, and has no owner rule of its own
  (SIG-1375).** It was `void` and handed its unsubscribe to `onCleanup()`, which is
  `current?.addCleanup(fn)` and does nothing with no current owner -- so a call
  outside a component body subscribed for ever, touching the fields of a form
  nobody drew and holding the form and the field map alive, and said nothing. The
  subpath invites that caller (a form "not drawn by sigil's controls at all"). The
  rule it follows is the one `createEffect()` already has, and it is the only rule
  to follow: with no owner `createEffect()` is not refused -- it runs through the
  default effect and returns the disposer, which is the caller's to call
  (`createEffect()` in `src/renderer/owner.ts`, and "`effect()`/`resource()` and
  `createEffect()`/`createResource()` are two families" in
  `packages/sigil/src/signals/AGENTS.md`). So `touchOnLeave()` returns `() => void`
  on both paths, `void` to a function breaks no caller, and **nothing refuses**: a
  coded diagnostic would have been a second rule for the same situation, and a
  refusal would have broken the test double and the app-owned focus the entry above
  keeps working. Under an owner the owner calls the same function at disposal and
  the caller needs not; calling it as well is harmless. `createEffect()`'s disposer is
  idempotent, and on the `onMove` path `touchOnLeave()` guards the source's unsubscribe with a
  flag so it is called once, rather than asking every `FocusSource` to survive a second call:
  the custom sources this subpath is published for are the ones most likely to unsubscribe with
  `splice(indexOf(fn), 1)`, which on a second call takes the last listener instead.
  One difference is left: a caller's stop on the `onMove` path leaves its closure in the
  owner's cleanups until the owner goes, where `createEffect()`'s disposer takes itself off the
  owner, and only `onCleanup()` could change that. `onCleanup()` itself is **unchanged** and does not say so under
  `DEBUG`: it would reach every caller, `onCleanup()` with no owner is
  the legitimate way a helper written for both situations behaves, and the renderer's
  AGENTS.md records no decision for a warning there. Pinned by the five
  tests under `touchOnLeave over the router focus (SIG-1371)`: one per path with no owner, one
  for stopping twice on each path, and one over a custom source whose unsubscribe does not
  survive a second call. The `onMove` ones subscribe another listener first and check it
  still hears every move after both stops, because a second unsubscribe that goes wrong does
  so silently: it takes some other listener rather than throwing.

- **The error line is the app's, and is not published as an element.** `Problem`
  in the example is one text node over `field.message`, which is already the
  contract -- the error once the field is touched and `''` before -- and where the
  row goes is the form's layout: the settings screen reserves one under each
  field and puts the first error in a bar beside Save, while the login dialog
  lays out its own. A published element would be one opinion about a layout two
  callers already differ on, and it would put a component, and the renderer behind
  it, in an entry that has neither.

- **Enter and the default action are the dialog's, not the form's, and a second
  look at both callers (SIG-835) did not change that.** The login
  dialog's Sign in `disabled` reads `valid` and its own `busy`, its `onPress`
  validates and stays open on a refusal, and the password field's `onSubmit`
  takes Enter first and calls `touch()` with no key so an invalid Enter says why.
  All three are what `touch()`, `valid` and `commit()` already say, and the part
  that is left is which control Enter belongs to and whether the dialog stays
  open -- which is the dialog's. A published `Form` element that owned them would
  have to own the focus order, the busy state and the refusal's wording as well.

  SIG-835 asked again once the settings screen was read beside the login dialog,
  which is the second caller the decision was waiting for, and the answer is that
  the two do not share the halves a `Form` would own. **Enter** reaches the
  settings screen as an Enter no control took, at the root's `onKey`, and reaches
  the login dialog through the password field's `onSubmit` -- while the user
  name's `onSubmit` is not a submit at all but a move to the next field. **The
  default action** is a `Button` in the screen's bar and an entry in `openModal()`'s
  `actions`, which is outside the body a `Form` would wrap, so the element could
  not mark it. **Busy** is the login's own `State` over a _sign-in_, which is not a
  `commit()` -- the dialog never calls one -- and the settings save is synchronous
  and has no busy at all. What both do share is `if (!form.valid.get()) {
  form.touch(); return; }`, four lines over two members that already say it. An
  element over that would be a wrapper with two callers' differences as props,
  and is not published. Revisit when a caller wants Enter and a default button
  inside one subtree and asks for exactly the half the others do not.

- **`follow()` is gone, and nothing replaced it here.** A derived `disabled` is a
  function handed to the control (SIG-334): `disabled: () => !form.dirty.get()`.

- **There is still no second caller, and this ships anyway.** The ticket's
  decision of 2026-11-17 was to keep the state in `examples/settings` until the
  dashboard (SIG-297) or an app from `sigil new --tui` used it, and the ticket was
  then taken up before either did. Both halves of its one caller are the evidence
  there is, and the example rewritten onto the module with its own tests passing
  is the check that the extraction lost nothing. If a second app wants a different
  shape, this is the file that records what to weigh before changing it.

- **Values are an object of primitives, compared with `Object.is`.** A field that
  holds an object or an array is `changed` whenever it is replaced by an equal
  one, and there is no deep comparison; nothing in either caller wanted one, and
  adding one is a decision about what equal means for each type.

- **A check is synchronous, and an asynchronous one is a second kind beside it
  (SIG-836).** A `check` is read inside a `Computed`, which cannot await, so a
  check that has to ask something -- a user name that is taken -- goes in
  `createForm()`'s third argument, `{ asyncChecks }`, and is a `createResource()`
  over the field. What the ticket left to settle:

  _`valid` is false while a check is pending._ A value nobody has checked is not a
  value anybody has called good, and the other answer -- valid until told
  otherwise -- would enable Save and then disable it again when a slow "taken"
  lands, which is the worse flicker. `errors` does not list a pending field,
  because nothing is wrong with it yet; `field.pending` and `form.pending` say
  that something is being asked, and drawing "Checking..." under the field is the
  app's, like the error line. A sync-only form's `pending` is always `false`, so
  nothing that reads `valid` changes.

  _`commit()` is as unconditional as it was._ It never looked at `valid`, and it
  stays a synchronous `V`; the caller's `if (!form.valid.get())` guard is what a
  pending check now trips, which is why the answer needed no new mechanism. A
  submit that fires while a check is pending therefore does nothing visible --
  the form refuses, `touch()` has no message to show -- and **waiting for the
  check** is not written: it would be a `Promise` over an effect that has to be
  disposed when the form is, and no caller has asked. Left as a follow-up.

  _An answer is kept for the value it was asked about._ The resource holds its last
  answer across a load, and for the frame between a key changing and the effect
  that starts the next load it says it is idle, so `pending` is "the answer in
  hand is not for the value now", compared with `Object.is`, and not the resource's
  `pending()` alone. Without the comparison a field was briefly valid with the
  old value's "free". The same rule ignores a held answer while a load for that
  value is in flight again -- away and back before the other answer landed.

  _The synchronous check goes first, and the saved value is not asked about._ A
  value its own check refused is not sent anywhere, so the server is never asked
  whether an empty user name is taken; and a value equal to what was saved is not
  asked either, which is what makes a form open without a request for the one
  value that is certainly the person's own. The cost is that a saved value that
  has since gone bad is not noticed until it is edited, and a check that needs to
  run on open is the caller's to run.

  _A check that throws has failed, and says why under the field._ The resource
  holds an error quietly, which would leave the field pending for ever and the
  form not valid with nothing said, so the load catches and the message is the
  check's own: `error.message`, or "Could not check this value" for a bare
  rejection. A refused connection is therefore not a pass. An `AbortError` from
  a superseded request is never read, because the resource drops what a
  superseded load answers whatever it was.

  _The check is handed the value and a signal, and nothing else._ Not the other
  fields: the answer is kept for one value, so a check that read a second field
  would be answering for a pair the form does not compare, and would go stale
  when the other changed. A check that depends on two fields is a synchronous one,
  or two keys of one. There is no debounce -- the signal aborts a superseded
  request, and a check that wants to wait first waits and looks at `signal.aborted`
  -- which is a decision for the app until two of them write the same timer.

  _It needs an effect, so it has an owner or it has `dispose()`._ Built under a
  component the owner disposes it; built outside one, as the login dialog's form
  is, the loads run in the default scope and `form.dispose()` stops them. A form
  with no asynchronous check makes no effect, and `dispose()` is then nothing. A
  disposed form is frozen like a disposed resource: what it held stays readable,
  and a value edited afterwards is pending for good, because nothing starts or
  settles its load.
  The entry's size grew by `signals/resource.ts`'s and `renderer/resource.ts`'s
  few kilobytes, which `test/dist.test.ts` bounds.
