# `packages/sigil/src/parser` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Output formats: `run()` returns data, a serializer presents it

oclif's answer to "give me JSON" is `enableJsonFlag` plus `toSuccessJson()`, and
the two objections to copying it are both right: `--json` is one format of
several people want, and a command that branches on it grows an
`if (json) … else …` with two code paths that drift. `src/format.ts` is the
registry and the serialization, `src/parser/format.ts` is the option and the
detection, and the serialized error is `renderError()`'s third form.

- **The conditional exists because the command is doing both jobs, so the two
  jobs are split.** `run()` returns data, and optionally also draws, exactly as
  today; a serializer is selected by name and presents what was returned. No
  command computes two answers. Which is the shape the quiet axis takes one layer
  along -- a component says what it is and `resolveOutput()` decides whether it
  draws -- and it is why this was a small ticket sitting behind a large one.

- **The registry is on the **schema**, and that is the one place this parts
  company with `setQuiet()`.** A process-wide slot is right for quiet for a
  recorded reason: "the two ends have no other connection -- `--quiet` is read
  while argv is parsed, and a spinner is built later inside a command's `run()`".
  It does not transfer. A format's two ends are the **parse**, which decides
  whether the name is one this app has, and **`main()`**, which serializes the
  value -- and the schema is in hand at both, so a module-level registry would be
  the second mechanism. It would also leak between two schemas in one process,
  which the nested `main()` the palette documents really is, and which quiet needs
  a whole generation token to survive. `sigil build` carries it for free, because
  `formats` is an ordinary schema property and the build spreads the app's schema
  whole.

- **A serializer is synchronous, and that is forced rather than preferred.**
  `errorHandler()` is synchronous, and the serialized error has to come out of the
  same selection the serialized result does -- "a script that gets JSON on success
  and a rendered element tree on failure cannot be scripted against" is the
  ticket's own sentence and is the whole reason the error half exists. So
  `OutputFormat` is `(value: unknown) => string` with no promise anywhere in it,
  which is also the better answer: a serializer that did I/O could fail half way
  through writing an answer it had already begun.

- **The built-in `json` escapes what acts or reorders, and nothing else**
  (SIG-1411). `JSON.stringify` leaves `DEL`, C1 and the bidi controls
  (`\p{Bidi_Control}`: U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to
  U+2069) raw, so `escapeReorderingJson()` writes them as `\u` escapes over the
  finished document, keys included, and the parsed value is the same. Chris's
  call is that joiners, variation selectors and the other invisible characters
  stay raw, so a joined emoji prints unchanged, which is why it is not
  `escapeUnsafeJson()`: that one is for a printed schema and escapes all of
  them. **U+2028 and U+2029 stay raw** for the same rule: they are neither
  control characters nor bidi controls, and JSON and JavaScript both accept them
  in a string. An app's own serializer, a `json` of its own included, is not
  touched.

- **`json` ships and nothing else does.** `JSON.stringify` is free, so the
  zero-dependency constraint is untouched, and `yaml`, `xml`, `csv` and `tsv` are
  the app's to register -- the same division the config stores draw. An entry
  named `json` replaces the built-in, which is the declaration-respecting rule
  every free flag here follows, said about a name rather than a spelling.

#### It is per command, which is why it is added in `initCommand()`

- **`--help`, `--version` and `--quiet` go on the root and this does not.** Those
  are questions about the program, and options resolve across the whole chain, so
  one there answers everywhere. A format is not that: a full-screen dashboard has
  no data to serialize, and a `--format` on it would be an option that parses and
  does nothing. So a command opts in with `format: true | string[]`, and the
  option exists exactly where the command said it does.

  What "unknown option" comes to then depends on `allowUnknownOptions`, which is
  **on** by default -- so `mycli dashboard --json` lands on `argv.json` as the
  pass-through that setting is for and nothing serializes, and with it off it is
  the error. The ticket's phrasing assumed the second; both halves are pinned, and
  the second is the one that says the option really is absent rather than present
  and inert.

- **Which is also why it is registered where a command's declaration becomes a
  registry, rather than in `parse()`.** The other three are added by the parse, so
  a surface built by initializing the schema "simply does not have them. That is
  the answer rather than a filter: an app's snapshot should move when the app moves
  and not when the framework does, and what the framework adds is the framework's
  to document." This one is the **app's**: the command declared `format`, so the
  option it got is as much a part of its declared surface as one it wrote out --
  and `initCommand()` is the one place that makes help, the reference, a
  completion script and the parse all see one option rather than four readers each
  adding their own.

- **The option says which tokens select a format and the **command** says what
  they may name, which are two questions and so two fields.**
  `opt[Internal].selectsFormat` is a plain marker, which is how both spellings
  are recognized without a second field saying which is the sugar, and
  `cmd[Internal].formats` holds `true`, the declared names, or `false`.

  This entry read the other way for two commits -- the accepted set was on the
  option, "which is the discipline `baseDir` already keeps: which declaration
  argv resolved against is the registry's answer" -- and that justification was
  **already stale when it was written**, because review round 1 had moved the set
  off the option argv bound to and onto the settled chain for being
  position-dependent. So the placement was being defended by appeal to a
  mechanism that no longer ran, in five places: `mark()`'s doc, which round 1
  corrected, plus `InternalOption.formats`' own doc, two test doc comments and
  this. What is on the option is read from nowhere once the set comes off the
  chain, which is what says the field was in the wrong place rather than merely
  described wrongly -- and `false` has no option to be recorded on at all, which
  is the half that made an opt-out unexpressible. See below.

- **`parserOwned`, which is the whole design said in one field.** The value never
  reaches `argv`, so a command **cannot** branch on it -- offering `argv.format`
  would hand back the conditional this exists to delete. What a command reads
  instead is `state.format`, which is the framework's record rather than the raw
  option value, and the distinction matters: see "Where a command's own human form
  goes" below.

- **There is no `choices` list, and the message is why.** The obvious thing is a
  `choices` list so a bad name is a parse error, and it is refused -- not for want
  of a place to put it, but because the list is `declared ∩ what the schema
  provides`, which is knowable at init for `format: ['json']` and **not** for
  `format: true`, since `initCommand()` has no schema. So `choices` would judge one
  spelling of the declaration and not the other, which is two behaviours for one
  thing. One validation point instead, in `detectFormat()`, which runs before
  anything is validated and so before the command runs -- and what that buys
  beyond consistency is the message: `formatFor()` names what _is_ available, where
  `Invalid value "{0}" for {1}` has the list in hand and does not print it, which
  the suggestion work already records as the better fix and a different ticket.

  What it costs is value completion -- `mycli build --format <TAB>` offers nothing
  -- and no choices in the generated reference. Both are a missing feature rather
  than a wrong answer, and both are additive later: the shape is to thread the
  schema's format names into `initCommand()` the way `baseDir` is threaded, after
  which `choices` answers for both spellings at once.

#### Both spellings, and the ordering rule that needs no special case

- **`--json` is sugar for `--format json`, and the justification is muscle
  memory rather than consistency.** Two spellings of one thing is something this
  repository refuses, so the reason is written down rather than left to look like
  an oversight: `--json` is what everybody types and what every other tool
  accepts, and a framework that made people learn `--format json` instead would be
  spending its users' goodwill on a consistency they did not ask for. Offered only
  where the command accepts `json`, or the sugar would select a format the command
  refuses.

- **One mechanism rather than two, and it generalizes for free.** A format option
  whose value is a **string** names that format; one whose value is `true` names
  the format it is **called after**. So `--json` selects `json` because it is
  called `json`, and a later `--yaml` would get the same thing for nothing. It is
  safe for `--format` because that option takes a value, so its value is always a
  string: a bare `--format` is `Missing value for option --format`, and
  `--format=` is the empty string -- the one way to say "deliberately empty" --
  which is refused as a format name like any other.

- **Last wins**, which is where this parts company with the three flags the parser
  owns: those are _questions_, so any typed true wins in either order, and a format
  is a _value_, so the rule is the one every valued option in this schema already
  follows. `--json --format yaml` is yaml and `--format yaml --json` is json, with
  no rule of its own -- and `--json --json=false` is still json, because a `false`
  names nothing and the first use is the last one that said anything, which is
  `--quiet`'s own reading of a typed no arriving through the last-wins rule rather
  than through a special case.

- **`--output` is not offered and neither is a short form.** `-o`/`--output` means
  an output **file** in gcc, curl, ffmpeg and most of what a user of this framework
  has ever typed, so claiming it for a format name would be taking a spelling that
  already means something else. And unlike `-h`, `-v` and `-q` there is no
  consensus on a short form: `-f` is `--force` or `--file` far more often than it
  is `--format`.

#### Errors are the third form through a seam that already had two

- **`renderError()` reads the format off the state**, so the serialized error and
  the serialized result come out of one selection. `report.ts` in the toolchain
  already keeps a two-forms discipline -- a laid-out form for a terminal and one
  line per record for a pipe -- and this is a third form through the same seam
  rather than a new mechanism. On **stderr**, where an error always goes, with the
  exit code carrying the verdict.

- **The payload is `{ error: { message, name? } }`.** Wrapped, because
  `{"message":…}` is indistinguishable from a command that succeeded and returned a
  `message`. Built from the same `errorMessage()` the human form prints, so the two
  cannot come to disagree about what the error said. `name` is included whenever
  the thrown value has one -- which is uniform for every `Error` and absent for a
  thrown string -- and it is there rather than as a nicety because **a message is
  translated and a name is not**, so a script keyed on the message breaks the
  moment `LANG` moves. `exitCode` is deliberately absent: the process already
  carries the verdict, and putting it in the payload would be the same fact twice.

- **`errorLine()` is its own function, because a fallback that can re-enter what
  it is a fallback for is not one.** `renderError()` falls back to the message
  where the serializer throws on the payload -- a broken serializer must not cost
  the reader the error they actually needed -- and `errorHandler()`'s own catch
  around a replaced renderer falls back to the same plain function rather than to
  the format-aware one.

- **An invalid _value_ is the one seam, and it is pinned rather than
  discovered.** `--port eight` on an `int` throws while argv is being **read**,
  which is before `detectFormat()` has run, so it is reported as a plain message:
  "it failed on the way in", which is the rule already recorded for why help does
  not win over an invalid value. Everything judged _after_ the walk serializes --
  a missing required option, an unexpected argument, a value outside `choices` --
  measured on all four. Detecting the format mid-walk would close half of it and
  is refused: `--json --port x` serializing while `--port x --json` did not is a
  rule nobody can reason about, where consistently-plain is one sentence.

#### Selecting a format implies quiet, and the implication is made where it is read

- **A spinner interleaved with JSON on stdout is unusable**, which is why this
  ticket waited on the quiet axis rather than carrying its own suppression.
  `main()`'s condition is `state.quiet || state.format !== undefined`, one place,
  so `state.quiet` keeps meaning "argv asked" and the implication reads where it
  is made rather than making the flag look as though it had been typed.

#### Where a command's own human form goes, which the demo found

The sharpest question in the design, and the ticket did not name it.

- **The framework decides which presentation reaches the terminal only for what
  **it** draws.** Quiet reaches `mountLive()` -- the spinner, the bar, the
  typewriter, the decrypt -- and it deliberately does not reach a `table()`,
  because that one "hands a string back and the caller does the writing, so quiet
  is the caller's statement about its own `write()`". So a command's own result on
  stdout is the command's, and stdout belongs to the serializer once a format is
  selected: two answers on one stream.

- **It cannot be fixed in the framework, and that is a measurement rather than a
  preference.** `main()` could only suppress a command's stdout by patching
  `process.stdout.write`, and a spawned child writing to the **inherited fd**
  walks straight past such a patch -- so the suppression would be partial, which
  is worse than none, and silently dropping a second answer is the loss class this
  repository refuses everywhere.

- **So there are two honest answers and the demo shows both.** Ask `state.format`
  whether to _present_ the human form, which is one line and is a question about
  presentation rather than the two-answers conditional the design deletes -- the
  value is computed once either way, which is exactly the distinction between this
  and `if (json) … else …`. Or put the human form on **stderr**, so both can be on
  screen at once and a pipe still gets clean data, which is the split `report.ts`
  already makes: its diagnostics and its summary are on stderr precisely so that
  `--tree` can own stdout.

- **Which is why `sigil check` does not adopt this, and that refusal is a finding
  rather than scope discipline.** It is the obvious acceptance test -- its
  diagnostics are already structured data -- and it writes `--tree` to **stdout**,
  so selecting a format would put two answers on one stream and resolving it would
  need `check` to branch. A command whose own answer is on stdout is not a
  candidate for a serialized form unless it gives stdout up, and `--tree` is
  exactly that. The dogfood is `demos/parser/12-formats.js` instead, where `list`
  is the stdout answer and `report` beside it is the stderr one.

  **The toolchain has since adopted it, on exactly this entry's terms.**
  `sigil check` (SIG-1267), `sigil build` and `sigil package` (SIG-1286) take
  `--json`, and `check` refuses `--tree` together with a format, so stdout is given
  up rather than shared. See `packages/cli/AGENTS.md`.

  **The demo's bare run walks every one of its own header's command lines**, which was
  `['list']` until somebody ran it and saw a table -- the one presentation that
  shows none of the design. A reader's own arguments still win, which is every
  parser demo's rule, so the tour is the else branch rather than a replacement.
  What that cost is an `EXPECTED` entry in `demos.test.ts`, because several steps
  write to **stderr** and three set an exit code: `report`'s own human form, an
  unknown format's message, and `boom`'s error through the built-in and through
  each of the app's own serializers. Which is `09-errors.js`'s own shape -- a demo whose narrative is stdout and
  whose stderr is what it exists to show -- so it is declared there with the
  reason rather than avoided by picking steps that keep the stream clean. The
  exit code is cleared per step and printed where there was one, since the tour
  itself completed, and the interleaving on a terminal **is** the claim: the
  table and the JSON are on screen together and `report --json | jq .total` is
  still clean.

  `lines()` is what makes that entry readable, and it is shared rather than a
  second spelling: a dozen-odd lines of exact stderr hand-written as `\r?\n` and
  escaped braces is a wall nobody can edit safely, so the lines are the input and
  the escaping is one function's -- which `09-errors.js`'s two-line entry now
  goes through too, because two ways of saying "this exact stderr" in one table
  is the drift this file deletes everywhere else. Exact rather than loose for
  that file's own reason, and sabotage-checked in both directions: one wrong
  digit in an expected line fails it, and dropping the per-step exit-code reset
  fails the code assertion beside it.

  **And one row is named `charlie "big, loud"`, which is what makes the two
  serializers it ships honest.** A space, a comma and a pair of double quotes is
  the one value every format has to say something different about -- and both of
  the app's own were the naive interpolation, so the comma turned one CSV field
  into two columns and the quotes made the YAML scalar ambiguous. Silently, in a
  demo whose subject is that a serializer an app brings is the app's to get
  right, which is the loss class the built-in `json` refuses at the value one
  layer up. `csvCell()` is RFC 4180 -- wrap on a comma, a quote or a break, and
  double the quotes -- and `yamlScalar()` quotes **always**, because the long
  rule is the one a plain scalar needs and quoting unconditionally is the short
  answer that cannot be got wrong. Both are verified against a parser that is
  not ours rather than by reading: `csv.reader` and the `yaml` package each read
  the name back whole, with the sizes still numbers.

  The error message gained a comma and quotes with it, and `boom --format yaml`
  joined the tour -- which is the step that pins the pair. `demos.test.ts`
  asserts no demo's **stdout**, so the data path's escaping is unpinnable without
  a new mechanism for one demo; the error path's is in the declared stderr, so
  `""alpha""` and `\"alpha\"` sit two lines apart in it and each escaper fails
  that test when it is sabotaged. The step earns its place either way, since the
  same message under two rules side by side is the sharpest way to say escaping
  is per format and the app's.

#### What a command returned, and the three answers to `undefined`

- **A command that opted in and returned `undefined` is refused, naming the
  command.** Three answers were available and only this one can be acted on.
  Printing nothing leaves a script with empty stdout and exit zero, so `jq` fails
  with "Unexpected end of input" and the failure names nothing; printing `null`
  claims the command's answer was `null`, which is a lie if it meant to return
  something. A refusal names the command, goes to stderr and exits non-zero, which
  is what a script's `set -e` is for -- and `--format json` that produces no JSON
  is the property that parses and does nothing, which this file calls worse than
  one that does not exist. `null` itself is a value JSON represents and is
  presented.

- **It runs after the `afterRun` hooks, which is the honest ordering.** The
  command really did return, so a hook that asked what it did is right to have been
  told `ok`; what failed is the presentation, and the error it throws reaches the
  same path every other one does -- serialized in the selected format, because the
  payload is a plain object every serializer can take. Pinned, because the ordering
  is a decision rather than a convenience.

- **`assertSerialized()` is a guard rather than a tripwire, and the built-in is
  what makes it one.** `JSON.stringify` has three answers and two are silent: it
  **throws** for a `BigInt` and a circular structure, which propagates; it answers
  the _value_ `undefined` for a function, a symbol and `undefined` itself, which
  would reach stdout as the word; and it rewrites `NaN` and `Infinity` as `null`.
  The second is reachable through `json` by a command returning a function, so the
  refusal has a real caller. The third was left to JSON for one commit, on the
  argument that a value here is handed to a pipe once where the config module's
  `jsonCanHold()` guards a file somebody reads back -- and a review round measured
  what that argument costs: a `Map` of results piped `{}` and said nothing.
  `lossyAs()` refuses all three families at the value now, so `NaN` is `JSON
  writes NaN as null` naming the path rather than a `null` on somebody's stdout.
  What is still left alone is the residual below, and that is where the
  `jsonCanHold()` comparison belongs.

- **`writeFormatted()` writes exactly one trailing newline**, stripping whatever
  the serializer ended with -- `errorHandler()`'s own rule, which is what keeps a
  CSV serializer that already ends with one from producing a blank line.

- **That trim is a walk back from the end, and never `replace(/[\r\n]+$/, '')`
  (SIG-342).** The pattern has no anchor at its start, so the engine tries an
  interior run of k newlines from each of its k positions and fails each at the
  first character that is not one: k² steps for a run that is not at the end at
  all. An error message echoes argv, so one argument made of newlines stalled the
  error path -- measured for SIG-342 against the built package, on a loaded
  machine, `errorHandler()` took 425ms at 20,000, 2,786ms at 40,000 and 8,306ms at
  80,000, and is under a millisecond for all three now.
  `trimTrailingNewlines()` in `src/util/` is the one definition, used by
  `errorHandler()`, `writeFormatted()` and `runApp()`'s default error report, and
  its test asserts it holds no regex, because a timeout cannot interrupt
  synchronous code and so only reports a regression after it has finished. A sweep
  of `packages/*/src` for the same shape found three more over a file's own bytes,
  in the XML and YAML stores, and those take a lookbehind (`(?<!\n)\n*$`) instead
  of an import, since the helper is not on a published subpath and one regex is not
  worth a new one. What is left unanchored is bounded -- canvas and screen rows are
  at most the width, and a locale variable would need a newline in it -- apart from
  `components/markdown-parse.ts`, whose ATX heading pattern, closing-`#` strip and
  two trailing-space patterns are the same bug, and which SIG-362 (PR #415) fixes.

#### An exit code is not a return value, and `run()` sets it rather than returning it

- **A command hands `main()` an exit code by setting `process.exitCode` and
  returning nothing.** `run()` returns data, and what it returns is the command's
  answer: `main()` hands it back to its caller and, on a command that declared
  `format`, serializes it to stdout -- so a `run()` that returned `130` would print
  `130` as the result of `--format json`. The exit code is a different fact with a
  home already: `process.exitCode` is what `errorHandler()` writes for a failure,
  and what `main()` reads before showing an update notice, which it skips after a
  non-zero one. A command that ran a full-screen app is the case that made this
  worth writing down (SIG-276), and its spelling is one line:

  ```js
  run: async () => {
    process.exitCode = await runApp(Dashboard).exited;
  },
  ```

- **No new mechanism, deliberately.** Not an `exitCode` field on a returned
  object, which would make the return value two things and every serializer
  responsible for leaving one of them out; not a thrown error carrying `exitCode`,
  which `errorExitCode()` honours but which renders a message -- and a Ctrl-C needs
  nobody told about it. And `runApp()` itself sets nothing: passing values up
  through layers of commands and contexts is the coupling the Vercel CLI's design
  pays for, and `process.exitCode` is global state, so the library resolves the
  code and the app writes the one line that makes it the process's. What that
  costs is stated where `runApp()` is documented: an author who ignores the code
  exits `0`.

#### Two refusals at the declaration, and what each closes

- **A declared name the schema does not provide fails on every run**, rather than
  on the first run that types `--format`. Checked over the chain in
  `detectFormat()` whether or not argv asked, which is the call `initCommand()`
  makes for a non-boolean `hidden`: a declaration that cannot mean anything fails
  where it was written. Only the chain is walked, so a routed tree pays for the
  commands argv named and nothing else -- and a bad declaration on a command
  nobody ran does not refuse the app, which is pinned as the other half.

  Asked as **membership** rather than as a `formatFor()` in a `try`, because that
  function throws two different things -- a name this command cannot present, and
  a `schema.formats` that is not an object of functions -- and catching would
  report the second as the first, which is a message pointing at the wrong
  mistake.

- **A command that left no spelling to select with is refused.** A command that
  declares `format` and also declares both `--format` and `--json` has no way left
  to ask for one, which is a declaration that parses and does nothing. Refused in
  `registerFormats()`, which is the one place both facts are in hand: what the
  command declared, and what the registry would let us add. Only where **neither**
  could be added, which is what keeps the graceful half graceful -- an app that
  claimed `--format` keeps it and still selects with `--json`, exactly as one that
  claimed `-q` keeps `--quiet`.

- **And the asymmetry a merely-_named_ `format` has is `registerQuiet()`'s own.**
  `find()` answers about spellings and `has()` about the key the registry stores an
  option under, which is its name -- so an option spelled `-x` and named `format`
  costs the command the option **entirely**, where a taken `--json` costs it only
  the sugar. Replacing a registry key is a worse thing to do to an app than
  declining to add a spelling.

- **`format: []` is refused rather than read as `false`.** It is "I present no
  format", which `false` already says, and a `--format` that rejects every value is
  a flag that cannot work. Refusing beats the silent reading.

- **`schema.formats` is validated unconditionally**, the way the hooks are:
  `detectFormat()` looks only where a command opted in, so an app with a broken
  `formats` and no command that presents one would otherwise never find out.

#### What it costs, and the i18n line

- **3,825 B on the root entry, which is 11,991 B over seven modules against a 20
  kB ceiling.** The 3,160 B `format` chunk is on that graph for one reason:
  `errorHandler()` serializes an error in the selected format, so it is reachable
  from the error path every app has. Carrying the **resolved serializer** on
  `ParseState` instead would take the chunk off the graph entirely and was weighed
  and refused -- a _name_ is what a reader, a hook and a test want on the state,
  and `formatFor()` is deterministic given the schema, so resolving it twice cannot
  drift. `components.mjs` moved 242,297 to 245,744 B over 29 for the same reason:
  it reaches `error-handler`.

  Every one of those is re-measured rather than carried, and a review round is
  what asked: this bullet read 1,482 B and 9,648 B with an 819 B chunk, which was
  the honest measurement of the **first** commit and went stale the moment round
  one's loss refusal landed -- while `dist.test.ts`, which the rounds did update,
  said 11,991 B. Two figures for one measurement leave a later reader no way to
  tell which was measured, which is the defect that file's own comment is written
  about, so both are the same number now and neither was copied from the other.

- **Four translated keys and five English ones**, which is the line this file
  already draws. `Present the result in this format`, `Present the result as
  JSON`, `Unknown output format "{0}". This command accepts: {1}` and `The "{0}"
  command presents no output formats, so "{1}" cannot be asked for.` are what a
  **user** provokes, so they are keys; `SIGIL_KEYS.length` is the figure, and the
  fourth is the opt-out refusal the second PR round added. Everything else is a
  mistake in the app's own declaration or its own serializer -- a bad `formats`, a
  bad `format`, an empty list, a declared name the app does not provide, a command
  that returned nothing, a serializer that answered with something that is not
  text -- and a translated bug report is one the maintainer cannot read.

> Moved: _What the sabotage pass found, and the two guards covering for each other_, _What the first review round found, and the one thing that was losing data_, _What the second round found, and the report it never wrote_, _Round three never answered, and what was done in its place_, _What the PR review round found, and the copy that ships_, _What the second PR round found: the opt-out that was a spelling of absence_ — see [docs/history/output-formats-run-returns-data-a-serializer-presents-it.md](../../../../docs/history/output-formats-run-returns-data-a-serializer-presents-it.md).

#### What is deliberately out

- **A process-wide `registerFormat()`**, with the leak reason above.
- **`choices` on the option**, with the two-behaviours reason above, and the shape
  of the fix named so that whoever wants value completion finds it.
- **`--output` and a short form**, each with its own reason.
- **An async serializer**, which the synchronous error path forbids.
- **A declared return type per command**, which is the strict answer to "what does
  the data have to be" and is more than anyone has asked for. Loose, with the
  serializer refusing what it cannot represent, which is the ticket's own call.
- **Suppressing a command's own stdout**, with the spawned-child measurement.
- **`sigil check --json`**, with the `--tree` measurement -- which is a finding
  about what a candidate command looks like rather than a gap. Done since, in SIG-1267,
  by refusing `--tree` with a format.
- **A format on `--help` or `--version`**, because help is the answer to the
  question and a version is a question about the program rather than a command's
  answer. Both are pinned so the absence is a decision.

### A schema's relative paths

- **A relative `commands` path meant two different things, and `check` called it
  fine.** The build resolves it against the _entry module's_ directory; the
  runtime had nothing to resolve an inline schema against and fell back to the
  process's working directory. So one `commands: './commands'` produced the tree
  the build baked in _and_ an `Unsupported command module` the moment anybody ran
  the app from source -- with `sigil check` reporting "no problems found" about
  exactly that app. This is the divergence the shared route rules exist to
  prevent, arriving through the one door they do not cover, and neither half of
  the suite could see it: `buildable` uses a relative path and is only ever
  _built_, `ts-app` is only ever _run_ and passes an absolute path. Each half was
  tested; nothing crossed over. Found by scaffolding an app and running it, which
  is what a scaffold is for.
- **`Schema.baseDir` is what closes it, and it is the app's to set.** The plumbing
  already existed -- `initCommand()` has taken a `baseDir` all along, for a
  command declared inside a lazily loaded module -- so this exposes it rather
  than inventing it. `import.meta.dirname` is what an app writes, and the point
  of putting it on the _schema_ rather than resolving the path at the call site
  is that `commands` stays a plain string literal, which is what `sigil build`
  reads without running anything. Any other spelling breaks one side or the
  other: an absolute path computed with `fileURLToPath` runs correctly and is
  unreadable to the build, and a path the dev runner rewrites means the schema
  says one thing to `dev` and another to `build`.
- **The missing `baseDir` is a warning rather than an error, and `check` having
  nothing to say was the worse half.** The _built_ app is genuinely fine and an
  app that only ever ships bundled is not wrong, so failing the build over it
  would refuse a working app. What could not stand is a checker answering "no
  problems found" for an app that throws on startup -- it is the one tool whose
  answer people trust instead of trying it. The diagnostic names the line, says
  which directory each side would resolve against, and gives the one line to add.

### Settings on the schema: what a build keeps of what `main()` was told

- **`Schema.settings` exists because the build can only carry a schema.** The
  executable `sigil build` generates calls `main({ schema: { ...schema, commands,
  version } })` and nothing else, so every `settings` an app passed in its own
  `main()` call -- `allowUnknownOptions`, `allowExtraArguments`,
  `allowUnexpectedArguments`, `assertCwd`, `errorHandler`, `helpExitCode`,
  `suggestions` -- fell back to its default once built. An app with
  `allowUnknownOptions: false` refused a typo from source and accepted it built,
  and both builds reported success (SIG-333, found by the toolchain's own
  `--outt`). Reading the `main()` call statically was the other candidate and is
  refused: the call can be computed and an app might not have one, where a
  schema is already what the build spreads. The generated entry needed no change
  for this -- `settings` rides the spread the way a hook does, and a function
  (`errorHandler`) survives it for the same reason -- which `settings-build.test.ts`
  in `@ttylabs/cli` proves by building an app and running both.
- **Per key, and the call wins.** For each key of `Settings`, the call's value if it
  names one, else the schema's -- a flag beats the file, and a key the call does not name is the schema's, which is what
  lets an app say `allowUnknownOptions: false` once and have a test override only
  the setting it means to. A key the call names as `undefined` is **not named**:
  `{ errorHandler: undefined }` is how an optional value looks at a call site, and
  reading it as "clear the schema's" would switch a setting off by accident. This
  differs from a spread on purpose, which is why `resolveSettings()` loops over a
  fixed key list on **both** sides rather than spreading either (below).
- **It is one function, in one place, because three readers had three chances to
  miss it.** `main()` reads `assertCwd` and `errorHandler` itself and `parse()`
  builds `state.settings` for everything else; the merge is
  `resolveSettings()` in `settings.ts`, and `main()` merges once up front and hands
  the result on. `parse()` merges again, which is a no-op -- laying a result over
  its own base is the result -- and is there for a caller of `parse()` with no
  `main()`. `errorHandlerSetting()` merges inside its own `try`, and when the merge fails --
  either half is not an object, or a getter threw -- it falls back through
  `salvagedErrorHandler()`: **the call's own handler if its settings is an object and
  names one, then the schema's if its `settings` is an object, then the built-in**,
  each read in its own `try`. A fault in one half used to discard the other's handler,
  from both sides: a bad schema dropped the call's (fixed first), and a bad call
  (`settings: null`, refused since this change) dropped the schema's, so an app with
  `errorHandler: false` on its schema had the error rendered by the built-in instead
  of rethrown -- which is where an app upgrading across the `null` refusal lands.
  `beforeError` still fires exactly once, because the merge fails at the top of
  `main()` and the error goes through `handleError()` like any other. The error
  reported is still the settings fault, never a second one hiding it.
- **The merge is over a fixed list of keys, read one way.** `SETTING_KEYS` in
  `settings.ts` is the seven keys of `Settings`, tied to the interface by a
  type-level check (`COVERS_EVERY_SETTING` stops compiling when `Settings` gains a
  key the list lacks -- sabotaged by adding one), and every value is read by `read()`
  with plain property access. The first version spread the schema's settings and
  looped `Object.entries()` over the call's, which sees own enumerable keys only, so
  a settings object with its values on a prototype (a class instance,
  `Object.create(defaults)`) or behind a getter -- which worked before the PR, when
  `main()` read `opts.settings?.errorHandler` and `parse()` kept `opts.settings`
  whole -- silently lost them; and `salvagedErrorHandler()` read the prototype chain
  while the merge did not, so one object got different handlers on the two paths.
  Both go through `read()` now, so they cannot disagree, and a key whose value is
  `undefined` is still not named. **A key outside the list is not carried onto
  `state.settings`**, which is a change from keeping the caller's object: nothing in
  this repository reads a key that is not in `Settings` (checked), but an app's own
  hook that did would have to read it off the object it passed.
  **Every key is read once, when the settings are merged at the top of `main()`**, so
  a getter runs eagerly and one that throws fails `main()` up front, `--help`
  included -- where before SIG-333 (#359) a throwing getter on a key nothing asked
  for was harmless. The failure is the getter's own error, raised before any parse. The
  handling is sensible (the salvage falls back to whichever half still reads) and
  nobody realistically writes this; it is recorded so that "behind a getter works" is not
  read as "lazily".
- **The result is always a new object.** `parse()` used to keep the settings object
  its caller passed, so a hook writing `state.settings.allowUnknownOptions` wrote
  onto the caller's, and the toolchain carried a `beforeParse` hook that copied it
  first. Nothing needs the copy now: `state.settings` is the merge, neither source
  is written to (asserted with both frozen), and a second `main()` that reuses a
  settings object gets it as the caller left it.
- **`settings` is the root schema's alone, and nothing is inherited.** A nested
  `main()` -- a command that composes another app -- runs under its own schema's
  settings and its own call's, not the outer call's. There is no ambient state to
  inherit from, and inventing some would make a nested app's behaviour depend on
  who started it. **But a schema carries its own**: the README's "Running one
  command from another" passes `schema: state.schema`, so that nested call runs
  under the outer schema's `settings` -- `errorHandler` and `allowUnknownOptions`
  included -- through the schema itself, not through the call. Passing the same
  schema is asking for its settings. A lazily loaded command module's `settings` is custom data and is
  not read: settings are about the run, and a run has one root.
- **`Settings` has no `state` field, and the schema's type is `Settings` whole.**
  The ticket asked whether a per-call member such as a pre-built `ParseState`
  belonged in the schema's type. There is no such member -- `Settings` is the seven
  documented keys and nothing else -- so there is no subset type to exclude it from.
- **A `settings` that is not an object is a `TypeError`**, on the schema
  (`Expected schema settings to be an object`) and on the call (`Expected settings
  to be an object`), thrown before anything is parsed, and it reaches the
  `beforeError` hooks like any other invalid schema. An array is refused as well,
  since it would spread as numeric keys and look like an empty object.

  **`settings: null` on the call is a behaviour change.** `parse()` read
  `opts.settings || {}`, so `main({ schema, settings: null })` worked; it throws now.
  Kept, because it is the parser's rule everywhere else that `null` is an error and
  `undefined` is absent (`schema` follows it), and a merge that quietly read `null`
  as "none" would be the one place it did not. `undefined` is still fine.

- **Pinned by sabotage, once each**, in `schema-settings.test.ts`: dropping the
  schema's settings from the merge fails eleven tests, reversing the precedence
  four, returning a source instead of a new object three, and `main()` reading only
  the call for `assertCwd` and `errorHandler` three -- which is the one the other
  three would not catch, since `parse()` reads the merge either way.

### An `afterRun` hook: `finally`, `postrun`, and the telemetry seam in one

oclif gives a command `init()`, `catch()` and `finally()`, plus a `postrun`
hook. Three of those four we have or deliberately refuse; the fourth was
missing. `main()` ended at `return (await cmd.run(state)) ?? state;` with
**nothing after it**, so there was no way to write the thing every app wants: a
handle to close, a lock to release, a duration to report. `src/run-hooks.ts`
fires it, `src/hook-sources.ts` is the walk it shares with `beforeError`, and
the one call site is inside `main()`.

- **`init` is the module being imported, and `catch`-as-recovery is refused.**
  The first is where a command's own setup belongs and there is nothing to add.
  The second is the scope item worth writing down rather than leaving as a gap
  somebody fills in later: oclif's `catch` is a **recovery** hook, and
  `beforeError` is already refused that -- "suppression would have to mean
  something different at every throw site -- what `parse()` returns, whether the
  command still runs -- and a rule that cannot hold everywhere is worse than no
  rule". A hook that could turn a failed run into a successful one has to answer
  what `main()` returns, what the exit code is, and whether the error was ever an
  error, which is that argument one step along. So `AfterRunHook` returns `void`,
  whatever it hands back is ignored, and the result it is handed is frozen --
  the refusal twice over, in the type and at run time.

  The type half is not decoration, and the suite is what said so: the first draft
  of the two tests that assert the runtime ignores a return value **failed
  `pnpm check`**, because `() => 'recovered'` is not assignable to a hook
  returning `void`. So they cast past it, and the cast is the point rather than a
  nuisance -- what is being asserted is the half for the untyped JavaScript
  caller the type cannot reach.

- **`finally` and `postrun` are one hook, because they are one moment.** A
  cleanup, a duration and an exit report all want the same thing: to run after
  `run()` has finished, whichever way it finished. Two hooks would be two
  orderings to keep in agreement and two places to ask whether the command
  failed.

- **It is handed an result rather than a value, and `ok` is the tag.**
  `{ ok: true, value }` or `{ ok: false, error }`, which is what makes it a
  `finally` rather than a success callback: a throw is an **result** rather than
  an exit, so there is one path out of the call site whichever way `run()` went.
  Tagged rather than a value with an optional error beside it because **anything
  at all can be thrown, `undefined` included** -- a shape reading
  `error !== undefined` would report `throw undefined` as a success, and that is
  a test rather than a worry.

- **`result.value` is what `run()` returned, before `main()`'s `?? state`.**
  (`main()` answered with the parse state for a command that returned nothing
  when this was written; SIG-1227 removed the substitution and `main()`'s `value`
  is now this one, below.) It is also what keeps one notion of a command's result, and there are two
  readers of it now, which the shape is what keeps agreeing: `main()` hands
  `result.value` to `writeFormatted()` (`src/index.ts`) when an output format is
  selected, and since SIG-751 `commandLine().run()` records it through a wrapped
  `afterRun` hook and returns it as `value`. A reader that took `main()`'s return
  instead would get the parse state for a command that returned nothing, and
  would not agree with either. `null` is the second input where
  the two differ, since `??` reads it as nothing too, and it is the one somebody
  writes by accident.

- **Innermost command first, the schema last, through the one walk `beforeError`
  already used.** That ordering is `beforeError`'s own and is right for the same
  two reasons read forwards: a command's own cleanup runs before its parent's,
  and the schema is the only source that sees every command _that ran_, which is
  where telemetry belongs. What makes it one mechanism rather than two is that
  `collectHooks()` moved out of `error-hooks.ts` into `hook-sources.ts`
  parameterized by hook name -- the two firing sites differ in what a return
  value means and in what a throw does, and in nothing at all about whose hook
  fires when. Two copies of that walk is how the command side and the schema side
  come to disagree about ordering.

  Two levels cannot tell `[...contexts, schema]` from `[contexts[0], schema]`,
  which is why the test is three deep: the middle command's own hook is the only
  discriminator there is.

- **A schema hook fires once, and the dedupe is on the hook rather than on its
  source.** The root context is `initCommand()` over a **copy** of the schema, so
  one function is reachable as `contexts.at(-1).hooks.afterRun` and as
  `state.schema.hooks.afterRun`; a `Set` of the hooks is what makes that one
  firing. The other side of the same set is that one function declared on both a
  command and the schema fires once, which is what an app that put one cleanup in
  two places asked for.

- **It fires before `beforeError`, and that is the whole of what makes it a
  `finally`**: a hook flushes its log and the error still reports. `main()` turns
  the throw back into a throw _after_ the hooks, so it reaches `handleError()`
  unchanged -- before the rendering, before a custom `settings.errorHandler`, and
  before the `errorHandler: false` rethrow, each of which is a test rather than a
  sentence.

  "Before `beforeError`" is about **this** `main()` call, which a review round
  was right to ask be qualified: a command running another with a nested `main()`
  has already let that call render its own error by the time it returns, so a
  composition sees the inner call's `afterRun` and `beforeError`, then the
  outer's. That is each call's own error path rather than something this ordering
  could reach.

- **A hook that throws is reported and the next one still runs.** The owner
  tree's rule -- every cleanup runs even when one throws, and what it threw is
  reported rather than replacing the result in flight -- and it is the only one
  that keeps a failed cleanup from costing the user the error they actually
  needed. The sharper half is the **success** path, where there is no error for a
  broken hook to hide behind: a `fireAfterRun()` that let one escape would reach
  `main()`'s own catch and render a cleanup as the command's result. Both
  directions are pinned, as is a rejection, since a hook typed `Promise<void>` is
  one an `async` function satisfies and a `try` cannot catch a rejection it did
  not await.

- **And it does not throw by construction rather than by being careful**: every
  hook is called inside its own `try`, so the loop cannot be left part way
  through, and there is no statement after the loop that can fail. Which is a
  property rather than a claim only since a review round falsified the first
  version of it -- see below.

- **It fires for a command that _ran_, which is all it claims.** A run answered
  by `--help` or by `--version` returns before `cmd.run` is reached; a command
  with no `run` dispatches nothing; a parse that failed never got to a command.
  A `run: null` is in that last group rather than the middle one, which is the
  correction `should fire nothing for a run: null, which initCommand refuses
  outright` carries in full: `Command.run` is typed `| null`, so `null` reads as
  the spelling for "dispatches nothing", and `initCommand()` **refuses** it with
  `Invalid run function` -- so the parse fails and this is silent for the reason
  every parse failure is. That type permits what the runtime throws on, which is
  why `Schema.run` is not spelled the same way. None of those has an result to hand over, and
  inventing one would mean answering `ok` for a run that did not happen. Each is
  a test, and the parse-failure pair is two tests rather than one: a **validation**
  failure and a **coercion** failure are two different throw sites -- one happens
  while argv is being judged and the other while it is being read -- so a test
  that used only the first would pin one of two. Both assert that `beforeError`
  _did_ fire, which is what stops them passing because nothing happened at all.

- **The framework's own `completion` command fires it, and that is the honest
  answer rather than a surprise.** `help` and `--version` return before
  `cmd.run`, and `completion` is an ordinary command with an ordinary `run` --
  which this file already records in as many words, "it is an ordinary command,
  so a required option is still required". So a telemetry hook sees it, and it is
  written down because a reviewer would otherwise report it as a defect.

- **A nested `main()` fires it once per command rather than twice for one, and
  that is why it never had `beforeError`'s old bug.** That one was **one
  error reported twice** and is fixed (SIG-938, below); this is **two commands each reported once**, which is what `afterRun`
  means -- the inner step finished and so did the command that ran it, and a
  telemetry hook wants both. Measured: a schema hook over a `build` that nests a
  `clean` sees `clean:ok` then `build:ok`. Where the inner call rethrows, the
  outer command's result is `{ ok: false }` carrying the **same error object**,
  because that is what the outer command threw -- one result per command rather
  than one error reported twice, which the test asserts by identity.

- **What it costs is nothing measurable, and the in-process number is the one
  that says so.** Six interleaved rounds of 2,000 full `main()` dispatches of a
  command that declares no hook: **0.0266 ms against 0.0259 ms** per dispatch on
  the median, which is the branch _faster_, and main's own six samples span
  0.0239 to 0.0272 -- wider than the apparent delta. Run again against the
  shipped build it is **0.0244 against 0.0231**, the branch faster again and
  every number lower, which is the check this repository insists on: the
  baseline moved more between two runs of one binary than the two binaries
  differ from each other. Spawned, 40 interleaved and
  order-alternated pairs, three runs: `--version` is 30.10 / 29.38 / 29.72 ms
  against 30.21 / 29.19 / 29.76, which is indistinguishable and has to be, since
  `--version` returns before `cmd.run` and none of this is on that path. The
  absolutes are high because three other agents were building; the delta is the
  claim, and the check is that the baseline agrees with the baseline -- main's own
  dispatch median moved 0.9 ms across the three spawned runs, which is more than
  the branch delta.

  Statically it is **+459 bytes on the root entry, 7,518 B to 7,977 B over the
  same six modules** -- no new chunk, because `hook-sources.ts` and
  `run-hooks.ts` are small source modules rolldown folds into the chunk
  `index.mjs` already reached. Against the 20 kB ceiling in `dist.test.ts` that
  is 39%, so the headroom that entry is about did not move. Re-measured after
  every change that moved it, which a review round had to ask for: the figure
  read 7,947 B before round 1's own fixes and 8,014 B before the two guards they
  made redundant were deleted, so a number carried rather than re-run is the
  stale snapshot this file keeps warning about. `dist.test.ts`'s two comments
  about the same entry were stale with it, and the 5.06x ratio the config graph
  quotes is 4.78x now.

- **The timing line is the first consumer of the result, which is why it is
  written off the result rather than off two locals**: it reads the two things a
  hook is handed, so a shape that could not say whether the command failed, or
  how long it took, is a shape it could not have been written over.

  ```
  [2026-01-01T00:00:00.000Z] sigil Executing command "build"
  [2026-01-01T00:00:00.000Z] sigil Command "build" returned after 41.028ms
  ```

  It shares `Executing command`'s namespace rather than taking one of its own,
  because the pair is the point -- one `DEBUG=sigil` gives both halves, and
  splitting them would mean `2>/dev/null` losing one. A hook's **own** failure
  goes to `sigil:run`, which is that module's namespace exactly as
  `error-hooks.ts` owns `sigil:error`.

  Both are `log` and therefore **stdout**, matching `Executing command` and
  `error-hooks.ts`'s own confession for a `beforeError` hook that threw: two
  reports about a user hook that threw, on two streams, would be the
  inconsistency. That a `DEBUG=sigil` line goes to stdout at all is a question
  about every such line there already is rather than about these two, and is left
  alone.

- **`performance.now()` rather than `Date.now()`, and a sabotage is what made
  that a test.** Monotonic, so a system clock that moved mid-command cannot make
  a duration negative, and sub-millisecond, where `Date.now()` reads `0` for
  anything quick -- which is most commands, and a timing line that says `0ms` for
  all of them is one nobody reads twice. Reading the _second_ clock off
  `Date.now()` and the first off `performance.now()` makes `ms` an epoch
  timestamp, about 1.76e12, which satisfies every lower bound there is -- so the
  duration tests carry an **upper** bound of a minute as well. Not the flaky kind
  of upper bound: it is not calibrated against the sleep, it is calibrated against
  the gap between a duration and a timestamp, and a minute sits twenty-nine
  million times under one.

- **A non-function is refused where it is _declared_, and ignored where it is
  assigned later.** `'afterRun'` joined `initCommand()`'s list, which is what
  covers a command -- without it an `afterRun: 'nope'` would parse and then do
  nothing at all, which is the property that parses and silently lies.
  `parse()`'s own check covers the **schema** and needed no telling, because it
  walks `Object.entries(schema.hooks)` and was therefore generic over `afterRun`
  before it existed; it runs first, so its message is the one the schema side
  gives. Two checks rather than one, which is pre-existing and is why the two
  tests assert two different messages.

  A value assigned **later** -- by a `parse` hook, by a `run()`, by another hook
  -- is past every check this framework has, so `collectHooks()` skips it rather
  than confessing. One rule for every hook there is, rather than a fourth
  confession in the one walk that could not have prevented it anyway. A review
  round was right that the three behaviours wanted one written rule; this is it.

- **`runCommand()` needed no wrap, and "by construction" is exactly the kind of
  claim this repository checks rather than states.** `@ttylabs/sigil/testing`
  wraps `afterParse` and `beforeError` on a **copy** of the schema and spreads
  the rest, so a caller's `afterRun` is passed straight through -- and the
  deduping is on **function identity**, so a copy that produced a different
  function would have stopped it firing. It does not: a spread copies the
  reference. Pinned on both paths, a run that returned and a run that threw.
  Nothing was added to `RanCommand`: a test that wants the hook's `result`
  declares an `afterRun`, and a field there would be surface with no caller.
  That one already has a `result` of its own and it is a different thing --
  what `main()` returned, rather than the tagged union `run()` came to -- so
  the two are told apart by `RunResult` rather than by the field name.

> Moved: _What the sabotage pass found, and the two declared survivors_, _What review round 1 found, and the two it got wrong_, _What review round 2 found, and the one it got wrong about the input_, _And the full suite found a test of mine passing for the wrong reason_, _What review round 3 found: no error-path defect, and four figures_ — see [docs/history/an-afterrun-hook-finally-postrun-and-the-telemetry-seam-in-o.md](../../../../docs/history/an-afterrun-hook-finally-postrun-and-the-telemetry-seam-in-o.md).

### "Did you mean": the nearest thing the reader could have typed

`Unknown option "--verbsoe"` tells the reader nothing they did not already know.
`src/parser/suggest.ts` is the whole of it: an edit distance and a subsequence
match over the registries the parse has already built, offered at the three sites
where something did not resolve, and `settings.suggestions: false` is the opt-out.

- **The ticket named the wrong site, and there are three.** It called this "a
  message change plus a call, in the one place that throws `Unknown command`", and
  that place is only ever reached by `mycli help buidl`. Measured by running a
  parse before anything was designed: **a mistyped top-level command does not
  throw `Unknown command` at all.** Commands resolve against the innermost
  context, an unmatched token falls through to the positional arguments, and with
  none left to take it it lands on `Unexpected argument "buidl"` -- which is the
  commonest case by a long way and the one the ticket's framing misses. So the
  sites are `parse.ts`'s `Unexpected argument` (a mistyped command, and the only
  one an ordinary app reaches), `parse.ts`'s `Unknown option` (only where
  `allowUnknownOptions` is `false`, which it is not by default, so the ticket's
  headline example is the one nobody sees), and `help.ts`'s `Unknown command`.

  Which is also why `Unexpected argument` offers **commands** rather than
  arguments: the command pass tries every unmatched token against the innermost
  context whatever its position, so a position where this throws is a position
  where a subcommand name would have matched.

- **Two metrics, because they answer two questions, and the measurement is the
  whole argument.** The ticket's premise was that `rankBy()` is "a better matcher
  than Levenshtein for what people actually mistype", and over a corpus of fifty
  real typos the subsequence match answers **13** and an edit distance **44**,
  where the two together answer **49**. Every transposition is invisible to a
  subsequence match, because `buidl` simply is not a subsequence of `build` --
  which is the ticket's own headline, `--verbsoe` against `--verbose`, and
  twenty-two of the corpus besides. Every abbreviation -- `dpl`, `ver`, `bld` --
  is past any edit-distance floor worth having, and the subsequence match is
  what recovers those five. So neither replaces the other and both earn their
  keep as numbers rather than as a preference.

- **The distance is Damerau rather than Levenshtein, and that is most of the
  feature rather than a refinement.** A transposition is two edits to plain
  Levenshtein, and every floor tight enough to be safe refuses two: measured, the
  same corpus at the same floor answers **44** with the transposition priced at
  one and **17** without it. `verbsoe`, `buidl`, `tset`, `hlep`, `lgoin` and
  seventeen others are all exactly that.

- **The floor is a rate rather than a constant: one slip per three characters,
  with a floor of one, on the shorter of the two.** Swept against the corpus and
  against thirty-six tokens that must offer nothing: a flat cap of **1** answers
  44 and misses a double slip in a long word (`insatlll`, `verisno`), a flat cap
  of **2** answers 46 and offers something for **seven** of the thirty-six --
  `help` for `hello`, `db` for `q`, and something for the empty string -- while
  one-per-three answers 46 by itself and refuses every one of those. It is written
  as a rate because what it states is how often a finger slips, which is a thing
  that scales with the word.

- **And a suggestion has to have something in common with what was typed**, which
  is a distance strictly below the shorter string's own length. That is one line
  and it is load bearing for one reason: a short option is one significant
  character, so `-x` and `-v` differ by one in a string of one and the rate reads
  that as an ordinary slip. Without it every short option in the app is offered
  for every mistyped one, which is the whole feature unusable.

- **A tie is no answer.** Two candidates equally near is one right answer and one
  wrong one, and choosing between them would choose by registration order -- which
  for a directory of command modules is whatever the file system felt like, and is
  what this file refuses everywhere else. So `cat` against `car` and `cab` offers
  nothing, and `ver` against `verbose` and `version` offers nothing, which is
  exactly the case where the reader should be reading help.

- **An abbreviation starts with the same character, which is the principled
  version of a score threshold.** The subsequence half needed a floor and the
  obvious one is a score or a coverage ratio; what it got is a prefix rule,
  because that is what an abbreviation _is_. Measured, it is the difference
  between the subsequence half paying for itself and not: `out` is a subsequence
  of `logout` and is an ordinary output directory, so without the prefix rule the
  five hits it adds cost a false positive on a real argument value. Nobody
  abbreviates `deploy` as `epl`. A one-character query is refused on top, which is
  what stops `a` offering `add`; a floor of three buys nothing over two, so it is
  two and `a` is the input that makes it matter.

- **A near miss beats an abbreviation, and the one miss that ordering costs is
  the honest one.** `inst` is one slip from `init` and an abbreviation of
  `install`, and the reader whose finger slipped is the likelier of the two. It is
  in the table as `inst -> init` rather than being left out of it.

- **One false positive survives and no metric can remove it.** `dist` is one
  character from `list` and is also an ordinary directory name. A token one slip
  from a command name is indistinguishable from a typo of it -- oclif and git have
  the same property -- so it is written down and pinned as the declared limit
  rather than guarded.

- **The candidate set is one level, which is the resolution rule honoured rather
  than a shortcut.** `commandTokens()` reads the innermost context's own registry
  and `optionTokens()` reads every context's, and that asymmetry is deliberate on
  both sides: commands resolve against the innermost context while options resolve
  across the whole chain, so those are exactly the tokens that would have resolved
  where the reader typed one. Suggesting a sibling of the context argv ended up in
  would be offering something that also fails.

  The ticket pointed at `commandCatalog()` instead, whose labels are paths from
  the **root** -- so `migrate` typed at the root would offer `db migrate`, which is
  genuinely typeable and is what oclif's flat command ids give. It is refused for
  two reasons and the first is the one that decides it: a **routed** tree's deeper
  registries are empty until something walks them, so a multi-level suggestion
  would work for an inline schema and silently not for the routed one `sigil new`
  scaffolds -- two apps behaving differently according to how each declared its
  tree, which is the defect shape this file keeps recording. Walking to fix it is
  the thing the deferral exists to avoid. And the catalog is a palette projection
  that builds `slotsFor()` per entry, which a suggestion has no use for.

- **Aliases are candidates and a `hidden` command is not.** An alias is a token
  somebody can type, and a transposed `sl` for a declared `ls` is exactly the typo
  this is for. `hidden` means "not listed", and a suggestion is a listing of one.
  The parser's own `--help`, `--version` and, since the quiet axis landed,
  `--quiet` are in, because they are typeable and real and `--hepl` is worth
  answering -- and so are the **commands** it registers, which is `help` and,
  since shell completion landed, `completion`. The candidate
  lists in `suggest.test.ts` are written out rather than filtered, so a third
  parser-owned command is a test somebody has to extend rather than a set that
  silently grew.

  The candidates are a `Set`, and that is not tidiness: an alias really can be
  declared on two commands -- the registry keeps the last for routing and both
  commands keep it in their own alias set -- so without it the shared spelling
  appears twice, ties with itself, and refuses a suggestion it should have made.

- **An option is compared with its dashes off, on both sides.** With them on,
  `-x` and `-v` are two characters of which one differs, which is the rate reading
  a one-character slip into a two-character string; stripped, they are one
  character each and the "something in common" rule refuses the pair. It is also
  what makes the one case where the _dash_ is the typo work: `--p` against a
  declared `-p` strips to `p` on both sides, which is a distance of nothing and
  the strongest suggestion there is. So an exact match on the stripped names is
  allowed rather than skipped, and it is reachable rather than dead -- a candidate
  whose own spelling equals what was typed cannot be in the list, because the
  parse would have resolved it instead of failing.

- **It is a sentence of its own rather than a suffix, which is three keys instead
  of one.** `Did you mean "{0}"?` appended with a space is one key and is wrong
  for the reason this file's i18n section is written for: the joiner and the order
  are the translator's, and a Japanese catalog wants `。` with no space between the
  two. So each site has a suggesting twin --
  `Unexpected argument "{0}". Did you mean "{1}"?` and its two siblings -- which is
  58 keys where there were 55, each a complete sentence whose slots a translator
  can reorder. `i18n.test.ts` carries a German translation of all three that puts
  the suggestion **first**, which is what makes that a check rather than a claim.

- **It is computed inside the `if` that throws, and the cost is zero rather than
  small.** Every candidate comes from a registry the parse had already populated:
  the root's level is read while the schema is built, and every deeper level was
  read by the `loadCommand()` that put that context in the chain. So a suggestion
  over a **routed** tree is a walk over a `Map` and not one byte of I/O --
  measured, `mycli build` and `mycli buidl` each read **one** directory, and
  `db migrate up` and `db migrate pu` each read **three**, with the typo offering
  `up`. `test/parser/suggest-cost.test.ts` counts `readdirSync` for that and counts
  every call that crosses the boundary into the module for the other half: a
  successful parse does not enter it **at all**, over seven argvs including a
  dispatched subcommand and `--help`.

  What that costs is the deferral's own cost rather than a new one: `pu` typed at
  the **root** offers nothing, because `db/migrate/` has not been read and `up` is
  not a token that resolves there anyway. The same answer help gives.

- **`fuzzyMatch()` moved to `src/util/fuzzy.ts`, because `src/parser/` may not
  import `src/components/`.** That is the move `seeded()` and `Random` already made
  to `src/util/random.ts`, for the same reason and in the same words -- the
  dependency already runs the other way, since `src/help/` imports
  `OptionRegistry` as a value. `rankBy()` and `highlightRuns()` stay where they
  are, because they are the half that is about a _list_ and about _drawing_, and
  `highlightRuns()` is the only thing in that file that reaches for `graphemes()`.
  `@ttylabs/sigil/components` re-exports it, so the public API is exactly what it
  was.

  The layering argument is enough on its own and the bundle agrees with it, which
  was worth measuring rather than assuming: importing `components/fuzzy.js` from
  the parser puts `width`, `strip` and `codes` on the parse chunk's graph and
  takes it from **38,847 B to 43,461 B** over 12 chunks rather than 9. Rolldown
  does **not** shake the segmentation back out, which is the thing a reader would
  guess and which the measurement refutes. `should not drag grapheme segmentation
  in to suggest a command` is the guard, written as a whole-chunk absence rather
  than a byte ceiling because what is being pinned is which modules are reachable.

- **The root entry is untouched, byte for byte.** 7,553 B before and 7,553 B
  after, against the 20 kB ceiling, because `parse()` is behind an
  `await import()` and none of this is on the path that answers `--version`. The
  parse chunk goes from **36,381 B to 38,847 B** -- +2,466 B, +6.8% -- on a chunk
  nobody loads until a parse happens. `components.mjs` moves by **32 bytes**, which
  is the re-export.

- **The cost is bounded by the candidates rather than by argv, and that took a
  measurement to notice.** An edit distance is at least the difference in length,
  so a length pre-filter refuses exactly the pairs the rate would refuse anyway
  and changes no answer -- what it buys is that nothing walks the matrix per
  candidate: a 100,000-character token against twenty-eight ten-character commands
  is **78ms** without it and **5.9ms** with, and an argv token really can be a very
  long path. The 5.9 is the one fold and the one count of the token itself, which
  is why it is not nothing. It is linear rather than quadratic, which is why this
  is a cost guard rather than a hang: the inner loop is over the candidate.

  It must be written `>` rather than `>=`, because a filter tighter than the floor
  it stands in for changes answers -- `instaalll` is two code points longer than
  `install` and two edits from it, and the rate at that length allows two.
  `should offer a candidate at the exact length the rate allows` is the pin, and
  it took constructing the boundary rather than finding a realistic typo.

> Moved: _What the first review round found, and it was two limitations rather than a bug_, _What the second review round found, and it was all claims rather than code_, _What a third round found: the dotted capital I, and the line that settles it_, _And its second round, which found three assertions that could not fail_, _What the sabotage pass found_ — see [docs/history/did-you-mean-the-nearest-thing-the-reader-could-have-typed.md](../../../../docs/history/did-you-mean-the-nearest-thing-the-reader-could-have-typed.md).

#### What is deliberately out

- **A list of suggestions**, which is git's answer ("The most similar commands
  are"). One is an answer and three is a menu, and the floor is what makes one
  right -- with `--help` one line away for the case where the reader wants the
  menu. The tie rule is the honest version of "we cannot tell": it says nothing
  rather than saying three things.
- **Prompting to run it**, which is oclif's. Prompting from an error path means
  prompting where the caller may be a script, which is the rule `PromptError` is
  written for, and the palette is the place for "help me find it".
- **A suggestion on a bad `choices` value.** `--mode=prduction` against
  `choices: ['production', 'development']` is the same mechanism and would be the
  most valuable site of all -- and what is wrong there is that
  `Invalid value "{0}" for {1}` does not **name the choices**, which it has in
  hand. Listing them is the better fix and is a different ticket; guessing one of
  them is the consolation prize for not having listed them.
- **A multi-level suggestion**, with the routed-tree asymmetry above.
- **An `Extra arguments` suggestion.** What follows `--` goes through whole, which
  is a recorded decision, so there is nothing it was meant to be.

### A value an error echoes is escaped where it is thrown (SIG-412)

The parser's and the coercions' messages quote argv and environment values, and
they quoted them with their control characters intact. `errorHandler()` writes a
message to stderr as it is, so `main()` printed
`Error: Unexpected argument "bu<ESC>]0;PWNED<BEL>ild"` with a live OSC in it, and
`Invalid value "<ESC>[2J<ESC>]52;c;…" for option --mode` cleared the screen and
set the clipboard. Everything drawn through the canvas was already stripped, so
the error path was the one way out that nothing guarded. argv is not always typed
by the person reading the error: a `mycli *` over a hostile file name, a wrapper
forwarding a branch name or a URL, or a variable set from a file all reach these
messages.

- **Escaped at the framework's own throw sites, not at the sink.**
  `escapeControls()` (`src/util/escape-controls.ts`, published from
  `@ttylabs/sigil/error-handler`) is applied to the echoed value and to nothing
  else. `errorHandler()` is unchanged on purpose: an app's own error message may
  carry SGR it chose, and escaping at the sink would turn its colors into
  `\x1B[31m` text. The cost is that an app quoting argv in a message of its own
  has to escape it itself, which is why the helper is published and documented.
- **The set is `escapeControls()`'s `UNSAFE` class, which began as `\p{Cc}` and
  has been widened three times (SIG-543, SIG-548, SIG-557) -- see the next three
  entries for what was added.** Anything that needs to say what is escaped points at that
  function rather than listing the classes, so the next widening does not leave
  a comment stale. `\p{Cc}` is C0, `DEL` and C1, and it includes `\t`, `\n`
  and `\r`. It is the set the build's escape pass names, written the way that
  pass writes it: `\xNN`, two upper-case hex digits, which is also how
  `util.inspect` prints them. Every `\p{Cc}` is below U+0100, so two digits
  always suffice, and U+009B, the one-character CSI, is `\x9B`. The build pass
  exempts the three whitespace controls because they are the file's own
  formatting. Inside a quoted value they are the value's content, and a newline
  there is the most dangerous of the set: `--n $'1\nError: something else'`
  printed a second `Error:` line the program never wrote.
- **The format characters are escaped too, as `\u{NNNN}`, and that includes the
  zero-width joiner** (SIG-543). `\p{Cc}` alone left `\p{Cf}` raw: a value
  holding U+202E, the right-to-left override, was echoed and the terminal drew
  the rest of the line reversed, so a message read differently from what was
  written, and a zero-width space or joiner was not drawn at all, so two values
  that printed alike differed. The SIG-541 review found it through the update
  check, where a `repo` of `o/n` and U+202E is refused (SIG-541) and the refusal
  echoed it raw. The set is `[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]`: the class the source check
  refuses in this repository's own files (SIG-483), named rather than listed, with
  U+2028 and U+2029 -- `Zl` and `Zp` exactly -- that check refuses beside it.
  Those are all above U+00FF, so the two-digit spelling cannot hold them, and
  `\u{NNNN}` is what the character means to JavaScript. It is upper-case hex like
  `\xNN`, at least four digits and as many as the code point needs
  (`\u{E0041}`); a format character below U+0100 -- only the soft hyphen,
  U+00AD -- keeps `\xAD`, so every existing `\xNN` is unchanged. **The joiner is
  not exempt**: a joined emoji in an echoed value prints with `\u{200D}` between
  its parts. That is the honest rendering of what was typed, an echoed value is
  not prose, and it is the one character of the class a person means -- but
  the glyph never says whether it is there, which is why the rest of the class is
  escaped. Decided with the ticket rather than found: the alternative of
  exempting it means a value can hide one and print identically to one without.
  The same holds for the zero-width non-joiner and joiner in Persian and Indic
  text, which an echoed value now shows as `\u{200C}`: an echoed value is not
  prose there either.
  **`\p{Zs}` is left alone**, the no-break space included, because it is drawn.
  The build's escape pass in `tsdown.config.ts` and the toolchain's copy are about
  raw bytes in shipped files and are a separate rule, deliberately unchanged.
  Covered by `test/util/escape-controls.test.ts`.
- **The default-ignorable characters that are not format characters are escaped
  too, and so is U+FE0F** (SIG-548). SIG-543's class still left some characters
  raw that a renderer draws as nothing: U+3164 HANGUL FILLER and U+115F HANGUL
  CHOSEONG FILLER are letters (`Lo`) drawn blank, U+034F COMBINING GRAPHEME
  JOINER is a mark, and the variation selectors, U+FE00 to U+FE0F and
  U+E0100 to U+E01EF, are marks with no glyph of their own -- so two echoed
  values could print alike and differ, which is the property SIG-543 escapes the
  rest of the class for. The class gains `\p{Default_Ignorable_Code_Point}`, the
  name the source check already uses (SIG-511), so the two refuse the same
  characters apart from the spaces: the check's `\p{Zs}` half is still not here,
  for SIG-543's reason. U+2800 was not here either, since it is not
  default-ignorable, and was added after (SIG-557, the entry below).
  Measured over every code point rather than read: the new class escapes exactly
  what SIG-543's did plus 4,036 more, and the spelling of everything already
  escaped is unchanged. The additions are `\u{NNNN}`, with one exception that is
  not one -- the only default-ignorable character below U+0100 is U+00AD, which
  is `\p{Cf}` already and stays `\xAD`. Beyond the four the ticket named they
  are the Mongolian variation selectors (U+180B to U+180D, U+180F), the other
  Hangul fillers (U+1160, U+FFA0), the Khmer inherent vowels, and the unassigned
  points `Default_Ignorable_Code_Point` holds inside its blocks (U+2065, U+FFF0
  to U+FFF8, and `U+E0000` to `U+E0FFF` beyond the tag characters), which are as
  invisible as the ones assigned beside them.
  **U+FE0F is escaped, which is the cost.** It follows an emoji to choose its
  picture, so a heart followed by it echoes as the heart and then `\u{FE0F}`,
  the same decision SIG-543 took for the zero-width joiner and for the same
  reason: an echoed value is not prose, and the glyph never says whether the
  selector is there. Decided with the ticket rather than found; exempting it
  would make an emoji that carries one print the same as one that does not.
  The cost reaches further than an echoed value where a sink escapes a whole
  message: `escapeMessage()` runs it over the type checker's output, so a string
  literal `'<heart><VS16>'` in a `tsc` diagnostic prints with `\u{FE0F}` too, as the
  joiner already did. Covered by `test/util/escape-controls.test.ts`, which walks
  every code point.
- **U+2800 BRAILLE PATTERN BLANK is escaped too, which leaves `\p{Zs}` the one
  difference from the source check** (SIG-557). SIG-548 took the source check's
  class minus its spaces and missed the one character that check names beside the
  properties: `FORMAT` in `test/sources.test.ts` (now `INVISIBLE` in `test/invisible.ts`, the entry below) lists U+2800 explicitly because no
  Unicode property covers it. It draws as a space but is a symbol (`So`), neither a
  space nor default-ignorable, so a value holding it was echoed raw and printed
  like one holding U+0020. The class gains `\u{2800}`, spelled as an escape like
  everything above U+00FF, and it is written `\u{2800}` in the output as well. The
  rest of the braille block is drawn and stays raw. Measured over every code point
  against `FORMAT` plus `\p{Cc}`: the only characters the check refuses that
  `escapeControls()` does not are the sixteen `\p{Zs}` ones other than U+0020
  (U+00A0, U+1680, U+2000 to U+200A, U+202F, U+205F, U+3000), which is SIG-543's
  decision and still stands, and nothing in the other direction. So that is now the
  one deliberate difference, and the code point walk in
  `test/util/escape-controls.test.ts` pins the expected set with U+2800 in it.
  Nothing else changes spelling. Covered by that file and by
  `test/parser/echoed-control-characters.test.ts`.
- **The class the tests hold `escapeControls()` to is written once, in
  `test/invisible.ts`** (SIG-561). The source check's `FORMAT`, the code point walk
  and the hostile-value test each spelled it out, so widening `FORMAT` left the
  other two passing against the old class -- which is how U+2800 got through. They
  read `INVISIBLE` and `ESCAPED` from that file now, and the spaces, the one
  difference, are defined there, once, in code (other files only point at it). It is a helper in `test/` and not
  `UNSAFE` read from `src/`, because a test that read the code's own class would
  compare the code with itself. Sabotaged: adding U+00B7 to the shared class fails
  the walk with `U+B7` and nothing else, with `escapeControls()` unchanged.
- **The backslash is not escaped.** So a value holding the literal text `\x1B`
  reads the same as one holding `ESC`. Doubling every backslash would make a
  mistyped Windows path harder to read, and what reaches the terminal is inert
  either way. This is a display rule and not an encoding.
- **What a suggestion offers is escaped too, since SIG-662.** It used to be left
  alone as the schema's own spelling, and that assumed a name comes from the
  app's source. A routed command's name is a file name, and a file dropped into
  an installed app's commands directory is not the app's: it could be offered
  back as `Did you mean "build<ESC>]0;PWNED<BEL>"?`. `unexpectedArgument()`,
  `unknownOption()` and `unknownCommand()` each escape the candidate where the
  message is built, with the same `escapeControls()`. The match is still made on
  the raw token and the raw candidate, so escaping cannot change which
  suggestion is offered. An option's name cannot hold such a character, so the
  option site is defense in depth; the command one is the reachable one, through
  a declared key as much as a file. `assertRouteName()` refuses the same
  characters in a route (see "A route's name is the file system's").
- **The `json` error format was not entirely safe, though the ticket said it
  was.** `JSON.stringify` escapes C0 and leaves `DEL` and C1 as raw characters.
  Because the escaping happens where the message is built, the serialized form
  now carries the escaped text too.

The sites changed, each covered in `test/parser/echoed-control-characters.test.ts`
through `main()`'s stderr:

| Site                            | Message                                                     | What is echoed                                                                                                              |
| ------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `suggest.ts`                    | `Unexpected argument "…"`                                   | an argv token                                                                                                               |
| `suggest.ts`                    | `Unknown command "…"`                                       | the name after `help`                                                                                                       |
| `suggest.ts`                    | `Unknown option "…"`                                        | an argv token                                                                                                               |
| `parse.ts`                      | `Extra arguments are not allowed: …`                        | what follows `--`                                                                                                           |
| `util/transform.ts`             | `Invalid boolean`, `date`, `integer`, `count`, `number`     | an argv, environment or `default` value                                                                                     |
| `util/transform.ts`             | `Invalid JSON: …`                                           | V8's message, which quotes the text it failed on                                                                            |
| `util/transform.ts`             | `Invalid value "…" for …`                                   | a value `choices` refused                                                                                                   |
| `util/transform.ts`             | `show()`, for `checkValue()`                                | a config value: JSON escapes C0 but not `DEL` or C1, and `String()` of a function or a `Symbol.toStringTag` escapes nothing |
| `format.ts`, `parser/format.ts` | `Unknown output format "…"`, `… so "…" cannot be asked for` | the `--format` value                                                                                                        |
| `config/jsonc.ts`               | `Failed to parse …: …`                                      | V8's message, quoting the config file                                                                                       |
| `png/image.ts`                  | the encoder's shape errors                                  | was a private copy of the same function, and now uses the shared one; its hex is now upper case                             |

A schema format's own name is refused when it holds a control **or format**
character since SIG-662 (`\p{Cc}` and `\p{Cf}`, where it was `\p{Cc}` alone): it is
printed in the `This command accepts:` list, and U+202E there draws the rest of
the list reversed.

`Unknown option` is escaped although no control character can reach it. That
message is only thrown for a spelling that matched `\w[\w-]*`, so a dash-led
token with a control character in it is an `Unexpected argument` instead. It is
escaped anyway so that every argv echo follows one rule, and so that the rule
does not depend on a pattern in another file.

The sites judged not to need it, with the reason:

- **`Missing value for option …`, `Missing required arguments`, `Missing required
  options`, and the label in `Invalid value "…" for option --mode`.** Each quotes
  a name the schema declared, not anything the user supplied. They were left raw
  on that reasoning and are escaped now (SIG-650), for the reason the bullet
  further down gives: a declared name is not always typed by the person reading
  the error.
- **`Integer is too large to be exact: …`.** The value has already matched
  `^-?\d+$` or `^0x[A-Fa-f0-9]+$` to get there, or it is a number.
- **Config dotted paths** (`"…" in … is not an object`, `Invalid config path
  "…"`, `Cannot delete "…"`). `dotted.ts` already records that a path is what the
  **app** hands a mutator. An app that forwards argv into `config.set()` is
  quoting argv in a message of its own, which is the case the published helper
  is for.
- **`Unsafe config key "…"`.** It is thrown only for the exact names
  `__proto__`, `constructor` and `prototype`.
- **`Unknown shell "…"` in `completionScript()`.** The parse refuses an unknown
  shell first through the argument's `choices`, which is escaped. This guard is
  reached only by an app calling the function directly.
- **Messages about the schema, a command module, or a route on disk are
  covered too, which this entry first judged they did not need** (SIG-650). They
  are bug reports in the app's own declaration, in English and not translated,
  which is the line the i18n work already draws -- and that is a statement about
  who writes them, not about who reads them. A schema is usually the app's own
  source and is not always: `sigil build`, `sigil reference` and `sigil check`
  load a schema and print what it throws, a routed directory's file and
  directory names are the file system's, and so are the paths in a load error.
  Through `commandSurface()` a declared alias holding `ESC` printed
  `Invalid option alias "--al<ESC>ias"` with the `ESC` live (found by the SIG-643
  builder). So every throw site in `src/parser` that quotes a declared name,
  alias, option format, data type, hook name, module path or directory escapes it
  where it is thrown, with `escapeControls()` and never at the sink: the option
  format, alias, name and data type in `init-option.ts`, an option registry's
  spelling collision, an argument's name and data type, the command name in
  `init-command.ts`, `declaration.ts` (shared with `sigil build`),
  `command-registry.ts`, `format.ts` and `parse.ts`, the module and directory
  paths in `init-command.ts` and `load-command.ts`, and `routes.ts`. A route's
  name was already escaped (SIG-389). A message built around a value the
  caller hands in -- `assertRouteName()`'s `source`, `normalizeArgs()`'s `where`,
  `optionDeclarations()`'s `where` -- is escaped by the caller that assembled it,
  so the helper does not escape twice, and escaping is idempotent besides.

  **Where a site already quoted through `JSON.stringify()` it still does, and
  the result goes through `escapeControls()`:** `JSON.stringify` writes a C0
  control as `\u001b` itself and leaves `DEL`, C1 and every format character raw,
  so the quoting is kept and only what it leaves is escaped -- an existing
  message does not change for a value that was already inert. That is
  `Invalid argument name`, `Invalid option name`, the `topicSeparator` refusal,
  the package name in `routes.ts` and the schema format name in `format.ts`.

  **What is deliberately not escaped.**

  - **Nothing in an argument's name would need it in a runtime message**
    (`Missing required arguments`, which is escaped regardless): it is read against
    `[\w-]+` before it exists, so it cannot hold a control or a format character. The one place it can is trailing padding, since the
    pattern's `\s` is wider than a space (U+2028, U+FEFF), which is why the
    messages that quote the name as declared are escaped.
  - **An option's label is escaped anyway**, because it is only validated when a
    `format` was given: an option declared by `name` alone, which a hook adds
    through the registry, is never read against `\w[\w-]*` and its label can hold
    anything. An options map reaches it too since SIG-1154, through a key that is only a
    hint, `'<v>': { name }`, whose name is the spelling. The
    first version of this entry said the label could not hold one, from reading
    the pattern rather than trying the other way in, and a review proved it wrong.
  - **`Did you mean`** offered what the schema declared, unescaped, when this
    ticket landed, and a route name from the file system could hold a control
    character and reach it. SIG-662 closed both halves: the suggestion is
    escaped, and `assertRouteName()` refuses the character.
  - **A module's own message.** `Failed to load command module (…)` and
    `Failed to JSON parse …` wrap what was caught. The path in the wrapping text
    is escaped, and so is the path wherever the caught message repeats it
    (`loaderMessage()` in `load-command.ts`): Node's loader errors quote it, and
    a JSON import's `SyntaxError` does too with no `code` to tell it by. Only the
    path is replaced, so a module's own message keeps its SGR and its lines --
    keying on `code` was the first answer and a review found it wrong in three
    ways. The manifest's V8 parse message in `routes.ts` is escaped since SIG-662:
    a manifest in an installed app's commands directory is not the app's own file,
    and V8 quotes the text it failed on.

  Covered by `test/parser/init-errors-echo.test.ts`: a table of sites, each run
  once per class of character (a control character, which becomes `\xNN`, and a
  format character, which becomes `\u{NNNN}`), plus the file-system cases on a
  real directory, skipped on Windows where such a name cannot be made. The first
  round of tests was run against `origin/main`'s source and 92 of 93 failed -- the
  one that passed is a control character in an argument name, which
  `JSON.stringify` already wrote inert.

- **A `.env` reader.** The framework has none. An environment value reaches a
  message only through `transformValue()`, and that is escaped.

`@ttylabs/config-xml` and `@ttylabs/config-yaml` pass their parser's first error
into `Failed to parse …`, and both parsers quote the source in some of those
messages, so both stores escape it with the published helper. Each package's
`AGENTS.md` records which messages it measured.

One other parse error has the same V8 shape and is left alone on purpose: the
toolchain's `discover.ts` reading the app's manifest, which is the app's own
file and so a bug report in the app's code, like the schema messages above.
`routes.ts` reading a route package's `package.json` was the second until
SIG-662, because a route package can be one somebody dropped into an installed
app; it is escaped now.

`sigil add` follows the same rule (see `packages/cli/src/commands/add.ts`). A
registry's `registry.json` is **not** the app's own file: it comes from a package
somebody installed, so everything `add` echoes from it is escaped. That covers:

- the plan printed before "Write these files?": the registry's paths, entry
  names and version, plus argv's package name and `--dir`, all written raw to
  stdout;
- the heading `add` prints when it lists a registry: the package and the
  version;
- V8's message when `registry.json` is not valid JSON, which quotes the file
  (`<pkg> ships a registry.json that is not valid JSON: …`);
- the registry- and argv-supplied names in its other errors.

Each uses the same function, imported from the published subpath and not
copied. The entry names and descriptions in the listing, and the notes, are
drawn by `table()` and `writeNote()` on a canvas, which already strips control
characters.

### A usage error is a class, and a crash is whatever was thrown (SIG-397)

`UsageError` in `src/util/usage-error.ts`, exported from `@ttylabs/sigil` (and from
`@ttylabs/sigil/error-handler` until SIG-1232). The ticket's complaint was that `--nope`, a
missing argument and a null dereference in `run()` were the same `Error` with the
same exit code, so a `beforeError` hook, a custom `errorHandler` and a script had
no public way to tell "the user typed a bad flag" from "the command has a bug".
Chris settled it in the ticket's comments: exported classes rather than an
`isUsageError()` helper, a `code` for the kind, usage errors exit 2, a crash
stays 1.

- **One class, not two.** The comment said "such as `UsageError` / `ParseError`",
  and there is nothing for a second class to be: every argv problem is the same
  fact -- the user ran the program wrongly -- and `code` is what says which. A
  `ParseError` would be a subtype with no behaviour of its own, and a hook that
  wants "any argv problem" would have to ask for both. `UsageErrorCode` is a closed
  union, which is the point of it: a script branching on `code` gets a compile error
  when one is added.
- **Which sites, and why that is a handful of the eighty-nine.** The ticket counted
  every `throw` under `src/parser`, and nearly all of them are an invalid
  _declaration_: `Expected option format to be a non-empty string`, a command
  module that will not load, two siblings both `default`. Those are mistakes in the
  app, found when the schema is built, and are the thing a plain `Error` or
  `TypeError` is right for -- exit 1, and a developer's problem. The ones that are
  about **argv** are the nine codes: `unknown-option`, `unknown-command`,
  `unexpected-argument`, `extra-arguments`, `missing-value`, `missing-argument`,
  `missing-option`, `invalid-value` and `unsupported-format` (the `--format` a
  command does not present; the _other_ format error, a command declaring one the
  schema lacks, is the app's and stays plain).
- **`transformValue()` and `assertChoices()` still throw plain errors, and the
  parser says what they mean.** They are shared with the config schema and the
  prompts, where a rejected value is not a mistake in how the program was invoked
  -- a bad value in `config.json` is a different failure from `--port eight`, and
  exits differently. So `fromArgv()` in `parse.ts` wraps the calls whose input came
  from argv or the environment, and `asUsageError()` keeps the message and the
  original as `cause`. Wrapping at the call site rather than in `util/transform.ts`
  is what keeps the config store's errors plain without a flag threaded through.
- **An environment variable is usage; a `default` is not.** `PORT=eight mycli` is
  somebody's typo, so it is `invalid-value` and exits 2 like `--port eight`. A
  `default: 'eight'` on an `int` is the schema's own mistake and stays the plain
  error it was -- `applyFallback()` is told which it is filling from, because the
  message is identical and nothing else distinguishes them. **The `choices` check
  knows the source too (SIG-601),** which it did not at first: it runs at judging
  time, where `produced()` says which declaration wrote a value and not from
  which source, so a `default` outside its own `choices` was `invalid-value` and
  exited 2 -- the user told they typed something wrong over a schema nothing they
  type can satisfy. `applyFallback()` now records beside the writer the value a
  `default` put on a destination (`defaults` in `parse.ts`), and `checkChoices()`
  asks it. A value from argv is a `UsageError`. **A value from the environment is
  a `UsageError` as well, and that is decided rather than defaulted:** the user
  sets the variable, so it is as much theirs as a flag is, and a default declared
  beside it changes nothing about whose the value is (`APP_MODE=nope` with
  `default: 'a'` exits 2). A `default` outside its `choices` is a plain `Error`,
  exit 1: `The default "z" for option --mode is not one of its choices`, naming the
  first member that is outside, and **not a new class** -- whether "the schema is
  wrong" earns one is SIG-602's question, and a plain `Error` is what every other
  schema mistake already throws. It is raised only when the default is what is on
  the destination: argv replacing it makes the parse fine, as it always was.
  What is kept is the value by identity rather than a flag, so a value an
  `afterParse` hook writes over a default is no longer the schema's and is judged
  as a usage error, like every value with no known source; a list a hook edits in
  place is the same object and stays the schema's, which is the limit -- and the
  message then names a value the schema never declared. A hook that writes the
  very same primitive the default was is not told apart either, and the answer
  there is right by accident. Config
  files are separate and unchanged: `createConfig()` throws its own plain
  `Invalid value` for a default outside its choices.
- **`choices` is membership by value, not by identity (SIG-1463).** A `date` or
  `json` value is a new object on every parse, so `includes()` refused every
  `Date` and object choice while the JSON Schema `enum` listed it.
  `outsideChoices()` asks `sameValue()`: a `Date` by its time, a plain object or
  array by contents, a class instance by identity. A declaration that is not
  `multiple` may hold an array choice, so the whole value is asked first; failing
  that an array's members are matched by identity, which keeps `[1,2]` passing
  for the choices `1` and `2` as it did and lets no array or object member through; `[]` has no members and passes, as
  it did. A
  `multiple` one is judged member by member. A choice is spelled by
  `choiceToken()` (ISO for a date, JSON for `json`, a string one included, quotes
  and all) in completion, the palette, the command reference and a prompt's
  "pass ..." message -- help writes it as it writes any value -- and
  `@ttylabs/sigil/coerce` publishes both for ejected components. A choice of
  another type than the declaration's is refused where the option or argument is
  built, the entry below.
- **A choice the type can never produce is refused (SIG-1498).** The string
  `'2024-06-15'` on a `date` or `'1'` on an `int` matched nothing, so the option
  refused every value. `assertProducibleChoices()` throws
  `SIGIL_CONTRADICTORY_DECLARATION` from `initOption()` and `initArg()`, naming the
  first such choice. The choices are not coerced: the inferred type is built from
  them as written. Only what is certain is refused: `auto`, `json` (`input`
  from a program hands it any value as it is) and a declaration with a
  `transform` (it may return anything, uncoerced unless a string) are skipped, a
  choice equal to a non-string `default` or one of its members stands (`null` for
  "none"), and an `undefined` or `false` entry is passed over (a conditional
  entry, or what a negated twin writes). A config setting is refused
  by the same function where its schema is read (SIG-1511, in
  [config](../config/AGENTS.md)), so it lives in `util/`. Not covered: a `type`, `choices`, `default` or `transform` a hook changes after
  the declaration is built; and a value of another type that a hook writes on
  `state.argv`, whose choice is refused although the hook could have produced it.
- **A refused value is spelled the way a choice is (SIG-1497).** `Invalid value`
  and `SIGIL_DEFAULT_INVALID` used `String()`, so a `json` object read
  `[object Object]` and a `date` came out in the machine's local time.
  `refusedToken()` spells the value with `choiceToken()` and escapes it where it is
  thrown, for options, arguments, defaults and config settings. A `json` string
  therefore keeps its quotes, as in the list. A `json` or `auto` list that a
  declaration which is not `multiple` refuses is named whole; for any other type
  a list comes from a `transform` or the app, and the first member outside the
  choices is named as before. A prompt's own refusal of a value it did not offer
  (`notAnAnswer()`) is a separate message and is unchanged. Two limits, both from
  following the list: a `date` is printed as its ISO instant, which in a zone east
  of UTC names the day before the one typed, and an object or `Date` that a
  `transform` puts on any other type is still `String()` of it.
- **A string a `transform` returns is still judged by the type.** The wrap is on
  the coercion, so `transform: () => 'bug'` on an `int` is `invalid-value`
  whatever wrote the string. Narrower than wrapping the transform call itself,
  which stays unguessed.
- **A `transform` that throws is not guessed at.** It is the app's code and the
  parser cannot tell a transform rejecting a bad value from one with a bug in it,
  so a plain `Error` there stays plain and exits 1. The class being exported is the
  answer: throw a `UsageError` from a `transform` or a `run()` to be reported the
  way the parser's own are. That is also the one way an app asks for "message, no
  stack, exit 2" for a failure of its own.
- **The exit code is a property of the error, which is the mechanism that was
  already there.** `errorExitCode()` has always honored an integer `exitCode`, and
  `UsageError` carries `exitCode = 2` as an ordinary writable property, so there is
  no second path from "this error" to "this exit code" and a hook can change one
  error's. `helpExitCode` is unrelated: it is what a successful `--help` exits with.
- **`name` is `'UsageError'`, and the serialized payload gains `code`.** A script
  keyed on `error.name === 'Error'` for a usage error stops matching, which is the
  ticket working: a name is what a script branches on because a message is
  translated. `code` is present only for a usage error and is never translated.
  `exitCode` is still not in the payload, for the reason the payload's own docs give.
- **What this changes for every app, deliberately.** A bad invocation exits 2
  where it exited 1. The tests that asserted `1` for a usage error were changed on
  purpose and are listed in the PR: `sigil.test.ts`, `testing/command.test.ts`,
  `schema-settings.test.ts` and the `format` and `default-command` files in this
  package, `closed-pipe`, `bundle` and `build-command` in `@ttylabs/cli`, and the
  two documentation examples that `guides.test.ts` runs. A script that tests for
  non-zero is unaffected.

**What was not done there is SIG-602's, and is the next section.** The same
comment asked that a crash print differently by how the app runs, and that was
written and not landed, because printing a stack for every non-`UsageError` made
111 tests fail -- the framework's own deliberate refusals were plain `Error`s too.
The finding was that "usage or crash" is two cases and the code has three.

### Three kinds of failure: a `CLIError`, a `UsageError`, and a crash (SIG-602)

`CLIError` in `src/util/cli-error.ts`, exported beside `UsageError` from
`@ttylabs/sigil` alone (SIG-1232; it was the root and `@ttylabs/sigil/error-handler`). Chris settled the naming:
a base class every deliberate report extends, `UsageError` a subclass of it that
keeps its closed `code` union and exit `2`, a plain `CLIError` exiting `1`, and
**one question in the handler: is it a `CLIError`?** Yes, the message alone. No,
it is a crash -- unless it is a Node system error (SIG-819, below), which is
reported without being one.

- **The check is a brand, and `instanceof` is still how an app's own `catch`
  asks.** Two copies of `@ttylabs/sigil` in one app (the app's and a plugin's, a
  bundle and the package beside it) have two `CLIError` classes, and an error
  from one is not an `instanceof` the other -- so a message somebody wrote for the
  user would print as a crash, and as the generic line once built, for nothing
  but where it was installed. `isCLIError()` reads a `Symbol.for()` key off the
  prototype, which every copy agrees on, in a `try` because a hostile getter is
  possible on the error path. It is **not** exported: Chris refused an
  `isUsageError()` helper in SIG-397 for `instanceof`, and the helper would be
  the second spelling of one question. `exitCode` was already read by duck typing
  (`errorExitCode()`), so two copies agreed about exit codes before this.
  Pinned by loading `cli-error.js` twice under `vi.resetModules()` in
  `test/error-handler.test.ts`, so the error is from one class and the handler
  asks about another.
- **The root is the only home of the six, and `./error-handler` does not export them
  (SIG-1232).** `CLIError`, `UsageError`, `errorExitCode`, `errorHandler`,
  `errorMessage` and `renderError` were each exported from `@ttylabs/sigil` and from
  `@ttylabs/sigil/error-handler`, which SIG-1226's rule that a name has one home
  (`test/one-home.test.ts`) had left alone because both entries were in use. Chris decided
  the root: it is the entry `sigil build` writes into an app (`main`, `errorHandler` and
  `CLIError`, the SIG-1114 build protocol in `packages/cli/AGENTS.md`), so the build was
  never touched and nothing has to work against an older runtime, and a name that has to
  stay on the root for that reason is better kept on it alone than on two entries for ever.
  The subpath stays, because the toolchain, the config stores and an ejected prompt need
  what only it has: `escapeControls()`, `isSystemError()` and `assertOwnParse()`.
  Its entry is `src/error-handler-entry.ts`, three `export`s and no definition, rather than
  `src/error-handler.ts`, which the root, the renderer and the tests import the handler
  from and cannot publish less to one importer than another. The types that name the six
  (`CLIErrorOptions`, `UsageErrorCode`, `ErrorContext`, `ErrorHandler`,
  `ErrorHandlerOptions`, `ErrorRenderer`) are the root's too, and left the subpath with
  them and off `PENDING_TYPES`. Every import of the six from the subpath, in the
  toolchain, the config stores, the examples, the tests, the README and `docs/`, moved to
  the root, and the registry maps `src/util/error-message.ts` and
  `src/util/usage-error.ts` to the root rather than to the subpath. The entry went from
  10,554 B to 3,393 B over six modules, which `test/dist.test.ts` holds. Pinned by
  `one-home.test.ts`, which asks every published subpath for each of the six and expects
  the root alone, and by `api-surface.test.ts`, whose `BUILD_PROTOCOL` already named the
  root for the build's three.
- **`CLIError` carries an open-ended optional `code`, and `UsageError` narrows it.**
  `code: string | undefined` on the base, set from `{ code }`, and
  `declare readonly code: UsageErrorCode` on the subclass, which always sets it. A
  subclass of an app's own wants a stable untranslated name for the same reason
  `UsageError` has one -- a script reading `--json` output keys on it where the
  message is in another language -- and the payload reads `code` off any
  `CLIError`. `exitCode` is `1` unless given and is an ordinary property, as it
  always was on `UsageError`. The framework's own refusals set neither: a `code`
  is something a script can depend on, and none of these has been asked for.
- **Where the line is drawn, and what was converted.** The test is whether the
  message is **addressed to the person running the program** -- their input,
  their files, their environment, the program declining to proceed -- as against
  a library function answering its **caller**, or the program being wrong.
  A `CLIError` now: `runApp()` without a terminal; `assertCwd`'s refusal; the
  output being cut off (`writeFully()`); `PromptError`, which is now a subclass
  (Ctrl-C, no terminal, input ended); the config **read** side -- JSONC syntax,
  a file that cannot be read or is not UTF-8, a document that is not an object, a
  value its setting rejects, an unsafe key -- in `@ttylabs/sigil/config`,
  `@ttylabs/config-xml` and `@ttylabs/config-yaml`; the completion installer's
  `Failed to read`; and every refusal in `@ttylabs/cli`: `config.ts`, `new`, `add`,
  `build`, `package`, `reference`, the registry, discovery, the route tree, the
  runtime downloads and compile steps, the type check, the shake, the baked
  `This app's entry exports no schema`, and `DiagnosticError` and
  `TemplateCompileError`. A plain `Error` still, on purpose: every invalid
  declaration (`Expected option format to be a non-empty string`, two siblings both
  `default`, a command module that will not load, `TypeError`s for a bad
  `settings`) -- a mistake in the program found when the schema is built, and the
  thing a stack is for; a `default` outside its `choices`; the config **write**
  side (`Cannot write ... in ...`, `Refusing to write ...: would be lost`), which
  is the app's call misused; `transformValue()`, which the parser wraps
  into a `UsageError` where the value came from argv; the PNG codec, the trash,
  the update check, every component's argument validation, `useApp()` outside an
  app and the other `runApp()` option errors -- library functions answering their
  caller, who decides what to say; `PromptError` for **misuse** (`has no choices
  to offer`) is the compromise, since it is one class: it prints as a message from
  source where a plain error would have printed a stack, which is a loss of the
  developer's stack and not of anything a user needs. And the toolchain's own
  internals (the template emitter, the utility generator, the scaffold's
  invariants, the sourcemap reader), which are bugs when they fire.
- **A crash is a `Settings.crashes`: `'stack'` or `'message'`.** From source, the
  real name, message and stack, styled the way Next.js styles one: the error's own
  text in bold red, the frames inside `node:` and `node_modules` dimmed so the app's
  own stand out, and a `cause` beneath `Caused by:` -- bounded at five and
  cycle-safe, because a cause can point back. Built, one generic line with no name,
  message or stack, and it says how to get the rest: `Error: Something went wrong.
  Run it again with DEBUG=sigil:error set to see what happened.` -- the route that
  already existed, since the handler logs the whole error before rendering it. The
  exit code is the error's own either way. A thrown string or object has no stack
  and is the plain line from source. Colour is `supportsColor({ stream })` on the
  stream the error goes to, with the three SGR pairs written out rather than the
  styler built (it, and the strip table behind it, were 6.5 KB on every app's
  entry), so `NO_COLOR` and a pipe are honored and a captured stream gets no
  escape sequence; every line of the stack **but the error's own
  message** is escaped (`escapeControls()`) -- the frames, and the path a CommonJS
  `SyntaxError` opens with -- since a path is the file system's and a directory
  named with a retitle sequence must not reach the terminal, while the message
  keeps its styling, which is the rule an app's own message already had. A `stack`
  or `cause` getter that throws falls back to the one line, so `renderError()`
  cannot throw.
- **How "from source" and "built" are told apart: the build says so.** Nothing at
  run time can tell a bundle from the source it came from, and guessing (a
  `NODE_ENV`, `import.meta.url` inside `node_modules`) is wrong for half of the
  places an app runs from. So the default is `'stack'` -- what an unbuilt program
  is owed -- and `sigil build` bakes `'message'` into the entry it generates. It is
  baked into **`schema.settings`** by a `bake()` function in the generated entry,
  not into the call to `main()`, so that a command composing another app with
  `schema: state.schema` runs it under the same answer; it keeps the settings
  object's prototype (`Object.create()`, not a spread), because a settings object
  whose values are on one is read the same from both; and the schema's own
  `settings.crashes` wins over it, as a stated version string does. A `settings`
  that is not an object is handed on untouched, so `main()` refuses it exactly as
  it does from source. The entry's own pre-`main()` `errorHandler()` call is told
  the same answer. An app that bundles an entry of its own is not generated for
  and says it in its schema. This is also how `sigil package` binaries get it,
  since they bundle the same entry.
- **`crashes` in `sigil.json`, top level, and why.** The ticket asked for a
  setting that overrides the choice; the file is where `locale` already lives,
  for the same reason (a fact about how the app behaves rather than a bundler
  knob), and it is baked rather than read, since the runtime cannot read the file.
  `{ "crashes": "stack" }` is for a tool whose users are developers.
  Precedence is **schema, then `sigil.json`, then the built default**, which is
  the version and locale precedent. A typo is refused: `choices` in the config
  schema, and `resolveSettings()` throws `Expected settings.crashes to be
  "message" or "stack"` for the runtime's copy, because a typo there would print
  stacks to people running a built app.
- **Who reads it.** `main()` resolves it with the other settings and puts it in the
  per-call slot (`run-output.ts`, read by `runCrashes()` in `util/run-slot.ts`), so a
  renderer handed no settings -- `runApp()` reporting a frame that threw,
  `renderError()` from a REPL -- prints a crash the way `main()` would, and so does
  the default effect error handler in `@ttylabs/sigil/signals`, which asks the slot
  through `util/run-slot.ts` for `effectCrashLine()` in `util/crash-line.ts` (SIG-905; see "The default
  report prints a crash as `crashes` says" in `src/signals/AGENTS.md`); and it
  hands it to `errorHandler()` on `ErrorContext.crashes`, so a custom handler or
  renderer sees the answer. The order is the context, then `state.settings`, then
  the run's slot, then `'stack'`. `errorHandlerSetting()`'s salvage got a twin,
  `salvagedSetting()`, because a `settings` getter that throws must not cost the
  error being reported (found by an existing test, `should still render when
  reading the settings is what threw`).
- **A built app whose settings cannot be read still prints the built answer
  (SIG-821), and `runApp()`'s report is colored for its own terminal (SIG-822).**
  The bake into `schema.settings` is the one place a `settings` that is not an
  object takes away: `main()` refuses it, `crashesSetting()` has no half left to
  salvage, and the crash that refusal is fell through to `'stack'` -- a built app
  printing a stack to its users for exactly the app whose settings are broken. A
  `crashes` that is neither answer (`'messages'`) fails the merge the same way, and
  what was salvaged was the typo itself, so `crashesSetting()` keeps a salvaged
  value only if it is one of the two. So
  `sigil build` writes the same answer a second time, under
  `Symbol.for('@ttylabs/sigil.builtCrashes')` on the object its `compose()` hands
  `main()`: a data property of a literal, which reading cannot throw on, and
  outside `settings` so nothing that fails to merge can lose it. `handleError()`
  asks it **last** -- after the merged or salvaged settings and the running call's
  slot -- so every stated answer outranks a build's default, and a nested `main()`
  still inherits its caller's. The slot is deliberately not filled from it up
  front, for that same reason. It reaches `main()` as a property of the schema
  rather than as an `AppOptions` field, so the public options gain nothing; the
  cost is that a schema an app copies without its symbol keys is unbuilt to this
  one fallback, which a nested call is answered for by the slot. What an unbuilt app
  prints is untouched: nothing writes the key. `runApp()` reports a failed frame
  through `renderError()` with its terminal's `stderr` on the context, so the color
  decision is `supportsColor({ stream })` of the stream the report goes to and not
  of `process.stderr`; `crashes` is not passed, because the renderer already reads
  the running call's, which is the resolved answer. Covered by `a crash, from
  source and built` in `packages/cli/test/crashes-build.test.ts` and `the color of
  a crash it reports` in `test/renderer/app.test.ts`. A test app terminal claims
  to be a TTY, so `app.test.ts` stubs `NO_COLOR` for the rest of its file: the
  machine running the suite would otherwise decide whether a stack arrives plain.
- **A serialized crash is built the same way.** `--format json` of a built crash is
  `{ "error": { "message": "<the generic sentence>" } }` with no `name`; from
  source it is the real message and name and never the stack. `code` is there for
  any `CLIError` that has one.
- **A Node system error is a report by default, and the handler is where that is
  decided (SIG-819).** A plain `EACCES` out of a command was message-only before
  SIG-602 and was a crash after it, so a built app printed one generic line over
  `readFile()` on a path the user typed -- the one piece of information they could
  act on. SIG-602 fixed that for the toolchain alone, with a `beforeError` hook; the
  question was whether the framework should do it for every app or ship the hook to
  opt into, and Chris settled it as the framework, **a deliberate change to what the
  error handler promises every app**. `isSystemError()` (`src/util/system-error.ts`,
  published from `@ttylabs/sigil/error-handler`) is an `Error` with a string `code`
  **and** a string `syscall`, and `humanText()` prints it as `Error: <message>` with no
  stack, from source and built, and exits with the error's own `exitCode` or 1. The
  serialized form carries the escaped message and the system `code` (`ENOENT`), which
  is what a script keys on; `name` is the error's own, `Error`.

  Settled beside it, each a place the rule could have been wider. **The message is
  escaped whole with `escapeControls()`**, as a frame is: Node quotes the path the
  person gave, a directory named with a retitle sequence must not put one on their
  terminal, and a newline in it belongs to the name. That is the concern the ticket
  raised about `crashes: 'message'` keeping a path off the screen, and it is settled
  the other way on purpose -- the path in the message is **the user's own**, not the
  author's machine, which is what the generic line exists to hide. **A `code` with no
  string `syscall` is still a crash**: npm sets a `code`, rolldown's `PARSE_ERROR`
  is one, and an app's own errors may carry one, and none of them is the file system
  answering a request. Node sets a `syscall` on every system error, so `syscall` is
  what says which. Most `ERR_*` errors Node raises from JavaScript have none and
  are crashes (`ERR_INVALID_ARG_TYPE` for a bad argument: the program called the API
  wrong), while the few built on Node's internal `SystemError` (`ERR_FS_EISDIR`) carry
  both and are reports, which they are. **The rule is wider than the file system**:
  a failed `spawn` (`spawn git ENOENT`), a refused connection (`ECONNREFUSED`) and a
  `kill ESRCH` carry a `syscall` too and are reported as their message. That is the
  environment answering in each of the first two, and the trade in the rest, where a
  program's own bug (`EBADF`) loses its stack from source: the same one recorded
  for `PromptError` misuse, taken for one predicate that is Node's own marker. **An `Error` wrapping a system error as its `cause` is a crash**, because
  whether it is the app's report or its bug is the app's to say, and a
  `CLIError` is how it says so. And **a thrown plain object with the two fields is
  not one**: it must be an `Error`, as the toolchain's hook asked.

  The hook is gone, since the framework does everything it did: it made a `CLIError`
  of the same message with the same `code` and exit `1`. The differences are
  the serialized `name`, `Error` where it was `CLIError`, and that a custom
  `Settings.errorHandler`, a `render` or `errorHandler: false` is handed the raw Node
  error where the hook (and the completion installer's copy) handed a `CLIError`
  with it as the `cause`, so an `instanceof CLIError` there no longer matches and
  the message is escaped only by the renderer. `completion/interactive.ts` had a
  third copy of the conversion and lost it for the same reason, and `escaped()` in
  `packages/cli/src/commands/_inspect.ts` asks the one `isSystemError()` instead of a
  private twin. `escaped()` still wraps **everything** a bundle failed with, rolldown's
  own report included, since the build failing is the command's answer; and `sigil
  reference` wraps what loading the app threw, because the app's own invalid
  declaration is what the person ran it to find out. A custom `Settings.errorHandler`
  or `render` is handed the error untouched and decides for itself, as it always has.

  **That is a decision, not a gap (SIG-885).** A custom handler, a custom `render`
  and a `catch` under `errorHandler: false` get the raw Node error, with its message
  unescaped and no `CLIError` around it, because a handler that replaces the
  built-in one owns its output: it is the rule every crash already follows, where a
  `TypeError` quoting user input reaches it unescaped too. Two alternatives were
  refused. Wrapping a system error in a `CLIError` before any handler or
  `beforeError` hook sees it would hide `syscall`, `path` and `errno` behind a
  `cause` and break "a crash is whatever was thrown"; rewriting `err.message` in
  place would edit an object the app owns, and the `stack` has the old message
  baked into it anyway. A handler that prints the message asks `isSystemError()` and
  `escapeControls()`, both published from `@ttylabs/sigil/error-handler`, which is
  the recipe the README gives. Passing a handler the kind of failure as a field of
  its own is the addition to make if one turns out to need it.

  Covered by `a system error, which is a report by default` in `test/error-handler.test.ts`
  and, in a built app, by `should print what the file system refused by its message
  alone` in `packages/cli/test/crashes-build.test.ts`.

  The installer's road is covered end to end by `a system error out of the completion
  installer` in `test/completion-install-error.test.ts` (SIG-884), and the way it
  provokes one is worth knowing: not a directory where the script goes, because
  `readOr()` reads the target at plan time and turns `EISDIR` into a `CLIError`
  of its own, so only what the write alone can find out reaches a system error.
  The test uses a program name whose temp file is too long (`ENAMETOOLONG` on
  POSIX; the assertion takes any code, since Windows may answer differently), which
  needs no mode bit and so is not skipped on the Windows jobs. The two
  prompts are mocked, since both refuse where stdin is not a terminal.

- **What this changes for every app, deliberately.** A plain `throw new Error()`
  from a `run()` that used to print `Error: message` prints a stack from source and
  one generic line built. That is the point of the ticket and the one change an
  upgrader must make: throw a `CLIError` for what a user should read. About a
  hundred tests asserted `Error: boom\n` for a thrown plain `Error` and were changed
  to throw a `CLIError`, which is what they meant -- the exceptions are listed in
  the PR, and the `after-run`, `sigil` and `error-handler` suites are most of them.
  The two documentation examples `guides.test.ts` runs were the same change.
- **What is not done.** A custom `Settings.errorHandler` gets the answer on its
  context and decides for itself, as it always decided everything. `Settings.crashes`
  is not a `sigil new` question: the default is the answer. A `PromptError` for
  misuse is the compromise above, which a second class would undo.

### Coded diagnostics for the schema (SIG-903)

SIG-534 gave the signals and the renderer a code, a guide line in `err.message`
and a section in `docs/errors.md` (see "Coded diagnostics for developer errors"
in `src/signals/AGENTS.md`, which has the shape and the reasons). This is the
parser's half: every **invalid declaration found while a schema is built**.
SIG-602 had already drawn the line the ticket stands on -- a user error is a
`CLIError` or a `UsageError`, and every invalid declaration is a plain `Error`
or `TypeError` -- so the sites are the throws that are not either, and the class
each threw is unchanged. Sixteen codes, listed in `DIAGNOSTICS` as one block
after the signals' and the renderer's, and a section each at the end of
`docs/errors.md`.

- **Grouped by what the mistake is, not by where it is raised.** About ninety
  throw sites became sixteen codes, because a reader looks a code up to learn
  what to change, and "`hooks` held an array" and "`alias` held a number" are one
  answer. `SIGIL_DECLARATION_TYPE` is the large one on purpose -- every
  `Expected <property> to be <a kind>`, whose message already names the property
  -- and the others are the mistakes with a repair of their own: a contradiction
  (`path` beside `run`, a counter that collects, a variadic hint), a name or
  alias a route cannot have, two commands or two files claiming a name, a
  `commands.json` that is malformed, an option format, an argument, a data type,
  a default, a settings value, an output format, a command module that could not
  be used, two defaults, a cycle of defaults, two options sharing a spelling, and
  a declaration assigned after it was initialized. Two codes that look alike are
  kept apart because the fix differs: `SIGIL_COMMAND_NAME_INVALID` is a name
  that is wrong, `SIGIL_COMMAND_NAME_TAKEN` is a name that is right and claimed
  twice; and `SIGIL_DEFAULT_COMMAND_CONFLICT` is two siblings where
  `SIGIL_DEFAULT_COMMAND_CYCLE` is one chain.
- **What stays uncoded, and each is a decision.** Every `UsageError` and
  `CLIError`, which the helper's type refuses anyway. `parse()` and `main()`
  checking **their own arguments** -- `Expected parse options to be an object`,
  `schema to be an object`, `argv to be an array`, `environment option`,
  `importModule`, an output sink -- are a library function answering its caller,
  the line "Three kinds of failure" draws, as SIG-534 drew it for
  `runApp()`'s `quitKey`; the schema's own properties beside them (`name`,
  `hooks`) are coded. What a **run** does wrong rather than what a schema
  declares -- a serializer that returns a promise or `null`, a command with
  `format` that returned nothing, `JSON` refusing a value it would lose, a help
  hook that asks for the help it is contributing to -- was left uncoded here
  because it is raised while the app runs and not while the schema is built, and
  is coded since SIG-908 (below), as are `help/sections.ts`'s own checks. A title
  that reaches `assertSectionTitle()` is coded, because that function is shared
  with an option's `group` and is `SIGIL_DECLARATION_TYPE` for both.
- **A default is coded where its type refuses it, and `transformValue()` is not.**
  The question the ticket left was `transformValue()`, which is one function for
  argv, the environment, config files, the prompts and a string `default`. It
  keeps no code, because most of those are a user's and a code on a user's value
  would break the line SIG-602 drew. But `default: 'eight'` on an `int` is the
  app's declaration being wrong, and it threw the bare `Invalid integer: eight`
  with nothing to say it was a default -- so `coerceDefault()` in `parse.ts` raises
  `SIGIL_DEFAULT_INVALID` over it, the sentence kept whole and the original as
  `cause`, and the same code covers a default outside its `choices`. The message names the option or the argument since SIG-908, as
  `checkChoices()`'s does (see below). A value from argv or the environment is still
  the `UsageError` it was.
- **`settings` is one code, whoever handed it over.** `resolveSettings()` reads
  the schema's `settings` and the call's, and both being "not an object" are the
  same mistake with the same fix, so both are `SIGIL_SETTINGS_INVALID`, `crashes`
  among them. The call's is `main()`'s own argument by the rule above and is
  coded anyway, for the reason a split would be two codes for one sentence.
- **A coded error that reaches the toolchain reaches it whole.** Nothing in
  `@ttylabs/cli`'s `src/` compared one of these messages -- what it shares with
  the runtime is the `*Message()` functions `@ttylabs/sigil/internal/routes`
  publishes, which are strings and stay strings -- so there was no comparison to
  move to `code`. Where it prints one, `sigil check` and `sigil build` show the
  code and the guide line, which is the use of them: an app author is told where
  the repair is. The two places that fold a runtime message into a sentence of
  their own (`discover.ts`, a package a key points at) drop the guide line with
  `oneLine()`, since a diagnostic's newline is escaped and the line would read
  `\x0ASee node_modules/...` mid-sentence. Its layout knowledge is
  `splitDiagnostic()`'s, in `util/diagnostic.ts`, beside `diagnostic()`, which
  `oneLine()` and `compile-templates.ts` ask rather than each carrying a pattern
  (SIG-913) -- the guide line and the `in <App> > <Item> > effect` line a message
  raised under a component carries (SIG-902).
- **A test that compares a converted message builds its expectation with
  `diagnostic()`**, so it fails on the wrong code and the wrong class and not
  only on the wrong sentence, and holds a message that has been through
  `escapeControls()` to the same rule with the guide line's own newline
  excepted: `(?!\nSee \S+$)\p{Cc}`, which still refuses any other control character.
  `test/parser/diagnostic-sites.ts` provokes each code from a schema through
  `parse()`, and `test/diagnostics.test.ts` reads it, so a new code is one entry
  there. `test/parser/diagnostics.test.ts` holds the line: what is coded, what is
  not, and the cause on a default.
- **The root entry grew 475 B**, from 28,233 over twenty modules to 28,708 over
  twenty-one as of this change (`staticGraph()` in `test/dist.test.ts`, both
  sides built): the 355 B `diagnostic` module, which the parser put on the root
  entry for the first time, and a code beside each `throw`. The ceiling moved
  from 28 to 30 KiB, about 1.07x, since the old one was 28,672 against a figure
  that was already 28,233. No title is in it: the table is imported as a type.
- **Two declarations the parser accepted without a word, and a third that was
  never one (SIG-909).** `hooks: 5` on a command and `choices: 'a'` on an
  argument are `SIGIL_DECLARATION_TYPE` now. The first had no hook name left to
  read, so every hook was `undefined` -- the answer for a command that declared
  none -- and the declaration was ignored; only a truthy one is refused, as the schema's own check is, so a
  falsy `hooks` (`cond && {...}` when off) is let through as it always was. The second was `outsideChoices()` taking a `choices` that is not a list
  for none at all, so nothing was checked and nothing offered, where
  `initOption()` had refused it all along. The third did not reproduce: an
  option's `alias` **string is a list** (`'-f, --force'`, `'--bar --baz'`, see
  `options.test.ts`), split on spaces, commas and bars before any spelling is
  read, so `'zz zz'` is the one alias `zz` written twice and not a spelling with
  a space in it, which no declaration here can produce. A **command's** alias is
  the other rule and does refuse a space (`SIGIL_COMMAND_NAME_INVALID`), for the
  reason a command's name is not a list. It is pinned so it is not reopened. See
  `test/parser/diagnostics.test.ts`.
- **`hooks: []` and a `subcommandLoaded` that is not a function (SIG-916).**
  Both are `SIGIL_DECLARATION_TYPE`. An array is an object, so it got past
  SIG-909's check, and none of its entries is a hook -- every hook is one
  function, so an array is never what an author meant and `hooks: []` was
  ignored as `hooks: 5` had been. The refusal is the same sentence, `Expected
  command hooks to be an object of hook names and callbacks` ("a plain object" since SIG-950), and the schema's
  own check in `parse()` takes the array too: it had the same hole, since
  `Object.entries([])` has nothing to refuse. A **non-empty** array is refused
  alike, which is the shape a leftover list from before hooks were one function
  would take; the repository held none (searched `examples/`, `demos/`,
  `website/`, the docs and both packages' tests for `hooks: [`). `subcommandLoaded`
  joined the list of hooks `initCommand()` checks by name, which had left it
  out on the ground that it changed when a different hook's declaration was
  refused; the schema was never affected, since `parse()` walks every name in
  `schema.hooks`. So a command's `subcommandLoaded: 'nope'` is refused (and a falsy one, `null`
  or `false`, as the other five hooks' are -- only `undefined` is "not declared") where the
  schema is built and not with a bare `hook is not a function` the first time a
  subcommand loads. See `test/parser/diagnostics.test.ts`.
- **`hooks` is a plain object or it is refused, and the three wrappers hand an
  invalid one on untouched (SIG-949, SIG-950).** Two holes in SIG-909's and
  SIG-916's check, one definition closing both: `refusedHooks()` in
  `src/util/refused-hooks.ts`, asked by `parse()` for the schema, by
  `initCommand()` for a command, and by the three places that wrap a schema
  before `parse()` sees it. A falsy `hooks` is let through, as it always was.
  - **The wrappers (SIG-949).** `wrap()` behind `runCommand()`,
    `withReplCommands()` and the REPL's value capture each copied the hooks with
    `{ ...hooks }`, and a spread turns `5` and `[]` into `{}`, so the bad value was
    gone before the check ran: a test through `runCommand()` passed on a schema
    `main()` refuses, and the REPL took it too. Each now returns the schema as it
    found it when `refusedHooks()` says so, so one schema gets one answer however
    it is run. `wrap()` does the same for an `afterParse` or `beforeError` that is
    not a function, which it replaces and would otherwise have hidden or called.
    The cost is on `runCommand()`: with no hook of the wrap's to report through,
    `error` and `state` are `undefined` for such a run and `err` and `code` carry
    the refusal -- the refusal is what the test is asked to notice, and reading it
    from stderr is the way a user sees it too. `RanCommand.error` and
    `docs/testing.md` say so. `withReplCommands()` hands the schema on for
    `parse()` to refuse, but a REPL opens by building the root through
    `initCommand()`, so the sentence there is the command's (`Expected command
    hooks...`) for what is the schema's `hooks`; `main()` says `Expected hooks...`
    for the same schema.
  - **Plain, and refused otherwise (SIG-950).** A hook is read by name, which
    walks the prototype chain, while the copy `initCommand()` and `parse()` keep is
    `{ ...hooks }` and holds own properties only. So a hook declared on a
    prototype -- a class instance's method, `Object.create({ afterRun })` -- passed
    the check and, **on a command**, never ran, and `new Map()` was accepted as no
    hooks at all. **On the schema it did run**: the schema's hooks are read by name
    off the caller's own object and are never copied, so refusing one there is a
    behaviour change for a shape that worked, taken so that one declaration means
    one thing on a command and on the schema. Nothing in the repository declared
    one (searched).
    **Decided: refuse**, rather than copy what the check read. Plain is a prototype
    of `Object.prototype` or none, so `{}`, a null-prototype object and a frozen
    one are accepted and a `Map`, a class instance and `Object.create(proto)` are
    not. Copying what was read would have made `this` inside an inherited hook a
    question (the copy is not the instance) and pulled every inherited property of
    every instance into the command, to serve a shape nothing in the repository
    declares and `Schema.hooks` is not typed to take -- and "every hook is one
    function" says a hook is declared, not inherited. The message says "a plain
    object" so the refusal names the rule. `Object.prototype` is this realm's, so
    an object made in another one, in a `vm` context, is refused; no caller
    declares hooks that way and a looser test would accept
    `Object.create(Object.create(null))` and its inherited hooks. See
    `test/parser/diagnostics.test.ts`, `test/testing/command.test.ts`,
    `test/command-line.test.ts`, `test/components/command-line.test.ts` and
    `test/components/command-repl.test.ts`.
- **A hook adds an argument or a subcommand with a declaration, and
  `initArg()` and `initCommand()` stay unexported (SIG-1106).** The docs told a
  hook to write `args.push(initArg(...))` and `commands.add(await initCommand(...))`,
  and neither function is exported from any subpath, so the only route a hook had
  was a plain declaration -- which crashed: `commands.add({ name })` read `aliases`
  off `undefined`, and `args.push('[entry]')` left a string for `processArgs()` to
  destructure. `options.add()` already took a declaration, so the question was
  whether to export three functions or to make the other two registries do what
  the first does. **Decided: the registries.** It keeps `init*()` internal, matches
  the registry that was right, and leaves "`init*()` copies, never decorates"
  alone. What it costs is two shapes of call:
  - **`CommandRegistry.add()` is overloaded on what it was given.** A built
    command is registered at once and the call returns nothing, which is every
    caller inside the parser and must stay synchronous -- an `await` there would
    turn a refusal into a rejection nobody awaits. A declaration is built by
    `initCommand()` and registered by the same call, so every rule `add()` holds a
    command to (a name nobody else answers to, one `default`) holds for it too, and
    the call answers with a promise, as `options.add()` does. The test for "built" is
    `Internal in cmd`, as `initOption()`'s is. A relative `path` in such a
    declaration is read from the working directory, as an inline schema's is: a hook
    has no file the declaration came from. `command-registry.ts` imports
    `init-command.ts` and the reverse already held, which ES modules allow because
    neither reads the other at load.
  - **`args` is an `ArgumentList`, an `Array` with one method changed.** `push()`
    builds each item with `initArg()`, runs `normalizeArgs()` over the list it would
    make, and only then writes -- so a variadic argument with something pushed after
    it is refused with the list as it was, rather than half promoted. `unshift()`,
    `splice()` and an assignment by index take what an array takes, which is a built
    argument and apply no list rule, and the docs say so rather than the list growing
    a second mechanism. `push()` also refuses an argument another copy of sigil built
    (`SIGIL_FOREIGN_INTERNAL`, as the two registries do), since `initArg()` would
    take it for a declaration and rebuild it without a word.
    `Symbol.species` is `Array`, so `map()` and `filter()` answer with plain arrays
    and nothing constructs an `ArgumentList` by accident. It is made in
    `initCommand()` after the name is parsed, because its refusals name the command.
  - **A value that is not an object is `SIGIL_REGISTRY_ENTRY_INVALID`,** thrown
    synchronously by `commands.add()` and rejected by `options.add()` (which is
    `async` already), by `assertRegistryEntry()`. `options.add(null)` died on
    `it.name` the same way and takes the same code; an argument already had
    `SIGIL_ARGUMENT_INVALID` from `initArg()`, so it is not asked. The check says
    what the value is by its kind and never echoes it, so there is nothing to
    escape. What is wrong _inside_ a declaration keeps the code of its property.
  - **The foreign-copy message for a command names both ways in now.** It said a
    command of an extension can only be declared on the schema, which stopped being
    true; see "A registry refuses what another copy built" in
    `src/extensions/AGENTS.md`. `docs/errors.md`'s `SIGIL_FOREIGN_INTERNAL` sample
    no longer calls `initOption()`, which a reader cannot.
    Pinned by `test/parser/hook-registries.test.ts`. The hook is typed on a command
    only: `Schema.hooks` has no `init` in its type, though the root command runs one,
    which is a separate gap and is not changed here.
- **What SIG-903 left, coded by SIG-908.** Three codes are new and the rest reuse
  one. `SIGIL_OUTPUT_NO_DATA` is a command that declares `format` and returned
  nothing, `SIGIL_OUTPUT_LOSSY` is the built-in `json` refusing a value it would
  drop or rewrite (the reason and the path it names go through `escapeControls()`
  as one string, because a key is the app's data and `JSON.stringify` leaves a C1
  character in it alone), and `SIGIL_HELP_HOOK_RECURSION` is a `help` hook asking
  for the help it contributes to. A serializer that answers with a promise or
  `null` is `SIGIL_OUTPUT_FORMAT_INVALID`, whose title now says "declared or
  written": the declaration and the answer are one format being wrong, with one
  repair. A help section that is not an object, and one whose `args` is not a
  list, are `SIGIL_DECLARATION_TYPE` -- the class stays `TypeError`. Each is
  English and not a catalog key, which the run-time ones already were. A default
  its type refuses now reads `The default for option --n: Invalid integer: eight`
  or `...for argument <count>: ...`, from `declarationLabel()`, and the label is
  only built when the default is refused.
- **A `commands.json` that is not JSON is the app author's mistake, so it is a
  code and not a `CLIError` (SIG-908).** `parseJsonc()` is shared with the config
  stores, where a file that does not parse is a user's own config and a
  `CLIError` is right. A routed directory's manifest ships with the app and
  describes its commands, so the same failure there is a mistake in the
  declaration, which the one reader that reads it (`readRouteManifest()`, and
  `sigil check` and `sigil build` through it) raises as
  `SIGIL_COMMANDS_MANIFEST_INVALID` -- a reader looking for "a commands.json that
  was malformed" finds it. The sentence is kept whole, as a plain `Error`, with
  the `CLIError` as the `cause`; a file that cannot be read at all passes
  through as the system error it is. The sentence is English whatever catalog is
  active (SIG-917): `parseJsonc()` builds it with `__`, which SIG-908 left
  translated in an app that ships a catalog, which the English-only rule above
  does not allow -- the message goes to the app's author, and the config stores, where the same sentence is for the person whose
  file it is, keep it translated. It is one parse and one set of sentences:
  `readRouteManifest()` runs it inside `inEnglish()` from `src/i18n`, rather
  than a second spelling of each message or a parameter threaded through the
  scanner. Both the scanner's sentences (`Unterminated string in ...`) and the
  `Failed to parse ...` frame are covered, and the `cause` is English too.
  `sigil check` and `sigil build` read the file through the same function, so
  they print the same sentence. `SIGIL_DEFAULT_INVALID` had the same defect,
  its `transformValue()` sentence built with `__`, and is wrapped the same way in
  `coerceDefault()`. See `test/parser/diagnostics.test.ts`.
- **`Schema.updateCheck` stays uncoded, and that is a decision (SIG-908).** What
  validates it is `check()` and the checkers' own argument checks -- library
  functions answering their caller, which the line "Three kinds of failure" draws as
  uncoded -- and `beginUpdateCheck()` reads the declaration inside a `try` that
  logs and swallows, because an update notice must never fail a command. So no
  declaration of it reaches the person who wrote it as an error, a code on one
  would be seen only in `DEBUG` output, and making it reach them is a change to
  what `main()` promises every app. A checker built by a function an app calls
  (`githubChecker({ repo })`) throws at the call, in the app's own code, which is
  where it is read.
- **What is left.** Templates, elements, styles and components were SIG-904; the
  owner path is SIG-902.

### `:` as a topic separator, a tokenizer alias and nothing more

oclif's default is `my:awesome:command`, and Heroku, Salesforce and dokku all
read that way, so it is muscle memory for a lot of people even though nobody
here likes it. `schema.topicSeparator: ':'` is the whole declaration;
`src/util/topic.ts` is the spelling and `src/parser/command/topic.ts` is the
resolution.

- **It is a tokenizer change and not a resolution change, which is why it is
  small.** `parseArgv()` resolves a command by
  `contexts[0][Internal].commands.find(subject)` one token at a time, unshifting
  the match onto the chain -- so a coloned token needs no new resolution path at
  all. One token becomes several commands and the loop that already walks
  `db migrate up` is the loop that walks them. Routes are untouched:
  `db/migrate/up.ts` produces the same tree either way, the baked tree
  `sigil build` emits does not care, and neither does the palette's catalog.

- **The one hazard is that a positional value holds a colon all the time**, and
  the rule that closes it is: try the token **whole** first, because a command
  may legitimately be _named_ with a colon; then split; then use the split only
  if **every** segment resolves as a command against successively inner
  contexts. That is non-destructive by construction rather than by a list of
  exceptions -- a URL, `host:port`, `node:22`, `10:30` and a drive-relative
  `C:foo` are each left alone because `http`, `localhost`, `node`, `10` and `C`
  are not commands. Where the first segment is not one, which is the
  overwhelming case, it costs one `Map` lookup and reads nothing.

  **Trying it whole first is what settles the precedence question, and it has to
  be that way round.** A command literally named `db:migrate:up` wins over a
  path spelled the same way, at any depth, because the registry is asked for the
  whole token before anything is taken apart -- and a literally named command is
  the one spelling that also works with the separator **off**, so it cannot be
  the loser. There is nothing in between whole and segments: a literal
  `db:migrate` is never read as the first _segment_ of `db:migrate:up`, since the
  split is on every separator. A longest-prefix walk is the plausible
  alternative and is refused -- a lookup per prefix on every coloned token, to
  disambiguate a schema that declared one path two ways. Each token still has
  one answer, `db:migrate` reaching the literal and `db:migrate:up` reaching the
  path, and the path stays reachable in the space form. Pinned at three segments
  as well as two, because "the registry has no opinion about how many
  separators are in a name" is a claim rather than an observation.

  `db:bogus` is the sharp half and is what says the rule has to be _every_
  segment rather than the first: `db` really is a command, and taking it would
  leave `bogus` to land on whatever argument `db` declares -- a value eaten by
  a command nobody named. The token reports whole.

- **Both forms work, and that is cheaper than refusing one.** oclif's
  `topicSeparator` is a choice between the two; here the colon form is added
  beside the space form, which the repository would normally refuse as two
  spellings of one thing. The reason it is allowed is arithmetic rather than
  taste: the "every segment resolves" rule means the space form already goes
  through the ordinary loop untouched, so refusing it would be code added to
  take something away. Mixed forms fall out of the same fact --
  `mycli db:migrate up` works because the first token's segments resolve and
  `up` is then an ordinary token -- so they are a test rather than a feature.

- **`' '` and `':'` and nothing else.** A `.` collides with a version number, a
  `-` with option syntax, and a separator the parser has to guard against its
  own grammar is a knob nobody can be given safely. Refused unconditionally in
  `parse()`, beside `outputFormats()` and for its reason: only a coloned token
  would ever read the answer, so an app whose separator is `'/'` would
  otherwise run for months and then refuse the one invocation that used it.

- **An empty segment refuses the token before anything loads**, and that is the
  one guard here that changes no answer. `find()` refuses an empty name
  already, so `db:` would be refused one step later anyway -- after `db` had
  been **loaded** to find out what is under it. A trailing colon is something a
  value has, so what the check buys is that a value never imports a module.
  Pinned by a test that counts loads, because an unreachable guard is a thing
  this repository deletes and the outcome alone cannot tell the two apart -- it
  passed its own sabotage until that test existed.

- **A refused path's loads are recorded rather than dropped, and that is the
  half that could have been a silent lie.** Finding out whether the next
  segment resolves means reading the level above it, and loading is the one
  thing the walk cannot undo. `loadCommand()` answers a second call with the
  **placeholder** it was given, so a load whose result was thrown away would
  mark that placeholder loaded and leave a later match in the same parse
  holding a command with the declaration and none of the module -- no `desc`,
  no `run`, the shape this file already calls worse than an error. So the
  loaded command goes back into its parent's registry, which is the mutation a
  `parse` hook is already handed and which carries the placeholder's aliases,
  label and `default` across. It goes back **in the placeholder's place**,
  through `CommandRegistry.replace()` -- it was an `add()`, which is a
  registration and so the latest one, and that is "Siblings register in
  declaration order" below undone for the rest of the parse. It is also what keeps `subcommandLoaded` firing
  exactly once, since the registry hands the loaded command over and nothing
  loads it again.

  Measured rather than reasoned: `config:bogus config` on a routed tree answers
  with `config`'s own `desc` and `run` with the swap and with neither without
  it. A **directory** route is the case that makes the test subtle, because
  reading the level mutates the placeholder -- so `config:bogus config set`
  resolves `set` either way and only the intermediate command's own module is
  lost. The assertion is on the intermediate command for that reason.

- **A load records the command and never what its module says about being the
  default** (SIG-1053). `replace()` read the loaded command's `default` into the
  registry, and the walk above calls it for a path it then refuses -- so
  `mycli d:bogus`, over a `d` whose module declares `default: true`, left the
  registry holding a default nobody had registered, and the same parse then
  dispatched `d` for the token and refused it as `Unexpected argument`. The rule
  everywhere else is that a module's `default` never decides which command is the default -- nothing loads a
  module to find out, which is why `should ignore a default declared inside a
  module that is only a path` holds -- so `replace()` now settles no claim at all:
  whether a command is the default was decided when its placeholder was
  registered, and the placeholder's claim follows it across a rename. Two
  consequences are the same rule rather than extra ones. A module's `default:
  true` can no longer raise `SIGIL_DEFAULT_COMMAND_CONFLICT` against a sibling
  mid-parse, and a placeholder declared `default: true` stays the default when its
  module says `false`, where the load used to quietly end the claim. The
  entry's declaration is the one that is read. A command a `subcommandLoaded` hook
  returns in the module's place goes through the same `replace()`, so its `default`
  is not read either. Pinned under `a load never changes
  who the default is` in `test/parser/default-command.test.ts`.

- **A matched command joins the chain before its module loads, and a refused
  path comes back off it.** That is the contract the space form keeps in as
  many words at both of its own call sites -- a module that will not load is an
  error this command's own `beforeError` hooks should still see -- so the walk
  grows `contexts` as it goes rather than committing at the end, and a
  _refusal_ splices back off exactly what it added. The distinction is the one
  the rule rests on: a refusal is a token that was never a path, where a throw
  is a command that really did match. Both are pinned, and the second against
  the space form's own answer rather than in isolation -- `db:migrate` over a
  `db` whose `load` throws fires `db` then the schema, which is what
  `db migrate` fires.

- **One divergence from the space form, and it is intrinsic rather than an
  oversight.** A command contributed by an **ancestor's `parse` hook** is
  reachable by `mycli db migrate` and not by `mycli db:migrate`: that hook
  fires when a command is committed, and no hook on the path may fire until the
  whole path has resolved, so the hook that would add `migrate` has not run
  when `migrate` is looked for. Firing them as the walk went would commit half
  a path that then failed, which is the one thing the atomic rule exists to
  refuse. Options are unaffected, because every hook on the path fires at the
  one token and before the rest of argv is read -- both halves are pinned, the
  option that works and the command that does not.

- **One `ParsedCommand` per command rather than one per token, each carrying
  the segment as it was typed.** Everything downstream reads those entries
  per command -- `asked()` trims a help chain back to the innermost command
  argv _named_, and `commandCatalog()` maps each command to the token that
  reached it -- so a token that named three has to say all three or
  `mycli db:migrate --help` would describe the wrong command. The `inputs` is the segment rather than the
  command's name, because `state.$` is what argv said and `d:m` reaching `db`
  and `migrate` through their aliases is exactly the case where the two
  differ.

- **The separator reaches the usage line and deliberately not the command
  list.** A CLI configured for colons whose usage line prints spaces is telling
  the reader to type something other than what it chose, and the usage line is
  the one place help prints a _path_. The `Commands:` list is the children of
  the command being described, so a row is a name rather than a path -- and the
  space form still works, so `migrate` is typeable exactly as printed. oclif
  prints full ids there because its help is flat; ours is hierarchical.

  No plumbing was needed for it, which the ticket expected to be the expensive
  half: `HelpTarget` has carried a `schema` since the usage line needed a
  program name, and `resolveHelp()` already fills it. A caller handing
  `renderHelp()` a bare context chain gets the space form.

- **`help db:migrate` answers through the parse's own rule rather than a second
  one.** `resolve()` tries the name whole, then the split, then refuses -- and
  the message is what that buys. Splitting on the first segment alone would be
  better for `help db:bogus`, which could then say `Unknown command "bogus"`,
  and it would report `Unknown command "http"` about a URL. One rule and one
  message about one token is worth more than a marginally sharper message about
  the case that is already an error.

- **A build carries it for nothing, which is the `formats` precedent.**
  `generateBin()` writes `commands`, `version` and `defaultLocale` over a
  runtime `{ ...schema }`, so an ordinary schema property comes across whole --
  measured on the `buildable` fixture with `topicSeparator: ':'` added:
  `db:migrate` and `db migrate` both run and the built app's usage line reads
  `buildable db:migrate`. No fixture is committed for it, because what would be
  pinned is the spread rather than anything of this feature's.

- **The spelling and the resolution are two modules, and `./help`'s graph is
  why.** `topicSeparator()` and `splitTopic()` are pure functions of a schema
  and a string; `resolveTopic()` needs `loadCommand()`. One module holding both
  put the whole command loader on the `./help` entry's graph to read a
  one-character answer -- measured, **161,274 B over 22 modules to 178,555 B
  over 25**. So the dependency-free half lives in `src/util/topic.ts`, which is
  `src/util/fuzzy.ts`'s own move for its own reason, and help imports only
  that.

  What it comes to is **291 B** of shared chunk: `index.mjs` is **11,991 B over
  7 modules**, byte for byte what it was, because none of this is on the path
  that answers `--version`; `help.mjs` is 161,274 B over 22 to **161,674 B over
  23**; and the parse chunk is 49,573 B over 13 to **50,548 B over 14**.

> Moved: _What the sabotage pass found, and the guard that passed its own_, _What the by-hand audit found: the help plumbing was already there_, _And a measurement that moved a module_ — see [docs/history/as-a-topic-separator-a-tokenizer-alias-and-nothing-more.md](../../../../docs/history/as-a-topic-separator-a-tokenizer-alias-and-nothing-more.md).

#### What is deliberately out

- **A generated completion script that offers the colon form.** Both forms
  work, so what the script offers is typeable -- which makes this a missing
  completion rather than a wrong one, and the distinction is the one this file
  draws for `choices` on a format option. The reason it is missing is that a
  coloned path is **one shell word** with `:` inside bash's own
  `COMP_WORDBREAKS`, so completing it is a rewrite of how `bash.ts` and
  `zsh.ts` read the current word rather than a separator threaded through.
  `path.join(' ')` in both emitters is a **case-arm key** matched against the
  words a shell split, not something a reader is shown, so nothing there is
  printing the wrong separator today.

- **The markdown command reference.** `packages/cli/src/reference/markdown.ts`
  prints a command path a dozen ways, and an app that chose colons would want
  its reference to read in colons. It is a documentation generator rather than
  something a user types against, both forms work, and it carries a surface
  snapshot that every one of those lines would churn -- so it is additive later
  and is a ticket of its own.

- **A suggestion for a mistyped segment.** `mycli db:migrat` reports
  `Unexpected argument "db:migrat"` with no suggestion, because the candidates
  are the innermost context's own tokens and `db:migrat` is near none of them.
  Offering `db:migrate` would mean suggesting a **path**, which is the
  multi-level suggestion already refused one entry along for its own reason --
  a routed tree's deeper registries are empty until something walks them, so it
  would work for an inline schema and silently not for the routed one
  `sigil new` scaffolds. Measured that it offers nothing _wrong_, which is the
  half that matters: `db` is seven edits from `db:migrat` and the rate refuses
  it.

- **A separator on the `Commands:` list**, with the hierarchical-list reason
  above.

- **A per-command separator.** It is a property of the whole CLI -- a tree that
  spelled one level with colons and the next with spaces is a tree nobody can
  read -- so the schema is the only place it can go.

### Siblings register in declaration order

- **Built in parallel, registered in order, and those are two steps.** A
  `commands` object or array used to add each sibling to the registry as its own
  `initCommand()` finished, so the one with less to initialize registered first.
  The registry keys its lookup by name and alias and a later registration wins a
  shared spelling, so which command a word routed to came down to timing:
  `{ ship: { alias: 'go', options: { '--force': {} } }, other: { alias: 'ship' } }`
  gave `ship` to `ship`, and the same schema without the option gave it to
  `other`. Now every sibling is built first and they are added in declaration
  order -- `Promise.all()` keeps its results in input order however they settle
  -- so "later" means later in the source, which is the only reading an author
  can see. Building them one at a time would have fixed it too and costs the
  parallelism for nothing; a package sibling is a real import.
- **The rule is kept between aliases, and refused for a name.** SIG-234. A
  shared spelling between two _aliases_ is not refused, and the later
  declaration wins it: the loser is still reached by its name, and completion,
  the markdown reference and the surface snapshot read the registry's own answer
  for who owns a token. An alias that is a sibling's **name** throws while the
  schema is built, because there the later-wins rule left a command with no
  spelling at all -- `{ ship: {}, other: { alias: 'ship' } }` ran `other` for
  `mycli ship` while help still listed `ship` -- and a command's own name is the
  one spelling that must always reach it. Refused in both orders, since the name
  arriving after the alias leaves the same command unreachable, and for a
  name-string alias (`'other, ship'`, `'@ship, other'`, `'other, !ship'`) as
  well as the property. An alias equal to its own command's name is the same
  spelling twice and is left alone. The message names both commands and says to
  remove the alias or rename one of the two -- unless the name is a built-in's,
  which is the entry below.
- **A built-in is said to be one, and the only remedy offered is the alias.**
  SIG-240. `help` and `completion` are added to the root by `registerHelp()` and
  `registerCompletion()` after the schema's own commands are built, so a lazily
  loaded module that says `alias: 'help'` meets one when it loads, and "rename
  one of the two" named a command the app never declared. So the message is
  `The "docs" command's alias "help" is the name of the built-in "help" command,
  so remove the alias`, and a module renaming itself onto one is told to give it
  another name. A built-in is known by `cmd[Internal].builtIn`, set by those two
  functions and nowhere else, rather than by its name: an app's own command
  called `help` gets no built-in beside it, and an alias taking its name gets the
  sibling message, since renaming either is then a real remedy. An **inline**
  alias of `help` is not refused at all, and that is the existing rule rather
  than a gap: both register functions ask `find()`, which answers for aliases,
  and add nothing over a spelling the app already claimed -- so the app's `docs`
  aliased `help` is what `mycli help` runs, and there is no built-in for it to
  take the name of. Refusing it would undo that rule, whose reason
  `registerCompletion()` records. What it leaves is an asymmetry worth knowing:
  the alias declared beside the placeholder works and the same alias declared in
  the module is refused, because by then the built-in exists. Stepping it aside
  at load time was not taken here -- that is a change to what `help` is partway
  through a parse, in a ticket about wording. `help: false` or
  `completion: false` turns the built-in off, after which the module's alias is
  an ordinary one.
- **Asked where siblings meet, and once more when a module loads.**
  `CommandRegistry.assertReachable(cmd, slot)` is the one check, beside the
  default check it mirrors. `add()` calls it, which covers a `commands` object,
  an array, a directory walk, an `index` module's commands merged with the
  routes the walk found, a loaded module's own `commands`, and a hook calling
  `commands.add()`. `loadCommand()` calls it against the parent's registry for
  a command that has just loaded and again for a `subcommandLoaded`
  replacement, because a module's own aliases are only known then. Asked before
  the load is marked done, so a refused module is refused again the next time it
  is matched, and before any caller writes the loaded command back, so the
  answer does not depend on how the write-back is done. That is also why
  `replace()`, SIG-236's write-back, does not ask again: a call there was tried
  when the two met, and deleting it failed nothing, so it would have been a guard
  no test can tell from an absent one. The `:` walk's old `add()` write-back was
  what refused a renamed module keeping its own name as an alias, and `should
  not refuse it through a topic walk` pins that `replace()` does not. `slot` is the
  placeholder's name: that entry is the command's own former self rather than a
  sibling, which is what lets a module rename itself and keep the placeholder's
  name as an alias. A module that renames its command onto a sibling's **name**
  is the same outcome without an alias -- written back, it takes the sibling's
  key -- and is refused with an error of the same shape that says the module
  renamed it, since there is no alias to name.
- **What is not refused, and the case for it.** Two siblings sharing a
  _name-string_ alias was the one place the kept rule still showed a reader
  something false: `'build, go'` and `'ship, go'` both printed `go` in help while
  `go` ran `ship`, and so did `'build, go'` beside a later `ship: { alias: 'go'
  }`. That was an argument for refusing a shared _published_ alias too, and
  SIG-234 did not take it: it kept the alias-alias rule on purpose, both
  commands stay reachable by name, and a property alias, which help does not
  print, has no such cost.
- **...and the label leaves out what it lost, rather than the schema being
  refused.** SIG-239. Help never lists a name beside a command that name does
  not run, and it is kept true by the listing rather than by an error:
  `labelNames()` takes the parent's registry and keeps a label only where
  `find()` answers with this command, so `build` above is listed as `build` and
  `ship` as `ship, go`. Refusing was the other option and is the one the
  two-`default` rule and SIG-234 take, and it was refused for three reasons.
  Every app that does this today starts and runs exactly what it ran before, so
  the rule this ticket enforces is about what a screen says, and nothing a
  schema does was wrong. A refusal would be **order-dependent** in a way
  SIG-234's is not: the losing command is the earlier one, so `'build, go'`
  before `ship: { alias: 'go' }` would throw while the same two the other way
  round would not -- the loser's alias is then a property nobody prints -- and
  "swap two keys" is not a fix anybody should be told, least of all for a
  directory whose order is its sorted file names. And the completion menu and
  the markdown reference were **already** leaving it out: `tokensFor()` drops
  a token `find()` sends elsewhere, so help was the one listing of three that
  disagreed, and the fix is making it ask the question the other two ask.

  Asked when the listing is drawn rather than stored on the command, because
  the answer moves: a module that loads may bring a name string of its own,
  and `replace()` settles what it shares with a sibling by declaration order.
  So before `ship`'s module is read `build, go` is true and is what help
  prints, and after it has loaded in the same tree `build` is -- and `ship` is
  not `ship, go`, since SIG-316: a module's own name string registers but is
  never published, because nothing routes by it (`src/help/AGENTS.md`). That is also
  why the check is in the listing and not in `CommandRegistry` -- nothing
  there changed, and `assertReachable()` still refuses only a name. Both
  listings on a help screen ask: the `Commands:` rows and the described
  command's own `Alias:` block, which asks the registry of `contexts[1]`. The
  root has no parent and no block. `listedTokens()` passes the registry too,
  and that half of it is redundant by construction -- `tokensFor()` has
  already filtered on the same `find()` -- which a sabotage confirms by
  failing nothing; the guard on the three agreeing is `help listed an alias
  beside a command it did not run` in `test/parser/regressions.test.ts`,
  which compares help, the menu and the reference for each arrival path.
  A built-in cannot lose a published alias this way: `help` and `completion`
  have no name-string aliases and register only over spellings the app has
  left free.

- **An `index` module's `commands` add to the walked ones in every shape
  (SIG-1460).** A map was merged and anything else (a path, a list, `[]`)
  replaced the walk, so `db/migrate.js` was an unexpected argument. `withWalked()`
  appends a list or a path to the walked commands, which go first and as the
  commands they already are. A command the module names (a map key, or an inline
  declaration in a list) replaces the walked one, as a key always did, and the walked
  one, its aliases included, is never registered, unless the replacement is gated off.
  A map's key is held to that as a list's entry is (SIG-1490): `withWalked()`'s spread
  has already dropped the walked command from the map, so `addSiblings()` puts it
  back, first as walked commands are, and the loaded command's `commands` still echo
  the module's. So, unlike a list's, a `subcommandLoaded` hook's `{ ...cmd }`
  rebuilds from a map that no longer holds the walked command: a limit of one key
  holding one value. A key with a path is not asked, since its gate is read when it
  loads.
  A path that brings a **different file** of a walked name throws
  `SIGIL_COMMAND_NAME_TAKEN`, as two routes do; the walked file listed again is
  skipped, so an index listing its siblings keeps running and keeps what
  `commands.json` said. A replaced walked command is out of it, so what else claims
  the name settles by order. **Which commands were walked is said, not inferred:**
  `loadCommand()` writes them on the merge under `WALKED_SIBLINGS`, and
  `addSiblings()` treats a declaration without it as it did before, built commands and
  paths settling by order. The marker is not enumerable, so it describes that one merge
  and a `subcommandLoaded` hook's `{ ...cmd, commands }` is one of those declarations. **A limit of a built app:** its walked command has a
  `load` and no file, so any path for its name is skipped. A different file of that
  name, which throws from source, is not noticed when built. **A built app needs
  telling:** its placeholder has no `dir`, so its walked `commands` looked
  hand-declared and every shape, a map included, replaced them. `sigil build`
  writes `Symbol.for('@ttylabs/sigil.walkedCommands')` on such a placeholder. A
  path an `index` module declares is relative to a file a bundle does not have,
  so `sigil build` and `sigil check` refuse a relative one (SIG-1488). Bundling
  it would mean rewriting the module's export, since the runtime reads the path
  off the module itself. **A directory holding only its `index` has no
  subcommands (SIG-1489):** the merge wrote `commands: {}`, so `passthrough` was
  refused from source and ran once built. `loadCommandDir()` sets `walked` only
  where the walk found a route, which is the build's condition for the marker. A
  route behind a feature that is off still counts, so that the answer does not turn
  on what is on. `sigil build` and `sigil check` refuse a literal
  `passthrough: true` in the `index` of a directory with routes, in the runtime's
  words (`passthroughConflictMessage()`): a built app could only report it as a
  crash. A computed one is left to the runtime. A directory named by a path under
  a key is walked too (SIG-1487), and is asked the same.
- **Every other place siblings arrive was already ordered.** A directory is
  walked one route at a time in `resolveRoutes()`'s sorted order, both when the
  schema is built and in `loadCommandDir()`; a placeholder's registry is handed
  to its module as `Object.fromEntries()` of the registry, which is insertion
  order and so is now declaration order; and a loaded module's own `commands`,
  or a `subcommandLoaded` replacement's, go back through `initCommand()`. Each is
  pinned in `siblings registered in the order their initialization finished` in
  `test/parser/regressions.test.ts`, whose slow sibling waits on a timer -- a
  timer fires only after every microtask, and an inline declaration is nothing
  but microtasks, so the test is about the order and not about how fast a
  machine is.
- **And that sorted order is by code unit, because `localeCompare` reads the
  process locale.** `resolveRoutes()` sorted with it, so one tree could register
  in two orders on two machines -- `localeCompare` puts `ä` before `z` under
  `de` and after it under `sv` -- and the completion spec's two sorts made a
  generated script's bytes depend on the same setting. Both now use
  `byCodeUnit()` from `src/util/by-code-unit.ts`, which is the one the command
  surface already had for the committed reference; one function rather than
  three, since two spellings of one rule is how they disagree. The line is
  _what a machine reads_: an order that decides registration, or bytes that are
  generated, committed, compared or snapshot-tested. Help's command list, the
  palette's catalog, `sigil add`'s listing and the build's inlined-package tie
  break are read by a person, are neither committed nor compared, and were left
  on `localeCompare`: whether a person's list follows their locale is its own
  question, and not this one. SIG-238 answered it -- it does not -- and moved
  all four to code units, so no `localeCompare` call is left in either package's
  source; the reasons are under "Help sorts commands" in `src/help/AGENTS.md`.
  The tests use `B` against `a` and `a-b` against `a_b`, which every collation
  orders the other way, so they fail under `localeCompare` on any machine rather
  than only on one set to a language that disagrees.
- **A loaded command keeps its placeholder's place, which is where it was
  declared.** SIG-236. A `:` walk recorded what it loaded with
  `commands.add(loaded)`, and `add()` is a registration: every spelling the
  command names is claimed over whoever held it. So a loaded command was the
  latest registration in its parent, and `{ db: { alias: 'x', load }, other: {
  alias: 'x' } }` gave `x` to `other` until `db:bogus` had loaded `db`, and to
  `db` for the rest of that parse. A module renaming the command was the
  visible half of it -- the loaded command was keyed again at the **end** and
  the placeholder left where it was, marked loaded, so iterating the registry
  listed both. `CommandRegistry.replace(placeholder, loaded)` is the write-back
  now: the same key position (re-keyed in place on a rename, with every
  spelling that reached the placeholder reaching the renamed command), every
  spelling the placeholder won kept, and a spelling only the module names
  settled the way it would have been had the module been read when the schema
  was built -- taken from a sibling declared earlier, left with one declared
  later. A registry that no longer holds the placeholder under that name is
  left alone: something registered a command there during the load, and that
  is the answer to what the name is.
- **Every load writes back, through that one operation.** The ordinary match,
  the `default` dispatch and `help <command>` used to write nothing, so after
  the same load the registry held the loaded command if argv had spelled it
  `db:migrate` and the placeholder if it had spelled it `db migrate` -- two
  registries for one event, and the second is the placeholder-marked-loaded
  shape the `:` section records as worse than an error. All four call
  `replace()` when `loadCommand()` hands back a different object, which is
  also what a `subcommandLoaded` replacement is. A directory command's own
  level is not a write-back -- `loadCommandDir()` registers the routes it found
  for the first time, sorted -- and the completion spec and the surface walk
  load without writing back on purpose: they read the registry's own answer
  for who owns a token while iterating it, and they are the last reader.
  Pinned in `a loaded command moved to the end of its parent's registry` in
  `test/parser/regressions.test.ts`; every collision there is between two
  aliases.

### A `commands.json` in a routed directory

SIG-324. A routed `commands/` directory knows only file names until a module
loads, which from source cost two things: `--help` listed every routed command by
name alone, and a `name` or `alias` written in a module could never route
(SIG-316). A `commands.json` in the directory says both without loading anything.

```json
{
  "list": { "desc": "List the things", "alias": ["ls"] },
  "db": { "desc": "Database commands" },
  "debug": { "hidden": true }
}
```

- **It is a placeholder declared in a file, so there is no new precedence rule.**
  An entry takes `desc`, `hidden`, `alias` (a string or a list) and `default`,
  which are the four a placeholder takes, and `routeDeclaration()` in
  `init-command.ts` hands them to `initCommand()` as a hand-declared placeholder
  would be handed them. So the entry's `desc` is what help shows before the module
  loads and the module's own wins after; `hidden` is additive; and `alias` and
  `default` route, because they are read when the command is registered, which is
  before any module could be. An alias there stays out of help for the reason the
  `alias` property does (SIG-225).
- **Keys are route names, and a directory is described by its parent.** A key is a
  file name without its extension or a subdirectory's name -- and a package's own
  name where its manifest renames it, since that is the route's name and the
  directory's is then not a command. `db` is described in `commands/commands.json`,
  under `db`, and what is inside `db/` in `commands/db/commands.json`. A
  directory's `index` is the directory's own command, so an `index` key names no
  route.
- **The walk still decides what exists.** An entry can describe and alias a route
  and never creates or removes one: a route with no entry is a command listed by
  name alone, and an entry naming no route is ignored at runtime. That is the
  property `routeInfo` had and the reason it was a cache rather than a manifest --
  a command dropped into an installed app is never invisible. What goes stale is a
  sentence or a spelling, and since a stale alias is a spelling that does not
  route, `sigil check` and `sigil build` warn about it (`DirectoryRoutes.stale`).
  A property that is none of the four is the same case -- ignored, and warned
  about (`RouteManifest.unknown`) -- because a misspelt `"aliases"` is a spelling
  that does not route either. Refusing it would be the stricter answer and was not
  taken: an app runs exactly as it would without the property.
- **A package's own `package.json` beats an entry**, for `desc` only: that read is
  free and cannot go stale. Settled once, in `describeRoute()` in `routes.ts`, so
  the build cannot settle it differently.
- **One reader, in the shared route rules.** `readRouteManifest()` is beside
  `readRoutes()` in `routes.ts` and the file names are one constant,
  `MANIFEST_FILES`, so the runtime walk and `sigil build` cannot disagree about
  the file, its shape, or what it says -- `readRoutes()` applies each entry to its
  `Route`, and both walks read the result. It reads the listing the walk already
  made, so a level without the file costs nothing and a level with it costs one
  file read, which is what a package subdirectory's `package.json` already costs.
  No `.js` or `.ts` file is read. Each level reads its own file when it is walked:
  nothing is carried down from the level above, which is what the internal
  `routeInfo` map used to do and why it went.
- **`commands.json` and `commands.jsonc` are both read, as JSONC, and both at once
  is refused.** The `sigil.json` rule: the extension is a preference, not a
  statement about the bytes. Two files is the two-routes-one-name error rather
  than a preference order, for the reason two `index` modules are -- whichever is
  not read is a file somebody edits to no effect. Neither is a route, because
  `.json` is not one of the six route extensions.
- **What is wrong with the file throws, naming it.** Not JSONC (`parseJsonc()`'s
  `Failed to parse <file>`), not an object of objects, a property of the wrong
  type, an alias a route's name could not be (SIG-679), or two entries both `default: true` -- the
  last whether or not both name a route, so it is said naming the file rather
  than by the registry naming neither. It throws when the level is walked, as an
  invalid placeholder declaration throws when it is built, and the build fails
  with the same message because it is the same function.
- **`default` marks a named child as the implied one.** A routed module's own
  `default: true` cannot work -- it is read after argv matched the module by name --
  and `index` is the directory's own command rather than a default child. An
  entry's `default` is the only way a walk can say it, and it is the one thing a
  directory route can be given here that a schema key cannot give it, since a
  key's string value cannot carry `default` and an object's `path` cannot name a
  directory.
- **It cost a chunk boundary, not a module.** The JSONC reader is the config
  module's, so `routes.mjs` now reaches `jsonc`, `i18n` and `debug` -- 10,979 B
  over five as of this change, from 2,604 B over two -- and `config.mjs` splits
  `jsonc` out as a shared chunk, ten modules where it was nine. The root entry
  did not move: it reaches the parser through a dynamic import.

`Schema.routeInfo`, `Command.routeInfo`, `InternalCommandBase.routeInfo` and
`RouteInfo` were removed with it. Nothing produced one -- the scaffold and the
toolchain left it unset, `sigil build` bakes a `commands` literal, and the
runtime does not read it on a baked tree -- and a file that both walks read, and
that can say `alias` and `default`, covers its use. Two sources for one fact is
the thing this file keeps refusing. A leftover `routeInfo` is custom data and is
ignored, with no compatibility read and no warning. Pinned by `a commands.json`
in `test/parser/routing.test.ts`; the build's half is in `packages/cli/AGENTS.md`.

**A refusal of a `commands.json` echoes a key the file holds, so it escapes it
where it throws (SIG-443).** An entry name, an alias, the file's path and the two
names of a double `default` go through `escapeControls()` in `readRouteManifest()`,
by the rule at the top of this file. It is a message the runtime prints and
`sigil check` turns into a diagnostic line, so a newline in a key was both a raw
terminal byte and a second line a log parser reads as an error. Pinned by `should
escape a control character in a key it echoes` in `test/parser/routing.test.ts`.

**The route rules are published at `@ttylabs/sigil/internal/routes`, and the
README does not list it (SIG-400).** It was `@ttylabs/sigil/routes`, a name that
read as an API when it is plumbing: `readRoutes()`, `readPackage()` and the rest
exist so that `sigil build` bakes exactly what the runtime would walk, and nothing
an app has a use for. It cannot move into `@ttylabs/cli` -- the runtime needs it,
`declaration.ts` walks a `commands/` directory with it -- so what marks it is the
path: an `internal` segment, and no entry in the README's subpath modules. That
leaves it importable, which it has to be, and unsupported, which is the claim. The
build entry is `internal/routes`, so the file is `dist/internal/routes.mjs`, the
same shape `components/<name>` already has, and `exports.test.ts` and the ceiling
in `dist.test.ts` follow the name without a rule of their own. The two importers in
`@ttylabs/cli`, `build/tree.ts` and `build/discover.ts`, and four of its tests,
read it by the new name.

**The toolchain's own names are on `@ttylabs/sigil/internal/toolchain`, and the
key table is at `@ttylabs/sigil/internal/i18n-keys` (SIG-1222).** Five names sat on
public subpaths only because `@ttylabs/cli` imports them -- `inEnglish()` on
`./i18n`, `splitDiagnostic()` (and `DiagnosticParts`) on `./error-handler`,
`descriptionLine()` on `./reference`, and `commandSlotIsOptional()` and
`usageTakesOptions()` on `./help` -- and a name on a public entry is semver after
1.0. One subpath rather than one per subsystem, because the point is that an
`internal/` segment says "not an app's", and five names in four groups would be four
entries to keep in `exports`, `tsdown.config.ts`, the ceilings and the website's
`NOT_MODULES` for what is one claim. `./i18n-keys` was always the toolchain's and
`sigil check` reading it is the whole of what uses it, so the subpath moved whole,
with no alias at the old name; the README's `sigil/i18n-keys` section went with it,
which is what `exports.test.ts` already holds the README to for `internal`.
`sigil check`'s own warning still names the subpath, because it is where `SIGIL_KEYS`
is and the person reading it is a translator with a `node_modules`.

What decided each name was the generated `registry/`: a name a copied component
imports can never move, and `should import no internal subpath` in
`test/registry.test.ts` holds the other direction -- no copy imports `./internal/*`,
which is for `@ttylabs/cli` only. `byCodeUnit()` and `escapeRegExp()` are on
`./reference` for that reason and stay. `usageTakesOptions()` moved into
`help/command-slot.ts` beside `commandSlotIsOptional()` rather than being re-exported
from `help/index.ts`: re-exporting it made the entry's graph the help screen's,
201,390 B against 7,242 B as of this change, which is what the ceiling in
`dist.test.ts` records. `the toolchain's names` there reads every built entry and
asks that each name is on this one and no other; it is the guard that a name does not
quietly come back to a public subpath through a barrel. SIG-1229 later put five template names here
that bring the renderer's graph with them, which overturned the 7,242 B -- see "The
non-component half of the no-ticket group" in `packages/cli/AGENTS.md` for why that was
accepted. The internal modules that
need `inEnglish()` (`parse.ts`, `routes.ts`) import it from `i18n/engine.ts`, since
the barrel no longer names it. `sleepSync()` joined later (SIG-1197) and is the one name
here that was never public: the toolchain's runtime cache has to block while another
build's removal is in progress, and the alternative was a fourth copy of `Atomics.wait`.
It is in `TOOLCHAIN` in `dist.test.ts` like the other five.

`confirmKeys(pair, { fallback })` took the one positional boolean of the i18n
barrel into an options object in the same change, because it lives in the file this
one edits and is on a public subpath (SIG-1225's rule about a positional boolean).
Its three callers -- two prompts and the i18n demo -- are copies an app may hold, so
the old call is a type error and still works: a boolean in that position is read as
the fallback at run time. Refusing it, which the first version did, made every
yes-or-no question in an app holding a copied `confirm()` throw on upgrade, where the
worst the boolean ever did was the hint. Anything else that names no boolean
`fallback` throws.

### A route's name is the file system's, taken literally (SIG-389)

- **A name a file, a directory or a manifest gave is never a name string.** It
  went through `parseName()` like a declaration's `name`, so the file system's
  spelling was read as syntax: `my cmd.mjs` was `my` with an alias `cmd` -- and
  beside a real `my.mjs` nothing threw, because `resolveRoutes()` asked about
  collisions on the raw name and `my cmd` and `my` differ -- `!secret.mjs` was a
  hidden `secret`, `[id].mjs` failed every run with `Unable to determine command
  name from "[id]"`, and a package called `@acme/deploy` registered as
  `acme/deploy`, which no one can type and help listed with a slash in it. The
  fix is not a second parser for file names. A name that a name string would
  read differently is **refused**, so that what reaches `parseName()` parses to
  itself and the two readings cannot differ.
- **What is refused is `assertRouteName()`'s, in `routes.ts`, and it is one
  function for everyone.** Whitespace, a `,`, a `/`, an empty name, and a first
  character of `<`, `[`, `!` or `@`. The message names the file, directory or
  package, says which of those it is, and points at `commands.json` as the way a
  route is hidden or aliased -- which is the supported spelling of what the
  punctuation used to do by accident. It is asked by `resolveRoutes()` for a
  walked level, so the runtime's walk and `sigil build` both get it from one
  call; by `registerCommandPackage()` for a package a declaration points at; by
  `resolveCommandPath()` for a path that names a single file; and by the build's
  `keyedPackage()` for a keyed package's manifest. A declaration's own `name` and
  a `commands` key are written by the author and are **still name strings**, as is
  a package module's own `name`: only a name somebody else's file system gave is
  literal.
- **A scope is not part of what a package is called.** `@acme/deploy` registers
  as `deploy`, and that is `packageRouteName()`, applied to a package the walk
  found and to one a declaration pointed at, because "a package names itself,
  wherever it was found" is one rule. What is left after the scope goes through
  the same refusal, so `@acme` and `@acme/@x` and `@acme/a/b` are refused rather
  than guessed at. A package's manifest is asked only when it is used: a module
  that names itself is not refused over a `name` in a `package.json` it never
  consulted.
- **A collision is asked of the name that registers.** That was already so for a
  package renaming itself (`route.name`, not the entry's); what is new is that
  the registered name is now the scope-stripped one, so a `deploy.mjs` beside a
  package calling itself `@acme/deploy` is the existing two-routes-one-name error.
- **A directory called `index` is refused, because `index` already means the
  directory itself (SIG-1284).** The rule "an `index` is the directory's own
  command" is about a **module**, and `entryRoute()` applied it to every entry
  whose name was `index`, a directory included -- so `commands/db/index/create.js`
  was silently not a route: `db index create` registered nowhere, the cold-start
  benchmark's tree had 57 commands where it wrote 60, and `sigil check` said
  nothing. Routing it as a command called `index` was the other answer and is
  refused, because it would make one name mean two things (the directory's own
  command, and a child of it) in the one place a reader looks to learn which. So
  `entryRoute()` throws `SIGIL_COMMAND_NAME_INVALID` for a directory of that
  name, naming its path -- the way two routes claiming one name are refused rather
  than left to the file system -- and says to rename it. Asked of every directory
  entry, a package directory and a symlinked one included, since the name is the
  directory's and not what is inside; `_index/` and `.index/` are private and are
  skipped before it is asked, as any other route is. The limit this first
  carried -- a package whose manifest names itself `index` -- is closed below
  (SIG-1350). `index` **modules** are
  untouched: still the directory's command, still nothing at the root of a bare
  `commands: './commands'`. `readRoutes()` is what throws, so the runtime's walk,
  `sigil build` and `sigil check` all refuse it with one message at the level that
  holds it, and `check` exits 1. Pinned by `should refuse a directory called index
  rather than dropping its subtree` in `routing.test.ts`, and by one test each in
  `build-command.test.ts` and `check.test.ts`. It is a breaking change only for
  an app whose `index/` subtree never worked.
- **A package called `index` is refused the same way, a directory is never an
  index module, and `check` locates the refusal at what it is about
  (SIG-1350).** Three edges SIG-1284's review left, none caused by it.
  (1) A package's name is its manifest's with the scope off, so `tools/` holding
  `{"name": "@acme/index"}` registered a command called `index` beside the
  directory's own command, past the check on the directory's name. `entryRoute()`
  now asks the resolved name and throws the same `SIGIL_COMMAND_NAME_INVALID`
  in the same shape ("Cannot route the package ..., its package.json name is
  ..., and `index` is the name of a directory's own command"). It is asked in
  the walk and **not** in `packageRouteName()`: that function also names a
  package a _declaration_ points at, which is in no routed directory whose own
  command `index` would be, and `commands: { x: './pkg' }` over a package called
  `index` is a command called `index` as it was -- a declared one may be called
  anything a name may. Since `readRoutes()` is the one reader, the runtime's walk
  and `sigil build` and `sigil check` all refuse it. (2) `indexEntry()` asked
  only about a name, so a **directory** called `index.mjs` was the directory's
  own module and, as a route, a command called `index.mjs`: one entry as two
  routes, the first of which `import()` could not read. A directory is never a
  module, so it is skipped there (symlinked ones included, through the same
  `isDirectoryEntry()` the routes use) and stays the route it always was.
  (3) `sigil check` reported every refusal from the walk at the commands
  directory it had asked about. The refusal now carries the path it is about
  under a symbol, read by `routeErrorPath()`, which `check` uses as the
  diagnostic's `file` and falls back from to the commands directory for an
  error that carries none. The path is the _offending_ directory or package
  itself -- the thing to rename -- rather than the level that lists it, which
  the message already says. Only these two refusals carry one: two routes
  claiming a name, and two index modules, still locate at the commands
  directory, which is the next thing to do if one is wanted. Unlike SIG-1284's,
  this is breaking for an app that worked: a package called `index` was a
  reachable command, and it now fails the whole level that holds it, which is
  what a directory called `index` does. The third way to the same collision,
  an alias of `index`, is closed by the next entry (SIG-1361). Pinned by
  `should refuse a package whose manifest is called index`, `should not read a
  directory called index.mjs as the index module` and `should say which directory
  a refusal is about, as data` in `routing.test.ts`, and one test each in
  `build-command.test.ts` and `check.test.ts`.
- **An alias of `index` is refused, and a declared command called `index` is not
  (SIG-1361).** The third way a route comes to answer to `index` beside the
  directory's own command, after a directory (SIG-1284) and a package (SIG-1350):
  `{ "list": { "alias": "index" } }` in a `commands.json`, or `alias: 'index'` on a
  declaration. `invalidAlias()` now says so, as a `'index'` kind of `NameProblem`
  with its advice beside it in `ALIAS_ADVICE`, in the same
  `SIGIL_COMMAND_NAME_INVALID` and the same words as every other alias refusal --
  `Invalid alias "index" for "list" in <file>: it is "index", which is the name of a
  directory's own command. An alias cannot be "index", so use another spelling.` Every
  reader of an alias already asked that one function, so the runtime's walk, a
  `commands.json` entry, a declaration's `alias`, the alias a loaded module declares,
  `sigil build` (a placeholder's literal list and a module's) and `sigil check` all
  refuse it with nothing else to change. Refused whether or not an `index` module
  sits beside it, as a directory called `index` is refused whether or not one does:
  the name is what is taken. **The rule is in `invalidAlias()` and not in
  `nameProblem()`**, because `routeNameProblem()` is also what a declared command's
  name and an extension's mount are held to, and a declared command may be called
  `index` for the reason SIG-1350 gives for a package a declaration points at: it is
  in no directory the walk found (a declared `index` inside an index module's own
  `commands` is the one case that is not strictly outside one, and is left as it was). That leaves an asymmetry a
  reader will notice and that is deliberate -- `commands: { index: ... }` works and
  `alias: 'index'` does not -- where the alternative, refusing a name, would be a
  breaking change to what a declaration may be called taken inside a ticket about an
  alias. An alias written in a name string (`'list, index'`) is a declared name and is
  not asked, as it is not asked for anything else. **Exact, and case-sensitive:**
  `Index` and `INDEX` are accepted, because the two refusals it joins compare
  `=== INDEX_NAME` (a module called `Index.mjs` is a command called `Index`) and a
  command name is matched as typed -- no new rule about case is invented here. The
  extension machinery's own alias check (`manifest.ts`) asks `routeNameProblem()`
  and is untouched. Breaking only for an app that spelled one, which answered to
  `mycli db index` beside a `db` whose own command that was not. Pinned by `should
  refuse a commands.json alias of index, beside an index module or none` and
  `should not refuse an alias that only holds or differs in case from index` in
  `routing.test.ts`, `should refuse an alias property of index` and `should still let a
  declared command be called index` in `regressions.test.ts`, the `indexed` entry of
  the `bad-aliases` fixture in `discover.test.ts`, and one test each in
  `build-command.test.ts` and `check.test.ts`.
- **A manifest `name` that is not a string is refused, and nothing else is
  rewritten.** `readPackage()` hands over raw JSON, so `{"name": 42}` reached the
  walk as a number: the runtime refused it when `initCommand()` built the command,
  and the build never builds one for a walked route, so it baked `42` as the key
  and the built app answered a command the source run could not start. Only an
  **absent** name falls to the directory. A present one must be a string, `null`
  included, because that is Node's own rule: its package reader throws
  `ERR_INVALID_PACKAGE_CONFIG` for any other, whenever it reads an import's format
  from the manifest -- a `.js` or `.ts` entry, and not a `.mjs`, `.cjs` or `.mts`.
  So the same package used to run or fail by the extension of its entry, and a
  package whose module named itself ran in a build and failed from source over a
  manifest it never seemed to consult. `readPackage()` asks, before anything is
  imported and before it looks for an entry, so both sides refuse in sigil's words
  whatever the extension and whether or not the module names itself. What is
  refused beyond the type -- whitespace, a scope that leaves nothing -- is still
  asked only of a name that is _used_, since Node has no opinion on it. Pinned
  under a real node, not vite's, by `packages/cli/test/route-manifest-name.test.ts`:
  a test that loads the module through vite proves the routing and cannot prove the
  loading, and the first version of this entry's tests did exactly that.
- **The echoed names are escaped, and the names are not refused for it.** A file
  called `!x<ESC>]0;...<BEL>.mjs` is refused for its `!` and the message used to
  carry the escape through to stderr twice. `escapeControls()` goes round the file,
  directory, path, manifest name and the two names a collision echoes where the
  message is built, so the build's diagnostic, which reuses the text, is inert in
  its message. Its location prefix is the build's own and is escaped there, by
  `diagnosticLocation()` (SIG-443). **A control or format character is grounds for
  refusal, since SIG-662**: `assertRouteName()` refuses `\p{Cc}` and `\p{Cf}` (less the joiners) in a
  name, last, so a name refused for its syntax is still said to be and a `!` file
  still gets its advice. U+2028 and U+2029 were already refused as whitespace.
  **U+200C and U+200D are let through**: Persian and several Indic scripts
  cannot spell some words without them, and an attack needs the bidi controls and
  the invisible spaces rather than a joiner. They are escaped wherever a name is
  echoed, like U+3164. **A `commands.json` alias is held to the whole of a route's name's rules
  since SIG-679**, by the same function and not a copy of it: `readRouteManifest()`'s
  alias loop asks `routeNameProblem()`, so an alias that is empty, holds whitespace
  (U+2028, U+2029 and `\p{Zs}` included), a `,` or a `/`, starts with `<`, `[`, `!`
  or `@`, or holds a control or format character (the joiners excepted) is refused
  for the reason a file of that name is. SIG-673 had held it to the control and
  format rule alone, through `hasUnsafeCharacter()`, and left this open; it was
  decided yes because an alias is a name typed on the command line exactly as a
  route's name is, so one rule covers both and a spelling is no longer refused as a
  file and accepted as an alias. What the check means for an alias specifically: the
  leading `!` and `@` are rules of `routeNameProblem()`, so the loop's own
  `!`/`@` refusal ("is name-string syntax and an alias is a plain name") is gone
  and an alias gets **one** message, not two; the empty alias is refused where it
  used to register a spelling nobody can type; and a reason's sentence reads the
  same after "it" as after "the name". The error names the alias, the route and the
  file, each escaped. It **throws and refuses the whole file**, as SIG-673 chose
  and for its reason: a skipped alias is a spelling that silently stops routing on a
  machine the file was dropped onto, which is the stale-entry shape that entry's own
  warning exists for, and a refusal names the file. The runtime, `sigil build` and
  `sigil check` all read the file through `readRouteManifest()`, so they cannot
  disagree, and `tree.test.ts` asserts the runtime and the build agree over every
  rule. This is **a breaking change** for an app whose `commands.json` held such an
  alias: it now stops at the level that holds it, `--help` included, as a route file
  of the same name does. The equivalence test in `routing.test.ts` no longer filters
  out whitespace: it compares the reason a name and an alias are refused for, over
  the code points of both classes, the whitespace ones, and the syntax characters.
  What SIG-673 recorded stands: a dropped manifest is no more the app's own than a
  dropped file, and the forged-alias fixtures in
  `packages/cli/test/diagnostic-escape.test.ts` carry U+3164 and assert the echo is
  escaped, with a sibling asserting the newline alias is refused in one line (now
  as whitespace). The refusal is what stops a hostile file dropped into an installed
  app's commands directory from being a command at all, and it is the first of two
  guards: a suggestion escapes what it offers whatever the name was (see "A value
  an error echoes"). The rest of what `escapeControls()` names -- U+3164, U+034F,
  the variation selectors, U+2800 -- is **not** refused, because it is no
  sequence and no reordering, only a name that prints blank; it is echoed
  escaped. That is also why the collision and two-index-module messages are
  tested with U+3164: a control or format character never reaches them.
- **A hand-declared `alias` is held to the same rules, with the advice beside
  them (SIG-688).** SIG-679 held a `commands.json` alias to every rule of a route's
  name and left the `alias` property of a declaration on its own `!`/`@` check, so
  `alias: ['a b']` and `alias: ['']` registered by hand and were refused in a file --
  one spelling, two answers, depending on where it was written. Decided yes by
  Chris on 2026-11-25, **plus advice**: `init-command.ts`'s alias loop, the
  placeholder `routeDeclaration()` builds (which goes through `initCommand()`, so
  a `commands.json` alias is asked twice and refused at `readRouteManifest()`
  first), a module a placeholder loads, `readRouteManifest()`'s loop and `sigil
  build`'s `placeholderRouting()` all ask **`invalidAlias()`** in `routes.ts`,
  which is `nameProblem()` -- `routeNameProblem()`'s rules, now returning which
  rule as well as the sentence -- plus `ALIAS_ADVICE`, one sentence per rule. The
  advice is chosen by the rule broken and sits beside it, so a new rule cannot be
  added without saying what to do about it and no path words it differently. A
  message is `Invalid alias "X" <where>: it <reason>. <advice>` where `<where>` is
  `in the "list" command` or `for "list" in <file>`. The advice computes no
  replacement, for the reason a route's does: a leading `!` says to write it
  without the `!` and to set `hidden` to true to hide the command; a leading `@`
  to write it without the `@`; whitespace and `,` that an alias is one name and each
  spelling is an entry of its own; `/` that an alias has none; `<` and `[` that an
  alias is not an argument, which is declared in `args`; empty to remove it; a
  control or format character to write it without. It is **a breaking change** for
  an app declaring such an alias, which now throws where the schema is built --
  `sigil build` and `sigil check` agree, reporting it as an error at the literal
  with the runtime's words, since a build that baked one is an app that cannot
  start. What this replaced: the old `!`/`@` message ("is name-string syntax and the
  alias property takes plain names, so hide the command with ...") and its
  computed `write "ls"`. A name string's own aliases (`'build, b'`) are not an
  alias property and are untouched -- including when a lazy command's placeholder
  carries them across to the module, which passes them to `initCommand()` as
  `carried` so they are not asked again -- and a `subcommandLoaded` replacement spread from the loaded command, or a command rebuilt after a failed init, is handed what the command already held the same way; the cost is that a module repeating a carried spelling is not asked about it (a review found a `'build, b/c'`
  placeholder throwing at dispatch for an alias its author never put in the
  property) -- as is an alias that is a sibling's name. Limits, said once: a
  module's own `alias` is read only when the module loads, so an invalid one
  throws at dispatch; `sigil build` and `sigil check` read a module's own
  _literal_ one statically and refuse it earlier (SIG-703, below);
  a spread or computed `alias` on a placeholder is warned about rather than
  refused, as every routing key is (SIG-430); and a schema root's own `alias`
  property, which nothing ever read, is now held to the rule too and names a
  command called `global`.
  Pinned by `regressions.test.ts` ("alias property"), `routing.test.ts`,
  `init-errors-echo.test.ts`, and `discover.test.ts` and `check.test.ts` in
  `packages/cli`.
- **`sigil build` and `sigil check` refuse a module's own invalid alias; a name
  string's aliases stay outside the rules (SIG-703).** Two questions SIG-688 left
  open, decided by Chris on 2026-12-05. **Yes** to the first: a command module's
  own literal `alias` is read statically and held to `invalidAlias()`, the one rule
  in `routes.ts`, as a placeholder's is -- an **error** at the literal, in the
  runtime's words (`Invalid alias "a b" in the "list" command: ...`) -- because
  `initCommand()` already throws on it when the module loads, so this reports the
  same failure earlier rather than adding a rule. It lives in `unroutable()` in
  `packages/cli/src/build/extract.ts`, so a module a placeholder points at and a
  module a walk found are read alike, and is never silenced by the placeholder's
  `desc`. Only what the runtime asks is asked: a spelling the route already
  carries (a name string's aliases, and the placeholder's own) is the `carried` set
  and is skipped as it is at run time; one a later spread or computed key may
  replace, and a computed one, are what a placeholder's are -- not refused, and
  the computed one warned about ("is not a list of strings written down") as before.
  A refused alias is also left out of the warning that says an alias in a module
  does not route, whose advice (move it to a `commands.json`) would send it
  somewhere that refuses it too. A package a schema key points at is unchanged:
  `placeholderRouting()` already reads its module's alias, and `factsOf()` is
  not told what routes it, so nothing is said twice. Not done, as it was not asked:
  a module's alias of the wrong _type_ (`alias: 42`), or a list mixing an invalid
  string with a non-string, is still a run-time error the build only warns about
  ("not a list of strings written down"); a package a _walk_ found is not read for its
  alias at all, which predates this; and a refused alias is reported at the `alias`
  property, as a placeholder's is, not at the element. What the runtime does not ask
  is the aliases the route's name string parses to -- not its name, so a module
  repeating the name is asked -- and the message names the command by the name
  string's first bare label, as the runtime does for a plain key. **No** to the second: aliases
  inside a name string (`'build, b'`, `'build, b/c'`) are not held to the route-name
  rules, at build time or at run time. Holding them would break apps that declare
  one, and nobody has hit a problem with one -- a name string is a different
  syntax from the `alias` property, which is why a loaded command's `carried` set
  exists. Revisit if one causes a real problem, not before. Pinned by
  `check.test.ts`, `build-command.test.ts` and `discover.test.ts` in `packages/cli`
  (`module-alias` and `module-alias-walked` fixtures).
- **Only a space is said to separate.** `parseName()` splits at `[, ]` and nowhere
  else, so a tab or a no-break space is refused with its own reason -- it cannot be
  typed reliably as part of one word -- and not with a claim about aliases it does
  not make. A `!` or `@` file name gets one fixed sentence about what to do --
  name it without the prefix and put `hidden` or the alias in a `commands.json` --
  and **computes no replacement name**. It used to, and a computed one told
  `!index.js` to become a top-level `index` (which is nothing, and the build then
  warned about the entry it had been told to write), told `!x.js` to rename onto an
  existing `x.js`, dropped the scope from `@acme/!p`, and was not valid JSON for a
  name holding a quote. The README's upgrade example is static and correct for the
  ordinary case.
- **Refused where the level is read, not where it is listed.** One bad file name
  fails the level that holds it, `--help` included, which is what two routes of
  one name already do and for the same reason: an app that lists what it cannot
  route is worse than one that says which file to rename.
- **Not refused, deliberately:** a leading `-`, which would read as an option
  when typed and which nothing refused before; a name with a `:` in it, which is
  the topic separator and is its own entry above; and `.` or
  `_` prefixes, which are already not routes. Each is a separate question.

Pinned by `a route's name is taken literally` in `test/parser/routing.test.ts`,
over `resolveRoutes()` with entries that were never on a disk, so a name no
Windows file system holds is tested everywhere; and on the build side by
`resolving a tree whose names are the file system’s` in
`packages/cli/test/build/tree.test.ts`, the keyed package in `discover.test.ts`,
and a built app that answers `deploy` in `build-command.test.ts`.

### Two options in one command may not share a spelling

- **A short or long spelling another option in the same registry holds is
  refused, and the option's own name is not.** `'-a, --alpha'` beside
  `'-a, --beta'` used to be accepted, and the later declaration took `-a`
  silently: argv `-a` was `{ beta: true, alpha: false }` while help printed `-a`
  on both rows. `OptionRegistry.add()` now throws `Options "-a, --alpha" and
  "-a, --beta" both declare -a: an option's spelling must be its own`, and the
  same goes for a shared long alias (`'--alpha, --x'` beside `'--beta, --x'`)
  and for a spelling given through the `alias` property. This is not the loose
  format string being tightened. The root entry is about one option's _extra_
  names becoming aliases, and two options claiming one spelling is a different
  thing.
- **A second registration under the same key is a replacement, and it is not
  refused.** `'--alpha'` beside `'--alpha [v]'`, or two declarations naming one
  destination, still leaves the later one in the registry with every spelling
  the earlier held. A hook that swaps a declaration out works this way, and the
  `choices` rules under `validates()` are written for it. The SIG-253 ticket said
  a duplicate long name was "already refused". It never was: it replaces, as it
  always has, and that is the hook mechanism rather than a collision.
- **Why options differ from commands' kept later-wins between aliases.**
  `CommandRegistry` lets two commands share an alias (SIG-234) because the loser
  is still reached by its name, and because a property alias is not printed in
  help. An option prints every spelling in its help row, so a shared one is
  always a visible false statement, and the declaration that loses it gets
  nothing from keeping it. What is still allowed: a twin pair with spellings of
  their own (`-c, --cheese <type>` and `-C, --no-cheese`), and the negated
  flag's fallback claim on the positive long spelling, `--name`, which gives way
  to its twin in either order. That exemption covers `--name` and nothing else. A
  twin pair declaring the same short alias is refused whichever is declared
  first, because the two share a destination and not their spellings. The first
  version of the check exempted the twin on every spelling, so `-c, --no-cheese`
  declared before `-c, --cheese <type>` handed `-c` to the later one without an
  error, which is the silent takeover this entry exists to refuse. The built-in `-h`, `-v`
  and `-q` already ask `find()` first and add nothing over a taken spelling, so
  none of them can trip this. Pinned in `test/parser/options.test.ts` under
  `aliases`.

### A chain of defaults that leads back to itself is refused

- **Two modules that name each other as `default` used to hang the process.**
  SIG-301. `dispatchDefaultCommand()` kept a `visited` set so that a default
  pointing back at itself could not loop, and it was keyed on the command
  **object**. A lazy load never hands back the same object twice:
  `loadCommand()` merges the module into a copy and `initCommand()` copies what
  it is handed. So `a.js` defaulting to `b.js` defaulting to `a.js` grew the
  chain until memory ran out. Each load resolves without leaving the microtask
  queue, so no timer fired and no JavaScript `SIGINT` handler ran either, and
  on an app with one, Ctrl-C did nothing. A module naming itself through `load`
  did the same. Deleting the old guard failed no test, so nothing had ever
  reached it.
- **"The same default" is the same module.** The key is the resolved `path`,
  else the `load` function, else the command object for one declared inline.
  A module evaluates once, so its path and the `load` closures its declaration
  holds are stable across every load. Every cycle through modules has to pass
  one of them twice, and an inline command loads nothing, so it repeats only as
  the same object.
- **It throws rather than cutting the chain.** The old guard returned `false`,
  which quietly ran whichever command the cycle closed on. A default chain that
  leads back to itself cannot mean anything, which is why two siblings both
  marked `default` already throw. The message names the chain from where it
  starts: `Default commands form a cycle: "root" -> "b" -> "a", which is "root"
  again`. English and not a `__` key, because it is a mistake in the app's own
  schema.
- **The declared limit: one loader adopted twice in a chain is refused even
  where it would have ended.** Two placeholders sharing one `load` function, or
  one `path`, each with different inline subcommands, can make a finite chain
  that visits the module twice. Telling that apart from a cycle means comparing
  declarations rather than modules, and nothing has asked for the case. It is
  pinned as the limit rather than left to be found.
- **Not reachable through a routed directory, and a generator is out of
  scope.** A route placeholder does not know its module says `default: true`
  until the module loads, so a symlink cycle under `commands/` is never
  dispatched as a default. A `load` that builds a new declaration and a new
  closure on every call is an infinite tree rather than a cycle. Only a depth
  cap could bound it, which would be an arbitrary number.
- **The tests bound themselves, because a regression here hangs instead of
  failing.** A test timeout is a timer, and the loop never lets a timer run. So
  the fixtures in `test/parser/fixtures/default-cycle/` throw from their own
  `parse` hook after fifty dispatches. Keying on identity again fails three of
  the five tests in milliseconds and does not hang. A second check, run after
  the load for a `subcommandLoaded` hook that hands back an ancestor, was
  written and deleted: the next dispatch refuses that ancestor anyway, with the
  same message.

### `--help` is trimmed from the innermost command argv named

- **Not by counting the commands argv named.** SIG-340. `asked()` kept as many
  contexts from the root end as there were `ParsedCommand` entries, which
  assumed every implied default sits inside every named command. A typed
  subcommand of an adopted default breaks that: with `serve` the default and
  `status` its child, `mycli status` ends in `[status, serve, root]` having named
  one command, so `mycli status --help` kept `[serve, root]` and printed
  `serve`'s screen while `mycli status` ran `status`. Now the chain starts at the
  first context that some `ParsedCommand` holds, and is the root alone when argv
  named none. A default _inside_ the named command (`build` dispatching `all`) is
  still dropped and a default _outside_ it (`serve` above) is kept, because it is
  the path to what was named -- the usage line reads `mycli serve status`, which
  is also typeable. The rule in `src/help/AGENTS.md` ("`--help` with no command
  named describes the program") is unchanged; only its implementation was wrong.
  Pinned under `help` in `test/parser/default-command.test.ts`.
- **`mycli help status` is not changed by this, and still refuses.** `resolve()`
  walks the `help` command's path from the root only, so a subcommand reachable
  through a default is `Unknown command "status"` there even though `mycli
  status` runs it. Whether `help <name>` should resolve through a default is a
  product decision that was left open rather than taken inside a bug fix.
- **`mycli status help` is not a form, and prints what `mycli nope help` does.**
  SIG-419. `help` is a command of the root, matched on pass 0, before a default
  is dispatched -- so `status`, a subcommand of the default `serve`, is not yet a
  command of anything and is a stray word ahead of `help`. The command form reads
  the path _after_ itself (`path()` in `src/parser/help.ts`: `mycli nope help
  build` is about `build`, not `nope`), so the stray word is ignored and the root
  screen prints, exactly as it does for `mycli bogus help`. The ticket asked
  whether the trailing `help` should describe the subcommand typed before it,
  the way `--help` now does, and the answer is no, because there is no trailing
  form to extend: `help` is looked up in the _innermost_ context, so `mycli
  build help` and `mycli serve status help` are `Unexpected argument "help"` with
  or without a default -- for a command that takes no argument and declares no
  `help` of its own, since a `[dir]` takes the word and a `help` child is run --
  and making `status help` describe `status` would be the
  one spelling in the program where a word before `help` names what it is about.
  The cost is that `status help` is not always a stray word: where `status` has
  a `help` child of its own or a positional, `mycli serve status help` runs that
  command or binds `'help'`, and `mycli status help` prints the root screen
  instead, because the root's `help` matched first and the default was not yet
  dispatched. That is the pass ordering again, and is recorded rather than fixed.
  The questions that do get an answer are `mycli status --help` (SIG-340, above),
  and `mycli help serve status`, which names the default in the path and
  describes `status` with `serve` above it. The other fix on offer was the pass
  ordering -- dispatching the default before the root's `help` matches -- and it
  is refused here: it is parser semantics for every app and it is the pass
  ordering behind the known bug about a default command's options, which is not
  a thing to change from inside a question about one screen. Pinned under `help
  as a command, after a subcommand of a default` in
  `test/parser/default-command.test.ts`; if the pass ordering ever moves, those
  tests are the ones to revisit first.

- **`--version` lets a missing required value through, exactly as `--help`
  does (SIG-1107).** `asked()` in `src/parser/parse.ts` is the one predicate both
  missing-value checks read, and it said `state.help` or a parser-added
  `needsNoValues` command and not `state.version` -- so `deploy --version` was
  `Missing required arguments: <service>`, `db migrate --version` named `--to`,
  and a single-command app with a required positional (`mytool <file>`) could not
  print its version at all,
  while the help screen lists `--version` under "Global options" on every
  command. A version is the same kind of answer as help: it is out of the schema
  and no work is being asked for, so there is nothing for a missing value to be
  missing from. It was an omission rather than a decision: nothing recorded
  `--version` as validated, and the `needsNoValues` entry in
  `src/completion/AGENTS.md` says the predicate exists so the two checks are one
  rule. `state.version` is the signal and not `detectVersion()`, because it is
  set only when help was not asked for -- `--help --version` is still help, and
  `state.version` stays unset there, which is unchanged. Only the **missing**
  checks read it, so an invalid value still throws beside `--version` (`--port
  eight --version` fails on the way in, before any question was asked), which is
  the rule `asked()`'s docblock already records for help. Pinned under `--version
  was checked for required values and --help was not` in
  `test/parser/regressions.test.ts`, with the three shapes of the ticket, the
  refusal when `--version` is absent, the invalid value, and help winning.

### A token split at its `=` is handed on whole

- **`initArgv()` splits at the first `=` before the schema is known, so whatever
  reads a token as something other than an option name reads `orig`.** SIG-339.
  The split is right for `--name=value` and wrong for everyone else, and three
  readers had been given the whole token back one at a time -- the terminator, a
  declared option's value, an undeclared option's value. Two had not. A short
  option's attached value is the text after its letter, so `-Dfoo=bar` is
  `define: 'foo=bar'` and `-vDa=b=c` is `'a=b=c'`, where reading only the letters
  of `-Dfoo` made it `'foo'` and dropped `=bar` silently; `--define foo=bar` always
  said `'foo=bar'`, so the two spellings now agree. And a positional is the token
  as typed, so `-Dfoo=bar` landing on `<def>` is `'-Dfoo=bar'` rather than `-Dfoo`
  plus a stray `bar` in `_`, a variadic takes one value per token, and
  `Unexpected argument` names what was typed. A group deferred part way carries
  the rest of its own spelling, so a later pass or a positional slot still has it.
  `whole()` is how every walk hands a token on, a value included;
  `expandGroup()` reads `orig` itself, because what it needs is the text after
  one letter rather than the token. This is "An attached value is taken exactly
  as typed" applied to the two places it had not reached, and nothing about which
  token is a value moved. Coercion writes into a copy, so `state.$` keeps the
  strings argv held and a `transform`'s returned array is not written into.
  Quotes straight after an option's name are still stripped by the first split
  (`-D"foo"` is `foo`), and quotes after more of a group are part of the value
  (`-Dfoo"bar"` is `foo"bar"`). That asymmetry is recorded in `docs/parser.md`
  and was left alone here.
- **A command name is matched on the token as typed too** (SIG-1461), and so is
  what `help` is handed. Only a command whose name starts with a dash could be
  matched on the first half: `-Dfoo=bar` ran `-Dfoo`, a `:` path was walked
  from the half, and `help -xy=z` asked about `-xy z`. `whole()` lives in
  `whole.ts` so that `help.ts`, which `parse.ts` imports, reads it from there.
- **A walk builds a new list and never splices `state.$`.** A splice shifts
  everything after it, and a walk spliced once per consumed value, once per
  gobbled positional and once per short option group, so it was quadratic in
  argv: 100,000 tokens of `<files...>` took 2.1 to 2.4 s on `main`, and 100,000
  of `-ab` about 2 s. `parseArgv()` reads each pass's entries as the pass found
  them and writes what resolves to a new list. A consumed value is taken and
  never written, which is also what stops a value that spells a command name
  from matching the command. A group's entries wait in a queue ahead of the rest
  of argv. `refill()` puts the list back in place, in a `finally`, so a walk that
  throws leaves what it resolved, the entry it was reading, and what it had not
  reached, with no consumed value left behind as a stray entry.
  `parseUnknownOptions()` does the same, and the variadic gobble in
  `processArgs()` compacts in the loop that collects. `validateOptions()` builds
  a `Set` of the typed options once rather than walking `state.$` per declared
  option. The visible difference is mid-walk. An option's `transform` is the one
  piece of app code that runs during a pass and is handed the state. It sees the
  pass's starting entries, not the resolved ones. Each option that has taken a
  value has already pushed it onto its own entry's `inputs`, and the consumed
  token is still listed after it, so every value taken so far appears twice. With
  a `transform` on `--a`, argv `--x 1 --a 2 pos` shows it `Unknown --x 1`,
  `Unknown 1`, `Unknown --a 2`, `Unknown 2`, `Unknown pos`, where `main` showed
  `Option --x 1`, `Unknown --a 2`, `Unknown pos`. Pinned by counting `state.$.splice` calls
  in `consuming tokens was quadratic in argv`, which asserts none, because a
  timing would be a flake on a loaded machine.
- **No spread as long as argv.** SIG-416. `state._.push(...inputs)` put every
  gobbled positional, and every value after `--`, on the call stack as an
  argument, and a main thread throws `RangeError: Maximum call stack size
  exceeded` past about 124,000 of them -- a glob of 200,000 files handed to
  `<files...>` failed through `main()`. `queue.unshift(...expanded)` did the same
  for one short option group 200,000 letters long. Anything as long as argv, or as
  one of its tokens, is appended with `append()` in `parse.ts`; a spread whose
  length the schema decides -- a token's `inputs`, a `:` path's commands, an
  `exports` map's conditions, a command's declared arguments -- is left alone. The
  group's queue is also read from an index rather than shifted, because a `shift()`
  moves everything behind it: 100,000 letters took 1.25 s and 200,000 took 5 s,
  where both are under 100 ms now. The guard is two halves, and neither is a
  size run past the stack of the worker the suite happens to run in (SIG-760,
  SIG-769, SIG-770). There were a million values twice, a 300,000-letter group
  timed, and one counted spread, and the first three depended on a machine: a
  vitest worker's stack is four times a main thread's and spreads about 494,000
  arguments, so a test at 200,000 passed against the code that failed an app, and
  a million that does throw took 6.7 s on a CI runner that is 16 times what a
  laptop took (the terminator one 1.6 s, 18 times), which is 1.5x under the 10 s
  limit. The `shift()` one was sized by what it guards and still timed: 200,000
  letters took 4 s to 9.5 s with `shift()` put back and 300,000 took 15 s to
  37 s, against about 110 ms for the fixed parser, so a runner 40 times slower
  had 2x to spare while one twice as fast as a laptop would pass the defect.

  **The counts** are the four tests in `200,000 argv values threw RangeError`,
  at 20,000 values or letters, which a stack takes whole. `observeArrays()` in
  that describe wraps `push`, `unshift`, `splice`, `concat` and `Array.of`,
  takes the longest argument list any of them was called with as `widest`, and
  wraps `shift`, `unshift`, `splice`, `slice` and `concat` too, summing the
  entries each carried from one place to another as `moved`. It restores
  `Array.prototype` in a `finally`, and it is the one helper -- a second spelling
  of it is how two tests come to count different things. The variadic argument,
  the values after `--` and the group's expansion each assert `widest` under 100
  and over zero (a wrapper that saw nothing also gives zero): the fixed parser's
  widest call is 1 and a spread's is 20,000, so `push(...inputs)` and
  `unshift(...expanded)` both fail on the count and not on a stack. The group
  also asserts `moved` under its own length. Measured on the fixed parser it is
  **0** for a group of 10,000, 20,000 and 40,000 letters, where `shift()` and
  `splice(0, 1)` on the queue make it 199,990,000 at 20,000 -- half of n squared,
  and a `slice(1)` per entry the same -- so the bound has 10,000x of headroom
  one way and its baseline is zero the other. It is a bound rather than a ratio
  between two sizes because a ratio of zero over zero says nothing. The values
  after `--` move **n** (one `slice()` of the rest of argv), which is why that
  test does not assert it. What the counts do not see is a spread into any
  callee `widest` does not wrap -- `fn.apply(null, inputs)`, a spread into a
  function the app wrote -- and a quadratic walk through any operation `moved`
  does not count (a `filter()` per entry, or `const [head, ...rest] = queue`).

  **The backstop** sees the first of those, by overflowing a real stack, in
  `argv-stack.test.ts` in `packages/cli/test/` (SIG-769). It runs `main()` from
  the built package inside a `node:worker_threads` `Worker` started with
  `resourceLimits: { stackSizeMb: 0.5 }`, once with a variadic argument and once
  with values after `--`, over 80,000 values each, and once with one short option
  group of 71,910 letters (SIG-773), and asks for the exact result.
  It is in the package whose tests need a build because a worker cannot load the
  parser's TypeScript source: Node strips types and does not rewrite the `.js`
  specifiers. The point of it is that the overflow point is a setting of the
  thread and not of the machine, so it can be put where a few tens of thousands
  of values cross it. Measured on node 24 with a bare `[].push(...values)`, the
  smallest argument count that overflows inside such a worker is **35,955** at
  0.5 MB, **101,473** at 1 MB, **232,572** at 2 MB and **494,710** at 4 MB, which
  is the figure a vitest worker spreads, so it scales with the limit rather than
  being a separate cap on arguments. A main thread's is about 124,000. 80,000 is
  2.2x the 0.5 MB figure, and the worker runs the bare spread itself and asserts
  it overflowed, so a node whose limit moved fails the premise instead of
  passing a test that no longer overflows anything. The V8 limit is the setting
  -- Node makes the thread's stack 4 MB whatever it says -- which is why a small
  value is expected to be the same on Windows; that was not run locally and is
  what the three Windows jobs are for. It costs 35 to 52 ms for the two tests
  together on a laptop, worker start included (six runs), so even 40 times that
  is under 3 s.

  Sabotaged against the built package, each restored byte-exact: a
  `Math.max.apply(null, inputs)` on the variadic path fails only the variadic
  backstop with `RangeError: Maximum call stack size exceeded` while every
  counted test passes, which is why it exists; `push(...inputs)` on both
  branches fails both backstops and the two counted tests; on the `--` branch
  alone, only that backstop. The group's expansion has one of its own since
  SIG-773, at about twice the 0.5 MB figure: `queue.unshift(...expanded)` put back
  in place of the two `append()`s fails it with `RangeError: Maximum call stack
  size exceeded`, restored byte-exact. The
  million-value tests are gone, and the backstop does what they did for the two
  paths they covered, and for the group's expansion as well, in a thread that
  makes the overflow cheap. No limit is raised.

  Whether the million-string `values` array made the rest of the file slow was
  measured (SIG-769 asked, because it was built once for the whole describe): the
  other 402 tests took 141 to 158 ms with it and 134 to 158 ms without, four
  runs interleaved, and the five tests after the describe 2 to 4 ms either way,
  so the array was not what made a CI runner slow.

  **The other huge tests were audited by the same rule (SIG-773).** A test is
  converted when its time on a runner 16 times a laptop (SIG-769's ratio) leaves
  under 3x of the 10 s limit, or of the hook's own limit where it is a hook, and
  never by raising the limit. Two things changed. The twelve views of
  `box-children.test.ts` built 200,000 elements per child on a main thread: 8.7 s
  of a 120 s hook on a laptop, so about 140 s on a runner, which is past it. They
  and the four cases of `data-sized.test.ts` -- 5x under its 60 s hook, moved to
  share the one definition -- now run in a child with `--stack-size=200` over
  50,000 entries, which is 2.8 s and about 44 s for the twelve. The stack is in
  `test/components/small-stack.ts` and the reasoning in "The size that fails an
  app does not fail a test" in `src/components/AGENTS.md`. And the 600,000-line paste in `text-area.test.ts`
  is a count of the widest array call over 20,000 lines with `observeArrays()`,
  which moved from `regressions.test.ts` to `test/observe-arrays.ts` so that
  there is one of it, and gives up the real overflow for what the count sees --
  a spread into `Math.max()` or `box()` on the text area's paste path is not
  one of them, and has no backstop there: the million-line version took 10,121 ms of 10,000 on the
  Windows node 22 job (SIG-444), which is a ratio of 41 against a laptop and not
  16, and 600,000 was 2.1x under the limit at that ratio. Not changed, because a
  million items cost 0.03 to 0.17 s and keep at least 3.7x at 16x: `maxOf()` and
  `minOf()` in `extent.test.ts`, the line chart's scale in `chart.test.ts`, a
  column's width in `display.test.ts` and the diff of a million edits in
  `config-yaml`'s `write.test.ts`. Their headroom at 41x is 1.4x to 6.8x, so the
  three heaviest are the first to convert if one of them flakes.
  Audited and left alone because what they cost is not a spread, and listed here
  because three are under the same 3x: the million-character control strings of
  `held-limit.test.ts` (394 ms, 1.6x), the 128,000-bar growth ratio in
  `chart.test.ts` (339 ms, 1.8x) and the 100,000-link chains of
  `deep-chain.test.ts` (263 ms, 2.4x), whose own recursion overflows a worker at
  about 7,900 links. They need their own answer -- a smaller size, or a count --
  and the signals' sizing is that subsystem's to decide.

  **The ones under 3x were converted, round two (SIG-861), at the ratio Windows
  has shown, which is 41 and not 16** -- and it is a count or a smaller size in
  every case, with no limit raised. `held-limit.test.ts` still counts what the
  router examines but over 200,000 characters of a control string and 16 limits
  of an `ESC` run, where a quadratic is still a hundred times the bound and more
  than seven times it. `DEEP` in `deep-chain.test.ts` is 30,000, which is nearly
  four times the 7,900 that overflows a worker, and 6,000 fails nine of its tests.
  The two bar-chart growth ratios are counts of the bars a chart _reads_ out of
  16,000 and 128,000 through a `Proxy` over the array -- 20 at both widths and
  1,000 at both heights. The line chart's scale and a table column's width
  (`display.test.ts`) are cases of `data-sized.test.ts`'s small-stack child
  instead of a million values in a worker, and the million-edit diff of
  `config-yaml`'s `write.test.ts` is the widest `push()` over 20,000, a spy of its
  own that is narrower than `observeArrays()` because that file is outside the
  package's `rootDir`: `tsc` refuses the import (TS6059), and `editsFor()` appends
  with nothing but `push()`. Each was sabotaged: the cut removed from the held read, the resume taken
  out of the held string, `Math.min(...found)` in the line chart's scale,
  `Math.max(heading, ...cells)` in a column, and `push(...editsFor())` in the
  diff, each failing only what it should. The two timeouts on Windows were
  processes and not data: `diff-lines-patch.test.ts` made a repository, and so
  seven `git`s, for every selection it staged, 21 spawns for the
  one test that timed out; it makes one and copies the index file for each
  selection (`GIT_INDEX_FILE`), which costs no process, and reads `rest` only
  where a test asks, so that test is 10. `new-tui.test.ts` made the same
  `sigil new demo --yes` three times -- a node stripping the types off the CLI's
  source, about 0.8 s of CPU, mostly loading modules -- and makes it once, in
  whichever test reaches it first. That makes the `under --yes alone` row
  free. What was not done is a compile cache for
  those children: `NODE_COMPILE_CACHE` in a `tempDir()` took a spawn from about
  1.0 s to 0.7 s on a loaded machine, which is less than the dedupe and turns the
  cache on for a process that reads it, against "Disabling was chosen over
  redirecting" in `src/testing/AGENTS.md`.

  **The `--lang ts` row, the other that timed out, has no spawn now (SIG-873),
  and the reason is not only the cost.** `ts` is the default, so a `--yes --lang ts`
  run writes what `--yes` alone writes: with the flag ignored it still passed --
  measured, by taking the `typeof argv.lang === 'string'` branch out of
  `askLanguage()` and running the old command line, which wrote `src/index.ts` and a
  `tsconfig.json` all the same. So that spawn could not tell the flag from the
  default, so making it cheaper would not have made it right. It asks
  `askLanguage({ lang: 'ts' }, false)` in the worker instead: a flag that is not read
  falls through to the question, and a worker has no terminal to put it on, so it
  rejects with `Cannot prompt`. That
  fails under the same sabotage, which the spawn did not. The flag on a real command line is
  still run, by the `--lang js` row (the default is `ts`, so `js` is the value
  that proves the flag reached the scaffold) and by the second run of every
  `the hint for ... ts`, which has no `--yes` and fails as `Cannot prompt` without it -- each fails
  under that sabotage too. Spawns of `sigil new` counted by a `NODE_OPTIONS`
  preload that logs each: the three rows were 3 and are 2, and the whole file was
  113 and is 112. The compile cache is
  still not taken, and the entry above stands: the answer was one spawn fewer rather
  than a cheaper one, so there is nothing to reconcile with "Disabling was chosen
  over redirecting". The flag's `choices` are still checked only by the spawns
  above. `parse()` is not exported, but `main()` parses it in a worker and rejects
  `--lang py` with a `UsageError` before writing anything, so that is available if
  the `--lang py` row ever needs the same treatment; it was not taken here.

### An environment variable on a negated flag is read through the negation

- **`NO_COLOR=1` on `'--no-color': { env: 'NO_COLOR' }` is `color: false`.**
  SIG-390. The variable is spelled the way the flag is, so it is read through
  the negation the way argv's value is: `--no-color=1` is `color: false` and
  `--no-color=0` is `color: true`, and so are `NO_COLOR=1` and `NO_COLOR=0`. `processOptions()` used
  to hand the variable to `applyFallback()` like any other, which coerced it as a
  `bool` and wrote it to the destination as it stood -- so `NO_COLOR=1` turned
  color **on**, and `NO_COLOR=0` turned it off. The tests that pinned that
  reading said `NO_CHEESE: 'false'` gives `cheese: false`, which is the defect
  written down as a rule; they say `'true'` now and still expect `false`.
  `applyFallback()` takes a `negated` flag and inverts after coercion, so
  everything else about the fallback is unchanged: an empty variable is still
  unset and falls through to `default`, a value `bool` rejects still throws
  `Invalid boolean`, a destination argv already filled is still left alone and
  its variable is never coerced, and a `multiple` flag wraps the inverted value.
- **This is a behavior change for apps, and it is one direction only.** An app
  that declared `env` on a negated flag and documented the variable's literal
  reading -- `NO_COLOR=false` to turn color off -- now gets the opposite. No such
  declaration exists in this repository: sigil's own `NO_COLOR` handling is the
  color level in `src/ansi/`, which never went through the parser.
- **The variable inverts exactly when argv would invert the same value, and
  one function says when.** `readsInverted()` in `parse.ts` is asked by argv with
  the token as typed and by the environment with the option's `label`, which is
  its first long spelling, or its short spelling when it has no long one
  (`init-option.ts`). That is neither the first word of the format nor the
  spelling help leads with: help lists short spellings first and drops the
  positive `--name` of a negated flag, so `'-C, --color': { negate: true }` leads
  with `-C` in help while its label is `--color`, and `'-c'` with an `alias` of
  `--no-color` has the alias as its label. It is `isNegated()` behind
  two conditions that were already argv's branch structure: only a flag inverts,
  and a counter given a value is set to it. The first version of the fix asked
  `opt.negate === true && opt.type === 'bool'` instead, a parallel condition that
  review round 1 broke three ways, each with argv disagreeing:
  `'--color <on>': { negate: true, type: 'bool' }` takes a value, so argv reads
  `--color=1` literally; `'--no-color [when]': { negate: true, type:
  'bool' }` is valued by its format and lands on `noColor` (it was written with a `hint`
  alone until SIG-1154 refused that); and
  `'--color': { negate: true }` registers only `--color`, which `isNegated()`
  reads as the positive spelling. All three now read their variable literally,
  and each test asserts the variable against argv. Bare `color: { negate: true }`
  still inverts, because the key registers `--no-color` as its only long
  spelling. A declaration listing both a positive and a negated long spelling is
  decided by whichever long spelling comes first: `'--color, --no-color'` has
  the label `--color`, so it reads its variable literally while `--no-color` on
  argv still turns it off, and `'--no-color, --color'` inverts.
- **Only the variable is inverted, and only the inversion is shared.** A
  `default` on the flag is already a value for the destination -- a lone negated
  flag's implied one is `true` -- so it is written as it stands, and
  `default: false` on `--no-cheese` is still `cheese: false`. A negated counter
  reads its variable literally, because a counter given a value is set to it,
  which is what argv does with `--no-quiet=2`. `negate: false` is not a negation:
  the `no-` is part of the name, so `NO_COLOR=1` there is `noColor: true`. And
  `transform` still runs on argv and `input` values only, never on a fallback, so
  `transform: (v) => !v` on the flag makes `NO_COLOR=1` `color: false` while
  `--no-color=1` is `true`. Making the environment run `transform` is a separate
  rule about every fallback and was not taken here.
- **Beside a valued twin, the flag still writes and the flag still validates.**
  `'--cheese [type]'` plus `'--no-cheese': { env: 'NO_CHEESE' }` is one
  destination, the valued twin's variables are read first, and `NO_CHEESE=1` is
  `cheese: false`. `NO_CHEESE=0` is `cheese: true`, which is what `--no-cheese=0`
  has always produced there. Either way the value was produced by the flag, so
  "a value is validated by whoever wrote it" puts it under the flag's `choices`
  and not the twin's: `choices: ['brie']` on `--cheese` does not reject the
  `true`, the same as it does not reject `--no-cheese=0`.
- **Inference needed nothing.** `src/infer.ts` types a `bool` flag's value as
  `boolean` and says nothing about `env`, and the variable still produces a
  `boolean` -- only which one changed -- so no type moved. Pinned in `test/parser/options.test.ts` under
  `environment on a negated flag`.

### A command module that fails to load keeps what it failed with

- **The rethrow carries the original as its `cause`.** SIG-343.
  `loadCommand()` turns a failed `import()` or a rejected `load` into
  `Failed to load command module (…): <message>`, and `readPackage()` does the
  same for a `package.json` that is not JSON. Those used to be a new `Error`
  with nothing attached, so the only stack left pointed at `load-command.ts`. A
  module that threw while it was being evaluated could not be found, even with
  `errorHandler: false` or `DEBUG=sigil:error`, because nothing kept the stack
  that named its line. The message is unchanged: a reader is still shown one
  line, and a caller who wants the module's own error reads `err.cause`.
- **The message is `errorMessage()`'s, because a loader can reject with
  anything.** `(<Error>e).message` printed `undefined` for a rejected string,
  and the inline `e instanceof Error ? e.message : String(e)` throws inside its
  own `catch` for an object with no prototype, since
  `String(Object.create(null))` is a `TypeError`. `errorMessage()` was the error
  handler's private answer to the same question and is now the only one.
- **It is defined in `src/util/error-message.ts` and published from the root
  entry alone (SIG-1232; `@ttylabs/sigil/error-handler` carried it too).** The signals graph reports an
  effect that threw and may not import the error handler, so the function sits
  in a leaf module with no imports and the root re-exports it. The
  components, the i18n loader and the update check import the leaf for the same
  reason, and the registry's `BARRELLED` map sends an ejected copy to
  `@ttylabs/sigil`. The size figures are in the measurement below.
- **Every site that shows or logs whatever an app's own code threw asks it.**
  The command loader, `readPackage()`, the signals graph's default report,
  `autocomplete()` (twice), the palette's slot check, `tree()` (twice),
  `TreeListView()`, the toolchain's `discover.ts`, the i18n catalog loader's debug
  line, the update check's three debug lines and `main()`'s own, the YAML store's
  `toJSON` refusal, two demos, and `render()`'s aggregate when a teardown and
  `onError` both threw after a failed mount (SIG-427: SIG-348 added it while this change
  was in review, so the sweep missed it), and `page()`'s rejection when a handler
  threw something that is not an `Error` (SIG-428). The i18n and update-check sites were the same
  defect in a sharper form: `String(err)` and `(err as Error).message` throw
  inside their own `catch` for an object with no prototype, or for `null`, so a
  locale loader that rejected with one failed `main()` with `Cannot convert
  object to primitive value`, and an update notice whose `message` callback threw
  `null` failed a command that had succeeded. Both are things recorded as never
  able to fail a run.
- **About twenty `(e as Error).message` casts remain, on purpose.** Each catches
  something that only ever throws a real `Error`: `transformValue()` in the date,
  calendar and number prompts and in the config schema, `new RegExp()` in the
  pager, `parseMask()` in the masked prompt, `fs` and `zlib` reads, `JSON.parse`,
  the JSONC reader, the `yaml` and `@xmldom/xmldom` parsers, `spawn` in the
  editor, and the toolchain's own build steps. Folding them would change no
  answer. A new catch that can see a value an app threw, whether from a loader,
  a hook, a callback or a `toJSON`, asks `errorMessage()`.
- **What reads differently, all at the edges.** An `Error` with an empty message
  shows its `name` rather than nothing; an empty string, `null` or `undefined`
  shows `Unknown error`; a plain object with a `message` shows that message
  rather than `[object Object]`, and so does an instance of a class with its own
  `toString`; and an `Error` from another realm (`vm`, a worker) shows its
  message rather than `TypeError: <message>`, because `instanceof Error` is false
  across realms. Pinned in `a command module that failed to load lost its
  original error` in `test/parser/regressions.test.ts`, by a null-prototype
  rejection in the autocomplete, tree-list-view, i18n and YAML store tests, and
  by `null` and `undefined` throws in `test/updates-auto.test.ts`.
- **What it cost, measured as of this change.** The leaf is a 296 B chunk.
  `signals.mjs` went from 6,777 B over two modules to 7,088 B over three, and
  the root entry from 13,037 B over eight to 13,276 B over nine, which is the same code
  split into one more chunk plus the extra export. `config.mjs` reaches the leaf
  through `i18n`, so it was 39,911 B over eleven modules, and 41,258 B over
  twelve once merged with SIG-366's `timer` chunk; `dist.test.ts` pins the
  count.

### `importModule`: one call's way of importing what the app declared

SIG-431. `main()` imported every module an app declared with node's own
`import()`, so `runCommand()` could not load a command whose module imports a
`.tsx` or `.jsx` component: node strips types and does not compile JSX. The fix
the user settled on is an option the test passes, `(url) => import(url)`, which
written in a vitest file is vite's import. What it took on this side:

- **It is an `AppOptions` key, not a setting and not a `ParseOptions` key.**
  `settings` is what a build bakes into the schema (see "Settings on the
  schema"), and how a test's runner imports modules is not a fact about the app.
  `argv` and `locale` are the precedent: things the caller of one `main()` knows.
  `runCommand()` takes `main()`'s options unchanged, so it has the option with
  no code of its own. `parse()` was left without one, because no caller needs
  it: a bare `parse()` inside a `main()` reads that call's importer, and one
  outside any `main()` uses node's.
- **It is read through async context, by one function.** A module the app
  declared is imported in two places: `fetchModule()` in `load-command.ts`, for
  a command's `path`, a routed directory's modules and a directory's `index`,
  and `registerCommandPackage()` in `init-command.ts`, for a package a
  declaration points at, which is imported while the schema is built. Those are
  reached from the parse, from help, from the `:` topic walk, from completion and
  from `initCommand()` itself, which is public and called by hooks. A parameter
  would have to run down each chain, and the one it missed would quietly use
  node's import, which is exactly the failure being fixed. So both sites call
  `importModule()` in `command/import-module.ts`, and `main()` runs its body in an
  `AsyncLocalStorage` slot that the option fills. `node:async_hooks` is loaded by
  node at bootstrap (checked with `process.moduleLoadList`), so importing it from
  the root entry costs nothing at load.
- **Each `main()` opens a fresh slot.** Two calls at once each read their own,
  and a nested `main()` that was not given an importer uses node's rather than
  inheriting the outer call's, which is the rule `settings` follows. Sabotaged:
  reusing an enclosing slot fails the nested-call test.
- **It is handed the `file:` URL**, which is what node's `import()` needs on
  Windows, where a path starts with a drive letter the ESM loader reads as a
  scheme. vite takes the URL as it is, measured in the installed-copy repro. What
  it resolves with is read for a `default`, as an imported module is.
- **A value that is not a function is refused through `main()`'s error path**,
  with `Expected importModule to be a function`, so the `beforeError` hooks see
  it like any other bad option. That is why the slot is opened outside the `try`
  and filled inside it.
- **A package's entry is asked for twice**, once to name the command and once
  when argv matches it. That was already so, and node's module cache made it one
  evaluation; vite's cache does the same. The test asserts the set of URLs, and
  pins the first import by a name only the importer's module carries.

- **In a Node single executable the default is `require()`, not `import()`
  (SIG-998).** On Node 25.9 and later an `import()` of a file on disk from the
  embedded main script fails with `ERR_UNKNOWN_BUILTIN_MODULE`, and what loads one is
  `createRequire(process.execPath)(file)` (measured in SIG-995, for ESM, CommonJS and
  `.ts`, with the module's own imports and `node_modules`). The question is
  `process.getBuiltinModule?.('node:sea')?.isSea()`, asked on every call: it is safe
  everywhere (a Bun binary has no `node:sea`, and gets `import()` as before), loads
  nothing it does not need, and the modules it then reaches for come through the same
  `getBuiltinModule()`, so the file keeps its one import.
  **The branch is a chunk of its own, `require-module.ts`,** imported only when the answer
  is yes: the root entry's graph has a ceiling in `test/dist.test.ts` and the default
  import is on every app's path, so what a Node single executable needs is not paid for by
  the rest -- keeping it in this file put the entry over 30 KiB, and as a chunk it adds
  about 180 B (the entry measured 30,689 B of its 30,720 B ceiling as of this change, which
  is little room: the next addition to it should argue for a raise rather than squeeze).
  A bundled app inlines the chunk, a single executable's only way to have one. Both importers above go
  through `importModule()`, so a routed directory and a command package get the
  branch as well as an extension -- which a built app seldom reaches, since its routes
  are bundled, and an unbundled one packaged into a binary does. **A caller's importer
  still wins**: the slot is read first. The result is shaped like `import()`'s: a
  `require()` of ESM is already a namespace and is returned as it is, and one of
  CommonJS is wrapped as `{ ...exports, default: exports }`, because every reader here
  reads `default`. The one thing `require()` cannot load is a module with a top-level
  `await` (`ERR_REQUIRE_ASYNC_MODULE`), and it is a `CLIError` naming the file and
  saying a packaged binary cannot load a module that has one, with the original as its
  `cause` (Node's own message, which advises flags a packaged binary's user cannot pass,
  is left there rather than in the text) -- it is the **module's** limit and not a crash of
  the framework's. An extension's `loadSchema()` wraps it as
  `The "x" extension could not be loaded`, which is how it reaches a person. A routed
  module's `loadCommand()` lets **that one error** through unwrapped (SIG-1037), so a routed
  module with a top-level `await` prints the report -- the file and the reason, one line,
  no stack -- and not the generic crash line. It was wrapped like any failed import
  (`Failed to load command module`), a crash, with the reason only under
  `DEBUG=sigil:error`. **Only that error, and identified by a brand rather than by what
  it says or its `code`:** `requireModule()` adds the error it raises to a `WeakSet` in
  `import-module.ts` (`markAsyncModuleError()`), and `loadCommand()` asks
  `isAsyncModuleError()`. Not every `CLIError`: a module that throws one while it evaluates
  is a crash in that module and is still wrapped, which is the thing the ticket said must
  not change. A message is prose and a `code` is a string a module can write, so neither
  could tell a module's own `CLIError` from this one; a set only `requireModule()` reaches
  can. What decides to add to it is Node's own `ERR_REQUIRE_ASYNC_MODULE` on what `require()`
  threw, a string a module could also write onto a plain `Error` of its own, which would then read
  as this report with its own error as the `cause`: deliberate forgery of a Node code, and
  not what the brand is for. A `CLIError` carrying the code is **not** taken for Node's (the
  chunk refuses it), so the module's own report stays a crash; and membership in the set is
  asked before `isCLIError()`, which reads a property of an app's object. It lives in
  `import-module.ts` and not in the chunk because the loader asks on every app's path, which
  cost the root entry 281 B (31,000 to 31,281 B as of this change, measured after SIG-1009 had
  raised the ceiling in `test/dist.test.ts` to 32 KiB, which it stays under).
  The `path` branch of `fetchModule()` is the only one that asks: a `load` loader's
  failure is an extension's own business (above) or a bundled chunk's. An app's own routes
  are bundled by `sigil build`, where this branch is never reached, so it is a routed
  module of an extension found when the app ran, or an unbundled app packaged into a
  binary, that reaches it. Covered by `should tell a routed module with a top-level await as a
  report, not as a crash (SIG-1037)` and `should still wrap a CLIError a routed module threw
  while it evaluated, whatever it says` in
  `test/parser/import-module.test.ts`; sabotaged both ways -- answering `isCLIError()` alone
  fails the second, answering `false` fails the first. The SIG-998 branch is covered by
  "importModule in a single
  executable" in `test/parser/import-module.test.ts`, which stands in for `isSea()`
  only (the loading is node's own), and in a **built** single executable by
  `packages/cli/test/extension-bundled.test.ts`; sabotaged by making the default
  `import()` again, which fails the unit cases and both Node-binary cases.

Covered by `test/parser/import-module.test.ts`; each import site and the fresh
slot were sabotaged once and each failed it. The end-to-end proof is
`new-tui.test.ts` in `@ttylabs/cli`, which runs the scaffold's own test against an
installed copy of this package.

### An option map is read by one function, and an array is not one

- **`optionDeclarations()` in `option/option-map.ts` is the one reading of
  `{ '--flag': … }`.** SIG-341. A command's `options` and a help section's had
  each written it out, and the copies had drifted: the section's took a string
  description and refused a thunk, although `HelpSection.options` is the same
  `OptionDeclarations` type, so a section threw `Expected help section "Extra"
  option to be an object` over a declaration a schema accepts. The caller passes
  what the map belongs to (`''`, or `help section "Title" `) so each keeps its
  own error text byte for byte. It is a generator so that each entry is checked
  as the caller reaches it, which keeps which error wins in a map with two bad
  entries what it was.
- **An array of options is refused.** `Object.entries()` yields an array's
  indices, so `options: ['--foo <x>']` declared an option named `0` described as
  `--foo <x>`, and the parse went on with `argv` holding `{ 0: false }`. No
  array form of `options` was ever documented, tested or used by a demo or
  example (checked before refusing it), and `args` and `commands` already refuse
  a container of the wrong shape. It is the same `Expected options to be an
  object` a number gets. Pinned in `test/parser/regressions.test.ts` under `an
  array of options declared an option named 0`, on a schema, a command and a
  help section.
- **The three free flags share `addFreeFlag()`, and nothing about them changed.**
  `--help`, `--version` and `--quiet` were the same eighteen lines with a
  different name, letter and description. They did not differ in how they ask:
  all three asked `find()` **and** `has()` for the long form and `find()` alone
  for the short one, which is the recorded asymmetry under "And the asymmetry a
  merely-_named_ `format` has is `registerQuiet()`'s own" above -- so the helper
  asks the same, for all three. Its `desc` is a function, so `__` renders only
  for a flag that is added, which is when it rendered before. `registerFormats()`
  has the same shape and is left alone: it adds two options that depend on each
  other and refuses a command that left room for neither.
- **`env` is read by `envNames()` in `src/util/env-names.ts`**, for an option and
  an argument alike, taking the one word of the error that differed. A config
  setting's `env` is the same shape read under a different contract, and is
  deliberately not folded in: `readSchema()` in `src/config/schema.ts` **refuses**
  an empty or non-string entry where an option or an argument skips it, and the
  list it reads is an array rather than a set. Merging them would change one of
  the two, so the config one is `settingEnvNames()`, private to that module,
  and only the parser's two readers share a definition.

### Sharing options between commands

- **Nothing declares what a command inherits, because nothing has to.** Options
  resolve across the whole context chain, so a child sees its parent's; the tree
  the parser walks is the only place that relationship lives. Help reads the same
  chain -- the described command, then each ancestor outward, with what is left
  under `Global options` -- so there is no second mechanism to keep in agreement.
  An earlier `inherits` property was added so that _inference_ could reach a
  parent, and removed again: it was a claim about the schema that the schema
  already made, it needed a runtime check of its own to stay honest, and it bought
  types that spreading a group into the command's own options also buys.
- **`options()` is the identity function.** It exists for the types: a `const`
  type parameter keeps `type: 'int'` from widening to `string`, so a group is
  still worth inferring from wherever it is used.

### `@ttylabs/sigil/coerce`: the parser's coercion, published on its own

SIG-201. `transformValue()` is what the parser turns a string into a typed value
with, and it had no published home, which is why `date()`, `number()` and the
command palette could not be ejected: `sigil add` rewrites a component's relative
imports to published subpaths and `../util/transform.js` had none. Three
components were copyable for want of one export. The three components' own
entries (`src/components/AGENTS.md`) used to say it was refused for being a new
public surface taken inside a prompt ticket; this is the ticket that takes it, on
purpose.

- **A new subpath, `@ttylabs/sigil/coerce`, and not a name on an existing one.**
  Not the root: the root has a ceiling in `dist.test.ts` and this is parser
  weight, which is what a command that only answers `--version` should not load.
  Not `/components` either: the parser coerces with it, and a subpath named for its
  consumers would have the parser importing from a UI barrel. Measured as of this
  entry: `coerce.mjs` is a 75 B entry over the existing shared `transform` chunk,
  7,529 B over four modules once its imports are counted; the root entry's static
  graph is the same seven modules, 12,264 B before and 12,269 B after -- the five
  bytes are rolldown's chunk names moving because there is one more entry, in
  `src` and `help`, and `test/dist.test.ts` pins that `coerce` is not in the root
  graph. `components.mjs` went from 279,079 B over 30 modules to 279,211 B over 31:
  the extra module is the 75 B entry, since the components now import
  `../util/coerce.js`.
- **`transformValue()` and `daysInMonth()`, not the file.** The entry is
  `src/util/coerce.ts`, a re-export of a few names, and not `transform.ts` itself. That
  module also holds `DATA_TYPES`, `OPTION_DATA_TYPES`, `checkValue()` and
  `assertChoices()`, which are the parser's and a config schema's business, and
  publishing the file would make each of them a contract by the act of exporting
  it. What is promised is the **signature of `transformValue(value, type)`**, the
  types it accepts and the **sentences it throws** (`Invalid integer: eight`,
  `Invalid date: "2024-02-30"`): those are the parser's, they are what
  `--port eight` prints, and a prompt that wants the same sentence needs the same
  function. `test/coerce.test.ts` pins the exact export list, so a third name is a
  decision somebody makes.
- **The smaller "coerce a string to a declared type" was considered and refused.**
  A second, narrower function that the parser also called would be a refactor of
  the parser inside a registry ticket, and a function the parser does _not_ call
  would be a second reader of the rule, which is the defect this exists to avoid.
  So there is one function, and the subpath is the face it shows.
- **`daysInMonth()` goes with it.** The date prompt steps a day against the month
  it is in and has to agree with the parser about how long that month is
  (including `Date.UTC`'s reading of years 0-99), so it goes the same way rather
  than being copied into the ejected file.
- **The components import `../util/coerce.js`, and the parser keeps importing
  `transform.js`.** The registry generator maps a source path to a subpath through
  the tsdown entry list, so the path a component writes has to be the entry's.
  `coerce.ts` has no code of its own, so mocking `util/transform.js` in
  `date-parser.test.ts` still replaces the one function both reach.
- **Registry.** `date`, `number` and `palette` are in `ENTRIES`. The generator
  also learned `BARRELLED`: the palette imports a type from `../types.js`, which
  no entry names but the root barrel re-exports whole, so `src/types.ts` maps to
  `@ttylabs/sigil`. `number` additionally needed `layoutField()` and `fieldLayers()`
  in the components barrel (see "A number prompt" in `src/components/AGENTS.md`).
  `test/registry.test.ts` now asks the built bundle for every value name each
  entry imports, which is the check that would have caught the second one.

### `@ttylabs/sigil/suggest`: "did you mean", published so a browser can run it

SIG-268. The website's 404 page suggests the nearest page to an address that
missed, and the rule for that is `nearMiss()`, the one `Unknown command "buidl"`
already uses. The first version of that page carried a 60-line copy of it, which
is the two-definitions-of-one-rule shape the root `AGENTS.md` refuses across
packages as well as inside one.

- **A new subpath, because no existing one can run in a browser.** Measured, not
  assumed: re-exporting `nearMiss()` from `/components`, beside `fuzzyMatch()`,
  made Turbopack panic building the page (`does not support external modules
  (request: node:console)`), and `parser/suggest.ts` itself imports i18n, which
  imports the debug logger, which is Node's. Browser-safety is the argument a new
  subpath for two functions has to make, and `test/dist.test.ts` pins it: the
  entry's whole static graph imports no `node:` module and carries no parser.
  Measured as of this entry, `suggest.mjs` is 685 B over the existing shared
  `fuzzy` chunk.
- **The code moved; nothing was copied.** `limit()`, `distance()`, `SuggestKey`
  and `nearMiss()` are in `src/util/near-miss.ts`, which imports only `fold()`.
  `parser/suggest.ts` imports them and re-exports the three public names, so the
  parser, `nearest()` and `test/parser/suggest.test.ts` are unchanged. The
  measurements behind the floors stay in the comments that moved with them.
- **The abbreviation half stays in the parser.** `nearest()` adds `fuzzyMatch()`
  for an abbreviated command, which an address is not, and publishing it would
  promise the combination as well as its parts. What is promised is
  `nearMiss(typed, candidates, key)` and `distance(a, b)`: their floors, the tie
  rule and case folding.

### `main()` guards its output streams and writes its own output whole (SIG-538)

`mycli list | head -1` ended in Node's `EPIPE` dump for every app built with
sigil, and `mycli --help > file` exited 0 over a cut-off file (SIG-542). SIG-537
and SIG-539 fixed both for the toolchain, in `packages/cli`, which is the one
app that had somebody looking. Chris decided on 2026-11-24 that both are
`main()`'s, for every app, by default.

- **One listener per stream, attached before anything else, and it rethrows.**
  `runMain()` calls `guardOutput()` first -- before the schema is read, before
  the catalog loads, before the parse -- so `--help | head -1` is covered, and
  that is the whole reason it is not a `beforeParse` hook the way the toolchain
  had it. The listener returns when `isStreamGone()` says the reader left and
  **throws anything else**, which is the uncaught exception it was before the
  guard: `ENOSPC` and `EFBIG` still fail. The terminal's listener swallows
  everything and is the wrong one to copy; `terminal/AGENTS.md` records the bug
  the first version of this had.
- **The exit code is the command's own.** Later writes land nowhere, nothing is
  printed, and the code is whatever the command returned -- `0` for a listing,
  `3` for a command that set `3`, never a shell's `141`. A command that quit
  early would have to decide what "early" means for one that is half way through
  writing files, and the terminal made the same call for the same reason.
- **Nested `main()` calls do not stack, and nor do two copies of the runtime.**
  Dedupe is by asking the stream, not by a set in the module: the listener
  carries a `Symbol.for` mark, so a built app's copy of `main()` and the
  `@ttylabs/sigil/output` the app imported agree that a stream is guarded, and a
  listener something took off is replaced on the next call rather than
  remembered as present. A module-level `WeakSet` was the toolchain's version and
  is right for one copy and wrong for two. It is never taken off, because the
  `EPIPE` for the last write arrives after `main()` has resolved.
- **What it costs, said plainly.** A program that attached its own `error`
  listener to stdout to handle `ENOSPC` now sees ours rethrow as well, because
  both run. And a live region's terminal swallows every error from the stream it
  draws on, which covered `ENOSPC` on a redirected stdout as a side effect; now
  it crashes, which is the right answer for a file that stopped taking bytes and
  a change for a full-screen app run with stdout sent to one. **`EIO` is not part of that cost** (decided by Chris, 2026-11-24). A write to a
  terminal that hung up -- an ssh drop, a closed window -- fails `EIO`, which is
  not in the gone set, and the guard threw it where the terminal's listener used to
  swallow it. Measured on a real pty rather than read: before the change a command
  that was only printing died with `Error: write EIO` and exit 1, and so did the
  same app with no guard at all (what `main` had before this entry, on the
  unhandled `error` event); after it the app finishes and exits 0. So **`EIO` is
  the reader leaving only for a TTY**: `isStreamGone(err, stream)` takes the stream
  and asks `stream.isTTY`, and `EIO` is still not in the general set. On a regular
  file it is the disk failing, and swallowing it exits 0 over a cut-off file, which
  is the bug this entry exists to close; a pipe's reader leaving is `EPIPE`, so
  `EIO` there is not that either. It is asked per stream rather than per process,
  because stdout can be a terminal while stderr is a file, and the terminal passes
  the stream it wrote to, so its listener and `main()`'s agree. The pty
  measurement is kept as `packages/cli/test/hung-up-terminal.test.ts`, which
  runs `fixtures/hang-up.mjs` under `bun` -- `Bun.spawn({ terminal })` is the pty,
  and it replaced a Python `os.openpty()` harness in SIG-858, because the
  repository holds no Python -- and is skipped on Windows and wherever there is no
  `bun`. On CI it fails instead of skipping when `bun` is missing (`mustRun`, from
  `bunPty()` in `packages/sigil/test/bun-pty.ts`, which `completion.test.ts`'s
  real-bash half shares), and
  `test.yml` and `publish.yml` both install one. The harness closes the pty while the app runs, and
  Bun's terminal makes the child a session leader with the pty as its controlling
  terminal, so closing it also sends **SIGHUP**: a program with no handler dies
  with 129 before it can write, which is how the first attempt failed, and
  `trap '' HUP` in a wrapper shell does not help because node resets an inherited
  ignore on startup. So `ticks` in `fixtures/main-output/app.mjs` installs a
  SIGHUP handler, which is also the program this entry is about: one that outlived
  the hang-up and writes into it. A pty `terminal` is stdin, stdout and stderr of
  the child alike, so the harness starts it through `sh -c 'exec "$@" 2>FILE'` to
  keep stderr, which says how the app ended, off the pty. Confirmed by sabotage:
  taking the `EIO` clause out of `isStreamGone()` fails the test with
  `Error: write EIO`. There is no opt-out
  setting: the ticket offered one and the decision was to guard by default, and
  `guardOutput()` being idempotent and rethrowing means there is nothing to opt
  out _of_ for the reader leaving. A setting is a small addition if somebody
  asks for it.
- **A document is written through `writeOut()`, which checks the count**
  (SIG-542). `printHelp()`, `--version` and `writeFormatted()` were each one
  `process.stdout.write()`. Node writes a regular file with one `fs.writeSync()`
  and discards its return value, so a kernel that took part of it -- a full disk,
  `ulimit -f` -- raised nothing, and a command that writes once has no second
  write to fail on. The help screen and `--version` are `main()`'s alone, and
  `mycli list --json > out.json` is the one that matters: data another program
  reads, which then fails somewhere else, later. A cut-off is a plain `Error`,
  `The output was cut off: N of M bytes were written (EFBIG).`, so it takes
  `main()`'s ordinary path -- `beforeError` hooks, the error handler, exit 1, or
  a rethrow under `errorHandler: false`. The message goes to **stderr**, which is
  a different descriptor from the file that is full -- and `2> log` on the same
  full file is `errorHandler()`'s own writer, covered by the entry below.
- **Only a regular file takes the descriptor path, and only the real stream.** A
  pipe or a terminal is the stream's, whose queue carries a partial write to
  completion and whose `error` event is the guard's. A stream whose `write` was
  replaced -- an own property, which `vi.spyOn` makes and the prototype's method
  is not -- is a capture, and writing to the descriptor under it would bypass it,
  so `Object.hasOwn()` decides. `runCommand()` used to leave an own `write`
  behind after it assigned the prototype's method back, which turned the checked
  path off for the rest of the process; it takes the property off again when the
  stream held none before.
- **One definition, in a subpath of its own, which is not `/terminal`.**
  `writeFully()`, `writeTo()` and `writeOut()` were `packages/cli/src/output.ts`,
  and the toolchain imports them from `@ttylabs/sigil/output` now rather than
  keeping a copy. `isStreamGone()` moved with them from `terminal/index.ts`,
  which re-exported it until SIG-1226 took that away, so `@ttylabs/sigil/output`
  is the only place it is imported from. The subpath exists because `main()` is on the root entry's static
  graph and must not drag the terminal, the wrapper and the width tables onto
  every app for a predicate: `output.mjs` imports `node:fs` and nothing else
  (`test/dist.test.ts` holds both halves, as of this entry about 1.1 kB), against
  `terminal.mjs` at about 18 kB over seven modules.
- **A completion script and the process's own error message go through `writeTo()` too**
  (SIG-663). `app completion bash > file` was `completion.ts`'s own
  `process.stdout.write()` of a document and is `writeOut()` now, so a cut-off is
  the same `The output was cut off` error and exit 1 as `--help`. `errorHandler()`
  writes the message through `writeTo()`, which is the same loop for a real
  `2> log`. A stream passed as `opts.stderr` is `write()` as it always was,
  whatever it is: an `fs.WriteStream` has a descriptor and a queue of its own,
  and `writeTo()` used to write round the queue -- ahead of what it held, and at
  offset 0 for one opened with `start` -- which the review of this entry
  measured. It was avoided here by an identity check, and is `writeTo()`'s own
  rule since SIG-671 (the entry below). A capture or a test's sink was never
  affected. What cannot be done is _report_ a
  cut-off message: stderr is the thing that failed, so the handler catches what
  `writeTo()` throws, logs it for `DEBUG=sigil:error`, and **does not throw out of
  the error path or recurse** -- a second handler pass over a message that cannot be
  written would fail the same way. The exit code is the one the error asked for, so
  a usage error is still `2` and a plain one still `1`: that code is the verdict
  and the lost message does not change it. The one case where it matters is an
  error that asked for `0` -- the way an error says it is a clean exit -- which
  would be success reported over half a message, so a failed write to the process's
  own stderr turns it into `1`; a supplied stream's failure is its owner's and
  changes nothing. A reader that went away (`isStreamGone()`, on the error or its `cause`)
  is not a cut-off and leaves the `0` alone, since nothing on a closed pipe was
  lost that anyone could read. The spawned tests are in
  `packages/cli/test/output.test.ts` against `fixtures/main-output/app.mjs`, with
  the descriptor under `ulimit -f` as `2>` for the error and `>` for the script.
- **`writeTo()` takes the descriptor only for the process's own stdout and
  stderr** (SIG-671). `fileDescriptor()` accepted any stream with an `fd`, so a
  caller's `fs.WriteStream` was written round its own queue: output already
  queued reached the file after what `writeTo()` wrote, and a stream opened with
  `start` was written at offset 0, over the head of the file. The descriptor of
  `process.stdout` and `process.stderr` is the process's and nobody else's, which
  is what makes writing to it directly safe; any other stream owns a queue and a
  position, and is `stream.write()`. Compared by identity and read at call time,
  since `process.stdout` is a getter -- which is also what lets the in-process
  tests stand a file in for it with `vi.spyOn(process, 'stderr', 'get')`.
  What a caller's stream does about a short write is its own and is **not** a
  throw from `writeTo()`: measured under `ulimit -f` with a bare `fs.WriteStream`,
  Node retries the remainder and the stream emits `error` with `EFBIG`, so the
  failure arrives where the stream's owner already listens for it. `errorHandler()`
  lost its `stderr === process.stderr` branch and calls `writeTo()` for every
  stream; it still keeps `own` for the exit-code rule, because a supplied
  stream's failure is its owner's. Tests: the two `fs.WriteStream` cases in
  `test/output.test.ts`, which fail with the check removed.
- **The remaining direct writers, decided one at a time** (SIG-672). The rule is
  the one the entries above already follow, said once: **output the user asked
  for, and the error that explains a failure, is a document, and goes through
  `writeTo()` or `writeOut()`; a diagnostic, or output drawn for a person at a
  terminal, where a lost line costs nothing the exit code does not already say,
  stays a stream write.** What a cut-off changes is the verdict: a document that
  exits 0 over half of itself is the defect, and a line next to an exit code that
  already says failure, or a report of something already done, loses nothing a
  caller could act on. A throw out of a diagnostic would also be a new way for it
  to fail, in places chosen because they must not. Per writer:
  - **`page()`'s non-terminal branch (`components/pager.ts`): changed.** With no
    terminal on the other end it writes the document as it was given, as in
    `mycli log` redirected to `out.txt`, which is a document by any reading, and
    one `write()` of it exited 0 over a cut-off file. It is
    `writeTo(terminal.stdout, ...)` now, and a cut-off is a **rejection** rather
    than a sync throw because `page()` returns a promise -- which also makes a
    synchronous `EPIPE` from a pipe's `write()` a rejection where it was a throw.
    A terminal over a stream of the caller's is still `write()`. The key-driven
    half is a screen and is untouched. Spawned test `page` in
    `packages/cli/test/output.test.ts`, which fails with the write put back.
  - **The default effect report (`signals/effect.ts`): left.** It runs in a
    microtask with no one to catch a throw -- the reason it writes a message
    rather than rethrowing -- and it sets `process.exitCode` to non-zero itself,
    so a lost message cannot turn a failure into a success. What replaces it is
    not all `writeTo()` either: `render()` defaults to `errorHandler()`, which is,
    while `runApp()`'s own report is a terminal write on the same reasoning (the
    exit code is `exited`'s to carry), so a message cut off under `2> log` there is
    unchecked and the code still says it failed.
  - **`completion/interactive.ts`'s plan, result, `Cancelled` and by-hand text:
    left.** Written beside a prompt, mostly on a terminal. The by-hand text is
    the exception -- it is written exactly when there is **no** terminal to ask on,
    so `2> log` is a file -- but it and `Cancelled` accompany an exit code of 1,
    and the result lines (the plan and a "nothing to do" at exit 0 included) report
    a file that was already written or one that needs no change; a cut-off there
    loses a sentence nobody can act on, and a throw would turn a completed install
    into an error. The script itself, which is the
    document, is `writeOut()` since SIG-663.
  - **The update notice (`updates/auto.ts`): left, and cannot be a file.**
    `skipReason()` refuses a stderr that is not a terminal before anything is
    fetched, so the one `write` it makes is to a TTY, and it is wrapped in a
    `catch` that only logs: a notice is the last thing that may fail an app.
  - **The prompts, the live region and the non-terminal fallbacks of the
    components (`components/`, `terminal/`): left.** They are written through
    `createTerminal()`, whose own guard and best-effort writes are decided in
    `terminal/AGENTS.md`. That includes the fallbacks that write a line where a
    frame cannot be drawn -- `tasks`, `multi-progress`, `mount`'s `writeLine()`,
    each a progress line, which is a diagnostic by the rule. They are left for
    a reason that is the rule's rather than the wrapper's: a spinner, a bar or a
    task list redirected to `out.txt` is progress nobody asked for as a file, so a
    lost line costs nothing the exit code does not say, and a throw out of one
    would fail a command that did its work over a line about it. `outline`'s
    `done()` was left with them and was **decided separately** (SIG-680, Chris,
    2026-11-25), below.
  - **`outline`'s unmounted `done()` (`components/outline.ts`): changed**
    (SIG-680). It writes the whole tree when there is no frame to draw, which is
    the same shape as `page()`: `mycli plan > out.txt` is a document, and one
    `write()` of it exited 0 over a cut-off file. It is
    `writeTo(terminal.stdout, ...)` now, and a cut-off is a **throw** from
    `done()`, where `page()` rejects, because `done()` returns `void` and the
    promise was the only reason for the rejection. What the
    wrapper gave this write is kept by hand, three things: a closed terminal
    writes nothing, `isStreamGone()` is caught when the write throws, and
    `guardOutput([terminal.stdout])` is called first, because an `EPIPE` on a
    pipe arrives as an `error` event and the terminal's listener, which
    `terminal.write()` attached, is not there any more -- measured by the
    review of this change, `| head -1` outside `main()` was an uncaught
    exception before it. That listener is `main()`'s: it rethrows anything but the
    reader leaving and is never taken off, where the terminal's swallowed
    everything. What it does not do is set `terminal.closed`, which the next
    `terminal.write()` does for itself. The wrapper's ordering is against a live
    region, and this write is taken when `createOutline()` did not mount one:
    nothing of this outline's own is on screen to order against, and the write
    was a plain `stream.write()` with no region coordination before it either.
    `writeTo()` takes the descriptor only for the process's own stdout as a
    regular file, so a full pty is still the stream's and the SIG-671 reorder
    cannot happen. Spawned test `outline` in `packages/cli/test/output.test.ts`,
    which fails with the terminal write put back.
  - **`debug/` and the console replay in `renderer/app.ts`: left.** A `DEBUG` line
    is a diagnostic by definition, and the replay is written once at exit by a loop
    of its own that gives up quietly on purpose, since an exit handler must not throw.
  - **The update worker (`updates/worker.ts`): left.** Its stdout is a pipe to the
    parent that spawned it, never the user's file, and a failure is already
    `console.error` and exit 1.
- **What is not covered.** The Windows `EOF` is reasoned and not measured, and a
  write racing the close is untested -- both carried over from SIG-537. The
  spawned size-limit tests are POSIX only, since Windows has no `ulimit`; the
  in-process ones in `test/output.test.ts` and `test/output-main.test.ts` run on
  every platform and replace `writeSync()` for the short write itself.

### A run's output goes where `main()` was told (SIG-745)

`main({ stdout, stderr })`. `src/run-output.ts` is the slot, `runStream()` in
`src/util/run-slot.ts` is the reader, and `writeOut()`, `errorHandler()` and the update
notice ask it.

- **`runStream()`, `runCrashes()` and `setRunExitCode()` are on no public entry
  (SIG-1221).** They were exported from `@ttylabs/sigil/output` beside `writeOut()`, which
  is the one an app calls, and nothing outside this package ever did: they are what `main()`,
  the error handler, the completion installer, the extension installer and the update notice
  call to write where a call said. They live in `util/run-slot.ts`, beside the reader of the
  slot they read, and `output.ts` imports `runStream()` for `writeOut()` and names nothing
  else. `effectCrashLine()` is the same case on `@ttylabs/sigil/error-handler`, and is in
  `util/crash-line.ts` with the generic crash sentence it shares with the error handler.
  `should not export the plumbing of main() and the locale from any subpath` in
  `test/dist.test.ts` reads every built entry for the six names.
- **For a host that runs commands inside a screen of its own.** `main()` wrote help,
  `--version`, a formatted result and a rendered error to `process.stdout` and
  `process.stderr` whatever was running it, and `runApp()` catches the console and not
  a bare stream write, so a full-screen shell over an app's commands (SIG-714) had its
  alternate screen written over by `help`. The host hands `main()` a sink per line and
  draws what it caught.
- **A sink is anything with `write(text)`, which `writeTo()` already took.** Only
  `process.stdout` and `process.stderr` get the file-descriptor path that refuses a
  cut-off write, so a host's object is written to as it is and its own `write()` is
  what decides what a failure means. `guardOutput()` still guards the process's two
  streams and not a host's, which is the host's to listen to. A value with no
  `write()` is a `TypeError`, read inside `main()`'s `try` the way `importModule` is,
  so it is reported rather than rejected -- and each sink is taken on its own, so a
  good `stderr` beside a bad `stdout` is where that refusal goes. **They are read
  before every other option**, `settings` and `importModule` included, because a
  refusal of either is something `main()` writes, and written before the sinks were in
  place it would land on the very screen the host handed them to protect (found by the
  built-in review).
- **Per call, in an `AsyncLocalStorage`, and a nested call inherits.** Two calls in
  flight must each write where their own call said, which is `importModule`'s reason
  for a slot. Where it parts from `importModule` is nesting: a `main()` a command runs
  inside a captured call writes where the outer call was writing unless it names a
  sink of its own, stream by stream, because what a command prints by running another
  app is part of the run the host captured. An importer is the other way round on
  purpose -- a nested app can come from another package. "Inside" is the async
  context, so a call started from a listener made outside the outer call inherits
  nothing.
- **`output.ts` reads the slot through a `Symbol.for()` key on `globalThis`, not an
  import.** It is a subpath `dist.test.ts` holds to `node:fs` alone, and the slot is
  `node:async_hooks`. `run-output.ts` publishes its reader under the key when it is
  first imported, which `main()` does, so a program that never calls `main()` -- or a
  call that names no sink -- writes to the process's streams as before. The slot itself
  is under a second key, so two copies of the module loaded at once share one.
- **`writeOut()` follows the sink, so a command can be captured.** It is the published
  way to print a document, and a host that captures a run wants a command's result
  as much as its help -- SIG-714's simulated commands print through it. A command's own
  `console.log()` and `process.stdout.write()` are not redirected: the first is the
  console's, which `captureConsole()` is for, and the second is a write nothing in the
  framework is in the path of.
- **The update notice is not written into a sink, and is not fetched for one.** The
  check's `stderr` defaults to the run's, and `skipReason()` asks whether that is a
  terminal before anything is started. A host's object is not, so a captured run
  checks nothing -- the notice is for a person at a terminal, and a host's transcript
  is not that.
- **The same slot carries the exit code a call sets, for a host that asks (SIG-772).**
  `withExitReport()` opens a slot that `errorHandler()` and the help screen tell, through
  `setRunExitCode()` in `util/run-slot.ts`, which still writes `process.exitCode` first. It is
  not an option on `main()`, whose contract -- resolves, sets the process's code -- is
  unchanged for every app; the one caller is `commandLine().run()`, and the reasons and
  the limit are under SIG-772 in `src/components/AGENTS.md`.
- **What it did not reach, by audit.** The interactive completion installer writes to
  `process.stderr` and draws its prompts on a terminal there, as a prompt does: it is
  an interaction, not run output, and it needs a terminal a sink is not. `DEBUG` logs
  are the developer's and go where `debug` sends them. The update worker is a child
  process. Each is left as it was.
- **Cost, measured with `staticGraph()` against a build of `main` beside it:** the root
  entry went from 21,638 B over 14 modules to 22,402 B over the same 14 (+764 B: the slot and `runStream()`), and `output.mjs` is still
  itself and `node:fs` alone. Re-derive rather than read these.

### A `beforeError` hook fires once per error, through every `main()` it leaves by (SIG-938)

A command that calls `main()` itself and lets the nested call's error escape used
to report one failure to a schema's `beforeError` hook twice: `main()` knew the
hooks had run only for its own `parse()` (`hooksFired`), so the error reaching the
outer `handleError()` carried nothing to say so, and `collectHooks()` dedupes
within one call, which a second `main()` is not. Measured over the three shapes a
composing command takes: not caught was **2 fires of the identical error**, caught
and handled **1**, caught and re-wrapped **2 of two different errors** -- and the
last is one per error, the rule rather than the defect. A nested parse failure and
a nested `run()` throw were equally affected. Chris decided to fix it, accepting
that it changes error handling for every app.

`fireBeforeError()` writes down, on the error it returns, which hook functions have
fired on it, and the next `fireBeforeError()` skips those and fires the rest. Each
choice below is one that could have gone another way.

- **The record is a `WeakMap` keyed by the error, not a property under
  `ErrorState`.** It writes nothing to the error, so a frozen one is recorded and
  nothing inspecting the error can see it. `ErrorState` is a symbol property and
  was the obvious shape; `attachState()` swallows a frozen error's refusal, which
  would have made "once" false for exactly the errors that cannot be marked.
- **A hook is identified by its function, the way `collectHooks()` already does.**
  The same function declared on two schemas fires once; a different function on a
  different schema still fires, which is the point.
- **A replacement carries the record.** What a hook returns instead of the error
  is recorded with every hook that has fired so far, the one that made it
  included, so neither fires on its own replacement when it leaves a nested call.
  A different outer schema's hook does fire on it, once, and sees the replacement.
- **A hook that threw counts as having fired.** It was logged and skipped; running
  it a second time on the way out would repeat whatever it did before it threw.
- **A record is honoured only inside the call that wrote it.** It stores the
  `main()` call that fired the hooks, and the next call reads it only if that call
  was started within its own (`startedWithin()` in `nested-call.ts`, which is the
  same parent chain the locale restore walks). An error object an app keeps and
  throws from two separate runs -- a module-level singleton, a test's fixture -- is
  a new failure each time and its hooks owe a report each time. A record left by a
  call that is not inside this one is ignored and overwritten.
- **A thrown primitive is not recorded and fires again.** A string has no identity
  to key on, and wrapping it would change what the app threw. `throw 'text'` is
  already outside what the error rules cover, and the limit is pinned in
  `hooks.test.ts` so it is a decision and not a drift.
- **The limits, each measured by the review.** Identity is the only test, so a
  schema factory that builds fresh hook closures per `main()` fires again, and so
  does a hook wrapped anew on each parse; `runCommand()` in `@ttylabs/sigil/testing`
  wraps `beforeError` in a new function per call, so a nested `main()` given the
  **imported** schema rather than `state.schema` reports twice under it and once in
  production (the README's own pattern, `state.schema`, reports once under both).
  Two top-level calls that overlap are read as nested by `nested-call.ts`, so one
  error object thrown by both, and recorded by whichever finished first, can lose
  the other's report -- the price that file already documents. And once an error
  has been reported it stays reported inside the call: an outer command that
  fails on its own with the very object a nested step already reported fires
  nothing, since "once per error" is the rule and an error is an object.
- **`hooksFired` stays.** It is what stops `handleError()` firing for a primitive
  `parse()` already reported, which the record cannot say.
- **A `parse()` called directly, outside any `main()`, records with no call**, and a
  record with no call is never honoured. Nothing nests inside it to need one.

The README's advice to catch a nested call's error stays, for its other reason:
the caller knows what the step was for. It is no longer needed to avoid a second
report. Covered by `beforeError through a nested main()` in
`test/parser/hooks.test.ts`; sabotaged by dropping the record (the escaped-once
tests fail) and by honouring it outside its call (the singleton test fails).

### A command can claim the rest of argv (SIG-991)

- **`passthrough: true` hands every token after the name over as `state.passthrough`,
  and the walk stops.** It is the one parser feature an extension that is a
  separate program needs (SIG-146): `mycli tool --help` is the tool's help, and
  `mycli tool --verbose` is not an undeclared option on the host. It is
  `parseArgv()`'s `claim()`, called at the match -- the ordinary one and the last
  segment of a `:` path -- right after the `Command` entry, and it reads the
  tokens before anything has looked at them, which is the whole mechanism:
  `--help`, `--version` and `--quiet` are never `Option` entries on `state.$`, so
  `detectHelp()`, `detectVersion()` and `detectQuiet()` have nothing to find. No
  option is refused or special-cased after the name, and there is no list of
  names the host stops reading.
- **It is a `Passthrough` entry, not an `Extra` one.** An implicit `--` would
  throw `Extra arguments are not allowed` under the defaults and land in
  `state._`, mixed with the host's own positionals. It is built the way the `--`
  branch builds its entry -- `$.slice(k).flatMap(whole)`, each token as typed, so
  `--foo=bar` is one entry -- and `processArgs()` is its one reader: it copies the
  tokens to `state.passthrough` and touches neither `state._` nor
  `allowExtraArguments`. `state.passthrough` is set **only when such a command was
  reached**, so an app with none never meets it.
- **A `run()` sees `state.passthrough` and `state._` stays the host's** (decided
  here; the ticket left it to settle). The only way to put something in `state._`
  with such a command is a bare positional before its name, and the command
  declares no argument for it, so that is `Unexpected argument` -- the host cannot
  hand the command a positional it was not named for.
- **`--` right after the name is another token** (decided here, as the ticket
  recommended). The command is a different program, and a `--` is as much its
  argv as `--help` is: `['--', 'a']` is what it gets.
- **A `default` passthrough command gets `[]`.** Nothing named it, so there is no
  "after its name". Reading the leftovers as its argv instead would mean the host
  parses argv, keeps what it did not understand and hands that over -- a second
  rule that contradicts "the host reads nothing the command owns". So the walk is
  the host's as usual, and the command gets an empty array so that its `run()`
  can read `state.passthrough` without asking how it was reached. This is a
  limit and is written down as one; an app that wants the leftovers names the
  command. Help and the markdown reference say the other half of it (SIG-1052): the host's
  options were read, because argv never named the command, so they tell a reader that they
  still apply rather than only that none can follow the name.
- **The refusal is `initCommand()`'s, beside `path` and `run`.** `passthrough` with
  `args`, `options`, `commands` or `format` is `SIGIL_CONTRADICTORY_DECLARATION`
  (no new code: it is the same kind of mistake), and it is asked of what a lazily
  loaded module merged into its placeholder came to, so a module that adds an
  option to a placeholder that claims argv is refused when it loads. A property
  counts when it is declared at all -- `options: {}` is refused -- because "declared
  and empty" is a spelling the contradiction does not care about. A non-boolean
  `passthrough` is `SIGIL_DECLARATION_TYPE`. An argument written into the name
  (`'tool <file>'`) counts as `args`. `passthrough: false` beside all of
  them is fine.
- **The limit: the name has to be reached on the first pass that reads it.** The
  tokens are unread only on the pass argv is first walked, and a command is
  matched on a later pass only when it is a subcommand of a `default` command that
  was typed without its parent -- `mycli tool --out=x` where `tool` lives under a
  default `d`. By then pass 0 has read every token as the host's, so `claim()`
  hands over what that left: `--out=x` as `--out` and `x`, `-ab` as `-a` and `-b`, a
  `--` gone, and a host option that needed a value or a type can throw before
  the command is reached. Not fixed, because the throw cannot be -- nothing
  rebuilds a pass that has already failed -- and a half-fix that restores the
  spelling but not the errors would read as a guarantee. A command mounted at the
  root, under a namespace, or typed with its parent (`mycli d tool`) is always
  first-pass, which is every use extensions have.
- **The claim is asked of the loaded command, and a placeholder cannot make one.**
  `loadCommand()` runs before the check, so a command whose module declares
  `passthrough` claims argv exactly as an inline one does. The tokens before the
  load were read by the host and the ones after are not.
- **Completion stops at the name too.** `command-line.ts` has its own walk, and a
  passthrough command sets `terminated` as `--` does, so every slot after the name
  is `extra`: the host offers nothing in a line that is the command's. The REPL and the
  live completion source share that walk, so they follow, and `completionSpec()` lists
  no option for the command, which is what the static shell scripts are printed from.
- **Help lists no inherited option for it either (SIG-1003).** The host's options cannot be
  given after the name, so `helpView()` leaves out `Global options:` and `[options]` for
  such a command. See "Help" in `packages/sigil/src/help/AGENTS.md`. The build carries a
  placeholder's `passthrough` for the same reason (`packages/cli/AGENTS.md`, the entry
  that begins "A placeholder's `passthrough` is baked"), and the markdown reference and the surface
  snapshot follow it too, while `inputSchemas()` keeps the host's options because an MCP call
  delivers them as `input` (SIG-1031, "The page says an ancestor's option cannot be given after a
  passthrough command's name" in `packages/cli/AGENTS.md`).

Covered by `test/parser/passthrough.test.ts`; each rule sabotaged and restored: the
entry typed `Extra` (the defaults throw, nearly every test fails), `flatMap(whole)`
replaced by `inputs` (the `=`-joined and the unknown-option tests fail), the claim
skipped on the ordinary match and on the topic path (one each), the default's empty
array dropped, the refusal dropped (four declarations, the loaded module, and an argument
written into the name), and each completion rule dropped (the walk, the spec).

### What `main()` resolves with: a `RunResult` (SIG-1227)

- **`main()` resolves with the type the `afterRun` hook is handed, and never with the
  parse state.** It was typed `Promise<ParseState | unknown>`, which is
  `Promise<unknown>`, and answered one of three things: the command's return value,
  the state when the command returned nothing (`result.value ?? state`), or `undefined`
  after a handled error. A caller could not tell a failure from a command with
  nothing to say, and a host reading `process.exitCode` to find out was reading a value
  every concurrent call in the process shares. Now it is `{ ok: true, value }` or
  `{ ok: false, error }`, and the `RunResult` docblock that called the substitution
  "a lie" has nothing left to call one: the hook and the caller are told the same thing.
- **What `value` holds where nothing returned one, and where nothing ran.** A command
  that returned nothing is `{ ok: true, value: undefined }`, exactly what its hook is
  told. A run no command answered -- `--help`, `--version`, a namespace printing its
  children, an app that declared commands and was given none -- is also
  `{ ok: true, value: undefined }`: nothing failed and nothing was returned, and a
  third shape (`{ ok: true, ran: false }`) would be a field every caller learns for
  the one case that has no value to carry. The two are not told apart by the result,
  and a caller that needs to know argv asked for help reads `state.help` in an
  `afterParse` hook, which is what `runCommand()` does for `state`. That covers
  `--help`, `-h` and the `help` command and **not** the screen printed for an app
  given no command or a namespace given nothing after it: `main()` decides that after
  the parse and prints it from a copy, so the hook never sees it, and the docs say so
  rather than promise it. `null` is a value now: `?? state` used to read it as nothing.
- **`{ ok: false, error }` carries the error that was rendered**, which is the one the
  `beforeError` hooks left and not always the one `afterRun` saw, since a hook may
  replace it in between. It is returned for the built-in handler and for a function
  `errorHandler` alike, whatever the function did with it. `errorHandler: false` is
  **not** a result: it rethrows, as it always has, and that is what a composing
  command catches.
- **`main()` can say `ok: false` for a run the hook called `ok: true`.** `afterRun`
  fires before what follows the command: a format that cannot present its value
  (`SIGIL_OUTPUT_NO_DATA`, a `Map`) and an update notice that throws are errors of the
  presentation, handled after the hook was told the command returned. The result
  is about the call, so it is `{ ok: false, error }` and the exit code is non-zero,
  and the hook's is about the command. Pinned in `test/sigil.test.ts`.
- **A new object each time, never the hook's.** `fireAfterRun()` freezes the result it
  hands hooks, and what `main()` returns is the caller's to do with as it likes.
- **`ParseState` is reachable from `run()`'s argument and every hook, and no longer
  from here.** That is the whole of what the change removes, and every caller that
  read it off the return moved: the testing helper reads it off the hooks as it
  already did, the MCP child reads `value` off the result instead of wrapping the app's
  `afterRun`, and the tests that wanted a state took it from `afterParse` or
  `runCommand()`. `RanCommand.result` is the `RunResult` for the same reason
  (`error` beside it is the same object on a failure).
- **`commandLine().run()` differs, on purpose.** It resolves with
  `{ exitCode, format, value }`, and its `value` is still read off an `afterRun` hook
  rather than off `main()`'s result. The value alone could be read off the result now, but
  `format` is `state.format`, which only the hook is handed, so the result would be
  one path and the format another to one answer; and a line that failed is its
  `exitCode` rather than an `ok: false`, because it rejects or reports through the
  code a host is already reading. See "`run()` resolves with `{ exitCode, format,
  value }`" in `src/components/AGENTS.md`.
- A command that returns a nested `main()`'s answer returns its `RunResult` as its own
  value; `return (await main(...)).value` is what an app that meant to forward the
  value writes, and `demos/parser/11-dispatch.js` does.

### The cost of one `main()` call: building the schema, and what was taken out of it (SIG-1337)

- **`main()` builds the schema it is handed on every call, and that is most of
  what a call costs.** There is no entry that parses against a schema built once
  (see below), so `main({ argv, schema })` runs `initCommand()` over the whole
  tree, adds the parser's own `--help`, `--quiet`, `help` (and `completion` and
  `schema` unless they are off), parses, dispatches and resolves. The
  SIG-1275 benchmark baseline (PR #1294) had that at 18.8 µs for three flags and 822 µs for fifty commands of
  ten options, against Commander's 4 µs and 169 µs for building and parsing the
  same program.
- **Where the time went, profiled before anything was changed.** `node
  --cpu-prof` over 60,000 calls of the three-flag program, on an unminified
  build of the base: garbage collection 14.6 % of self time, `lockDerived()`
  14.1 %, `initOption()` 7.5 %, `OptionRegistry.add()` 4.1 %,
  `copyDeclaration()` 3.2 %, `escapeControls()` 2.6 %, and the rest spread thin.
  Inclusive, the debug logger's `log()` -- a `Console` formatting a line,
  encoding it into a `Buffer` and pushing it through two streams to be dropped
  by `StdioStream._write()` -- was about 5 %, and `await import('./parser/
  parse.js')` of a module that was already loaded 5.6 %. The fifty-command tree
  was 22 % `lockDerived()` and 21 % collection, so that is where it lives.
- **What was taken out, each held to its old answer by `test/parser/
  init-speed.test.ts`:**
  - **A command's options are built without waiting.** `initOption()` and
    `OptionRegistry.add()` were `async` and awaited nothing, so every option
    cost two promises and a turn of the microtask queue. `initOptionSync()` and
    `OptionRegistry.addSync()` are the same bodies; `initOption()` and `add()`
    are one-line wrappers over them, so a hook's `await options.add(...)` and a
    test's `await initOption(...)` are unchanged and a refusal is still a
    rejection there. `addFreeFlag()`, `registerFormats()`, `registerQuiet()` and
    `registerVersion()` lost their `async` for the same reason.
  - **`optionDeclarations()` yields a copy that is already owned, and
    `initOptionSync(it, true)` builds from it without copying again.** The option
    map spread a declaration to fill in its `format` and `initOption()` then
    spread that, so every option was copied twice. The first copy now copies its
    arrays (`copyArrays()`, which `copyDeclaration()` is the other half of) and
    the second is skipped when the caller says it is looking at the first.
    `copyArrays()` walks `Object.keys()` rather than `Object.entries()`, which
    allocated a pair per property to read one value.
  - **A disabled logger writes nothing.** `debug(ns)` returns a `Console` whose
    five writing methods are replaced by an empty function when `DEBUG` does not
    name the namespace, which is decided once, at load, so it cannot change under
    a logger that was built. The object is still a `Console` -- the reason
    `src/debug/AGENTS.md` gives for not returning something lighter -- and a
    namespace `DEBUG` names formats, encodes and writes exactly as before.
  - **`main()` imports the parser once and keeps the promise.** A failed import
    is not kept. It is on the allow-list in `packages/cli/test/latch-across-
    await.test.ts` beside the other cached imports, which read the shape as a
    latch and are right that it is one that refuses nothing.
  - **The messages an error would carry are not built unless there is an
    error.** `resolveDesc()` takes `what` as a string or a function, and the
    three `init*()` callers pass a function, so `escapeControls()` runs for the
    description of an option that has none to refuse. `initOption()` asks
    `test()` and slices where it asked `match()` and read a capture, and asks for
    the `no-` negation only of a name that starts with `no-`; `camelCase()`
    returns a name with no separator in it as it is. The format reading is held
    to the old one over a list of formats, the invalid ones included.
  - **One descriptor for every property `lockDerived()` defines**, mutated
    between calls, since `defineProperty()` keeps nothing of it.
- **Sibling commands' `init` hooks now fire in declaration order, and they did
  not before.** Each option a command declared used to cost its build several
  turns of the queue, and siblings are built in parallel, so a hook fired when
  its command _finished_: `a` (three options), `b` (none), `c` (one), `d` (a
  child, `e`) fired as `b e c a d`. They fire as `a b c e d` now -- siblings
  that do the same kind of work in declaration order, a command with a child
  after them. Nothing documented the old order, and it depended on how many
  options a command had, which is the kind of order "Siblings register in
  declaration order" refuses for the registry; a hook that relied on it was
  relying on an accident. Registration order is unchanged and is still what
  routing reads. Pinned by `should fire the init hooks of sibling commands in
  declaration order`.
- **So does the error, when two siblings are both invalid.** `Promise.all()`
  rejects with whichever sibling fails first, which was the one with the least to
  build and is now the first declared: with `a` holding a bad third option and
  `b` a bad first one, the message named `b`'s before and names `a`'s now, and
  where one sibling's fault is a bad `hooks` and the other's a bad option the
  code changes with it. A schema with one fault reports it exactly as before.
  Pinned by `should report the first declared sibling that is invalid`.
- **Measured, A/B in one process** (the same program built per call, `main()`
  from the base's `dist/` and from this one, interleaved, `tinybench`, seven
  rounds; the ratio is after over before, and the load was 50 to 77 so the
  absolute figures mean nothing):

  | scenario          | ratio |
  | ----------------- | ----- |
  | smoke three-flags | 0.74  |
  | flags             | 0.77  |
  | typed             | 0.76  |
  | variadic          | 0.84  |
  | subcommands       | 0.80  |
  | inherited         | 0.79  |
  | errors            | 0.85  |
  | wide-tree         | 0.88  |

  After, the profile is `lockDerived()` at 19 % of self time and collection at
  16 % for the three-flag program, and `log()`, the dynamic import and the
  eager message are gone from it.

- **What is left, and why it was not taken.** `lockDerived()` is one
  `Object.defineProperty()` per locked property -- five on an option, three on a
  command -- and it is about 100 ns each however it is called. Measured
  alternatives, none kept: `Object.defineProperties()` was slower (625 ns against
  460 ns for an option's five); accessors shared across every object, with the
  value held in the object's `Internal` state, moved the median not at all and
  read about two thirds slower; and a lock that is not an own accessor -- a prototype
  carrying the setters, a non-writable data property, a non-extensible object --
  is a different message, a different `Object.getPrototypeOf()` or a different
  error, and each is something the "Assigning, deleting, or adding to one of
  those three throws" entry in the root `AGENTS.md` ("A command is fixed once it
  is initialized") and `test/parser/schema.test.ts` pin. That is the floor this
  sets: about a microsecond an option, and the parser's own `--help`, `--quiet`
  and `help` are built on every call whatever the app declares.
- **Not done here, and what each would buy.** The first of the two was done in SIG-1345, below, and the second was declined there. _Building only the part of the tree
  argv names_ -- `commands: { cmd00..cmd49 }` with ten options each is 500
  options of which 10 are read -- is allowed by the ticket only where a bad
  declaration anywhere still throws on every run, and the throw is the
  validation, which is most of the work (`initOption()`'s format reading and
  checks, the registry's spelling check); what could be deferred is
  `lockDerived()`, the `Internal` state and the registry entry, and a hook is
  handed the whole tree, so it is a lazily materialized registry and not a
  local change. By the profile that is up to about a third of `wide-tree`. _An
  entry that parses against a schema built once_, which is the public API the
  ticket says is Chris's decision, would remove the build from every call after
  the first for a host that loops (the REPL, completion, `sigil mcp`): by the
  profile of the three-flag program, `initCommand()` and the parser-owned
  registrations are about half of a call, inclusive. It is a decision about
  what `@ttylabs/sigil` exports, so it is listed here and not taken. The
  parser's own `help`, `completion` and `schema` commands are built per call
  and never differ between apps, which is the other thing a prebuilt root would
  hold.

### The extension machinery loads when a declaration lists extensions (SIG-1349)

- **Every `main()` loaded the whole of it, for an app that declares none.**
  `init-command.ts` imported `extension.ts` (the mount) and `manifest.ts` (the
  manifest reader, with the install-source and download modules it reads) statically,
  and so did `load-command.ts`, `parse.ts` and `help.ts`, so the parser chunk's
  static graph carried them -- 37 modules and 113,687 B before, from
  `staticGraph()` over the chunk `main()` imports. It is 35 modules and 89,765 B
  now: the mount, the manifest reader and `download.ts` are a dynamic import of
  their own, taken in `mountExtensions()` only when `extensions` has an entry, and
  `load-command.ts` is 2.2 kB smaller for what it no longer carries.
- **What stayed on the path is what every command asks.** Three things are read
  while building any command, extensions or none, and they are leaves now so that
  asking costs nothing: `extensions/chain.ts` holds `MOUNT_CHAIN`, `MOUNTED` and
  `mountChains`, and imports nothing but `node:async_hooks` (`initCommand()`
  reads `it[MOUNT_CHAIN]` and `mountChains.getStore()` for every command, and
  `loadCommand()` runs a load in the chain a command was built under);
  `extensions/error.ts` holds `ExtensionError` and `unusableExtension()`, which
  the parse and `help <name>` ask where they would otherwise say "unexpected
  argument", and imports `CLIError`, `escapeControls()` and the `Internal` key only. There is one
  definition of each: `manifest.ts` imports `ExtensionError` from the leaf rather
  than re-exporting it, and `@ttylabs/sigil/extensions` exports the same class.
  `unusableExtension()` reads `skippedExtensions` off the contexts it is given,
  which an app with no extension never has, so it needs nothing the mount does.
- **The boundary is `mountExtensions()`, and it is taken after the shape check.**
  `extensions` not a plain object still throws first, and an empty `extensions: {}`
  returns without importing. The import is then taken once, before the entries are
  walked, so an invalid mount name or a declaration `normalizeDeclaration()` refuses
  loads the mount and then throws the same error, in the same order and with the same
  message as before -- hoisting a name check above the import would change which
  error wins when a later entry is bad and an earlier one is not, which is the
  reason it was not done. A command whose `extensions` is read later -- a loaded
  module's, a mounted schema's own -- goes through the same function, so there is no
  second place that loads it. `mountExtensions()` was `async` already, so the import
  adds no turn of the queue to an app without extensions.
- **Not moved: the JSONC reader and `commands.json`.** The ticket asked whether
  reading a `commands.json` counts as extension machinery, and it does not: it is
  read by `readRoutes()`, which every routed directory goes through, and
  `jsonc.mjs` is a module the routes need whether or not an extension exists. It
  stays static, as does everything `routes.ts` reads.
- **Held by `test/extensions/lazy-mount.test.ts`**, which spawns node over the built
  package and records every module it resolves with `module.registerHooks()`: a
  `main()` over a schema with no `extensions` loads no chunk that holds the mount's
  or the manifest reader's own strings, and one over a schema that lists an extension
  loads both. It is a spawned process because a test file runs under vite, which loads
  whatever it is handed and says nothing about what node would; and the second half
  is there because a test that only asserts absence passes for ever the day a string
  is renamed. Sabotaged by importing `mountExtension` statically into
  `init-command.ts` and keeping a reference to it, which fails the first.
- **Measured** (cold processes: `import` of `dist/index.mjs` and one `main()` of a
  small three-command app, timed inside the child, medians of 100 interleaved runs
  each against the base's `dist/`; load average 2.3 to 2.6; the ratio is after over
  before): `--version` main 7.04 ms to 5.28 ms (0.75), `--help` 17.92 ms to 16.26 ms
  (0.91), `db up --dry-run` 7.22 ms to 5.45 ms (0.76); the import of the entry is
  unchanged at 4.4 ms, since the saving is in the parser the first `main()` loads.
  Whole-process wall time was 0.94 to 0.96. That is more than the 0.5 to 0.8 ms
  SIG-1340 estimated, which was taken from the help screen alone.

### A declared child is locked when something asks for it, not when it is built (SIG-1345)

- **What was decided.** `main()` builds the tree lazily and no entry parses against a schema built once: no
  `createParser()`, no new export. SIG-1337 left `lockDerived()` as the floor of a build --
  30.1 % of self time on the fifty-command tree, profiled on the SIG-1349 build before
  this change -- and the ticket's other half, a registry that builds its entries
  lazily, is what moved it. `createParser()` was declined: it would not move the parse
  benchmark, which times build plus parse for every framework, a shell completion starts a new
  process per tab, and a REPL runs at typing speed. Reopen it if an in-process caller, most
  likely `sigil mcp`, measures a real cost.
- **Only the locking is deferred; everything that can refuse is not.** A command declared
  as a child of another (an inline declaration in a `commands` object or list, which
  `resolveCommand()` builds; a string path to a module or a directory is a placeholder and is built as ever; an inline object with `path` or `load` is built lazily like any inline child, and loads and replaces as one) is built by `initCommand(it, undefined, baseDir, undefined,
  true)`. It reads and refuses exactly what it did -- the name, `run` beside `path`, the
  arguments, every option's format, spelling and type, the hooks -- so a bad
  declaration anywhere still throws from every run, including one that names a different
  command, and in the same order with the same message. What waits is `lockDerived()`
  over the command's `args`, `commands` and `options` and over each option's five
  properties (`lockCommand()` in `command/lock-command.ts`, `lockOption()` in
  `init-option.ts`), and `lockDerived()` cannot throw: it defines properties on an object
  the library made a moment ago. So moving it moves nothing a caller can see, provided
  nobody can hold the object first.
- **That proviso is the registry.** A command is reachable through the registry that holds
  it, by the methods of a `Map` that return one, so `CommandRegistry` locks a command on the way out: `get()`,
  `find()` and the `default` getter lock the one they return, and `values()`, `entries()`,
  `forEach()` and iteration lock every one before they begin. `keys()`, `has()` and `size`
  hand out no command and lock nothing. A hook is handed `{ cmd, ...cmd[Internal] }` and
  `commands` is the registry, so it reads the whole tree through the same methods and sees
  locked commands and locked options. Inside the class a member is read through `super`,
  which asks for nothing to be locked, because the registry's own reading of a name or a
  set of aliases -- `assertReachable()`, `replace()` -- is not what locking is for; had it
  gone through `this`, a single load would have locked every sibling. A `set()` of an
  unlocked command raises a flag that saves `#lockAll()` a scan, and is only a hint.
  The options of a deferred command wait in its `OptionRegistry` (`addSync(it, owned,
  defer)`, `lockPending()`), which only that command's `lockCommand()` reaches.
- **A command with an `init` hook is never deferred**, because the hook is handed the command
  the moment it is built, and neither is a root, a loaded module's merge or what a hook adds
  with `commands.add(declaration)`: `lazy` is passed from the places that build a child. A
  placeholder from a path or a route walk, a mounted extension and a deferred command's arguments
  were left out of this first change as small, and moved the same way when they measured
  (SIG-1356, below).
- **No Proxy, and no change to the shapes.** The registry is the same `Map` subclass with
  its readers overridden. Whether a command is still waiting is a `WeakSet` in
  `lock-command.ts` and **not** a key on `Internal`: that object is spread into the data of
  the `init` and `parse` hooks and is a published type, and the first version of this wrote
  `unlocked` there, which a `parse` hook on a deferred child then saw and one on a
  child with an `init` hook did not (found in review). A command's locked-property
  message names it as it was called when the lock was made, as it always did, rather than as
  it is called when somebody assigns.
- **Two things the first version missed, found in review.** `Map.prototype.getOrInsert()`
  and `getOrInsertComputed()`, which exist on node 26 and return the stored value without
  calling `get()`, are written out on the registry so that they lock what they hand out;
  `values()`, `entries()`, `forEach()` and the iterator are the others, and the test asks
  of the override, which exists on every runtime. And an
  `init` hook that arrived on a declaration while the command's own children were being built
  -- the list form builds from the caller's object, so a grandchild's hook can write one --
  was read after `defer` had been decided without it: the command is locked just before the
  hook is read again, so a hook is always handed a locked command.
- **Two guards for the two ways that went unseen (SIG-1355).** The `MapIterator` the registry's
  overrides named was in the published declaration until a second review round found it by
  hand: `typescript-5.4.test.ts` compiled with `skipLibCheck` on, and `declarations.test.ts`
  compiles without it on TypeScript 7, which has `MapIterator`. `the published declarations on
  the lowest TypeScript` in the first compiles one consumer of every `types` entry of every
  published package with 5.4.5 and `skipLibCheck` off, over the list `published-declarations.ts`
  builds and `declarations.test.ts` also reads, so the two cannot disagree about what a consumer
  can import. **`@types/node` is loaded and its own errors are set aside**: it is what the repository
  type-checks on and uses `IteratorObject` and `BuiltinIteratorReturn`, which 5.4 does not have, so
  it fails to compile there whatever this package ships, and our declarations need `node:fs` and
  `NodeJS` from it. A second compile of a `.d.ts` that names `MapIterator` must report it, so a
  filter that hid everything would not read as clean. The other is `should say what it does
  about every member Map.prototype has` in `lazy-lock.test.ts`: every own key of
  `Map.prototype` is either an override `CommandRegistry` writes or a member left alone with the
  reason, so a runtime that adds a method fails it, naming the method, on that runtime. Sabotaged
  both ways the ticket named: `@internal` taken off `values()` fails the 5.4 compile with
  `TS2552 Cannot find name 'MapIterator'` at the line in `dist/` and leaves the 7.x one green, and a
  `getFirst` defined on `Map.prototype` fails the list naming it. A new method on a runtime older
  than the one the list was written on is not asked about, since the list is of what exists.
- **Held by `test/parser/lazy-lock.test.ts`**, which counts `lockDerived()` calls by the name
  of what they were made on -- a run naming `cmd7` of ten locks `cmd7` and its three options and no other
  command -- and reads a command as the registry holds it, through `Map.prototype.get`, to say
  it is unlocked until asked for. Every way a registry hands commands out is asked to have locked what it
  handed, a hook reaching the tree through `init` is asked the same, and a bad declaration of six kinds
  in a command argv did not name is asked to still throw, from `main()` and from `parse()`.
  Sabotaged four ways, each failing what it should: `lockCommand()` doing nothing (five tests),
  every child built eagerly (the count and the flag), `values()` not locking (the iteration and
  the hook), and skipping a deferred command's options when it is built (the two refusals that
  declare an option, and the count).
- **Measured** (`main()`, `tinybench`, seven interleaved rounds each, medians, `uptime` load 4.4 to 4.9;
  ratios are after over the base of this branch, which is `main` plus SIG-1349, and over
  `main` itself where they differ by under 1 %):

  | scenario    | before   | after    | ratio |
  | ----------- | -------- | -------- | ----- |
  | wide-tree   | 617.8 us | 328.1 us | 0.53  |
  | subcommands | 25.1 us  | 24.2 us  | 0.97  |
  | flags       | 20.5 us  | 20.9 us  | 1.02  |

  `lockDerived()` was 30.1 % of self time on `wide-tree` and is 1.8 % after, with
  garbage collection at 20.5 % (from 22.7 %) and `initOptionSync()` the largest
  of what is left. The ceiling, measured by making `lockDerived()` return at once, was 0.44. The flags
  scenario has no child to defer and is within the noise of the run-to-run spread;
  `subcommands` has fifteen options in a tree of seven commands, and gains what that is worth. The gain is
  therefore the shape SIG-1337 predicted -- up to about a third of `wide-tree`, and more than that
  in the event -- and is nothing for an app of a few commands, which is nearly every app.

### A placeholder, a mounted extension and an argument are locked the same way (SIG-1356)

- **What was decided.** SIG-1345 left three things built eagerly "if they measure", and
  each was measured in an interleaved A/B before it was taken, over `main()` with
  `tinybench`: nine rounds of 400 ms, `before` being the base build and `after` this one,
  medians of each round's p50 and the ratio of the two, with `uptime` load 5.4 to 12.6 and the
  inline fifty-command tree as the control (0.99). All three were taken, by the same mechanism
  and with no second one: `deferLock()` and `lockCommand()` in `command/lock-command.ts`.

  | scenario                                         | before | after  | ratio |
  | ------------------------------------------------ | ------ | ------ | ----- |
  | `commands: './dir'`, fifty modules, one argv     | 219 us | 191 us | 0.86  |
  | fifty `commands: { name: './x.mjs' }` paths      | 636 us | 610 us | 0.96  |
  | twenty mounted extensions                        | 134 us | 122 us | 0.92  |
  | fifty commands of three arguments each           | 202 us | 138 us | 0.78  |
  | ten directories of five modules, two levels      | 125 us | 122 us | 0.97  |
  | fifty inline commands of three options (control) | 198 us | 195 us | 0.99  |

  A routed app already paid little, as the ticket guessed, because a walk is lazy per level:
  the gain is in `lockDerived()` over every route of a level that is read, which was 9.1 % of
  self time on the fifty-module directory and is gone after, with `readdir` at 15.6 % of what is
  left. A path declared by name is dominated by the `stat` calls that decide whether it is a
  file, a directory or a package, so its 4 % is all the locking was. An extension's cost is
  the `stat` and the address pattern that read where it is; locking was 7 % of it. Arguments are
  the large one, 0.78 on a tree of 150, and the ceiling by making `initArg()` skip its
  `lockDerived()` outright was 0.68.

- **Placeholders and extensions only pass `lazy`.** `resolveCommandPath()`, `commandAtPath()`,
  `directoryCommand()`, `routeCommand()` (which is also what `loadCommandDir()` builds each level
  with) and the mount's `initCommand()` pass the flag `resolveCommand()` already did. None of
  them can carry an `init` hook -- a route's declaration is a name, an alias, a `default`, a
  `desc` and `hidden` -- so `defer` is always true for them, and each is put in a
  `CommandRegistry`, which locks on the way out, with one exception that is not one: a mounted
  extension that is skipped is never registered and nobody holds it. A package a walk found, and
  a module's own merge, are built from a module's declaration and are still built as ever.
- **An argument's two properties wait with its command, and only there.**
  `initArg(it, defer)` records an argument in a `WeakSet` instead of calling `lockDerived()`, and
  `lockCommand()` locks every argument of the command it locks, through `lockArg()`, which
  does nothing for one that was locked when it was built. The set is not a key on the argument's
  `Internal` state, for the reason `lock-command.ts` gives for a command's. `initArgs()` passes
  the flag through from `initCommand()`, which passes its own `defer`, so an `init` hook, a root
  and anything a hook pushes with `args.push()` are locked when they are built. The message names an
  argument as it was named when the lock was made, which is when it is made and not when the build
  ran -- the name cannot move in between, because the list is only reachable through a command
  the registry has not yet handed out.
- **What is not saved, found in review.** A directory command with an `index` module locks every route of its level when it loads, because the merge reads the placeholder's children with `Object.fromEntries()`, which iterates the registry; one without an `index` locks only what is asked for. And the mount's taken-check, `commands.find()`, locks an app command whose spelling an extension collides with. Neither is observable and neither was changed.
- **Held by `test/parser/lazy-lock-built.test.ts`**, beside and not inside `lazy-lock.test.ts`,
  whose cases are unchanged: a routed command, one declared by name, a directory command, a level
  a walk read, a mounted extension and an argument are each unlocked until the registry hands
  them out and locked after, every way of reading a registry is asked, a run naming one of ten
  locks that one (and its two arguments) and no other, and a bad route name and a bad argument in a
  command nobody named still throw. Sabotaged three ways, each failing what it should: the
  placeholders and the extension built eagerly again (five tests), `defer` not passed to
  `initArgs()` (the unlocked flag and the count), and `lockCommand()` not locking arguments (those two
  and the message).

### The parser's own commands wait to be locked too, and a parse stops making what nothing reads (SIG-1379)

- **Profiled first**, unminified, `node --cpu-prof` on the build of `main` this started from
  (node 26, an M5 Pro). Three flags and seven options, the parser-owned `help`, `completion` and
  `schema` off: `lockDerived()` 17.0 % of self time, collection 13.7 %, `OptionRegistry.addSync()`
  8.1 %, `initOptionSync()` 7.3 %; inclusive, `initCommand()` 38 % and `registerParserOwned()`
  16.8 %. Fifty commands of ten options: `initOptionSync()` 21.9 % self and `addSync()` 15.3 %,
  `addSync()` 46.5 % inclusive, `lockDerived()` 2.7 %. An unknown command: `CLIError`'s own
  stack capture 7.3 %, `unexpectedArgument()` 7.8 % inclusive and `lockCommandNow()` 6 %, because
  the suggestion read the level through `values()`, which locks it.
- **Measured by instructions retired**, which load does not move and wall time on a shared machine
  does: `/usr/bin/time -l` over a run of one scenario, less a shorter run of the same for the
  warm-up, three interleaved pairs, medians. The base against a copy of itself stayed within
  0.5 %. Beside it, `main()` from both builds in one process, 150 interleaved samples of 6 ms,
  at load 3, where the base against itself was within 5 %.

  | scenario                                       | instructions | wall time |
  | ---------------------------------------------- | ------------ | --------- |
  | flags                                          | 0.90         | 0.95      |
  | typed                                          | 0.91         | 0.96      |
  | subcommands                                    | 0.95         | 0.95      |
  | inherited                                      | 0.94         | 0.96      |
  | wide-tree                                      | 0.96         | 0.99      |
  | variadic                                       | 0.95         | 0.95      |
  | errors                                         | 0.87         | 1.00      |
  | flags, `completion` and `schema` left on       | 0.81         | 0.81      |
  | subcommands, `completion` and `schema` left on | 0.88         | 0.90      |

  `errors` read 1.00 in that run and 0.90 to 0.97 in three more of it alone.

- **What was taken out.** `test/parser/main-speed.test.ts` holds the deferred lock and the
  unlocked suggestion, and for the other two only that they answer as before:
  - **`help`, `completion` and `schema` are built with their locking deferred**, as a declared
    child is, and `registerHelp()` keeps the command it built rather than asking the registry for
    it, which would lock it for an identity comparison. This is most of the gain, and the parse
    suite does not see the larger half of it: it turns `completion` and `schema` off, and an app
    that says nothing has both, which cost three flags 43 % more instructions before this.
  - **A value with no `choices` is not asked whether it is one of them.** `validateOptions()`
    rendered `option --x` and built the set of live declarations for every option of every parse.
    Both wait for a declaration that has `choices`, read when it is judged, so one a hook adds is
    still judged.
  - **A format string is split and not also put in a `Set`.** A repeated part says the same thing
    twice to everything that reads it. About 3 % of the instructions of the fifty-command tree.
  - **A suggestion reads a level without locking it**, through `CommandRegistry.unlockedValues()`,
    which is `@internal`: it takes names, aliases and `hidden` off each command and hands none on.
- **Tried and not kept.**
  - Awaiting `mountExtensions()` and an `init` hook only where there is one: 1 to 2 % of
    instructions, and it takes turns of the queue out from between sibling builds, which is what
    orders their `init` hooks.
  - Asking `addSync()` for a negated twin only once the registry has held a negated option: 3 %
    of the fifty-command tree and nothing elsewhere, for a flag that a `set()` past `add()` would
    leave wrong.
  - `addSync()` without its closure or its spread, and `foreignInternal()` without its iterator:
    nothing.
  - Not building `initArgv()`'s debug line when nothing reads it: about 3 % of self time on a
    hundred values, and nothing on a short argv, for a second way to ask whether a logger is on.
- **What is left, and what stops it.** A call still builds and checks the whole declaration, which
  is what "a bad declaration anywhere throws on every run" costs, and builds it every time,
  because there is no entry over a schema built once (declined, above) and nothing is cached by
  the caller's object, which may be edited between calls. The root's options, `--help` and
  `--quiet` among them, are locked as they are built: hooks and `run()` are handed the root, an
  `OptionRegistry` does not lock on the way out, and a parse reads every one of them, so there is
  no later moment. `lockDerived()` itself is the floor SIG-1337 recorded. Sharing a prebuilt
  `--help` or `completion` between calls would hand one call's hook the next call's command. On
  the error path the message holds the suggestion, so it is built when the error is, and the
  stack is a property of the error. The four `AsyncLocalStorage` slots a call enters are about 3 %
  of self time, and each is a different module's rule about what a nested call keeps.

### Features: a boolean the schema declares, and what it gates (SIG-1366)

A feature is a name in `Schema.features` and a `feature: 'name'` on a command, an option or
an argument, and a declaration whose feature is off is **absent from every place an end
user can reach**, which is a different thing from filtered: it is never registered, so
help, completion, "did you mean", the `schema` command, the REPL and the MCP tool list
read the initialized registries and have nothing to hide. The code is `src/features/` and
the gate is one question, `gatedOff()`, asked where each registry takes an entry:
`CommandRegistry.#register`, `OptionRegistry.addSync` and `initArgs()`/`ArgumentList.push`.
Where there is no feature store open -- the toolchain reading a schema with nobody
having decided anything -- nothing is gated, so `sigil build` and `sigil check` see
every declaration.

- **A gate is a string literal, never a predicate.** A build has to read it without
  running the app, as it reads `desc` and `hidden`, and a function would be a gate no
  tool can see. Names are identifiers (`/^[A-Za-z_$][\w$]*$/`) because they are also
  keys in a config path and in a list on the command line. Booleans only: a value with
  more states is ordinary config. `default` is `true` or `false`. `SIGIL_FEATURE_INVALID` covers a malformed declaration, a
  `feature:` that is not a name, and a non-boolean answer from `decideFeatures`; a non-boolean
  config value is a `CLIError` (the app's config rather than the schema, and a message for the
  person who wrote it); and `SIGIL_FEATURE_UNKNOWN` is a
  declaration's `feature:` naming nothing declared -- found when the declaration is built,
  so a typo is a failure on every run rather than a command that is quietly always off -- except in an
  app built with a feature settled off, where an undeclared gate is closed ("A gate that names a
  feature the build took out", below).
- **The order is the environment, then the config, then the app's function, then the
  default, and the first that has an answer wins** (the owner decided that the environment
  always wins). The environment is **one list variable**, `<NAME>_FEATURES`, upper-cased
  from the schema's `name` with anything outside `[A-Z0-9_]` turned into `_`
  (`SIGIL_FEATURES` with no name, `settings.featuresEnv` for another, `false` for none),
  read as `a,-b` with exact names and unknown names ignored. There is **no per-feature
  variable and no `--enable-feature`**: a flag is for the person running a command and a
  feature is for the person shipping the build, and a list variable cannot collide with a
  feature that is called `json` or `debug`. The variable's name is the one thing the
  schema can override, which is what `featuresEnv` is for. An invalid `featuresEnv` reuses
  `SIGIL_SETTINGS_INVALID`, since it is a setting.
- **`decideFeatures` is asked once per `main()` call, before argv is walked, and only if
  something is still undecided.** It is the seam for an account, a remote flag service or a
  file: it may be async, it returns an object of booleans, and an app whose environment
  and config already decided every feature never pays for it. A name it answers that is not
  declared is ignored, one that is not a boolean is `SIGIL_FEATURE_INVALID`.
- **A per-call slot, found through `AsyncLocalStorage` and a `latest` fallback.** `main()`
  opens a slot and `parse()` opens its own when none is open, so a test that calls
  `parse()` directly is a gated parse. Two concurrent `main()` calls do not see each
  other's answers. `latest` is for a reader that lost its async context -- an event
  listener in a full-screen app calling `getFeature()` -- and **`gatedOff()` never uses
  it**: whether a declaration is admitted is decided in the call that is building it or
  not at all.
- **The root entry carries the slot and nothing that settles a feature.** `features/slot.ts` is
  the per-call slot, `gatedOff()` and the three reads, 1,632 B on a path every app takes
  (`FeatureReader` is the interface it asks of a store, and `NO_FEATURES` is an object literal
  of it); `FeatureStore`, the list variable, the config read and `decideFeatures` are
  `features/store.ts` and `features/resolve.ts`, which `parse()` imports only when the schema
  declares `features`. The types are `features/types.ts` rather than `types.ts`, because the
  declaration of `@ttylabs/sigil/renderer` reads `FeatureName` and reaching `types.ts` for it
  put a reference to `NodeJS` in a declaration an app compiles with `types: []`
  (`should refuse a plain object as a context` in `dist.test.ts` is what caught it). The root
  entry's ceiling in `dist.test.ts` moved to 34 KiB for the slot and the checks.
- **Reads are imported calls.** `getFeature()`, `setFeature()` and `listFeatures()` from the
  root and `useFeature()` from `/renderer`, which answers a read-only `Computed`-shaped
  cell (never a bare boolean, which would not follow a change, and never a writable
  `State`, which would be a second way to set one). `run()` is not handed a `features`
  object: it would have been a second way to ask, and one more thing a test of a command
  has to build. `getFeature()` on a name nothing declares is `false`, logged under
  `DEBUG=sigil:features`, and consults neither environment nor config, because a built app
  may have had a feature removed. `setFeature()` is an in-memory override over every
  source; it moves the answer and **not the tree**, so a command gated off when the tree
  was built stays absent until one is built again (a REPL's line builds one per line it runs, while its
  completer's tree is built once when the command line opens).
- **A disabled option's spelling is refused, never passed through.** `allowUnknownOptions`
  turns `--turbo` into `turbo: true`, which would let a gated option be reached by anyone
  who guessed it; so the registry remembers the spellings it declined (`#disabled`) and
  `parseUnknownOptions()` throws the ordinary `Unknown option` for one that no active
  option in the chain claims. It is the same message as for any unknown option, so what
  the error says cannot be used to learn a feature exists.
- **Nothing an end user reads names a feature.** The gate is not in help, the `schema`
  command, the markdown reference, the completion script or an error. `sigil reference`
  resolves from the declared defaults (`gates: 'defaults'`) and prints no name; the
  snapshot is the developer's own file and records every declaration with its gate
  (`gates: 'all'`); the `schema` command and MCP run under the call's own answers
  (`gates: 'current'`: what an agent reads is what this run's user could type), and MCP forwards
  them to the nested `main()` it starts, through `decideFeatures`, so a child agrees with
  its host. A feature that is on shows exactly as it would without a gate.
- **A gate that only the module declares applies once the module loads, and is warned
  about.** A routed command's module is not read until argv matches it, so the gate has to
  be on the placeholder (`feature: 'x'`) or in the `commands.json` entry, where the
  runtime and `sigil build` read it with `readRoutes()` and bake it. A module that says
  `feature` and has neither is still gated -- `loadInChain()` throws `GatedOffError`, a
  `UsageError` with the ordinary `Unexpected argument` message, and completion and
  `commandSurface()` catch it and skip the command -- but it is listed until then, and
  `sigil check` and `sigil build` say so. A gated parent gates its subtree; a gated
  `default` command is not dispatched and the root's `run` or help answers.
- **A `default` gated only by its module is given up after it loads (SIG-1441).** The pass
  that dispatches it has already chosen it, so `dispatchDefaultCommand()` catches the
  `GatedOffError` naming that command and takes it back out of `state.contexts`, `state.cmd`
  and its parent's registry (`CommandRegistry.remove()`), so what runs and what help lists are
  what an inline gated default gives. No argv token is consumed for it, since a default joins
  after the walk, and neither a `parse` nor a `subcommandLoaded` hook fires. Its module's
  `init` hook does run, as it does for an inline declaration, which is built before the gate is
  asked. The error carries the command so that a gate raised by something a load ran (a hook
  that calls `main()`) is not taken for the default's. The `adopted` map is left alone: the
  walk ends there. A spelling the placeholder had taken from a sibling is not handed back; argv
  has been read by then. The REPL's completer removes a command the same way once its load says
  it is gated, default or not. Named outright it is still `Unexpected argument`. The `help`
  command dispatches no default, so where the schema declares features it loads the default of
  the command it describes and gives it up the same way; `help` then fails over a default
  module that will not load, as `--help` does. A gated child that is not the default is still
  listed until it loads, by either.
- **`sigil build` keeps gated declarations and records their gates, unless it was told to
  settle one.** The tree it bakes carries `feature` for a placeholder or an entry (the ninth
  key of `PLACEHOLDER_KEYS`); the app decides at run time which are on. `sigil check` also
  warns about a schema that declares `features` with no `name` and no `settings.featuresEnv`
  (the variable would be `SIGIL_FEATURES`, which every app reads), and about a `feature` it
  cannot read as a string literal.
- **A build settles a feature, and a settled one is fixed for the life of that build
  (SIG-1367).** `"features": { "newDeploy": false }` in `sigil.json` and `sigil build
  --features newDeploy,-legacyAuth` over it, name by name, the flag winning. It is a
  different promise from a runtime gate and not a faster version of one: a runtime-off
  feature can be switched on by the person running the app, and this cannot. The decisions,
  because each looks like something to "fix":
  - **The frozen map is the source of truth, and it is a `define`.** `__SIGIL_FEATURES__`
    (`FEATURES_DEFINE`, `features/settled.ts`) holds the settled names as JSON, written by
    `featuresDefine()` in the toolchain the way `__SIGIL_UPDATE_CHECK__` reaches `check()`: it
    is the one thing that reaches a module the bundle inlined. `FeatureStore` reads it when it
    is built, so `defaultFeatures()` and `environmentFeatures()` are settled too, and a
    settled name answers its value with source `'settled'` over the list variable, the config
    (not even read, so a config value that is not a boolean is no error for it), the app's
    function (not asked) and `setFeature()`, which throws `SIGIL_FEATURE_SETTLED`. A name the
    build did not settle keeps SIG-1366's rules, and an unbuilt app, where nothing replaces the
    identifier and `typeof` is the one operator legal on it, is never settled. Removing the
    tree's gate is an optimisation over this and never the thing that is correct: the build
    that left `settleTree()` out still answered every read and hid the command from help and
    argv, which was checked by building without it. There is no test of that half, because a
    build cannot be asked to skip it; the settle tests pin what the tree loses instead.
  - **The map holds the names settled on and none settled off (SIG-1368).** A name settled off
    is in no byte of the bundle, and the map is a byte of it, so the define is `{"a":true}`, and
    `{}` when nothing is settled on, plus an empty name when anything is settled **off**, which no
    feature can have and which is how a built app knows it was built with one
    (`builtWithSettledOff()`, in a file of its own so that the root entry does not carry the map's reader). The runtime's rule is unchanged and needs nothing for it: a
    name the store does not hold is _undeclared_, which reads `false`, and `setFeature()` of it
    throws `SIGIL_FEATURE_UNKNOWN` -- so a read the build could not fold still answers `false`
    for a name settled off. **The promise is scoped and the docs say what it is.** `sigil build`
    and `sigil package` leave no _recognisable reference_ to a feature settled off, and no module
    behind a settled-off command, in what they write: `bundleOnce()` runs two rolldown transforms
    over the app's own modules (`sigil:feature-declarations`, `sigil:feature-reads`, built by
    `featurePlugins()` and selected by id and by the text `feature`, or by a read's name or the package's own, which is how a
    namespace used as a value is found), and
    anything neither can read is a build **failure**, never a silent leftover. What it does not
    cover is written in `sigil-json.md` under "What the promise does not cover" and each item is
    a decision, not an oversight: a wrapper (`isOn(name)`), `getFeature(variable)` (the runtime
    answers it, `false`), JSON, config and app strings that name the feature, a gated
    implementation imported _statically_ from a module that is not gated (the bundler keeps what is
    statically reachable; write `import()` inside the branch that reads the feature, which the fold
    leaves dead and the bundler drops), the helpers a deleted inline `run` leaves behind, a
    `decideFeatures` body, and code in `node_modules` or in a bundled extension, which is not the
    app's own and is neither rewritten nor read. Nothing scans output bytes: a scan finds a name in
    a comment or a string and cannot tell a reference from one, so the one byte scan is the fixture
    test, whose feature name occurs nowhere else in the repository. A fold is handed what the
    transforms before it wrote -- the template compile, and for the reads fold the declarations
    fold, which deletes lines -- so a failure's line and column are read back through the map
    rolldown composes to the file on disk (`source-map.ts`) before they are reported.
  - **A declaration a settled feature gates is rewritten where it is written
    (`fold-declarations.ts`).** Settled on, the `feature` property is removed -- the declaration
    is an ordinary one. Settled off, a command or an argument is deleted whole, an inline `run`
    included, from the array, the `commands: { ... }` map or the `add()`/`push()` call it is an item of (a
    `command({ ... })` or a TypeScript wrapper is climbed through; any other call is not, since it may
    do something besides carry the literal, and an `add()` or a `push()` given several arguments is
    refused rather than voided whole). An entry of a map held by anything else -- a variable, a helper call --
    fails the build, because the build cannot tell a `commands` map from an `options` map there, and
    deleting an option frees its spelling. So does an `add()` or a `push()` on a registry not called
    `commands` or `args` -- `opts.add()` from `hook({ options: opts })`, a registry in a variable, one a
    call returns -- for the same reason: the receiver's name is the only thing that says which
    registry it is. A call taken out is written as `void 0`, so only where nothing
    reads what it returns -- a statement of its own, the operand of an `await` that is one, or an
    arrow function's body that is a `.forEach()` callback. Anywhere else (`.then(done)`, a `const`, a
    length, a `.map()` callback) the build fails naming
    the place, since a stand-in would build and then throw or be `undefined` when the hook runs, and
    `(void 0)` opening a statement would continue a line with no semicolon. **An option is the exception: it is kept as `{ feature: false }`**
    beside what spells it -- `format`, `name`, `alias`, `negate` and any spread, copied as written,
    since the registry refuses an option's spellings and destination from the whole declaration. An
    option is a value in an `options` map whatever its key (a bare word declares `--word`), what an
    `options.add()` is given, and what has a `format`. Deleting one
    frees its spelling and an undeclared spelling is read as a value -- `--turbo` would arrive as
    `turbo: true`, the one way an end user could reach what the feature turned off, and the rule
    SIG-1366 wrote ("a disabled option's spelling is refused") would break in a built app. So
    `gatedOff()` answers `true` for a `feature` of `false` before it looks at a name or a mount: it
    is a build's answer and not a gate, and it names nothing. A settled-on feature's entry in
    `features` is **kept**, because deleting it makes the name undeclared and a read the build could
    not fold would flip to `false`; a settled-off entry is deleted with the schema's other
    references, and a name settled off whose entry was in no module the build rewrote is a failure, which is also the
    answer for a schema that is not a module of the app's own (a re-export from outside its root): left
    declared, the name would be one the person running the app could switch on. A `feature` in any
    object literal that names a settled feature is read as a declaration, so a record of the app's own
    that happens to hold one loses it, or fails the build where it is settled off and cannot be
    deleted; the name is the app's own and is not a collision that has been found.
  - **A gate that names a feature the build took out is closed at run time, not an error.** A
    module the build does not rewrite -- a dependency, a shared helper outside the root -- may still
    declare `feature: 'x'` for a name this build settled off, and the schema no longer declares it:
    `gatedOff()` answered `SIGIL_FEATURE_UNKNOWN`, which crashed a command that was open. In an
    app built with a feature settled **off** (`builtWithSettledOff()`: the define carries an empty
    name) an undeclared name in a gate is a gate that is closed, which is what the build would have
    made it. An unbuilt app keeps the error, and so does a typo in a build that settled names on and
    took none out; a typo in one that did is closed and not reported, which is the price. A
    hand-written `feature: false` on any declaration reads the same as a build-written one: closed.
  - **A read of a settled feature is a constant (`fold-reads.ts`).** `getFeature('x')` is the
    boolean, and so is `useFeature('x').get()` -- a cell is an object no bundler evaluates, so
    a branch guarded by `.get()` on one kept its `import()` and shipped the module behind it; any
    other `useFeature('x')` is a `new Computed(() => v)`, imported from
    `@ttylabs/sigil/signals` under a prefix `choosePrefix()` chose, the way the template compile
    adds its runtime import, which is still a constant but guards nothing the bundler can drop; `setFeature('off', v)` keeps its call and loses its name
    (`setFeature('', v)`), so it still throws, still evaluates `v`, and names nothing. A
    `setFeature` of a name settled **on** is left as written, and the runtime throws
    `SIGIL_FEATURE_SETTLED` for it as it did. A read is recognised through `importBindings()` and
    `calleeName()` (the namespace form too), and its literal through `literalString()`, so there
    is one reader of an import and one of a string in the toolchain.
  - **What the build cannot read, it refuses, and only while something is settled off.** One
    `DiagnosticError` after the bundle is written and undone, naming the file, the line and the
    column: a `feature` that is not a string literal (a variable, a call, an accessor), or one a
    spread or a computed key after it may replace, or a spread that may carry one into an object
    that declares a command, an option or an argument; a `features` block that is not an object
    literal, has a spread or a computed name, is written more than once in the schema (the last
    runs, and an earlier one the build left would still name what it settled off), or a second
    schema that declares one; a declaration
    the build cannot delete (held in a variable, passed to a call, a module's own `export default`);
    `getFeature`, `useFeature` or `setFeature` used as a value, or re-exported; the sigil
    namespace used as a value or read through a computed key; `require()` or `import()` of the
    package in a module that names a read; and a callee the build cannot resolve to the import
    that is given a literal naming a name settled off. The first selector is textual -- a module
    that never contains the word `feature` cannot carry a `feature` in from a spread, which is
    why the spread check is limited to modules that say it. `export * from '@ttylabs/sigil'`, `export * as ns
    from` it and `export { ns }` of a namespace import are errors too: a call made through a
    re-export is one the build cannot see. A `feature` written twice in one declaration is, because
    the later one runs and the build must not take the first.
  - **A module's own gate cannot be settled off.** A command module whose `export default`
    carries `feature` is the module the placeholder routes to, and deleting it from inside would
    leave a placeholder that loads nothing. The build fails and says to put the gate on the
    placeholder or in the `commands.json` entry, which is the one that deletes the route and its
    module. Settled **on** it is dropped like any other. This also removes the SIG-1367 behaviour
    where such a gate was answered from the settled value at run time.
  - **Only the app's own modules are rewritten or checked** (`ownedBy()` in `bundle.ts`:
    `isAppsOwn()`, not a bundled extension's module or scope). A dependency's own `feature` key is
    its data, and a bundled extension's schema declares features of its own.
  - **Sourcemaps drop `sourcesContent` when anything is settled off.** The map is where the
    original source -- the name, and the code the fold removed -- would otherwise be embedded
    (`sourcemapExcludeSources`).
  - **`settleTree()` settles the baked tree and nothing deeper.** A command gated by a feature
    settled off is deleted with its subtree, so no `load: () => import(...)` is printed and
    its module is not in the graph; one settled on loses its `feature`. The gate is the one
    on a placeholder or in a `commands.json` entry, which is the only one a built tree has.
    `bundleOnce()` applies it to the tree it is given, so the extension plan, the generated
    entry and the shared form of an extension all see the one tree.
  - **The setting is an object of booleans, read strictly** (`readFeatures()` in `config.ts`):
    a string is refused where every other key coerces one, because it is the one setting a
    build cannot take back, and a name is held to `FEATURE_NAME`. It is not in `CONFIG_SCHEMA`,
    whose vocabulary cannot type a map with names of its own, and a `type: 'json'` entry would
    have parsed a string into one; `FREEFORM` lists it for the guide's test. `FEATURE_NAME`,
    `parseFeatureList()` and the define's name are `internal/toolchain` exports, so the flag is
    read by the list variable's own parser and there is one definition of each.
  - **A settled name the schema does not declare fails the build, and `sigil check` reports
    it** (`checkSettled()`), as does a `features` block the build cannot read as an object
    literal while there is a name to check against it (`readDeclaredFeatures()`): the answer
    that lets a typo through is the one this exists to refuse. The schema is read only when
    something is settled. A flag's name that is not an identifier is refused by the flag.
  - **`sigil package` settles exactly as `sigil build` does.** It bundles the app itself with its
    own `bundleApp()` call, which is where the define and `settleTree()` run, so it reads the file
    and the `--features` flag through the same `readSettled()`, checks them with the same
    `checkSettled()` (an undeclared name fails the package before anything is bundled or a runtime
    fetched), passes `settled.values` as `features` and says the same note -- one definition, not a
    copy. It is the ESM path and the CommonJS single-file one alike, because both are one
    `bundleOnce()`. The first version of this ticket settled in `sigil build` alone and warned from
    `package` (`featuresIgnored()`, gone), on the reading that `package` consumes the build's output;
    it does not, and an author who settled `legacyAuth` off to be certain of it would have shipped it
    in the binary. `should leave a settled-off routed module out of a CommonJS binary` and its ESM twin
    in `package-command.test.ts` are the guard, each against a control package that keeps the marker;
    `should fold a settled-off feature out of a CommonJS binary` and its ESM twin hold the SIG-1368
    half, the name and every marker absent from the binary's bytes.
  - **An extension is not settled, and says nothing.** A host applies no gate inside a mounted
    extension (SIG-1366) and the shared form leaves the runtime external, so the define replaces
    nothing there; settling still edits the tree it bakes, and that is all it does. Documented
    in `sigil-json.md` and not warned about; it is a follow-up, with `sigil reference`, which documents the
    declared defaults and so lists a command this build left out.
  - **`--features` is in the command line, so it reaches turbo's hash with it, and
    `sigil.json` and `sigil.jsonc` were already `inputs` of every task that builds**
    (`should hash every file a build command reads` in `packages/cli/test/cli.test.ts`).
- **A refused option is refused by its destination too.** `--dryRun` and `--dry_run` write the
  destination `--dry-run` did, so the registry keeps `camelCase(name)` of each option it
  declined beside the spellings, and `isDisabledSpelling()` refuses either -- unless an
  active option in the chain owns the spelling or the destination (`-v, --verbose` beside a
  gated `--quiet` that shares `verbose`), in which case the active declaration wins.
- **A mounted extension's gates are not applied, and its `features` are not read.**
  `gatedOff()` answers `false` inside a mounted extension's build (`mountChains`): the
  extension's schema declares features the host's does not, so refusing would make a working
  app unmountable and would print a feature name to the end user, and a host feature of the
  same name must not silently govern it. Failing open is the documented answer; per-extension
  stores are a follow-up.
- **What is built with no `main()` call is gated by the declared defaults, and by the host's
  answers when there is a host.** `openCommandLine()` takes the host's store when it declares
  every name the schema does and `environmentFeatures(schema)` -- the defaults with the list
  variable pinned over them, which is what a line's own `main()` reads -- otherwise, and runs its imports in
  that store so a command loaded later is gated too. `commandSurface(.., { gates: 'current' })`
  falls back to the defaults outside a call or under a store that is not this schema's, and the REPL forwards what the host decided to
  each line's own `main()` through `decideFeatures`, which ranks below a variable that pins the
  feature, so a host's `setFeature()` against a pinned variable is not carried to a line. Completion scripts generated outside any
  `main()` still see everything (the toolchain's reading), which is a follow-up.
- **`currentFeatures()` is the call's own store, else the newest one still live.** Calls end in
  any order, so the fallback is a list a store leaves wherever it stands rather than one
  variable restored on exit.
- **A config value that is not a boolean is a `CLIError`.** It is a message about a file the
  person running the program may have written, so it is printed without a stack, and exits 1.
- **A module-only gate differs from a placeholder gate in two places an end user can see.**
  The command is listed until the module loads, and "Did you mean" and `help <command>` can
  answer differently for it (the module is read to answer). Put the gate on the placeholder or
  in `commands.json` where either matters. The module's gate is checked even when the
  placeholder names a different feature, so such a command is listed by the placeholder's
  feature and refused by the module's -- listed, then `Unexpected argument`. `sigil build`
  and `sigil check` warn about that: `RoutedBy.gated` carries the name the placeholder or the
  entry declares, not only whether there is one, and the warning fires when the module's
  differs or cannot be read. It was a boolean, which any gate on the route silenced.
- **Not done, and why.** The type of a `feature:` is `FeatureName`, which is `string` until
  an app augments the empty `FeatureNames` interface, so a typo is the runtime's
  `SIGIL_FEATURE_UNKNOWN` and not the compiler's; inferring the names from the sibling
  `features` literal needs the const-generic work `command()` already does for options and is a
  follow-up. A nested `main()` inherits the host's answers only through MCP; a command
  composing another app passes its own `config` and `decideFeatures`. A schema with `features`
  and no `commands` is not checked for the missing `name` by `sigil check`.
  `test/features/features.test.ts` pins the behavior; the end to end for a built app,
  against the source app, is `a command behind a feature is baked with its gate` in
  `packages/cli/test/build-command.test.ts`.

### Type inference

- **`src/infer.ts` is `initOption()` and `initArg()` written again in the type
  system.** That is the cost and there is no way around it: knowing that
  `'--port <n>'` with `type: 'int'` produces a non-optional `port: number` means
  reading the format string the way the parser reads it. The rules there move
  when those functions move, and `test/infer.test.ts` pins the pairs that are
  easy to get wrong -- including negative cases, since `unknown` and `any`
  satisfy any assertion and would otherwise make the whole file vacuous.
- **Inference happens at a call, not at a literal.** A nested object literal is
  checked against the declared type of the property it sits on, and checking does
  not re-infer that type's parameters. So `command()` is a function rather than a
  type: a bare literal inside `commands` keeps `Record<string, unknown>` and a
  wrapped one gets the narrow `argv`. Wrapping is optional and per command.
- **Anything wide contributes `Record<string, unknown>`, and that is deliberate.**
  An index signature in an intersection makes every key on it `unknown`, which is
  the honest answer when nothing was narrowed. `any` is checked first and counts
  as wide -- it arrives through `AnyCommand`, and left alone it satisfies the
  tuple walk and recurses on itself forever.
- **`AnyCommand` is `Command<any, any>`, not the wide defaults.** A command
  whose `run` takes a narrow `argv` is not assignable to one whose `run` takes a
  wide one, because a function parameter is contravariant, so every `commands` map
  would reject its own contents.
- **`choices` is `readonly unknown[]`.** `as const` is what produces a literal
  union, and a readonly array was not assignable to `unknown[]` -- which silently
  failed the constraint and made the whole declaration read as wide.
- **`complete` is typed on the declaration and read by inference in one place
  (SIG-753).** `Option.complete` and `Argument.complete` are `CompleteSource` in
  `types.ts`, which is what makes a source's `ctx` typed in an `args` entry written
  inside `command()`. `IsFlag` reads the format's hint alone since SIG-1154, and
  `initOption()` refuses a source on an option whose format has none: `'--name [n]': { complete }`
  is a valued option and `argv.name` is `string | undefined`. Nothing else in inference
  looks at it -- a source narrows no type, since it suggests and the value is whatever
  was typed. Pinned by `should read a complete source through a valued option` in
  `test/infer.test.ts`, which asserts the type and parses argv to confirm the two agree.
- **Nothing in `src/infer.ts` imports anything.** The rules read the shape of a
  declaration rather than its declared type, so `types.ts` imports it without a
  cycle.
- **The inference does not decide whether a schema is valid.** A variadic argument
  that is not last, `type: 'count'` on a valued option, and a format the parser
  rejects such as `'---triple'` are all things it throws on, and the types describe
  them as though they had worked. Validity is the parser's to report, with a
  message that says what to do; a type error would say less, and the code never
  runs either way.
- **A command's own declaration is typed and everything else in `argv` is
  `unknown`.** `InferArgv` intersects what it read with `Record<string, unknown>`
  rather than merging it: a merge would spread the index signature over the
  declared keys and make those `unknown` too. The keys it cannot see are the ones
  the commands above declared, which do resolve at runtime -- a command is typed at
  its own `command()` call and nothing there knows where in the tree it will be
  mounted -- so an error about a value that is genuinely there would be the wrong
  answer. A command that wants them typed spreads the group into its own options,
  and pays for it by shadowing what is above and moving those rows out of
  `Global options`.
- **A destination two sources share is merged, not intersected.** An `&` of a
  `boolean` and a `string` on one key is `never`, a key nothing can be assigned to,
  and an option and a positional argument of the same name really do both write to
  one destination. A shared key holds the union and is always there if either
  source fills it.
- **A declared `format`, `name`, or `hint` is read**, because `initOption()` reads
  all three and each changes the answer: a `format` wins over the key it was
  written under, a `name` wins over what the format would have named, and a `hint`
  renames the one a format carries (it cannot add one since SIG-1154).
- **A default fills a destination whatever else was said**, including alongside
  `required: false`, which stops the parse demanding the option without stopping
  the fallback filling it. `default: undefined` is not a default -- `applyFallback()`
  skips it.
- **The rules that are easy to get wrong, and are therefore pinned by a test that
  also parses argv to confirm:** `choices` on a format with no hint is refused (SIG-1154), where it used to
  make the option _valued_ rather than a flag; an empty `choices` list is `never`, because
  the parser rejects every value against it; `required` written out wins over what
  `<>` or `[]` implied, in both directions; only a _flag_ is negated and only when
  `negate` is not `false`, so `'--no-cheese [type]'` lands on `noCheese`; the first
  part of a format that is a long name or a bare word names the option, so position
  decides it and `'verbose, --all'` is `verbose`; a dual option is one destination
  holding either value and is optional, because the negated flag's implied default
  gives way to its valued twin; a pair of _flags_ on one destination is always set,
  because the positive one's default still applies; an optional argument before a
  required one is promoted; and `multiple`, `required`, `type`, and `choices`
  written out on an argument object are all read.

- **A `transform` is `(value: any, state) => unknown`, and a data type keeps its
  names visible without refusing a widened string (SIG-1105).**
  `Transformer` was `<T>(value: T, state) => Promise<T | unknown>`, which refused
  the plain function the docs write -- `(v) => String(v).toUpperCase()` -- and
  every parameter annotated narrower than `T`: `async (v: string) => v.trim()`
  failed with TS2322 against the built declarations, in a repository whose own
  option transforms were all `async` with an unannotated parameter, or threw, and
  so never wrote a synchronous one that returns a value or one with a narrowly
  annotated parameter. The parser awaits what it
  returns (`parse.ts`, once per use for an option and once for the whole array of a
  variadic argument), so a synchronous function was always meant to work. The value
  is `any` and not `unknown` because a parameter is contravariant: `(v: string) =>`
  is assignable to `(value: any) =>` and not to `(value: unknown) =>`. What it is
  handed is the declared type's _input_, which is not always a string: a flag's
  transform receives a boolean and a counter reached with a value a number, so
  `(v: string) =>` on a flag type-checks and throws. The `any` is what makes the
  annotation unchecked, and the annotation is the author's to get right.
  The result is `unknown`: the destination's type is the declared `type`'s, and
  `src/infer.ts` never reads a `transform`. Two call shapes that compiled against
  the old type do not now -- `tr(v, s).then(...)` (the result is `unknown`) and an
  explicit `tr<string>(...)` -- and nothing in the repository makes either; every
  function assignable to the old type is assignable to the new one. A function that returns `undefined`
  leaves the value as it was, as the parser has always done. `DataTransformer`,
  exported and read by nothing, is gone. Pinned in `test/transform-types.test.ts`,
  which fails `pnpm type-check` and not the runner, as the `routing.test.ts` pin
  recorded in the root `AGENTS.md` does.

  `type?: OptionDataType | string` collapses to `string`, so the names stop
  completing, and it is now `OptionDataType | (string & {})` (and the argument's
  likewise), which keeps them. **It is not narrowed to the names alone, though the
  runtime refuses every other one and the ticket's first choice was to**, and the
  reason is a measurement rather than a preference: with `| string` gone, an
  options object kept in a variable without an annotation widens `type: 'int'` to
  `string` and stops type-checking where it is passed on. That is not a corner.
  It is `export default { options: { '-v, --verbose': { type: 'bool' } } }` --
  the entry `sigil new` writes, and the shape `getting-started.md` and
  `extensions.md` show -- imported by `dev.ts` and handed to `main({ schema })`.
  Narrowed, the getting-started guide's own TypeScript fails `tsc` at `dev.ts` (six
  errors across the two guides; `guides.test.ts`), and so did the scaffold's tests
  in TypeScript, and so would the first option anybody added to a generated app --
  with an error that names neither the option nor the fix, where the runtime's
  `unsupported data type "integr"` names both. About ninety declarations in this
  suite widened the same way. Catching the misspelling at `tsc` is worth that only
  once the guides and the scaffold write `export default { ... } satisfies Schema`
  (`sigil build` reads through `satisfies`; `packages/cli/src/build/literals.ts`),
  and that is a change to what `sigil new` writes and what the guides teach, which
  a types ticket does not carry. So `type: 'integr'` still type-checks and is still
  refused when the declaration is initialized; the follow-up is the `satisfies` and
  then the narrowing.

  One limit this found and did not cause, **fixed by SIG-1151 (below)**: an
  **unannotated** parameter in an
  `args` entry's `transform` -- `args: [{ name: '<n>', transform: (v) => v }]`
  inside `command()` -- makes the entry context-sensitive, TypeScript fixes `A` at
  its default before the entry is read, and no argument is inferred (`argv.n` is
  `unknown`, and the entry is refused as `undefined`). It is the same against the
  old `Transformer`, so it is not this change, and an annotated parameter
  `(v: string) =>` is not affected. An option's `transform` was recorded here as
  unaffected, and that was wrong under `noImplicitAny` (SIG-1136, below).

  **An unannotated `transform` parameter compiles under `strict`, in an option of a
  `command()` call and of a command under `Schema.commands`, and in an argument of the
  latter (SIG-1136).** SIG-1121 turned `noImplicitAny` on and the claim above was
  false for an option: `command({ options: { '--p <n>': { type: 'int', transform:
  (v) => ... } } })`, the method form `transform(v) {}`, and a command written under
  `Schema.commands` were each TS7006. Measured under the package's own strict
  tsconfig, which is the scaffold's, and the cause is two things rather than the one
  the ticket guessed. In a `command()` call the arrow is context-sensitive, so
  TypeScript infers `O` from everything but the arrow and then contextually types the
  arrow from that inferred `O`, whose `transform` member has no signature to give --
  `Option` and `Transformer` were never consulted, because the constraint is only a
  fallback for a parameter with no candidate. The call's parameter is a union of two
  `CommandDeclaration`s for that reason (SIG-1168). The constituent `O` is inferred
  from spells `options` as `O`. The other intersects `{ options?: OptionDeclarations }`,
  which puts the constraint back as a contextual type and is not where `O` is inferred
  from, which `infer.test.ts` and the `argv` assertions beside the new tests confirm
  for a free-standing call. Under `Schema.commands` there is no generic at all: the value is checked
  against `AnyCommand`, which is `Command<any, any>` on purpose (see its docblock), and
  `options` on that is `any`, a contextual type for nothing. `Command.options` is
  `0 extends 1 & O ? OptionDeclarations : O`, and `Command.args` is the same over `A` (and, for a parameter that is not `any`, the wide
  list beside it since SIG-1151), so `any` reads as the wide declaration and every other
  parameter is itself. Two source
  compatibilities move with it and are accepted: `AnyCommand['options']` (and
  `InternalCommand['options']`) was `any` and is `OptionDeclarations | undefined`, so
  `cmd.options!['--x'].type` is now an error that narrowing fixes; and in generic code
  `Command<O>['options']` is a deferred conditional, not assignable to `O | undefined`
  (writing `{ options: o }` to a `Command<O>` still compiles). Nothing in the workspace
  trips either. Narrowing `AnyCommand` to `Command<OptionDeclarations, any>`
  was tried first and does not work: a command with a narrow `run` is not assignable to
  one whose `run` takes the wide `argv`, which is the reason for the `any`.

  **The parameter is `any`, and it is not typed from the declared `type`,** which was
  the ticket's first wish. `type: 'int'` describes what the option lands on _after_
  coercion, and a transform runs _before_ it: the value is the string argv wrote, so
  `(v) => v * 2` on an `int` is a string times a number, and a `number` parameter
  would be a type that is wrong at run time. Typing it from the raw input instead --
  `string` for a valued option, `boolean` for a flag, a number for a counter -- is
  honest, and is a breaking change for every transform that reads a property of an
  `any` or annotates something wider. It was not done here, and SIG-1154 does it for the
  cases a type can read (below); `any` is what `Transformer` said until then. Pinned in `test/transform-types.test.ts`
  ("an unannotated transform under strict"): `pnpm type-check` is what fails, and
  reverting either half fails it on the lines that half serves.

  **A `command()` under `Schema.commands` infers its options and its arguments, and an
  `args` entry's unannotated `transform` has a type (SIG-1151).** Two limits SIG-1136
  recorded, and they are two causes rather than one inference order, so it took two
  changes. Reproduced under the package's strict tsconfig, which is the scaffold's:
  `command({ options: { '--port <n>': { type: 'int' } }, run({ argv }) { argv.port } })`
  as a value of `Schema.commands` made `argv.port` `unknown`, and `number` free-standing
  or with `args: []` added.

  The first is the **return type**. A call under `Schema.commands` has `AnyCommand` as
  its contextual return type, TypeScript reads a return type's context as an inference
  site, and `A` -- which a command with no `args` gives nothing to infer from -- took
  `any` from it; one `any` part makes the whole `argv` wide (`InferArgv`). `args: []`
  worked because it gave `A` a candidate of its own. So `command()` returns
  `Command<Uninferred<O>, Uninferred<A>>` (below), which stops the context being an inference site
  for either parameter and leaves every candidate read from the argument as it was. The
  body casts to that type: `Command<O, A>` is not assignable to it, because the
  `InferArgv` it carries is a deferred conditional over a generic that `Uninferred` makes a
  different one.

  The second is the **contextual type of an `args` entry**. An entry holding an
  unannotated `transform` is context-sensitive, so `A` has no candidate when the arrow's
  parameter is typed, the default `[]` stands in, and its element 0 is `undefined` --
  the entry was refused and `v` was TS7006. `Command.args` is now `A | readonly (string |
  Argument)[]` (the wide list alone for `AnyCommand`, as before), so the entry has a
  contextual type, and `A` is still inferred from the entry once its arrow has one:
  `argv.n` is the argument's own type. The intersection `command()` uses for `options`
  does not work here and was tried first: intersected with `[]` the element is `never`.
  What changes for a reader is that `cmd.args` on a command with a narrow `A` reads as
  the wide list as well, and nothing in the workspace reads it that way. The parameter is
  still `any` here (SIG-1154 types it, below), so this adds a type
  where there was an error and does not type the value.

  `argv` inference is unchanged where it already worked: every `infer.test.ts` assertion
  passes untouched, and the new "a command declared under Schema.commands" block there
  repeats int, `choices`, `multiple`, a negated flag, a counter, a spread group, an
  `as const` declaration, arguments with and without options, and a command that
  declares nothing, under `Schema.commands`. Sabotaged both ways: with the return type
  `Command<O, A>` 11 errors in `infer.test.ts` (`got: unknown`) and 1 in `transform-types.test.ts`, and with `args`
  narrowed back to `A` 16 in `transform-types.test.ts`.

  Three things the review of it found; the first two are changed and the third is recorded. **The return type is
  not the built-in `NoInfer`**, which is TypeScript 5.4 and would be an unresolved name in
  the declarations of an app on the 5.0 to 5.3 that `@ttylabs/cli`'s peer range allows; it
  is `Uninferred<T>`, `[T][T extends unknown ? 0 : never]`, written in `command.ts`, which
  does the same and is the type itself for a type that is not generic, so `typeof held`
  shows `Command<{ ... }, readonly ["<entry>"]>` with no wrapper. **A `command()` that
  declares neither options nor args is assignable to a `Command`-typed slot (SIG-1171).**
  SIG-1151 left `const c: Command = command({ run() {} })` unassignable: it used to take
  the wide parameters from the return context, which is the mechanism removed, and
  `Command<{}, []>` is not `Command<wide, wide>` because `Command` is invariant in `A`.
  The return type below assigns it again without giving that context back.
  The two public places that took one -- `CommandRegistry.add()` and what `initCommand()`
  reads -- take `AnyCommand`, which is what its docblock says it is for, and a variable
  that holds a command whatever it declared is annotated `AnyCommand`. A command with
  options or args in those slots was already refused, so this is the last of the same
  class and not a new one. **`Command.args` now takes any list beside `A`**, so
  `const c: Command<{}, ['<a>']> = { args: ['<b>'] }` compiles where it did not; it is
  only reachable with explicit type arguments or an annotation, since an inferred `A`
  comes from the list itself, and the runtime reads the list, not `A`.

  **On TypeScript 5.0 a `command()` with `args` inferred `string[]`, and the floor
  stays 5.0 (SIG-1155; it moved to 5.4 with SIG-1154, below).** `@ttylabs/cli` accepts `>=5.0.0`, and on 5.0.4
  `command({ args: ['<entry>'], run({ argv }) { argv.entry } })` made `A` `string[]`
  and `argv.entry` `unknown`, where 5.1.6, 5.2.2, 5.3.3, 5.9.3 and 7.0.2 infer
  `readonly ['<entry>']`. It predates SIG-1151: SIG-1151's second review saw it on
  the declarations of SIG-1136, and the cause was in neither change. **The cause is
  `Command.args`, which is a conditional on `A`** (`0 extends 1 & A ? wide : A | wide`,
  SIG-1136's `any` check), **and 5.0 reads a `const` type parameter through a union and
  not through a conditional**: the array literal's contextual type is the conditional, 5.0
  does not see `A` in it, the literal is not read as `const`, and `A` is its widened
  type. The suspect in the ticket, a mutable-array constraint, is not it: the constraint is
  already `readonly`. Bisected on 5.0.4 with a reduced `interface C<A> { args?: ... }` and a
  `const A` function: `A`, `A | wide` and an intersection with `{ args?: A }` (which is worse,
  `string[]` on 5.1 as well) against the conditional, alone, with and without `Uninferred`
  on the return. Only the conditional loses it, and an `options`-only
  command already inferred correctly on 5.0.

  The fix is that `command()`'s **parameter** no longer goes through the conditional.
  `Command`'s body is now `CommandDeclaration<O, A, Args>`, which takes the type of `args`
  as a third parameter; `Command<O, A>` extends it with the conditional, so every
  `Command<O, A>` is the type it was, hovers, annotates and prints exactly as before, and
  `command()` takes `CommandDeclaration<O, A, A | wide>`, where `args` is the plain union
  5.0 sees through. A third type parameter on `Command` itself was tried first and works,
  and prints `Command<{}, readonly ['<entry>'], readonly (string | Argument)[] | readonly
  ['<entry>']>` for every command in every app, which is why it is not the fix.
  `CommandDeclaration` is not for an app to write, and since SIG-1237 it is not exported
  from the package either: it lives in `src/command-declaration.ts`.

  **Measured, before and after, on 5.0.4, 5.1.6, 5.2.2, 5.3.3 and 5.9.3** (7.0.2 is the
  repository's own, and every assertion in `infer.test.ts` and `transform-types.test.ts`
  runs on it): a probe of twenty-odd `command()` calls -- args alone, with options, with
  object entries, `as const` and a `const` list, an unannotated `transform` in an entry,
  and the same under `Schema.commands` and assigned to `AnyCommand` -- with the type of
  every `argv` member read back as a diagnostic, and the `.d.ts` each version emits for it.
  After the change **5.1, 5.2, 5.3 and 5.9 are byte-for-byte what they were**, apart from
  the path of the import and the one shape the next paragraph records; 5.0 now reads the
  same as 5.1 (the tuple, `string`, `string[] | undefined`, `number`), which is the whole
  of what changed on 5.0. What 5.0 through 5.2 still
  differed from 5.3 on, and this did not touch, was the `options` map: an option's
  `choices` was `string` rather than the literal union and the declaration was not
  `readonly` before 5.3. That difference is SIG-1168, below, and it is closed there.
  **Raising the floor was
  not needed, and `NoInfer` is still 5.4**: the floor would have to reach 5.4 to
  replace `Uninferred`, a separate decision and not one this made.

  **Two things the review of it found.** The explicit-`any` limit is closed by SIG-1170,
  below. The other was that `CommandDeclaration` was public
  from the package root, through `export * from './types.js'`, and is what a hover on
  `command(`'s parameter now names where it named `Command<O, A>`; SIG-1237 found no
  emitted declaration or error that names it and moved it out of the exported file. Whether a version reads
  `const` through a conditional depends on the conditional: a distributive
  `A extends unknown ? A : never` also gives `string[]` on 5.1 and 5.9, while
  `[A] extends [never] ? ... : A` and this one give the tuple there, so an edit to
  `Command.args` cannot assume 5.1 reads through a conditional.

  **Pinned by the suite, in two ways (SIG-1169 is the second).** `infer.test.ts` runs under
  one TypeScript, so what it pins is the thing that differs, which any one TypeScript can
  see, and the 5.0 inference itself was a measurement recorded above until SIG-1169 added a
  test that compiles with 5.0.4 (the entry after
  SIG-1168's). The first pin is: `command()`'s parameter has `args` as `A | wide`, asserted
  through an instantiation expression over a generic `A`, where the conditional stays
  deferred and is not the union. Sabotaged by writing the parameter `Command<O, A>` again:
  `pnpm check` fails on that assertion (and on nothing else), while the tuple assertion
  beside it still passes, which is what says it needs the first.

  **An explicit `any` for the arguments types an unannotated `transform`, on one
  signature (SIG-1170).** `command<X, any>({ args: [{ name: '<n>', transform: (v) => v }] })`
  was TS7006 on 5.0.4, 5.1.6, 5.2.2, 5.3.3, 5.9.3 and 7.0.2. `args` is `A | wide`, and
  `any | wide` is `any`, which gives the arrow no contextual type; `Command<O, any>` used
  to take the conditional's wide branch, and that conditional is exactly what SIG-1155 took
  off the parameter so 5.0 would see `A`. Putting it back over the one property widens a
  tuple to `string[]` on 5.0 (measured again for this ticket). Intersecting the parameter
  with `{ args?: wide }` does the same on 5.0, 5.1 and 5.2, and `any & wide` is `any`.

  The parameter is a union of two declarations, not of two property types. The first is
  SIG-1155's, `args` as `A | wide`. The second is the same declaration with `args` as the
  wide list alone. `any` absorbs a union or an intersection of the property, and it does
  not absorb a union of two object types, so when `A` is `any` the first constituent's
  `args` is `any` and the second is still the wide list. The arrow is checked against that
  list, and `v` is `any`, which is what an unannotated transform has been since SIG-1105.
  Read back off the union, `Parameters<typeof command<{}, A>>` still has `args` as
  `A | wide | undefined` -- the two property types simplify to that -- which is what
  `infer.test.ts` pins, and 5.0 still infers the tuple. The constituent order was swapped
  and measured; the emitted types and the errors below did not move, so it is not
  load-bearing the way an overload's order is.

  An overload was the first form that typed the `any` call, and the review of it is why
  this is not one. With two signatures every failing call fails both, and TypeScript 5.0
  through 5.9 reports TS2769 on the callee, leading with the first signature's `never`,
  so the error leaves the property: `desc: 42` was `(5,3) TS2322` on the property and
  became `(2,18) TS2769` on `command`, and the `@ts-expect-error` on the property was
  unused. The same for `hidden: 'yes'` and `args: [1]`. TypeScript 7.0.2 reports the last
  signature's error at the original position, which is why `pnpm check` did not see it.
  A generic passed as a value is not instantiated per call either:
  `[{ args: ['<a>'] as const }].map(command)` was `Command<{}, readonly ['<a>']>[]` and
  the overload made it `Command<OptionDeclarations, readonly (string | Argument)[]>[]`,
  on 5.0.4, 5.4.5, 5.9.3 and 7.0.2, with no error. Nothing in the repo writes that call.
  Both go away with the one signature, and the callback is pinned in `infer.test.ts`.

  Forms that do not type the arrow without hiding `A`, measured beside it: the conditional
  `0 extends 1 & A ? wide : A | wide` as the whole parameter (`string[]` on 5.0);
  `(0 extends 1 & A ? never : A) | wide`, so `A` sits only in the false branch (`string[]`
  on 5.0, and on 5.4 the tuple is back); that conditional intersected onto the `A | wide`
  signature (the `any` call is still TS7006 on 5.0 and 5.4, while the tuple survives);
  a third type parameter for the list (`A` stays `[]`). On 5.0.4, 5.1.6, 5.2.2, 5.3.3,
  5.4.5, 5.9.3 and 7.0.2 the union's emitted types for the same probe -- the tuple, the
  object entry, the mixed list, a spread of `any`, `command(any)`, no `args`,
  `command<{}>`, and `.map(command)` -- match the single signature from before this
  ticket, and the `any` call types `v` and `state`. A wrong `desc`, a wrong `hidden` and
  a number in `args` are the same TS2322 on the same property as that signature, not an
  error on `command`.

  **`A` left at its default was already typed.** `command<{}>({ args: [{ transform: (v) =>
  v }] })` specifies the options parameter and leaves `A` at `[]`. `[] | wide` does not
  collapse, and the entry is checked against the wide list, so `v` has a contextual type.
  That holds on the same versions, before this change and after it. The limit SIG-1136
  recorded -- an unannotated entry is context-sensitive, so `A` is fixed at `[]` before the
  entry is read -- is the one SIG-1151 closed with the union; it was re-measured here rather
  than found open. Pinned beside the `any` case in `test/transform-types.test.ts`. The
  second of those tests was already typed and is pinned so it stays so. `pnpm type-check`
  fails the first: deleting the wide-list constituent is TS7006 on the `any` lines and
  leaves the `command<{}>` lines, and the tuple assertion, compiling.

  **The parameter signature does not fix a `Command` annotation, and it is the wrong
  layer for it.** `const c: Command = command({ run() {} })` was still an error after
  the union: the call returned `Command<{}, []>`, and `Command` is invariant in `A`, so
  `[]` is not the wide list. Returning the wide `Command` from the call's own context
  is the mechanism SIG-1151 removed, because that context is where an unconstrained `A`
  became `any`. The fix is the return type, below (SIG-1171). A slot that holds a
  command whatever it declared is still `AnyCommand`.

  **A `command()` that declares nothing is assignable to `Command`, to `Command<{}, []>`
  and to any `Command<{}, A>` (SIG-1171).** `command({ run() {} })` infers `O = {}` and
  `A = []`. Those are not the wide parameters `Command` names when it is written with
  none, and because `Command` is invariant in `A` neither instantiation is assignable to
  the other: the wide list is `readonly` and cannot be assigned to the mutable `[]`, and
  the empty list is not the wide one. Making `Command` covariant in `A` would also make
  a command that declared an argument assignable to a `Command` slot, and `run` would
  then be called with the wide `argv` a `Command` promises; SIG-1151 declined that, and
  it is still declined. The empty call declared nothing, so `InferArgv<{}, []>` is
  already `Record<string, unknown>`, the same `argv` the wide `Command` has. A key read
  off that `argv` is `unknown`; the record itself is the wide one. The result is
  `Command & Command<O, A>` when `O` is an object with no keys that `{}` extends and
  `A` is an empty tuple, and `Command<O, A>` otherwise. The intersection is what assigns
  to `Command` and to `Command<{}, []>`. It also assigns to any `Command<{}, A>`. An
  intersection is related property by property, so `args` comes from the wide member,
  which already holds every list, and `run` from whichever member fits. The bare handler
  accepts any `argv`, and a function parameter is contravariant, so a slot typed
  `Command<{}, readonly ['<a>']>`, `Command<{}, readonly ['<a>', '[b...]']>` or
  `Command<{}, string[]>` accepts the bare call, including as a parameter. The wide
  `Command` is assignable to none of those, and neither is `Command<{}, []>` alone. A
  slot whose options require a key still refuses the bare call: `{}` does not extend
  `{ '--port <n>': { type: 'int' } }`. The change SIG-1151 declined is still declined:
  a command that declared `<a>` is not a `Command`, so its `run` is not called with an
  `argv` that has no `a`.

  The same assignability is what an array literal reduces by. Subtype reduction drops a
  member that is assignable to another, so
  `[command({ run() {} }), command({ args: ['<a>'] })]` is
  `Command<{}, readonly ['<a>']>[]` rather than a union of the two, and a key read off
  the first element's `argv` is `string`. That element declared no argument. The stored
  function accepts any `argv`, so the reduced type names an argument the element did
  not declare without describing a value the function rejects.

  Returning the wide `Command` alone does not: a deferred conditional is checked at
  both branches, and `Command` is not assignable to `Command<O, A>` while `O`
  or `A` is still a type parameter, so
  `function g<const O extends OptionDeclarations>(options: O): Command<O, []>` could not
  `return command({ options })`. `Command & Command<O, A>` is assignable to
  `Command<O, A>`, including for that parameter. Inside the wrapper the result is that
  deferred conditional, which is assignable to the `Command<O, A>` the wrapper names; it
  is not that type until `O` and `A` are known. `Uninferred` wraps the whole
  conditional rather than `O` and `A` inside it. A branch
  `Command & Command<Uninferred<O>, A>` does not assign to `Command<O, A>`: the wide
  `options` intersected with the deferred `Uninferred` conditional leaves
  `OptionDeclarations`, which is not `O`. Naked parameters inside the branches do
  assign, and the wrapper outside is still not an inference site, so under
  `Schema.commands` a declared `--port <n>` of type `int` is still `number`. `any` is
  excluded first, because `any extends readonly []` takes both branches and would turn
  `command<O, any>(...)` into the intersection. A union of two option objects has
  `keyof` `never` too -- the keys of a union are the intersection -- and `{}` does not
  extend that union, which is what keeps the key check from widening it.

  Pinned in `test/infer.test.ts`: the bare call is exactly `Command & Command<{}, []>`
  and assigns to a `Command` variable and to a `Command<{}, []>` variable, and so does
  a call that wrote `options: {}` and `args: []`. A key read off its `argv` is
  `unknown`. It also assigns to `Command<{}, readonly ['<a>']>`, to
  `Command<{}, readonly ['<a>', '[b...]']>`, to `Command<{}, string[]>` and to a
  parameter of the first. The wide `Command` assigns to none of those, and neither
  does `Command<{}, []>` on its own. A required-options slot is still an error. A
  mixed array of the bare call and
  `command({ args: ['<a>'] })` is `Command<{}, readonly ['<a>']>[]`, and a key read off
  that element's `argv` is `string`. A call that
  declares `--port` or `<entry>` is not that intersection. A generic wrapper whose
  return type is written `Command<O, []>` or `Command<{}, A>` typechecks, and calling
  it is the same type as the direct call on the TypeScript this repo type-checks with.
  On 5.0 through 5.2 the wrapper's `const` parameter made that options object
  `readonly` and a direct call did not, until SIG-1168; `argv.port` is `number` either
  way, and the two calls are the same type on those versions now. Annotating the
  `--port` call as `Command` is
  still an error, and `argv.port` inside it is still `number`. Sabotaged by returning
  `EmptyAsCommand<Uninferred<O>, Uninferred<A>>` with the empty branch `Command` again:
  the wrapper is TS2322, that conditional is not assignable to `Command<O, []>` (and
  the args wrapper is not assignable to `Command<{}, A>`), and the bare call is
  TS2322 as well, the wide list `readonly` and not assignable to `[]`. With the empty
  branch `Command` and `Uninferred` left around the conditional, those wrappers and the
  `Command<{}, []>` pin fail the same way, and the wider pins fail with them: TS2322
  against `Command<{}, readonly ['<a>']>`, the two-element list and `string[]`, TS2345
  as a parameter of the first, and the mixed array is a union of the wide `Command` and
  `Command<{}, readonly ['<a>']>` whose `argv` key is `unknown`.

- **On TypeScript 5.0 through 5.2 an option's `choices` inferred `string`, and the
  floor stays 5.0 (SIG-1168).** SIG-1155 made `args` a tuple on 5.0 and left this.
  `@ttylabs/cli` accepts `>=5.0.0`, and on 5.0.4, 5.1.6 and 5.2.2
  `command({ options: { '--log-level <l>': { choices: ['trace', 'info', 'warn'] } } })`
  inferred a mutable map whose `choices` was `string[]`, so `argv.logLevel` was
  `string`, where 5.3.3, 5.9.3 and 7.0.2 inferred
  `{ readonly '--log-level <l>': { readonly choices: readonly ['trace', 'info', 'warn'] } }`
  and the union. `options()` already inferred that readonly literal on 5.0.4. The
  cause is the parameter, in two layers, the same family as the args conditional.
  `CommandDeclaration.options` is `0 extends 1 & O ? OptionDeclarations : O`, and 5.0
  does not read a `const` type parameter through a conditional, so the naked `O` is
  what it has to see. And each constituent was intersected with
  `{ options?: OptionDeclarations }` so an unannotated `transform` had a contextual
  type (SIG-1136). 5.0 through 5.2 lose a `const` type parameter to that intersection
  on the constituent `O` is read from, even when `options` there is a naked `O`, which
  is why 5.1 and 5.2 widened too. An intersection elsewhere in the union does not.
  One constituent that spells `options` as a naked `O` is enough: `{ options?: O } &
  { options?: OptionDeclarations }` widens on 5.0.4 and 5.2.2, and `{ options?: O }`
  alone does not. The constraint is not it: it is already a `Record`.

  The fix spells `options` the way SIG-1155 spells `args`, on the constituent `O` is
  inferred from. `CommandDeclaration` takes the property's type as a fourth parameter,
  defaulting to the conditional, so `Command<O, A>` is the type it was. That
  constituent passes `O`. The other, which already spells `args` as the wide list
  (SIG-1170), is intersected with `{ options?: OptionDeclarations }`. The intersection
  is the contextual type for an unannotated option `transform` (SIG-1136), and it is
  what checks an explicit `command<O>` against `O`. Spelling that constituent's
  `options` as the wide map alone accepts any options object, whatever `O` is, on
  every version measured. `O` is still not inferred from it. When `O` is `any`
  the first constituent is `any`, so that intersection is never consulted and
  `command<any>` accepted any `options` value, on every version measured. The
  whole union is therefore intersected with `{ options?: OptionDeclarations }`
  when `O` is `any` and with `unknown` otherwise. The guard is outside the
  constituent `O` is read from, which is why the literal stays, and it does not
  put a conditional there, which is why the 5.1 `transform` below stays TS7006.
  Measured on 5.0.4,
  5.1.6, 5.2.2, 5.3.3, 5.9.3 and 7.0.2: `choices` is the readonly literal union and
  `argv.logLevel` is that union, free-standing and under `Schema.commands`;
  `type: 'int'` stays `'int'` and an unannotated `transform`, arrow or method, types
  `v`; an args list is still the tuple; `.map(command)` still infers per element; a
  wrong `desc` is still TS2322 on the property. A direct call and the generic wrapper
  in `infer.test.ts` are the same type on 5.0 through 5.2, where the direct call had
  been the mutable map. An explicit `command<O>` whose options are a different key, a
  missing key, a different `type`, or a wide `OptionDeclarations` is TS2322 again.
  An explicit `command<any>` or `command<any, any>` whose `options` is a number, a
  string, a `choices` string, `multiple: 'yes'`, or an option declaration written
  as a number is an error again, on the argument. `command<any>({ desc: 42 })`
  stays an error on `desc`. An `any` value passed where `O` is inferred still
  compiles, because `any` is assignable to the wide map.

  **One regression, on 5.1 only, kept.** Before this change,
  `command<any>({ options: { '--p <n>': { transform: (v) => v } } })` and the method
  form `transform(v) { return v; }`, and the same two with `command<any, any>`, were
  typed on 5.1.6. They are TS7006 there now, and still typed on 5.0.4, 5.2.2, 5.3.3,
  5.9.3 and 7.0.2. That version unions a property across the two constituents, and
  `any | OptionDeclarations` is `any`. It takes an explicit `any` type argument, an
  unannotated option `transform`, `strict`, and a 5.1 compiler, all at once. Nothing
  in the repo writes `command<any>`. Annotating `v` types it. The form that types it
  on 5.1 puts a conditional in the inferring constituent, which is what 5.0 cannot
  infer through, so keeping 5.1's explicit `any` would give 5.0 `string` for
  `choices` again. `command<OptionDeclarations>` and `command<OptionDeclarations, any>`
  stay typed on every version measured, 5.1 included. The second is the args case
  SIG-1170 pins.

  **Pinned by a second compiler since SIG-1169.** `infer.test.ts` pins the parameter,
  which any one TypeScript can see, and `typescript-5.0.test.ts` is the 5.0 inference
  itself. While `O` is a type parameter, indexing `options` prints as the intersected
  union and still fails an identity check against a second copy of that spelling, so
  the pin is the whole parameter, written out beside `command` as `CommandParameter`.
  A resolved options object reduces: `options` on `command<Port>` is
  `Port | (Port & OptionDeclarations) | undefined`, the naked object from the
  inferring constituent and that object intersected with the wide map from the other.
  The explicit-`O` mismatches and the five `command<any>` values are
  `@ts-expect-error` beside it. Sabotaged three ways. Dropping the outer
  intersection fails the parameter pin -- the got type is the union alone -- and the
  five `command<any>` directives are unused. `desc: 42` is still an error.
  Spelling the second constituent's `options` as `OptionDeclarations` again fails
  the parameter pin and makes the resolved type `OptionDeclarations | Port | undefined`,
  and the four explicit-`O` directives are unused. Intersecting the inferring
  constituent as well fails the parameter pin and makes the resolved type
  `(Port & OptionDeclarations) | undefined`, and the `argv` union beside the pin
  still passes, which is what 5.3 and later already inferred. That intersection is
  what widens `choices` on 5.0 through 5.2.

- **An option takes a value only if its format says so, so `choices`, `hint` and `complete`
  on a format with no `<value>` or `[value]` are refused (SIG-1154).** `'--mode': { choices:
  ['a', 'b'] }` used to be a valued option: `initOption()` gave any option with a `choices`
  list, a `complete` source or a `hint` an implied hint of `value`, and `IsFlag` in `infer.ts`
  read the same three properties to match. It was the rule most easily missed -- the
  declaration looks like a flag and is not one -- and it is what made a `transform` on a
  key with no hint untypeable (below): which of a flag, a counter and a valued option a
  key is became a property of the declaration beside the arrow being typed, which no type
  can read. The owner decided on 2026-12-16 to make the format the one place: a flag has no
  `choices` or `hint` to have, and a source suggests a value that a flag does not take. Now
  `initOption()` throws `SIGIL_CONTRADICTORY_DECLARATION`, in words such as ``Option "mode" declares
  `choices` but its format has no value: put <value> or [value] in the format, as in
  `--mode <value>` ``, built from the format the author wrote and naming every one of the
  three that was written. It diverges from
  Commander and yargs, where a `choices` list on a bare flag is its value's check, and
  that is the reason it is written down. A `hint` is still accepted beside a format that
  has one, where it renames the hint and adds none. Nothing else on a hint-less format
  implies a value: a `type` other than `auto`, `bool`, `count` and `yesno` was already
  refused there (`Option flags must have type of ...`), and `default`, `env`, `multiple`
  and `required` are what a flag has too. `IsFlag` is now the format's hint alone, so
  `argv` and the transform's value are typed from one fact. The types do not refuse it
  -- `'--mode': { choices }` compiles, its `transform` is a `boolean`, and `WideOption` has to
  accept `choices` or a wide `Record<string, Option>` would stop assigning -- so the refusal is
  `initOption()`'s alone, a hook's `options.add({ name, hint })` included, and a
  `name` with no format is a flag. What takes a value by `name` is a format that is only a
  hint, `{ name, format: '<v>' }`, and its name is its spelling: a format with no long or
  short spelling used to leave the option with none, so argv could not reach it and
  `Missing required options:` printed an empty label. That was true on `main` as well, and
  it surfaced when a review asked for the "label of a required option" tests back after this
  change had deleted them as unreachable; they are restored over `format: '<v>'`, and they
  and `an option declared by name with a format that is only a hint` fail with the fallback
  removed. The sweep
  over `src/`, `test/`, `demos/`, `examples/`, the website, the registry, the docs and the
  skills found four declarations (`infer.test.ts`, `options.test.ts`,
  `transform-types.test.ts`, and an unawaited `options.add({ name, choices })` in a hook in
  `commands.test.ts`, which a search for quoted keys cannot see and which surfaced only as an
  unhandled rejection -- `pnpm test` exiting 1 with every test passing) and the prose in `README.md` and `docs/parser.md` that said
  `choices` makes a flag valued; a hook that adds `choices` to an option after it was built is
  still not turned into a valued option, as before. Covered by `a value property on an
  option whose format has no value` in `test/parser/options.test.ts`, which fails with the
  refusal removed.

- **A `transform`'s value is typed from the raw input: a string for an option with a hint, a
  boolean for a flag, and a string or an array of strings for an argument (SIG-1154).** The
  owner decided on 2026-12-16 to type it before 1.0 rather than after, because afterward it
  breaks apps. **Never from the declared `type`** (SIG-1136): a transform runs before
  coercion, so an `int` option's is handed `'8080'`. What a parse hands it was measured on
  `dist` before a type was chosen, and two rows differ from the ticket.

  | Declaration                                                  | Handed                                                                      |
  | ------------------------------------------------------------ | --------------------------------------------------------------------------- |
  | an option that takes a value, `--port 8080` or `--port=8080` | a string, whatever `type` and `choices` say                                 |
  | the same with `multiple`                                     | **one string per use**, not an array: `--tag a --tag b` runs it twice       |
  | a flag, and a negated twin                                   | a boolean (`--no-color` is `false`, `--force=false` is `false`)             |
  | a counter                                                    | **`true` for a bare `-v`, a number for `-v=3`**: not always a number        |
  | an argument                                                  | a string; a variadic one (`...` in the name, or `multiple`) the array, once |

  An environment value and a `default` never reach a transform, so neither is a path a
  type has to cover. A value from `input` does, in the same forms (SIG-1404, below). The ticket's array under `multiple` is true of an argument and false
  of an option, so an option under `multiple` is typed a string.

  **A key with a hint is `string`.** `OptionDeclarations` has two template-literal pattern
  index signatures, one for a key with `<...>` and one for `[...]`, whose value is
  `Option<string>`. `Option`, `Argument` and `Transformer` take the value's type as a
  parameter, so every existing use of the bare names is what it was. A pattern index
  signature is the contextual type of an object literal's property whose name it matches,
  so this needs no inference and holds in `command()`, `options()`, `Schema.options` and a
  bare nested command alike. An annotation that contradicts it is TS2322: `(v: number)` on
  `'--port <n>'`, `(v: boolean)` on a `bool` option, `(v: string[])` on a `multiple` one.

  **A key without one is `boolean`, and a counter is annotated.** The string index signature
  is the fallback for every key that matches neither pattern, and its value is a union of
  `Option<boolean, 'auto' | 'bool' | 'yesno'>` -- the flag -- and `WideOption`, whose
  `transform` is `unknown` and so contributes no signature. That is the shape a union of
  declarations has to take, because a contextual signature comes from a union of function
  types only when every member that has one gives an _identical_ one, and the members that
  have none are ignored. Everything else is measured on 5.4.5, 5.9.3 and 7.0.2 and was not
  possible with the rule above absent. The flag and a counter cannot both be typed: a
  counter's key is the same `'-c, --count'` and only a literal `type: 'count'` tells them
  apart, and a literal discriminates a union only by what it _has_ -- never by what is
  absent when a shorthand, `null` or `undefined` is a member of the union, which they have
  to be -- so with `type` absent the flag's signature and a counter's would both survive and
  disagree. The flag keeps the boolean and a counter's `transform` is annotated,
  `(v: true | number) => ...`; an unannotated one is TS7006, pinned with a `@ts-expect-error`.
  `WideOption` also keeps a wide `Record<string, Option>` assignable to the map, since a wide
  `Option` has a `type` that is not one of the flag's three, and it is why an annotation on a
  flag is not refused: the declaration is assignable to the union through `WideOption`
  whatever its parameter is. The type is for the author who does not annotate. `(v: boolean)`
  is accepted and `(v: number)` is too, on a key with no hint; it is refused on a key with one,
  because that key's pattern has no `WideOption`.

  **An argument is read by `ArgInput`, and is `string | string[]` where nothing reads it.**
  `ArgInput` in `infer.ts` takes the dots in the name, then `multiple` written out -- the
  rule `ArgVariadic` already says for the destination -- over two type parameters of
  `command()`, `N` and `M`, the tuples of the entries' `name` and `multiple`. A mapped tuple
  is the one place TypeScript reads a literal out of an entry whose `transform` is still
  untyped: the entry as a whole is flagged non-inferrable, and one property of it, reached
  through a mapped type, is not. `M` is its own member of a union beside the one that types
  the value, because intersecting the two gave the element an index signature, `unknown`
  joined the contextual type of `transform`, and nothing was typed. The other constituent of
  `command()`'s parameter spells the wide list with `ArgumentUntyped`, whose `transform` is
  `undefined`, so it adds no signature to the one the typed constituent gives. A command
  written as a plain object under `Schema.commands` has no generic call to read the
  names in, and `command<{}>(...)` names `O` and leaves `N` and `M` at their wide defaults, so
  both are `string | string[]`: `Argument`'s `In` defaults to it and `ArgInput` answers it
  for a name that is not a literal, since "a name with no dots" is a type nothing can write
  and the argument really is either. `Argument.transform` is declared as a method for that
  reason, so `(v: string)` is accepted where the value is `string | string[]`, as a method's
  parameter always is, and `(v: number)` still is not. The floor of the peer range is 5.4
  (below), and that is the owner's choice rather than what this needed: on 5.0.4 the names
  come back as `string`, so every argument is `string | string[]` there and nothing is an
  error, and 5.1.6, 5.2.2 and 5.3.3 type arguments and options exactly as 5.4.5 does. The
  built declarations were compiled by a consumer on 5.0.4, 5.1.6, 5.2.2, 5.3.3, 5.4.5, 5.6.3,
  5.9.3 and 7.0.2, and the probes under `packages/cli/test/typescript-5.4/` do it for the
  floor on every `pnpm test`.

  **A breaking change, accepted, and the migration for each.** (1) A key with no hint and
  `choices`, `hint` or `complete` throws where it used to be a valued option: put `<name>` or
  `[name]` in the key. (2) A map with non-literal keys is checked against both patterns
  whatever its keys turn out to be, so a `Record<string, Option<boolean>>`, a record of flags
  annotated `(v: boolean)`, or a computed key whose transform is annotated as something other
  than a string no longer assigns to `OptionDeclarations` (`Record<string, Option>` still
  does): annotate `Option<string>` or `Option`, or declare the option with a literal key. (3) A
  transform on a key with a hint that calls a number's or a boolean's method on its value
  (`(v) => v.toFixed()`), or annotates its parameter as something a string is not, no longer
  compiles: the value was always a string, so convert it. (4) An unannotated transform on a flag
  is a `boolean`, on a counter it is an error until annotated, and on an argument it is
  `string`, `string[]` or `string | string[]` where it was `any`. (5) The floor, below. Nothing in the
  repository wrote one of them but the three sites in (1): `pnpm type-check` over every package,
  example and the website passed with the change in. Two cases are typed wrongly rather than
  loosely, and are mirrors: a key with a hint whose `format` overrides it into a flag, `{ '--x <n>': {
  format: '--x' } }`, is handed `true` and typed a string; a key with none whose `format` adds one,
  `{ '--x': { format: '--x <n>' } }`, is handed a string and typed a `boolean`. A flag whose `type`
  is a non-literal `string` is TS7006, like a counter. Rare enough to write down and not worth a
  type. `test/transform-types.test.ts` pins the types (`expectType`), the refusals
  (`@ts-expect-error`, which fails when it stops erroring), the annotations that stay legal
  and the run-time table above through `parse()`. Sabotaged: with the two hint patterns
  removed from `OptionDeclarations` (the option lines, and every `@ts-expect-error` above
  unused); with the flag removed from the fallback (the flag lines); with `ArgInput`
  answering `any` (the argument lines); with the second constituent's `args` the wide list
  again (the argument lines and the `CommandParameter` pin in `infer.test.ts`); and with the
  refusal taken out of `initOption()` (the run-time tests above, and nothing else).

- **The lowest TypeScript the peer range accepts is a compiler a test runs, and it is a
  dev-only alias (SIG-1169).** `@ttylabs/cli` accepts `typescript >=5.0.0` and the
  repository type-checks on 7.x, so SIG-1155 and SIG-1168 fixed 5.0 by a measurement and
  nothing failed when a later edit to `command()`'s parameter undid it. The owner decided
  to add the dependency those two entries ruled out: `"typescript-5.0":
  "npm:typescript@5.0.4"` in `packages/cli`'s `devDependencies` and nowhere else, an
  exact version like every other (`pinned dependencies` in `cli.test.ts` reads an
  `npm:name@x.y.z` alias as exact and nothing looser), and `ncu` is told `-x typescript-5.0`
  because it would otherwise move the floor to 7.0.2 -- measured, it proposes exactly that --
  and `.github/dependabot.yml` ignores the alias by name for the same reason (not measured
  against a live run; ignoring `typescript` itself would freeze the real 7.x). Both packages
  declare a `tsc` bin and `.bin/tsc` is 7.0.2 by pnpm's higher-version rule, so the test
  spawns `typescript-5.0/lib/tsc.js` by path.
  It is in no `dependencies`, so nothing that ships carries it, and `@ttylabs/sigil` still
  has none at all. It is in `@ttylabs/cli` rather than here because that package already
  builds first and reads `dist/`, and a compile of what an app sees has to read the built
  `.d.mts` through the `exports` map and not the source.

  `packages/cli/test/typescript-5.0.test.ts` spawns that compiler's `lib/tsc.js` over
  `test/typescript-5.0/`, whose `inference.ts` is the probes: `args` as the tuple, with
  options beside it, object entries, `choices` as the literal union and the readonly map,
  the data types, an unannotated `transform` in an argument and in an option (arrow and
  method), a command under `Schema.commands` and assigned to `AnyCommand`, and a list of
  commands. They were **inference only**, and since SIG-1154 they also assert the type of a
  `transform`'s parameter for options, flags and arguments. `inference.ts` is also compiled by the repository's own `tsc` as part of
  `@ttylabs/cli`'s `type-check`, which `include`s `./test`, so a probe wrong about the types
  is wrong on both and there is no 5.0-only spelling to drift. The tsconfig beside it is
  `strict`, `types: []` and `skipLibCheck`, as an app's is; a `.d.mts` 5.0 cannot read is
  not what is being asked. The test also asserts the alias resolves to 5.0.4 and that the
  peer range starts at its `.0`, so a compiler that quietly became the repository's own
  cannot pass, and compiles a probe that is wrong on purpose and expects the diagnostic, so a
  `tsconfig` that compiled nothing is not a clean run.

  **Sabotaged on the built package, restoring after each.** Writing `args` on the first
  constituent of `command()`'s parameter as `Command`'s conditional again -- SIG-1155's
  defect -- fails the compile with twelve diagnostics on 5.0.4, `argv.entry` `unknown` and
  `Command<{}, string[]>` for the tuple among them, and the repository's 7.0.2 compiles the
  same probes clean, which is what says it is 5.0 the test sees. Intersecting that
  constituent with the wide options map -- SIG-1168's -- fails three, each `choices`
  being `string`. It needs `pnpm build` first, like everything in the package, and a build
  is what `pnpm test` does. The probes are hashed by `@ttylabs/cli`'s `test/**` inputs and
  the alias by `package.json`, so no `turbo.json` entry was added.

  **Moved to 5.4.5 by SIG-1154, and the floor with it.** The owner decided on 2026-12-16 to
  raise `@ttylabs/cli`'s peer range from `>=5.0.0` to `>=5.4.0`, so that an argument's
  `transform` is typed on every version the toolchain accepts: on 5.0.4 the argument names
  widen to `string` through the mapped tuple that reads them and `ArgInput` answers
  `string | string[]`. Measured, 5.1.6 and later all type it, so 5.4 is a larger step than the
  measurement needed; it is also the version that has `NoInfer`, so `Uninferred` could now be
  the built-in, which it was not changed to here. The alias is `typescript-5.4` (`npm:typescript@5.4.5`),
  the test is `typescript-5.4.test.ts`, the probes are in `test/typescript-5.4/`, and `ncu`,
  Dependabot and `pinned dependencies` name the new alias. The older entries in this file that say the
  floor stays 5.0 describe what was true when they were written, and the measurements in them are on
  versions below the floor now. A breaking change for an app on TypeScript 5.0 through 5.3: its package manager warns about the peer range at install, since the peer is optional and nothing in `sigil build` reads it; migrate by upgrading TypeScript.

- **`Schema.hooks` is the root command's hooks, and declares the ones the
  root fires (SIG-1118).** The schema is initialized into the root command, so
  `initCommand()` fires its `init` as it is built and `resolveHelp()` asks it for
  `help` when its screen renders, and `Schema.hooks` declared neither: a
  TypeScript app writing either had a type error, or lost the hook's parameter
  types, for something the runtime does. Measured on a built package with every
  hook of `Command.hooks` and `Schema.hooks` declared on one schema and argv of
  none, a command, `--help` and `sub --help`: `init`, `beforeParse`,
  `afterParse`, `afterRun` and `subcommandLoaded` fire for the root as
  documented, `help` fires for the root's own screen only, and **`parse` never
  fires** for a run's own root -- it runs when argv matches a command, and
  nothing matches the root.
  So `Schema.hooks` takes `init` and `help`. `parse` it declares too, and for a
  different reason than the other two: a run's own root never fires it, but a
  schema a host **mounts as an extension** is the command argv matched, and
  `asCommand()` keeps every command hook of it and drops only `beforeParse` and
  `afterParse` -- measured on a mounted extension, `init`, `parse`, `afterRun`
  and `subcommandLoaded` all fire. An extension author types the export as
  `Schema`, so refusing `parse` there was the same defect as the missing `init`.
  Nothing the schema type declared was unfired, so nothing was removed.

  The members the two share are one definition: `CommandHooks` is what
  `Command.hooks` is, and `Schema.hooks` is `Pick<CommandHooks, 'help' | 'init' | 'parse'>`
  with the schema's own beside it, so a signature is never written twice
  and the two cannot drift. `afterRun`, `beforeError` and `subcommandLoaded`
  stay declared on the schema with their own documentation, because what they
  mean there (the last to run, the whole chain) is not what they mean on a
  command; they are the same named types, which
  `test/schema-hooks-types.test.ts` asserts member by member. That file is a
  type test, so `pnpm check` is what fails it: dropping `init` from the `Pick`
  fails it on the three lines that use it, and dropping `parse` fails the one
  that types it.

- **A value from `input` runs the declaration's `transform`, as argv's does
  (SIG-1404).** `applyInput()` judged by `checkValue()` alone, so a check written in a
  `transform` was skipped by every MCP call, and a rewrite such as a `split()` never
  happened there. Both paths now share `transformOption()` and `transformArgument()`, so
  what a transform returns is treated one way. A transform is handed what argv would have
  handed it. **A string is handed over before the type reads it**, because argv runs the
  transform first and may turn `8,080` into an int. **Anything else is judged first**, by
  `checkValue()`, because its text alone would let `5` pass for a `string`, and then
  spelled: `yes`/`no` for a `yesno`, ISO text for a `Date`, JSON text for `json` or an
  object, else `String()`. A flag is handed its boolean and a counter its number. An
  empty variadic list runs nothing, as no positionals do. `false` on a destination that
  a negated flag shares is that flag's, as `--no-x` is: its transform runs, and the
  published schema's `const: false` beside a valued twin is accepted, which was refused
  as `Invalid string` before. A caller that passes values a transform already made gets
  them transformed twice. `env` and `default` values still reach no transform.

- **An empty list from `input` is not a value where one is required (SIG-1428).**
  `{ tag: [] }` counted a required `multiple` option or variadic argument as given,
  so an MCP call ran a command that a terminal refuses, and `run()` got an empty
  list where it was promised a value. `applyInput()` skips it where any declaration
  sharing the destination is required, so the rest of the precedence applies: argv,
  the environment, a `default`, and then the missing error. That is what leaving
  the option out does, on the command line and in a tool call, and the published
  schema already calls a required one with a `default` optional. Refusing it
  outright was the other choice and would have made `[]` fail where leaving the key
  out succeeds. An optional list keeps `[]`, which replaces the `default`.
  `inputSchema()` says `minItems: 1` on a required list with no `default`, an
  option's as an argument's.

- **A `path` naming a directory is read as a key's string value naming it, when
  the command loads (SIG-1513).** It failed on the directory import. A package
  is its entry module and any other directory is walked (`openDirectory()`),
  but the command keeps the declaration's name and properties, as beside a
  `path` to a file, so a package does not name itself here as it does under a
  string value, which is imported while the schema is built. No extension is
  guessed for a `path`; `sigil build` refuses what only it could follow.
