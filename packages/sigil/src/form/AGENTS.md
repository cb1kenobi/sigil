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
  `{ get(): Element | undefined }` -- `input.focus.current` is one -- so the
  published type names that and not `InputRouter`, which would have put the input
  stack in the entry. It is an effect, so it is called in a component body and the
  owner disposes it. The reason it exists at all is unchanged from the example:
  `TextField` owns `onFocusChange` and refuses it in `props`, so a field's
  leaving is read off the router. A control that is not in the map it is handed
  is nothing to touch, and arriving never touches: touched means _left_ once,
  because an error that appears at the first key is about a value nobody has
  finished.

- **The error line is the app's, and is not published as an element.** `Problem`
  in the example is one text node over `field.message`, which is already the
  contract -- the error once the field is touched and `''` before -- and where the
  row goes is the form's layout: the settings screen reserves one under each
  field and puts the first error in a bar beside Save, while the login dialog
  lays out its own. A published element would be one opinion about a layout two
  callers already differ on, and it would put a component, and the renderer behind
  it, in an entry that has neither.

- **Enter and the default action are the dialog's, not the form's.** The login
  dialog's Sign in `disabled` reads `valid` and its own `busy`, its `onPress`
  validates and stays open on a refusal, and the password field's `onSubmit`
  takes Enter first and calls `touch()` with no key so an invalid Enter says why.
  All three are what `touch()`, `valid` and `commit()` already say, and the part
  that is left is which control Enter belongs to and whether the dialog stays
  open -- which is the dialog's. A published `Form` element that owned them would
  have to own the focus order, the busy state and the refusal's wording as well,
  and this app is still the only caller of that half. Left as a follow-up for a
  second dialog to ask for.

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

- **A check is synchronous.** It is read inside a `Computed`, which cannot await.
  An asynchronous check -- a user name that is taken -- is a `resource()` over the
  value (SIG-532, in review as this was written) whose result a check reads; it is
  a follow-up, not a part of this contract.
