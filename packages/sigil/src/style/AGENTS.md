# `packages/sigil/src/style` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Light and dark

Every default colour sigil shipped was a bet on dark, and there was nothing an
author or a theme could write to make one conditional.
`@media (prefers-color-scheme: light)` is what closes that, and the whole feature
is: get the value, put it on the media context, and let the cascade do what it
already does. `src/style/scheme.ts` is the synchronous half, the truthful half is
an OSC 11 reply through the query mechanism, and the framework sheet is where it
is proved.

- **Nothing new was invented, which is the point.** The feature is one media
  feature, one field on `MediaContext`, and one `if` in `holds()`. No new
  resolution path, no new precedence rule, nothing added to the matching engine --
  the same argument the utility layer is built on, and the reason this was a small
  ticket sitting behind a large one.
- **`MediaContext.colorScheme` is required, not optional.** Every other field on
  that interface is, and an optional one would mean `holds()` carrying a default
  that then disagrees with `DEFAULT_MEDIA`'s. What it costs is a type error at
  every literal in the suite, which is the change being visible rather than a
  problem: a context that does not say is a context that has not decided.
  `reducedMotion` is required for the same reason and paid the same cost, which is
  the precedent working rather than a second argument.
- **`DEFAULT_MEDIA.colorScheme` is `dark`, and that is a default rather than a
  guess at the terminal.** Dark because it is what every default colour in this
  library has always been a bet on, so making the constant anything else would
  change the meaning of every sheet already written against it. It is not where
  detection lives: a frozen constant that read the environment at import is the
  trap `getColorLevel()` avoids by detecting on first read, so the environment
  reaches a live cascade through `themedCascade()` and through the renderer
  instead.
- **A keyword feature refuses a range and refuses the bare form.** There is no
  order on `light` and `dark` for `min-`/`max-` to mean, and a feature that always
  has one of its values makes the bare `(prefers-color-scheme)` always true -- a
  rule inside one reads as conditional while being unconditional, which is worse
  than an error. Both are refused where they are written, which is the rule an
  unknown property in a stylesheet already follows. `MediaCondition.keyword` is a
  field of its own rather than a widened `value`, so nothing downstream has to ask
  which of the two a `number | string` is. There are two keyword features now --
  `prefers-reduced-motion` joined it in SIG-62 -- so `KEYWORD_FEATURES` carries the
  context field beside the values each one accepts, and the one `if` in `holds()`
  is a two-entry lookup rather than a second `if`.
- **The keyword is read in any case and the feature name already was.** The rule
  every keyword in this grammar follows: a property name and `inherit` are
  case-insensitive while a class is not, because one is a CSS keyword and the other
  is a name somebody chose.
- **`COLORFGBG`'s background is the last field, not the second.** The variable has
  two shapes in the wild -- `15;0` and `15;default;0` -- so reading field two gets
  `default` from rxvt and nothing from anybody. A field that is not a palette index
  is _no answer_ rather than a guess, which is the rule an empty environment
  variable already follows in the parser.
- **The palette-index table is a table, because the boundary is not where the
  arithmetic would put it.** `0`-`6` and `8` are dark, `7` and `9`-`15` are light:
  `7` is white and light, `8` is called bright black and is a dark grey, so
  anything written as `bg < 8` is wrong about both of them.
- **It is the floor and never the answer, because it is notoriously wrong under
  tmux.** A multiplexer passes through whatever was in its own environment when the
  _server_ started, which is whichever terminal happened to launch it rather than
  the one attached now -- and the variable is frequently stale or absent besides.
  Being wrong until the reply lands is the price of having a synchronous answer at
  all, which is the same trade the colour level already makes.
- **`SIGIL_COLOR_SCHEME` is the user's override, and it settles the ticket's open
  question in four places rather than two.** Yes, there is an explicit override, and
  it is the user's as well as the app's -- `NO_COLOR`'s direction. The order is
  `Renderer.setColorScheme()`, then `RenderOptions.colorScheme`, then
  `SIGIL_COLOR_SCHEME`, then an OSC 11 reply, then `COLORFGBG`, then dark, and each step down is less specific knowledge about the
  same question. An app is on top because it may be _painting its own background_,
  so a named scheme is a fact about its output rather than a guess at the terminal.
  The user is next because what they are correcting is the detection. The reply is
  the terminal itself. `COLORFGBG` is what some terminal put in the environment
  once, which under tmux may not even be this one. A value that is neither `light`
  nor `dark` falls through rather than deciding, because a variable somebody
  exported wrong should not be a decision. Namespaced on purpose: there is no
  cross-tool convention for forcing a scheme the way `NO_COLOR` is one for colour,
  so an unnamespaced name would be claiming a standard that does not exist.
- **The two variables are read by two functions, because one function put the reply
  above the override.** `schemeFromEnv()` reads both and is the right call for
  `themedCascade()` and `renderToString()`, neither of which has a reply to order
  against. A renderer does, and reading both through that one call left
  `SIGIL_COLOR_SCHEME` _inside_ the term that sat under the refinement -- so a
  terminal reporting a black background overrode a user who had said `light`, which
  is the override failing at the one job it has. `forcedScheme()` and
  `schemeFromTerminalEnv()` are the halves, and `readMedia()` puts the reply between
  them. Found by review, and pinned by six tests that walk the chain a source at a
  time.
- **The first background reply that can be _read_ wins, which is not the first.** A
  terminal may legally answer `white`, and giving up there would throw away a second
  reply that does say something -- so an unreadable reply does not close the
  question while a readable one does. It falls out of the guard rather than needing
  anything after it: the branch is only entered while nothing has been read, so
  there is never a value for an unreadable reply to overwrite. A `?? background` was
  written and taken out again, because a line that can be deleted with the suite
  still green reads as load-bearing and is not. What was actually wrong was the
  comment, which said the first reply wins.
- **The `#` form is four widths, not one.** X11 defines `#RGB`, `#RRGGBB`,
  `#RRRGGGBBB` and `#RRRRGGGGBBBB`, and each digit group is a fraction of its _own_
  full scale exactly as in `rgb:` -- so `#fff` is white rather than `#0f0f0f`, and it
  goes through the same `scale()`. Written as one group of 3, 6, 9 or 12 digits split
  in three afterwards, because four alternations of three capture groups is one rule
  said four times. A width that is not a multiple of three is refused.
- **`rgb:8/8/8` and `rgb:08/08/08` are different colours, and that is the spec.**
  136 and 8. One hex digit is a fraction of fifteen, not an eight-bit channel, which
  is surprising enough to pin with a test of its own -- and it is the same property
  that makes the scaling right rather than a quirk of it.
- **A reply is recorded whatever it says, including when it agrees with what is
  already on screen, and that was the bug.** A reply was stored only where it
  _differed_, so a terminal answering light while `COLORFGBG` already said light left
  nothing behind -- and the next resize, once that variable had gone or changed, fell
  through to `COLORFGBG` and then to dark over a terminal that had told us the
  answer. Which is the shape of the whole ticket: the reply is the truthful source
  and the variable is the stale one, so the truthful one has to be the one that is
  kept. `should record a reply that agrees, so a lower source cannot replace it` is
  the guard, and what it does after the reply is delete `COLORFGBG` and resize --
  which is what a tmux client reattaching looks like.
- **Whether a reply is a _change_ is a question about the whole chain, which is why
  `scheme()` is asked twice.** Comparing the reply to `cascade.media.colorScheme`
  gets it wrong in both directions: it misses the agreeing case above, and it spends
  a full re-match and a repaint on every probe for an app or a user who sits above
  the refinement and whose answer therefore cannot move. Asking the chain before and
  after recording is one mechanism where two guards used to be, and it deleted the
  `opts.colorScheme === undefined` conjunct that had been standing in for half of it.
- **An app can change the scheme at runtime, and the choice sits above every
  detected source (SIG-461).** A theme that paints a light page over a dark terminal
  is a light scheme whatever the terminal is, and the renderer read the scheme once,
  so every `prefers-color-scheme` rule was answering for the terminal while the
  screen was the theme's. A component that reads the scheme from its own options
  rather than from the media context is not reached, and `qrcode()`'s polarity was
  one until SIG-604: an unpinned `qrcodeView()` now holds both polarities and lets
  `@media (prefers-color-scheme)` pick, while the string `qrcode()` is a snapshot.
  `Renderer.setColorScheme(scheme | undefined)` is the whole API: the top of the
  chain, above `RenderOptions.colorScheme`, because it is the app's decision taken
  after the option, and `undefined` takes it back to what the chain below says --
  option included, a reply recorded in the meantime included. A variable of its own
  rather than a write to `opts.colorScheme`, so that clearing has something to
  return to. It publishes through `publishMedia()`, which is the path a resize and a
  `detect()` reply already take -- a full re-match, a layout and a repaint -- and
  asks the chain before and after, as `detect()` does, so naming the scheme already
  in force costs no frame. A method on the renderer rather than a signal option:
  an app that wants it reactive writes the effect, as the dashboard does over its
  theme, and the renderer stays a thing that is told. Not on `App`, which has
  `view` for everything about the renderer. Pinned by `changing the scheme at
  runtime` in `test/renderer/renderer.test.ts`, which restyles an element through a
  `prefers-color-scheme` rule and sees the next frame differ.
  It cannot be called before the renderer exists, so an app that _starts_ on a
  non-terminal scheme paints its first frame in the terminal's: it passes
  `colorScheme` to `runApp()` as well. The dashboard starts on System, so it is not
  affected.
  What it does not do is make a palette index right on a page the app painted: the
  framework's roles are the terminal's own colours, chosen for the terminal's
  background, so a theme that paints its own page still states its role colours.
  The scheme-aware halves cover what the framework sheet has one for -- the muted
  role, the text field and the debug pane -- and a theme gets the rest only by the
  framework growing more of them.
  A `transition: color` animates across the change, through the frame's ordinary
  restyle and not through `animator.touchMedia()`, which only re-decides whether
  motion is allowed: pinned by `a color transition across a change of color scheme`
  in `test/renderer/animation.test.ts` (SIG-605).
  The same test file reads the **painted** cell as well as `node.style` (SIG-622):
  the animator hands the frame the mixed style, and it is the frame's `needPaint`
  term for `animated.paint` that gets it onto the canvas, so a computed style alone
  cannot say the screen moved. Measured by dropping that term: the `node.style` test
  stayed green and the painted-cell test failed. The rule has to be on the `text`
  itself, because an animated value is presented rather than inherited.
- **The renderer owns the live media context, so a scheme set on a cascade alone is
  lost.** `render(App, { cascade: themedCascade({ colorScheme: 'light' }) })` with no
  `RenderOptions.colorScheme` has that light context overwritten by the first
  `readMedia()`. That is the renderer's rule rather than an oversight -- one thing
  decides what the media queries are asked about, and a cascade handed in is a set of
  sheets rather than a set of answers -- and `mountLive()` is the path that gets it
  right, by passing the scheme to both.
- **A tmux passthrough wrapper is not unwrapped, and that is unverified rather than
  decided.** A review round claimed tmux answers OSC 11 wrapped in
  `DCS tmux; … ST` with the inner escapes doubled, which would mean the reply is
  read as an unrecognised control string and thrown away. That does not match what
  `allow-passthrough` is for -- it is about what an application sends _out_ through
  tmux, not about what comes back -- and it was not verified, so nothing was written
  against it. It is exactly the question `terminal-probe.mjs --detect` exists to
  settle: run it inside tmux and read what came back, byte for byte, off the reply
  list it prints. Implementing an unwrapper on an unchecked claim would be inventing
  a parser for a shape nobody has seen.
- **Luminance is BT.601 and deliberately not the Oklab the degrader uses.** The
  two are asking different questions: the degrader needs perceptual _distance_
  between two colours it is choosing between, which is where Oklab is measurably
  better, and this needs one scalar against a midpoint, where a second colour-space
  conversion buys nothing and costs a reader another thing to hold. The midpoint is
  half of full scale rather than a number fitted to a handful of terminal themes --
  a fitted threshold is wrong about the next theme -- and the test pins the
  _property_, that the boundary sits at half, so a change to how brightness is
  computed fails for the right reason.
- **The components are sixteen bits per channel and are scaled, not truncated.**
  `rgb:RRRR/GGGG/BBBB` is what xterm specifies and what nearly everything writes,
  and truncating to the first two digits happens to be right for `1c1c` only by
  luck: a terminal answering `rgb:1/2/3` is answering in _one_ digit, where `f` is
  full scale, and truncation reads that as almost black. Each component is a
  fraction of the full scale its own digit count implies, which is the one reading
  right for all four widths, and it is rounded rather than floored because the
  midpoint sits between two values.
- **An X11 colour name is no answer rather than a guess.** A terminal may legally
  answer `white`, and resolving one needs a database this does not have -- so
  `parseReportedColor()` returns nothing and the environment's answer stands, which
  is the same shape as a terminal that said nothing.
- **The first background reply wins.** A terminal answers a question once, so
  anything after it is somebody else's answer to the same one -- tmux again, for the
  same reason the version reply has an entry about it. The _colour level_ refines
  off any version reply because refinement only raises there and the permissive
  reading is safe; a scheme has no such asymmetry, so the nearest answer is the one
  taken.
- **`DetectOptions` takes a `colorLevel` and deliberately takes no
  `colorScheme`.** The level one is the _floor a reply may raise_, which is a thing
  a caller can sensibly name; a reply does not raise a scheme, it replaces one, so
  there is no floor to pass. A caller who wants to state the scheme states it to
  `render()`, and passing it here is an excess property TypeScript refuses rather
  than an option that is quietly ignored.
- **A reply beats the environment and a caller beats both, which is the opposite
  way round from the colour level.** That looks inconsistent and is not.
  `opts.colorLevel` is what `mountLive()` fills with `ansi.level` -- the
  environment's own guess wearing the caller's clothes -- so a reply has to be able
  to beat it or no built-in could ever be refined. Nothing fills `opts.colorScheme`
  in on a caller's behalf, so naming one is a _statement_ about what the output is
  drawn against rather than a guess at the terminal, and a reply does not overrule
  it. And the scheme needs no floor of the kind a level of zero is: there is no "no
  scheme", and what the terminal says about its own background is better evidence
  than a possibly-stale variable by definition.
- **`themedCascade()` sets the media context rather than leaving it frozen.** That
  is the one place every built-in's cascade comes from, and the scheme is free to
  learn there: an environment read, no round trip, available before anything
  mounts. Without it `table()` and the help screen would resolve the framework
  sheet at `DEFAULT_MEDIA` and a light terminal would get the dark half -- the bug
  this feature is for, arriving through the door nobody was watching.
- **`renderToString()` takes a scheme and never goes and asks for one.** A string
  being built has no screen, and the media queries are the caller's apart from the
  width and the colour depth this call is the authority on. When nobody says, the
  cascade's own answer stands -- which for `themedCascade()` is what the environment
  knew and for a bare `Cascade` is the frozen dark -- and the context is put back
  exactly as it was found, which is the rule that path already keeps.
- **The framework sheet's light half is three rules, and its size is the finding.** Every colour in that sheet is a palette index, and the basic sixteen
  are whatever the user's terminal theme says they are -- so there is nothing in
  them to fix conditionally, which is the rule working rather than a gap, and it is
  also exactly why an _app_ or a _theme_ needs this: a `#666` somebody wants for
  de-emphasis is legible on one background and invisible on the other, and nothing
  about the sixteen helps there. What does not follow the theme is **`dim`**. SGR 2
  is rendered by blending the foreground _towards the background_, so on a dark
  terminal dim grey sits on black and on a light one it sits on white, and the
  second is the unreadable parenthetical the ticket names. The light half carries
  the de-emphasis on `gray` instead -- palette index 8, which a light theme renders
  dark because it has to render _text_ in it -- so it is still the user's own colour
  and it is still legible. Conservative deliberately: the states, the symbols and
  the bars are left alone, because a palette colour is already right for them and
  changing one would be inventing a problem.

  It is **one** rule for the de-emphasis rather than the five declarations this
  entry used to record, and the role vocabulary is what collapsed it: `dim` is
  `.sigil-muted`'s now, so the one place a light terminal needs a different answer
  is the one rule that says it -- where before it was `.sigil-help-note`,
  `.sigil-prompt-hint`, `.sigil-prompt-answer`, `.sigil-choice-hint` and
  `.sigil-decrypt-cipher` each saying it separately, which is five chances to leave
  one out. That is the argument for the roles stated as a number.

  The second rule is the debug overlay's **background**, which is the one thing in
  this sheet that is not a foreground: index 0 on a dark terminal and index 7 on a
  light one, because the text in that pane is the terminal's own default foreground
  and what it needs behind it is whichever background that foreground was chosen to
  be legible against. Still a palette index, so it is still the user's own colour.

  The third (SIG-218) is the text field's background, for the same reason the
  second is there: index 8 behind a field is the grey that stands apart from a dark
  terminal's background, and on a light terminal it is a dark slab under dark text,
  so the light half says 7. It is not the overlay's pair because it answers a
  different question -- distinct from what is around it rather than opaque over it --
  and index 0, the overlay's dark answer, is the terminal's own background in most
  dark themes. Measured under "A text field at rest" in `src/components`.

- **`FRAMEWORK_CSS` is a template literal, so it holds no backtick and no
  `${`.** Written down because the failure is not local: a backtick in a comment
  inside that string ends the sheet, and what `tsc` then reports is a syntax error
  twenty lines further down than the character that caused it. Cost one round.
- **`dark:` and `light:` are utilities now, and the line that said otherwise moved
  with them.** AGENTS.md said "not `dark:` -- a terminal has no such mode", and it
  was true until it was not: a terminal has a background, the cascade reads it as
  `prefers-color-scheme`, and the variant is that query said the way people already
  know how to say it. The comment in the generator and the table under it had to
  change together, because a comment saying a feature does not exist, over a table
  that could have generated it, is the shape of stale nothing in a build catches --
  and `should have the ones a terminal can have and not the ones it cannot` had the
  old sentence written into it as an assertion, which is what made this a
  three-place edit rather than a one-place one. Nothing committed changed: the
  committed sheet is the base set, printed with `variants: false`, for the reason
  already recorded -- the variants are 4,996 rules and 7.29ms against the base
  set's 383 and 0.63ms. `hover:` is generated like the rest since SIG-527.
- **The startup measurement was taken again on a quiet machine, and it is the one
  worth quoting.** The figures under "Asking the terminal what it is" in
  `src/terminal` were interleaved but taken while something else was
  compiling, so the absolutes were inflated by three or four times and only
  the delta meant anything. Re-run with the machine idle, over the same fifty
  interleaved pairs, and comparing the binary from before either ticket
  against the binary with both: `--version` is min 24.5ms / p25 25.9 / median
  26.3 before and 24.6 / 25.6 / 26.3 after, and `--help` is 39.3 / 40.5 / 41.4
  before and 39.8 / 40.7 / 41.6 after. Identical, and worth recording for a
  second reason -- those absolutes land on the 24.3ms and ~40ms this file
  wrote down for `--version` and `--help` a long time ago, which is the first
  time either number has been independently reproduced.
- **`terminal-probe.mjs --detect` prints the background and the scheme, because
  that is the claim only a terminal can settle.** A test can assert what
  `rgb:fdfd/f6f6/e3e3` is read as; nothing in a test can say whether _your_
  terminal answers OSC 11, what it answers, or whether the scheme that comes out
  matches what you are looking at. The probe says so in as many words, including
  that a `COLORFGBG` disagreeing with the reply is the variable being stale rather
  than the reply being wrong.

### A quiet axis: one place that decides whether anything may draw

Half of what a `--json` flag is for has nothing to do with JSON -- it is
suppressing everything else, and that is worth having on its own.
`src/style/output.ts` is the fold, `createSinkCanvas()` is what stops the bytes,
`src/parser/quiet.ts` is the flag, and `packages/cli/src/report.ts` is the
toolchain's one reader.

- **Nothing new was invented, which is the point.** The feature is one more
  source folded into the place that already folds the motion preference, one
  value added to what that fold answers, and one backend. No new resolution path
  and nothing a component asks for itself -- which is the argument the colour
  scheme and the utility layer are both built on, and the reason this was a small
  ticket sitting behind a large one.

- **`live`, `reduce`, `quiet` are three states rather than a boolean, because
  reduced motion and quiet are different _answers_ from the same components.**
  Reduced motion means an animation that has **already finished** -- the spinner
  draws its final frame, the bar prints its percentage, the typewriter prints the
  whole string -- which is exactly right for a CI log and exactly wrong for a
  script that asked for nothing. So `OutputLevel` is ordered by how much reaches
  the screen, and `resolveMotion()` came out of `motion()` so that the quiet fold
  reads the motion fold rather than reimplementing its three sources.

- **Collapsing `(live, motion)` into one level fixed a latent defect, which is
  the clearest argument for the fold there is.** The spinner's tick read `live`
  -- the raw terminal fact -- where every other component read the resolved
  answer, so `SIGIL_REDUCED_MOTION=1` **on a terminal** left it spinning at
  eighty milliseconds a frame, which is the one thing that variable exists to
  stop. A pipe hid it, because there `live` is false and the two readings agree;
  it took a terminal with the preference set to separate them. Two readers of one
  rule, found by writing the fold rather than by a report.

- **The screen is a ceiling rather than one more opinion, which is why the last
  two sources are an `||`.** `live` means frames get repainted in place and a
  pipe has nowhere to repaint, so nothing can ask for animation into one -- the
  same asymmetry `refineColorLevel()` is written down for, where a reply may
  raise a level and never lower it off the floor a pipe produced. It is what
  keeps a forced `reducedMotion: 'no-preference'` from writing a line per reveal
  step into a log file, and it answers the ticket's fourth question: the three
  states need an order, and a non-TTY sets the ceiling at `reduce` while `quiet`
  sits under it where anybody asked.

#### Quiet is a backend, because a backend is what decides bytes

- **The sink is not the first thing to reach for and the two cheaper shapes were
  each measured wrong.** Returning an **empty tree** from the build looks like
  the smallest change and leaves a line behind: `mountLive()` writes `"\n"` at
  construction to reserve the row, measured, so a quiet spinner printed a blank
  line per mount. **Not mounting at all** is worse than a line -- `await
  decrypt(text)` is settled by an effect created inside the build, so a mount
  that skipped the build never resolves it and the promise **hangs**, also
  measured. What a component needs in order to finish is to be _told the level_,
  which every built-in already reads as "do not move", so a quiet component takes
  the same path a piped one takes and ends at once.

- **So the tree is still built and its effects still run, and that is not
  waste.** It is what makes a quiet run work at all. What a quiet frame costs is
  a layout against one cell and no paint, and what stops the bytes is the absence
  of a `terminal.write()` anywhere below.

- **A real `Canvas` is kept rather than faked**, because the renderer reads
  `canvas.cells` and `canvas.stats`, and a canvas that lies about its own size is
  a worse thing to hand it than one row of nothing. `active`, `isLive` and
  `origin` all say what is true -- nothing is on screen -- and `locate()` answers
  `false` rather than waiting a round trip for a report about an origin there is
  none of.

- **`render()` invokes no draw, and that half needed its own input.** The
  guarantee is that no method writes through the terminal; the emptiness of the
  canvas is a second guard that was **covering for it**. A sabotage writing
  `canvas.toString()` from `render()` or from `present()` survived, because the
  draw is never invoked so the canvas is blank so the write is the empty string
  -- two guards covering for each other, which is the shape this file records for
  `eaten` and for the `claimed` set. A canvas painted **by hand** separates them,
  and `present()` is the one member only that can reach: the renderer calls
  `render()` and `done()` and never `present()`, measured, so the interface's own
  documented second mode -- "paint it directly and call `present()`" -- is an
  app's path rather than the framework's.

- **What it leaves is `painted: needPaint` true for a frame nothing painted**,
  which a `gatherStats` consumer would read as one. Written down rather than
  fixed: a quiet run has no audience for frame stats either.

#### The three lazy facades write through the terminal, and `mountLevel()` is why

- **`write()` is "a line that stays, above the frame", and with nothing mounted
  there is no frame** -- so the spinner, the typewriter and the decrypt wrote
  straight through the terminal, which bypasses the backend and therefore the
  fold. Reproduced as `"leaked\n"` on all three. Found by the first review round.

- **The second shape is the common one**: `settle()` clears `mounted`, so every
  `write()` after a `succeed()` takes the unmounted branch. A quiet spinner that
  finished and then wrote a line leaked it.

- **So `mountLevel()` is the same fold asked without mounting**, with the same
  inputs `mountLive()` resolves from -- which is the thing that makes it one
  mechanism rather than a second guard: a caller that assembled the inputs itself
  would be the drift this axis exists to remove.

- **It costs 10.2ms per 100,000 calls, and 94% of that is one `process.env`
  read.** Which is the more useful fact than the number: `mountLevel()` passes no
  `env`, so `forcedMotion()` reads `process.env.SIGIL_REDUCED_MOTION`, and
  `process.env` is a proxy over the real environment where each property read is a
  host call. Measured over 100,000 calls after 200,000 of warm-up, five timed runs
  each -- `mountLevel({ terminal })` is **10.17ms** and `resolveOutput({ live:
  false })` is **10.04ms**, so the fold is all of it; the same call with an
  explicit `env: {}` is **0.75ms**. Three fresh processes agree to within half a
  millisecond.

  Written out because a review round could not reproduce the figure and got about
  a millisecond, which is what the last row is: a measurement of this fold that
  passes an `env` is measuring something the real call path does not do. It is
  nothing either way -- the question is asked once per `write()`, and nothing
  writes a hundred thousand lines -- and the shape is worth knowing before
  somebody puts the fold inside a loop.

- **`createProgress` is the one facade that mounts eagerly, so it needs the gate
  twice.** A bar built **before** the request leaked `"Uploading 0%\n"` and every
  update after it; gating `draw()` and `write()` reduces that to the single
  construction frame, measured. Deferring the mount was the obvious fix and is
  refused by a measurement: it deletes the `0%` line a loud bar prints at
  construction, which is a byte an existing app gets today.

- **A mount's level is resolved once, so those gates can only suppress.** Which
  is the recorded design read in the other direction, and it cuts one way: a
  component built **under** a request holds the sink for its life, and lifting the
  request does not start it drawing -- measured, a bar built quiet and then handed
  a `setQuiet(undefined)` goes on writing nothing even where the fold now says
  `reduce`. Right for the lifecycle an app has, one `main()` and one request with
  every component built inside `run()`; what reaches it is a caller lifting the
  request mid-run, which is a test's teardown or a demo. Re-resolving per frame
  would mean swapping a backend out from under the renderer, and nothing has
  asked. Found by the fourth review round and pinned, so it is a decision rather
  than a surprise.

- **`done()` and `stop()` are deliberately not gated, because giving the terminal
  back is not progress.** The inline backend's teardown writes a newline and shows
  the cursor, and `stop()` erases the region and shows it -- and a quiet run that
  left the cursor hidden is the terminal-eating failure `Terminal.restore()` is
  written for. Measured on a terminal for a bar built loud and then asked to be
  quiet: `stop()` is eleven bytes of erase-and-show and `done()` eight of
  newline-and-show, and neither is a percentage or a label. The erase is also what
  takes the construction frame the entry above calls residue back off a screen,
  which is the better answer rather than a cost. `draw()` is gated and the mount's
  own teardown is not, which is one line of asymmetry that needed saying.

#### A result is not a progress report

- **The line is between what a command says and what it says while working**, and
  it is written on `output.ts` where a reader looks for it. `sigil check`'s
  diagnostics are the answer to the question it was asked, and a quiet mode that
  swallowed them would make the command useless; its summary is a report about
  work done. So an error survives, `--help` survives, a `table()` survives, and a
  prompt survives.

- **It is `mountLive()`'s rule and never `render()`'s**, which is where the line
  falls on the drawing side. `mountLive()` is exactly the set of things that draw
  _beside_ an answer; `render()` is an app drawing its own tree, which **is** the
  answer -- a full-screen app is the program, and blanking one because a script
  wanted data on stdout would be absurd. So `RenderOptions` has no `quiet`.

- **The scroll box reads nothing, and that is a decision rather than a gap.** The
  ticket names it, so a reader has to be able to tell the two apart: it is a view
  of content, so it is on `table()`'s side of the line, and the idiomatic
  scroll-box app hands a tree to `render()` rather than to a mount. An app that
  wants a quiet view of its own gives `render()` a `createSinkCanvas()` backend,
  or does not build the tree -- the escape hatch is named for the same reason the
  classification is, because "pass it to the mount" would be offering a spelling
  that app does not have.

- **`table()`, `largeText()` and `qrcode()` are on the result side by their own
  shape**: each returns a string and the caller does the writing, so quiet is the
  caller's statement about its own `write()`. `enableDebugOverlay()` is with them
  -- it is diagnostics about the program, which survive the way an error does.

- **A prompt says `quiet: false`, which is the one statement above the request.**
  A dialogue is not progress, and a silenced one waits forever for an answer to a
  question nobody was shown. It is set after the caller's options rather than
  before, so it cannot be overridden: a prompt that could be silenced is a hang.
  What that costs is that a prompt **discards** the value, so it cannot refuse a
  bad one -- `textPrompt({ quiet: 'nope' })` asks its question where
  `createSpinner({ quiet: 'nope' })` throws, which is the throw timing differing
  rather than the strictness.

#### The flag: where it lives, and the four questions

- **It is the framework's, on the root, the way `--help` and `--version` are --
  and that answers the ticket's first question.** Every CLI that reports progress
  wants a way to stop, and before this each had to pass the answer by hand into
  every spinner, bar and note it builds. Passing it by hand is the half that
  cannot work: a built-in is built inside a command's `run()`, so one missed call
  site is a flag that parses and does nothing. And it survives `sigil build` for
  the reason `--version` is written down for -- the build generates the executable
  and calls `main()`, so whatever an app wrapped around `main()` is not in the
  bundle, and the schema is the one thing carried across whole.

- **Its value never reaches `argv`, which is `parserOwned`.** A flag always has a
  value, and an app that never declared `--quiet` should not find `quiet: false`
  on one of its own destinations. What a command that wants to know asks is
  `resolveOutput()`, which is the resolved answer rather than one of its four
  sources -- a mount told `quiet: false` would make `argv.quiet` a lie.

- **There is no environment variable, and that is the second question's
  answer.** `SIGIL_COLOR_SCHEME` and `SIGIL_REDUCED_MOTION` are each the user's
  override of a **detection** -- the framework guessed and the variable corrects
  the guess. Quiet is not guessed: it is asked for, and the place to ask is argv.
  A variable would also break the declaration-respecting rule from behind: an app
  whose `--quiet` means something of its own keeps it and gets no flag from the
  framework, and a variable would silence its built-ins anyway without going
  through the declaration it owns. `setQuiet()` is the programmatic door and
  `MountOptions.quiet` is the per-component one.

- **It is `setQuiet()` rather than `requestQuiet()`, because nothing receives a
  request.** The function assigns a module-level slot; there is no recipient, and
  the one thing that outranks it -- a mount's own `quiet: false` -- is the next
  rung of the precedence chain rather than a refusal. `request` also already
  means something else in this package: `requestMode()` writes a DECRQM query
  the terminal answers, so it has a respondent, a reply and the possibility of
  silence, and one verb doing both jobs a few modules apart is the drift this
  file deletes everywhere else. `setColorLevel()` is the structural twin down to
  the details -- a process-wide slot, a value or `undefined` for "nobody said",
  a `void` return, validated on the way in, overriding what the framework would
  otherwise work out -- so `setQuiet()`/`getQuiet()` is `setColorLevel()`/
  `getColorLevel()`'s pairing rather than a new convention. What `request` is
  left meaning here is what the **user** does through `--quiet`, which is why
  the prose still says it and the private slot is still `requested`.

- **`--verbose` is not the same axis, which is the third.** Verbosity is how much
  a command says about its **answer**, which is the command's own business: the
  framework cannot know what "more" means for an app's output, so a `--verbose` it
  added would be a flag no built-in could read -- the same defect in the other
  direction. The framework's own half of that question is already `DEBUG` and
  `src/debug/`. One numeric knob with quiet at the bottom would mean inventing the
  middle of a scale nobody has asked for.

- **Nothing is added over the top of a declaration, and the asymmetry is the
  surprising half.** `find()` answers about spellings and `has()` about the
  registry key, which is an option's name, and **both** have to be free. A taken
  `-q` costs the app only the short form; a merely-_named_ `quiet` costs it the
  flag **entirely**, because replacing a registry key is a worse thing to do to an
  app than declining to add a spelling. The two halves are not the same check and
  a sabotage said so: an option declared `--quiet` is also _named_ `quiet`, so
  `has()` covers for `find()` until the name is explicit --
  `{ hush: { format: '--quiet [level]', name: 'hush' } }` is the input that
  separates them, and left to `has()` alone the framework's own `add()` replaces
  the spelling and the app's option becomes unreachable.

- **A subcommand that declares its own reaches backwards over the root's**, which
  is the parser's context rule rather than anything here and is worth saying
  because it is not what "shadows it for itself alone" sounds like: options
  resolve across the whole chain, so a nearer valued declaration owns the
  destination a bare root use wrote -- and `mycli --quiet work`, on an app whose
  `work` declares `--quiet <level>`, is `Missing required options: --quiet` rather
  than a quiet run. Confirmed by probe. The app claimed the spelling, so it owns
  what every use of it means.

- **Its description is one key, because an app's user reads it.** `Suppress
  progress, not results` joins `SIGIL_KEYS` beside `Show help for a command` and
  `Print the version`, which is the line the i18n work drew: the framework's own
  developer-facing errors stay English, and a free flag's row on the help screen
  is read by the app's user. `SIGIL_KEYS.length` is the figure.

- **Any typed true wins, in either order, and `--no-quiet` is not a negation.**
  `--quiet --quiet=false` is quiet, which is `--help`'s own rule rather than a
  decision taken here -- the three flags of this shape read argv the same way, and
  changing one inside a ticket about another is how they come to disagree. The
  spelling somebody reaches for to undo it is `--no-quiet`, and a `no-` twin is
  created by _declaring_ one, so it lands on `argv` as an undeclared option
  instead. Both are pinned rather than argued.

#### `main()` restores what it attached, and the restore is an undo

- **A boolean has no identity, so the slot carries a token.** `main()` records
  the request and puts it back on the way out, and the first version compared the
  **value** -- which cannot tell "nobody wrote since" from "a command asked for
  the same thing", so a command that called `setQuiet(true)` through the
  documented door had its own statement reversed when the run ended. Found by the
  second review round. `quietGeneration()` is the answer and it is the shape of
  check `unanchor()` gives a reply about an anchor that has moved: a token that no
  longer matches is stale and is not acted on. `captureConsole()`'s own
  `restoreOne()` can compare the function it installed; a `true` cannot be
  compared to a `true`.

- **And the restore is a _rewind_ rather than a write, which took a fourth round
  to find.** Spelled `setQuiet(before)`, the restore moves the token -- so a
  **nested** `main()` whose argv also asked for quiet made the outer run's own
  token stale _by putting the outer's value back_, and the outer `finally` then
  declined to clear what it had attached. Measured on the shape the README
  documents, `await main({ argv, schema })` inside a `run()`: after both returned
  the process was still quiet, and the next run with nothing in argv was silenced
  by it -- which is exactly the leak the restore exists for, reached through the
  one door nobody had tried. `rewindQuiet()` puts the value _and_ the token back,
  so the two runs unwind as a stack.

  Rewinding the token is as safe as rewinding the value and for the same reason:
  the caller only reaches it where the token still matches, so nothing has
  happened since and what goes back is the whole state that token named. The token
  may therefore go down and be allocated again, which is benign -- a later write
  that reuses a number is a different statement, and the run whose token it was
  has gone. Pinned at two levels and at three, with the cost asserted as well as
  the flag: the run _after_ the nested pair is what the leak is paid for in.

- **A statement made inside a run outlives it, deliberately.** This is a
  statement about the process, so the consequence worth knowing is that a nested
  run can countermand the outer one's flag for the rest of it: there is one slot
  and the inner statement is the more recent. One process, one intent.

- **The generation counter is not in the `style` barrel.** `main()` is the only
  reader and a counter is nobody's business outside the package.

- **Strictness is about the two values and deliberately not about
  `schema.quiet`.** Truthiness is wrong in the direction that costs: `'false'`
  and `new Boolean(false)` are both truthy, so `setQuiet('false')` silenced
  the whole process and `createSpinner({ quiet: 'false' })` silenced the spinner,
  each measured. Neither is a value anybody meant and there is no third answer to
  fall back to, so it is refused where it was written -- the call a non-boolean
  `hidden` already gets. `schema.quiet` keeps `schema.help`'s and
  `schema.completion`'s `=== false` posture instead: a garbage value there offers
  a flag nobody wanted, where a garbage value in a mount loses output somebody
  did, and the three free flags agreeing with each other is worth more than this
  one being the strictest.

#### The toolchain has one reader, and the piped bytes did not move

- **`isQuiet()` in `report.ts` is it**, and it reads `getQuiet()` rather
  than calling the fold with a destination that could not change the answer. The
  summary and the note are suppressed and a **diagnostic never is**: that is the
  rule said in the one place both writers pass through, rather than at each call
  site.

- **`sigil build` printed two tables of what it produced**, which is the summary's
  own subject at greater length, straight to stdout. Found by the second review
  round -- so a quiet build lost its one-line summary and kept the same thing
  spread over twenty. Asked once around both printers rather than inside each,
  because the question is "is this progress" and a printer answers "here is a
  table".

- **`sigil add`'s separators go with the notes they precede**, which took three
  instances: a quiet `add` that dropped a note and kept its blank line is one
  where "nothing" is not nothing. The separator above the **confirm** stays,
  because it is a separator before a _prompt_. The declined note goes through
  `writeNote()` rather than a raw write, so the two outcomes of one dialogue are
  treated the same way -- and that one is only reachable with a terminal on both
  streams and a key, which is why nothing pinned it until a sabotage said so.

- **Piped output with quiet off is byte-identical, measured against `main`'s own
  built binary.** `check` over three fixtures, `check --tree`, a bare run and
  `--version` are identical on stdout, on stderr and in the exit code. What
  differs is exactly three screens plus the completion script -- `--help`, `help
  check` and the bare help screen each gained the row `-q, --quiet    Suppress
  progress, not results`, and the script offers two more candidates. Which is the
  flag existing rather than a byte moving, and it is the honest form of the claim:
  nothing that reports got quieter or louder.

> Moved: _What the four review rounds found_, _What the sabotage pass found, and the two declared survivors_ — see [docs/history/a-quiet-axis-one-place-that-decides-whether-anything-may-dra.md](../../../../docs/history/a-quiet-axis-one-place-that-decides-whether-anything-may-dra.md).

#### What is deliberately out

- **A `RenderOptions.quiet`**, for the reason the scroll box is a result: quiet is
  the mount's rule and `render()` is an app drawing the answer.
- **An environment variable**, with its reason above.
- **`--verbose`**, likewise.
- **Validating `schema.quiet`**, which is a change to `schema.help` and
  `schema.completion` taken inside a ticket about a third flag.
- **A numeric level**, which would mean inventing the middle of a scale.
- **Suppressing a prompt**, which is a hang.

### Style

- **The property table is the single source of truth.** Every property's initial
  value, whether it inherits, and how it is read all live in one object, and
  everything downstream -- the cascade, the layout engine, invalidation,
  animation -- reads it rather than carrying a list of its own. A property is
  added in one place or it is added wrong.
- **An element's style before the cascade has spoken is one shared frozen
  object.** `LayoutNode` needs a style so that a tree can be laid out before
  anything has resolved one, and building a fifty-property one per element meant
  every element paid for two -- the one its constructor made and the one the
  cascade replaced it with. Frozen for the reason the initial values are: a style
  is the cascade's to write, and an element that mutated a shared one would be
  rewriting what every unsettled element in the process looks like.
- **Every `Length` is frozen, and so is every initial value.** `readonly` is a
  TypeScript fiction at runtime, and one shared `AUTO` was the initial value of
  ten properties -- so a single in-place mutation anywhere downstream, which is
  the obvious optimization in a layout resolver, rewrote `width`, `height`, every
  `min` and `max`, `flex-basis`, and all four insets on every style in the
  process. `canvas/style.ts` freezes interned styles for exactly this reason.
- **`auto` and `none` are different answers.** `width: auto` means size to
  content; `max-width: none` means unbounded. One sentinel for both made
  `max-width: none` -- an ordinary declaration -- impossible to write.
- **A number is read against a CSS `<number>` grammar, not by `Number()`.**
  `Number('0x10')` is 16, and hex is not CSS syntax; the parser's own `int` takes
  it deliberately for CLI arguments and should not leak in here by accident of
  reaching for the same function. An integer past 2^53-1 is refused for the
  reason the parser's data types already record: it comes back as a _different_
  integer, which is the one failure a caller cannot detect.
- **A boolean property reads the same vocabulary as the parser's `bool`** --
  `yes`, `on`, `1`, and the empty string all mean there what they mean here. A
  second, narrower spelling of one idea is how two parts of one library come to
  disagree about what `on` means.
- **A shorthand resets every longhand it covers, including the ones a given use
  did not mention.** That is CSS, and it is why `border: red` famously draws
  nothing there. `border` and `flex-flow` were leaving the omitted half alone, so
  `border: single` after a `border-color: red` kept the red.
- **Initial values follow CSS except where a terminal changes the answer, and
  each exception is written down.** `box-sizing` starts at `border-box`, because
  `width: 20` meaning twenty columns on screen is what everybody means and a
  border silently making it twenty-two is the surprise. `display` starts at
  `flex`. `z-index` starts at `0` rather than `auto`, since the paint order is
  flat enough that "does not establish a stacking context" has nothing to bite
  on. `position` starts at `static` and that is _not_ an exception: the insets
  are read only on a `relative` box, so defaulting to `relative` would make every
  stray `top` in a stylesheet move something.
- **`background-color` and `text-overflow` do not inherit**, as in CSS. A
  container's background showing through its children is paint order, not the
  cascade; pushing the value down would make every descendant _own_ that colour.
  For a long time that sentence described nothing: a text wrote its glyphs with
  its own background, which is the terminal's, and wiped the box's colour from
  every cell it drew on. It is `Painter.text()` now -- a glyph with no background
  of its own keeps the one already in the cell -- and an explicit `default` on a
  text does not punch through, since it is the same value as `transparent`. See
  "A glyph keeps the background under it" in `src/canvas`.
  The text decorations do inherit here, which CSS reaches by propagating lines
  across descendants rather than by inheritance -- a cell grid has no box
  structure to do that with, so this is the deliberate simplification.
- **A property name resolves in both spellings, and in any case for the kebab
  one.** `background-color` in a stylesheet and `backgroundColor` in a props
  object are both written; aliases and shorthands resolve both ways too, which
  they did not at first. Lowercasing is what a case-insensitive kebab lookup
  needs and exactly what destroys the camelCase one, so the two are tried
  separately rather than funnelled through one normalization that cannot serve
  both. `BackgroundColor` is not recognised and is not meant to be -- the
  camelCase spelling is a JavaScript identifier, and identifiers have a case.
- **One unit, and it is a cell.** A bare number is cells; `ch` is accepted as a
  synonym because people type it. A fractional length is _refused_ rather than
  rounded: rounding silently is how a layout ends up a column out with nobody
  able to say which declaration did it.
- **A named colour stays a palette index.** The basic sixteen are whatever the
  user's terminal theme says they are, so resolving `red` to a specific RGB
  overrides a choice they already made.
- **The hex digits are `hexChannels()`'s and the `#` is this file's (SIG-358).**
  `ansi.hex()`, `parseColor()` here and `@ttylabs/screenshot`'s colour option
  each parsed hex on their own, with two grammars and three errors: a stylesheet
  and the screenshot both trim and require the `#`, and only `ansi.hex()` differs.
  `hexChannels()` in `src/ansi/hex.ts`, exported from `@ttylabs/sigil/ansi`,
  reads three or six digits and nothing else and answers `undefined` rather than
  throwing, so what differs stays with each caller: `ansi.hex()` takes the `#` or
  not and trims nothing, a stylesheet requires it and trims, and a hex miss here
  falls through to `rgb()` and `palette()` and then `Invalid colour`. No caller
  took four or eight digits and none does now. `test/ansi/hex.test.ts` and the
  screenshot's `colors.test.ts` are the before-and-after tables. The X11 reply
  reader, `parseReportedColor()` in `src/input/capabilities.ts`, is deliberately
  **not** a caller: its `#` form is 3, 6, 9 or 12 digits, each group scaled from
  its own width, which is a different grammar and is recorded under "Light and
  dark". It is published from `/ansi` rather than `/canvas` beside `rgbChannels()`
  because `ansi/` is the layer it lives in and `ansi.hex()` is its first caller;
  the cost is that the screenshot package now loads the ~4.8 kB ansi styler chunk,
  once, and a second public spelling on `/canvas` would be one function on two subpaths.
- **`text-overflow` is read off the text's own box and bites only where a line
  does not fit.** It parsed and did nothing for as long as there was nothing
  that had to fit text into a column, which is the rule about a property the
  engine ignores said one layer along -- and the table's `truncateCell()` was
  what it was supposed to be. It applies to a line wider than the box it was
  given, which for wrapped text never happens, so in practice it is what
  `white-space: nowrap` costs: exactly as in CSS. Read off the text element
  rather than inherited, so a container setting it does not silently cut every
  descendant. The cut itself is `truncate()` in `@ttylabs/sigil/wrap`, which
  is one implementation with four modes rather than a helper per caller -- and
  the _arithmetic_ under it is `cutAt()`, which is one step further and is
  there because `truncate()` is not the only reader. A `raw` that paints text
  honours the same property and cannot use the same walk, since a cell is not
  a cluster; what the two share is which columns survive and what goes between
  them. See "A decrypt effect" in `src/components` for the reader that forced
  the split.
- **The attribute properties are derived from the table, like the colour ones.**
  `flag()` is used for the terminal's seven attributes and for nothing else, so
  what it was asked to build is the answer -- and a hand-written list is a second
  list to keep in agreement, which is the entry `COLOR_PROPERTIES` already
  carries.
- **Every numeric parser refuses an empty value.** `Number('')` and `Number(' ')`
  are both `0`, so an empty declaration reads back as a real-looking zero -- the
  same trap the parser's `number` and `int` data types already carry an entry
  for. `50%` minus its sign is exactly the string that reaches this.
- **`font-weight`, `font-style`, and `text-decoration` map onto the attributes a
  terminal has.** They are the spellings people reach for, and refusing them to
  insist on `bold: true` would be pedantry. A _numeric_ weight is still an error,
  because there is no axis between bold and normal to put `600` on.
- **A border given only a colour is still a border.** CSS draws nothing for a
  `border-color` with no `border-style`, which surprises everyone; this defaults
  the style to `single`. It is the one deliberate divergence in the shorthands.
- **A shorthand reports against the longhand that could not take the value.**
  Shorthands expand to source text and the longhand parsers do the reading, so
  `padding: 1 nonsense` fails at `padding-right` rather than at `padding` -- the
  shorthand could not have said which part was wrong. That means each longhand
  has to carry its _own_ name; the padding parsers all said "padding", which is
  the message the shorthand would have given anyway.
- **The shorthand hook is the one import-time effect in the package, and
  `"sideEffects": false` is declared over it (SIG-357).** The field lets an app's
  bundler drop a shipped file whose exports go unused. Every module in
  `packages/sigil/src` was walked for top-level statements that are not
  declarations, and for top-level initializers that call something: the only one
  that writes into another module is `registerShorthandLookup(shorthandLonghands)`
  at the end of `shorthand.ts`, which fills the hook `parseTransitionProperty()`
  in `properties.ts` asks (the rest build or freeze their own values, and a
  module-scope `debug()`, `createTerminal()` or `createLog()` is a value nobody
  needs if its module is dropped). It is safe because both modules ship in one
  `dist/` file, so a bundler cannot keep the reader and drop the registration,
  and `what "sideEffects": false relies on` in `test/dist.test.ts` fails if the
  chunking ever splits them. If it does, the answer is a `sideEffects` array
  naming the registrar's file, not dropping the field. Measured with rolldown, a
  bundle importing only `createSpinner` from `@ttylabs/sigil/components` went
  from **157,099 B to 149,855 B** minified, and every demo bundled both ways
  (honouring the field, and with every module forced effectful) behaved
  identically -- **21,282,171 B against 21,851,237 B** over the 111 files under
  `demos/`. The field also reaches tsdown's own build of this package, which
  read it and dropped some bare `import "./x.mjs"` lines it had kept only in case
  those chunks had effects.
- **Every lookup table here is null-prototype, and every lookup uses
  `Object.hasOwn`.** The same entry Conventions already carries for the parser's
  registries, rediscovered: on a plain object `constructor` and `toString` read
  back truthy, so `isKnownProperty('constructor')` was true and
  `declare({ constructor: 'red' })` was a `TypeError` from somewhere inside
  rather than an error anybody could act on.
- **A CSS property that maps onto two longhands resets both.** `font-weight:
  normal` did and `font-weight: bold` did not, so a `bold` left an earlier `dim`
  standing. Same rule as `border` and `flex-flow`, and the same bug in a third
  place.
- **`flex` is CSS's grammar, but a third number is a basis in cells
  (SIG-1470).** CSS wants a unit there; a bare number is cells everywhere else
  here. The two factors sit together and the basis goes on either side, so
  `1 auto 1` is refused as CSS refuses it, and no part is dropped: `0 0 10` was
  read as a basis of `0`.
- **`none` parses only where "no limit" is a thing to say.** Accepting it on all
  fourteen length properties made `width: none` and `margin: none` parse and then
  behave as `auto` or as zero -- not CSS, and not what the author meant.
- **A keyword list is frozen too, not just the slot holding it.** `Object.freeze`
  on a definition freezes the reference, and `parseKeyword` closes over the same
  array -- so a push onto `PROPERTIES.display.keywords` made `display: grid`
  parse. Same hole as the one below, one level further in.
- **The property table is frozen, definitions included.** The initial values were
  frozen and the slots holding them were not, which is the same TypeScript
  fiction one level up: `PROPERTIES.width.initial = cells(7)` changed what
  `declare()` returned for every style in the process.
- **Margins take a length and paddings take a count.** `auto` is how a box is
  centered and how it is pushed to one end, and a negative margin is a real
  thing; neither is true of padding.
- **`position` takes all four keywords, and the insets are a length.** `absolute`
  was a parse error for as long as there was no out-of-flow engine, on the rule
  that a keyword which parses and does nothing is worse than one that does not
  exist -- and the same rule admits it, and `fixed`, now that there is one. What
  the table offers is what the engine honours, which is also what the utility
  generator builds a rule per entry from, so `absolute` returning to `keywords`
  is what puts `absolute` in the utility set. The insets are a length rather than
  a count because pushing a box back the way it came is the ordinary use and a
  negative value is how CSS says it.
- **A style error escapes the text it echoes at each throw site, and no
  `StyleError` or `#fail()` does it for them** (SIG-572). A style is normally the
  app's own code, but an app that builds one from data -- a theme colour read from
  a config file -- puts someone else's text in it, and `Invalid colour "..."`
  carried a control character to the terminal as it was: the gap SIG-412 closed for
  argv and SIG-558 for config. Every `${...}` in a `StyleError` message that came
  from the style being read is `escapeControls()` (`src/util/escape-controls.ts`,
  never a copy) -- the colour, length, time and keyword parsers in `value.ts`, the
  stylesheet's at-rule, keyframe, layer and media messages, the selector cursor's
  `Invalid selector "..." at "..."` and its pseudo-class messages, the shorthand
  and property parsers, `easing.ts`'s timing function, `cubic-bezier` and `steps()` messages, and `declaration.ts`'s unknown property -- plus the
  four `TypeError`s `gradient.ts` raises over a stop, a length, a padding and a
  border name, which are the same fault, and `readDeclarations()`'s cascade-keyword refusal in
  `index.ts`. The ticket counted 47 from one grep pattern; the sites were found
  by reading every `throw` in the directory.

  _Why not once, in `StyleError`'s constructor or in `#fail()`._ It would be one
  place instead of fifty and it would work, and it is refused for the reasons the
  parser's entry gives: `StyleError` is exported, so an app that throws one with
  an SGR of its own would find its colours turned into `\x1B[31m`; and a choke
  point cannot tell the value from the words around it, so a fixed message that
  someday carries a character on purpose is rewritten with no site to point at.
  `#fail()` is the sharper case. It is also what `#guard()` hands an inner
  parser's message to, so the message arrives already escaped and `#fail()` would
  be its second pass. That pass happens to change nothing, because
  `escapeControls()` leaves a backslash alone and a second run over `\x1B` finds no
  control character -- but a rule that is correct only because a second pass
  is a no-op is one edit from a double-escaped message, so the sites own it
  and `#fail()` and `StyleError` take their message as given. The `(line N)`
  prefix is `#fail()`'s own text and is untouched.

  _Two helpers take a message built by their caller._ `bareTime(part, prefix)` is
  handed a `prefix` its caller already escaped (it holds `v.join(' ')`) and escapes
  only `part`; `Cursor.fail(why)` is handed a `why` that is fixed words with any
  echoed name escaped where it is written. Neither escapes its argument, so a
  value that reaches either is escaped once, at the line that has it in hand.

  _Two ways in that look closed, and are not._ A message that quotes the text a
  parser was handed **before it trimmed it** can hold a character `trim()` strips
  -- U+2028 is whitespace to it and a line end to a terminal -- so `-1s` followed
  by one is a duration that is negative and carries a hostile character, and the
  messages for a percentage, a length, a factor, an integer, a time and a
  `cubic-bezier` are reached that way. And an identifier may hold any character a
  backslash escapes, with its name coming back unescaped, so a pseudo-class name is
  as hostile as the text around it. Both were found by sabotage rather than by
  reading: the first version of the test passed with those sites unescaped.

  _What is escaped without being able to be hostile, as a defence._ These sites
  echo a value a pattern or a table has already limited, so no input reaches them
  with a hostile character and sabotaging the escape goes unnoticed by the test:
  the at-rule keyword (`[-a-zA-Z]+`) in two messages, a keyframes name that has
  already passed `KEYFRAMES_NAME` in three, a keyframe percentage past 100, a
  cascade keyword (a member of a fixed list) in the stylesheet and in
  `readDeclarations()`, a colour channel or palette index in a function form the
  colour patterns matched, the `:not` and `:nth-child` names that are fixed
  words in the two `expected ... for :name()` messages, a property a table
  resolved in a transition-property refusal, a `steps()` count and position, the `v.join(' ')` of a `border` that
  holds two valid colours, a shorthand's own name, and a gradient stop that is a
  number. They are escaped anyway: the pattern is another function's and can be
  loosened without anyone looking here, which is the position SIG-558 recorded for
  a layer name. A media query or a selector list that parsed and is quoted as a
  whole is **not** on this list: it is reachable, through text a later part of the
  query leaves hostile and through a backslash-escaped identifier, and has cases.
  `test/style/error-escape.test.ts` holds every site a hostile value can reach,
  which the per-site sabotage the review ran is what checks; it is not
  a count to keep, because the list above moves whenever a message is added.

### Stylesheets and the cascade

- **The sheet supplies defaults and props win, per property.** A sheet setting
  `color` and a prop setting `padding` both apply, and the prop only beats the
  sheet on properties it actually names -- which is where `style=""` sits in a
  browser, so it is the familiar rule rather than a new one. The useful
  consequence is a fast path: a prop write cannot change any _other_ element's
  resolved style, so it skips the cascade entirely. `resolveSheets()` hands back
  a `CascadeResult` that a caller keeps, and `applyProps()` re-applies props over
  it with no selector matched and nothing else touched.
- **No attribute selectors.** They were in the original sketch and are
  deliberately out: if a rule can match on a prop, then writing a prop can
  restyle some other element and the fast path above disappears. State a
  component would have expressed as `[disabled]` goes through a class or a state
  pseudo-class instead. Cheap trade for a clean invalidation boundary, and the
  error message says so rather than reading as an unimplemented feature.
- **The selector engine takes a `StyleNode`, not an element**, for the reason
  the layout engine takes a `LayoutNode`: this is the layer testable with no
  terminal, no renderer, and no reactivity, and it keeps that only by not
  knowing what an element is. There is no bag of attributes on it, which is the
  same decision as the one above seen from the other side.
- **The cascade sorts by layer, then origin, then specificity, then source
  order.** The standard algorithm with the one axis a terminal UI needs added;
  inventing a different one buys nothing and costs everyone's intuition. The
  layer axis is what the utility layer (SIG-80) proves is necessary:
  `.button { padding: 4 }` and `.p-2 { padding: 2 }` are both `(0,1,0)`, so
  without layers the winner is whichever sheet happened to be concatenated last.
  It is here now rather than later because retrofitting an ordering axis into a
  shipped cascade changes the meaning of every stylesheet written against it.
- **The three layers are fixed and an author cannot declare more.** `base`, then
  `components`, then `utilities`. Fixed is smaller and nobody has a case for a
  fourth; `@layer mine` and the bare `@layer a, b;` ordering statement are both
  refused rather than quietly accepted, since the second would be a lie.
- **A rule outside an `@layer` block is in `components`.** That is where a
  hand-written app or component sheet belongs -- it is precisely what the
  utilities layer has to be able to beat -- and it is why the default is not the
  CSS answer, where unlayered rules outrank every layer.
- **`!important` inverts origin and layer, and nothing else.** Specificity and
  source order are never inverted, which is CSS. The inversion is the whole
  reason `!important` is retained: a component copied in by `sigil add` that
  bakes `color="red"` into its template would otherwise be unthemeable with no
  recourse. The convention that goes with it is that component templates set
  classes, not style props.
- **Props are the band between normal and important, and they never carry a
  precedence.** Applying them last and skipping the properties an important
  declaration won says exactly the same thing as giving them a band of their
  own, and it is the fast path rather than a second pass over the rules.
  `CascadeResult.locked` is how that survives being cached.
- **`Cascade.important()` asks the cascade for one property, and only the important
  band (SIG-384).** Props sit above every normal declaration and below every important
  one, so an `!important` rule is the one thing that decides whether a prop's value is the
  value -- and a reader that has to know before a frame has resolved it (the router, for an
  inline `display` just written) should not resolve the whole style to find out. It
  matches the element now and returns what the winning important declaration says, in the
  cascade's own order inside the band (`outranks()`, origin and layer read backwards), or
  `undefined`; a wide keyword is read against the parent as `resolve()` reads it. A set of
  the properties any sheet declares important, built with the bucket index's lifetime and
  dropped when the sheet set changes, answers `undefined` without matching anything for a
  property no sheet does -- which is `display`, nearly always. It is not
  `CascadeResult.locked`, which is the same fact as of the last frame. See
  `important()` in `test/style/cascade.test.ts`.
- **A restyle allocates the style it hands back and very little else (SIG-381).**
  On SIG-290's stress workload -- about 900 elements restyled a frame -- a frame
  allocated 22.1 to 22.2 MiB as this change started, and `resolveSheets()` was 20%
  of it as self allocation. Three things went, and the first was nearly all of it:

  - **`initialStyle()` built a dictionary.** Fifty-odd properties written by
    computed key onto `{}` is past the dozen or so keyed additions after which
    V8 gives up on a shape and makes the object a hash table: about 5.4 KB to
    build each one, against about 560 bytes for a spread of a template built
    once, which V8 copies shape and all. Every resolved style was one, so every
    reader of a style was doing a hash lookup too. That was 4.1 MiB a frame on
    its own, and a 200-row `table()` went from 4.3 to 4.5 ms to 3.1 to 3.3 ms in
    three interleaved runs on node 26.10.0.

    The renderer's "Rendering a tree to a string" records this change as tried
    and **27% slower**, and both measurements are right: what matters is what
    the template _is_. Built by the same loop, the template is itself a
    dictionary, and a spread of a dictionary is the slow path every time --
    200,000 copies took about 1,040 ms against about 290 ms to build them by the
    loop, and `Object.assign()` about 1,420 ms, which is that entry's "slower
    again". The template here is a spread of the loop's result, which has a
    shape, and 200,000 spreads of _that_ took 10 ms. The line that says so is
    the one comment in `initialStyle()` that matters.

  - **Precedence is compared off the two matched rules, only when two
    declarations want one property.** It was an object per declaration, built
    whether or not anything competed, and most declarations have no rival.
    `outranks()` reads the band, origin, layer, specificity and order straight
    off the `Matched`, with the inversion `!important` applies.
  - **The winners table is reused, and the locked set is made only when
    something is important.** A `Map` and a `Set` per resolve were the other two
    allocations every restyle paid. The table is two typed arrays indexed by
    property, valid where a stamp matches the resolve's own generation, so it is
    reset by counting rather than clearing. The stamps are doubles, so the count
    is exact for 2^53 resolves and never has to wrap -- a reset would be code no
    test can reach. A property name with no slot, which only a hand-built sheet
    can carry, is kept by name in a map made the first time one turns up: the
    first version gave every such name one shared slot, so `foo` could lose to
    `bar`'s `!important`, which review found. A result with nothing locked
    shares one empty set, which `CascadeResult.locked` being a `ReadonlySet`
    already promised nobody writes to.

  **Whether anything can re-enter a resolve was checked rather than assumed,
  because reuse is only safe if nothing does.** Nothing in the library does:
  `match()` is the one call that reaches outside this file -- through the
  `StyleNode`, which an app may implement -- and it had returned before the table
  was taken. SIG-455, below, writes the matched rules into the table and so takes
  it first, which makes that a second way in. Everything the declaration loop
  calls is a pure function of the declaration, the parent style and the colour level. What is not closed is a
  `Stylesheet`, which is a plain object an app can build by hand, so a getter on a
  declaration is a way in. So the table is **borrowed** rather than shared: a
  resolve takes it and hands it back, and one that starts while it is out makes
  its own. `a resolve started inside another one` in
  `test/style/cascade-precedence.test.ts` re-enters through exactly that getter,
  and fails with the borrow taken out.

  The cascade's answers did not move, and the evidence is that same file: it
  writes the old algorithm out -- a precedence tuple per declaration, a fresh map
  per call -- and holds `resolveSheets()` to it over 400 seeded sets of sheets,
  each resolved for five elements in a row on one cascade, with layers, origins,
  `!important`, wide keywords, shorthands and selector lists in the mix. Five
  sabotages were run against it -- no borrow, no new generation per resolve, no
  inversion in the important band, a tie going to the declaration already
  holding the property, and the shared empty set written to -- and every one
  failed something.

  The frame went from 22.1 to 22.2 MiB to **14.8 MiB**, with the layout's half of
  it under "Layout" in `src/layout`; of the 7.3 MiB, `initialStyle()` was 4.1,
  the cascade's tables and precedence 0.35, and the layout the rest. The frame's
  p50 went from 7.97 to 8.63 ms to 6.22 to 6.96 ms, in four interleaved runs of
  `benchmark.js --only stress` each on node 26.10.0, Apple M5 Pro, with other
  agents' builds running beside it -- so a busy machine's figures, best and worst
  of four given. The collector's share of the frame went _up_, 8% to 10%: its
  total time stayed about 190 to 215 ms per run while the pauses fell from 277 to
  199, because a scavenge costs what survives it rather than what it frees, so
  the time came out of the frame and not out of the collector.

  What was left: `readSettings()` parses every prop's text on every restyle and
  is now the largest single allocator in the style layer, and `match()` builds a
  map, an array and an object per matched rule. Neither was in the ticket, and a
  cache of parsed prop values would share value objects between styles that
  today each have their own.

- **Matching an element allocates nothing but the array `match()` hands back,
  and a resolve does not allocate that (SIG-455).** `match()` built a `Map` of
  the rules found, an object per matched rule and an array of the map's values,
  on every call, and on SIG-290's stress workload it is called about 895 times a
  frame. Following the bytes rather than the ticket's list turned up three more,
  all on the same path, and those were most of it:

  - **The matched rule is built with the index.** Order, origin, rule and
    specificity are a candidate's own and depend on nothing about the element,
    so `Candidate.matched` is made once per change to the sheet set and handed
    out every time that selector is the best of its rule's that matched. The
    objects `match()` returns are therefore the cascade's, the same ones from
    call to call, so they are frozen: a caller writing to a fresh one moved
    only its own answer, and writing to a shared one would move every later
    match and resolve. `resolveSheets()` no longer calls `match()` at all, so a
    subclass overriding it changes what `match()` says and not what an element
    resolves to -- nothing subclasses `Cascade`, and the doc says so.
  - **A rule found twice is deduplicated in a reused table**, two typed arrays
    indexed by source order with a generation stamp, the way the winners table
    already was -- and **borrowed** from the index the way that one is, because
    matching calls into the `StyleNode` and a getter on one can start another
    match. The index is taken once per call, so a sheet added from such a getter
    cannot leave the call reading orders from two indexes, and `media` is read
    once per call for the same reason, where it used to be read per candidate.
  - **A resolve writes the matched rules into its own scratch**, so its array is
    reused too. That moves the borrow of the scratch from after matching to
    before it, which makes a `StyleNode` getter the second way into a resolve
    beside the declaration getter SIG-381 recorded; the array is emptied once
    the resolve is done with it, so a kept scratch holds no rule a removed sheet
    had. Nothing pins that last part: the suite cannot see what the collector
    keeps, and dropping the `fill()` fails no test.
  - **Buckets are looked up by name.** `keysFor()` built an array and a `.name`
    string per class on every call. The index files candidates in four tables --
    universal, type, id, class -- keyed by the name the selector's key spells
    after its `#` or `.`, and `#collect()` reads them in `keysFor()`'s order.
    `keysFor()` stays exported as the rule, and the test below holds `match()` to
    it.
  - **`matchesCompound()`, `:not()` and `matchesMedia()` are loops.** Each was
    `every()` or `some()` with an arrow closing over the node or the context, so
    every candidate tested allocated a closure, and a rule with no media query
    paid for `matchesMedia()`'s anyway. On a five-element sheet this was the
    largest single part, about 700 bytes a call.
  - **The declaration loop in `resolveSheets()` is indexed.** Its `for...of` was
    measured allocating an iterator and its results that V8 did not optimize
    away -- a `next` frame in the heap profile, about 120 bytes a resolve on a
    one-rule sheet -- while the `for...of` loops in `collectFrom()` show none.
    Measured rather than assumed, so it is not a reason to rewrite loops
    elsewhere.

  Per call, on a seven-rule sheet over five elements matching one to four rules
  each, `match()` went from 1,480 bytes to 211 -- the array it returns -- and
  `resolveSheets()` from 2,455 to 604, which is the style it hands back and the
  result object around it and nothing else. On the stress workload the frame went
  from **14.8 to 14.9 MiB to 13.9 to 14.0 MiB** (15.51 to 15.63 MB to 14.54 to
  14.59 MB as `total_allocated_bytes` counts it, p50 over 300 frames), with the
  collector's pauses from 199 to 201 a run to 187 to 189, in four interleaved
  runs of `benchmark.js --only stress` each on node 26.10.0, Apple M5 Pro. The
  frame's time is not claimed: other agents' builds were running beside it and
  the p50 spread, 6.28 to 13.51 ms before and 6.44 to 9.48 after, is the
  machine's and not this change's.

  The answers did not move, and `test/style/cascade-precedence.test.ts` is the
  evidence for both halves: it writes `match()`'s old algorithm out --
  `keysFor()`, a map by source order, a fresh object per rule -- and holds every
  `match()` to it, in order, over the same 400 seeded cases the resolve is held
  over, now with selector lists that land in two of one element's buckets or
  share one, `:not()`, media queries that hold and that do not, and a class
  listed twice. `a match started inside another one` re-enters through a
  `parent` getter, after the interrupted match has written a rule and before it
  meets that rule again. Seven sabotages each failed something: the table not
  borrowed, the scratch borrowed after matching, the buckets read in another
  order, no deduplication, a less specific selector kept, media ignored, and the
  index read again per bucket.

- **`resolveSheets()` keeps allocating its result object, and that is
  measured rather than assumed (SIG-513).** SIG-455 left the `CascadeResult`
  as the one thing a resolve builds beside the style it returns, about 50 bytes,
  and asked whether saving it was worth a contract that every caller finish with
  the object before the next resolve. It is not, and there are two reasons, the
  second of which is the one that would have decided it alone.

  - **The saving is under what the stress workload can see.** A prototype took
    the object to fill in as a third argument and `Restyler` passed it the
    element's own previous result, which is the only reuse that can be correct
    (below). On a four-element, five-rule sheet of its own -- not the seven-rule
    one SIG-455 measured, whose 604 this happens to equal -- that is
    `resolveSheets()` at about 604 bytes a call against about 554: 48 to 50 bytes, 8% of the call,
    three runs of 200,000 calls each and the spread under 6 bytes. A frame of
    SIG-290's stress workload resolves about 930 elements, so the most it can
    save is about 46 KB of the frame's 14.6 MB -- **0.3%**. Measured on that
    workload, `total_allocated_bytes` per frame, p50 over 300 frames, six
    interleaved runs of each on node 26.10.0, Apple M5 Pro, with other agents'
    builds running beside it: 14,662,345 bytes on average without and 14,657,248
    with, a difference of 5 KB against runs that differ from one another by 77 KB
    (14.62 to 14.69 MB without, 14.60 to 14.69 with). `benchmark.js --only
    stress` prints 14.0 MiB for both, and the frame's p50 was 5.97 to 11.86 ms
    without and 5.72 to 12.81 ms with, which is the machine and not the change.
    The saving is a real 8% of one call and not a figure a frame can show.
  - **The caller on the frame's path keeps a thousand of them.** `Restyler`
    stores a `CascadeResult` per element in `#results`, because the prop fast
    path re-applies an element's props over its own sheet-only style and
    `levelOf()` reads its `colorLevel` back. (`Cascade.resolve()` also calls
    `resolveSheets()` and is done with the result before it returns, so it could
    use a private one; nothing on a frame calls it.) So there is no moment at which "the caller has
    finished with it": a single object shared by every resolve gives every element
    the last one's style and locked set, and `test/style/cascade-precedence.test.ts`
    holds that (`a result the cascade handed back`). The only reuse that is correct
    is per element, in place -- a mutable `CascadeResult` where it is now
    `readonly`, a new third parameter on `Cascade.resolveSheets()`, which is
    exported from `@ttylabs/sigil/style`, and a rule that the object passed in is
    overwritten. That is a wider contract on a published type for 0.3% of a
    frame, and it still allocates the style, which is most of what a resolve costs
    (`initialStyle()`'s 560 bytes against these 50).

  **What would change the answer** is a cascade whose result is built once per
  element for good -- a result that held the sheet-only style and was patched
  rather than rebuilt -- and that is SIG-454's territory, where `readSettings()`
  parsing every prop on every restyle is now the larger allocator. Measure the
  object again after that, not before. The prototype is not kept: it was a diff
  of `cascade.ts` and `invalidate.ts` of about ten lines, which is also what
  makes it cheap to try again.

  **Measured again after SIG-454, as it asked (SIG-907), and the answer is the
  same.** The same prototype, a third `into` parameter on `resolveSheets()` that
  `Restyler.#resolve()` filled from the element's own previous result, built over
  SIG-454's `settingsFor()`. A frame of `stress` resolves 13 to 51 elements now,
  35 at p50, and not 930, so the most the 50 bytes can save is about 1.8 KB of a
  frame of 9.0 MB, 0.02%. Measured on that workload, `total_allocated_bytes` per
  frame, p50 over 300 frames, twelve interleaved rounds of three builds each (the
  unchanged code, the `for...in` loop the SIG-454 entry below describes, and that loop
  with the reuse) on node 26.10.0, Apple M5 Pro, with other builders running beside it
  (a load average of 30 to 120): medians of 9,058,044 bytes for the loop and 9,045,372
  for the loop with the reuse, and a paired median of 14.7 KB lower with the reuse, in
  8 of 12 pairs, against runs that differ from one another by 80 to 95 KB (9.01 to
  9.12 MB). Against the unchanged build it was 4.3 KB lower (paired median) in 7 of 12.
  A difference a sixth of the spread or less and a coin toss in sign is not one,
  so the object is kept as it was and the contract is not widened. What the entry
  said would change the answer did not happen: the prop path got cheaper, but the
  resolve still builds a style of about 560 bytes beside the 50.

- **A prop is parsed once per `(name, value)`, and what is shared is frozen
  (SIG-454).** `applyProps()` called `readSettings()` for every prop of every
  restyled element: `wideKeyword()` trims and lowercases the value, then the
  expansion builds a list of pairs, a list of settings and an object per longhand.
  SIG-381 left it as the largest single allocator in the style layer and asked
  whether a cache would be safe, since two styles would then hold one value
  object. It is, because **they already do**, and that is the whole of the audit.

  - **Every parsed value is a primitive or an object that is already shared and
    already frozen.** (Review found one exception: the named cubic easings --
    `ease`, `ease-in`, `ease-out`, `ease-in-out` -- were frozen but shared their
    `points` tuple with the table, and `Object.freeze` is shallow. They are copied
    and frozen now, and the immutability test checks `ease`.) A `Length` is `cells()`, `percent()`, `AUTO` or `NONE`,
    all frozen; an `Easing` is interned and frozen; a `transition-property` list is
    interned and frozen; a colour is a number; the rest are numbers, booleans and
    strings. The initial values are the same objects, so every style in the process
    already shares `AUTO` with every other. Nothing was made immutable for this
    change except what the cache itself holds: the list `settingsFor()` returns and
    each `Setting` in it, which were fresh objects and are now shared.
  - **Nothing downstream writes to one.** Read for it rather than assumed: the
    cascade copies a setting's value onto the style and spreads the setting into a
    new object where it adds `important`; the restyler's write-back and the
    computed style hold the style, not the setting; interpolation builds a new
    value (`cells()`, `percent()`, a quantized colour) and never edits either end;
    degradation rewrites the colour properties of a style it was handed. A write to
    a shared value would throw in an ES module, since it is frozen, rather than
    move another element's style, and `should hand back a result that cannot be
    changed through one of its holders` holds that.
  - **It is a function of two strings and nothing else.** No parser reads the media
    context, the colour level (degradation is a later step, over the style), the
    parent or the clock, and the one hook, `registerShorthandLookup()`, is filled
    when the module loads. So a stale answer would need a changed input, and a
    changed prop is a different key. A prop that does not parse throws and is not
    remembered, so it throws again with the same message.
  - **One table, keyed by name and then by the value as written, rather than a
    parse kept per element.** A thousand rows write `flex-grow: 1`, and a table
    answers all of them with one entry; per-element storage would hold a thousand
    and need dropping when the element goes. Keyed by the value itself rather than
    `String(value)` so that a hit builds no string -- `1` and `'1'` are two
    entries that agree. The value is **not** lowercased for the key: an
    `animation-name` is read in its own case, and the test for a changed prop
    includes `Spin` and `spin`.
  - **Bounded, and the bound is 1,024 pairs.** A prop that carries data, a width
    set from a reading once a frame, is a stream of distinct values, and a table
    that kept each would be a leak. An entry is about 171 bytes (1,000 of them, on
    node 26.10.0 after a collection), so the table is at most about 175 KB. At the
    limit the whole table is dropped, which costs the entries in use one parse each
    and needs no bookkeeping on a hit -- an eviction order would put work on the
    path the cache exists to make cheap. `SETTINGS_CACHE_LIMIT` is exported for
    the test that asks for the bound.
  - **The freeze is paid on a miss and never on a hit**, so there was nothing to
    choose between: reading a frozen object costs what reading any other does. A
    miss is dearer than `readSettings()` was, which review measured at 340 to 383
    ns against 232 to 258 for a `width`, and 859 against 729 for a two-value
    `padding`; a hit is 8 to 9 ns. So a prop that is a new value every frame, which
    never hits, pays about 110 to 130 ns a prop for the table, and a tree with
    more than 1,024 distinct live pairs misses throughout. That is the price of
    the bound, and it is small against the 950 bytes a hit saves.
  - **A value outside `boolean | number | string` is not cached.** `setProp()`
    does not check at runtime, and an array or an object would be keyed by
    identity, so one mutated in place was served as it had been. It is read afresh,
    by its string, as it always was.
  - **`readSettings()` still hands back an array of its own.** It is exported from
    `@ttylabs/sigil/style`, so a caller may push to what it returns, and the
    stylesheet parser reads each declaration once, where a table would only be
    filled with entries nothing asks for twice. Only `applyProps()` reads through
    `settingsFor()`, which is not exported from the barrel.

  **Measured, and the premise of the ticket had moved.** The ticket was written
  against a frame that restyled about 900 elements. Since SIG-392 it does not: on
  `stress` a frame resolves 18 to 28 elements and changes 11 to 23 (`FrameStats`),
  the renderer's budget entry quoted the 900 until SIG-907, and a sampling heap profile
  of 300 frames puts the whole style layer at about 50 of 2,402 MiB, 2.1% of what
  a frame allocates. So the figure the ticket asked to drop is small by
  construction, and it did drop, by about what the count says it should:

  | `applyProps()`, one element                                      | before            | after           |
  | ---------------------------------------------------------------- | ----------------- | --------------- |
  | two props (`flex-grow`, `min-height`)                            | 1,962 B, 470 ns   | 1,011 B, 155 ns |
  | five props (a width, a padding, a colour, a border, a direction) | 5,215 B, 1,340 ns | 1,725 B, 313 ns |

  Three runs of 200,000 calls each, the spread under 6 bytes. What is left in
  the two-prop case is the style the spread copies, about 560 bytes, and the
  `Object.entries()` of the props. On `stress`, `total_allocated_bytes` per frame,
  p50 over 300 frames, six interleaved pairs on node 26.10.0, Apple M5 Pro, with
  other agents' builds running beside it: **8,373,919 bytes on average before and
  8,313,272 after**, 60.6 KB or 0.72% less, and the after was lower in all six
  pairs (before 8.32 to 8.39 MB, after 8.26 to 8.35). `benchmark.js --only stress`
  prints 8.0 MiB and 7.9 MiB. The frame is 8.0 MiB here against SIG-381's 13.9
  because the tree moved on, so the two sets of figures are not on one baseline.
  The frame's time is not claimed: p50 was 2.90 to 3.50 ms after and 3.00 to
  3.59 before, which is the machine. Where it is large is a restyle that touches
  many elements with props -- a theme or scheme change, a sheet swap, a mount --
  at about 1 KB an element, so about 1 MB for the 1,056 elements of `stress`.

  The tests are in `test/style/settings-cache.test.ts`, each sabotaged: freezing
  removed (fails the immutability test), the value left out of the key (fails the
  changed-prop test and the bound test), the key lowercased (fails the changed-prop
  test on `Spin`/`spin`), the limit removed (fails the bound test), the named easing's tuple shared again and
  the non-primitive guard removed (each fails its own test).

  **`Object.entries()` in `applyPropsInto()` was left, and the stress frame cannot
  see it (SIG-907).** It builds an array of pairs per element per restyle, and a
  `for...in` that skips what is not an own property (the same set `Object.entries()`
  reads) does not. Measured both ways. On one element, 500,000 calls after 200,000
  to warm up, five interleaved runs on node 26.10.0: **two props 1,003 B before and
  812 B after, five props 1,721 B before and 1,313 B after**, the spread under 3 B.
  That is a real 190 to 410 bytes a call, 19 and 24%, and the time was not claimed,
  since runs of the same build ranged from 262 to 696 ns on a loaded machine.
  On `stress`, though, a frame calls it for about 35 elements, which is 7 to 14 KB of
  9.0 MB or 0.1%, and the frame's own run-to-run spread is 80 to 95 KB. Twenty
  interleaved pairs over two batches gave a paired median of 17.7 KB lower in the
  first (7 of 8 pairs) and 17.5 KB higher in the second (5 of 12 pairs lower), so the
  sign is noise. The ticket asked for the change if the stress benchmark showed
  the difference, and it does not, so the code is as SIG-454 left it. It is a
  three-line change if a workload that restyles many elements with props, a theme
  change or a mount, makes it worth having: a full restyle of `stress`'s 1,056
  elements is 0.2 to 0.4 MB of it.
  The "18 to 28 resolved and 11 to 23 changed" above was not reproduced in SIG-907:
  over the 300 frames of `benchmark.js` it was 13 to 51 resolved (35 at p50) and 11 to 59
  changed (30), and the frame was 8.6 MiB at `8c260977` against the 8.0 printed
  above, because SIG-900 moved it (see the figures in `src/renderer`).

- **The cascade hands back a plain resolved style per element; interning is the
  canvas's business.** That settles the question the ticket left open. A
  resolved `Style` is fifty-odd properties that mostly differ per element, while
  a canvas cell style is a foreground, a background, and some attributes
  repeated across thousands of cells -- interning pays there and not here, and
  the renderer maps one to the other at paint time.
- **A rule's selector list reports the highest specificity that matched.** A
  rule written `#go, box { ... }` behaves as though it were written once per
  selector, which is CSS; matching it once per bucket and keeping the best is
  how one rule with several selectors avoids being counted twice.
- **Matching is right-to-left and rules are bucketed by their rightmost simple
  selector** -- an id, else the last class, else the type, else the universal
  bucket -- so an element only tests rules that could possibly match it. Worth
  keeping in proportion: browsers optimize this hard because they have ten
  thousand elements and ten thousand rules, and a terminal UI has a couple of
  hundred of each. Naive may simply be the permanent answer; see SIG-65.
- **Every cascade over the same sheets shares what is read off them (SIG-1381).** The bucket
  index and the answers to `reaches()`, `readsSiblings()`, `readsPosition()` and
  `important()` were built on a cascade's first ask and thrown away with it, and a mount
  makes a cascade -- so a prompt, a spinner and a bar each read the framework sheet's rules
  again, about 3.4 us of a text prompt's 52 and 3.9 of a confirm's 40, which is 7% and 10%
  (median of 1,500 blocks interleaved against `main`, where an A/A of the same shape read
  0.99 and 0.98). They are a function of the sheets' rules and of the **order** the sheets
  are in, and nothing else -- not the media context, which `#collect()` reads per match.

  - **Keyed by the list.** A trie of `WeakMap`s down the sheets' identities, so the same
    sheets in another order are another node, a list and its prefix are two, and a theme
    nobody holds takes its facts with it. A cascade keeps the facts it last asked for and
    drops them in `#changed()`, so `add()`, `remove()` and `replace()` send it to the node
    for the new list and leave every other cascade where it was. The hot path is one field
    read.
  - **Only frozen sheets are shared, and the gate is the sheet and its rule list.**
    `parseStylesheet()` freezes the sheet, its rules and their selectors and declarations, so
    what it returns cannot change under a cache. A hand-built sheet that freezes those two
    and leaves a rule writable is trusted not to write it: checking every rule on every
    `factsOf()` would put a pass over the sheet back on each mount. A
    `Stylesheet` is also a plain object an app can build by hand and go on writing to --
    the scratch-table entry above names that as a way into a resolve -- and a cascade over
    one keeps the index it built before a write, as it always has, which a shared one
    would hand to every other cascade holding the object. That list gets facts of its own.
  - **`keyframes()` is not shared.** It is built from a `Map`, which freezing a sheet does
    not freeze, and nothing asks for it in a first frame.
  - **The borrowed tables are shared with it.** `index.spare` is taken and put back by each
    call, so two cascades matching at once -- a `StyleNode` getter that starts another match
    -- get a table each, which is the rule the entry on matching already recorded.

  `cascade-shared.test.ts` pins it from both sides: two cascades over one list answer with
  the same frozen rule objects, and an `add()`, a `remove()`, a `replace()`, another order,
  a prefix, a hand-built sheet and a sheet with an `!important` or a sibling combinator each
  leave the other cascade, and the answer to the four questions, as they were. Sabotaged four
  ways: the frozen check removed (the hand-built sheet fails), the key cut to the first sheet
  (four fail), never sharing (two fail), and `#changed()` not dropping the facts (the `add()`
  test fails).

- **`~` finds an element's place once and walks the list from there (SIG-360).**
  It used to step back through `previousSibling()`, which is an `indexOf()` per
  step, so one element cost O(n^2) and a list of n siblings O(n^3) whenever the
  left side rarely matched -- and `touchClasses()` restyles every sibling on a
  class or state change, so a hover in such a list paid all of it. Resolving
  every child of one parent against `.heading ~ row`, on a loaded machine:

  | rows  | before    | after   |
  | ----- | --------- | ------- |
  | 250   | 2.5 ms    | 1.5 ms  |
  | 500   | 8.1 ms    | 2.5 ms  |
  | 1,000 | 45.8 ms   | 7.7 ms  |
  | 2,000 | 298.2 ms  | 25.7 ms |
  | 4,000 | 2442.7 ms | 95.9 ms |

  That is quadratic over the list, as `+` and `:nth-child()` are, and it is
  **not** their cost: what is left is the backward walk itself, which tests the
  left compound against every earlier sibling until one matches, and when none
  does that is the whole list. It dominates the one `indexOf()` per element by
  far -- 135.5ms for `~` at 4,000 rows in a re-run beside 15.8ms for `row + row`
  and 14.1ms for `row:nth-child(odd)`, and a review measured 55.7ms against
  1.4ms, so the constant is roughly ten to forty times theirs. It is inherent
  to `~`, since any of those siblings could be the one that matches, and it is
  the argument against an **index cache**: a cache would remove only the
  `indexOf()`, which is the small part, and a cache keyed on a children array
  has to be cleared by every write to that array, which the element tree makes
  in place. `should find its siblings once per element, not once per step back`
  counts the entries `indexOf()` reads rather than timing anything: doubling the
  list is 8x the reads before and 4x after, and the bound is 6x.

  A **chain** of `~` steps is still cubic. `.a ~ row ~ row` with no `.a`
  backtracks the inner step from every `row` the outer one finds, the way a
  chain of descendant steps does, and the review measured 2.3, 20.1 and 155.6ms
  at 125, 250 and 500 rows, against 5.3, 59.4 and 768.8ms before. That is the
  matcher's shape rather than this defect, and a memo of which siblings matched
  the inner step would be the fix if a sheet ever needs one.

- **A cascade can take a sheet out and put another in its place, and a change to
  it restyles on its own (SIG-307).** `remove(sheet)` answers whether it was
  there; `replace(old, next)` puts `next` in `old`'s turn in source order and
  **throws** if `old` is not in the cascade. Both clear the bucket index and the
  keyframes map as `add()` does, and each of the three then calls the listeners
  `onChange()` registered. Origin order needed nothing: a theme is its own origin,
  sorted between the framework's sheet and the app's, so a theme added last, or
  inserted where there was none, still sits where a theme sits -- which is also why
  `replace()` and not `remove()` plus `add()`: the order sheets were added in is
  the tie-break _within_ an origin, and a swap that went to the end would beat a
  sibling the old sheet lost to. A sheet held twice is replaced or removed at every
  position, so "is it in there" has one answer afterwards.

  The switcher this replaces had `cascade.add(sheetFor(css))`, a
  `view.restyler.touchSheets()` and a `view.frame()`, and **prepended a reset
  sheet restating every role's properties off**, because a cascade could only
  layer: going from `MONO` to `VIOLET` left MONO's `underline` on the heading, its
  `inverse` on the error and its `italic` on the info line, since a colour theme
  has no reason to mention any of them. That was measured, and it is gone with the
  cause. The framework's own defaults are what is left when the theme sheet is
  removed, so the demo no longer restates them as a theme either, and `sigil` in
  the switcher is _no sheet_ rather than a sheet saying the same thing.

  **The cascade tells a listener _that_ it changed, not what.** The renderer
  subscribes when it mounts and lets go in `teardown()`, and the answer to what is
  a full re-match either way (`touchSheets()`, "the sheets changed, everything is
  stale") -- measured under "Style invalidation" as well under a millisecond for a
  large tree, once per frame at most, since the listener only marks and asks for a
  frame. So **no caller reaches into `view.restyler` again**; it stays on the
  handle to be read, and `touchSheets()` is the renderer's own. A listener is
  dispatched over a copy with a membership check, as every set of them in the
  renderer is. `media` is deliberately not a change: the renderer writes it on a
  resize and follows that with a restyle of its own.

  **A cascade shared by two renderers tells both,** and each answers for its own
  tree; one going unsubscribes only itself. The cascade is the one thing two
  trees can share, which is what makes the listener list and not a back-pointer
  to a renderer the shape.

- **An element with no parent is a first child.** It has no siblings, so it is
  the first of them, which is what browsers answer for the root element.
- **`:hover` parses, and matches what the input layer says is hovered.** It was
  written when mouse tracking did not exist, on the ground that the selector
  engine must not assume it never would; a selector that reads correctly and
  matches nothing is an answer, and one that throws is a missing feature somebody
  works around with a class they then cannot remove. Mouse tracking exists now:
  `createInput()` sets `hover` on the whole chain under the pointer and clears it
  as the pointer leaves -- when it was given `mouse: { motion: true }`, which is
  off by default -- so the engine needed no change -- which is the thing
  that decision was for.
- **`:focus-within` is a state to the engine, and the element tree decides who is
  in it (SIG-372).** Matching it as "this node or a descendant has `:focus`" here
  would walk a subtree per match and make the engine know what a descendant is
  for; a node that reports `focus-within` in `states` keeps the engine a set
  lookup and lets a test literal say it. The tree's half -- the focused element and
  every ancestor, carried as a count -- is in `src/element`.
- **Types, classes, and ids match case-sensitively; keywords do not.** They are
  JavaScript-land names rather than CSS keywords, so `Box` and `box` are
  different elements, while `:FOCUS` and `inherit` are read in any case the way
  every property name already is.
- **`inherit`, `initial`, and `unset` are cascade-level and a value parser never
  sees one.** `inherit` is not a colour, and it is not fourteen other things
  either, so they are recognised once rather than added to every grammar --
  which is also why `readDeclarations()` refuses them: "what does this
  declaration set" has no answer for `inherit` without a parent, and only
  `declare()` and the cascade have one. `currentcolor` is deliberately not among
  them: it needs a resolution order of its own -- a value depending on another
  property of the same element, resolved after the winners are picked -- and
  nothing needs it yet.
- **A shorthand carries the longhands it covers, next to its expander.** The
  cascade asks for the set before there is a value to expand, since
  `padding: inherit` has to reach all four edges, and a list kept in a second
  table is a list that drifts. The three multi-longhand aliases -- `font-weight`,
  `font-style`, `text-decoration` -- carry theirs the same way.
- **One scale for colour in a media query, and it is `ColorLevel`'s 0-3.** CSS's
  `color` feature counts bits per component; a second, narrower spelling of a
  scale the library already has is how two parts of one library come to disagree
  about what `2` means. Media types and `not`/`only` are out: there is one
  medium, and the other two exist to hide queries from parsers that predate them.
- **An unknown property in a stylesheet is an error, not a skipped
  declaration.** CSS skips because the web has to survive a sheet written for a
  browser that does not exist yet; a CLI ships its sheet with its runtime, so a
  typo is a bug and reporting it where it was written is worth more than
  forward-compatibility nobody needs.
- **A stylesheet error says which line, and the line is counted only when one is
  thrown.** The parser carries indices rather than lines, because counting
  newlines per rule makes parsing a sheet with nothing wrong with it quadratic
  in its own length.
- **Comments are removed by the cursor, not by each reader.** A comment may sit
  anywhere, mid-selector included, and every reader downstream would otherwise
  have to know that -- and a semicolon inside one is not a declaration boundary.
- **A backslash escapes the next character in an identifier, and the name that
  comes back is unescaped.** `.md\:flex-row` is how a class _called_
  `md:flex-row` is written, because the colon means something else to this
  grammar -- which is what Tailwind does and why its class names are legal CSS.
  What the name is compared against is the class an element carries, so it is
  the unescaped form that is stored. CSS's hex escapes (`\3a `) are deliberately
  not read: nothing generates them and they carry a trailing-space rule that is
  its own source of surprises.

### Colour degradation

- **Degradation happens at resolve time, not at paint time.** The cascade
  produces a resolved style and degradation is the last pass over it, so the
  canvas only ever holds colours the terminal can actually emit and the diff
  never compares a colour against its own approximation. The depth it degrades
  to is `media.colorLevel` -- the same number `@media (color-level: N)` reads, so
  an author's override and the automatic ladder cannot disagree about what depth
  they are on.
- **Level 2 never _lands_ on `0`-`15`, and level 2 never _rewrites_ them
  either.** Those sixteen are whatever the user's theme says they are, so
  quantizing an ordinary colour onto one makes the answer depend on a setting
  nothing here can read -- the cube and the grey ramp are fixed by the spec and
  are the only targets. A colour _declared_ as one of the sixteen is the other
  half of the same rule and passes through untouched, because AGENTS.md already
  records that a named colour stays a palette index. Getting this backwards
  turned a declared `blue` into the cube's `#0000ff` and overrode a choice the
  user had already made.
- **Matching is in Oklab, not in RGB.** The sixteen are perceptually scattered
  rather than evenly spaced, so RGB distance picks visibly wrong answers --
  `#ff8800` is numerically nearer xterm's green than its red, and perceptually
  nowhere near it. Oklab over CIELAB because it is simpler and better behaved
  around blues; either beats RGB, which is the thing actually worth avoiding.
- **There is one quantizer, it is `src/ansi/quantize.ts`'s, and the styler and
  the style engine both ask it (SIG-396).** `ansi.rgb()` and `ansi.hex()` had a
  degrader of their own -- a VGA-style sixteen (`128,0,0` for red) measured by
  the redmean weighting -- beside this one's xterm sixteen (`0xcd,0,0`) measured
  in Oklab, so one declared value drew as two colors on one terminal. Over a grid
  of 16 levels a channel, 2,499 of 4,096 colors disagreed at 16 colors
  (`rgb(0, 0, 255)` was bright blue through one and blue through the other) and
  1,288 at 256 (`rgb(0, 0, 51)` was 233 through one and 17 through the other), and
  an app mixing `ansi.*` strings with styled elements showed both. The xterm
  palette and Oklab won, for the two reasons recorded above: the xterm defaults
  are what most terminals' own themes resemble, and Oklab is perceptual where RGB
  distance, redmean included, picks visibly wrong answers. `quantize.ts` owns
  `paletteRgb()`, `oklab()`, `rgbFromOklab()` and `nearestPaletteIndex()`; it
  lives in `src/ansi` because that is the lower layer and `degrade.ts` already
  imports it, and `degrade.ts` re-exports the first three so
  `@ttylabs/sigil/style` is unchanged. Its table is built on first use rather
  than at import, which is what keeps the `ansi` entry from doing work for a
  program that never degrades a color. The output of `ansi.rgb()` and
  `ansi.hex()` changed at 16 and at 256 colors, and `ansi.ansi256()`'s at 16
  colors only (at 256 it is still `38;5;n` verbatim); that is the intended
  change. The memo stays in `degradeColor()`, which sees declared colors; the
  styler's calls are not memoized, so a color a program computes does not
  accumulate. What is _not_
  merged is the SGR parameter tables of the styler and the wrapper, which are a
  different thing, recorded as a deliberate duplicate in the root AGENTS.md.
  `test/ansi/quantize.test.ts` drives the 4,096-color grid through both paths at
  both levels and fails on any disagreement.
- **Nothing is invented at level 0.** Colour is dropped and no attribute is
  synthesised to carry what it meant: turning red into bold makes red and blue
  both bold, which preserves the emphasis while destroying the distinction it is
  pretending to keep. The rule that follows is a rule for components rather than
  for the degrader -- do not encode meaning in colour alone -- and it is an
  accessibility argument as much as a compatibility one.
- **Level 0 is plain text, attributes included.** Not only the colours: the seven
  attributes go too, which is what the styler has always meant by it -- at level
  0 `ansi.bold()` hands back the string it was given, so this is parity with the
  library's own behaviour rather than a new rule. The two ways a process arrives
  at level 0 are a pipe and `NO_COLOR`, and neither wants `ESC[1m` in the file it
  is writing. It is also what makes a prompt asked for plain text plain: the
  caret is `inverse`, and a caret drawn at level 0 would be the one sequence
  nothing could switch off. Done in `degradeInto()` rather than at emission, so
  the canvas and the string renderer cannot come to disagree about it -- the same
  reason degradation happens at resolve time at all.
- **A background degrades exactly like a foreground.** The argument for treating
  it differently is that a wrong background is more visible, and that argues for
  a _better_ match rather than a _different_ one; Oklab is already the better
  match, and a second metric would be two tables and two sets of surprises.
- **`NO_COLOR` comes through this path rather than short-circuiting.**
  `supportsColor()` already reads it and answers `0`, the renderer puts that on
  `media.colorLevel`, and level 0 drops colour. One mechanism is easier to
  reason about than two, and it means `@media (color-level: 0)` is a thing an
  author can write.
- **A `CascadeResult` carries the depth it was resolved at.** A prop can name a
  colour, so the fast path has to degrade too -- and a `level` argument on
  `applyProps()` defaulting to truecolor is a fast path that silently disagrees
  with `resolve()` on exactly the terminals degradation exists for. The depth
  travels with the result that was resolved at it.
- **The colour properties are read off the property table, not listed again.**
  A hand-written list is a second list to keep in agreement, and a fourth colour
  property that it missed would parse and cascade and then quietly skip
  degradation -- a wrong colour on screen with nothing to point at. Same rule
  `INHERITED` already follows.
- **The Oklab `b` row is the value that sums to zero, not the published
  transcription.** For D65 white the LMS rows each sum to one, so `l`, `m` and
  `s` are all 1 and the `a` and `b` rows have to sum to exactly zero or a grey
  acquires chroma. The `a` row does; the published `b` row leaves a residue of
  3.7e-8, a bias in one direction on every neutral colour there is. The test
  pins the property rather than the digits.
- **The memo is never evicted, because what reaches it is a declared colour.** An
  app has a few dozen of those, not the 16.7 million a cap would be protecting
  against -- a gradient painted cell by cell goes to the canvas directly and
  never passes through the cascade at all.
- **`quantizeColor()` is `degradeColor()` without the memo, and an image is
  why (SIG-326).** The memo is never evicted on the argument that what reaches
  it is declared colour; a photograph resampled into a box is a few thousand
  colours nobody declared, a different few thousand at every size, so a caller
  painting colours it computed asks the unmemoized half and keeps what it likes
  for as long as it likes. One function behind both rather than two matchers, so
  they cannot come to disagree about a colour -- `should give the answer
  degradeColor gives, at every level` sweeps the palette and a cube of 24-bit
  colours through both. `colorRgb()` was the private `channels()` and is
  exported for the same caller: mixing a pixel over a palette background has to
  read the palette the way the matcher does.
- **The basic sixteen are matched against the xterm defaults.** Terminal themes
  make them unknowable, and being wrong for somebody running Solarized is a
  smaller failure than refusing to degrade.

### The utility layer

The generator lives in `packages/cli/src/utilities/`; its output lives in
`packages/sigil/src/style/utilities.ts`, generated and committed. That split is
the `east-asian-width.ts` one and it is what the original wording -- "a
generator and a stylesheet rather than anything the runtime knows about" --
turns into once an app actually has to get the sheet from somewhere. Reading
`PROPERTIES` and parsing every declaration on the way out is toolchain work; a
few hundred rules of CSS is a string constant, and a string constant is not a
dependency. Regenerate with `node scripts/generate-utilities.mjs` from inside
`packages/cli`, then `pnpm fmt`; `the committed sheet` in
`packages/cli/test/utilities.test.ts` fails if the two have come apart.

- **A utility is a generated stylesheet rule, and nothing in the runtime knows
  the difference.** `p-2` is `.p-2 { padding: 2 }` -- the same class selector,
  the same specificity, the same cascade. No new resolution path, no new
  precedence rule, nothing added to the matching engine. It is a rule rather
  than an implementation detail because the obvious optimization breaks it: the
  moment somebody special-cases `class="p-2"` into a direct property write it
  becomes a parallel mechanism with its own precedence, its own bugs, and a
  divergence from the cascade that only shows up where nobody tested.
- **The keyword lists live on the property table, not in the generator.** They
  used to be reachable only inside each parser's closure, so the table could say
  whether a string was accepted but not what a property accepts -- and a
  generator had to carry a second copy of all sixteen lists and go quietly out
  of date. `fromKeywords()` puts one list where both the parser and the
  generator read it, so a keyword added to a property gets its utility free.
  What that list holds is what the engine accepts rather than what CSS has, and
  `position` is where the two part: `absolute` is a parse error, so it is out of
  the list as well, and the two utilities generated are the two that do
  something. Leaving it in would have generated a rule that the generator's own
  parse-on-the-way-out then refuses -- the build failing closed, which is that
  check working, and still not a table worth shipping.
- **What the table cannot supply is the naming, and that is the honest split.**
  The table knows `justify-content` takes `space-between`; that the utility is
  spelled `justify-between` is ours to decide, and every invented name is one
  somebody has to learn. Tailwind's spelling wherever it exists, ours only where
  a terminal has no web analogue -- `border` meaning one cell of single-line
  border, because a terminal border has exactly one width and `border-2` has
  nothing to mean here.
- **Every generated declaration is parsed on the way out.** A utility that names
  a property the table does not have, or a value the property would refuse,
  fails the build rather than shipping a rule that silently matches nothing.
  This caught `bright-black` on the first run: a fine class name and not a
  colour `parseColor()` takes, which is the hyphenated-class/unhyphenated-value
  split this file is built on.
- **Two utilities of one name is an error.** A class that quietly applies both
  is the failure a generated vocabulary is most prone to, and it happened
  immediately: `hidden` was `display: none` and `visibility: hidden` at the same
  time. Visibility's is `invisible` now, which is Tailwind's spelling anyway.
- **The whole base set ships; there is no scanner.** Tailwind's central problem
  is that the utility space is combinatorially enormous, so it cannot ship them
  all. Here the scale is bounded by the medium -- spacing is a handful of cells
  because there is nothing between one cell and two, there are sixteen colours,
  and the property set is fifty-odd entries -- so the base set is a few hundred
  rules and shipping it whole is much simpler than deciding what to leave out.
- **The base set ships and the variants do not, which is a measurement rather
  than a preference.** `md:` and its fifteen siblings multiply the base set by
  the number of variants: 383 rules and 13 KB become 4,996 and 215 KB, which is
  7.29ms to parse against the base set's 0.63ms. A CLI's whole startup is around
  35ms, so that is a fifth of it spent on rules almost no app names one of.
  `generateUtilities()` still emits them for a caller that asks; what is
  committed is the base set. Style shaking landed first and did **not** change
  this: `shakeUtilities()` filtered the _base_ set by name and printed it with
  `variants: false`, because a shake that quietly added 4,613 rules would not be
  a shake -- and that left no path by which any variant reached an app, which is
  SIG-526 and the entry below. The committed sheet is still the base set; the
  variants arrive by the evidence naming `md:flex-row` rather than `flex-row`.
- **The sheet is opt-in, and `FRAMEWORK_CSS` is not.** Every app draws a
  built-in eventually and that sheet is the vocabulary a theme restyles, so it
  is parsed for everyone. This one is 383 rules an app may never name a single
  one of, and a CLI that answers `--version` and exits should not pay to find
  that out -- so an app says `utilitySheet()` once. It is an ordinary sheet at
  the ordinary origin either way: the `@layer utilities` it is written in is
  what puts a `p-2` above an app's own `.panel { padding: 4 }`, not anything
  about how it arrived.
- **A generated declaration is spelled the way a stylesheet spells it.** The
  property table's keys are camelCase and a name resolves in both spellings,
  which is exactly what let the two printers in one generator come apart:
  `@apply` emitted `padding-top` while `generateUtilities()` emitted
  `flexDirection`, both parsed, and nobody could see it while the output was an
  intermediate nobody read. It is committed and documented now, so it goes
  through one function that kebabs it -- and that function is the runtime's
  `kebab()` rather than a local copy, which is the same rule `COLOR_PROPERTIES`
  and `INHERITED` already follow. `kebab()` takes a `string` rather than a
  `PropertyName` for a reason worth knowing: `isProperty()` is true of the
  aliases as well as the longhands, so it narrows to nothing, and the body never
  needed the narrowing -- it lowercases capitals, so a name already in kebab
  passes through as itself.
- **Arbitrary values are deliberately out.** `p-[13]` and `text-[#ff8800]` are
  what make the space unbounded again, and they are the reason a scanner has to
  exist at all. They are SIG-81's, along with the question of what a computed
  `class` expression does, which should be answered once rather than twice.
- **Nothing is generated for the animation properties, and the exception is
  explicit.** `animation-direction` and `animation-fill-mode` are keyword
  properties, so the rule above would have handed them a family each; they are
  named in `UNGENERATED` instead, with the reason under "Transitions and keyframe
  animations". The short of it is that both are half a vocabulary without the
  name and the duration beside them, and those are open-ended.
- **Two variants are better here than on the web, and one that was missing is
  not any more.** `md:flex-row` is the responsive problem a TUI actually has and
  nothing solves well today; `c16:text-red` is SIG-61's "give the author control"
  in a shape people already know. `dark:` and `light:` are there now, and the
  sentence they replace said a terminal has no such mode -- it did not until
  `prefers-color-scheme` shipped, and the reason that line and the generator's
  table had to move together is under "Light and dark". `hover:` is a variant too
  now (SIG-527, below): the line that said it waited for mouse tracking was true
  until the input layer began setting the state.
- **`focus-within:` sits immediately before `focus:`, which is Tailwind's order
  (SIG-451).** It is a pseudo-class variant like `focus:`, over the state and the
  selector SIG-372 added, so `focus-within:border-green` is
  `.focus-within\:border-green:focus-within { border-color: green }` and nothing
  else. Where it goes in `VARIANTS` is the only decision in it, because the
  focused element matches `:focus-within` too -- see "`focus-within` is carried"
  in `src/element` -- and the two rules have the same specificity, one class and
  one pseudo-class each, so the block printed later wins on that element. Tailwind
  puts `focus-within` before `focus` in v3 and v4 alike, so `focus:` beats
  `focus-within:` on the element that has the focus and only `focus-within:`
  applies to its ancestors, and that pair resolves here as it does there. It was
  the only pair that did when it landed, and SIG-528 moved the rest -- see the
  entry below. A variant still does not stack -- there is no
  `dark:focus-within:` -- so the media variants meet it only through specificity,
  where a pseudo-class variant's two beats a media variant's one whatever the
  order, exactly as `focus:` already did. And it ships the way every variant
  does: `UTILITY_CSS` is the base set, so regenerating `utilities.ts` for it was a
  no-op, and an app gets the rule when a build sees `focus-within:border-green`
  in its source (SIG-526, below).
- **`hover:` sits between `focus-within:` and `focus:`, and it is a variant
  because the state was already there (SIG-527).** `StyleState` has had `hover`
  since the selector engine did, and `createInput()` sets it on every element
  under the pointer and clears it when the pointer leaves, so the variant is the
  same one-line row `focus-within:` was: `hover:border-green` is
  `.hover\:border-green:hover { border-color: green }` and nothing else. Three
  places said it waited for mouse tracking -- the generator's own comment, this
  file, and `should have the ones a terminal can have and not the ones it
  cannot`, which asserted `not.toContain('hover')` -- and all three were
  corrected together, since the test is what would have refused the row. The
  position is Tailwind's, v3 and v4 alike: `focus-within`, `hover`, `focus`. So on
  an element that is hovered and focused, `focus:` beats `hover:`, and `hover:`
  beats `focus-within:` on the ancestor that is both -- one class and one
  pseudo-class each, so the later block wins. What a pointer does is not tested
  here: `test/input/mouse-router.test.ts` proves `:hover` is set and cleared by a
  real report, and this proves the sheet turns the state into a rule. Like
  `:hover` itself it matches only where the app asked the input layer for motion
  (`mouse: { motion: true }`, off by default for the wire cost `MouseOptions`
  records), so `hover:border-green` in an app that did not ask ships the rule and never matches it.
  A variant
  still does not stack, so `hover:` has no `md:` form.
- **The state variants are in Tailwind's order, because no app could load one
  yet and so no class string had come to depend on the other (SIG-528).** One
  class and one pseudo-class each, so on an element matching two of them the
  block printed later wins, and `VARIANTS` is the print order. Tailwind prints
  `first`, `last`, `checked`, `focus-within`, `hover`, `focus`, `disabled`;
  this printed `focus-within`, `focus`, `disabled`, `checked`, `first`, `last`,
  so `first:border-red focus-within:border-green` on a first child that held the
  focus was green in Tailwind and red here. SIG-451 recorded that and did not
  move the rows, because moving them changes which of two _existing_ classes wins
  on an element that is both -- true of any app that can load a variant, and of
  none that could until SIG-526 shipped them, in the same release. So the
  window was the whole argument for doing it then rather than after: it is a
  silent change to class strings people have written once it is closed.

  **What was checked, so it is not recalled twice.** tailwindcss 4.3.5, installed
  in the workspace, compiled `first:`, `last:`, `checked:`, `focus-within:`,
  `hover:`, `focus:` and `disabled:` and printed them in that order; the v4
  source registers them in that sequence (`focus-within`, `hover`, `focus`,
  `focus-visible`, `active`, `enabled`, `disabled`, with `first` and `checked`
  far above), and v3.4.17's `pseudoClassVariants` list is the same one. Eleven
  pairs changed which wins -- each of `first`, `last` and `checked` against
  `focus-within`, `focus` and `disabled`, and `checked` against `first` and
  `last` -- and `should let %s: lose to %s: where both match` is one case per
  pair of the seven, so the pairs that did not change and `hover`'s are pinned
  with them. A shaken sheet prints variants in this order too, so a built app
  inherits it with no change of its own.

  **The media variants were not moved, and moving them would change nothing.**
  Tailwind prints breakpoints after the state variants, so it looks like the
  same defect. It is not one: `.md\:p-2` is one class and `.focus\:p-2:focus` a
  class and a pseudo-class, so the state variant wins on specificity whatever the
  print order, in Tailwind as here, and `md:` against `focus:` never reached the
  order at all. A media variant meets another media variant by the order it is
  printed in -- `sm` through `xl`, then `c0` to `c256`, then `dark` and `light` --
  which is unchanged. The ordering stays unfinished in one place: `focus-visible`,
  `active`, `enabled` and the rest are not variants here, and the day one is, its
  place is Tailwind's too.

- **A variant reaches an app through the build, which generates the ones the
  source names; an unbuilt app gets the base set and no variants (SIG-526).**
  `focus:border-green`, `md:flex-row` and `dark:text-red` were generated, tested
  and loaded by nothing: `UTILITY_CSS` is the base set, the shake started from
  it, and `generateUtilities()` is not exported from `@ttylabs/cli`. So no class
  with a variant did anything in any app.

  The decision is the one the ticket proposed, because the build already has the
  thing that makes it cheap. `shakeUtilities()` asks the class evidence about
  every name the app could write -- each base utility, and each of the fifteen
  variants in front of each -- and `generateUtilities({ variants: [...] })` now
  takes that list of qualified names and prints exactly those rules, in the
  generator's order, inside their `@media` block where they have one. What an
  app pays is the rules it names: two variant classes is two rules and not
  the 5,745 the fifteen variants come to, and `UTILITY_CSS` and its 13 KB never grew. `variants` is
  `boolean | readonly string[]` rather than a new option because the three
  answers -- all, none, these -- are one question. A variant rule stands on its
  own, so `focus:border-green` is kept without `border-green`: a token is whole,
  and it is the name written that is evidence.

  Open evidence is held tighter for a qualified name than for a base one. A
  piece of one class counts for a variant only if the token holds a `:` and
  something beside it: `focus:border-${colour}` keeps `focus:border-*`, and
  `${hours}:${minutes}` leaves the token `:` open on both sides, which as
  evidence would have kept every variant of every utility for an app that prints
  a clock. What `focus:` followed by an unknown keeps is that variant's 383
  rules -- over-approximating, the safe direction -- and a class built wholly
  out of unknowns goes in `build.safelist`, which takes a qualified name like
  any other. A variant does not stack, so `md:focus:p-2` is evidence for
  nothing; that is SIG-528's.

  **That tightening resolves towards dropping in one shape, and it is the
  documented limit.** A variant in one literal and its utility in another,
  joined where the shake cannot see it -- `['focus', 'border-green'].join(':')`
  -- leaves `focus:` and `border-green` as two tokens and no evidence for
  `focus:border-green`, so the rule is dropped, where the base set's
  `` `${x}flex-row` `` is kept by its open suffix. (`` `${wide ? 'md:' : ''}flex-row` ``
  was the other example until SIG-578: a `?:` of literals is read as the strings
  it is, so that one is `md:flex-row` or `flex-row` and is evidence for both.
  See "Shaking an app's stylesheets" in `packages/cli/AGENTS.md`.) Counting the pieces apart would keep a whole variant (383 rules)
  for every `last:` or `checked:` that is only a key prefix, or `border-green`
  for every variant at once, to rescue a spelling nobody has been seen to write;
  `build.safelist` takes `md:flex-row` as written. Pinned by `should not
  assemble a variant out of two literals` in `shake.test.ts`, so changing it is
  a decision rather than an accident. The same evidence is why a prefix like
  `` `last:${id}` `` on a string that is no class keeps `last:*`: over-keeping, the
  safe direction, and a build whose every real class is dynamic can read `0 of 383
  utility rules, plus 383 variant rules` and not be warned -- `emptyShakeNotes()`
  counts a variant as something kept.

  **An app run from source gets the base set and no variant, and that is the
  answer rather than a gap.** `utilitySheet()` is a constant parsed at startup,
  and giving it variants means either shipping all 5,745 variant rules to everybody
  (7.29ms against 0.63ms, a fifth of a CLI's whole startup, for rules almost no
  app names) or putting a class scanner and a generator into the runtime, which
  is the dependency the zero-dependency constraint on this package exists to
  refuse -- the generator reads `PROPERTIES` and parses every declaration, and
  is toolchain work for the reason `utilities.ts` is committed rather than
  computed. So from source `md:flex-row` matches nothing and says nothing, which
  is also what `--no-shake` does: nothing sees the evidence there, and the
  sheet is the whole base set. Both are written down in `sigil.json`'s
  documentation for `shake`. The failure is a style that does not apply, in
  development, where the author is looking at the screen; a built app is what
  ships, and it is the one that is right. `test/fixtures/variants/` is the app
  that pins both halves, built and run from source, in `build-command.test.ts`.
  What a user wants who needs a variant unbuilt is a stylesheet rule of their
  own, which is an ordinary class selector and the cascade's.

- **`@apply` is one statement, and an `@apply` in a comment is not one.** The
  name list stops at `;`, `{` or `}`: a regex of `[^;}]+` also matched a brace,
  so `@apply foo { bar: 1; }` swallowed the block after it and a missing
  semicolon ran the list on into the next declaration. Whatever followed the
  last name is put back, since a source transform that eats the space before a
  `}` is one whose output nobody can diff.
- **A comment inside an `@apply` is trivia, not a boundary.** The first fix
  split the source on comments and expanded each side, which made
  `@apply p-1 /* and */ mt-2;` expand half of itself and leave the rest behind
  as a declaration the parser then choked on. Comments are trivia everywhere
  else in a stylesheet -- `#trivia()` and `#until()` in the parser already treat
  them that way -- and this reads them the same. An `@apply` that lives wholly
  inside a comment is still just a note about `@apply`, and an unterminated
  comment is an error rather than a hole to walk through.
- **`@apply` expands at build time into the component layer.** That is where the
  cascade's layer ordering puts a component rule, so an app can still override
  it with a utility -- which is the whole reason `@apply` works in Tailwind.
  Expanding at build time is also what keeps the runtime ignorant: what it sees
  is a component rule with ordinary declarations in it. A _variant_ cannot be
  applied and says so, because it is a rule in another context rather than a set
  of declarations.

### Style invalidation

- **Props do not participate in invalidation.** Props override the sheet per
  property and there are no attribute selectors, so writing a prop cannot change
  any _other_ element's resolved style -- there is no rule that could have
  matched differently. A prop write therefore skips style resolution entirely,
  re-applies props over the kept `CascadeResult`, and marks paint. That is the
  common case for a component updating itself and it costs nothing. It only
  holds because attribute selectors are out, which is why those two decisions
  are one decision.
- **Three dirty bits, each implying the ones after it.** `style`, `layout`,
  `paint`. A style change can move a box so it implies layout; a layout change
  moves what is on screen so it implies paint. `DIRTY_ORDER` is the order a
  frame settles them in and the order they imply each other in.
- **Naive, and measured rather than asserted.** A full re-match of 201 elements
  against 100 rules is 0.67ms median, 1.05ms at p95 -- once per frame at most.
  Browsers build invalidation sets because they have two orders of magnitude
  more of both. Start naive, expect naive to win permanently, and measure before
  believing otherwise. What must not happen is an architecture where the
  optimization could not be added: the seam is the set of elements `update()`
  re-resolves, and narrowing that set is the whole of what an invalidation set
  would do.
- **The guard around that measurement reads the median, not the slowest pass.**
  It took `Math.max` of twenty and compared it to 50ms, which makes a guard
  against _quadratic_ behaviour maximally sensitive to the one thing that says
  nothing about complexity: a single pass stalling because something else on
  the machine wanted the CPU. A macOS CI runner reported 59ms for one iteration
  against a local median of 1.0ms and a slowest of 1.7ms, and failed a build
  over it. A re-match that had gone quadratic is slow on _every_ pass, so the
  median catches it with the same fifty-fold headroom while an outlier no longer
  decides the colour of the build. The threshold did not move, because the
  threshold was never the problem.
- **A class change restyles the subtree, and the siblings only where a sheet reads
  them (SIG-817).** A combinator reaches downwards and sideways from an element,
  never up, so those are the only elements whose match can depend on it. Sideways
  is the half that is easy to forget and visible immediately when wrong, and it
  is **two** different things that were one sentence: inserting or removing a
  child changes what its siblings match through `:nth-child()`, `:first-child`,
  `:last-child` and `+`/`~`, and none of those siblings changed in any way an
  element-level check would see -- that is `touchChildren()`, which marks the
  parent's whole subtree and is not conditional. A _class_ or a _state_ changing
  on an element reaches a sibling only through `+` or `~`, because a structural
  pseudo-class reads where an element sits and never what its neighbours carry,
  and a class does not move it. So `touchClasses()` marks the siblings only when
  `Cascade.readsSiblings()` says some selector in some sheet has a sibling
  combinator, and the ticket asked for a wider test that also named `:nth-*`; that half is
  declined because nothing about it can be wrong -- a position changes by an insertion, a removal or a move, each of which
  marks the parent. The engine has no `:has()`, no `:nth-child(... of S)` and no
  attribute selectors, which are the three things that would make it otherwise;
  adding one means this flag has to read it.

  The framework's own sheet has no sibling combinator in any of its 36 selectors
  and neither has a built-in theme, so for an app that writes none the answer is
  always "no": a class write on a text in a live chart restyled 222 elements a
  frame before and 13 after, and the frame fell from 2.58 to 1.80 ms at p50 on
  `createStress({ table: false })`, interleaved over five runs each. An app whose
  own sheet has one pays what it paid, and that is a sheet-wide switch rather
  than a per-class one: tracking which classes the sibling rules mention would
  narrow it further and is not done -- the switch is one boolean the cascade
  answers in constant time, where the narrow one is a set of left-hand classes,
  types and states per sheet that every sheet change has to rebuild, for an app
  that has chosen to write a sibling rule and has not asked for it to be cheap.

  Like `reaches()` it reads every rule, one inside a media query that does not
  apply included, so a resize cannot make it stale, and it is thrown away with
  the bucket index when a sheet is added, removed or replaced -- a theme swapped
  at runtime is one of the three. The restyler that holds marks made under the old
  answer is not left stale by that: the cascade's own `onChange()` is what makes
  the renderer call `touchSheets()`, which re-matches everything. `should restyle
  the siblings once a sheet that reads them is added after the first frame` in
  `test/style/invalidate.test.ts` and its twin in `test/renderer/renderer.test.ts`
  are the sabotage that says so: a flag that stays false, or one that is never
  recomputed, fails both.

- **A restyle that found nothing different hands back the style the element had
  (SIG-1339).** `update()` built a new `Style` for every element it re-resolved and
  wrote it back whether or not a property had moved, and the element tree reads
  "this style is the same object" as "nothing that measured text has changed" -- so a
  class change on a row restyled its subtree and threw away every measurement under
  it, and a child going into a list threw away every row's. `#kept()` compares the
  resolve with what the element held and keeps the old object when they are equal.
  It asks `difference()` first, which is cheap and is the question the dirty bits
  need, and then `same()`, which compares every property to the end, because
  `difference()` reads two easings, or two transition lists, as equal whatever
  they hold -- an object with no `type` and no `value` compares equal to any other
  -- which is right for deciding what to repaint and wrong for deciding that a style
  may be thrown away. `difference()` itself is not changed, and neither is
  `Update.paint`/`layout`, which are by value. `test/style/invalidate.test.ts` has
  the identity kept for a class change and a prop write, a new object when a colour
  moved, and a new object when only an easing did (its premise asserted:
  `difference()` says `[]` for that pair); the last fails if `same()` is made
  to say true.
- **A child added to or taken out of a list restyles the child that went in, unless a
  sheet reads position (SIG-1339).** `touchChildren()` marked the parent's whole subtree
  because `:first-child`, `:last-child`, `:nth-child()` and the sibling combinators read where
  an element sits, so a window of twenty-two rows that moved one row down restyled
  all of them -- 49% of the busy time of a scrolling `multiselect()` key, and every
  `Style` allocated again. `Cascade.readsPosition()` says whether any rule in any
  sheet reads position (`readsSiblings()` or a structural pseudo-class, `:not()` read
  through; a rule in a media query that does not apply counts, for the reason
  `readsSiblings()` gives, and it is thrown away with the bucket index). Where none
  does, an insertion changes what no sibling matches, and `touchChildren()` marks
  only the children this restyler did not resolve under this parent. That is
  `#under`: the parent each element was last resolved under, written by `#resolve()`
  and dropped by `forget()`. It is what separates a child this restyler has not
  resolved under this parent -- a new one, or one moved from another parent while it
  stayed in the tree -- from a sibling that was not touched: an element's entry in
  `#styles` is for the ancestors it had, and a descendant combinator reads those. A
  `StyleTarget` with no `parent` is never under anything, so it is always marked, which
  is the old answer. The framework's own sheet and every built-in theme read no position
  (`test/themes.test.ts` holds that), so a prompt gets the narrow one; an app whose
  sheet has one pays what it paid.
  **A parent alone does not say an element stayed, so `touchChildren()` also compares an
  attach count.** An element taken out, written to while it was out -- which records no
  mark, because it is in no tree -- and put back under the same parent has the parent it
  was resolved under, and a class it was given would never be matched. Nor can the
  renderer be asked: a child taken out of a parent that was itself out of every tree
  is recorded nowhere, one that moved through another tree has a tree that is not this
  one, and a restyler driven by hand, as the README and `demos/element/03-focus.js` show,
  has no drain to put a check in. So the restyler keeps `#attached`, the count
  `insertBefore()` bumps with `noteAttached()` (the record SIG-771 made for the layout, in
  `src/util/attach-count.ts`, moved there from `src/layout/node.ts` because a style may not import a layout, and which `layout/node.ts` re-exports), as it stood when the element was
  resolved, and marks a child whose count moved. A first version put a `touchClasses()`
  in `drainMarks()` for a `removed` element that was still attached; a second review round
  found three orderings it missed and the hand-driven restyler, all reproduced, which is
  what moving it into the restyler was for. A move within one parent costs what it did: a
  moved child is restyled either way. `test/renderer/renderer.test.ts` pins an edited class,
  an edited prop and a child added while out, a child taken out with a parent that was
  out, one that was out for a frame, and one edited in a second tree, and
  `test/style/invalidate.test.ts` the hand-driven loop, each failing with the comparison
  removed. `test/style/invalidate.test.ts` pins both
  directions: the count of elements resolved for an insertion and for a removal
  (two, and none), the moved child restyled without a `forget()`, and five sheets that
  do read position restyling eight elements where the narrow one restyles two.
  Sabotaged three ways -- always the whole subtree, `#under` replaced by `#styles.has()`,
  `same()` always true -- each fails the test written for it and no other.

- **A `focus-within` change restyles the element it is on, unless a selector reads
  it through a combinator (SIG-372).** A focus move flips `focus-within` on every
  ancestor of both ends -- the ones they share included, since the router blurs
  before it focuses and their count passes through nought in between -- so
  handing each of those to `touchClasses()` would restyle each one's subtree and
  (where a sheet reads siblings, SIG-817) siblings: from the root, the whole tree, on every Tab. The class-change rule is wide because a
  combinator can carry a change down or sideways; a state that no selector asks
  about left of a combinator can carry it nowhere, so `touchState()` re-matches
  the element alone when `Cascade.reaches(state)` says no rule does, and falls
  back to `touchClasses()` when one does -- `.panel:focus-within .title` is still
  right, it just costs what a class change costs, which with the root among the
  flipped is the whole tree per move. `reaches()` reads every rule,
  inside a media query that does not apply included, so a resize cannot make it
  stale, and it is thrown away with the bucket index when a sheet is added,
  removed or replaced. `:not()` is read through, since `.a:not(:focus-within) .b`
  is a question about `.a`.

  An element re-matched alone is **not** in the marked set, so its children are
  forced exactly when its style changed -- the prop path's rule, and the one that
  carries `.panel:focus-within { color: green }` down to a title no mark named.
  Putting it in the marked set was the obvious way to write it and is wrong: a
  marked element's subtree is taken to be marked too, so its children would keep
  the colour they inherited before the move. So what a move from one pane to
  another costs is the two chains up to the root, each end's own subtree and
  siblings where a sheet reads them (its `focus`, which is still a class change), and the children of a
  link whose style changed, which stop there if nothing they resolve to moved --
  the root and the other shared ancestors resolve to what they were, so nothing
  under them is forced. `should restyle the two chains a focus move flips, not the
  tree` in `test/style/invalidate.test.ts` lists them, and lists that a thirty-row
  footer beside the panes is not among them. Review round 2 found the first
  version of that test leaving the root out of what it touched, which a real move
  does not.

  Measured nothing, because the claim is about which elements and not how fast:
  the full re-match this avoids is already under a millisecond for a large tree.
  What it avoids is that number becoming the price of every focus move, which is
  the same reason `~` was made linear before anybody had a slow sheet. Only
  `focus-within` goes through `touchState()`; `:focus` and `:hover` are still
  class changes, which is right for an element whose own subtree a
  `:focus .x` rule restyles and is a narrowing nobody has measured a need for.

- **The walk is in document order, because a child's inherited values come from
  its parent's _resolved_ style.** The parent has to have been resolved first,
  which is also why the prop path is a branch inside the walk rather than a pass
  after it. _When_ a parent forces its children is the entry below, and it is
  not "whenever it was restyled" -- that wording is what both of the misses
  below were compatible with.
- **Styles are compared by value, not by identity.** A `Length` is an object and
  two resolutions of `width: 4` produce two equal objects, so comparing by
  identity reports every property as changed on every restyle and makes the
  dirty bits mean nothing. Shallow is enough -- the only non-primitive a style
  holds is a `Length`, and `JSON.stringify` on this path is not.
- **`LAYOUT_PROPERTIES` sits next to the property table.** It is the one thing
  about the property set that cannot be derived from the definitions: the table
  knows what `white-space` accepts and cannot know that changing it re-wraps
  text. Three that surprise people -- `borderStyle` is layout because a border
  takes a cell on each edge while its _colour_ does not, and `textTransform` and
  `whiteSpace` are layout because both change how wide a text measures. One that
  surprises the other way: `visibility` is paint-only, because hidden content
  still takes its space, which is the layout engine's own recorded decision.
- **The resolved style does not live in a `Computed`, and that is settled rather
  than deferred.** It would make invalidation fall out of the signal graph for
  free, and it costs a graph node per element per property -- thousands for a
  tree of hundreds -- against a full re-match already measured at well under a
  millisecond. It also lands on the signals layer's own known limitation: edges
  are strong and bidirectional, so every element ever removed stays reachable
  until its sources die. Elegance that buys nothing measurable and costs a
  lifecycle problem.
- **An animation writes through to paint rather than marking style dirty, and
  it is built now.** The decision was taken here in advance and it holds exactly:
  `Animator` never calls into the `Restyler`, so the cascade is not re-run for a
  frame of an animation -- what it holds is a _presented_ style per animating
  element, built over the base style the cascade resolved. The reason is the
  measurement two entries up: a full re-match is 0.67ms per 201 elements, which
  is affordable once per frame when something changed and is not something to
  drag behind every frame of an animation. The one refinement it needed is
  **layout**, which is a different bit: an animated geometry property is in
  `LAYOUT_PROPERTIES` and the boxes really do have to be placed again, so
  `tick()` reports layout and paint separately and the frame folds the first into
  `needLayout`. See the section below for what makes that affordable.
- **The signal wiring is the renderer's, and it is now written.** `Restyler`
  still takes marks from whatever calls it -- that seam did not move -- and
  `render()` is what calls it, draining `Tree.take()` into `touchClasses()`,
  `touchProps()` and `touchChildren()` once per frame. Before it existed, an app
  that kept a `Restyler` across frames got one that re-resolved _nothing_ after
  the first, silently: the state really did change, the selector really would
  match, and the frame was never asked. `demos/element/03-focus.js` is what found
  it -- Tab moved the focus ring and the `:focus` highlight stayed where it
  started -- and it still writes the bridge out by hand, because it predates the
  renderer and demonstrates the layer below it.

- **An update walks the marks and not the tree, and `settled` is what it tells the
  writer (SIG-392).** `update()` used to visit every element on every call: two
  map lookups and a set test per element for an answer that had not moved, so a
  frame with nothing dirty cost O(tree) before anything had been asked to
  change -- measured at 0.16, 0.88 and 5.1 ms for 1,000, 4,000 and 16,000 rows
  of `box(text, text)`, and `settleStyles()` then did the same again. The seam
  this file recorded in advance, `wanted`, was the right one and was narrowed
  where the walk descends rather than where it resolves: `#route()` climbs from
  each marked element along `parent` to the root and records, per parent, the
  children with something marked at or under them, so the walk goes down only
  those. It is **not** a scan of a parent's children for the marked ones, because
  a column of 16,000 rows is one parent and the scan is the cost being removed.
  A forced subtree and a stale cascade (`#all`) still visit everything, as they
  must.

  **It is opt-in, `new Restyler(cascade, { incremental: true })`, and the renderer
  is the one caller that sets it.** Visiting everything was also the safety net for
  an element nobody reported: the "never resolved" branch resolved an appended
  element whether or not a `touchChildren()` said so, and `demos/element/02-overlay.js`
  keeps a restyler, never drains marks, and appends a menu that way -- found by
  review, drawn as unstyled text on the border with `demos.test.ts` green, since it
  asks for an exit code and an empty stderr. Narrowing the walk for everyone would
  have made "every insertion must be marked" a rule of the public `resolveStyles()`,
  and the renderer already keeps it (`drainMarks()` reports before every update).
  So the contract is narrowed instead: a restyler that was not promised the marks
  walks everything, as it always did, and `settleStyles()` writes back by walking
  for it too, because `settled` belongs to the `update()` that produced it.

  A climb that fails to reach the root -- a marked element that is not under it,
  or a `StyleTarget` literal that carries `children` and no `parent` -- returns
  `undefined` and the whole tree is walked, which is the old answer. The two
  cases are indistinguishable from here and the old answer is right for both, so
  it is a fallback and not a guess. Pinned in `test/style/invalidate.test.ts`.

  `Update.settled` is every element whose `styleOf()` or `levelOf()` may have
  changed: re-resolved, or had its props re-applied. It is **wider than
  `paint`** on purpose, and a writer keyed on `paint` is a defect -- an element
  with no colour in its style resolves to the same style at every colour depth,
  so a depth change moves `levelOf()` and puts nothing in `paint`. See "A frame
  writes back what the restyler settled" in `src/renderer`.

### Transitions and keyframe animations

A terminal is a frame loop, so CSS animation works here -- and it turns a
category of thing that was hand-written imperative code into declarative style.
Two mechanisms, both CSS's: a `transition` animates a style change caused by
anything at all, and `@keyframes` plus `animation` runs a named sequence.
`src/style/easing.ts` is the timing functions, `src/style/interpolate.ts` is what
a value is part way between two of itself, `src/style/animate.ts` is the
`Animator`, `@keyframes` is the stylesheet parser's, `prefers-reduced-motion` is
one more field on `MediaContext`, and the wiring is one block inside the
renderer's `settle()`.

- **What eleven more properties cost, measured, is 8% of a layout and nothing
  else.** The table went from 55 properties to 66, and `initialStyle()` builds
  every one of them per element -- so the question is what that does to the two
  things that call it in a loop. Measured against the same tree corpus:
  `initialStyle()` 20,000 times is **88.2ms to 95.1ms**, `declare({ width: '4' })`
  20,000 times is **100.3ms to 124.2ms**, and 200 random trees laid out at 80x24
  is **218.8ms to 235.7ms** -- +8%, +24% and +8%. The `declare()` number is the
  one that moved and it is the one that matters least: what an app declares per
  element is a handful of properties and the 24% is the fixed cost of the fifty-odd
  it does not.

  Worth writing down because the first reading of it was wrong. The layout fuzzer
  blew its ten-second per-seed timeout twice in a row while this was being written
  and the obvious conclusion was the property count; measured against `main`'s
  `src/` in the same worktree, both sides run each seed in 1.0-1.5s and the full
  suite had gone from 7s to 24s because three other agents were on the machine.
  That is the batched-against-interleaved failure this file records for the style
  shaking, met in a suite with a per-test deadline -- and the check is the same
  one: does the baseline agree with the baseline.

- **Two maps, and the split is the whole of what makes a transition start.** A
  transition animates from the value an element had _before_ the change, so the
  last base style has to be kept for every element the animator has been shown.
  The first version kept it on the same entry as the running state -- and `tick()`
  drops an entry with nothing left to say, which is exactly when there is nothing
  to animate yet, so the entry was gone by the time the change arrived and **no
  transition ever started**: every change looked like an element's first style.
  So `#base` is a record per element, the size of the tree and cleaned by
  `forget()` the way the restyler's caches are, and `#entries` holds only what is
  in flight -- which is what `tick()` and `active` walk, so the per-frame cost is
  proportional to the animation rather than to the tree.
- **The from-value is the value on _screen_, which is not the same as the base.**
  `observe()` writes the new base before it diffs, so a `#startTransition()` that
  read `entry.base` would start every transition where it was meant to end -- which
  is to say it would start nothing. It reads the running override where there is
  one, the presented style where there is one, and the style the cascade had before
  this change otherwise. All three are the same question asked of whatever is
  nearest to the screen.
- **An animated value is presented, not inherited.** A `color` transition on a
  container does not drag its text with it. Inheriting a presented value means
  re-resolving the subtree every frame, which is the one thing the recorded
  architecture rules out and which the 0.67ms re-match is the measurement for. What
  it costs is small, because the _base_ value still inherits: a selector covering
  the container and its text gives every element its own transition, all starting
  at the same moment with the same duration, so they stay in lockstep. Making
  `transition-*` **inherit** was considered for exactly that -- it would make
  `.panel { transition: color 200ms }` cover the subtree -- and refused, because a
  surprise transition on every descendant is still a surprise and a divergence from
  CSS costs everyone's intuition.
- **Geometry interpolates in whole cells, and that is what makes a frame
  skippable at all.** A box going from 10 to 20 columns has eleven visible states
  however long it takes, and the timing function decides which frames land on
  which integer. So the interpolator rounds rather than truncating -- truncating
  biases every frame downwards and leaves the last frame before the end a whole
  cell short -- and the declaration's own rule, that a fractional length is refused
  rather than rounded, is about a value somebody _wrote_ rather than one nobody
  did.
- **The frame skip is "do not set a timer", not "wake up and return early".** The
  ticket asked for the saving to be measured rather than asserted, and the
  measurement is also the argument for the shape: a loop that woke at `frameMs` and
  compared would paint exactly as often as this one does, so counting paints says
  nothing. `Animator.nextChange()` probes the interpolation forward at `frameMs`
  granularity, up to a bounded horizon of 64 probes, and answers how long until
  something would quantize differently; the renderer spends that as a longer sleep.
  Measured by counting wakes against a loop pacing itself at thirty a second:

  | what is animating                  | naive wakes | wakes |
  | ---------------------------------- | ----------- | ----- |
  | `width` 10 to 20 over 300ms        | 10          | 10    |
  | `width` 2 to 4 over 1000ms         | 31          | 4     |
  | `width` 0 to 40 over 2000ms        | 61          | 41    |
  | a colour over 1000ms, truecolor    | 31          | 31    |
  | a colour over 1000ms, 256 colours  | 31          | 11    |
  | a colour over 1000ms, 16 colours   | 31          | 6     |
  | `steps(10)` over 800ms, two cycles | 49          | 20    |

  Which says the honest thing rather than the flattering one: the saving is
  exactly `frames - distinct quantized states`, so it is **nothing** where the
  animation changes every frame -- a fast geometry change has more states than
  there are frames, and a truecolor ramp is a different colour every time -- and it
  is large exactly where a terminal animation usually lives. A stepped animation,
  which is the shape a spinner is, wakes 20 times where a paced loop wakes 49, and
  a slow small geometry change wakes 4 times where it wakes 31.

- **The horizon is bounded, and a running animation's end is woken for.** 64
  probes at thirty frames a second is about two seconds, so a transition whose next
  cell is five seconds away wakes once per two seconds rather than being solved
  exactly -- the search is linear in the probes and the point of it is to not wake
  up. The end of every running transition and animation clamps the limit, because
  the entry has to be _retired_ for `active` to go false and `active` going false
  is what stops the timer.
- **A frame asked for sooner than one already pending replaces it.** The deadline
  is a floor on the animation's own next frame and must not become a floor on
  everything else: without the `dueAt` comparison a keystroke waited out the
  quarter of a second a slow animation's next change was away. That is why the
  scheduled _time_ is tracked rather than only the fact of a timer.
- **The presented style is the same object where nothing quantized differently.**
  A text's measurement is cached per width and keyed on the resolved style
  _object_, so a new one per frame would re-wrap every string in an animating
  subtree thirty times a second -- which is the most expensive thing in the stack,
  measured at 24% of a render in grapheme segmentation alone. The object is rebuilt
  only when an override moved, or when the _base_ moved under it: a colour changing
  while a width eases has to reach the screen, and `builtFrom` answers "is the
  presented style still built over the current base" by identity, which is free and
  exact for the same reason the measurement cache keys that way.
- **A transition is interruptible, and it animates from the current interpolated
  value.** That is the first question the ticket left open and the answer is CSS's,
  because it is the only one that does not look broken: a focus ring half way
  through easing in and then unfocused has to ease back from where it is, not jump
  to the full value and ease from there. The alternative -- restart from the
  declared value -- is cheaper by nothing and visibly wrong on exactly the input
  this feature exists for, a state that toggles faster than the duration.
- **Reversal shortening is out.** CSS has a reversing-shortening factor so that
  reversing a half-done transition takes half the time rather than the full
  duration, which matters at 60fps over 200ms in a browser. At whole-cell
  quantization it changes _which_ of a handful of states you see rather than
  whether the result looks right, and it is a second timing rule to hold. Noted and
  skipped.
- **A transition whose declaration has gone is cancelled, which the diff cannot
  see.** Removing `transition: width 100ms` changes the transition longhands and
  leaves `width` exactly where it was, so nothing in the property diff is ever
  asked about the property that is running. CSS cancels there and so does this: a
  transition still easing on a rule nobody declares any more is one with no live
  writer, which is the parser's own phrase for the same shape.
- **There is no `onfinish`, and `Renderer.animating` is the one observable.**
  That is the second open question and the answer is "declarative for now, with a
  reason". An event needs a target identity, a delivery point inside the frame --
  where a handler writing a signal is the re-entrancy `runFrame()` already refuses
  -- and a story for an element unmounted mid-flight. All three have answers and
  none of them has a caller, which is the rule `which` waited on for eighteen
  months. What a caller genuinely cannot observe any other way is whether the loop
  will keep going, so that is what is exposed; a fade on the way out is the use that
  will ask for the event, and it should bring the delivery rule with it.
- **Colour interpolates in Oklab, and only between two 24-bit colours.** The
  first half is the degrader's own argument read forwards: a ramp through
  gamma-encoded sRGB dips in perceived lightness in the middle, so a red easing to
  a blue goes visibly dark half way. Measured, red is L=0.628 and blue L=0.452, so
  their average is 0.540 -- the Oklab midpoint comes to 0.539 and the sRGB midpoint
  `#800080` to 0.421. The second half is the refusal: a **palette** colour does not
  interpolate, because AGENTS.md already records that a named colour stays a palette
  index -- the basic sixteen are whatever the user's terminal theme says they are,
  so a mix through the xterm defaults would draw a first frame in a red the user
  never chose, and `DEFAULT_COLOR` has no channels at all. A pair with no path
  between them snaps at the midpoint, which is what CSS does with any value it
  cannot interpolate.
- **A mix is degraded at the level the cascade resolved at.** Degradation happens
  at resolve time, so what the animator was handed is already degraded and a mix of
  two degraded colours is an off-cube colour nothing would degrade again -- which
  would make an animation the one path in the library that emits truecolor on a
  256-colour terminal. The level is read off `cascade.media` rather than captured,
  for the reason the colour level is kept on the renderer: a resize re-reads
  `NO_COLOR`.
- **How a property interpolates is derived from the table, with two exceptions
  named and the parsers as the cross-check.** The shape of the _initial value_
  answers it -- a `Length` interpolates as a length, a colour as a colour, a number
  as a whole number, and a keyword or a flag snaps -- which is the rule
  `COLOR_PROPERTIES` and `ATTRIBUTE_PROPERTIES` already follow and is why a new
  `Length` property animates for free. `INTERPOLATION_EXCEPTIONS` names what the
  value cannot say: `flexGrow` and `flexShrink` are ratios and keep their
  fractions, and the eleven transition and animation longhands are `none`, which is
  CSS's "not animatable" and is a different thing from `discrete`. The cross-check
  is a fact about the parsers rather than about the table: a property classified
  `integer` has to **refuse** `0.5` and one classified `number` has to accept it, so
  a fractional property added without being named fails rather than being quietly
  rounded on every frame of every animation.
- **An easing is interned by its canonical shape, not by its source.** Interning
  at all is so that `difference()` answers with `===`: it compares two resolved
  styles with identity plus one branch for a `Length`, and a value type that is
  neither would mean a third branch and a list to keep in agreement. Keying on the
  _source_ is the half that was wrong: `steps(4, end)` and `steps(4,end)` are one
  timing function written two ways, and two objects meant a sheet that wrote one and
  a theme that wrote the other reported a changed property -- so the frame after
  repainted to draw exactly what was already on screen. `source` is then the first
  spelling that produced the entry, and `ease-out` and the bezier it stands for stay
  separate on purpose, because those are different things to have written.
- **A cubic-bezier may not overshoot, which is a deliberate divergence from
  CSS.** The y coordinates are held to `[0, 1]` as well as the x ones. On the web an
  overshoot curve is the point of letting y leave the unit interval; here every
  geometry property is whole cells with a grammar of its own -- a padding is a count
  and a gap cannot be negative -- so an overshoot resolves to a value no declaration
  could have written, and nothing on the property table says where to clamp it back
  to. What it would buy at whole-cell quantization is one cell of spring on a
  ten-cell box. Refused where it is written, which is the rule a fractional length
  already follows.
- **And its four components go through the `<number>` grammar, which is the one
  reader in this file that had never kept that rule.** They were read with
  `Number()`, so every trap the Style entry above exists for was open here: `Number('')`
  and `Number(' ')` are `0`, which made `cubic-bezier(0.4, 0.0, 0.2,)` the curve
  `(0.4, 0, 0.2, 0)` -- one that ends **flat** rather than at 1, so an animation ran
  a different shape from the one that was written with nothing to say so -- and
  `Number('0x1')` is `1`, so the hex that entry refuses was taken. Found by review
  in a file no earlier round had read, which is the argument for pointing a round at
  the files the previous ones skipped rather than at the diff again. `readNumber()`
  is **exported** for it rather than copied, and deliberately not re-exported by the
  barrel, so the grammar stays one implementation without becoming API -- a second
  spelling of `<number>` beside this one is how the two come to disagree about
  `1e0`, which CSS allows and a tighter pattern would have taken with it. The
  component **count** is a separate check and is load bearing on its own, which a
  sabotage had to say: `cubic-bezier(0, 0, 1, 1,)` has all four numbers it needs and
  is still malformed, and a stylesheet reports that rather than reading past it.
- **`steps()` takes at least one step, and the position hid the count that did
  not.** `parseCount()` accepts zero because every other count in this grammar
  legitimately may be, so the floor is this caller's -- and the guard next to it,
  which refuses a count and a position that leave no jumps, is exactly what hid the
  gap: `jumpsFor(0, 'jump-both')` is `1`, so three of the four positions came out
  empty and were refused while `steps(0, jump-both)` parsed. What it then did is the
  part worth writing down, because it is not a crash: `floor(t * 0) + 1` is `1` at
  **every** fraction, so it is a timing function that reports finished for the whole
  of the duration -- an animation that shows its end state and never moves. The
  existing test asserted `steps(0)`, which is `jump-end` and was refused all along,
  which is the shape this file keeps rediscovering -- a rule pinned by the spelling
  the reporter happened to write. Its own guard rather than a widened one, so the
  comment on the other stays true: with a count of one or more, `steps(1, jump-none)`
  really is the only place the count and the position are not independent.
- **A time carries its unit in a shorthand and not in a longhand, and that is
  forced rather than chosen.** `transition-duration: 300` is milliseconds, because
  there is one time unit here the way there is one length unit and spelling it every
  time is noise. In the `animation` shorthand a bare number is CSS's iteration
  count, so one grammar cannot have both -- and the two shorthands agreeing about it
  is worth more than `transition: width 300` saving two characters. The error says
  so by name, because a bare number where a time was meant is the mistake the rule
  creates.
- **A comma-separated list of transitions or animations is refused where it is
  written.** CSS lets both take a list, where every longhand holds a list of its own
  and the shorter ones repeat to the length of the first. What that costs here is
  eleven array-valued properties, a second comparison path in `difference()` and a
  repetition rule; what it buys is a per-property duration, which in a terminal is
  rare enough that nobody has asked. Several properties at one duration is still
  expressible, because `transition-property` is itself a list -- and it expands a
  **shorthand**, so `transition-property: padding` watches all four edges. Taken as
  its first entry instead, a declaration whose second half was silently dropped is
  worse than one that did not parse.
- **A `transition-property` naming something that cannot animate is refused.** The
  rule a keyword the engine ignores already follows: a
  `transition-property: transition-duration` that parsed and did nothing is a
  declaration whose author has no way to find out it was wrong. The same question
  inside a `@keyframes` is **skipped** rather than refused, because a keyframe block
  is read before anything knows it will be used as one -- and an animation that
  animated its own duration would be asking what the duration is in order to find
  out what it is.
- **`@keyframes` is parsed eagerly, resolved by name, and refused inside
  `@media`.** Eagerly because an unknown property in a stylesheet is an error
  reported where it was written, which is the rule this parser already follows and
  which deferring the read to the first frame would give up; `!important` and a
  cascade keyword are both refused there for the reason `readDeclarations()` refuses
  one, since there is no cascade to invert and no parent to inherit from. By name,
  with the last declaration of a name replacing the earlier one whole, which is CSS
  -- resolved across sheets by origin and then by the order they were added, with
  **layers and specificity left out** because a `@keyframes` is not a declaration
  and a name is matched rather than selected. Inside `@media` it is refused:
  `animation-name` resolves with no media context to hand, so a conditional block
  needs a rule for which of two matching blocks of one name wins, and inventing a
  resolution order nothing needs is how a feature that parses comes to mean
  something nobody wrote. The use that looks like it wants it --
  `@media (prefers-reduced-motion: reduce)` -- is already answered by the feature
  itself.
- **A `@keyframes` endpoint nothing declares is the element's own value.** CSS's
  implicit 0% and 100% keyframes take the underlying value, which is what makes
  `@keyframes fade { from { color: red } }` ease into whatever the element's colour
  is rather than holding red forever. Two blocks at one offset keep the later one
  per property, which is what writing them in order comes to.
- **`prefers-reduced-motion` has a real analogue here and is added the way the
  colour scheme was: one media feature, one field, one lookup.** No new resolution
  path and nothing added to the matching engine, which is the argument the utility
  layer and the colour scheme are both built on. `MediaContext.reducedMotion` is
  **required** rather than optional for the reason `colorScheme` is -- a context
  that does not say is a context that has not decided, and the type error at every
  literal in the suite is the change being visible. `DEFAULT_MEDIA.reducedMotion` is
  `no-preference`, which is CSS's initial value and means "nothing has said
  otherwise": it is deliberately not where the non-TTY rule lives, because a frozen
  constant cannot know whether there is a terminal and because the same constant is
  what `renderToString()` and a bare `Cascade` resolve against.
- **The one `if` in `holds()` became a two-entry lookup, and that is still one
  mechanism.** A second keyword feature has to say which _field_ of the context it
  compares, so `KEYWORD_FEATURES` carries the field beside the values it accepts and
  the parser and the match read the same entry. Two `if`s would be two places to
  disagree about which field goes with which feature, which is what a test named for
  it now fails over.
- **The chain is the app, then the user, then whether there is a terminal at
  all.** `RenderOptions.reducedMotion`, then `SIGIL_REDUCED_MOTION`, then
  `terminal.isTTY && !terminal.closed`. The shape is the colour scheme's and so is
  each reason: an app that names one is stating a fact about its output, the variable
  is the user correcting the detection, and a pipe, a file or a CI log has no frames
  at all -- so an animation there would write a line per tick into something nobody
  will watch play. That last term is the live region's own rule for a spinner,
  generalized from one component to the cascade, and it is why a piped app needs no
  option to behave. The variable is namespaced for the reason `SIGIL_COLOR_SCHEME`
  is, it reads the vocabulary a boolean property reads plus the feature's own two
  keywords, and a value that is neither falls through rather than deciding.
  `themedCascade()` reads it too, because that is the one place every built-in's
  cascade comes from and a sheet with a reduced-motion half would otherwise resolve
  at the frozen default for every table and every help screen there is.
- **Reduced motion is an animation that has already finished.** One sentence
  rather than two: an infinite animation has no end state to collapse to and does
  not run, and a finite one leaves behind exactly what its fill mode says it leaves
  behind -- the final frame for `forwards` or `both`, and the element's own style for
  anything else. Transitions do not start at all, which is what a style change
  looked like before any of this existed.
- **Whether an animation runs is `#syncAnimation()`'s single decision, and the
  first version took it in three places that disagreed.** A review round found all
  three, and they are one shape: that function had early exits which did not consult
  what the rest of the class consults. Under reduced motion it stored the animation
  anyway and left the _collapse_ to the per-frame arithmetic, so an infinite one kept
  `active` true and the frame loop woke every two seconds **for the life of the
  process** -- by the plainest route there is, since a non-TTY resolves to `reduce`
  and a non-TTY is the CI log the requirement was written for. With a zero duration
  it dropped the animation outright, which is right for a fill of `none` and loses the
  100% keyframe CSS applies for `forwards` -- and `animation: slide forwards` is that
  input, since an omitted duration defaults to `0s`. And a fill once left behind was
  never taken away, so it survived `animation-name: none` and a _finished_ animation
  restarted on the next unrelated style change.

  So `#commit()` names the four answers -- **runs**, **settled** at the state it
  would have left behind, **refused**, or none -- and only the first makes `active`
  true. The fill carries the name of the animation that left it, because a fill
  belongs to its animation: that is what takes it away with the name and what stops
  a finished animation restarting. And `prefers-reduced-motion` is a media query, so
  the decision is re-taken when the query's answer moves: `Animator.touchMedia()` is
  the same method name the `Restyler` carries, called from the same
  `publishMedia()`, over every element the animator has a _base_ for -- because an
  animation the preference refused left no entry behind and turning the preference
  off has to be able to start it.

- **And the `isFinite` guard the first write-up called a statement rather than a
  claim was load-bearing all along, which is the entry worth reading twice.** That
  paragraph said deleting it changed no test because `Infinity % 1` is `NaN`,
  `ease()` hands `NaN` back, every comparison in `valueAt()` is then false, both
  endpoints fall back to the underlying value, and the override is dropped for
  equalling the base -- "right by five accidents in a row". The chain breaks at the
  last link, and a review round traced it: `valueAt()` does fall back to the base at
  both ends, so `interpolate(base, base, NaN)` is what runs, and for a `Length` in
  **cells** that is `cells(Math.round(NaN))`, which is `cells(NaN)` -- and
  `sameValue()` compares `NaN === 0` as false, so the override is **kept** and a
  width of `NaN` reaches the layout engine.

  Why the sabotage reported otherwise is the part to keep: the harness was sound --
  it patched the source, ran the **whole** suite, and read every failed assertion --
  and the _fixture_ was not. The one test exercising that branch animated `left` on
  an element that declared none, so the base was `auto`, and `mixLength()` hands an
  `auto` back untouched for want of a `cells` or `percent` branch to take. On a base
  of `cells(0)` the same deletion fails the same test. A sabotage result is only as
  strong as the fixture's coverage of the branch, and the write-up compounded it by
  reasoning _forward_ from "no test failed" to a five-step justification instead of
  asking what input would make the guard matter. The branch is gone rather than
  better commented: `progressOf()` is pure timing arithmetic now. The review also
  predicted a
  `TypeError` out of `rgb()` for a colour on the same path, and that one does not
  reach: both of `valueAt()`'s endpoints degrade to the _same_ base value, so
  `mixColors()` returns early and never builds a channel. A test covers the class
  anyway, over both motion settings and every frame, because a `Length` of `NaN` is
  a wrong layout and a colour of `NaN` would be a throw from inside the painter.

- **"There is no path left that can produce a `NaN`" was the next sentence, and a
  second review round falsified it -- so the claim is an enumeration now rather
  than a sentence.** The input is the one nobody writes on purpose and it is sitting
  in this repository's own property table: **`animation-duration` starts at `0`**. So
  `animation: slide infinite` -- and equally the bare longhands `animation-name`
  plus `animation-iteration-count: infinite` -- is an endless animation with no play
  time, `#commit` tested the zero duration _before_ the non-finite count, and
  `endOf()` for it is `0 * Infinity`, which is `NaN`. Settling at `NaN` walked
  `progressOf()` straight past both of its guards, because `NaN < 0` and
  `NaN >= NaN` are each false, and the fill mode was never consulted at all. What it
  presented was `flexGrow: NaN` through `mix()` and `cells(NaN)` through
  `mixLength()`, with `active` **false** -- so no timer ran and nothing on screen
  said anything. `finalOffset(Infinity)` is `NaN` for the same reason, so "settle at
  the end" is not an answer for that input either: it is refused outright, which is
  the rule an endless animation already follows under reduced motion.

  The lesson is the one two rounds have now taught in three places, and it is not
  that the reasoning was sloppy. **A negative claim about all inputs or all callers
  cannot be established by tracing the route you had in mind.** "No path can produce
  a `NaN`" and "`tick()` drops it before anything can read it" are both of that
  kind and both were false -- the first because a default made an input nobody
  writes reachable, the second because `touchMedia()` is a reader that does not
  tick. When the fix is "this is now impossible", the thing to do is enumerate the
  defaults and the callers. So `should present a finite value for every defaulted
  and degenerate input` walks the two values that can be left out against five
  iteration counts, every fill mode and direction, three keyframe bodies and both
  motion settings, and asserts a finite presented value at six moments of each --
  about fifteen hundred assertions in place of a sentence. `easing.test.ts` and
  `interpolate.test.ts` grew the same shape of walk over their own grammars, since
  a timing function and an interpolator are what every animated value passes
  through.

- **The clock is injectable and the frame timer is unref'd.** `RenderOptions.now`
  is one function asked by the pacing, by the transitions and by the frame-skip
  arithmetic, so none of the three can come to disagree about what time it is -- and
  an animation test that waits for wall time is flaky forever, which is the same
  reason `frameMs` is an option. The `unref()` is the spinner's own rule moved up a
  layer: a frame pending is not a reason for a finished process to stay alive, and
  what keeps a real app running is stdin rather than the loop that draws for it.
- **Nothing animating still means no timer, and that took a fix rather than
  holding by itself.** The animation asks for its next frame from inside `settle()`
  rather than running a timer of its own, so `animator.active` going false is what
  stops the loop -- and for the first version that was true of a transition and
  false of an animation, which is the defect two entries up. Under reduced motion
  an infinite animation stayed `active` forever: `endOf()` is `Infinity`, so
  `#retire()` never cleared it, `nextChange()`'s `Math.min` against `Infinity`
  stayed at the horizon, the probe found no change and the loop woke every two
  seconds to present nothing. The tests could not see it because the reduced-motion
  ones asserted what was _presented_ and never `active`, while the `active` and
  timer ones were all transitions -- which the other clear in `observe()` does
  retire. Both halves are asserted now, for an infinite animation and for a finite
  one with a long duration. An element that leaves the tree mid-transition is
  **forgotten**, and what that buys is not only the leak `Restyler.forget()` exists
  for -- a transition still running on a box nobody can see goes on asking for
  frames, so the loop would spin for the rest of its duration over nothing at all.
- **A `@keyframes` with no stops in it runs nothing, which is the same rule met by
  a different input.** An empty body parses, lands in the map, and is **truthy** --
  so a found name was taken for an animation, and one with `infinite` held the frame
  loop open at the horizon forever to present nothing. It touches no property, so it
  can never change what is on screen, which is exactly what `#commit()` already
  refuses to run. Found while checking the three test files two review rounds had
  never opened, which is where it should have been found: `keyframes.test.ts` had no
  empty body, no single-ended body and no stop that sets nothing.
- **A `forwards` fill outlives its animation without keeping the loop awake, and
  it carries the name of the animation that left it.** The override is held after
  the animation is retired, so the last frame stays on screen; `active` is false,
  because nothing more will change. That is the one state where the animator is
  presenting a style and the frame loop may stop. The **name** on it is what makes
  the field's two other jobs possible: a fill belongs to its animation, so
  `animation-name: none` takes it away rather than leaving it on screen for the life
  of the element, and a _finished_ animation whose name is still declared is left
  alone rather than restarting because some unrelated property moved. Both were
  wrong while the field was a bare value map -- a colour write half a second after a
  fade finished replayed the whole fade.
- **`Settled` carries the whole animation and a `ran` flag, and both halves were
  found by a review round after the first fix looked right.** The flag is the
  distinction one field was doing two jobs without: an animation that **ran and
  finished** must not restart, and one that was **collapsed** -- by reduced motion,
  or by having no play time -- never ran, so it has to be able to start if the thing
  that collapsed it moves. Those are opposite answers to "is this finished", so
  whichever was written last was wrong. The first fix refused the restart, and the
  cost was an animation collapsed under `reduce` that could never start again across
  two `touchMedia()` calls with no frame between them -- which a resize and a
  capability reply can produce back to back.

  Two inputs also reached the restart through `tick()`'s drop condition and a test
  covered neither: a `forwards` fill whose value **equals the base**, which
  `#overridesAt()` drops for being equal, and a fill of **`none`**, which holds
  nothing to begin with. Either way the entry held no override, was dropped, and
  took the record of what had finished with it. So the drop condition keeps an entry
  whose animation ran, and `#settle()` records whatever it finds, empty map
  included -- which deleted the `values.size > 0` guard the first fix had argued was
  unreachable rather than keeping a guard with a false reason attached to it.

  And the animation is on there rather than only its name because a **sheet swap**
  is a third reader: `cascade.keyframes()` answers with new frames the moment a
  sheet is added, so a `touchSheets()` that rewrites `@keyframes slide` while
  `animation-name` stays `slide` has to reach both a running animation and a
  finished one's fill. `timing()` deliberately does not carry the stops -- correct
  for the path it was written for, a timing change, and wrong for the one that grew
  beside it -- so the keep path passes `stops` explicitly and the settled path
  recomputes when they have moved. `index()` is memoised on the `Keyframes` object
  for it, which is the right question by identity: the cascade hands back the same
  frozen array while its sheets do not move and a different one the moment they do.

- **A sheet swap reaches the animator in the frame, after the restyle, and a swap
  that moves only the `@keyframes` needed `Animator.touchSheets()` (SIG-307).**
  Verified rather than assumed, with a swap in the middle of a running transition:
  the restyle shows the animator a new base, and an interrupted transition eases on
  from the value that is on screen, not from the old target and not from the
  declared start -- the interruptibility rule above, met by a different input. And
  when the swap removes the sheet that declared the `transition`, the running one
  is cancelled, which the "declaration has gone" entry already covers. What was
  **not** covered was the case the existing tests only reached by also changing a
  colour: a theme that rewrites `@keyframes slide` while every element's resolved
  style is exactly what it was. The restyle reports nothing for it, `animate()` is
  only shown the elements whose style changed, so a running animation went on
  against the stops it indexed at start and a finished one held a fill from stops
  nobody had -- both failing tests, before the fix. The fix is `touchSheets(now)`,
  the same re-decision over every element the animator has a base for that
  `touchMedia()` is, called once from `animate()` after the observe loop so each
  base is the _new_ one, and from a flag the cascade listener sets rather than
  from the listener itself, so a swap mid-frame waits for the next one instead of
  being told twice. It also starts an animation whose keyframes **arrive** after
  the element asked for the name, which `#syncAnimation()` records as "runs
  nothing, silently" because the sheet may not have arrived yet.

- **A `@keyframes` that is missing for a while keeps its animation, and the
  animation does nothing meanwhile (SIG-307, review).** `#syncAnimation()` used to
  drop the running animation and its fill the moment `animation-name` resolved to
  nothing -- a rule written when the only way to get there was a typo or a sheet
  that had not arrived. A sheet swap makes it routine: `setTheme(A)`,
  `setTheme(undefined)`, `setTheme(A)` replayed every finished one-shot animation
  on screen and restarted every running one, which contradicts the rule above that
  only a change of _name_ is a reason to run again. CSS keeps the animation and its
  timeline across a missing `@keyframes`, so this does: a running one moves to
  `Entry.missing` with its start time, a finished one stays in `settled` with its
  `ran` and an empty stop set. While the name resolves to nothing there is no
  effect and no fill, and nothing keeps the frame loop awake -- it is not
  `animation`, which `active` reads, so an endless animation with no keyframes does
  not hold the timer open for as long as the sheet is gone. When the keyframes come
  back a finished animation shows its fill again without playing, and a running one
  is where its own clock puts it; one that ran out in between is retired by the
  next tick and settles as having run. Only the _same name_ is kept: `none`, or a
  different name, still takes the animation and its fill away, as before -- a
  parked timeline included, so the new-start path clears `missing`: it once
  survived a switch to another name that exists, and the element coming back to the
  old one resumed a long-finished timeline from its old start and animated nothing
  (round 2, probe Q1), while the stale record also held `tick()` from dropping the
  entry. **An empty `@keyframes a {}` parks the same way**, because it touches no
  property and so has the same effect as a missing one; `#commit()` with no stops
  used to drop the timeline instead, restarting a running animation through it
  (probe Q8b). Found by review (probes P6 and P7) and reproduced before the fix: a finished animation
  replayed from the start, and a running one resumed from its first frame.

- **The toolchain generates no utilities for the animation properties, and the
  exception is an explicit list.** `animation-direction` and `animation-fill-mode`
  are keyword properties, so the rule that a keyword added to a property gets its
  utility for free would have produced four and three classes. They are refused in
  `UNGENERATED` with the reason: both are half a vocabulary on their own, because
  the **name** and the **duration** are open-ended and a utility set cannot
  enumerate them -- an `animate-alternate` with no way to spell either is a class
  that cannot express an animation however many of them you write. What a utility
  layer would want instead is Tailwind's answer, a handful of named composites with
  their own `@keyframes`, which means the generator emitting an at-rule and somebody
  inventing a vocabulary of animations. Neither has a caller. The list is explicit
  for the reason the raw-control-character exceptions are one: the next property
  added to it should be a decision somebody makes.

#### The spinner port was measured and refused

SIG-62 called the spinner the strongest evidence the feature belongs -- "`steps(10,
end)` over a `@keyframes` cycling ten Braille frames _is_ the spinner, declared
rather than driven by a `setInterval`" -- and asked for the port or a concrete
reason it does not pay. It does not pay, and the reason is one sentence with three
costs under it: **the spinner animates _content_, and there is no animatable content
property.**

`content` is not in the property table and cannot be: a cell grid draws a style per
cell, and what a `text` holds is the element's own. CSS's answer for stepping
through content is a sprite reel behind a clip -- a wide strip of all ten frames
inside a one-column window with `overflow: hidden`, stepping `left` from `0` to
`-10` with `steps(10, end)` -- and every piece of that exists here. What it costs is
what decided it.

- **A reel necessarily overflows its window, and `arrangedExtent()` did not
  intersect the clip. SIG-130 closed that, so this cost is gone and the other two
  stand.** The strip has to be its natural width or `text-overflow` cuts it to the
  one column the window gives, which is the whole mechanism gone -- and the extent
  walk took `box.x + box.width` of every node with no reference to `element.clip`,
  so an auto-width canvas would have claimed the reel's full width. Every live
  spinner frame would have been nine columns wider than it needs, which is the one
  thing `width: 'auto'` exists to prevent. That walk stops at a clipping box now,
  measured on the reel's own shape: a ten-column text inside a one-column
  `overflow: hidden` window reports a width of one where it reported ten. The enabling change was correctly **not** taken here -- it is
  in the layout and paint layer and it changes `renderToString()` for every
  clipped tree -- and it got the ticket of its own this paragraph asked for. The
  name still matters when reading this: it was `arrangedExtent()` specifically,
  not extents in general, since SIG-110's `Element.extent` already stopped at a
  clipping box.
- **The keyframes cannot be static, because the travel is a runtime argument.**
  `createSpinner({ frames })` takes its own frames, so the reel's travel is
  `-frames.length` and the step count is `frames.length`. A sheet cannot say that,
  so every spinner would parse a stylesheet of its own -- which means plumbing a
  `sheets` option through `mountLive()` and `themedCascade()` for one component.
- **The frames would have to be padded to a common width.** `frames[frame %
  frames.length]` handles any frame content today; a reel with a uniform step offset
  does not, so a caller passing frames of differing widths gets half a glyph.

Against that, what the port deletes is the `setInterval`, its `unref()` and its
cleanup: fifteen lines, replaced by more than fifteen. And the ticket's own
constraint is the clearest argument of the three, because a wider live canvas is
observable: it says the facade's behaviour must not change, "including the
piped/non-TTY behaviour, which AGENTS.md says is byte for byte what it was".

So the line under "The built-in components" in `src/components` has been
corrected rather than left: the spinner's `setInterval` is where a `steps()`
keyframe animation goes **when there is a content property**, which there is
still not -- the clip-aware extent walk the first version of this sentence
also waited on arrived with SIG-130, and on its own it is not enough, because
the two costs below are about the keyframes rather than about the grid. What
the feature is proved on instead is `demos/style/03-animation.js`, which
transitions a width, two colours at one duration and a focus ring, runs an
infinite `@keyframes` with `alternate`, and prints frames painted against the
thirty a second a loop without the frame skip would have drawn.

> Moved: _What the sabotage pass caught, and what it got wrong_ — see [docs/history/transitions-and-keyframe-animations.md](../../../../docs/history/transitions-and-keyframe-animations.md).

#### What is deliberately out

Each of these is a decision rather than an omission, and each is one somebody will
reach for.

- **Per-keyframe timing functions.** `animation-timing-function` inside a keyframe
  block means the easing changes between stops, which is a second timing rule and a
  second place for the measure and the paint to disagree about where a value is.
  The animation's own easing covers the whole iteration.
- **`animation-play-state`.** Pausing needs a second clock -- elapsed time has to
  stop accumulating while the state is `paused` and resume from where it was -- and
  nothing asks for it. A component that wants it today sets `animation-name: none`,
  which stops the animation and loses its phase.
- **More than one animation or transition per element.** The comma list above, read
  from the other side.
- **`animation-composition`, `@starting-style`, and `currentcolor`.** The first two
  are CSS features that depend on a composite ordering this cascade does not have;
  the third already has a recorded entry saying it needs a resolution order of its
  own.
- **An interpolation that can produce a value the property would refuse.** The
  overshoot refusal above is the general form: there is no clamp table, so the
  grammar is held where the value is read.

### Gradients: a helper over two existing functions

`src/style/gradient.ts` colours a string along a list of stops (`gradient()`),
draws a box whose border is coloured the same way (`gradientBox()`), and exposes
the colours themselves (`gradientColors()`). The owner's decision on the ticket's
first question was a helper and not a property, and it holds up: a
`linear-gradient()` value would reach the cascade, inheritance, the animator and
the canvas, for something whose use is a banner, and a string already carries its
own colours so none of them has to know.

- **It lives in `style/` because both halves of the colour model do.** The mix is
  `mixColors()` and the depth is `degradeColor()`, so a gradient is a third caller
  of two pure functions. `ansi/` was the other candidate for a string-in,
  string-out surface and was refused, for a reason SIG-396 has since removed:
  `ansi` had its own, different downsampling (`rgbToBasic()`, `rgbToAnsi256()`),
  and a gradient there would have been a second colour model beside the Oklab one,
  with a ramp that quantized differently from the same colour in a stylesheet.
  Both now ask one quantizer (see "There is one quantizer" under "Colour
  degradation"), so `style/` stays the home on its own merits: the mix is here.
  The only change outside this file is
  `colorParams()` in `canvas/style.ts` gaining an `export`, so the SGR a cell is
  emitted with is the canvas's own spelling rather than a copy.
- **The stops must be 24-bit, at every level.** `mixColors()` refuses a palette
  index for the reason a transition does, and a transition answers that by
  snapping at the midpoint. For a ramp that is two bands, which is the one thing a
  gradient is not, so it is an error -- and at all four levels, because a stop list
  that works on a truecolor terminal and throws on a 16-colour one is the worse
  failure.
- **Level 1 is one colour, the first stop's, and level 0 is the text.** Quantizing
  a ramp onto the sixteen gives bands of unrelated hues, which reads as a
  rendering fault where a single colour reads as a choice. "First" rather than
  "nearest to the average" or "the middle": it is the one an author controls, and
  it is the colour the ramp starts as on every other terminal. Level 0 is a pipe
  and `NO_COLOR`, as it is everywhere else, and returns the string unchanged --
  validated first, so a bad stop does not hide behind a pipe.
- **The level is an option defaulting to `ansi.level`, not read from the cascade.**
  A helper that returns a string has no `media` to ask, and `ansi.level` is the
  detection the styler already uses. The helper keeps no state of its own.
- **It does not read the quiet axis.** It returns a string and the caller does the
  writing, which is `table()`'s side of the line `output.ts` draws.
- **A cluster is coloured by the middle of its columns.** So a narrow character is
  exactly its column and the first and last cells are the first and last stops,
  while a wide character at an end is within half a cell of the stop. Starting
  columns would have left a trailing wide character a whole cell short. Several
  lines ramp over the widest, so a column is one colour down a block.
- **The ramp owns the foreground; every other sequence is kept.** The text is
  split with the same matcher `strip()` uses, sequences pass through and take no
  column, and the ramp forgets what it last wrote after one, since the text's own
  reset may have undone it. A line closes with `ESC[39m` and not a full reset, so
  an outer bold or link survives.
- **The memo behind `degradeColor()` is used, not bypassed.** The "Colour
  degradation" entry says a gradient painted cell by cell goes to the canvas and
  never through the memo; this one does go through it, because it has no canvas to
  go to. The cost is up to one entry per distinct ramp colour at level 2, and a
  ramp is a function of its stops and its width, so a repeated one hits. Not
  evicting is still right for the reason given there; a caller generating
  thousands of different stops would be the case to revisit.
- **There is no special case for the ends.** `mixColors()` at 1 came back exact for
  every pair of a sweep of the cube, and a cell on a stop returns that stop as
  written, so a guard for a round trip landing a channel off was written, found
  nothing could fail it, and was taken out.
- **Borders are a column ramp, nothing more.** The narrowest cut that needs no
  property: the five glyph sets `border-style` draws (a second spelling of
  `element/paint.ts`'s table, kept honest by a test that renders a real bordered
  box beside each, since `style/` cannot import `element/`), each cell coloured by
  its column across the whole box. So the left edge is the first stop all the way
  down and the right edge the last.
- **Deliberately not done.** A perimeter ramp that runs round the box (it has a
  seam where the end meets the start, and wants a direction option); vertical and
  angled ramps; stop positions (`#f00 30%`); a title set into the border (that is
  `note()`'s); wrapping; a background ramp; a `border-color` or `color:
  linear-gradient()` value, which is the style property the owner declined. Palette
  stops that blend through the xterm defaults, for the reason above. Not registered
  for `sigil add`: the registry lists component files an app edits, and this is a
  runtime helper with nothing to eject.

### A coded `StyleError`, and what a stylesheet makes of one (SIG-904)

The codes and the rules are in "Coded diagnostics for templates, elements and
styles" in `src/template/AGENTS.md`; this is what is particular to the style
parsers, which are the one place an error is **wrapped** by a second parser.

- **A `StyleError` is still a `StyleError`, and it now has a `sentence`.** The
  helper `styleDiagnostic()` builds `diagnostic(StyleError, ...)` and records what
  the error said without the code in front and the guide line behind. A stylesheet
  says the line a fault was on by catching a value parser's error and building a
  new one -- `Invalid stylesheet (line 3): <what the parser said>` -- and with a
  coded message that would have put `[CODE]` and a guide link in the middle of
  another sentence, which is why the sentence is kept apart from the message
  instead of being cut back out of it. `#guard()` rebuilds from `err.sentence` and
  under `err.code`, so a bad colour inside a rule is `SIGIL_STYLE_VALUE` with the
  line in its sentence, and a fault in the sheet's own structure is
  `SIGIL_STYLESHEET_SYNTAX`. Cutting the sentence out of the message by its shape
  was refused **inside this package**, since the layout of that message is
  `diagnostic()`'s and SIG-902 changes it. A template error has no `sentence`, so
  the toolchain's `escapeFailure()` and the tests' `sentence()` do read the shape,
  once each, and a change to the layout has those two places to follow. An error an app throws itself has no code, and its `sentence` is its
  message. Pinned by `test/style/diagnostics.test.ts`, which fails when the wrap
  uses the message.
- **Four helpers and not fifty literals.** `valueError()` and
  `unknownPropertyError()` in `value.ts`, `selectorError()` in `selector.ts`,
  `mediaError()` in `stylesheet.ts`, and `#fail()` for the structure of a sheet.
  Each holds its code's literal once, which is what the agreement test reads, and
  a bundle holds it once rather than at each of sixty sites. `valueError()` is also
  what `shorthand.ts`, `easing.ts`, `properties.ts` and the cascade-keyword refusal
  in `index.ts` call: the same mistake and the same sentence shape.
- **A media query is the stylesheet's.** `parseMediaQueryList()` is exported, and it
  has no code of its own: a query that cannot be read is `SIGIL_STYLESHEET_SYNTAX`
  whoever called it, because the guide for "a stylesheet did not parse" is the one
  that says which at-rules sigil reads.
- **The escape rule is untouched.** Every value is still escaped at the line that
  holds it, and `StyleError` and `#fail()` still escape nothing -- the sentence is
  escaped before it is given to either, as SIG-572 says. What changed is the test
  that reads a message for a control character, which now reads the sentence: the
  newline in front of a guide is one. The demo `demos/style/01-cascade.js` prints
  the first line of each refusal, the code and its sentence.
- **`gradient.ts` and `output.ts` stay plain `TypeError`s.** They are functions
  checking their own arguments, which is SIG-534's line.

### The layers are API, and the frame loop's steps are not exported (SIG-1224)

`canvas`, `style` and `element` are published subpaths, and `demos/element/01-tree.js`
drives all three by hand with no renderer, so SIG-1115 decided they are public API under
the package's semver. What that left open was **which names**: a barrel re-exports whatever
a module exports, so each of the three carried the names the renderer and the input router
call between layers, exported because nothing said not to. 88 names were undocumented
across the three, and a name that is public at 1.0 has to be kept. The README's "The
layers" says what each layer is and how they stack; this is how a name was sorted.

- **A name is documented when something outside the package calls it, or when it is a
  piece of a model the README explains; it is unexported when it exists so that two
  layers can cooperate inside one frame.** The first is tested against the demos, the
  toolchain and `@ttylabs/screenshot`, which import `PROPERTY_NAMES`, `kebab`,
  `readDeclarations`, `getQuiet`, `forcedScheme`, `paletteRgb`, `CONTINUATION` and
  `DEFAULT_STYLE` among them. The second is a judgment, and the cheap side of it is that
  adding a name back is a minor release and removing one is not -- so a doubtful name went.
- **What went.** From `style`: `Animator` and `AnimationFrame` (the clocked half of
  transitions; nothing outside the renderer ran one, and the pure half -- `ease()`,
  `parseEasing()`, `interpolate()` -- stays), `DIRTY_ORDER`, `UNIVERSAL_KEY` and `keysFor()`
  (the cascade's rule index), `SCHEME_MIDPOINT`, `degradeInto()` (`degradeStyle()` is the
  copying form and the one that stays), `oklab()` and `rgbFromOklab()` (`mixColors()` and
  `degradeColor()` are what they were for), and the declaration plumbing
  `readSettings()`, `resolveKeyword()`, `wideKeyword()`, `longhandsFor()` and
  `shorthandLonghands()` with the `Setting` and `WideKeyword` types, which
  `readDeclarations()` and `expandShorthand()` cover from outside. From `canvas`:
  `composite()` and `compositeAll()` (`canvas.layers` is how a layer is added, and
  `present()` composites it), `RESET` and `LINK_OFF` (escape strings the diff writes), and
  `selectionRuns()`, `selectionText()`, `inSelection()` and `paintSelection()` (the frame's
  reading and painting of a selection; `createSelection()`, `Renderer.setSelection()` and
  `Renderer.selectionText()` are the API). From `element`: `hitTest()`, `ancestry()`,
  `paintOrder()` and `contains()` (the input router's), `clipsContent()` and `overlaps()`,
  `selectableAt()`, `arrangedExtent()`, `settleResized()` and `settleStyles()`
  (`resolveStyles()` is the settle a caller who is not a frame loop wants). None is
  imported by a copied component, which was checked against the generated registry
  before anything moved: a name `sigil add` copies can never be unexported.
- **They are still exported from the module that defines them.** Every in-repo import
  of one -- the renderer's, and 23 test files -- was repointed from the barrel to that
  file, so nothing but the three entries changed. `test/layers.test.ts` lists the names
  and fails if one comes back, and pins twelve names the demos and
  `@ttylabs/screenshot` drive the layers with (the cell constants, `createTree()`,
  `resolveStyles()`, `Cascade`, `Restyler` and the rest of that hand-driven path). It does
  not pin every name something outside imports: the check against the demos, the toolchain
  and the registry was made by reading them when this was decided, and SIG-1220's test is
  the standing one.
- **A layer imports nothing above it, and that is a test now.** The same file reads every
  relative import under `canvas`, `style`, `layout` and `element`, in a file at any depth and
  up any number of levels, resolves it against the importing file and takes the first folder
  under `src/` it lands in. It is an **allowlist**: a layer may import itself, a layer below it
  and `FOUNDATION` (`ansi`, `output`, `png`, `signals`, `terminal`, `util`, `width`, `wrap`), and anything
  else fails, so a module nobody listed as above cannot be reached quietly. The first version
  listed what was above instead, read one folder deep and matched one `../`, so a nested file,
  a `../../` or an `element` import of `form` all passed; review found it. What a layer **loads** is held to the same list too: every value import is followed
  from the layer's files, file by file and through the foundation, and a file reached outside
  the list fails with the chain that reached it. Held to it file by file rather than by folder,
  because `util` is a folder of unrelated helpers and one of them reaching `types.ts` and the
  parser does not put the parser under a layer that never loads that helper; a type import is
  not followed, since it loads nothing. The second review found the first version of this
  check, which only asked a foundation module not to import a layer directly, so
  `canvas -> signals -> renderer` passed. `output` joined `FOUNDATION`, measured: `terminal`
  loads it. Comments are taken out before imports are read, so a docblock example is not one. A type-only clause ends at a `;` or an `=`, so `export type Size = { ... }` is an alias and the value import after it is still read as one; the third review found it reading on to the next `from`. The one exception is `TYPE_ONLY`: `element/index.ts` imports the
  handler _types_ from `input`, which builds on element, so the edge is tolerated as `import
  type` and a value import there fails. The reader is tested on a fixture tree, and sabotaged
  on the real one with a `style/zz/x.ts` importing `../../form`, and with `width/index.ts`
  importing `../form`, which the load check names for every layer that loads `width`.
- **`StyleError` is documented, and `code` is not in its type.** It is what
  `parseStylesheet()`, `declare()`, every value parser and the selector and media-query
  readers throw, and an app that takes a stylesheet from a user plausibly catches it. The
  README documents `instanceof`, `sentence` and the codes in `docs/errors.md`. `code` is on
  the error at run time and absent from the class, because `diagnostic()` accepts a class
  only if its `code` is `undefined` -- that constraint is what keeps a `CLIError` from
  being given one -- so reading it is `(error as { code?: string }).code`. Declaring it
  would mean changing that constraint, which is the coded-diagnostics design (SIG-534) and
  not a documentation ticket; it is listed as a follow-up on the PR.
- **Types were left as they were, and SIG-1239 sorted them.** `SelectionRun` and `Selectable`
  were still exported with no function left to return them, and `ReducedMotion`, `Update`
  and the rest were exported with the functions that use them. SIG-1220's check was on
  values, and SIG-1231 added the type check; SIG-1239 took the layers' share of it, 145
  names across `./canvas`, `./element`, `./renderer`, `./signals`, `./style`,
  `./template`, `./theme`, `./vt` and the two JSX runtimes. **A type follows the function that
  takes or returns it, and that is the rule it was sorted by**: a type that something public
  mentions is documented in a `#### The types` section at the end of the README's section for that
  subpath, an entry each with the shape and what it is for; a type that only an unexported
  function mentions is unexported with it. That is **seven** names, each verified to have no reader
  outside its own file. Three are the selection functions': `Selectable` from `./canvas` (taken
  by `selectionText()` and `paintSelection()`), `SelectionRun` (returned by `selectionRuns()`),
  and `Selectable` from `./element` (returned by `selectableAt()`). Four are the `./vt` parser's,
  `Parser`, `ParserHandler`, `CsiSequence` and `Param`, whose only function was `createParser()`,
  which SIG-1229 unexported: they went with it rather than being documented as a promise about a
  function nobody decided to keep. No public signature reaches one -- `Emulator` holds its parser in
  a `#parser` field and reads `CsiSequence` only in private methods, which a declaration file
  writes as `#private` -- so do not re-export them for completeness.
  Nothing was put on `ALLOWED_TYPES`: every other name is in a signature a caller writes
  or reads -- an option bag, a handler an element hook takes, a value of a property or a
  piece of the model the README already explains (`Marks` is what `tree.take()` returns and
  `Placed` is the type of the `shifted` collector `arrange()` keeps, which is the next
  entry's). `should not export a type that only an unexported function mentions` in
  `packages/cli/test/api-surface-types.test.ts` holds all seven off the declarations. The JSX
  runtimes' `Children`, `HostProps`, `Reactive` and `JsxFactory` are documented in a
  `#### The types` paragraph on the page `./jsx-runtime` and `./jsx-dev-runtime` share. The
  SIG-1239 group in `PENDING_TYPES` is empty and removed.
- **`arrange()` keeps two parameters that are the frame loop's.** `resized` and `shifted`
  are collectors the renderer passes, and they are in a public signature. They are not
  documented beyond one sentence saying a caller drawing once leaves them out; changing
  the signature is SIG-1225's kind of ticket, and is a follow-up.

### An idle restyler answers without a walk, and quiet is asked without the terminal (SIG-1338)

- **`Restyler.update()` returns one shared empty `Update` when nothing is marked.** An
  incremental restyler that is not restyling everything, with no marked style, prop or
  `alone` set and a style already held for the root, would visit nothing and say nothing --
  and building three sets, a route, a stack and three more sets to say so was most of what
  a frame with nothing dirty cost. Every condition is one the walk reads, and each has a
  sabotage in `invalidate.test.ts`: dropping the `#styles.has(root)` one leaves a second
  root unresolved, and a restyler that is not incremental still walks, because it finds elements
  nobody reported. The three sets are `SealedSet`s (`src/util/sealed-set.ts`) that throw
  on a write, so the one answer cannot be added to.
- **`isQuiet()` is the quiet half of `resolveOutput()`, and `resolveOutput()` calls it.**
  The question a progress bar asks on every `write()` and a lazy facade's `writeLine()`
  asks is only whether anything draws, and the fold's other half reads the terminal and the
  motion variable. It is exported from `style/output.ts` and **not** from the barrel or
  from any published subpath, so there is one definition and no new public name; a registry
  component cannot import it, which is why `progress.ts` still asks `mountLevel()`.
  `output.test.ts` checks it against `resolveOutput()` for every combination of statement
  and request, so the two cannot come to disagree.

### The stylesheet engine is not exported, and what moved (SIG-1272)

`@ttylabs/sigil/style` had 69 values, and 49 of them had no importer outside `packages/sigil/src`:
43 were unexported and 6 moved, which leaves 20.
Decided from import statements rather than a word search -- every `.ts`, `.tsx`, `.js` and
`.mjs` file in the repository outside `packages/sigil/src` and its tests, plus the generated
`registry/` (which is what a copied component imports), read with `oxc-parser` for specifiers
that name the entry. The readers were `demos/`, `examples/`, `website/`, `benchmarks/`,
`packages/cli` (source, tests and fixtures), `packages/screenshot` and the registry. What nobody
imported was **unexported**: the selector and declaration parsers (`parseSelector()`,
`parseSelectorList()`, `parseDeclaration()`, `compareSpecificity()`, `matches()`,
`expandShorthand()`), the value readers (`parseColor()`, `parseLength()`, `parseTime()`,
`parseEasing()` and the rest), the tables (`ORIGINS`, `LAYERS`, `STATES`, `INTERPOLATION`,
`INHERITED`, `COLOR_PROPERTIES`, `LAYOUT_PROPERTIES`, `ANIMATABLE_PROPERTIES`,
`SHORTHAND_NAMES`), the colour and easing helpers (`degradeColor()`, `degradeStyle()`,
`mixColors()`, `ease()`, `interpolate()`, `LINEAR`), the motion and scheme plumbing
(`forcedMotion()`, `resolveMotion()`, `schemeForBackground()`, `luminance()`), `matchesMedia()`,
`parseMediaQueryList()`, `difference()`, `isKnownProperty()` and `AUTO`, `NONE`,
`cells()` and `percent()`.

- **What only the toolchain imports is on `./internal/toolchain`**: `PROPERTIES`,
  `PROPERTY_NAMES`, `isProperty()`, `kebab()` and `readDeclarations()` (the utility generator in
  `packages/cli/src/utilities/`) and `getQuiet()` (`report.ts`). `readDeclarations()` lives in
  `style/declare.ts` beside `declare()` and `isKnownProperty()`, which used to be written in
  `index.ts` itself (`declare()` is still exported, below): an entry file that is also where three functions are defined cannot stop
  exporting them without moving them. In-repo importers (the element and template layers, the
  theme, the renderer, and the tests) read the module that defines a name, the way SIG-1224 did.
- **What stays is what somebody imports.** `Cascade`, `Restyler`, `parseStylesheet()`,
  `applyProps()`, `DEFAULT_MEDIA` (the QR code), `colorRgb()` and `quantizeColor()` (the image and
  the treemap), `paletteRgb()`, `forcedScheme()`, `schemeFromEnv()`, `schemeFromTerminalEnv()`
  (`@ttylabs/screenshot`), `setQuiet()` and `resolveOutput()`, the gradients, `utilitySheet()`,
  and **`UTILITY_CSS`**, which only two tests in `packages/cli` import but which is the raw text of
  a documented sheet. Every **type** stays: they are what a `Stylesheet`, a `Style`, a `Rule` and a
  `Cascade` are made of, and an unexported name in a public signature is one an app cannot write.
- **`declare()` stays**, with its `Declarations` type, because
  `packages/sigil/scripts/layout-measure.mjs` loads it from a built checkout, base and head, and builds
  every layout's styles with it. That import is not a specifier: it is `import(join(root, 'dist',
  'style.mjs'))`, so the scan above, which looks for the entry's name, missed it, and
  `packages/cli/test/layout-measure.test.ts` failed when it went. **The scan is not complete for a
  script that builds a path**; the full suite is what found it. A script that loads `dist/style.mjs`
  by path is `terminal-probe.mjs` too, and takes `schemeFromEnv()`, which stays.
- **`StyleError` stays** although nothing outside the runtime imports it, because
  `parseStylesheet()` throws it and an app that reads a stylesheet from somewhere else catches it
  with `instanceof`, which the README shows. It is the one name kept on a reasoning other than an
  importer, and `layers.test.ts` says so by listing it among what must still be exported.
- **The README's own examples were not counted as users.** A snippet is not an importer, so
  the sections of the README that documented the engine were removed rather than kept as a reason
  to export it. `declare()` stayed for the script above, and that the `layoutTree()` example
  also uses it is a coincidence rather than the reason.
- **The README says so once**, at the top of `sigil/style`, and the sections that described the
  engine (the property tables, the value parsers, timing and interpolation) are gone, with the
  CSS examples they stood beside rewritten as CSS.
  `should not export the stylesheet engine's own parts` in `layers.test.ts` holds the names off the
  entry; `the toolchain's names` in `dist.test.ts` (`TOOLCHAIN`) holds the moved ones on the
  toolchain entry and on no other.
