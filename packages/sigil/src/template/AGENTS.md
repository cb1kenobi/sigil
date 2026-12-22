# `packages/sigil/src/template` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Templates

- **The toolchain is proved by a spawned `tsc` and a spawned node, not from
  inside the suite.** Everything in `test/template/` reaches JSX by calling
  `jsx()` and `jsxs()` directly, which is what the transform emits -- so it
  proves the runtime and cannot prove `jsxImportSource` resolving
  `@ttylabs/sigil/jsx-runtime`, the `exports` map answering for that subpath, or
  node importing what `tsc` wrote. `packages/cli/test/template.test.ts` is the
  other half, for the reason `typescript.test.ts` and the demos already live
  there: vite transforms whatever a test file imports, and a spawned process is
  the whole difference. Not theoretical -- `jsx-dev-runtime` did not exist for a
  while and every test passed throughout, because the production transform never
  asks for it and nothing compiled a `.tsx` for real.
- **The three fixtures behind that test are one component written three ways**
  -- by hand, through the tag, as JSX -- and asserting they agree is the
  differential invariant taken across the package boundary. They began as an
  ergonomics comparison for choosing the design, in a directory called
  `prototype/` that nothing ran; the comparison did its job once, and what was
  worth keeping was the check, so it became one. A `.tsx` fixture is excluded
  from its package's own tsconfig and checked by the one the test drives, since
  the package pass has no `jsx` settings and should not grow them for a fixture.
- **Two frontends, one IR, one emitter.** JSX and the `ui` tag both build
  `IRNode`s and both hand them to `emit()`, so there is exactly one
  implementation of what a template _means_. Build-time and runtime parsing
  separately is the failure SIG-69 exists to prevent: a template that behaves
  differently after `sigil build` than it did in development is close to
  undebuggable. `test/template/tag.test.ts` asserts the two build the same tree
  from the same template, and it has already caught a divergence introduced by
  a fix to something else.
- **JSX is the canonical syntax and the `ui` tag is the zero-build one, because
  Node's type stripping does not handle JSX and will not.** Stripping is erasure
  and JSX is a transform, so a `.tsx` command module cannot run under the rule
  recorded above that a command module may be TypeScript with nothing compiling
  it. What JSX buys in exchange is what a tagged template cannot have: prop type
  checking, completion, go-to-definition and rename, in every editor, with no
  extension installed.
- **A function-valued prop or child is reactive; a value is static.** `{count}`
  is reactive, `{count()}` is a snapshot, `{() => count() * 2}` is reactive. It
  is the convention `renderer/control.ts` already follows, where `ShowProps.when`
  is `() => T`. Solid reaches fine-grained JSX by compiling `{count() * 2}` into
  a getter and pays for it by having JSX mean different things compiled and
  uncompiled; here no compiler rewrites an expression, so a build step is a
  **pure optimizer** -- it may hoist, fold, resolve class names and pre-measure,
  and it may not change what anything evaluates to. The price is
  `{() => count() * 2}`, which for CLI-sized templates is cheap, and `{count}`
  for the bare accessor is shorter than Solid's `{count()}`.
- **The interpolation is `${}` because it is the only one there is.** A template
  literal splits on `${}` and nothing else, so `{expr}` arrives as literal text
  and evaluating it would need `new Function` -- which the backends rule out.
  Not a preference.
- **A component is interpolated in the tag, never named.** `<${Counter} />`,
  because a tag function has no scope to look a name up in: the alternatives are
  a registry, which costs tree-shaking, or this. Host elements stay bare, since
  `box`, `text` and `raw` are the only three and need no lookup.
- **`jsx` and `jsxs` are not the same function, and aliasing them is a
  divergence.** `props.children` is a _single child_ in `jsx` and a _list_ in
  `jsxs`. Treating both as a list flattened `<Kind>{[a]}</Kind>` into one child
  and handed the component `a` where the tag handed it `[a]` -- the same
  template, two trees. An array reaching `jsx()` is one child that happens to be
  an array.
- **Whitespace follows JSX's rule rather than one of our own.** Each line is
  trimmed of the indentation that exists only because the template spans lines,
  blank lines go, and what is left joins with a single space. The first rule --
  drop any run containing a newline -- was right between two elements and wrong
  inside prose: `hello` and `world` on two lines came out `helloworld`, and JSX's
  transform joins them with a space, so the two frontends were different
  languages. A run with no newline in it is the author's, which is what keeps
  the trailing space in `<text>Enter your email: </text>`.

  **A run of spaces in JSX text is the formatter's to fold, and the `ui` tag keeps
  its rule (SIG-754, 2026-12-05).** What folds it is `oxfmt` and not the transform,
  which never sees the spaces: the formatter reads JSX text as HTML does, so `<text>F1 full help   PageUp</text>`
  is one space in the file by the time anything runs. Reproduced with the
  repository's own `.oxfmtrc.json` (oxfmt 0.81.0): the same string in an
  expression, `{'F1 full help   PageUp'}`, is left alone. Accepted and documented
  rather than configured away or matched in the tag: spaces that matter in JSX go in
  an expression, and the `ui` tag keeps a run with no newline in it, since folding
  there would contradict the rule above for the sake of one frontend's formatter. The
  examples' note is under "The twins do not read the spaces in a literal alike" in
  `examples/AGENTS.md`.

- **A component's whitespace-only text children are dropped; a host element's
  are not.** A host's whitespace is content. A component's children are data it
  interprets, and a stray space is never part of that -- one space before an
  expression made `props.children` the array `[' ', fn]`, so
  `<${Show}> ${(v) => ...}</>` failed with `props.children is not a function`
  while the same template across two lines worked. This is the one place the
  frontends diverge from JSX on purpose, and they diverge together.
- **A boolean in text position is absent rather than the word it spells.**
  `{cond && 'ready'}` is empty when `cond` is false, which is what JSX has
  always done. `appendValue()` skipped a boolean and `stringify()` did not, so
  one rule said twice disagreed: empty as a box's child and the word `false`
  inside a `<text>`. `0` is still `"0"` -- a number is a value somebody meant to
  show.
- **An element in text position is refused, and the check is where the node
  is.** There is no inline layout, so a `<box>` inside a `<text>` has nowhere to
  go. Asked before the content is assembled rather than inside `textValue()` for
  two reasons: JSX evaluates a child before the call, so a nested host arrives
  already built and wrapped as a _slot_ rather than as an element node -- left
  to a `kind` check it was painted as `[object Object]` -- and the node is where
  the source position still is. It is asked in two places for that second
  reason: `textPart()` refuses an element _node_, where the child's own position
  is, and `applyText()` refuses an element that arrived as a slot, where only
  the `<text>`'s position is left. Both refuse before anything is built, because
  an effect's throw is reported rather than raised -- so the dynamic spelling of
  it used to hand back an empty text node and a log where the static spelling
  threw.
- **`<raw>` refuses children rather than discarding them.** It paints its own
  cells, so a child has nowhere to go, and JSX had already built it and left its
  effects on the owner before it was dropped. The rule a property the engine
  ignores already follows: parsing something and doing nothing with it is worse
  than not accepting it.
- **A `<raw>` is tracked by writing `tracked` on it, a flag read once, and a plain
  `<raw>` stays plain (SIG-485).** `trackedRaw()` (SIG-477) repaints a `raw` when
  a signal its paint read changes, and a template built `raw()`, so an app written
  in templates kept the hand-written effect calling `invalidatePaint()` the helper
  exists to remove. `<raw tracked measure=${m} paint=${p} />` builds it with
  `trackedRaw()`, in the tag, in JSX and in the compiled output alike, through
  the one `rawElement()` that both emitters already share -- its fifth argument,
  after the props the compiler hoists, is the flag.

  A prop rather than a separate tag, for three reasons. `box`, `text` and `raw` are
  the three host types and `HOSTS`, the unknown-element error and the JSX
  `IntrinsicElements` each say so, so a fourth name is a
  fourth place that has to agree; a tag would also have to be refused children
  and a missing measure in a second place. `measure` and `paint` are already
  construction options a `raw` is _built_ with rather than props, and `tracked`
  is the third of the same kind, so `rawParts()` takes it out of the props beside
  them and it never reaches `applyProps()`. And it keeps the choice where
  the cost is: tracking was left off `raw()` for what it costs a frame, so
  writing a word on the one element that wants it is the spelling that says so.

  **The flag is a boolean and is read once.** A bare `tracked` is `true`;
  `tracked=${false}` is plain, so a variable can decide. A string is refused
  (`tracked="false"` is truthy to a test and false to a reader) and so is a
  function, which every other prop treats as a thunk that follows a signal -- a
  flag that appeared to follow one would have to build or release the listening
  from outside the frame, which is what an owner is for. `trackedFlag()` is the
  one function that says what is a flag, both emitters ask it, and the compiler
  settles it at build time for a literal and prints an expression for the run to
  settle, so a refusal is the same sentence on both paths (`REFUSALS`).

  **Nothing about a plain `<raw>` changed**, which is the half that has to stay
  true: the compiler prints the same call it did, with no fifth argument, and the
  interpreter reaches `raw()` and not the graph. `@ttylabs/sigil/template` already
  imported the renderer for `createEffect()`, so `trackedRaw()` adds a name to a
  module that loads it and not a module to an entry. The tests change only the
  signal the paint reads and ask the next _frame_, because `renderToString()` paints
  every raw it is given and cannot tell the two apart:
  `test/template/tracked-raw.test.ts` for the tag and JSX, and the corpus in
  `packages/cli/test/emitters.test.ts` for the analyzed and compiled paths,
  sabotaged on `rawElement()` and on the compiler's printed argument -- each
  failed the cases it should.

- **A `<raw>` refuses a prop nothing reads, from the one function both emitters ask
  (SIG-599).** `<raw Tracked>` and `<raw trackd>` built a plain `raw()`: the name
  was not `tracked`, so it was not read as the option, and it went to the cascade
  as a style property -- which refuses an unknown one, but on the first frame and as
  a `StyleError`, after the app had been built without the tracking it asked for.
  `rawParts()` now refuses every prop that is none of `measure`, `paint`, `tracked`,
  `ref`, a reserved name (`isReservedProp()`, which is `RESERVED` in
  `src/element` and not a second list) or a known style property
  (`isKnownProperty()`), so the tag, JSX and the compiler -- which all read a raw's
  props through `rawParts()` -- refuse the same set in the same words, and the
  compiler does it at build time. An option spelled with the wrong case or a dash
  gets a sentence naming the right one; the seven handler spellings (`onkey`,
  `on-key`) keep `refuseHandlerName()`'s, while an unknown event such as `onClick`
  gets the generic sentence, because that half of it needs a value the compiler
  does not have. A prop whose value is `undefined` is not refused, which is what
  the JSX transform passes for an omitted attribute, and the name is escaped
  where it is echoed. Pinned by
  `a prop a <raw> does not take` in `test/template/tracked-raw.test.ts` and by two
  entries in `REFUSALS`, which hold the compiled path to the same sentence.

- **A `<box>` and a `<text>` refuse one too, from the same function (SIG-614).**
  SIG-599 left `<box padddding>` to the cascade, "the same behaviour for the same
  reason", and it was the same defect without the worse half: the build said
  nothing and the app failed with a `StyleError` on its first frame. The refusal is
  now `refuseUnknownProps()`, which `rawParts()` calls for a raw and `emitBox()`,
  `emitText()` and the compiler's `#box()` and `#text()` call for the others, so
  the tag, JSX and `sigil build` and `sigil check` -- which compile every template
  they find -- refuse the same set in the same words. The set is still
  `isReservedProp()` plus `isKnownProperty()`, the runtime's own two questions, so
  there is no list in the toolchain to fall out of step: nothing was duplicated,
  and the toolchain already imported both through `@ttylabs/sigil/template`, which
  reaches `style` for the raw. The first thing done was to run it over every
  template in `examples/` (JSX and the `ui` tag), `demos/` and `website/` -- 141
  JSX elements and the seven modules that hold `ui` templates -- and it refused
  none, which is the claim "everything the runtime accepts is still accepted"
  measured rather than read. What it did refuse, once the corpus ran, is a
  `<text __proto__="x">`: the prop store swallowed it without a word (a plain
  object's `__proto__` setter), so it built and did nothing, and the corpus case
  and the `key()` function that wrote it as a computed key were both there to
  keep two emitters agreeing about a prop neither used. It is a refusal now, which
  is the better answer, and `key()` has no caller that can reach its branch.
  An `on*` name that is none of the seven **and has the shape of an event** --
  `on`, `onClick`, `on-click` -- is refused as "not an event this element has"
  whatever it is given, for a box, a text and a raw: that is a change from "only
  given a function", which existed because the compiler cannot know a value, and
  says nothing about a name -- no style property starts with `on`, so a string
  under `onClick` was only ever an unknown property found late. `only` and `once`
  have no such shape and get the ordinary sentence. A component's props are the
  component's and are not asked. Pinned by `test/template/unknown-prop.test.ts`
  for the tag and JSX, by four entries in `REFUSALS` for the compiled path, and
  by `should refuse an unknown prop on a box and a text before the app runs` in
  `packages/cli/test/build-command.test.ts` for `check` and `build`. What was
  recorded here as `href` being refused is superseded by the entry below.

- **`href` is a `<text>` prop, and a box or a raw refuses it (SIG-633).** SIG-614
  found that a static `<text href="...">` drew an OSC 8 link when built -- lifted
  into the constructor, which reads `href` in `#apply()` -- and threw when
  interpreted, because `RESERVED` did not name it and `setProp('href')` stored a
  style property the cascade rejects. It was never typed, so no app could have
  relied on either half, and it was refused as a stopgap. Chris decided it is a
  feature, and the repair is the one name: `href` is in `RESERVED` and in
  `ReservedProps`, so the constructor, `setProp()` and `setProps()` are one
  `#apply()` and one check -- a control character is refused there, in the same
  words, however the URL arrived -- and `applyProp()` needs no branch, because a
  reserved name is already what it hands to `setProp()`.
  - **Reactive like `id`, not like a handler.** A function under `href` is a
    thunk, so `href=${() => url.get()}` follows a signal through an effect and a
    function that returns `undefined`, `false`, `null` or `''` takes the link off.
    It is `Reactive<false | string | null | undefined>` in `ReservedProps`, so
    `href={cond && url}` type-checks. That is decided once, in `#apply()`'s `href`
    branch, so the constructor, `setProp()`, `setProps()` and both emitters agree:
    `String(false)` was a link to the word `false`. `Element`'s own `href` is typed
    `false | string` and not `null`, because a named property has to fit the
    index signature of `ElementProps` and `null` is not in it; `null` is read
    all the same. A URL a function returns that holds a control character
    throws: from the template build when it is the effect's first run, and, when
    a signal moves it later, inside the effect, which is **reported rather than
    raised** like any other effect's throw, with the link the element had kept.
    Any other value is `String()`ed, as `id` is -- `true` and `5` link to `true`
    and `5` -- which the JSX type refuses and the untyped `ui` tag cannot.
    Refusing them in `#apply()` would be one check, and is left until an app
    trips on it.
  - **A static control character is a run-time error, not a build error.** It is
    decidable from the IR, and a build that fails beats an app that throws, but a
    second place that knows what a URL may hold is the copy of a decision this
    repository refuses: `#apply()` is the one check, so a literal one throws when
    the element is built, in the constructor on the compiled path and from
    `setProp()` on the interpreted one, with the same message and no position.
    Moving it into the compiler is possible and would need the two to share the
    function, the way `refuseUnknownProps()` shares `isReservedProp()`.
  - **A `<box>` and a `<raw>` refuse it, in the type and in `refuseHostProp()`.**
    A link covers the cells a text's own words draw and `Element` does not
    inherit it, so on either it would be a prop nothing reads -- the failure
    SIG-614 exists for. The type is `HostProps & { href?: undefined }` for both
    (`NoLink` in `runtime.ts`), and the sentence is
    ``<box> has no prop `href`: a link goes on a <text>, the words it covers``,
    from both emitters, so `sigil check` and `sigil build` say it too. This is
    the **template's** rule and not the element's: `box({ href })` is still
    accepted and still draws no link, because `Element` is also what a component
    builds by hand and `test/element/href.test.ts` pins that a box's `href` is
    not inherited. A prop given `undefined` is not refused when it is a written
    value (JSX, `jsx()`), as for every prop; an interpolation `href=${undefined}`
    on a box is refused by the compiler, which cannot know the value, and not by
    the interpreter -- SIG-614's existing asymmetry for any unknown prop, not one
    this adds.
  - **Pinned both ways.** `test/template/href.test.ts` is the interpreted half
    for the tag and JSX, static and reactive. `test/element/href.test.ts` pins
    `setProp()`. The corpus in `packages/cli/test/template-corpus.ts` holds the
    compiled half to the interpreted one -- four `CORPUS` entries compare a
    static, a reactive, a clearing and a by-value `href` through `renderToString()`
    at colour level 3, so the OSC 8 bytes are in what is compared -- and four
    `REFUSALS` entries pin the control character (static and interpolated), the
    box and the raw to the same sentence on both paths. `jsx-types.tsx` pins the
    type, and `reservedIsExactlyThose` there and `props.test.ts` pin that
    `ReservedProps`, `RESERVED` and `setProp()` agree on `href` by name.

- **The IR is not serializable, and that is the expression decision rather than
  a second one.** An expression is opaque JavaScript, so `${() => count()}` is a
  closure and no design makes it data. The payoff the ticket wanted -- shipping
  the IR as data to skip shipping a parser -- is already delivered by the build
  emitter producing JS source, which tree-shakes the parser out anyway.
- **Control flow stays `Show` and `For` rather than becoming IR node kinds.**
  SIG-69 originally asked for the opposite and `renderer/control.ts` had already
  recorded the reason against it: those two are the one implementation of what
  mounting and unmounting a branch means, and a second definition in the IR is a
  second thing to keep in agreement. A build emitter that wants something
  tighter recognizes the imported bindings by name.
- **A source position is optional on an IR node, because the production JSX
  transform passes none.** `jsxDEV` carries a file, line and column; `jsx`
  carries nothing; the `ui` tag always knows its line. So an error points at the
  template from the tag and from a dev build, and not from a release one --
  which is the transform's asymmetry rather than ours, and is why `loc` is not
  required.
- **The tag counts its position forward, because recounting it made a parse
  quadratic (SIG-349).** `loc()` joined and split the whole consumed prefix of
  the template on every call, and it is called once per element and per text
  run, so a template of k nodes cost O(k²): one string of k `<text>` nodes took
  2.1 ms at 200, 17.9 ms at 800 and 56.7 ms at 1,600 (the ticket's figures; on a
  loaded machine the same build measured 252 ms at 1,600 and 365 ms at 3,200).
  It now keeps a running line and column and advances them from where the last
  call stopped, which is sound because the cursor only moves forward. The scan
  reads exactly the characters between the two calls and no further: the first
  version looked for the next newline with `indexOf('\n', from)`, which cannot
  be bounded and runs on to the next newline or the end of the string, so a
  template written on one line was still quadratic (review round 1; 56.4 ms for
  12,800 nodes on one line against 3.2 ms bounded). `lastIndexOf('\n', to - 1)`
  is the same fault backwards. With the bounded loop, one node per line takes
  0.14 ms at 200, 0.79 ms at 1,600 and 7.98 ms at 12,800, and all on one line
  0.09, 0.59 and 5.98 ms. What it reports is unchanged, and the rules that look
  like accidents are kept on purpose: only `\n` ends a line, so a `\r` from CRLF
  source is a column; a column is UTF-16 code units, so an astral character is
  two and a wide one is one; and an interpolated value counts for nothing. A
  differential against the quadratic version over 200,000 random fragment
  templates and 100,000 generated trees (238,520 node positions, 9,344 errors)
  found no difference. `sigil build` parses with this same `parse()`, so its
  printed positions are the tag's and there was no second helper to change.
  `test/template/tag-loc.test.ts` pins the messages and the per-node positions
  recorded from the quadratic version, and asserts the growth as a **count**
  rather than a timing: each static string is handed over as a `Proxy` around a
  `String` that charges every operation by the characters it examines, so the
  count sees work done inside one string as well as how many strings are read.
  Doubling k multiplies it by under 2.5; the original `loc()` multiplied it by
  3.99 over many holes and over one line, and the unbounded `indexOf` by 3.97
  over one line. Caching the parsed IR per `TemplateStringsArray` is a separate,
  open decision and is not done here, because it changes what the IR holds.
- **The host prop types are derived from the property table, not listed beside
  it.** `Style` carries every longhand and its resolved type; the shorthands and
  aliases are literal unions on their own tables. `Kebab<>` and `Camel<>` are
  `kebab()` and `camelCase()` written in the type system, so both spellings are
  offered in both directions -- `isKnownProperty('flexFlow')` is true at runtime,
  and offering only the kebab key made `<box flexFlow="column" />` a type error
  and a runtime success.
- **The one list that is written out is the colour properties, and a test pins
  it.** `Color` is `number`, and a conditional type cannot tell a colour from a
  padding -- `T extends Color` matched every numeric property, so
  `<box paddingTop={1} />` was a type error while `<box color={39} />` was legal,
  which is both answers backwards. A colour is spelled and never counted:
  `parseColor()` refuses `"39"`. `test/template/props.test.ts` asserts the list
  against `COLOR_PROPERTIES`, and `test/template/jsx-types.tsx` -- checked by
  `tsconfig.jsx.json` under `pnpm check` -- is what fails if the widening comes
  back, because the runtime test cannot see it.
- **A table that a mapped type reads must keep its keys through the declaration
  emitter.** `keyof typeof SHORTHANDS` was a union inside the package and
  `string` in the published `.d.mts`, because the emitter widens the table to
  `Record<string, Shorthand>` -- so the mapped type became an index signature and
  let every misspelled prop through, for consumers only. Two things caused the
  widening and both are fixed: an `as unknown as Record<...>` cast on the
  literal, and a `__proto__: null` key, which makes TypeScript type the literal
  loosely. The tables close with `satisfies` against a written union and set the
  null prototype with `Object.setPrototypeOf()` afterwards, which is the same
  runtime defense with the keys intact.

- **The two emitters share every leaf, and disagree only about _when_.**
  `emit()` decides the shape of a tree and hands every leaf decision -- is this
  prop reactive, what does this content come to, what does a slot append -- to
  `applyProp()`, `applyText()`, `appendValue()`, `rawElement()` and
  `rootElement()`, and `applyRef()` for the one prop that runs after the
  children. The code the build emitter in `@ttylabs/cli` generates calls those
  six; the compiler itself also reads `componentChildren()`, `rawParts()`,
  `trackedFlag()`, `splitRefs()`, `textPart()`, `refuseHandlerName()` and `templateError()` while
  it prints, which are rules about what exists and never reach a bundle. So
  the two cannot come to _disagree_ about what a prop or a child means; they can
  only differ over which of those answers was settled ahead of time, and
  settling one ahead of time is the definition of a pure optimizer. The shape it
  replaced had one implementation of the thunk rule inside `emit()` and would
  have grown a second inside the toolchain, which is the drift SIG-72 exists to
  prevent, written as code rather than as a promise.
- **`parse()` is separable from `emit()`, and `Expr` is the hole that leaves.**
  A compiler reads a template out of a file, so every `${...}` in it is text:
  the shape of the tree is knowable and what was interpolated is not. It parses
  with _this_ parser, an `Expr` per interpolation, because a toolchain with a
  parser of its own is the second parser this design cannot afford -- the day
  the two disagreed about whitespace or about a closing tag is the day a
  template means one thing before `sigil build` and another after. So `Expr`
  lives in the IR rather than in `@ttylabs/cli`: nothing at runtime makes one,
  and every helper above refuses one by name rather than letting a prop object
  reach the cascade several layers from the mistake. Two `Expr`s are compared by
  their source rather than by identity, since a compiler makes a fresh one per
  interpolation and `</${Counter}>` is never the same object as the
  `<${Counter}>` it closes.
- **The analysis pass rewrites the IR rather than marking it.** SIG-69 handed
  this over as marks, with the warning that marks nothing reads are marks that
  go stale; the answer to that is not to be careful with the marks, it is to
  have none. A fold is written into the IR, so the build emitter prints
  `text("Counter")` because the node says one literal child -- not because a
  flag beside it claims the children were static. There is no second copy of the
  truth to keep in agreement, and the rewritten IR still runs through `emit()`,
  which is what makes "the analyzer may not change what anything builds" a test
  over the corpus rather than a sentence in a comment.
- **What it folds is a `<text>`'s content and a box child that is already a
  string.** Both are exactly what `applyText()` and `appendValue()` do at run
  time, done once instead of per mount; adjacent literals merge only inside a
  `<text>`, because a box's two text children are two flex items and merging
  them there would delete one. It is conservative about anything that is not a
  primitive, since `textValue()` throws on an element and a fold must not turn a
  run-time error into a build-time one. The asymmetry is worth knowing: `${7}`
  folds on the interpreted path and _cannot_ on the build path, where it is an
  `Expr` -- so the two paths run different code and are asserted to produce the
  same tree, which is the whole point of the corpus.
- **A static prop object is hoisted; a static subtree is not.** Hoisting a
  subtree is the optimization everybody reaches for first and it is unsound
  here: Solid hoists a DOM template and _clones_ it per use, and an `Element`
  cannot be cloned -- it is mutable, it has one parent, and a component body
  runs once per instance, so a subtree at module scope would be one tree shared
  by every row of a `For`. That is not a faster right answer. The prop objects
  are safe because `Element.#apply()` reads one and never keeps it; they are
  deduplicated by their source, so two elements with the same props share one,
  and frozen, so a future that keeps one is loud rather than silent. A
  _component's_ props object is never hoisted however static it is: a component
  is handed that object and may keep it, add to it, or pass it on.
- **The constructor takes the static props only where no name is repeated.** Two
  props of one name are written in order and the last one wins, and lifting the
  literal one into the constructor reverses that: `color=${x}` followed by
  `color="red"` is red until the signal moves, and would have been `x` from the
  first frame. Nobody writes it, and the fix is to stop reordering rather than
  to reason about when reordering is safe. Pinned end to end by a corpus entry
  rather than only by the shape of the output, because what is wrong about it is
  a frame and not a line of source.
- **What is decidable from the IR fails the build rather than the frame.** An
  element inside a `<text>`, a `<raw>` with children, a `<raw>` whose measure is
  a value rather than an expression: all answerable without running anything, so
  they are compile errors -- the same rule the utility generator follows by
  parsing every declaration it generates on the way out. It is also why
  `emitRaw()` asks about children _before_ it asks about the measure and the
  paint: children are the half a compiler can answer, and two emitters reporting
  two different faults about one element is the divergence they exist to avoid.
  A component the IR holds as a live function is the one thing the compiler
  refuses that the interpreter accepts, and it has to: there is no source to
  print, and that shape is how a template reaches the IR at run time rather than
  how it reaches a file.
- **The output is JavaScript, it is formatted, and it carries positions rather
  than a source map.** JavaScript because emitting TypeScript is one more thing
  in the pipeline in exchange for typed props nobody reads -- the app's own
  `.tsx` is where its types are. Formatted because it is going to be read
  whatever the intent. Positions rather than a source map because this emitter
  is handed the quasis of one template and not a file: _where in a module_ that
  template sat is what `sigil build` knows, so the map belongs there. What it
  can do it does -- each `loc` is printed into the helper calls that can throw,
  so a compiled template's error names the same line the interpreted one does.
- **It compiles the tag rather than JSX, and it does not find templates in a
  file.** Neither is a gap. A `.tsx` is compiled by the app's own TypeScript
  toolchain into `jsx()` calls, which carry no parser to shake out; the tag is
  the frontend that ships one, so it is the one worth compiling -- and any
  frontend that can produce IR with `Expr` in it, SIG-71's YAML and JSON
  included, compiles through the same emitter. Finding the templates in a
  module, and knowing where to write each expression and the module-scope
  statements back, is `compile-templates.ts`'s -- written now, and described
  under "Compiling an app's templates" in `packages/cli`; it was SIG-73's to
  own because reading an app off disk was already there. The consequence worth
  knowing is that a `ui` template written _inside_ an interpolation is printed
  back verbatim and stays interpreted: an expression is not the compiler's to
  read, and the pipeline finds those the same way it found the outer one.
- **Resolving class names and pre-measuring are deferred with reasons rather
  than omitted.** SIG-69 named both as this pass's work. A resolved class name
  needs the app's stylesheets, which the build owns and one template does not
  have. A measurement needs a width and a resolved style, and a text's
  measurement is cached per width and keyed on the resolved style _object_ --
  so at build time there is no width to pre-measure at and no style to key on.
  They are the build's once it has an app to read.
- **Every name the generated code uses carries the prefix, imports included.**
  That was the whole of what `prefix` was documented to promise and the imports
  were taken bare anyway, which is the one that looks safe and is not: the
  interpreted emitter holds a function reference and never does a scope lookup,
  while the compiled one is spliced into a module this compiler has never seen.
  A component whose prop is called `text` puts a `text` in scope, and
  `const $e0 = text("")` then calls it -- `TypeError: text is not a function`,
  from a template with nothing wrong with it, in the one emitter that cannot
  have the problem's mirror. So `CompiledImport` carries a local beside the
  imported name and the output reads `text as $text`. Found by review rather
  than by the corpus, because a corpus of templates cannot say what is in scope
  where its output lands -- which is why an entry may now ask to be built with
  every imported name **shadowed** by a local. Which names those are is read off
  the compiled module's own imports rather than listed, for the reason
  `COLOR_PROPERTIES` and `INHERITED` are: the list went stale on the first try,
  naming `raw`, which the emitter never imports, and missing `rawElement` and
  `rootElement`, which it does -- so it shadowed a name nothing used and left
  two real ones uncovered.
- **The prefix is a contract, it cuts both ways, and an empty one is refused.**
  It must not occur anywhere in the module the output is spliced into, and that
  is the caller's to guarantee rather than something the emitter can check,
  because it is handed IR and not a file. Outward is the entry above: a local at
  the splice site shadows a generated name. Inward is the same problem read
  backwards, and is the one nobody thinks of -- an interpolated expression is
  printed back into the scope the generated locals are declared in, so a
  template whose expression reads a free variable called `$e0` reads the
  generated `$e0` instead of the author's. Neither is reachable by a caller that
  scans the module for its prefix before choosing it, which is a substring
  search and is `sigil build`'s to do. An empty prefix is refused outright,
  because it hands back bare imports -- the first bug again -- and it is what a
  caller reaches by passing something falsy rather than by meaning it.
- **A component prop named `__proto__` is passed, as an own property, on both
  paths (SIG-634).** Written plainly or quoted it is prototype sugar in an object
  literal, and assigned it reaches `Object.prototype`'s setter: either way an
  object value became the prototype of the props and any other value vanished, so
  the component was never handed the prop. Measured before the fix, and the
  ticket's premise that the two paths disagreed was not true -- both dropped it,
  the same way, which is why nothing noticed. Refusing it was the other answer
  and is what a host element does (SIG-614), but a host has a fixed vocabulary
  and a component's props are its own: nothing makes the name wrong there, and a
  silent drop is the defect either way. So the build emitter writes a computed
  key, `["__proto__"]: x`, through `objectKey()` in `emit.ts`, and
  `emitComponent()` defines the property rather than assigning it. `objectKey()`
  is the one helper for an object key the toolchain prints, so
  `generate.ts`'s `quoteKey()` asks it too: a package whose manifest names it
  `__proto__` is a command the runtime registers (a walked `__proto__.js` is not,
  since a name starting `_` is private), and it was printed as prototype sugar.
  The other half is `readInline()` in `discover.ts`, which now skips an inline
  `{ __proto__: x }` in a `commands` literal: from source that key declares
  nothing, and printing a command of that name as an own key would have given
  the built app one the source never had. Pinned by two corpus entries in
  `packages/cli/test/template-corpus.ts` (a `scope.Echo` component reports
  whether it arrived as an own property), by `tag.test.ts` for the interpreted
  half alone, and by `tree.test.ts` and `discover.test.ts` for the commands.
- **`compile()` takes a module's templates, not one template.** Imports, the
  hoisted block and the prefix are all facts about a _module_; compiling one
  template at a time made the caller merge all three, and merging is where one
  answer becomes several. Twenty templates each asking for `text` under their
  own prefix is twenty aliases for one import, and two templates that share a
  prop set share nothing. One call, one prefix, one hoisted block that
  deduplicates across every template in the file -- and `renderImports()` stays,
  because printing is still worth doing in one place.
- **A printed expression gets a newline before its closing paren when it could
  open a line comment.** An expression ending `foo // why` swallows whatever
  follows it on that line, which is the `)` the emitter has just written: a
  `SyntaxError` in the generated module, again from a template with nothing
  wrong with it. Asked with `includes('//')` rather than by tokenizing, which is
  sound in the direction that matters -- a source with no `//` in it cannot open
  one, and a `//` inside a string costs a newline and nothing else. `(0, expr)`
  was the other candidate and is wrong: it unbinds `this`, so the component
  callee `(0, scope.Show)` would stop being a method call. The callee goes
  through the same function as every other expression now, since it was the one
  written out in two places -- which is how one of them comes to be missing a
  rule the other has.
- **Both sides of the differential test are generated from one corpus, and
  nothing about a divergence is loud.** A compiled template that builds a
  slightly different tree renders, lays out and paints perfectly happily; the
  only person who finds out is the one who ran `sigil build` and noticed their
  app changed. So `test/template-corpus.ts` is data, and `test/emitters.test.ts`
  generates three builders per entry -- interpreted, analyzed, compiled -- into
  modules it imports, comparing the element structure, every element's resolved
  style, and the painted grid in full colour, before and after a signal write.
  Generated rather than hand-written for the reason the fixtures behind
  `template.test.ts` are one component written three ways, and one more besides:
  two hand-written sides can be quietly edited to agree, and one corpus cannot.
  The expression _source_ is what is shared, so the interpreter and the compiler
  are provably given the same expressions to evaluate.
- **A host element takes the seven hooks as props, and a function under one of
  those names is the handler, never a thunk (SIG-305).** A template was
  display-only: `ReservedProps` named six props, so `onKey=${fn}` fell through to
  the thunk rule, which called `fn` with no arguments while the template built
  and set what it returned as a style property -- a `TypeError` for a handler
  that reads its event, `Unknown property "onKey"` for one that returns a string,
  and a silent no-op for one that returns nothing. The system monitor built every
  interactive node with `box()` and slotted it in for exactly that. Now
  `onKey`, `onMouse`, `onPaste`, `onFocusChange`, `onScroll`, `onResize` and
  `onLayout` are props, spelled the same in JSX and in the tag (`onKey={fn}`,
  `onKey=${fn}`) with **no kebab form**, since a handler is not a style property.
  - **Decided by the name, in `applyProp()`.** `isHandlerProp()` is
    `Element`'s own list, asked before the thunk rule, so the template and
    `box({ onKey })` read one list and one `Element.#apply()` branch -- which is
    what keeps the `ReservedProps` comment, "exactly what `#apply()` branches
    on", true. A handler is assigned once. Swapping one through a signal is not
    supported: the handler reads the state it needs when it runs, and an app that
    needs more has other ways to get it. Not a limitation of the implementation
    to be lifted later -- a thunk that returns a handler is indistinguishable from
    a handler, which is the ambiguity the name rule exists to remove.
  - **A value that is not a function is a template error**, with the position,
    `onKey="x"` and a bare `onKey` included. `undefined` sets nothing, which is
    what an omitted JSX attribute passes. `null` is refused: the hooks are typed
    `X | undefined`, and one way to say nothing is enough.
  - **Typed from `Element`'s fields**, `onKey?: Element['onKey']` and so on, so a
    wrong signature is a type error and a hook the class gains is one line in
    `ReservedProps`, `HANDLER_PROPS` and nowhere else. `jsx-types.tsx` pins it
    both ways. Two things a type cannot say are not pinned and are not claimed:
    a thunk returning a handler type-checks, because a function returning
    anything is assignable to a `void` return, and `on-key` is not checked at
    all, because TypeScript exempts a hyphenated JSX attribute from the prop
    check -- which is why the second is refused at run time, below.
  - **`ref` is a callback and nothing else, and it is the template's, not the
    element's.** `ref={(el) => ...}`, called once with the element **after its
    props and children are built and before it is attached to its parent** -- so
    it sees its children and no parent and no `box`, and `onLayout` is the hook
    for sizes. Not called on removal, because there is nothing to call it for
    that the owner's `onCleanup()` does not already do. A `State` is
    `ref={(el) => node.set(el)}`; a `State` itself is refused rather than being
    a second spelling. A function under `ref` is never a thunk for the reason a
    handler is not. It is **not** in `ReservedProps`: `Element.#apply()` does not
    branch on it, an element has no `ref`, and putting it there would make that
    comment false. `RefProps` sits beside it in `HostProps`.
  - **The ref runs after the children, so both emitters split it out.**
    `splitRefs()` is the one definition of which props are refs; `emit()` calls
    `applyRef()` once the children are in, and the build emitter prints
    `applyRef(name, expr, loc)` at the same place. A `<text>` or a `<raw>` the
    compiler would have printed as one inline expression is bound to a name when
    it carries a ref, since a ref has to be called with something. Untracked: a
    template is built inside an effect when it is a `For` row, and a ref that
    read a signal would subscribe that row to it.
  - **The build refuses at build time what the interpreter refuses at run
    time.** A literal under a handler name or `ref` is a compile error with the
    template's position, because a literal is never a function and the
    constructor would otherwise throw when the screen was first built. The
    position is printed into `applyProp()` for a handler and for nothing else,
    so an app with no handler compiles to the bytes it did before.
  - **Pinned by the corpus, which now fires the handlers.** `emitters.test.ts`
    calls every hook on every element in document order and compares what the
    three builds logged, and compares what the refs logged _during the build_,
    which is where a handler called as a thunk would show. The new entries cover
    all seven hooks beside a reactive `class`, an `undefined` handler, a ref on
    each host type, and two refs on a reactive text. `handlers.test.ts` runs
    every behaviour over both frontends by name, including a key reaching the
    `onKey` through a real router.
- **A near miss for a handler name is refused, because the thunk rule would
  otherwise run it (SIG-305, review round 1).** "No kebab form" was a decision
  nothing enforced: `on-key=${fn}`, `onkey=${fn}` and `onClick=${fn}` are not
  handler names, so they fell to the rule that calls a function with no arguments
  while the template builds -- the exact failure hooks-as-props was written to
  end, left standing for every spelling but one. `refuseHandlerName()` is asked
  by `applyProp()` and by the build emitter. A **spelling of one of the seven**
  -- kebab or lower case, matched with the dashes taken out and the case folded
  -- is refused whatever its value, naming the right one; the compiler can answer
  that from the IR, so it is a compile error there. **Any other `on`-prefixed
  name given a function** -- including a prop named just `on` -- is "not an event this element has", listing the seven;
  only the interpreter knows the value, so that half is a run-time error in a
  compiled template, with the same words and position. A non-function under such
  a name was not its business and reached the cascade, which refused an unknown
  property at the first style resolve; it is `refuseUnknownProps()`'s since
  SIG-614, which says the same sentence at build time. Safe because **no style property starts
  with `on`** -- `props.test.ts` asserts it over the property table, so a future
  property that does fails there rather than being refused as an event.
  `REFUSALS` in `packages/cli/test/template-corpus.ts` holds the cases and
  `emitters.test.ts` asserts the sentence is identical on both paths. The
  position is printed into `applyProp()` for any `on*` name, since those are the
  calls that can now throw; every other prop still prints the call it always did.
- **`ref` and the hooks are host-element props; on a component they are just
  props (SIG-305, review round 1).** A component is handed what the template
  wrote, raw, as it is for every other prop name -- so `<${Panel} ref=${fn} />`
  calls `fn` only if `Panel` reads `props.ref` and forwards it to a host element,
  and an `onKey` on a component reaches the component's props object and nothing
  else. Left as it is on purpose: a component may take a `ref` or a handler as
  its own prop and decide where it goes, and refusing one in the template would
  make forwarding impossible. The cost is that a `ref` on a component that
  ignores it is a no-op the template cannot see, which is a component's contract
  to document and not the template's to police. Documented in the package README.
- **A value that cannot be printed does not replace the error about it.**
  `describe()` in `ir.ts` turned a wrong handler or ref into text with `String()`,
  which throws `Cannot convert object to primitive value` for an object with no
  prototype and for one whose `toString` throws -- so `onKey=${Object.create(null)}`
  reported that instead of "takes a function". It falls back to
  `Object.prototype.toString`.

- **`build()` and `applyProps()` are not exported (SIG-1225).** `build()` was
  exported from `jsx-runtime` so that `jsx-dev-runtime` could import it, which put
  it in the published surface although the automatic runtime's contract is `jsx`,
  `jsxs`, `jsxDEV` and `Fragment`. It is in `build.ts` now, a module of its own that
  both entries import and neither exports. `applyProps()` in `ir.ts` was re-exported
  from `./template` beside the style cascade's `applyProps()`, a different function
  of the same name, and nothing imported it: `sigil build` writes `applyProp()` for
  each prop (`#applyProps()` in the emitter is its own method, and prints that), so
  it is private to `ir.ts`, where three of its own functions call it.

### Coded diagnostics for templates, elements and styles (SIG-904)

SIG-534 started coded diagnostics in the signals and the renderer, and this is
the next layer up: the `ui` tag, the IR and its emitters, the element tree, and
the style parsers. The rules are SIG-534's and are in "Coded diagnostics for
developer errors" in `src/signals/AGENTS.md`; this entry is what applying them
here decided. The throw sites were sorted by reading every one -- 18 in
`src/template/`, 10 in `src/element/`, 67 in `src/style/` -- rather than by a
grep for `new Error`.

- **Sixteen codes, grouped by what the mistake is and not by which file threw it.**
  Templates: `SIGIL_TEMPLATE_SYNTAX` (the tag's markup does not parse, fifteen
  sites), `SIGIL_TEMPLATE_ROOT` (not exactly one element at the root: the tag
  producing none or two, a slot that is not an element, and `Fragment()` -- one
  mistake, "there is no fragment", met three ways), `SIGIL_TEMPLATE_UNKNOWN_ELEMENT`.
  Props, which are one family met from a template and from `setProp()` alike:
  `SIGIL_PROP_UNKNOWN` (a prop nothing reads, and `href` on a box or a raw),
  `SIGIL_PROP_HANDLER` (a near miss for one of the seven, or an `on...` name that
  is none), `SIGIL_PROP_VALUE` (a handler or `ref` that is not a function, a `<raw>`
  without its `measure` and `paint`, a `tracked` that is not a flag, an `href` with
  a control character). Elements: `SIGIL_NO_CHILDREN` (an element inside `<text>`,
  children on a `<raw>`, `insertBefore()` on anything but a box),
  `SIGIL_ELEMENT_TREE` (an element inside itself, a root moved, a `before` that is
  not a child), `SIGIL_SET_STATE_FOCUS` and `SIGIL_FOCUS_UNSETTLED`. (`SIGIL_FOCUS_MOVES_UNSETTLED`, which
  shares the group in the table, is the input stack's: see `src/input/AGENTS.md`.)
  Components: `SIGIL_OWNED_HOOK`. Styles: `SIGIL_STYLESHEET_SYNTAX` (structure,
  at-rules, keyframes, layers and media queries), `SIGIL_SELECTOR_SYNTAX`,
  `SIGIL_STYLE_VALUE` (every value parser, the shorthands and the easings -- about
  fifty sites, one code, because the sentence already says which property and what
  was expected), `SIGIL_STYLE_UNKNOWN_PROPERTY` and `SIGIL_CASCADE_SHEET_MISSING`.
  A reader looks a code up from the message in front of them, so the test for a
  code was whether its guide could say something the sentence does not; a code per
  sentence would have been a hundred headings that each repeat the line above them.
- **Two helpers beside `diagnostic()`, because the class is fixed and the code is
  not.** `templateDiagnostic(code, message, loc)` in `ir.ts` is `diagnostic(Error,
  ...)` with `templateError()`'s `(at line N)`, and `styleDiagnostic(code, sentence)`
  in `value.ts` is `diagnostic(StyleError, ...)`. `templateError()` stays, uncoded,
  for the toolchain's one build-only refusal. `test/diagnostics.test.ts` accepts a
  code written as the first argument of either, the same as it accepts one as the
  second of `diagnostic()`: the helper fixes the class, so it is still a code that
  is never on a `CLIError`. The sites that raise each of the new codes are in
  `test/diagnostics-sites.ts`, a table of its own, so that the file listing the
  signals' sites does not grow by every layer's codes and four builders adding
  codes at once do not edit one list.
- **What stays plain, and why.** A function checking its own argument, by the
  SIG-534 rule: `Element.setText()` on a box (a receiver check, whose sentence is
  the whole of its guide), `gradient.ts`'s four `TypeError`s over its stops, a
  length, a padding and a border name, and `output.ts`'s `Expected ... to be a
  boolean`. An invariant that cannot be reached: `insertBefore()`'s second `The
  element to insert before is not a child`, which the first check has already
  made impossible and which says the same sentence. A frontend handing the emitter
  something it cannot print: `refuseExpr()`'s `is source text rather than a value`
  and `applyProp()`'s `A ref is applied by applyRef()`, which are bugs in a
  frontend, and the build emitter's `is a function rather than an expression`,
  which only the toolchain can raise. These are the toolchain's own internals,
  which SIG-602 put with "bugs when they fire".
- **`TemplateCompileError` stays a `CLIError` with no code of its own, and a
  runtime refusal the build also raises shares its code.** `refuseUnknownProps()`,
  `refuseHandlerName()` and the other leaves both emitters ask are one function
  with one sentence, so they raise one code on both paths: `sigil build` and an
  app that ran unbuilt say the same words under the same code, which is what the
  `REFUSALS` table in `packages/cli/test/template-corpus.ts` already held them to
  and now holds the code of as well. The sites in `packages/cli/src/template/emit.ts`
  that restate a runtime refusal (an unknown element, `ref`, a handler, a `raw`
  without its callbacks) take the runtime's code for the same reason. The error the
  build throws is a report to the person running it, and a `CLIError` never carries
  a `SIGIL_` code, so it has none: the code is in the failure's **message**, as
  `[CODE] sentence`.
- **The build prints the code and not the guide's line, because a diagnostic is one
  line.** `failureAt()` escaped a whole message (SIG-412), which wrote the newline
  `diagnostic()` puts before the guide as `\x0A` -- the guide drawn as part of the
  sentence -- and keeping that newline raw would have made every coded diagnostic
  two printed lines, the second with no position, which is what `diagnostic-escape.test.ts`
  holds a diagnostic from being (`file:line:column: severity: message` is what an
  editor and a CI matcher read). So `escapeFailure()` asks `splitDiagnostic()` (SIG-913) for the sentence, which
  sets the guide's line (`\nSee <path>#<anchor>`, a character class that holds nothing a
  terminal runs) and an owner path before it aside by their shape, and escapes
  what is left; `[CODE] sentence` is what the build
  prints, and the code is what to look up in `docs/errors.md`. It asks only of an
  error that has a string `code`, and nothing a template echoes can be at the end
  of the message: the helper wrote that. Pinned by `should keep a refusal's code on
  one line` in `test/build/compile-templates.test.ts`, which fails when the message
  is escaped whole. The first version kept the line and was caught by the escape
  test above.

- **A test about a sentence asks for the sentence.** Seven test files compared a
  converted message exactly, or anchored a pattern at its end. `test/sentence.ts`
  strips the code in front and the guide line behind, so those tests do not change
  when a code is added or the guide moves, and the code is asserted where it is the
  subject: `diagnostics-sites.ts` for each code from its real site, and the
  `REFUSALS` table for the shared refusals. The style escape test reads the
  sentence for a second reason: it holds a message to containing no control
  character, and the newline before a guide is one.
- **Entry sizes, as of this change.** `/style` went from 82,634 B to 83,005 B,
  `/element` from 122,835 B to 123,390 B, `/template` from 204,067 B to 205,140 B,
  `/renderer` from 193,918 B to 194,512 B and `/components` from 793,516 B to
  794,172 B, each read with `staticGraph()` and `graphBytes()` from
  `test/static-graph.ts` over a build of `origin/main` and a build of this branch.
  `/renderer` and `/components` contain the others, so their growth is the same
  bytes seen through a larger entry. What grew is the call sites and the three
  helpers, and no title is shipped (`diagnostic-codes.ts` is imported as a type, and
  a grep of the `.mjs` bundles for a title finds nothing; the `.d.mts` for `/template`
  does carry the table, as a type, because `templateDiagnostic()` is public and takes
  a `DiagnosticCode`). Every one is well inside the SIG-635
  ceilings.

- **The seven helpers `sigil build` writes are documented as a protocol (SIG-1223), and they are
  at the end of the page (SIG-1272).**
  `rootElement`, `applyProp`, `applyRef`, `applyText`, `appendValue`, `rawElement` and
  `runComponent` are in a table under "Used by compiled output" -- the last subsection of
  `sigil/template` in the README, and the last section of the website's module page, after the
  exports table, which leaves them out -- with the sentence that an app never calls one, that
  they are covered by semver, and a link to "What semver covers". A change to the signature or
  meaning of one is a major release of both packages, which is the rule
  `packages/cli/AGENTS.md` records under SIG-1114. The same subsection lists the rest of what a
  build writes (`box` and `text`; `main`, `errorHandler` and `CLIError`; `loadMountedCatalog`
  and `__`; the two `Symbol.for` keys), because a protocol listed in one place only is one a
  new import can join unseen.
- **Everything else `./template` exported moved to `./internal/toolchain` (SIG-1272).**
  `componentChildren()`, `rawParts()`, `refuseHandlerName()`, `refuseUnknownProps()`,
  `splitRefs()`, `textPart()` and `trackedFlag()` have one caller, the build emitter
  (`packages/cli/src/template/emit.ts`), and compiled output never imports them; `parse()` and
  the IR types (`IRNode`, `IRElement`, `IRProp`, `IRSlot`, `IRText`, `ComponentRef`)
  went with them, because nothing an app writes reads a parse: the `ui` tag
  calls it for the app. This supersedes the earlier line here that the compiler's exports "stay as
  they were". The entry now exports `ui` and the seven, and `should export the tag and the seven
  names sigil build writes` in `test/template/jsx-exports.test.ts` and `should export from
  ./template the tag and the build protocol` in `packages/cli/test/api-surface.test.ts` hold it
  to exactly that. They are one definition, shared by the runtime and the toolchain, as
  SIG-1222 moved the others: the two emitters agree about a prop, a child and a `<raw>` because
  they read the same function. `SourceLocation` stays on `./template` as a type, because it is in
  the signature of six of the seven and an app that wraps one has to be able to write it.
  `applyProps` is SIG-1225's, and is not exported.
