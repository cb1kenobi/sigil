# `packages/sigil/src/completion` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### Shell completion, printed from the tree the parser already holds

A CLI framework with no tab completion is incomplete, and it is the cheapest of
the oclif-parity gaps because there is no data to invent: every name, alias,
description, `hidden` and `choices` a shell could offer is something the app
already declared to the parser. So the work is a printer rather than an
extractor. `src/completion/spec.ts` reads the tree, `bash.ts` and `zsh.ts` print
it, `shells.ts` is the set, and `src/parser/completion.ts` is the `completion`
command, wired beside `registerHelp()` and `registerVersion()`.

- **The script is static, and the number that decided it is not the one the
  ticket guessed.** The alternative is a script that shells out on every tab --
  `app --completions-for "$COMP_LINE"` -- which can complete a value a command
  _computes_ and pays a process per keypress. The ticket put that at about 24ms,
  which is `--version`'s cost; answering a completion query is a **parse**.
  Measured here on node 26, forty spawns per figure, three runs agreeing within
  a millisecond: `node -e 'process.exit(0)'` is **24-26ms**, a `parse()` of a
  two-command inline app **32-33ms**, and a `parse()` of a three-level **routed**
  tree -- one `readdir` and one `import` per level argv names -- **36-38ms**. So
  a tab is **eight milliseconds of work above a bare node start** on the
  smallest app there is and **twelve** on a small routed one, which is 33-38ms
  of wall clock per keypress, and it grows with the tree rather than with what
  is being completed.

  **The figure this entry first carried was 49.6ms and was wrong by a factor**,
  which is worth keeping rather than quietly correcting: it put a two-command
  `main()` parse at almost exactly what `--help` costs on the same machine, and
  the rule this file already states is that a number which disagrees by that
  much is a harness to go and read rather than a machine to blame. The most
  likely cause is a harness whose app rendered a screen -- a failed parse or an
  implied help -- which is the renderer rather than the parse, and it is stated
  as a hypothesis because the harness is gone. The decision does not move: 35ms
  a tab is still perceptible, it still scales with the tree, and the half that
  decided it was never the milliseconds anyway.

  The other half is that **nothing in the data model declared a value
  completer** (SIG-753 added `complete`, and the scripts ask the app for those
  slots alone: see the last entry in this file; the rest of this entry is as it
  was when it was written). `choices`, `bool` and `yesno` are lists the app has already
  written down; "ask the command what the valid values are" would be a new
  declaration surface on `Option`, which is a feature rather than a printer. And
  a dynamic script is the static script _plus_ a subprocess, so the dynamic shape
  is strictly the larger one. What is built is therefore the smaller thing that is
  honestly complete, and what it cannot do -- a branch name, a running container,
  a row in a database -- it says it cannot do rather than half-doing.

- **Static, and generated at _run time_ by the app rather than at build time by
  the toolchain -- which is the shape the ticket's own framing of "static" did
  not name.** `sigil build` emitting `app.bash` was the obvious reading and it
  cannot work: `ResolvedCommand` carries `name`, `desc`, `hidden`, `kind` and
  `module` and **no options and no arguments**, because nothing lifts an option.
  Getting them means reading an app's source for them, which is the extractor
  this is not -- and an _unbundled_ app never runs `sigil build` at all, so the
  whole dev loop would have no completion. Generating from the live initialized
  schema has neither problem and is still a static script: the data is baked into
  the file, so a tab costs no process.

- **So the printer is in the runtime, and that costs the root entry nothing.**
  `@ttylabs/cli` is the natural home for a pure printer -- it is toolchain work
  like the utility generator -- and it is the wrong one here, because the command
  is the _app's_ and what `sigil build` produces depends on nothing. Measured:
  the root entry's static import graph was **7,553 bytes before and after**, since
  `run` reaches the emitters through `await import()` exactly as `main()` reaches
  the parser and the help screen. The emitters are **one chunk of 15,943 bytes
  and nothing else** -- taken as the difference between that chunk's graph and
  the parse chunk's, which is the honest form of "nothing else loads": every
  module they need was already on the parse path, so the figure is the emitters
  themselves. What the parse path grows by is `registerCompletion()` and the two
  shell names: the parse chunk went **18,685 bytes against 19,145**, which is 460
  bytes. Interleaved, same binary, with `completion: false` as the one input
  removed, sixty spawns: **48.86ms against 48.76ms** and 49.08 against 48.55 --
  noise in both directions, twice.

  Both byte figures moved between the first measurement and the last, which is
  the reason to re-derive rather than carry one: the emitters were 12.5 kB and
  the parse chunk 504 bytes before the review rounds, and three fixes and the
  prose around them account for the difference. A figure in this file that only
  a re-run can confirm is the stale snapshot it warns about elsewhere -- so what
  is written down is how to take it again, and `node .scratch` is not where that
  lives: the parse delta is `completion: false` against nothing in one build,
  and the emitters' figure is the set difference of the two chunk graphs.

- **`shells.ts` is a module of its own, and statically imported, which reads
  backwards and is the cheaper of the two.** The names are needed while the
  _schema_ is built -- they are the `shell` argument's `choices` -- and the
  emitters are needed only when a script is printed, which are two different
  moments and the first is every invocation of every app. A dynamic import for
  two short strings is a second module fetch per run; a static one is folded into
  the chunk the parse is already in. `Record<ShellName, …>` in `index.ts` is what
  keeps the list and the emitters one set: TypeScript refuses a missing key and
  refuses an extra, so a shell added without an emitter is a type error.

- **bash and zsh, because those are the two that can be run here.** oclif ships
  bash, zsh and PowerShell, and fish has the nicest model of the four. The rule a
  generated script lives by is that it is quoted correctly or it is a shell
  injection, so what ships is what can be _executed_ in the shell it is for:
  `bash --version` on this machine is **3.2.57** and `zsh` is **5.9**, and both
  emitters are checked by sourcing their output and driving a real completion.
  Neither `fish` nor `pwsh` is installed here at all, so either emitter would
  ship as a program its own author had never executed -- which is the thing
  `scripts/terminal-probe.mjs` exists for, in its own words, because the model
  and the diff share an author and an assumption wrong in both passes green
  forever. The suite's own `bash -n` and `zsh -n` are `skipIf` the shell is
  absent, since CI is nine node-and-os combinations, so a fish emitter would
  also be unchecked wherever fish is not installed. `SHELLS` is a map, so adding
  one is a module and a run by somebody who has that shell.

  Also deliberately not the reason: that fish or PowerShell is _hard_. fish's
  model is the nicest of the four and its escaping is one rule (`'` and `\`
  inside single quotes); PowerShell's is a fourth regime with a different
  completion API. Either could be written in an afternoon by somebody who could
  run it.

- **A named shell prints to stdout; a missing one says how to install, to
  stderr.** `app completion bash > …` is unchanged and is what `gh`, `kubectl`,
  `rustup` and `deno` all do -- both generated headers document that redirect, so
  the scriptable form stays a printer and the `> file` idiom cannot break.

  The script is written through `writeOut()` from `@ttylabs/sigil/output` rather
  than `process.stdout.write()` (SIG-663): `> file` on a full disk or under
  `ulimit -f` takes a write in part and Node says nothing, so a script cut off
  mid-function exited 0 and was then sourced by the shell on every start. Now it is
  `The output was cut off` and exit 1, like `--help`.

  What changed is the **bare** form, and the reason is that the old answer was the
  worst one available: `Missing required arguments: <shell>` names the grammar
  rather than the thing to do, at a reader who does not necessarily know which
  shell they are in. So `[shell]` is optional -- omitted, `$SHELL` is read and the
  routes for that shell are printed, or the shells it can print for are named when
  it cannot tell. Detection is on the **basename**, because the value is a path and
  `/bin/zsh`, `/usr/local/bin/bash` and `/opt/homebrew/bin/bash` are two answers; a
  version suffix is deliberately not read, since guessing there is how `csh` comes
  back as something it is not. An invalid name is still an error, because `choices`
  is judged on the way in and the short-circuit below is only over what is
  _missing_.

  It is stderr and a non-zero exit, which is this being the better **error** rather
  than an answer: `app completion > file` must not fill the file the reader wanted
  a script in, and a script that read the exit code still sees that no shell was
  named. What makes it exit zero is having installed something, which is the
  installer's.

- **The install routes are one module with two readers, which is what stops them
  drifting.** They were text inside each emitter's header template, and printing
  them as instructions would have been a second copy of "a zsh completion is a file
  called `_app` on `$fpath`" -- the copy that goes stale being whichever one the
  reader is not looking at. `installHint()` is data, `installComment()` renders it
  as the script's own `#` block and `instructions()` renders it for a terminal, so
  the script and the command cannot disagree about where a completion goes. The
  same rule `readRoutes()` keeps for the two route walks. `should carry the same
  install routes in the %s script as it prints as instructions` is the guard, and it
  reads every command out of the hint rather than asserting a spelling.

- **A missing required value is not an error for this command, and the old
  reading made it unreachable.** `validateOptions()` flattens every context's
  options, so on an app with a required global option `app completion zsh` threw
  `Missing required options: --token` -- the one command an app cannot reimplement,
  refused on exactly the apps that have global options, with a message naming an
  option that has nothing to do with what was asked. `--help` and `help` escape it
  because `detectHelp()` runs before anything is validated, which is a recorded
  ordering; this had nothing.

  It was written down as a decision rather than an oversight -- "making it win
  means a field on `ParseState` and a change to what `parse()` validates for every
  app, which is not a thing to add for one command" -- and the cost in that
  sentence is the thing that was wrong. It is an **internal** `needsNoValues` on
  the command and one shared `asked()` predicate the two validators call, so there
  is no public surface and no second rule: `state.help` is the flag and the `help`
  command, and `needsNoValues` is a parser-added command that answers out of the
  **schema**, where there is no work for a missing value to be missing from. The
  `help` command deliberately does not carry it, because `state.help` already says
  it there and a second marker would be a guard that cannot fire.

  Only the **missing** checks read it, which is what keeps `app completion fish` an
  error. And a sabotage pass is what found the one thing this made invisible:
  with the missing check skipped, `<shell>` and `[shell]` behave identically at the
  throw site, so every test about the no-shell path passed either way -- the
  spelling is observable in **help**, which is what tells a reader whether they have
  to name one, and that is where it is pinned.

- **The command is free and visible, with `schema.completion: false` to opt
  out.** The same argument `--version` settled and it lands harder: a completion
  script is printed from the tree, the options and the `choices` the _parser_
  holds, so an app writing its own would reimplement this walk -- and `sigil
  build` generates the executable and calls `main()`, so a command an app wrapped
  around `main()` is not in the bundle, which is the divergence `--version` is
  already written down for. Visible rather than hidden because a
  framework-supplied command nobody can discover is a feature nobody uses, so it
  is a row on the help screen rather than a sentence in a README. Nothing is added
  over a declaration: an app with its own `completion`, or an alias for one, keeps
  it -- asked with `find()`, which answers about the aliases too, for the reason
  `registerHelp()` asks both `find()` and `has()`.

  A gate on `schema.commands !== undefined` was considered and refused, which is
  the one place this parts from `main()`'s own reading of that property. There,
  "a schema that declares none is one being used as a parser" is right about a
  _help screen_; it is wrong here, because a single-command CLI with forty options
  is exactly the app that most wants option completion.

- **It was an ordinary command, so a required option was still required -- and
  that was superseded by "A missing required value is not an error for this
  command".** `rq completion bash` on an app declaring `'--token <t>'` used to
  answer `Missing required options: --token`, on a first reason that was false
  (that the missing-value checks could not be separated from the choices checks)
  and a second that was a cost rather than a reason (a field on `ParseState`).
  `needsNoValues` is that field, kept internal, and that entry is what it did;
  `rq completion bash` now prints the script.

- **The walk imports every command module, and that is the one place it is
  right.** A description and `hidden` live inside a module and an option lives
  **only** there -- `sigil build` lifts the first two and nothing lifts the third
  -- so a script for a routed or a bundled app cannot know what `db migrate`
  accepts without importing `db/migrate.js`. Generating one is the moment to pay
  for that: it is a one-off a user runs when they install completion rather than a
  per-keypress cost, and reading everything is what a compiler does, which is the
  argument `tree.ts` already makes for the build's own walk. Measured on the
  toolchain's own routed tree, which pulls `oxc-parser` in: **60ms** for the whole
  thing, node's startup included.

  What it costs is written down rather than hedged. A command module is allowed to
  do things at top level -- read a config file, open a connection, exit -- and this
  imports all of them. A module that throws takes the script with it rather than
  leaving a gap: the app is broken for that command anyway, and a completion script
  is installed once and forgotten, so a silently incomplete one is the failure that
  lasts. And an eager walk raises errors the lazy runtime only raises for the level
  argv named -- two routes claiming one name, three directories down -- which is
  `sigil check`'s finding arriving through a door nobody expected.

  **A mounted sigil extension is the exception, and is listed without being imported
  (SIG-1002):** it is whatever happens to be installed, so importing it would bake one
  machine's installation into the script and let a broken one throw. What is under it is
  asked of the app at the tab (SIG-1026), under "Completing inside a mounted extension"
  below. See "A broken or colliding extension never breaks the app" in
  `packages/sigil/src/extensions/AGENTS.md`.

- **`hidden` falls out, and eager loading makes it _better_ than the catalog's
  answer.** Asked twice and the two are not the same question. Before the import,
  because a `!` name prefix on a declaration, a `hidden` in a routed directory's `commands.json`, or a lifted `hidden` is on the placeholder and there
  is no reason to read a module whose command will not be offered. After it,
  because `hidden` is additive and a module may set it -- which only an import can
  say. So a routed command that hides itself in its own module is listed by
  `commandCatalog()`, which never imports anything, and is **not** offered here.
  Both are right about the question each is asked, and the test asserts both sides
  of it.

- **An alias is offered _and_ resolved, which is the one place this diverges from
  what a palette lists.** `PaletteEntry` keeps aliases out of its label on purpose
  -- a palette shows one row per command -- and a completion menu is a list of
  _tokens_, so the published ones belong in it. Both halves were needed
  and the second is the one that is a wrong answer rather than a missing one: a
  `remove` aliased `rm` is unreachable by prefix, and `mycli rm <TAB>` has to
  resolve to `remove`'s subtree or the rest of the line completes against the
  root. So the generated `__x_known` path predicate became `__x_resolve`, a
  mapping from (path, word) to the **canonical** path, which keeps every other
  arm keyed on one spelling and is also the one place the subcommand names are
  written down for the walk.

- **A property alias is resolved and not offered, which is help's rule met on a
  menu.** This entry used to say every token the parser takes belongs in the
  menu, and that was written while help printed every alias too -- the drift
  SIG-225 undid, recorded under "The help label is the name string's" in
  `src/help`. Once help stopped listing the `alias` property, the menu offering
  it was the one listing still advertising a name the app had asked not to
  advertise, and `hidden` already says what a menu does with that: "not
  listed", and a completion menu is a listing. So SIG-229 split
  `CompletionSubcommand` into two lists. `tokens` is unchanged -- every token
  `find()` sends to the command, property aliases included -- and is what the
  resolving arms match, because a spelling the menu leaves out is not one argv
  refuses: `mycli del <TAB>` on a `remove` aliased `del` by property still
  completes `remove`'s options. `listed` is the part of `tokens` the help label
  publishes, and is the only thing the offering arms read.

  Which names are published is asked of `labelNames()` in
  `src/parser/command/label.ts`, the same function help reads, rather than
  answered here a second way -- three listings each splitting `label`
  themselves would be three answers to one question. It is read off the
  _placeholder_, which is where `tokens` comes from and whose name string is the
  one argv routes by. A command whose only remaining token is a property alias
  -- its name one no shell can type -- is still walked and still resolved, and
  lists nothing. What that must not do is reach the resolving arms, where an
  empty pattern list is the `) ... ;;` syntax error recorded below -- which is
  why those arms read `tokens`, never `listed`. An offering arm with nothing to
  offer is skipped, as `optArms()` already skips one, and that is tidiness
  rather than a guard: written anyway, `_add` with no words and `cands=()` are
  both valid, and a sabotage that wrote them failed nothing. Pinned by
  `should resolve every token a command answers to, and list only the published
  ones`, the `del` cases in both shell drivers, and `a level whose every
  subcommand is reached by a property alias`.

  Which tokens those are is asked of the registry rather than read off the
  command: `find()` is what decides where a token goes, and an alias two
  siblings share reaches the later one, so offering it for the earlier would
  offer a token that completes something else. Only an alias that is a
  sibling's _name_ is refused (SIG-234, under "Siblings register in
  declaration order" in `src/parser`), so the registry's own answer is the only
  exact one.

- **bash has two word models and `COMP_WORDBREAKS` governs two different
  things, and conflating them shipped two wrong insertions.** This is the
  longest entry here because the first version of it got the mechanism wrong in
  a way that no hand-fed test could see, and the correction is the whole of what
  the bash emitter now does differently from the zsh one.

  **Axis one is how the line is split**, and it is a version difference both
  manuals state. bash 3.2 says `COMP_WORDS` is "split on shell metacharacters
  as the shell parser would separate them"; bash 4.0 changed it to "split into
  words as readline would split it, using `COMP_WORDBREAKS`". So `--tag
  host:port` is **one** word in 3.2 and **five** in 4 and later, and
  `--mode=fast` is one and three. Measured in a real bash 3.2 through a pty,
  under `complete -F`, `complete -o default -F` and `-o default -o nospace`
  alike: `host:port` and `--mode=host:port` each arrive whole, so 3.2 really
  does not break on either character.

  **Axis two is what readline replaces**, and it is the same in every version:
  only what follows the **last** character of the word that is in
  `$COMP_WORDBREAKS`. Measured by reading the bytes readline wrote before
  inserting -- `--mode=fa` then TAB emits two backspaces, so it is replacing
  `fa` and not the word.

  The two axes are independent, and the first version of this entry read axis
  two off axis one: it assumed that a shell which hands the word over whole
  also replaces the whole word, and built the prefix-carrying branch on that.
  bash 3.2 is the counterexample and is the commonest bash on a Mac -- it hands
  the word over whole **and** replaces only the tail. So the shipped script
  completed `--mode=fa` to **`--mode=--mode=fast`** and `--tag host:po` to
  **`--tag host:host:port`**, both measured against the generated script in a
  real bash. The colon half was reported by an independent review as a _missing_
  completion, which is what it is on bash 4 and later, where the lookup fails
  instead; on 3.2 it is a wrong line. Neither was reachable from any hand-fed
  word list, because every one of those had the two axes tied together.

  **One mechanism answers both.** `__x_join` rejoins whatever the shell split --
  a raw word that is nothing but break characters sat between two words with no
  space, and so does whatever follows a logical word that now ends in one --
  which is a no-op on 3.2 and the fix on 4 and later. `__x_keep` then finds how
  much of the current word readline will keep, by scanning it backwards for the
  last character in `$COMP_WORDBREAKS`. And `__x_add` filters a candidate by the
  **whole** word and inserts it with that kept prefix taken off, which is
  bash-completion's `__ltrim_colon_completions` generalised to every break
  character rather than to `:`.

  So the `--opt=` prefix is still passed -- a candidate for `--mode=fa` is the
  word `--mode=fast` and that is what `cur` has to be filtered against -- and
  what comes back off the front is decided at run time rather than by a branch.
  A shell whose owner took `=` and `:` out of `COMP_WORDBREAKS` gets the whole
  `--mode=fast` inserted, which is correct there and is the third regime the
  test drives. The `prev = '='` branch is **gone**, because a rejoined
  `--mode=fast` is one word and the `-*=*` branch is the only one left -- one
  branch where there were two, and it is the one a real bash reaches.

  It matches `-*=*` rather than `--*=*`, because a **short** option takes an
  attached value too -- `-p=5` resolves, which is what `spellingOf()`'s own
  entry records from the other side.

  zsh needs none of it, confirmed in a real zsh through a pty rather than taken
  from the report: `cx go --tag host:po` completes to `host:port` and `cx go
  --tag` lists `a:b host:port plain`. Its completion system owns the word
  splitting, `compset -p` is what moves the insertion point, and a colon in a
  _value_ is escaped `\:` for `_describe` already.

  **What is driven, and what is fed.** bash 3.2 is driven for real -- through a
  pty for the insertion, which is the only place the backspaces are visible, and
  through `COMP_WORDS` for the candidate lists. The bash 4 and later half is fed
  the word list those manuals specify, because **no bash 4 or 5 is installed
  where this was written**, and the test says so where it lives rather than
  implying a run that did not happen. That is the same standard fish and
  PowerShell were refused under, with the difference that the split is a
  documented behaviour rather than a whole escaping grammar. The driver also
  asserts that `=` and `:` really are in the default `COMP_WORDBREAKS` of the
  bash running it, so a bash whose default differs fails there rather than
  passing quietly.

- **What bash inserts is quoted, and what was typed is read with its quoting
  taken off (SIG-414).** readline inserts a `COMPREPLY` entry exactly as it
  stands -- it quotes only under `-o filenames`, which this script does not ask
  for and `-o default` is not -- so a value the script offered correctly arrived
  as a different argv. Driven in an interactive bash 3.2 on a pty: `--log-level
  tw<TAB>` then Enter gave `<two> <words>`; `it<TAB>` left `it's`'s quote open
  and dropped to the continuation prompt; `$HOME` reached the command as the
  home directory, `*` as whatever the directory held, `a\b` as `ab`, and
  `a!b` as `event not found`. zsh's `_describe` quotes on insert and was never
  affected. The quoting in the generated script was right throughout, which is
  why the `COMPREPLY`-reading drivers passed: the defect was one step further
  on than anything they read.

  **The rule.** `__x_put` is the only thing that adds to `COMPREPLY`. With no
  quote open, a candidate holding anything outside `[[:alnum:]_@%+=:,./-]` is
  stored as `printf %q` of itself, which bash 3.2 has; a candidate inside that
  set is stored bare, so the ordinary case reads exactly as before. bash 3.2's
  `%q` leaves every `~` bare, and bash expands one at the start of a word and
  after each `=` and `:` in it -- offered `foo=~/x:~/y` arrived with both
  expanded -- so every `~` the `%q` answer left bare takes a backslash, by
  position nowhere. A `$'...'` answer, which `%q` gives for bytes it will not
  print, has quoted all of itself and is left alone. When the word already
  **starts a quote**, readline replaces from just after that quote and closes it
  after a single match -- measured, with `-o default` and no `-o filenames` --
  unless the character before the cursor is that quote already; so `%q` is
  skipped and only what that quote cannot hold is said: inside `'` a `'` is
  `'\''`, and inside `"` the four characters a backslash quotes there take one,
  while `!` steps outside as `"\!"`, because history expansion reads it inside
  double quotes whatever precedes it. One more thing readline does there was
  found by the test rather than by reading: it will not double an opening quote,
  so a replacement that _starts_ with the quote the user opened is written over
  that quote. `it'<TAB>` inserts `'\''s`, readline takes the user's `'` away,
  and the line reads `it'\''s'` -- which is `it\s`, because the idiom's first
  quote now opens instead of closing. A replacement that starts with the open
  quote therefore carries one more in front, which is the one readline removes.
  The other end has the matching trap, found by review: readline will not add
  the closing quote after one, so a value **ending** in the quote character --
  `trail"` inserted as `trail\"`, `end'` as `end'\''`, and `bang!` as
  `bang"\!"` -- left the line open at the continuation prompt. Every
  replacement this builds leaves the quote open at its end, so one that ends in
  the quote character gets one more quote, which closes it and stops readline
  adding anything: `trail\""`, `end'\'''`, `bang"\!""`. A value that is only
  the quote takes both rules, and arrives whole.

  **The other half is reading.** A candidate is filtered by the value the user
  typed, not by its spelling, or `two\ w<TAB>` matches nothing -- bash hands the
  word over raw, backslash and quotes included -- measured in 3.2, where
  `COMP_WORDS` and `$2` both read `two\ w`. bash 4 and later split on
  `COMP_WORDBREAKS` but skip quoted and escaped characters while doing it, so
  the word arrives whole there too; no bash 4 or 5 was on the machine this was
  written on, and that half is the Linux CI jobs' run of the pty test. So `__x_keep` reads the word the
  way the shell and readline do, in one pass: it takes the quoting off, and it
  finds what readline keeps, which is everything up to a quote still open at
  the end or else up to the last break character nothing quoted -- the `:` in
  `host\:port` is not a break, and an escaped space is part of the word. That
  is readline's own `_rl_find_completion_word`, and it replaces the backwards
  scan the `COMP_WORDBREAKS` entry describes, which saw every `'` and `"` as a
  break because both are in the default `COMP_WORDBREAKS`. Nothing is
  expanded: `$H` is two characters, because what is matched is a value. The
  walk reads every word the same way, so `it\'s --f<TAB>` is the command
  `it's` and offers its `--force`, and `_join`'s two questions do too: a quote
  is never split off as a word of its own by a bash that honours quoting, so
  `''` is an empty value rather than a run of break characters, and a word
  ending in `\'` does not glue the next word onto it.

  **What a reader sees.** With more than one match readline lists `COMPREPLY`
  as it is, so the menu shows `two\ words` and `it\'s` -- the spelling the line
  will hold -- and inside an open quote it shows the bare value. readline also
  inserts the longest common prefix of what it was given, and two candidates
  whose first difference is an escaped character share a trailing backslash:
  `back<TAB>` over `back\slash` and ``back`tick`` leaves `back\`, which the
  next character or TAB settles and which Enter takes as a line continuation.
  That is the cost of quoting in `COMPREPLY` rather than in readline, and the
  rarer one: it needs two values that diverge on a special character. In a
  locale where `%q` writes non-ASCII as `$'\303\251'` the inserted value is
  right and a second TAB over it does not re-match, because the reading pass
  does not decode `$'...'`.

  **`-o filenames` was not the answer** even though it makes readline do all
  of this itself: it also appends a `/` to any candidate that names a directory
  in the working directory and lists only what follows a candidate's last `/`,
  so a subcommand called `build` beside a `build/` directory would complete as
  `build/`. `compopt` could scope it to the file fallback, but it is bash 4.

  Pinned by `a candidate inserted by a real interactive bash`, which runs an
  interactive bash on a pty -- Bun's `Bun.spawn({ terminal })`, since nothing in
  node opens one and this package takes no dependency, driven by
  `test/fixtures/bash-pty.mjs` under `bun` (it was Python's `pty` until SIG-858,
  and the repository holds no Python) -- with `--rcfile` defining `mycli` as a
  function that prints its argv, types each line, presses TAB and Enter in one
  write, and reads the argv back. No sleeps: readline finishes the TAB before it
  reads the Enter behind it, so the only waiting is for output, under a
  deadline that fails rather than paces. It runs every bash the machine has by
  what it resolves to -- `bash` on `PATH` and, on a Mac, `/bin/bash` -- so a Mac
  with a Homebrew bash checks 3.2 and 5 at once, and Linux CI checks 5. It is
  skipped on Windows, where there is no pty, and off CI wherever there is no
  `bun` or no bash. **On CI it fails instead** (SIG-865): a missing `bun` used to
  be a silent skip that reported green, with the workflow installing one and the
  job logs the only place to notice. The rule is `bunPty()` in
  `packages/sigil/test/bun-pty.ts`, one definition shared with
  `packages/cli/test/hung-up-terminal.test.ts` rather than copied. It lives in
  `packages/sigil` and `@ttylabs/cli` imports it by relative path. A file outside a
  package's `rootDir` is TS6059 even under `noEmit`, and `packages/sigil`
  emits declarations, so its `rootDir` has to stay its own directory; `cli`
  emits nothing, so its `tsconfig.json` says `"rootDir": "../.."`, and its
  build's `tsconfig.build.json` still says `./src`. A test importing a test
  helper is not a runtime dependency. It is in the hash, though, which is the
  rule the root `AGENTS.md` records for `sigil.json` and `test/**`: the build's
  `tsc` compiles `test/`, so it reads `packages/sigil/test/bun-pty.ts`, and a
  file a build reads that the hash does not name is a cached success over a
  build that can fail. `packages/cli/turbo.json` names it in `build.inputs` as
  `../sigil/test/bun-pty.ts` -- turbo accepts a path outside the package --
  measured with `turbo run build type-check --dry-run=json` at the tree of
  the commit that added it (the figures are that change's, and any edit to
  `cli.test.ts` moves them): `@ttylabs/cli#build` was `4d1c00edb22136a2`,
  appending a line to the helper moved it to `d21d9dd8d3ef479c`, and removing
  the line moved it back to `4d1c00edb22136a2`. Two guards in `cli.test.ts` held it, and SIG-1146 replaced both with
  `should hash every file that @ttylabs/cli's build compiles`, which asks `tsc
  --listFilesOnly` (what follows is the first version: the `reads` row for
  that build named the file, and `should hash every TypeScript file outside the
  package that @ttylabs/cli's build compiles` read the relative `from`, `import` and `import()`
  specifiers under `src/` and `test/` (spelled `.ts`, `.js` or bare) for any that
  resolve to a `.ts` outside the package, one hop and skipping `fixtures/`, so the next one cannot
  be added without an input), and SIG-1062 has since given `@ttylabs/cli#type-check` an
  override that names the helpers. As first measured, it compiled the
  same file and had no override, so an edit to the helper leaves it at
  `b87251ac1be003da` -- and that needs no input, because the helper is also in
  `packages/sigil/test`, which `packages/sigil/tsconfig.json` includes, so
  `@ttylabs/sigil#type-check` compiles it under the same strict settings and
  that hash does move (`c57ffed72be4a57e` to `b5aade63f19b1c12`). A type error in
  the helper fails `turbo run type-check` and `pnpm check` there even when the
  cli's is a cache hit, and nothing caches a pass over a broken helper -- unlike
  the build, where the cached success was the only gate. What would reopen it:
  the helper leaving `packages/sigil/test`, or that tsconfig no longer
  including `./test`. Then `@ttylabs/cli#type-check` needs a `type-check`
  override repeating the root's list and a drift guard like the build's. It takes the
  `bun` the caller found rather than looking one up, since the two packages find
  it through different `whichSync()`s. Confirmed by sabotage: `bun` off `PATH`
  with `CI=1` fails eight tests across both files, the first naming the missing
  `bun`, and without `CI` skips them as before. The driver runs with
  `TERM=dumb` and `INPUTRC=/dev/null`, so no user's readline settings reach it. The `-o default`
  file fallback is in it, because readline quotes a filename itself and must go on
  doing so.

  **Two known limits, recorded rather than fixed (SIG-414 review).**

  - **What the user typed through an unquoted metacharacter stays as typed.**
    `mycli --semi a;<TAB>` offers what follows the `;`, and Enter then runs
    `b` as a command of its own; `<`, `>`, `&`, `|`, `(` and `$(` are the same.
    readline replaces only the text after the word break, so the
    metacharacter the user typed is already on the line where no completion
    can quote it -- the same as the user's own `~` before a `:` in
    `bar=~/x:<TAB>`, which expands however the rest is inserted.
  - **A value that starts with `-` is not offered once the dash is typed.** A
    word that starts with `-` is completed as an option name first, which is
    the order `main()` reads it in, so `--neg -<TAB>` offers spellings rather
    than `-x`. With an open quote, `'-<TAB>` inserts nothing at all, and `\-`
    is read as the `-` it spells, so it is no way round either -- all three
    measured in bash 3.2 on a pty.

- **A `default` command's own arguments and options are offered at the level
  above it, and that was measured both ways before anything was written.** A
  default command is dispatched when argv names no command, so it _is_
  `contexts[0]`: a bare positional at its parent is one of its arguments. The
  obvious worry is that its options are the parser's known soft spot -- an option
  used before the command it belongs to is not protected from being read as an
  earlier option's value -- and that is about _protection_ rather than about
  whether they resolve. They do, with their declared types:
  `deep --port=notanumber` answers `Invalid integer` rather than storing the
  string, which is what says the declaration is being read rather than
  `allowUnknownOptions` quietly taking it.

  What the shadowing order is had to be measured too, and it is the opposite of
  what the chain suggests. Once the default has joined, `contexts` is
  `[serve, root]`, so serve is innermost -- and at the _parent_ the root's
  declaration is what resolves: over one `--mode [m]` on each with different
  `choices`, `sh --mode slow` is taken and `sh --mode fast` is refused, while
  `sh serve --mode fast` is taken and `sh serve --mode slow` is refused. So the
  default goes **last** in the option chain here and nearest once its name has
  been typed. A **hidden** default contributes nothing, which is `hidden` taken at
  its word: it says do not list this command, and a completion menu is a listing,
  including of the values it would take.

- **Every candidate is a _quoted `case` pattern_, which is what makes bash
  exact.** bash matches a `case` pattern literally wherever it is quoted, so a
  command called `*` is a pattern that matches `*` and nothing else. That is why
  the data is `case` arms rather than a word list for `compgen -W`: a word list is
  split on `IFS` and re-globbed, so a name with a space arrives as two candidates
  and a name with a `*` matches everything. Prefix filtering is `case "$c" in
  "$cur"*)`, where the quoted half is literal and the trailing `*` is the only
  glob -- `compgen`'s job done with no subshell and no quoting left to go wrong.
  Written for bash **3.2**, which is what macOS ships: no associative arrays, no
  `mapfile`, and no dependency on `bash-completion`, which rules out
  `_init_completion`.

- **Every local the function declares carries the generated prefix, and the one
  that forced that is `path`.** In zsh `path` is a **special** parameter tied to
  `PATH`, so a function declaring `local path=''` runs with no `$PATH` at all --
  measured, `whence -p ls` inside one finds nothing and `${#PATH}` is 0. The
  completion function calls into the whole completion system, which is
  third-party shell code and may run an external command, so emptying `$PATH`
  for the duration of a tab is unambiguously wrong whether or not it bites
  today. Found by reading the emitted zsh as a _program_ rather than by reading
  the emitter, which is the only way that kind of defect surfaces: nothing about
  the generator looks wrong, and `zsh -n` and every completion driven through it
  pass either way. The bash emitter prefixes it too, for one spelling across the
  two rather than because bash needs it -- bash has no such parameter. Pinned by
  a stub that reports `${#PATH}` from inside the function, which is the only
  place the answer differs.

- **`setopt localoptions no_ksh_arrays` is one option, and `emulate -L zsh` was
  the first fix and broke a real completion.** A user who set `ksh_arrays` makes
  every array zero-based, so `$words[i]` is the word after the one the walk
  meant and `app db <TAB>` offered the root's commands -- measured. The obvious
  fix is `emulate -L zsh`, which resets every option at once, and `localoptions`
  scopes what it changed over everything the function _calls_: driven through a
  pty, `_files` then failed with `no matches found: *:globbed-files` and
  completed a file from the working directory instead of the option's values. So
  the fix is the one option that was wrong and nothing else moves. A sourced
  function is the reason the option is reachable at all -- `compinit` loads a
  `_name` off `$fpath` with `autoload -Uz`, which gets zsh's own emulation, and
  `source <(app completion zsh)` does not.

  The guard needed **two** assertions and the first one passed without it, which
  is the fixture-cannot-reach-the-branch shape again: the path walk is the half
  the report came in on, and the `prev` lookup is a second reader of the same
  one-based assumption. And the _driver_ was wrong about the very option it was
  set up to exercise -- `$#words` under `ksh_arrays` is the **length of element
  zero**, so it handed the function a `CURRENT` of 5 for a four-word line and
  the option before the cursor read as empty. `${#words[@]}` is right under
  both. A harness that is wrong about the option it is testing reports the
  subject as broken, which is where fifteen minutes went.

- **A command with no token left at all is skipped, and that one is a syntax
  error in the whole script rather than one command missing from it.**
  `tokensFor()` drops a spelling a sibling answers to, because the registry keys
  by name _and_ alias and a later registration overwrites -- so a sibling
  declared after `ship` and aliased `ship` takes `ship`'s own name away from it.
  With nothing left, `tokens.map(...).join('|')` is the empty string and the arm
  reads `) __sd_next='ship' ;;`, which `bash -n` reports as `syntax error near
  unexpected token ')'`: every command in the file is gone rather than the one.
  Found by review, and it is why `bash -n` is worth running over a schema with
  nothing wrong with it.

- **A name no shell can offer is dropped, which is `typeable()` met on a name
  rather than on a value (a format character joined the class in SIG-632, below).** `oneLine()` and `typeable()` were applied to
  descriptions and to `choices` and not to a command's own name or an option's
  spellings -- so a newline in a name broke the `_describe` element it was in,
  which is the thing `spec.ts` collapses descriptions for, and an escape in one
  reached the screen on every tab. The filter is in `tokensFor()` beside the
  registry test, so one rule answers both.

- **...and the path is keyed by a spelling that can be typed, because the path
  was the one place the name still went unfiltered.** A command whose name
  holds a control character and which also has a typeable alias --
  `` `two${ESC}lines, go` `` -- keeps `go`, so it is walked, and its path was
  still built from `child.name`. Every arm a command has is keyed by its path,
  so the raw `ESC` was in the resolving arm, the option arms and the value arms
  of both scripts. Measured before the fix: two lines of the bash script and two
  of the zsh one held the byte, and nothing else in either did -- descriptions
  go through `oneLine()`, and option spellings, choices and positional values
  through `typeable()`, so the path was the only app-supplied text left.

  `segmentFor()` answers it, beside `tokensFor()` and `listedTokens()`. The
  name stays the segment wherever it is typeable, so no other command's path
  moves. Otherwise the first listed
  token, so the segment is a spelling help prints, then any token, which is a
  property alias that still reaches the command. A token that is a sibling's
  **name** is passed over, because that sibling's path is its name whether or
  not the name still reaches it, and two commands under one path is two sets of
  arms behind one pattern, where the first answers for both. With nothing left
  the command is skipped: missing from the script rather than completing as
  something else, the call `tokensFor()` already makes about a token. That last
  case needed a control character in one name _and_ an alias of it shadowing a
  sibling's, and SIG-234 refuses that schema while it is built: an alias that
  is a sibling's name now throws, so the guard is a backstop for a registry
  written through `Map.prototype.set()`, which asks nothing, and the test that
  pinned it pins the refusal instead.

  The command surface asks the same function, because it had the same defect
  one printer along: the markdown wrote `two<ESC>lines.md`, a file name holding
  the byte, and titled it `mycli twolines`, which runs nothing since the escape
  was stripped from the title and the name is not a token. Now it is `go.md`
  and `mycli go`. One function rather than two, because "what path reaches
  this command" is the thing `should reach every command the completion spec
  reaches` says the two walks agree about.

  What does not move is the order: the walk sorts the registry by name, so an
  untypeable command is offered where its name sorts rather than where its
  segment does. Both shells show a menu sorted anyway, so it is not worth
  computing every segment before sorting. Pinned by `should key a command whose
  name holds a control character by a spelling that can be typed` and its three
  siblings, `should carry no raw control character from a command name into the
  %s script`, and `a command whose name holds a control character` in both
  shell drivers.

- **A program name with a leading dash is refused, because quoting does not
  help.** Quote removal happens before a builtin reads its words, so
  `complete -o default -F _x '-D'` is `complete: -D: invalid option` and the name
  is never registered -- measured, rather than inferred from the `#compdef`
  comment, which was the shape the review reported. Refused where the spec is
  built, beside the multi-word refusal, which is the rule a `...` hint on an
  option already follows.

- **zsh offers subcommands and arguments together, and `_describe`'s own exit
  code is why it did not.** It answers zero when it had nothing to offer, so a
  function written as `_subs && return` stops at the subcommands and never
  reaches the arguments -- and a parent with both is ordinary, because a
  `default` command's positionals are offered at its parent. bash adds both
  lists to one `COMPREPLY` and never had it. An `__x_added` flag is what makes
  the two agree, and the `--` terminator was the same disagreement in the other
  direction: zsh gave up where bash's `-o default` offers files.

- **A `case` _subject_ is quoted for the reader and a `case` _pattern_ for the
  shell, and only the second is load bearing.** `case "$word" in` is the one
  deliberate survivor of the sabotage pass: neither shell splits or globs the
  subject of a `case`, measured over `*` and `a b` in `zsh -f` under
  `sh_word_split`, `glob_subst`, `nounset`, `ksh_glob` and `extendedglob`, and
  in bash with a matching file present. So nothing can be written that fails
  when the quotes go, and they stay because the bash emitter already spelled it
  that way and a shell reader expects it. What _is_ load bearing is bash's
  `case "$__c" in "$cur"*)`: a `cur` of `a*` unquoted there is a pattern rather
  than a prefix and offers every candidate beginning `a`. Both halves are in the
  pass, one as a survivor with its measurement and one as a catch.

- **zsh needs a second escaping on top of the shell's, because `_describe` reads
  the element itself.** Each element is a single-quoted `value:description` and
  `'` is written `'\''` exactly as in bash -- and `_describe` then splits on the
  first `:` that is not backslash-escaped, so a `:` in a _value_ has to be `\:` or
  the value is cut in half, and a `\` has to be doubled or it escapes what follows
  it. Both are done to the value, which is the half that gets inserted into the
  command line; the description is left alone, because everything after the first
  colon is the description whatever is in it and escaping a backslash there would
  only print it twice.

- **One file serves both zsh install modes, and the `$funcstack[1]` test is what
  makes that work.** A zsh completion is normally a file called `_app` on `$fpath`
  that `compinit` autoloads, tagged by a first line of `#compdef app`, and such a
  file ends by _calling_ its function. The obvious thing to do with a command that
  prints a script is `source <(app completion zsh)`, where that call runs the
  completion function with no completion to do. Inside an autoload the function's
  own name is on the stack and when sourced it is not, so the sourced case
  registers with `compdef` instead. Measured both ways: with the branch, sourcing
  registers `_mycli` for `mycli`; without it, zsh writes four `can only be called
  from completion function` errors and registers nothing at all.

- **A description is collapsed to one line and stripped of control characters; a
  _value_ holding one is dropped instead.** Collapsing first, because a
  description is shown on one line in every shell that shows one and zsh's
  `_describe` takes line-oriented pairs -- a newline inside a correctly quoted
  string is still a broken list. Then the control characters go, which is this
  repository's rule for what it ships: a raw escape in a file the shell prints on
  every tab is a sequence waiting to be executed. Neither is a substitute for
  quoting and neither is treated as one.

  A value is the opposite call for the opposite reason: it is _inserted into the
  command line_, so cleaning one would type a token that is not the value. It is
  dropped, which is honest about a value that was never completable, and the
  whitespace in one is left alone because a value really may contain a space and
  every emitter quotes it -- in the script, and in bash on insertion as well,
  which is the entry below on quoting what bash inserts.

- **The pattern that answers "is this a control character" has no `g` flag, and
  the one that replaces has.** `test()` on a global regex is stateful: it leaves
  `lastIndex` past the match, so the next call on a different string starts part
  way in and answers `false` for a string that holds one. One pattern used two
  ways is how that happens, so there are two patterns -- and the test for it needs
  **two** values with control characters in them, because with one the
  statefulness never bites.

- **A declared `choices` list is the whole answer, including when nothing in it
  can be typed.** Found by the sabotage pass: the code had a
  `values.length > 0 ? dedupe(values) : undefined`, and what it changes is only
  whether an unusable list reads as `[]` or as absent -- which every reader asks
  with `?.length`, so it was dead. What is _not_ dead is that the choices branch
  returns rather than falling through: `choices: []` is a list the parser refuses
  every value against, so reaching the type's own two words would offer `true` and
  `false` where the parse answers `Invalid value`. The conditional is gone and the
  property is asserted instead.

- **A `yesno`'s boolean choices are offered as the words they are typed as.** A
  `yesno` coerces `yes` to `true`, so the tokens that reach a `choices: [true,
  false]` are `yes` and `no` -- offering `true` would offer a token the choice
  check then refuses, which is the divergence the whole design is written against.
  `choiceToken()` is where that is written, for completion and the palette alike.

- **The program name is refused unless it is a single word, because one of the
  three places it appears cannot be quoted.** A script names its program in
  `complete -F`, in `compdef` and in zsh's `#compdef` first line -- and that last
  one is a _comment_ `compinit` reads, so there is no quoting available at all.
  `oneLine()` has already flattened any newline out of it, which is what stops a
  second line being written into that comment; refusing the whitespace that is
  left makes the line safe by construction rather than by escaping, and a
  `schema.name` that is not one word is a bug in the app rather than something to
  guess at.

  The _function_ name is the other thing no quote can close, and it is sanitized
  to `[A-Za-z0-9_]`: `_my;cli() { … }` parses perfectly well, defines a function
  called `cli`, and leaves `complete -F _my` naming one that is not there. Two
  programs whose names differ only in a character that is not a letter, a digit or
  an underscore collide there, which matters only if both are installed and is the
  same collision `complete -F` would have had anyway.

- **What a big tree costs is bytes rather than time, and both were measured.**
  The script is `O(paths x options reachable there)`, because an ancestor's
  options are typable at every path below it and each arm lists what resolves
  there. The tree that says so, written out so it can be rebuilt: sixty
  commands, each declaring eight valued options with two spellings each -- `-a,
  --oN-M <v>` -- and three choices apiece, and each carrying one subcommand that
  declares the same eight. That is **123 paths** -- the sixty, their sixty subs,
  the root, `completion` and `help` -- and the script's option arms list
  **2,046** spellings between them, which is the multiplication said as a number
  and is well under the 3,001 the arithmetic suggests, because a sub's own `-a`
  shadows its parent's and the dedupe keeps the nearer one. It comes to **99 kB**
  of bash and **123 kB** of zsh, both generated in **9ms** in process, and
  sourcing the bash script and running one completion is **5ms** including
  bash's own startup, measured over twenty cycles three times. The toolchain's
  own six-command tree is **6.3 kB** of bash and **9.7 kB** of zsh through the
  published bin, which takes **40-50ms** end to end -- node's startup and the
  eager module load, not the printing.

  So the thing to watch is a wide tree under a root with many options, and the
  lever if it ever matters is to stop repeating an ancestor's options per path --
  which would mean the walk asking a chain of `case` statements rather than one,
  and is a redesign to take against a measurement rather than in advance.

- **The differential with `commandCatalog()` is the ticket's own ask, and the two
  walks answer different questions.** A catalog answers _what can be selected and
  run_, so a namespace is noise and a command's **required** options are the
  values it needs; completion answers _what can be typed_, so every path segment
  counts -- `db` has to be typed to reach `db migrate` -- and every option is a
  candidate whether it is required or not. So the catalog is asked with
  `namespaces: true`, which is the same set, and the root is this one's alone:
  a catalog lists commands to run and the program itself is not one.

  Two readers of one registry rather than one implementation, because the walk
  needs `loadCommand()` and `catalog.ts` imports nothing that loads a command on
  purpose -- types, and two pure helpers, `byCodeUnit()` and `argSpelling()`,
  each a module of its own -- which is a documented property of that file and
  the reason every assertion about what a palette lists can be written against
  a literal.

- **What says the generator produced a _program_ rather than plausible text.**
  Three things, and the first two run in the suite. `bash -n` and `zsh -n` over
  the emitted script, skipped where the shell is absent, because CI is nine
  node-and-os combinations -- and what `-n` answers is **syntax** rather than
  safety, which the comment above it used to overclaim: `echo $(whoami)` parses,
  so the injection rule is held by the assertions on the bytes and by the drivers
  that run the script and read what it offered. What `-n` does catch is a quote
  or a pattern that ended a construct early, which is how a description reaches
  the grammar at all, and it is what caught an empty `case` pattern from a
  command with no token left. A **bash driver** that does what readline does -- set
  `COMP_WORDS` and `COMP_CWORD`, call the function, read `COMPREPLY` back -- under
  `-u`, because a user's shell may have it and bash 3.2 errors on
  `"${empty[@]}"`.

  What that driver cannot see is the **insertion**, which is where two defects
  lived: a candidate list can be perfectly right and still come out doubled on
  the line, because what readline replaces is narrower than the word. Seeing it
  needs a pty and a read of the backspaces readline writes before inserting,
  which is a by-hand run rather than a test -- so the suite asserts the
  _candidates_ each word regime has to produce, which is the same claim in the
  one form a test can hold, and the `COMP_WORDBREAKS` entry has the
  measurement. That was the whole of it until SIG-414 found a third defect that
  lived past readline, and the suite now has the one pty test the entry on
  quoting what bash inserts describes: it reads the argv a line arrives as,
  which says the same thing as the backspaces without having to count them.

  And a **zsh driver** with the completion system stubbed:
  `compset`, `_describe` and `_files` replaced by functions that print what they
  were handed, so what is asserted is that the function asks the right questions
  with the right data, and those three actually doing their jobs is zsh's claim
  rather than this file's. No pty, no sleeps, no timing -- which is the shape this
  repository insists on after a timing test flaked one busy machine later.

  The one thing only a pty can say was done **by hand** and is not in the suite: a
  `zpty`-driven zsh 5.9 with a real `compinit`, which is what confirmed the menu
  shows descriptions, that the hostile description is printed rather than run, and
  that zsh groups two spellings of one option onto one row. A `zpty` test with
  sleeps in it is the fourteen-second test this file already has an entry about.

  zsh filters by prefix itself, inside `_describe`, so the function offers the
  whole set at a position and the current word narrows it; bash is the other way
  round and filters in the script. That is why the two drivers expect different
  things for the same line, and it is worth knowing before reading either.

  **And every recipe the script's own header prints was followed, against the
  real toolchain's own script, because an instruction a reader follows to a
  broken result is the one kind of prose defect that costs them an afternoon.**
  `source <(sigil completion zsh)` registers `_sigil` for `sigil`; the same
  script saved as `_sigil` on a directory prepended to `$fpath` and picked up by
  `compinit` registers the same thing -- which is the `$funcstack[1]` branch
  answering correctly on both sides. And `source`ing the bash script leaves
  `complete -p sigil` reading back `complete -o default -F _sigil sigil`, with
  `sigil <TAB>` offering all six commands. None of that is in the suite: it needs
  a `compinit`, an `fpath` and a built binary at once, which is three things a
  unit test should not be arranging.

  And the one check that needs a real routed app rather than a fixture is in
  `packages/cli/test/commands.test.ts`, where the published bin generates a
  script for the toolchain's own tree: `--external` is declared _inside_
  `src/commands/build.ts`, which pulls `oxc-parser` -- a native binding -- in
  behind it, so a script naming that option is a script that imported the module.
  Beside it is the sharper half of the self-host invariant: the script is **byte
  for byte identical** from `node src/sigil.ts` and from `node dist/sigil.mjs`,
  in both shells. The `--help` comparison next to it deliberately compares what
  each one _does_ rather than what it says, because the descriptions legitimately
  differ there -- and they do not differ here, because generating a script imports
  every module itself. So the static `desc` lift buys this command nothing and
  costs it nothing, which is a thing worth knowing before somebody wonders why
  completion does not need it.

- **The bash drivers run every case of a test in one bash, because the process
  is what costs on Windows and the function is not (SIG-678).**
  `should insert only what readline is replacing` timed out at 10 s on CI's
  node 22 Windows job -- 12.7 s -- over a PR that touched a chart readout. It
  spawned a `bash` per case, 25 of them, through `execFileSync()`, and the
  sibling `should complete what the spec says, driven in a real bash` spawned
  about two dozen and finished the same run at 9.6 s, 0.4 s inside the limit it
  shares. What the logs of 12 other runs say, read from 36 Windows jobs: the
  first test took 0.86 to 1.84 s and the second 0.85 to 1.85 s, about 35 to
  70 ms a spawn. So the test was not slow; the runner was, for a moment --
  that job's whole file took 24.9 s against 2.2 to 4.4 s elsewhere -- and the
  same 25 spawns cost 0.5 s each. That is not something a test can hold down,
  and a timeout raised to cover it is a bound on how slow a runner may get, so
  the lever is the count. Locally a `bash` is 3 ms and both tests take 85 ms,
  which is why this was never seen on a Mac: a stand-in `bash` on `PATH` that
  sleeps 0.4 s before it execs the real one reproduced the failure on the old
  file (10.5 s and 9.4 s) and ran the new one in 0.4 s each, with 17 `bash`
  starts for the file against 62, each counted by the stand-in's own log.

  `driveBash()` in `test/completion.test.ts` sources the script once and runs
  every case in that shell, which starts no process. **Not a subshell per
  case**, which was the first version: on MSYS2 -- Git Bash -- a `fork` is
  emulated with a new Windows process, so 25 subshells would have been 25
  process creations on the one platform that failed. What keeps the cases apart
  is that the driver sets three things, `COMP_WORDS`, `COMP_CWORD` and
  `COMPREPLY`, afresh for each, and puts `COMP_WORDBREAKS` back to the shell's
  own before each, which is the one a case may change. What the script leaves
  in globals is what a real session's next Tab meets too. The program is a
  file and not a `-c` argument, because a Windows command line ends at 32,767
  characters, and a failure names its case: the markers already printed say how
  far it got. It replaced four copies of one driver, one in each of the four
  tests that had one. Three tests hold it: forty cases are one spawn, which
  is the number to hold because time is what varies; a case that removed `=`
  and `:` leaves the next its defaults; and a failing case is named. The first
  two fail when the helper is sabotaged -- a spawn per case, and the restore
  removed. The spawn count is the helper's own, so a test going back to its own
  `execFileSync(bash!)` loop is not caught by it.

  What is **not** changed. `bash -n` stays its own spawn, since a syntax check
  is a different process by definition, and so does `declare -F` in `should
  define the function it tells bash to call`. The interactive-bash describe is
  one `bun` per call and has its own 60 s timeout. The Windows figures are
  CI's and the stand-in is a macOS measurement; nothing here was run on
  Windows, and "a spawn is 35 to 70 ms there" is an average over 25 of them
  rather than one timed.

- **Seventy-six sabotages, seventy-five caught and one declared, after twelve
  survivors and one defect the pass found plus one it could not.** Counted
  against the shipped tree in one run rather than summed across rounds, which is
  what makes the figure re-derivable: sixty-four before any review round, nine
  over the guards the first two produced, and three over the word-model fix --
  all twelve of those caught first time, which is what arriving with a test
  does. Eleven of the bash cases went stale in one run when that fix rewrote the
  function, and the harness reported each as `PATTERN MISSED` rather than as a
  pass; they are regenerated from the file by line rather than retyped, which is
  the technique the escaping already forced once. The declared survivor is the `case`
  subject above, with its measurement. The defect the pass found is the dead
  conditional; the one it could not is `local path`, which no deletion expresses
  and which reading the output as a shell program is what turned up.
  Of the twelve survivors, one was dead code, two were a guard with no test at all -- the zsh `compset` and the
  `$funcstack` install branch, because nothing drove zsh until a driver was
  written for them -- and nine were a guard whose _fixture_ could not reach the
  branch it was named for. Reasoned backwards from "what input would make this
  matter", never forwards from "no test failed". Worth naming four of them,
  because each is a shape rather than an oversight.

  The control-character filter needed **two** control values, for the statefulness
  reason above. The empty-value filter needed a `choices: ['', 'fine']`, which
  nothing had. The hidden-placeholder guard -- the one that says a module whose
  command will not be offered is never imported -- was pinned by a counter the
  fixture increments, and the ESM loader caches a module: an earlier test in the
  same file had already paid the import, so the counter read as unchanged whatever
  the guard did. It has a fixture directory of its own now, which nothing else
  touches.

  And the function-name test was **fooled by the very mangling it was written
  for**. It read the name out of `complete -F` and ran `declare -F $name` in
  bash; unquoted, `declare -F _my;cli` is `declare -F _my`, which fails, followed
  by `cli` -- which the broken definition really did define, so the script exited
  zero. Quoting the name in the driver is the fix, and the lesson is the one this
  file keeps recording about a sabotage verdict: it is a statement about the test,
  and a test that splits the same way the defect does agrees with it.

  The harness reported a pattern as its own verdict rather than as a pass
  **twenty-six** times while this was being written, and that is the guard
  earning its keep for the seventh time here: a pattern that silently matches
  nothing reads exactly like a guard that is not load bearing. The twenty-six
  are two classes and both are worth separating. **Fifteen** went stale because
  the code under them moved -- three when `__x_add` grew a prefix parameter and
  the two empty-array guards moved with it, two when the alias work turned
  `__x_known` into `__x_resolve`, and **ten in one run** after the review fixes,
  which is the class every pass on a branch with review rounds on it will meet
  and the reason to re-run the whole pass rather than the new cases. **Ten**
  were the harness author's own escaping: the emitters write `\t` and `\${` as
  _source text_ inside a template literal, so a pattern written with real tabs
  matches nothing, and the fix was to read the lines out of the file rather than
  retype them. One matched twice, because two identical guard lines exist and
  the pattern needed a line of context.

  It also refuses a run that found fewer tests than the control, runs a green
  control first, and restores on `SIGINT` and `SIGTERM` as well as on an
  exception -- because a killed pass that left a mutation in the tree poisons the
  next control and reads as a real defect to whoever looks next.

- **What the two review rounds found, which the sabotage pass could not: four
  wrong shell programs and five sentences.** Round 1 was pointed at the diff with
  the requirements and not the rationale, and asked specifically about the quoting
  of each emitted script and about anything that parses and then does nothing. It
  reported ten findings and **every one was confirmed against the code**, which is
  a ratio worth recording rather than the count: `local path`, the `ksh_arrays`
  walk, the greedy `compset -P '*='`, zsh giving up on `--` where bash offers
  files, zsh never reaching the arguments when a command has subcommands, a
  dash-leading program name, the empty-token `case` arm, a `CompletionCommand.desc`
  nothing reads, a `values: []` the two emitters treated as absent, and a stale
  function name in a comment. Four of those are a script that is _wrong as a shell
  program_ rather than a guard that is missing, which is the class a pass built
  out of deletions cannot express at all -- a deletion asks whether the code that
  is there is load bearing, and `compset -P '*='` is code that is there and does
  the wrong thing.

  Round 2 was pointed at what round 1 said it had skipped -- the test file, the
  prose, and the generated scripts read as programs -- and told not to re-litigate
  round 1's premises. It found **no new runtime defect** and its findings were a
  shipped signature and **five weak tests plus three wrong README rows**, which is
  the pattern this file already records twice over: a premise-attacking round
  confirms, and the findings come from the files nobody opened. The signature is
  the sharpest of them, because it is the one that was in shipped code:
  `registerCompletion()` documented `@returns What was added` while returning
  `undefined` after a successful add, because an earlier edit aborted before
  writing. It is `Promise<void>` now, which is what it always was -- and `void` is
  right rather than a concession, since `registerHelp()` and `registerVersion()`
  hand back handles only because something _detects_ them, and nothing detects an
  ordinary command.

  The five weak tests are each a shape rather than an oversight. The
  alias-ownership test counted the token rather than asking who owned it, so
  dropping `ship` from the sibling and leaving `build` claiming it passed. The
  required-option test stopped at the parse, so the README's `rq --token x
  completion bash  # fine` was unbacked by anything that ran it. The `bash -n`
  comment claimed the injection rule, which `-n` cannot answer -- `echo $(whoami)`
  parses -- so it now says what syntax checking is for and names the quoting block
  and the drivers as where the claim really lives. The default-`COMP_WORDBREAKS`
  branch was a single case, which is the configuration every unconfigured shell is
  in. And the stubbed-zsh `compset` assertion claimed an insertion the stub cannot
  observe, so it pins the _offset_ instead and leaves what happens to the word to
  the pty test.

  The three README rows were each false of one shell or of one declaration:
  descriptions are zsh's and bash's `COMPREPLY` is words alone; `mycli --flag
  <TAB>` offers nothing, because a bare flag takes no value and the bool words are
  a _valued_ one's; and `mycli completion zsh > "${fpath[1]}/_mycli"` is a zsh
  array, so from bash it is empty and the redirect lands on `/_mycli`. A recipe
  that is broken if followed is the worst of the three.

  **Two findings were refuted, both measured rather than argued.** The unquoted
  `case` subject is the entry above. And dash-leading positional `choices` -- `-1`
  beside `1` -- really are unreachable through the script, and that is the parser's
  own rule rather than the printer's: `optionLikeRE` is `/^--?\w/`, so the parser
  reads `-1` as an option too and a command line cannot express it either. A
  script that offered it would be offering a value the parse then refuses, which
  is the divergence the whole design is written against.

- **A third review round, independent and pointed at the emitted scripts as
  programs, found the word-model defect and refuted three things -- two of them
  because its scope could not see `spec.ts`.** Which is worth recording as a
  property of _scoping a round_ rather than of the round: told to read the two
  emitters, it reported inputs that are refused upstream and reported them
  honestly as what the emitters would do with them.

  Refuted: a newline in the program name injecting through the `#compdef` line
  and the header recipes -- `APPNAME=$'foo\necho …'` exits 1 with `"…" is not a
  name a shell can register for`, since `completionSpec()` refuses any program
  name holding whitespace. A leading-dash program name reaching `complete -o
  default -F _D '-D'` -- the same guard, the same message, which is the earlier
  round's own fix holding; adding `--` to those builtins would be defence in
  depth over an unreachable input. And an empty `case` pattern from empty
  `tokens` or `spellings` -- the reachable route is a sibling's alias shadowing
  another command's name, which is the earlier fix, and `spellings: []` is
  unreachable because `initOption()` refuses an option that names no spelling.

  Confirmed clean by it, with citations, and worth naming so the next round
  knows what has been read: every quoting of `"`, a backtick, `$`, `\`, `!`,
  `*`, `[`, `#`, `%`, `:`, a leading dash and non-ASCII inside the single-quote
  wrapper; the backslash-before-colon ordering in a zsh _value_; `compset -p $((
  ${#opt} + 1 ))` against the greedy form; the `path` prefixing; the
  `no_ksh_arrays` setopt and the one-based walk; and bash 3.2 compliance -- no
  associative arrays, no `mapfile`, no `compopt`, index-append rather than `+=`.

- **Twenty-four test schemas in six files gained `completion: false`, and that is
  the honest churn rather than a reason to narrow the feature.** A free command in
  every app's namespace changes every existing app's help screen, which is **forty**
  failing tests across help, the catalog, the palette, routing and the build's
  tree walk. All but three are in files whose own comments already say
  `help: false` is there to keep the parser's free additions out of expectations,
  so the fix is one more word in the same place -- and `catalog.test.ts`'s twenty
  failures are one shared helper, which is what says the churn is concentrated
  rather than spread. Two more are `routing.test.ts` asserting a registry's
  contents, where the expected list grows a `'completion'` beside the `'help'` the
  comment there already explains. The last is `tree.test.ts`'s comparison of
  the build's walk against the runtime's: the build resolves an app's **routes**,
  and `completion` and `help` are commands the parser adds to whatever it was
  handed, so comparing the walks means turning both off -- a built app grows them
  at run time exactly as an unbundled one does, which is why that is not a
  divergence.

  **And eleven demos gained the same line, for a reason the tests do not have.**
  A test turns it off so an expectation does not move; a demo turns it off
  because it is one idea each, and a free row on a `--help` screen is a row the
  file did not write and is not about. `help` stays, because `07-help.js` is
  about exactly that, and `completion` is demonstrated nowhere -- which is what
  makes the rule stateable rather than tidiness. `10-palette.js` is the one that
  keeps it and is the interesting one: the palette reads the **registry** rather
  than the declaration, so the one command the app never declared is the row that
  proves it, which is that demo's whole claim. The three demos that pass their
  own `argv` and never parse `--help` -- `09-errors.js`, `05-quiet.js` and the
  config four -- needed nothing, and a line there would have been noise. Measured
  rather than swept: twelve demos showed the row and one of the twelve should.

- **Two keys joined `SIGIL_KEYS`, which is the one place this is an app's user's
  business rather than a developer's.** `@ttylabs/cli`'s own output is
  deliberately not translated because its reader is a developer; a `completion`
  command the _framework_ adds to every app has a description an app's user reads,
  which is exactly the class `Show help for a command` and `Print the version` are
  already in. So `Print a shell completion script` and `The shell to generate for`
  are keys, and the count went from 55 to 57.

  The script's own header comments are **not** keys, and that is a decision rather
  than an omission: a shell script's comment is part of a program, translating one
  would put shell instructions in a catalog where no translator could check them,
  and it is the same line this file already draws around a command name being the
  API the user types. The refusal over a program name that is not one word stays
  English too, for the reason the developer-facing errors (139 as of SIG-53) do: it is a bug
  report in the app.

- **What is deliberately out.** A **value completer** on `Option`, which is the
  dynamic script's whole purpose and is a new declaration surface taken inside a
  printer's ticket. **fish and PowerShell**, with the verifiability reason above
  and the note that the shape is a map, so adding one is a module plus a run by
  somebody who has that shell. **An `install` subcommand** -- which SIG-151
  built, as the bare `app completion` rather than as a second command, and the
  subsection below is where that is argued; the entry here said "above" and
  pointed at nothing, which is a cross-reference nobody could follow. **A
  `--name` override** for the program the script registers for: `schema.name` is what
  `Usage:` already prints and what `gh` and `kubectl` hardcode, and an override is
  a second answer to which program this is. **A published
  `@ttylabs/sigil/completion` subpath**, because nothing outside needs one -- the
  tests import `../src/completion/index.js` directly, which is what every test in
  that package does -- and a subpath is permanent API surface. And **suppressing the file fallback where
  a command declares no positional arguments**, which zsh could do precisely and
  bash 3.2 cannot: `compopt` is bash 4, so the choice there is files everywhere or
  files nowhere, and files-nowhere costs `--out <TAB>` the one thing it wants.
  Two shells disagreeing about what they offer is worse than both being loose in
  the same direction.

#### Installing it, which is the same table read a third time

SIG-139 made `app completion` say _how_ to install a script; SIG-151 makes it do
the installing. `src/completion/install.ts` grew the route table that says where
each shell looks, `installer.ts` is the plan and the writing,
`interactive.ts` is the flow, and `parser/completion.ts` is one `if` that
dispatches between the printer and the installer.

- **The bare `app completion` is the installer, rather than an `install`
  subcommand.** Which is the shape SIG-139 left as "deliberately out" and is
  reversed here for a reason rather than on taste: `app completion` with no shell
  named already **printed the recipes** and exited non-zero, so it was a command
  whose entire output was instructions for a thing it could have done. A second
  command would leave that one in place beside it, and then the useless spelling
  is the shorter one. Naming a shell still prints the script, which is the
  redirect form every other tool has and is what `gh`, `kubectl`, `rustup` and
  `deno` all do -- so nothing that worked stopped working, and what changed is
  the spelling that did nothing useful.

- **It writes the script file and, since SIG-155, a marked block in the startup
  file -- and the two reasons it used not to each have an answer rather than
  being overruled.** SIG-151 printed the line, on two grounds. A `.zshrc` is very
  often under version control and routinely written by a dotfile manager, which
  is a reason to **ask** and not a reason never to -- and it was already asking:
  the plan names both files before the one question, so a yes is an answer about
  both and a no leaves everything as it was. And "a line we added and a line they
  added look identical afterwards, so an uninstall would have to edit a file it
  did not write", which is what a **marker** answers. `addedBy()` and
  `blockEnd()` are that, and they are the asymmetry this module already draws
  over the script file, one file along: a block carrying both is ours and comes
  out, and a line carrying neither is somebody's and is described instead. It is
  also the shape every installer that edits a dotfile uses, Bun's `# bun` comment
  included, which is where the ticket came from.

  The printed **recipes** say the same thing now, and for one commit they did
  not: the zsh `fpath` route offered an `echo ... >> ~/.zshrc`, which is the
  append SIG-151 declined and is also the one that cannot work, because `>>`
  lands below `compinit`. See "What the first PR review round found" in
  `docs/history/shell-completion-printed-from-the-tree-the-parser-already-ho.md`
  -- which until that branch's second round sat a thousand lines away inside
  the multiline field's section, a `#####` heading landing in the wrong `####`
  block, so this very "see below" pointed _above_. The sixth instance of the
  collision this file already records, and the reason the two rounds are
  numbered now.

  What stays asymmetric is which file each direction may destroy, and it is
  **stricter** on the file the user owns. A foreign _script_ at our path is
  offered for replacement on a default-no question, because a generated file
  somebody edited is the ordinary upgrade case; a foreign _line_ in a startup
  file is never edited in either direction and no answer makes it so. There is
  nothing to upgrade there and a `.zshrc` is not a file to take a guess in.

- **Three questions decide the route, and the one table has three readers
  now.** `installHint()` already said where each shell looks, because the
  generated script's own header prints the recipes and so does the no-TTY
  branch; the installer resolves the same table rather than knowing a path of its
  own. `should carry the same install routes in the %s script as it prints as
  instructions` was already the guard for two of the three and covers the third
  for free, because what the installer resolves is the table's `id`.

  Resolved **by id** rather than by position or by label, which the first version
  did: a route list reordered would have moved every target.

- **`~/.local/share/completions` rather than `paths.data()`, and that is not
  the house rule being broken.** `paths.data()` on macOS is
  `~/Library/Application Support`, which is right for a cache and wrong here for
  a measurable reason: **bash-completion's own fallback is
  `${XDG_DATA_HOME:-$HOME/.local/share}` on every platform**, so a completion
  written where `paths.data()` says is a file bash-completion never looks in. So
  the base is `XDG_DATA_HOME` through `paths.baseDir()` -- the same rule every
  other base in this repository reads, which expands a leading `~` and then
  requires the result to be absolute -- falling back to `~/.local/share`.

  `baseDir()` is **exported** for it rather than reimplemented, which is the one
  change SIG-151 made to `paths.ts` and is the rule this file keeps everywhere
  else: a second reader of "which directory does this variable name" is how two
  halves of one tool come to disagree about `XDG_DATA_HOME=./data`.

- **Both shells are sourced now, because the sourced line is the one an append
  can place.** A zsh completion is conventionally a file called `_app` that
  `compinit` autoloads off `$fpath`, and that is the route SIG-151 printed -- and
  it is the one line no append can put where it goes: `fpath=(dir $fpath)` has to
  run **above** `compinit`, and `>>` lands below every `compinit` there is.
  Measured in zsh 5.9 against a `.zshrc` of the ordinary shape: appended after
  the `compinit`, `whence -w _mycli` is `none`; moved one line above it,
  `function`. So the route the installer **takes** is the other one zsh has --
  the script is sourced and registers with `compdef`, for which the end of the
  file is exactly right -- and one file has served both modes since SIG-139
  through the `$funcstack[1]` test, so neither the script nor its path moved.

  What that gives up is lazy autoloading, and it was measured before it was given
  up: in zsh 5.9 over 200 iterations with three runs agreeing, sourcing sigil's
  own 11.5 kB script is **0.20 ms** and a 115 kB one **1.88 ms**. A shell startup
  does not notice either, which is what makes the robust install the cheap one
  too. The `fpath` route stays in the table as a recipe to follow by hand, since
  it is a perfectly good way to load a completion and is still what
  `"${fpath[1]}"` is for.

  So both shells' `user` routes need a block, and
  **bash-completion's user directory needs none at all** -- which is why it is
  offered first for bash where it is there, and is the one route whose author has
  never run it. Offered first rather than _acted on_ first, which is the
  distinction the second PR round is about: the table's order decides where a
  **new** install goes, and `installTarget()` decides which route to act on,
  which is wherever one already is.

  That route is gated on three questions rather than one, and the third was found
  by the sabotage pass: the path has to **exist**, be a **directory**, and be
  both **writable and searchable**. Measured, each one answers an input the
  others do not -- a missing path is `ENOENT` out of `accessSync` and a
  non-executable file is `EACCES`, so for those two the route is skipped whether
  or not anything asked what kind of thing is there, while an **executable file**
  passes `W_OK | X_OK` outright and the route is then offered over a path
  `writeAtomic()` fails on with `ENOTDIR`. Existence is the version check there
  is: `BASH_COMPLETION_VERSINFO` is set inside a bash that loaded it and reaches
  no environment this process has, and the directory existing means something
  installed a user completion into it, which a bash-completion older than 2.8
  would not have done -- it read `~/.bash_completion.d` and never creates this
  one.

- **`ZDOTDIR` is read through the same `baseDir()`, and the bash startup file is
  the first of three that is a file.** `.bashrc` first, because that is where a
  completion conventionally goes; `.bash_profile` next, because macOS Terminal
  starts a **login** shell, which reads that and not `.bashrc`. A directory
  called `.bashrc` is not a file and is skipped, which `statSync().isFile()`
  answers and `existsSync()` does not -- the probe had the second and is the
  entry below.

- **`writeAtomic()` rather than `writeFileSync()`, and it is the one from
  `config/atomic.ts`.** Which is 80 lines about doing it correctly and is not a
  thing to write twice: the temp-plus-rename, the mode preserved so a `0o600`
  file stays one, the owner put back under `sudo` so a root-run install does not
  leave a file its owner cannot edit, and the **symlink chain resolved through
  `realpathSync.native`** so a `~/.local/share/completions/_app` that a dotfile
  manager made a link into a repository is written **through** rather than
  replaced. `mkdirOwnerSync()` comes with it, so the directory is free. Both are
  published for this caller, which is the second time the store kit has earned
  being public.

- **Uninstall removes the file the install wrote, which through a symlink is the
  link's target -- and then the link, once it leads nowhere.** The install writes
  through a link on purpose, and the uninstall used to `unlinkSync()` the path as
  named, so it took the dotfile manager's link away and left the script it had
  written sitting in the repository the link pointed into: the completion went
  quiet until the manager's next run linked the same stale file back in. The
  startup file was already symmetric -- `removeRc()` rewrites through the link
  with the same `writeAtomic()` -- so it was the script alone that disagreed.
  What `ours()` judges is read through the link, so the file deleted is the one
  that was checked. The link goes too, but only once it dangles: a link to a file
  that is gone is debris rather than an arrangement, and zsh's `compinit` prints
  `no such file or directory` for one in `fpath` when it next rebuilds its dump,
  measured. A link that still resolves after the delete -- a chain whose last hop
  something replaced -- is left alone. Pinned by `should remove what it wrote
  through a symlink, not the link alone`.

- **There are three markers now, and the two new ones are what let a block be
  taken back out.** `addedBy()` is `generatedBy()` with one word changed, and
  deliberately: the two answer the same question about two different files, so a
  reader who has met one recognises the other. `blockEnd()` is the half that
  makes an extent a fact rather than a guess -- without it the span of a block is
  "as many lines as `rcBlock()` would write today", which is a claim about the
  version that wrote the block rather than the version reading it, so a block
  whose shape changed between releases would be cut by the new one's line count.
  With it, `blockSpan()` either finds both and knows exactly what to remove or
  finds one and refuses, which is the direction every other guess here resolves
  in. A file holding the opening comment and no closing one is `theirs` and is
  described.

- **The marker in the script's own header is how it knows one of its own, and it
  is a whole header line rather than a substring of the file.** `# zsh
  completion for \`app\`, generated by sigil.`is written by both emitters, so a
  file holding it in its first three lines is generated output and anything else
  is somebody's. Both halves were review findings and each is a file somebody
  wrote being destroyed: a substring search over the **whole file** read a note
  quoting the sentence fifty lines down as ours and`planUninstall()` unlinked it
  on one default-yes Enter, and a substring search over the **window** read a
  hand-written second line that mentions the marker the same way.

  It **narrows** the class rather than closing it, which the comment claimed for
  a commit: a file one of whose first three lines is _exactly_ that comment is
  still read as ours. Accepted rather than closed, because no marker scheme can
  do better -- that file is byte for byte indistinguishable in its header from a
  generated script somebody edited the body of, which is the ordinary upgrade
  case and **must** be replaceable. What the design buys instead is that the cost
  of the false positive is one Enter on a question that named the path.

- **The two directions are not symmetric about a stranger's file, and that is
  the decision rather than an oversight.** An **install** over a foreign file
  asks, defaulting to no, and replaces on a yes; an **uninstall** of one is
  refused outright and never offered. Which is `planUninstall()`'s own sentence:
  replacing a generated path is the ordinary upgrade case and is worth asking
  about, where deleting a stranger's file gains nothing a `rm` would not.

- **Both apply paths re-read the file, because a plan is a snapshot and a
  question takes time.** A plan that said `create` was an answer about bytes
  that may no longer be there: the question can sit on screen indefinitely, and a
  second terminal, a dotfile manager or an editor can put a file at the target in
  that window. Found by review.

  What the re-read does **not** close is that a yes about one stranger's file
  covers a _different_ stranger's file that arrived in the same window, and the
  comment claimed the opposite for a commit. Kept rather than tightened, for two
  reasons: the question names the **path** and nothing else, so a yes is an
  answer about that path and the bytes were never shown for it to be an answer
  about; and the destructive direction is refused at any age. Tightening it would
  mean carrying the planned bytes on the plan so that a yes could be refused in
  exactly the case the user said yes to. Pinned so that it is checked rather than
  declared.

- **`writes` and `changes` are two questions, and SIG-155 moved the gap between
  them to the other direction.** `writes` is whether there is anything to write
  or remove; `changes` is whether anything at all is outstanding. Under SIG-151
  the gap was on the **install** side: a script already current with a startup
  file that never got its line was `changes` and not `writes`, because a question
  about something this only ever **printed** is asking permission to do nothing --
  and then saying "nothing to do" to a yes, which is what it did until the
  command was driven by hand. The block is written now, so that case is a write
  and the two agree there: it asks, and `should ask, and write only the block,
  where only the block is outstanding` is that driven end to end.

  What is left is the **uninstall**, and the state that keeps the pair apart is
  `theirs`: a line the user wrote is still only ever printed, so a script already
  gone with such a line still in the file is `changes` and not `writes`. Which is
  exactly the shape the original defect had -- a **foreign uninstall** whose
  `changes` counted the rc line and whose `writes` was false by design reached
  the writer anyway, and its refusal came out of the generic error handler as a
  crash. Two fixes each right alone, composed into one, and which one you got
  depended on a line in a file this does not write. Found by SIG-151's review
  round 2, and its fixture is a `theirs` line now rather than a block of ours,
  because a block of ours **is** a write and the old fixture would no longer
  reproduce what it is named for.

  The sabotage pass then measured which direction the writer's gate decides:
  `applyInstall()` answers `false` for a `current` plan itself, so for an install
  it is redundant and the uninstall is the whole of it.

  **And moving that boundary brought the round-2 crash back twice over, which is
  what a changed premise costs.** Two things rested on "a foreign file is nothing
  to write, so `writes` is false and an uninstall does not ask", and the block
  counting made both false. `runInstaller()`'s apply is an object literal, whose
  properties evaluate in order, so `applyUninstall()` ran before `removeRc()` and
  its refusal for a foreign plan reached the generic error handler as a crash
  with the block left behind -- the gate is `plan.file === 'update'` now, so the
  script is left and the block still goes. And `question()`'s `foreign` branch
  carried that reasoning as a comment: a reader uninstalling was asked "Replace
  it?" about a removal, defaulting to no, which both read wrong and **hid the
  crash** behind an Enter that cancelled. It is `action === 'install'` now rather
  than relying on a condition elsewhere. Both reported on PR #191.

  What made them invisible is worth more than either fix. The unit test for the
  pair calls `removeRc()` first and `applyUninstall()` second, which is the
  **opposite** of the production order -- so it asserted the right outcome of the
  wrong sequence. `should take its own block out in the order the command applies
  them` is written in the production order for that reason, and the TTY test
  beside it drives the real command, which is what found all three.

- **One name, one program, and the shared predicate was the half that was
  already shared.** `registerable()` was asked by both readers and
  `completionSpec()` asked it of `oneLine(name)` while the installer asked it of
  the raw string -- so the predicate agreed and the **subject** did not. Measured
  on both inputs: `name: 'my<ESC>cli'` wrote a header naming `mycli` into a file
  called `_my<ESC>cli` whose marker was built from the raw name, so the first
  install wrote and **every re-run read its own file as foreign** -- it asked
  before replacing the script it had just written, and `--uninstall` refused to
  remove it at all. An installed completion nothing could maintain or take back
  out. And `name: ' mycli '` was served by the printer and threw on the install
  path, because `installTargets()` runs before `completionScript()` does.

  `programOf()` is the one reader now, and the `?? 'app'` fallback went with it:
  a nameless app reaching the **uninstall** direction, which builds no script and
  so met no other guard, was looking for a file called `_app`. Found by review
  round 3, which is the shared-predicate-unshared-subject shape.

- **The markers are asked before the needles, and asking in the other order
  answered `theirs` about our own block.** A block of ours holds the script's
  path, so it satisfies the needles too -- which would have left `--uninstall`
  with nothing it was allowed to remove. The narrower question, whose yes is the
  only one that permits an edit, goes first.

- **And there are two needles, because SIG-151's own installs name a different
  path.** That version's line named the completions **directory** and this one's
  block names the **script**, so a needle of the script alone finds nothing in
  such a file -- and a machine with a perfectly good `fpath` install would have
  had a second registration appended underneath it, the completion loaded twice,
  from a command that said it had added something the reader did not need. So the
  directory is a needle too for zsh, and that install reads as handled. It is
  also what makes a second sigil app on such a setup need nothing, which is the
  property the single needle was originally written for. bash gets the script
  alone, because nothing bash does reads a directory off a variable and its own
  SIG-151 recipe was a `source` of exactly this path.

- **A needle matches only where the path **ends**, and a plain substring search
  was a silent install failure.** Every block of ours names `<dir>/_<program>`,
  which _contains_ `<dir>` -- so the directory needle hit inside the first
  installed app's block and every app after it read as `theirs`: the plan said
  "already names it", the script was written, and nothing ever sourced it. An
  install that reported success and did not work, which is the worse half. The
  file needle had the same defect one name along, since `_one` is a prefix of
  `_onetwo`. Reported on PR #191, where the tests only compared the needle
  _arrays_ and so could not see where a needle matched.

  `namesPath()` is the rule and it is a rule about a **path** rather than a
  special case for the directory, because both are the same question: did the
  needle end where the path ended. What may follow is enumerated from the other
  side on purpose -- what may _continue_ a path is every character a program name
  can hold, and `registerable()` leaves that wide, so `-`, `.`, `+` and `@` are
  all in it. So `AFTER_PATH` is the shell delimiters instead: whitespace, a
  quote of either kind, `)`, `:`, `;`, `,`, and the **end of the file**, which is
  the one that is an absence rather than a character and is the one the first
  sabotage pass walked past, because every fixture ended in a newline. Walked
  with `indexOf` rather than a regex, since a path is full of characters a
  pattern would have to escape and an escaping bug reads as a needle that never
  matches -- which is the silent direction again.

  It keeps both answers it has to: `fpath=(<dir> $fpath)` still counts, because
  a space follows, and `<dir>/_one` does not, because a `/` does.

- **An rc line is recognised by the **path** rather than by the line, in four
  spellings.** Somebody who added it themselves wrote their own quoting and their
  own order, and the path is the granularity a human checks at. The four are the
  absolute path, `~`, `$HOME` and `${HOME}` -- and the `~` one is **this
  package's own output**, since every generated header and every printed recipe
  writes one, so an absolute-only needle reported `absent` for ever for exactly
  the population that did what they were told. `${HOME}` is the braced form a
  hand-maintained dotfile uses because it survives concatenation, and it was the
  one the first version missed.

  Three details are not decoration and each was a review finding. The home has to
  end at a **separator**, or a needle that merely shares its prefix derives
  `$HOMEa/...`, naming a different variable. The forward-slash rewrite covers the
  **absolute** spelling too, because `join()` backslashes it on Windows where a
  Git Bash user writes `C:/Users/ann/...`. And the slice is from the **edge**
  rather than from the home, because a home of `/` -- which is what a root
  account has in a container -- otherwise loses the separator and derives
  `~home/u/...`. That last one has no observable consequence, measured: `/` is the
  only home the old slice drops a separator for, and there every home-relative
  spelling trivially _contains_ the absolute one, which is in the same list -- so
  a test written for it passed against the defect and was deleted rather than
  shipped.

- **Which shell is a `select()` rather than a `confirm()`, and `$SHELL` is the
  **login** shell.** `$SHELL` is what the login shell was set to, so a zsh
  started from bash still reports bash -- which is why the detection is an
  **initial** on a list rather than a question with a yes. An arrow key is the
  override, and where `$SHELL` names nothing this knows there is no initial and
  the list is the whole question. Driven end to end, because the one thing a unit
  test of the plan cannot say is whether the arrow key reaches it.

- **Every word of the interaction goes to stderr.** `createTerminal()` defaults
  to stdout, and this command's stdout is the script -- so a settled
  `? Which shell? zsh` would land in whatever `app completion zsh > file` was
  redirected into the moment the two forms met. Which is the same call
  `report.ts` makes about asking the stream it is going to, and it also moves the
  **gate**: the prompts refuse unless the terminal they draw on and stdin are
  both terminals, so a bare `app completion > file` from a terminal asks rather
  than refusing. Found by driving the command rather than by a test.

- **With nobody to ask it prints what SIG-139 printed, and Ctrl-C is not that.**
  A pipe, a CI job, `stdin` closed: `PromptError` is what the prompts throw and
  what `byHand()` catches, so the no-TTY branch is the recipes and a non-zero
  exit -- byte for byte what the command did before an installer existed, which
  is what the three pre-existing tests for it assert. `PromptError` carries an
  `aborted` flag, so a Ctrl-C says `Cancelled` rather than reciting a recipe
  nobody asked for. Found by review round 1, which is the half the shared error
  type makes free and the first version read as one case.

  And the recipe is **direction-aware**: an uninstall with a target prints the
  `rm`, and one without prints the shell to name. Both of the second branch's
  halves had no test at all, because every other no-TTY uninstall names a shell.
  Found by review rounds 1 and 3, once each, which is the same hole refilled with
  new code.

- **What it costs is `+199,081 B` over 25 modules on the one path that asks a
  question, and nothing anywhere else.** Which is the whole packaging argument:
  `confirm()` and `select()` are the components barrel, so a statically imported
  one would put the prompt stack behind `app completion bash > file` -- the
  scriptable form, which asks nothing. So the flow is a third module behind an
  `await import()`, and the measurement is better than "small": the body written
  inline took the parse chunk from 21,291 B to 22,527, and moving it out leaves
  **21,176** -- 115 bytes _below_ where it started, because the no-TTY fallback
  text that used to be inline went with it. The printer's own graph was 62,371 B
  over 12 modules and the interactive one 258,740 over 36. The root entry was
  **7,518 B** then and unchanged by this.

  Those two figures are **as of SIG-155**, re-derived with `staticGraph()`
  against a `main` worktree built beside the branch, so each is a difference
  between two builds rather than a figure carried forward: the interactive graph
  is 270,334 B over 41 modules and the printer's 71,253 over 16. Editing the
  startup file cost the printer **+497 B** -- `rcBlock()` and the two markers,
  which `install.ts` holds because the emitters' headers print them -- and the
  interactive graph **+1,145**, with the module count unchanged on both. The
  graphs anybody else pays for moved by **nothing at all**, byte for byte:
  `index.mjs` is 12,009 B over 7 modules and the parse chunk 50,566 over 14,
  identical on both builds, which is the packaging argument holding after the
  feature grew a second writer.

  The ticket's estimate was +180 kB and it held. Re-measure rather than quote:
  these moved by 1,218 B when SIG-151's review round 1's fixes landed in
  `interactive.ts` and nobody re-ran the one measurement the comment says to,
  which review round 2 caught -- and then the pair it was corrected to, 258,740
  and 62,371, was two tickets stale by the time SIG-155 re-ran them, the printer
  having grown 8,385 B and the interactive graph 10,449 since, none of it either
  feature's -- and the same pass found AGENTS.md recording the components barrel at
  **124 kB**, which was four themes and a smaller component set ago and was
  **240,792 B over 27** when this was measured. `components.mjs` grows with what is
  in it, so a figure in this file that only a re-run can confirm is the stale
  snapshot it warns about: three _other_ live copies of that barrel's size said
  239,929 B over 26, from before SIG-136's QR encoder landed, and they are
  corrected with it -- four copies of one measurement at two values is exactly
  the disagreement one of those entries is itself written about.

  `config.mjs` moved too, from 38,101 B over seven modules to **38,239 over
  eight**, because `atomic.ts` is now shared with the installer: 138 bytes of
  preamble for the sharing, which is the honest form of what the store kit costs.

- **The block runs a `compinit` only where nothing has, and the test for that is
  a runtime one -- which is what deleted `RcAnchor`.** That type was a
  three-valued answer to "which line does the `fpath` line have to go above", read
  by grepping the startup file for the word, and its own doc records both that the
  interesting value conflates three states a framework puts a reader in and that a
  table of what runs `compinit` "was built and refused" for having exactly one
  measurable entry. `(( $+functions[compdef] ))` asks the shell at startup instead
  and needs no table: `compdef` is a function only after `compinit` has run, which
  is precisely the question.

  Verified in zsh 5.9 in all three shapes, with a counter on the guarded branch,
  because a redundant `compinit` is **~12 ms** of somebody's shell startup rather
  than nothing -- measured, 172 ms for a first call on a cold `.zcompdump`, 17.6
  warm, and 11.6-12.2 for a second whatever the dump. A bare `.zshrc` runs it and
  registers `_mycli`; a `.zshrc` with its own `compinit` above skips it and
  registers; the Oh My Zsh shape -- a framework sourced above with no literal
  `compinit` in the file -- skips it and registers. `should guard its own compinit
  rather than reading the startup file for one` is that as one set of bytes over
  three startup files, which is the sharpest form of the claim: three files that
  used to produce three different messages now produce one block.

  What went with it is the stale-`.zcompdump` worry "Then restart your shell" was
  written against, and that is worth recording rather than deleting: the installed
  route puts nothing on `$fpath`, so there is no dump in the path to go stale. It
  still applies to the `fpath` recipe a reader may follow by hand, which is where
  `--completion`'s own step now scopes it.

  It is still the case that nothing here **runs** anything: the `compinit` is a
  line in the user's own file, which they approved, rather than this process
  reaching into a shell it does not own.

- **`scripts/terminal-probe.mjs --completion` is where the claims only a
  terminal can settle went.** Five steps, each with its own `the claim:` line:
  what the installer reads and what `$SHELL` is, the bash-completion route whose
  author has never run it, the recipes run in a throwaway directory so that
  nothing touches a home, the `compinit` cache, and what it does to a startup
  file.

  SIG-155 moved two of those and the open question moved with them. The third
  step's zsh recipe is the **sourced** route now, which is what the installer
  takes, with the `fpath` one kept beside it because that one is still a recipe a
  reader may follow -- all three were run before the text was written, and
  `comp=_mycli`, `comp=_mycli` and `complete -o default -F _sigil sigil` is what
  they answer here. The fourth step is no longer about the installed route at all,
  for the reason under the `compinit` guard, and says so rather than being
  deleted. And what is genuinely open is now the **guard** rather than the cache:
  it was verified against a bare `.zshrc`, one with its own `compinit`, and a
  framework sourced above with no literal `compinit`, and never against a real
  prezto, zinit or zplug -- a framework that initialises completion lazily or
  after its own `.zshrc` hook is the finding that step asks for. It
  prints the **shell expression** for the bash-completion directory rather than a
  path it worked out, because a path worked out here is the second reader
  `install.ts` is written against -- and the two rules genuinely part company for
  `XDG_DATA_HOME=./data`, which the text names rather than papering over.

  Three of its own statements were divergent readings of a rule stated elsewhere,
  which is the thing a probe must not be: `existsSync` where the installer asks
  `isFile()`, `~/.zshrc` where `ZDOTDIR` moves it, and then -- in the code written
  to fix the second -- `isAbsolute(zdot)` where `baseDir()` expands a leading `~`
  first. Found by review rounds 2 and 3. Driven under `ZDOTDIR=~/zdot` and read
  `/Users/chris/zdot/.zshrc` back, which is the installer's own answer.

##### Keeping the tests out of the real home

- **`node:os` is mocked, not only `HOME` stubbed, and both halves are load
  bearing.** `paths.home()` memoizes `homedir()` on first read, so a variable set
  after any other test in the worker has already asked is too late -- and
  `vi.mock` is hoisted above every import, so the first ask in the file gets the
  fake. The _variables_ are stubbed as well, because `expand()` reads `%VAR%` on
  Windows and because a second reader added later should find a fake there too.
  This repository has already been bitten by a test that scaffolded into the
  runner's real profile directory because it set only `HOME`, which is why both
  are written down rather than one.

  The first assertion in the file is that `homedir()` **is** the fake, so a mock
  that stopped working is a failure rather than 60 tests quietly writing into
  somebody's home.

- **The home is emptied and recreated per case rather than only created.** It is
  one directory for the whole file, so a `.bashrc` one case wrote is a `.bashrc`
  the next case's `firstExisting()` finds -- which is a test passing on a fixture
  it did not set up, and is how an `EEXIST` creating `.bashrc` as a directory
  turned up.

- **The spawned half points `HOME`, `USERPROFILE` and `XDG_DATA_HOME` at a
  `mkdtemp` box per case**, and `XDG_DATA_HOME` is what the installer reads
  first -- so even a `homedir()` that somehow answered the real home would put
  the script under the box.

- **And the three mode-based cases are skipped where a mode bit means nothing,
  which is two platforms rather than one.** Root passes
  `accessSync(dir, W_OK | X_OK)` on a directory with neither bit set, so a
  rootful CI container would fail them over a premise that is false for the
  runner rather than for the code -- review round 2 flagged the first of the
  two gate cases and round 3 caught the second inheriting it unremarked. And
  **Windows**, where `chmod` only toggles the read-only flag: a `0o200` or
  `0o500` directory is still writable _and_ searchable, and a file chmod-ed
  `0o600` reads back `0o666`. Which is the rule this file already records for
  `write.test.ts`'s own mode cases, and which cost this branch all three Windows
  jobs with the other six green -- the **sixth** instance of the signature
  Conventions names, and the first where one predicate covered two unrelated
  reasons. What stays pinned on both is the half that is not about a bit: the
  executable-file case asks `isDirectory()`, which answers the same for
  everybody.

- **And a test never spells a separator, which the route differential did.** The
  claim is that a route's printed `commands` name the path the installer
  resolved, and `commands` are **shell text** -- forward-slashed on every
  platform -- while `target.file` comes from `join()`. So it compared
  `~\.local\share\...` against `~/.local/share/...` and failed on Windows
  alone. The fix is `replaceAll(sep, '/')` on the test's side, which is the rule
  Conventions states in its sharper form: compare a path against another path
  built the way the subject builds it, and never write the separator.

> Moved: _What the three review rounds found, and what the sabotage pass found after them_, _What the first PR review round found: a recipe that could not work if followed_, _What the second PR review round found: the route that was not where the install was_, _What the third PR review round found: the compinit line that is not there_, _SIG-155: appending the block, and the three guards the sabotage pass had no test for_ — see [docs/history/shell-completion-printed-from-the-tree-the-parser-already-ho.md](../../../../docs/history/shell-completion-printed-from-the-tree-the-parser-already-ho.md).

##### The installer echoes a path inert

- **A path, a program name and Node's own message are escaped where they are put
  into text (SIG-576).** The target path comes from the environment --
  `XDG_DATA_HOME`, `ZDOTDIR`, `HOME` -- and the installer writes into the user's
  own directories, so a control character in one of them reached the terminal
  raw from every message that quoted it: `installer.ts` and `interactive.ts` had
  24 such messages and none escaped. `escapeControls()` is applied **inside the
  placeholder** of the `__` tag, so the key each one looks up is the one it always
  was and a catalog needs no change. `planLines()` and `resultLines()` escape the
  script's path and the startup file's once, at the top. That is the half that
  mattered most: `interactive.ts` writes them to `process.stderr` as they are and
  not through a canvas, which would have stripped a control character, so the
  plan was raw on every install under such a directory and not only on a failure.
- **Node's own error from an uninstall goes through `inertError()`, around
  `lstatSync()` and both `unlinkSync()` calls.** `EACCES: permission denied,
  unlink '<path>'` quotes the path, and this is the case SIG-571 left open in
  `packages/sigil/src/config`: `realPathOf()` is the one function there that does
  not wrap its own throw, because its other callers discard it. The message is
  edited **on the error Node threw**, so `code`, `path` and `syscall` are what
  Node set -- `error.path` is the real path and is never escaped. `readOr()` is
  the other Node message, and it builds a new error, so it escapes both the path
  and the message it quotes.
- **A line somebody may copy has to name the file, which escaping alone breaks.**
  `rm ${shQuote(file)}` kept an `ESC` raw, and `rm '<path with \x1B>'` would name
  a file that is not there. So `shDisplay()` in `interactive.ts` is `shQuote()`'s
  word for a path with nothing in it to escape and the `$'...'` form for one with
  something, each character `escapeControls()` would change written as its
  UTF-8 **bytes**, each one `\xNN`, and the backslash and quote as themselves.
  Bytes rather than `\uNNNN`, which was the first version and was wrong twice:
  bash 3.2, the one macOS ships, has no `\u` and keeps it literal, and in zsh it
  is read through the locale, so `LC_ALL=C` refuses it. And `\xNN` for a code
  point such as U+009B is **one** byte, `9B`, where the file's name holds `C2 9B`
  -- so the character's own number is not what that escape wants. Found by
  review, with each shell handed the printed word. The class is `escapeControls()`'s, asked one character
  at a time, so it is still defined once; `shQuote()` itself is not touched,
  because it writes the startup file, where a shell reading a raw byte is what is
  wanted. The test hands the printed word to `bash` and compares what it prints
  with the path. `$'...'` is not POSIX before 2024 and a plain `sh` such as an
  old `dash` would read it as a literal: it is the form for the two shells this
  module installs for, and the rare path that needs it.
- **The program name is escaped too, though `programOf()` has already taken the
  control characters out of it.** What it left, until SIG-610, was the format
  characters -- a U+202E in a name reverses the line it is printed on -- so the
  escape was what was left to do. It is defence now, since `programOf()` strips
  those as well, and the one rule is applied at every use rather than being
  argued for per name. The recipes `instructions()` prints are given the escaped name:
  a name holding one is not a name anybody could type, so it is the printed form
  that is wrong rather than the escape.
- **The printer's two errors are inert too (SIG-592).** `spec.ts` quotes the
  program name in "is not a name a shell can register for" and `index.ts`
  quotes the shell name in "Unknown shell", and both printed the value raw --
  the printer is the half SIG-576 did not reach, since it is not the installer.
  The name there had been through `programOf()`, so only a format character
  survived, and a U+202E in a name that also holds whitespace was exactly the
  name this message is for. SIG-610 strips those too, which leaves the escape as
  defence, and `completion-errors-inert.test.ts` asserts the stripped name. `spec.ts` and `index.ts` now import
  `util/escape-controls.js`, which was already in the printer's static graph
  through the parser, so the import added no module to it; the byte figures are
  in the PR. Covered by `test/completion-errors-inert.test.ts`.
- **A format character in a program name or a description is stripped, not
  refused and not escaped (SIG-610).** `oneLine()` took out `\p{Cc}` and nothing
  else, so a schema `name` of `my` + U+202E + `cli` -- no whitespace, so
  `registerable()` accepted it -- went into the header comments, `complete -F`
  and `#compdef` as written, and `app completion bash` printed lines the
  terminal drew reversed. A `desc` did the same. `descriptionLine()` now takes
  out the class `escapeControls()` names (`withoutUnsafe()`, the same pattern
  rather than a second one), and `programOf()` is `oneLine()`, so one change
  covers the descriptions, the name in all of its places, and the installer's
  path and marker, which are derived from the same function.

  **Stripped rather than refused, because the name was already being stripped.**
  A control character has been taken out of the name since `programOf()` was
  written, for the reason its own comment gives: the printer and the installer
  must agree about what the name is, and a name each reduces the same way
  does. Refusing a format character would add a second rule beside that one.
  What it costs is that the script registers for `mycli` where the schema said
  otherwise -- and a name nobody could type was never going to be invoked by the
  other spelling either -- and that a script an earlier version installed under
  the unstripped name is no longer found by `--uninstall`, which now looks for
  the stripped one. Not tested, and read from the code. The stripping is not
  uniform with the refusal beside it: `\s` matches U+FEFF and U+2028, so a name
  holding one becomes a space and is refused as two words, where U+200B is
  stripped and the name registers.
  **Escaping is not an option for the name**: `my\u{202E}cli` written into a
  `complete -F` is a different word to the shell, which is what SIG-592's
  escape is right for in an error and wrong for in a script.

  The class is the full `escapeControls()` one rather than `\p{Cf}` alone, so
  a Hangul filler or a variation selector goes from a description as well. A
  joined emoji loses its joiner and a heart its U+FE0F, which is what the
  class costs a description in a menu; the markdown reference prints through the
  same function and pays the same. It is not only emoji: the zero-width
  non-joiner is a letter of Persian and of several Indic scripts, so a Persian
  verb loses the U+200C inside it, which is spelling rather than decoration, and
  a soft hyphen goes too. A command name, an alias and a candidate **value** are
  dropped rather than cleaned, and for a format character as well as a control
  character since SIG-632: see the next entry.
  Covered by `test/completion-format-chars.test.ts`, per shell; its bash
  description case can only assert absence, since bash prints no description. The printer's
  static graph was 91,434 B over 26 modules and is 91,484 B over the same 26 as
  of SIG-610 -- `staticGraph()` over the `completion` chunk -- since
  `escape-controls.ts` was already in it and the change is one function there
  and a line in `descriptionLine()`. Well inside the ceiling `dist.test.ts` holds.

- **A name, an alias and a choice holding a format character are dropped, not
  stripped (SIG-632).** `typeable()` asked `\p{Cc}` and nothing else, so a
  U+202E in `go` + U+202E + `x`, in an alias, or in a `choices` value reached both
  scripts and `app completion bash` printed a reversed line -- the gap SIG-610
  recorded and left. It now asks the class `escapeControls()` names, through
  `withoutUnsafe(value) === value` rather than a pattern of its own, so a
  control character and a format character are one answer and the class is
  still defined once.

  **Dropped rather than stripped, which is the call `typeable()` already made
  for a control character and for the reason it gives.** A command is matched by
  the name argv gives, so a menu offering `gox` for `go` + U+202E + `x` offers a
  token that completes nothing, which is worse than offering none; and the name
  nobody can type without the invisible character is not one a menu could usefully
  offer anyway. This is the opposite of SIG-610's description and program name,
  and for the same reason that entry gives for the opposite call: those are
  _shown_ (or are the name the script registers for), these are _inserted into
  the command line_. One rule over a name, an alias, an option's spelling and a
  value, because `tokensFor()` and `valuesFor()` both go through `typeable()`, and
  `segmentFor()` follows for free: a command whose name is dropped but which has a
  typeable alias is still walked under the alias, and one with nothing left is
  missing from the script, as it already was for a control character.

  What it costs is a choice that is legitimately typeable but holds a joiner or
  a variation selector -- a Persian value with U+200C in it, a heart with U+FE0F --
  is not offered, though typing it still parses. Preferred to offering a
  stripped form, which would type a different value, and it is the same price
  SIG-610 records for a description, paid by omission rather than by loss.
  **This was a decision the ticket left open and is recorded for confirmation**:
  stripping is the alternative if a menu entry for such a choice is wanted more
  than a correct one. The command reference reads the same function, so it lists
  neither a command's name nor the stripped form. **A choice is the exception,
  since SIG-643**: the reference used to read `declaredValues()`, so a list whose
  every entry was dropped printed the hint placeholder and said any value is
  accepted where the parser enforces a list -- reaching typeable text such as a
  Persian value or a heart with U+FE0F as well as a control character. The surface
  now asks `choiceTokens()`, the unfiltered half of the same function, and shows
  each choice escaped, so a page never states a constraint it does not have. Two
  readers still agree about what is _typeable_ -- that is `declaredValues()` and
  is unchanged for the menu -- and differ about what is _shown_, which is the
  question a menu and a page ask differently.
  Covered per shell, for a name, an alias, a choice, a positional choice and the
  whole class, by `test/completion-format-chars.test.ts`; sabotaging `typeable()`
  back to `\p{Cc}` fails the first six and a narrower `\p{Cf}` pattern fails the
  whole-class pair.

- **What is not covered.** The confirm and select prompts' own messages carry
  the escaped name as well, but nothing tests that: they are drawn by a canvas
  that strips what they hold, so the escape there is defence and a sabotage of it
  fails no test. `planInstall()` and `applyRc()` write the path into the startup
  file through `shQuote()` raw, which is correct for a file and is not output.
  `test/completion-escape.test.ts` is skipped on Windows, which cannot create the
  name. The refused `unlink` is a stand-in throwing Node's error as Node shapes
  it, because a real one needs a read-only directory -- a mode `executable.test.ts`
  counts, and one root does not have -- and nothing else makes it fail after a
  read that succeeded.

##### What is deliberately out

- **Editing a line this did not write**, which is what is left of SIG-151's
  refusal to edit a dotfile at all and is the half that stands: a `.zshrc` is
  often under version control, there is nothing in one to upgrade, and a wrong
  guess there is somebody's shell. So `theirs` is reported in both directions and
  `removeRc()` cuts only a span `blockSpan()` found.
- **An Oh My Zsh route, which would need no startup-file line at all and is the
  shape the bash side already has.** Oh My Zsh puts `$ZSH_CACHE_DIR/completions`
  on `$fpath` itself, at line 68 of `oh-my-zsh.sh`, so a `_app` dropped there is
  loaded with **nothing added to any file** -- measured, and its own `charm`
  plugin writes a generated completion into exactly that directory, which is as
  close to a sanctioned location as a framework offers. `omz reload` clears only
  the compdump, so it is not swept. That is `bash-completion`'s own user
  directory one shell along, gate and all: the directory existing is what stands
  in for a version check, because `$ZSH` is set only inside a zsh that sourced
  the file and reaches no environment this process has.

  Refused **here** rather than refused outright, and the distinction matters: it
  is a new `RouteId`, a tier in `installTarget()`'s search, an uninstall path and
  a row in every script's header, taken inside a round about a sentence -- which
  is the call this file records for narrowing the toolchain's type check inside a
  caching ticket. It also writes into another tool's **cache** directory, where
  `bash-completion`'s is an XDG data directory documented for user completions,
  so the two are not on the same footing and that is a decision somebody should
  take on its own terms. What the message fix buys in the meantime is that the
  one-line edit it asks for is followable, which it was not.

- **An `--install` flag or an `install` subcommand**, with the reason at the top:
  the bare spelling was already a command whose whole output was instructions.
- **Running `compinit` or sourcing anything**, which is a shell's own business
  and would be this process reaching into one it does not own.
- **fish and PowerShell**, which is SIG-139's refusal unchanged and unaffected:
  the routes are a map keyed by shell, so a third one is a route plus an emitter
  plus a run by somebody who has that shell.
- **A `--path` override** for where the script goes. `XDG_DATA_HOME` is the
  knob the format already has, the routes are what the header and the
  instructions print, and a fourth spelling of "where does this go" is a second
  answer to the question the table exists to answer once.
- **Tightening the replace window to the planned bytes**, with the reason under
  the re-read: the question names the path, and the destructive direction is
  refused at any age.
- **Finishing a machine that holds two of ours in one call**, with the reason
  under `installTarget()`: it would mean a plan that names two files and a
  question about both, and a guess there deletes a second file the reader was
  never shown. One call acts on one of them and a second `--uninstall` takes the
  other out.
- **A demo under `demos/`**, and that is a decision rather than an omission.
  `demos.test.ts` spawns each one with the **real** environment, so a demo of
  this writes a script into the runner's own home -- which is the one thing this
  ticket's tests are built to make impossible. And it spawns with stdin
  `'ignore'`, so such a demo would take the no-TTY branch and print the recipes
  SIG-139 already prints, exiting 1: a third entry in that file's two-demo
  exception list, shaped exactly like the thing a demo cannot show. The real
  thing is driven by `terminal-probe.mjs --completion`, which asks a human to
  run the two recipes in a throwaway directory, and by
  `packages/cli/test/completion-install-tty.test.ts`, which spawns the real
  binary over a faked terminal with `HOME` pointed at a box.

### A shell-word splitter, on the root entry, with no expansion (SIG-711)

`src/completion/words.ts` is `splitWords()`, `wordAt()` and `quoteWord()`: a typed
line into the words a shell would split it into, each with the range it came from,
and a value back into text that splits to it. A REPL that runs commands through
the parser needs the first, and completing the word under a cursor needs the
other two. The grammar is written out under "A typed line, split like a shell
would" in `docs/parser.md`; what follows is why it is that grammar.

- **POSIX `sh`, and nothing is expanded, on every platform.** A prompt is the
  app's own rather than the platform's shell, so `cmd.exe` and PowerShell quoting
  is not a thing to follow on Windows, and `$HOME`, `~`, a glob, a substitution,
  `#` and `| ; & < >` are ordinary characters of a word: expanding any of them
  would make a line mean one thing at the prompt and another in a terminal. It
  follows that `quoteWord()` quotes a word holding one, which is what keeps what
  it inserts meaning the same in both places. Decided in SIG-711's comment.
- **`$'...'` is read, which the decision did not list, because `quoteWord()`
  has to write it.** A control character, a format character and the rest of
  what `escapeControls()` names must not come out raw: a candidate that is a file
  name holding `ESC` is a terminal sequence the moment a line editor draws it,
  and a U+202E inside a quote reorders what the reader sees. POSIX single quotes
  can hold one only raw, so there is no way to say it inside the decided grammar.
  `$'...'` is the way every shell has of saying it, POSIX.1-2024 adopted it, and
  it is a quote and not an expansion -- the line means the same in bash and zsh,
  which is the property the no-expansion rule is for. It is also what
  `shDisplay()` already printed a path in for the installer, so the escaping is
  `ansiCBody()` in `quote.ts` and both call it. The reader takes `\xNN` and
  `\NNN` as **bytes** and decodes a run of them as UTF-8, because that is what a
  shell in a UTF-8 locale does and what `quoteWord()` writes -- one spelling that
  names the same string in bash 3.2, which has no `\u`, and in zsh; `\u` and `\U`
  are read too, since they are common to type. An escape it does not know --
  `\cX`, zsh's `\C-` and `\M-` -- stays as typed, where each shell has its own
  answer, bytes wait across adjacent `$'...'` parts as they do in a shell, a NUL
  from `\x00` is kept in the value where bash truncates at it (so `quoteWord()`
  of a string holding one round trips through this reader, and not through bash;
  see "A NUL is written and not refused" below), and `$"..."` is a `$` and a double-quoted part rather
  than a translated string.
- **The `TextDecoder` keeps a byte order mark.** `new TextDecoder()` drops a
  leading U+FEFF, which is itself a format character that `quoteWord()` writes as
  `\xEF\xBB\xBF`: a random string starting with one came back one character
  short, found by the round-trip property and by nothing written by hand.
  `ignoreBOM: true` is what makes the escape and the read agree.
- **A carriage return ends a word, which `sh` does not do.** A line pasted with
  CRLF endings would otherwise carry a `\r` into the last word; a `\r` a value
  really holds is written `$'\x0D'` and read back. Review round 1 asked for it
  to be written down.
- **A leading `=` is quoted.** The bash script's class has `=` in it, and bash
  expands nothing there, but zsh reads `=ls` as the path of `ls`: `quoteWord()`
  is the one writer meant to be read by a shell as well as by `splitWords()`,
  so a word that starts with one is single-quoted. The bash script is unchanged.
- **`before` is what was typed to the cursor, read on its own.** Not a prefix of
  `value` when the cursor splits a construct: between `$` and `'` it is `$`, after
  a `\` inside double quotes it ends in one, and inside a byte run it is the
  U+FFFD those bytes decode to alone. A completer matching on `before` finds
  nothing at those cursors, and nothing at a cursor inside a surrogate pair
  either, which is an index a caller does not produce. Review round 1 found the
  cases; reading the rest of the line to make `before` a prefix would make it
  what the line says rather than what was typed, and was not done.
- **A line continuation before an opening quote does not move `from`.**
  `wordAt()` takes it from the quote's own index, not from the word's start, so
  `x \<newline>"ab` replaces after the quote and not inside the continuation
  (found by review round 1; pinned in `completion-words.test.ts`).
- **One definition of a safe character, and a measurement of where it differs.**
  `quote.ts` holds `SAFE_PUNCTUATION`, which the bash script's `__x_put` tests a
  candidate against (`[![:alnum:]_@%+=:,./-]`, generated from the constant, so the
  script is byte for byte what it was) and `quoteWord()` reads for a bare word.
  `bashQuote()` has no safe class -- it always quotes -- so the shared thing is
  the class the script already had. The one difference is letters and digits:
  bash's `[:alnum:]` is whatever the locale says, and `quoteWord()` takes the
  Unicode letters, marks and digits, so `caf\u00E9` is bare. A character
  `escapeControls()` would change is never bare even where it is a letter or a
  mark (U+3164, U+034F, U+FE0F), because the check for that goes first.
  `shQuote()` moved here from `install.ts`, which re-exports it, because
  `install.ts` is the installer's graph and `quoteWord()` is on the root entry.
- **A word's `quote` is how it began, and the line's `open` is what it ends
  inside.** The two are different questions: `a'b'"c d` began bare and ends in a
  double quote, and a caller that wants to preserve the user's quoting needs the
  second at the cursor rather than at the end of the word. `wordAt()` answers it
  per cursor: `quote` is set only when the cursor is inside the quote the word
  **opened with**, and then `from` is just after it, so
  `quoteWord(candidate, quote)` replaces `[from, cursor)` and keeps the user's
  quote. In any other position `from` is the word's start and `quoteWord(candidate)`
  replaces the whole of it, which changes the quoting of `foo"bar` but can never
  produce a word that splits to something other than the candidate. A replacement
  stops at the cursor and text after it stays, as readline does.
- **A context leaves its quote open.** `quoteWord(value, "'")` is what goes
  after an opening `'`, and it ends **inside** it, so the caller appends the
  closing quote when the completion is final and not when it is a common prefix.
  Inside `'` the one thing that cannot be said is `'`, written `'\''`; inside `"`
  it is `\`, `"`, `$` and a backtick; and anything unsafe steps out into its own
  `$'...'` and back, so the quote is open again at the end in every case.
- **An unterminated quote is a state and not an error.** `splitWords()` reports
  `open` -- `'`, `"`, `$'`, or `\` for a backslash with nothing after it -- and
  the last word holds what was typed of it. Whether that is an error or a
  continuation line is the REPL's `isContinued()` (SIG-712), because a splitter
  that decided would decide for every prompt. A backslash before a newline is a
  continuation inside and outside double quotes, as in `sh`, and reads as nothing.
- **A cursor outside the line throws.** `wordAt()` raises a `RangeError` for a
  cursor that is not an integer from `0` to `line.length`, and does not clamp:
  an editor that passes one is wrong about its own buffer, and a clamp hides it.
  Positions are indices into the string, as `slice()` reads them, so a character
  outside the BMP is two; a caller moving by grapheme converts at its own edge.
- **It is on the root entry, and that costs 3,474 B.** Decided in SIG-711 -- no
  subpath, since the REPL and `commandRepl()` load the parser anyway. The root
  entry's static graph was **17,911 B over twelve modules** before and **21,385 B**
  after, which crossed the 20 KiB ceiling in `dist.test.ts`; it moved to 26 KiB.
  Re-derive with `staticGraph()` rather than reading these.
- **Proved against the shells, and against itself.** The round trip is a
  property over random strings from an alphabet weighted towards what goes wrong
  -- quotes, backslashes, newlines, controls, format characters, surrogates --
  through every context, and `quoteWord()`'s output is also run through bash and
  zsh when they are installed, since the model and the diff share an author and
  an assumption wrong in both would pass.

  **Which shells** is every `bash` and `zsh` the machine has, once each by resolved
  path (`bash` on `PATH`, `/bin/bash`, a Homebrew one), under `LC_ALL=C` and under a
  UTF-8 locale where `locale charmap` says there is one, with the version and the
  locale in each assertion's message and a shell that is absent a skipped test that
  names it (SIG-740, reshaped by SIG-758 below). The ticket was bash 5, which the author's machine did not have: it
  reads `$'...'` differently from bash 3.2 in `\u` and `\U`, which 3.2 leaves as typed, and from
  zsh in `\c`, and a run of `\xNN` is one character or several bytes by the
  locale. `quoteWord()` writes none of the escapes and writes `\xNN` as bytes, so the C
  locale and a UTF-8 one should read it alike, which the matrix checks rather than
  assumes. On a Linux runner the test fails if no bash 5 was found, and a CI log
  prints the shells it ran, because a passing test prints nothing. The named cases are
  those places: a control character, a C1 control, a format character before a hex
  digit (`\x` takes two digits, so `a` after it is a letter), a multi-byte
  character, a sequence valid as UTF-8 only together,
  and a literal `\u`, `\U`, `\c` and `\x` in the value.

- **A NUL is written and not refused, and the two shells' answers are pinned
  (SIG-758).** bash cuts `$'...'` at a NUL and zsh keeps it: `quoteWord('a\0b')` is
  `'a'$'\x00''b'`, which bash reads as `ab` and zsh as `a\0b`, and in a `$'` context
  bash reads `a` where zsh reads all three. No argv, file name or environment value
  can hold a NUL, so there is no spelling the two could agree on and nothing a shell
  could be given that means it. The choice was refuse or document. Refusing is a
  `throw` from the function a completion popup calls, over a string that cannot be a
  real candidate, and it would break the round trip the property test and
  `splitWords()` rest on (a NUL it is told of is kept, above); a word read short by
  bash is the lesser answer and is where the difference already lives. So
  `quoteWord()` is unchanged and its docblock says so, and `a NUL the way the shell
  does` in `completion-words.test.ts` runs both shells and pins each one's answer, so
  a shell that changes how it reads one fails there rather than in somebody's prompt.
- **Shells are found in a `beforeAll`, run isolated, and zsh is installed on
  Linux CI (SIG-758).** Discovery used to run while the file was collected, so a
  slow `which` or a shell that hung was collection's failure and a missing shell
  was a decision made before any test existed. It is a `beforeAll` now, and each
  test per shell kind calls `context.skip()` naming what was not found, so a
  runner that lost bash or zsh reads as a skip with the reason. The per-shell
  test names of SIG-740 went with it -- one test loops over every bash or zsh
  found, and the failing one is named in the assertion message, with the
  version, the path and the locale. Isolation is `zsh -f` and, for bash, a spawn
  environment without `BASH_ENV`, the script a non-interactive bash runs first
  and the one a runner's profile is likeliest to set. `ENV` is read by an
  interactive or `sh`-mode shell only and `SHELLOPTS` changes options without
  changing what a script prints, so neither is removed: a variable in the list
  has to be one a test can show matters. `should not read the runner's own
  startup files` points `BASH_ENV` and `ZDOTDIR` at scripts that print, and the
  answer is `ok` only while `-f` and the removal are in place; it unstubs them
  as it finishes, because a stub that outlived it made every later zsh test read
  its `.zshenv` -- found by review, and what looked like this machine's own
  start-up files failing twelve tests. `zsh -f` still reads `/etc/zshenv`, so
  isolation is from the user's files and not from the machine's. The Ubuntu
  runner image has no zsh, so `test.yml` and `publish.yml` (whose `pnpm test` hits the
  same assertion) install it on Linux
  and the Linux assertion that fails when no bash 5 was found asks for a zsh too.
  macOS has both, and Windows runs neither.

### What can be typed here, asked by the shell scripts and the REPL alike (SIG-713)

- **`typed.ts` is the half of `spec.ts` that answers "what can be typed here", and
  `commandRepl()` asks it too.** Which tokens reach a subcommand, which of them a menu
  lists, an option's spellings and the values a slot takes, what nobody can type at
  all, and which subcommands a level offers (`offeredChild()`, lifted out of the
  spec's walk with its three refusals unchanged). The two callers differ only in the
  walk: `completionSpec()` imports every module, except a mounted sigil extension's,
  because it runs once at install time, and the REPL's `command-line.ts` imports only
  the commands a line names. Moved rather than copied, and `spec.ts` re-exports what
  it exported before, so every test of shell completion and of the command surface is unchanged and still passes --
  which is the claim the ticket asked to be held. Nothing in `typed.ts` loads a
  command, so the REPL's facade could import it statically; it does not need to, and
  reaches it with the rest of the walk behind an `await import()`. The REPL's own
  decisions are under "An app's own commands as a REPL" in `src/components`.

### A completion source: values from live data, asked at the tab (SIG-753)

- **`complete` on an option and on an argument, beside `choices` and not in
  place of it.** `choices` is a list read once, when the schema is built, so a
  value that comes from the world -- an instance, a branch, a row -- could not be
  offered: `describe <name>` listed nothing though the shell knew which instances
  existed. `complete` is a function called when somebody asks, and it **suggests
  and never validates**. A value it did not suggest is accepted exactly as one
  that no list named would be, and a value outside `choices` is refused whatever it
  said -- the parse never reads it. Like `choices` it belongs on an option whose
  format carries a hint, and `'--name': { complete }` is refused by `initOption()`
  rather than made valued (SIG-1154); the inferred type of the value is
  unchanged. A source that is not a function is a `TypeError` where the schema is
  built. It is editable in place after init, as `choices` is, since nothing is derived
  from it.

- **What it is handed is the words and the value, and no parse.**
  `({ typed, words, signal })`: `typed` is the value to the cursor with the quoting
  and an `--opt=` prefix taken off, `words` are the words before the word being
  completed with their quoting off and the program's name left out, and `signal`
  aborts when the answer is no longer wanted. There is no `argv`, deliberately: a
  line being typed has no parse, because what it has not typed yet is exactly what a
  parse would refuse it for. A source that wants the zone typed so far reads it out
  of `words`. It returns an array, sync or async, of strings or of `{ value,
  description }` (below); anything in it that is neither is dropped, a repeat is
  dropped, and so is a value `typeable()` refuses,
  which is the rule every other candidate answers to -- a value is inserted into the
  line, so a cleaned one would be a different token. The result is **not** filtered
  by `typed`: the REPL ranks by it and each shell script filters by it, so a source
  may return everything and need not look at it, and one that can ask for less may.

- **One function answers, and it never throws.** `callSource()` in `typed.ts` is the
  one place a source is called, by both readers. A source that throws, rejects,
  returns something that is not an array, takes longer than `COMPLETE_TIMEOUT_MS`
  (one second) or is aborted has offered nothing of its own, and what happened is
  logged under `DEBUG=sigil:completion` and shown nowhere else: a completion is a
  convenience on a prompt, and a prompt does not break because a lookup did. The
  timeout is one number for the REPL and the scripts alike, since the scripts' query
  runs this same function in a process of its own. A source ignoring `signal` runs on
  in the background and is not waited for; one holding a connection should let go on
  the signal, which is also aborted after a **success**, so a source cannot tell the
  two apart and does not need to. `CommandLineOptions.timeout` shortens it for a test.

- **How a source and `choices` combine, which `valuesAt()` is.** With both, what the
  source says is narrowed to the choices, so that nothing is offered that the parse
  then refuses -- it is the ranked or filtered view of a list that was already the
  whole of what is valid -- and when it offers nothing because it failed, `choices`
  is what is offered, as it was before there was a source. A source that **succeeds
  with nothing in the choices** offers nothing, which is the source saying nothing
  matches, and is not the same as failing. With a source alone, what it says is
  offered beside the type's own words (`true` and `false` on a `bool`), which are
  `valuesFor()`'s and are not replaced. With neither, `valuesFor()` is the answer
  exactly, so a declaration with no source gets what it always got.

- **The REPL answers sync where there is no source and async where there is.**
  `complete()` in `command-line.ts` already returned a promise when a module had to
  be loaded, and `Repl`'s completer takes either, so a slot with a source returns one
  and every other slot is answered on the frame of the key as before. The slot is the
  walk's own -- `read()` finds the option whose value is being typed or the
  positional the cursor is at, **by position**, so an argument list whose second
  entry alone has a source is asked only at the second. `Reading.words` is what the
  walk had already split. Nothing in `components/command-repl.ts` changed.

- **The shell scripts ask the app, and that is the one place a tab costs a process.**
  The script entry above says why a script is static and what a process per tab
  costs, and that reasoning stands for everything but this: a source is a function of
  an app's data and only the app can call one. So a slot **with a source** runs
  `app completion --live=<the line typed so far>` and every other slot is the baked-in
  script it always was. A script for an app with no source is **what it was**, header
  comment included -- the functions and the call sites are emitted only
  when `asksApp()` is true -- apart from `_add` in bash, which every script has and
  which SIG-783 changed (below); and one with a source says in its header that a tab runs
  the program for those slots and nowhere else.

  The line is **one argument in the attached form**, because nothing after `--` is
  allowed on an app that does not set `allowExtraArguments`, and as separate words a
  `--zone` among them is read as an option of `completion`. An attached value is
  taken exactly as typed, which is the rule it is there for. The script joins the
  words the shell split -- already rejoined by `_join`, in bash -- with a space, with
  their quoting **still on**, so the app reads the line the way the REPL reads one:
  `openCommandLine()`, the same `read()`, and `values()` where the REPL has
  `complete()`. `answerLive()` in `live.ts` is that and nothing else.

  **The exit status and a marker are the protocol.** The answer is a line holding
  `sigil-live-answer` and then one value per line, on stdout. `0` with the marker
  means the app answered -- possibly with nothing -- and `1` means it had nothing to
  ask, because the slot has no source: the script marks a **command** as having one
  when any of its positionals does, since which positional the cursor is at is what
  the app works out, and the cursor may be at another. A status of `1`, or of anything
  else -- the program is not on `PATH`, the app crashed -- **or a stdout with no marker
  in it** is the script offering what was baked in, which is `choices` and the type's words, and for a slot with neither
  is `-o default`'s files in bash and `_files` in zsh, exactly as for any slot with
  nothing declared. Where the app **did** answer, its answer replaces the baked-in
  list for that slot instead of adding to it, which is what lets a source narrow
  `choices` and what keeps a value from being offered twice. stderr is sent to
  `/dev/null`, so a source that logs does not draw on somebody's prompt, and stdin is
  redirected from `/dev/null`, so a source that shells out to something that prompts cannot read the user's
  keys. **The marker is what makes stdout trustworthy**, which stderr's redirect could
  not: a source or a hook that prints -- `console.log('x')`, a banner -- would
  otherwise become a candidate. What comes **before** the marker is dropped, and the
  query writes a newline ahead of it so that a source that left a line unfinished does
  not glue itself to it. It is also what makes a foreign program harmless: an app
  whose own `completion` command prints and exits `0`, or whose `completion: false`
  leaves a default command to run on the undeclared `--live`, answers with no marker
  and so with nothing. (Found by review: the first version said such an app
  "answers no query", and it did answer -- with whatever it printed, which a script
  offered as candidates.) The answer starts at the **last** marker line in both
  shells, and the app leaves out a value that is the marker itself, so neither what a
  source printed nor a legal value can end or fake it.

  **An answer with nothing to offer is files, in both shells (SIG-783).** A source that
  succeeds with an empty list is `0` with a marker and nothing after it, and so is one
  none of whose values match what was typed, since the app does not filter and the
  script does. bash's `-o default` turned an empty `COMPREPLY` into file completion and
  zsh returned `0` and offered nothing, so the two disagreed -- and the ticket's own
  guess was "nothing, since the app answered". It is files, for two reasons. It is what a
  **baked-in** list that matches nothing already does in both shells -- bash's
  `-o default`, and zsh's `_describe ... && return 0` falling through to `_files` -- so a
  slot whose values came from `choices` and one whose values came from a source behave
  alike when nothing matches, which is the one comparison a user can make. And "nothing"
  is not available in **bash 3.2**: `compopt +o default` is bash 4's, and the
  alternatives were measured in a real readline -- a single candidate equal to the typed
  word inserts nothing and appends a space, an empty-string candidate does the same, and
  two identical ones are collapsed to one -- each a visible artifact where files is
  not. So it is zsh that moved: `_ask` returns `0` for values offered, `1` for no answer
  (which falls back to what was baked in), and `2` for an answer that left nothing,
  which the caller sends to `_files` and **not** to the baked-in list, because the app's
  answer replaced that. Covered for both shells in
  `packages/cli/test/completion-live.test.ts`; the bash half asserts a `COMPREPLY` with
  no placeholder in it, and an earlier version of its harness dropped empty lines and
  could not have failed on one.

  **`--live` is refused inside a host's `commandLine()`, with a usage error (SIG-784).**
  Typed at a `commandRepl()` prompt, or run through `commandLine().run()` by a host
  with a screen of its own, the query wrote its answer to the real stdout -- past the
  host's output capture -- and then ended the whole host process from the write's
  callback. Three fixes were on the ticket: refuse it, answer through the host's output
  and do not exit, or hide `completion` from the REPL. The first, because the query is
  a protocol between a script and a process the script spawned, and printing marker
  lines to a person at a prompt has no meaning there; the second would build a way to
  run the protocol that nothing asks for, and the third would take `completion --help`
  and the installer from a REPL that can reasonably run them. It is `unknown-option`,
  exit `2`, thrown before anything is written and before the source is called: the
  closed `UsageErrorCode` has no `unavailable` and one code is not worth adding for
  a flag nobody types. How it tells: `commandLine().run()` hands `main()` a copy of
  the schema marked by `hosted()` in `command-line.ts`, a `Symbol.for()` key so that
  two copies of the package agree, and the handler asks `isHosted(state.schema)`.
  Marked in `run()` rather than by `withReplCommands()`, because that is only applied
  for a `session` and a host with its own `Repl()` has none. The test is in
  `test/components/command-line.test.ts`, and a run that does not come back is how it
  fails when the guard is removed.

  **Two more kinds of caller reached it unmarked, and one rule covers them (SIG-862).**
  The testing helper (`runCommand()`) and `@ttylabs/mcp`'s call child each run `main()`
  in a process that is somebody else's, and a nested `main()` over the app's own schema
  inside a hosted line had been measured and left. Reproduced rather than read: through
  `runCommand()` the process ended mid-run with exit `0` and nothing said, and a call's
  child exited `1` without ever sending its answer. The question had been "mark the
  schema in each caller, or carry the mark by async context like `run-output.ts`".
  **Neither alone.** The query refuses when `isHosted(state.schema)` **or** `isNested()`.
  A mark on the schema is the one thing a caller can say, and `runCommand()` and
  `commandLine().run()` say it -- `hosted()` moved to `hosted.ts` so that the testing
  entry does not import the command-line reader to write one symbol. A `main()` that is
  inside another one is something `nested-call.ts` already knows by async context, so
  that is read rather than a second slot being added: it covers the MCP child, which is
  a nested `main()` inside the server's `mcp --mcp-call` run and could not mark
  anything because `hosted()` is not published, and it covers a command that runs the
  app's own schema again, which a mark on `state.schema` can never reach. What it costs
  is that two top-level `main()`s in flight at once are read as nested, which
  `nested-call.ts` already says of itself, and so is a **launcher**: a bin whose outer
  `main()` forwards argv to a second one over the app's own schema is a nested `main()`
  too, and the script's query to it is refused (measured; before this change it
  answered). That is the shape the ticket asked to cover -- a nested `main()` is
  indistinguishable from the one a host starts -- so the limit is taken and stated in the
  README: a script's spawn is refused unless it is the only `main()` in its process,
  and the script then offers what it carries. The MCP child is not reachable from a client:
  `completion` is not a tool, and the server answers `Unknown tool`, so the test speaks
  to the child over IPC as the server would. Covered in
  `test/completion-live-hosts.test.ts` (the helper, a nested `main()`, and that the
  one a script spawns still answers) and `packages/mcp/test/mcp.test.ts`, each
  sabotaged by taking its half of the guard out.

  **The query ends the process itself, from the write's own callback.** It calls
  `process.exit()`: a source may have left a handle open --
  a connection pool, an interval -- and a tab must not wait on it, which is the one
  thing the timeout cannot do, since it bounds the source and not what the source
  left behind. The exit is in the callback of `process.stdout.write()` and not after
  a `writeOut()`: `writeOut()` is synchronous only for a regular file, and into a
  pipe -- which `$(...)` is -- `write()` queues what the pipe will not take yet, and
  `process.exit()` drops the queue. The first version cut an answer at 64 KiB, in the
  middle of a value, and exited `0`; the fixture's `huge` command is about 370 KB. It is why nothing exercises the `completion --live` handler through
  `main()` in a test: `process.exit()` would end the worker. `answerLive()` is tested
  in process and the handler by spawning, in `packages/cli/test/completion-live.test.ts`,
  which drives a real bash and a real zsh over a fixture app that imports the built
  package.

- **A description beside a suggestion: `string | { value, description }` (SIG-782).**
  A source returns strings, objects, or both, and a plain `string[]` is a source whose
  values have nothing to say, unchanged. The shape is the entry's rather than a second
  return type, so one list can describe some of its values; `CompleteEntry` is the
  exported type. `callSource()` answers `Suggestion[]` and `valuesAt()` and `values()`
  follow, so a **description travels with its value** through every step that used to
  carry a string: `choices` narrowing keeps it, the type's own words (`true` and
  `false`) join it, and the REPL's popup shows it as the `hint` it already has for a
  command. A description goes through `oneLine()` like every other, so it is one line
  with nothing a terminal would act on, and one that comes to nothing is none. A repeat
  keeps the first position and the first description, and **takes a description the first
  lacked**: listing a value twice, once bare, should not lose what was said about it. An
  entry with no string `value` is dropped as a non-string always was.

  **The protocol is `value<TAB>description`, and it needs no escaping.** A tab is never in
  a value, because `typeable()` refuses every control character -- which is also what
  keeps the value as it is inserted -- and a description is one line, so the first tab
  on a line is the only one that means anything. A line with no tab is a value alone,
  which is every line a script written before this reads. Any other separator, or a
  value that could hold one, would have needed an escaping rule written twice in two
  shells. The marker test is unchanged and still exact on the whole line, so a
  description cannot make a line the marker, and a **value** that is the marker is
  still left out whatever it says. bash cuts at the tab, because it has nowhere to show
  one; zsh builds a `_describe` pair from the two halves (next). Covered in
  `packages/cli/test/completion-live.test.ts` for the bytes and for each shell, and for
  the REPL and `liveText()` in `packages/sigil/test/completion-live.test.ts`.

- **zsh sends live values through `_describe`, so they follow the user's styles
  (SIG-783).** They went through `compadd`, where a baked-in value went through
  `_describe -t values value`, so a live value ignored the user's `tag-order`,
  `group-name` and `list-colors` settings for `values`. Both are one call now. A pair is
  built from each line: the value with `\` doubled and `:` escaped, the way `_describe`
  reads a name (`zshPair()` says why, and this is the same rule written in zsh at run
  time), then `:` and the description when there is one, which is left alone for the
  reason `zshPair()` gives. Observed in an interactive zsh under a pty with `compinit`:
  the menu lists the described values beside their descriptions and the bare ones
  apart, and a value of `a:b\c` is listed whole. A description's own backslash is
  **dropped by `_describe`'s display**, for a baked-in one as well, so it is neither
  this module's nor new. `_describe` returns non-zero when nothing matched what was
  typed, which is how the "nothing matches" half above is reached.

- **bash's loop was quadratic in the length of the answer, and is linear now
  (SIG-783).** The ticket measured "about 200,000 values took around 5 s, filtered", and
  the unfiltered case showed the cause: **20,000 values took 40 seconds** and 10,000
  took 13, because bash 3.2 copies the caller's whole positional-parameter list for
  **every function call** made inside a function holding it, and `_add` called `_put`
  once per value with a 20,000-element `$@`. The list is moved into an array and `set --`
  clears the parameters before the first call, which is 0.7 s for 20,000 unfiltered and
  7.7 s for 200,000. Measured to be innocent: appending to an array, `read`, `case`.
  What is left in the filtered case is the ticket's own figure, about 4.4 s at 200,000,
  and is what a read loop and one `case` per line cost in 3.2. It is **not worth a
  second mechanism**: splitting the answer on `IFS` was tried and is fast for the split
  and ruinous for finding the last marker, where `${out##*marker}` over a 3 MB string had
  not finished after two minutes. So a source that returns that many should **narrow by
  `typed`**, which it is handed, and the README says so. `_add` is every bash script's,
  and its change is the one thing a script for an app with no source gained: the same
  output, in the same order.

- **`--live` is hidden and a protocol, and an app that has its own `completion` has no
  live scripts.** It is on the parser's `completion` command, where
  `registerCompletion()` is the only thing that adds it, and hidden because a menu
  that offered it would offer something nobody types. An app that declares its own
  `completion` -- or `completion: false` -- keeps it and gets none of this: the
  script's query goes to that command, which writes no marker, and the script offers
  what it carries. Nothing outside the package can print a script for such an app,
  since `completionScript()` is not exported from a published entry, so this is a limit
  that cannot currently be reached rather than one worth a second query mechanism.

  **`completionScript()` stays unexported, and the README says so (SIG-785).** The ticket
  was to export it from a subpath, or to document that an app which replaces the command
  gives the scripts up. Nothing in the repository declares its own `completion`: every
  `completion: false` in `examples/` and `demos/` is an app with no use for a script
  at all, which is the opposite case. A new subpath is a published name that can never
  quietly change, and it needs an app that is expected to own the command; none is, so
  there is no caller to convert and no reason to write the name. The README states the
  limit where it states the fallback. What would change it is an app that must name its
  own `completion` command -- one that wraps another tool's, say -- and still wants
  sigil's scripts under a different one; that is the caller to export for.

- **The source's timeout bounds an async source, and the script bounds the rest
  (SIG-783).** The one second is a `Promise.race()`, so a source that **blocks the
  thread** -- a long synchronous loop, `execFileSync()` -- is not interrupted, and
  neither is the app's startup or a command module's import. In the REPL a blocking
  source freezes the frame, and a source should be async and give up on `signal`. In a
  script it is the process that is stuck, and `query.ts` bounds that:
  `LIVE_TIMEOUT_SECONDS` (three) from the script starting the app to its answer, after
  which the app is killed and the status is non-zero, so the caller offers what was
  baked in as for any failure. Three is longer than the one second on purpose, so a source
  that is merely slow is still ended by the app's own bound and this is only ever what a
  hung process meets. There is no `timeout`: it is GNU coreutils, macOS has none, and
  macOS ships bash 3.2. It is a **background job and a watchdog**, the same
  lines in both shells (sixteen since SIG-864's file and trap), and each part is there for
  something observed:
  - **A subshell with its stderr closed.** A job killed by a signal is reported by the
    shell that waited for it, to the user's terminal.
  - **The watchdog's output is `/dev/null`.** `$(...)` returns when every holder of its
    pipe has let go, and the watchdog's `sleep` would hold it for the whole three seconds
    after the app had answered in thirty milliseconds.
  - **The watchdog traps `TERM` and takes its `sleep` with it**, because it is killed
    when the app answers first, and without the trap the `sleep` is left running.
  - **`pkill -P` before `kill`, and both `-9`.** A program that is a shell function or an
    alias runs in a subshell and the real process is that subshell's child, so killing only
    the subshell leaves the app running. The test's program is such a function. `KILL`
    because an app that handles `TERM` and then blocks the thread outlived a `TERM`
    (found by review: a 12 second tab).
  - **zsh `unsetopt bg_nice`**, in the subshell: zsh runs a background job at nice 5, and
    the app used to run in the foreground (found by review, measured `5` against `0`).

  **The answer goes to a temporary file, and that is what bounds a descendant and a
  Ctrl-C (SIG-864).** The first version left the app's stdout as the pipe `$(...)` waits
  on, so a descendant the kill does not reach -- a wrapper script that does not `exec`,
  under a program that is a shell function, where `pkill -P` reaches one level -- held the
  tab until it let go (measured in both shells: `sh -c 'sleep 12; echo hi'` made a
  12 second tab). The review's suggested fix was taken, once a second thing it fixes was
  measured: the app is started with `>"$__f"` for a file made by `mktemp` in `TMPDIR`
  and `cat` writes it out after `wait`, so nothing but the subshell holds the pipe and
  the tab ends with it. A file per tab was the cost this entry first refused for a shape
  nobody had found; a non-`exec` wrapper under a function is real, and the same
  mechanism is what a Ctrl-C needed.

  **Ctrl-C during a tab, probed on a real pty in bash 3.2 and zsh 5.9.** An app started
  with `&` by a shell with no job control ignores `SIGINT`, so the interrupt ended the
  subshell and nothing else. bash returned the prompt within about 0.1 s and left the app
  running until the watchdog's three seconds were up. zsh did not notice: the app still held
  the pipe, so the prompt came back after the **whole** three seconds (3.0 s from the
  start of the tab, for a Ctrl-C at 0.5 s and at 2 s alike), and zsh printed `Killed by signal in
  __liveapp_ask` over it. The subshell now traps `INT`, `TERM` and `HUP`, kills what it
  started and removes the file, so both shells return at once (0.01 to 0.02 s from the
  keypress) and nothing is left running. The `Killed by signal` line is zsh's own notice
  for an interrupted function and is still printed; it was measured and is left. A
  signal that arrives before the app and the watchdog have both been started and their
  pids saved is held until they are (below).

  Two shell options and one habit would have broken the file, and are handled (found by
  review, and covered for both shells): `noclobber` refuses `>` onto a file that exists, which
  `mktemp` has just made, so the app never started and every tab fell back -- the redirect is
  `>|`; and an alias of the user's, `alias cat='cat -n'`, is expanded where the function is
  defined, which is when the script is sourced, and put numbers in front of the marker -- so
  `mktemp`, `cat` and `rm` go through `command`. A signal in the instant between starting the
  app and `__app=$!` used to find the trap with nothing to kill, remove the file and leave
  the app to run on with no watchdog. It was left at first, and then failed a CI run
  (SIG-1542). So the first trap only notes the signal, and the real one is set once both
  pids are saved, with a check of the note after it. `$!` in the trap was the other way,
  and is wrong twice: it is an error under `set -u` before any job exists, and until the
  app starts it is the user's own last job, inherited from their shell. The test holds
  the gap open with a line it adds to the script, so it does not depend on the timing.

  What the kill still does not reach is a descendant deeper than the app's direct
  children: it is no longer **waited for**, which is the whole of the bound, but it runs on
  to its own end. `mktemp` is on macOS and every Linux; one that cannot make a file is a
  non-zero status like any other failure, and the script offers what it carries. A file is
  removed after the answer is read, by the trap on a signal, and a `SIGKILL` of the
  subshell leaves it, which is the one way one is left. The tests make a program that
  holds its output past the kill and one that is interrupted, in each shell, and read the
  temporary directory afterwards for what a tab left in it. The interrupt needs a pty,
  which node has no way to open, so it is `packages/cli/test/completion-live-interrupt.test.ts`
  over `fixtures/live-completion/interrupt.mjs` run under Bun, skipped without Bun and on
  Windows as `hung-up-terminal.test.ts` is, and a missing Bun fails on CI.

  **zsh with `_describe` over a long answer, measured on a real pty with `compinit`
  (SIG-864).** The tests stub `_describe`, so this is the one place it was not. First tab
  at 20,000 values: 0.34 to 0.41 s, of which the app's own query is most; a second tab,
  which lists, is 0.39 s and reports `all 20000 possibilities`. At 100,000 it is 3.7 s
  and at 200,000 it is 12.6 s and 19.6 s. The growth is not `_describe`: with it stubbed,
  the script's own loop in `_ask` is 0.25 s, 3.1 s and 10.5 s over the same three sizes, because
  appending to a zsh array copies it (`pairs+=` and `pairs[++n]=` both, 5 s for the
  index form at 200,000; reading an element by index is slower still), and the same
  escapes done as one parameter expansion over the whole array take 0.1 s. Not changed:
  that expansion cannot leave a description alone, so a vectorised path would be a second
  mechanism beside the loop, for a list the README already says to narrow by `typed`. It is
  the first thing to do if a source of that size turns up.

  Checked in an interactive zsh with `compinit` and in an interactive bash 3.2, each
  under a pty: a tab on the blocking source returned in about three seconds, offered
  files, and printed nothing to the prompt. The real-shell tests do the same for a source
  that blocks the thread and for a program that never answers. No test asserts that no
  process is left behind; it was observed by `ps` after the runs.

  `CompleteSource`'s return type is `readonly CompleteEntry[]` and was `readonly
  unknown[]`, so a source typed as returning `unknown[]` or `(string | undefined)[]` no
  longer compiles. The runtime still drops what is not an entry. Taken because the shape is
  what the type is for, and a source written for SIG-753's `string[]` still type-checks.

- **`sigil build` needs nothing, and the reason is measured rather than assumed.** A
  built app's options and arguments are in its command modules, which are bundled
  as JavaScript, so a function in one survives; `warnUnbaked()` is about what a
  **placeholder** declares that the baked tree does not carry (SIG-320), and it
  already names `options` and `args` there whole, a `complete` inside them included.
  `completion --live` is the parser's own command, which a build does not touch. The
  one thing a build could have broken was `desc` and `hidden` being lifted statically,
  and a source is neither: it is never read without running the app. Checked by building
  an app whose command module declares one and asking the built binary for both the
  script and the query.

- **Not done:** a `Promise`-returning source
  being asked to **stream**; a source on a **command** (`choices` has no meaning there
  either); and caching an answer across keystrokes, which the REPL does not do and a
  shell tab cannot -- each tab is a new process and each keystroke in the REPL a new
  call, so a slow source is slow every time and the timeout is what bounds it. And
  bash 3.2 filtering a list of 200,000 faster than about four seconds, which is
  recorded with its measurements above rather than worked on.

- **The bash block's cases are given the bound `tab()` waits, because a runner that stalls
  for a few spawns failed them at 10 s, and the number is read from the logs (SIG-1208).**
  `packages/cli/test/completion-live.test.ts` > "in bash" failed on Windows in five of
  the 1,734 jobs that ran it between 2026-12-09 and 2026-12-14 (of 2,198 distinct Windows
  jobs; the rest were cancelled or ended before it): three at vitest's 10 s, one on each node
  (10.2 s to 23.2 s; the one that began this, the case that asks four times, ran 10,460 ms on
  node 22), and two more kinds below. A `tab()` there is one `execFileSync()` of a Git Bash that asks the
  app once per line, so vitest cannot end it early and the figure is the case's real length;
  and the "what a script asks the app" and "a source and a value that is not in it" blocks,
  which spawn node and no shell, ran in 0.1 s to 1.3 s on every one of the slow jobs. So it is
  the shell's spawns that stall, a few at a time, and not the app. Which is why this is a
  budget and not a cheaper case: a case's spawns are what it asserts, and the ones that ask
  several lines already do it in one shell.

  | case, without a limit of its own          | median | p99   | slowest | failed |
  | ----------------------------------------- | ------ | ----- | ------- | ------ |
  | the first (a sourced argument)            | 0.66 s | 3.7 s | 15.9 s  | 3      |
  | an option's source, after it and its `=`  | 0.64 s | 1.2 s | 15.1 s  | 2      |
  | the positional the cursor is at           | 0.64 s | 1.2 s | 15.1 s  | 2      |
  | a source throwing or never answering      | 1.6 s  | 2.2 s | 15.1 s  | 2      |
  | an answer with nothing in it              | 0.92 s | 1.5 s | 15.1 s  | 1      |
  | an extension's option values              | 1.3 s  | 2.2 s | 10.5 s  | 1      |
  | every level under an extension (SIG-1026) | 1.6 s  | 2.6 s | 99.7 s  | 1      |

  The others without a limit of their own read a median of 0.3 s to 2.3 s (a long answer, 2.3
  s), a p99 of 0.6 s to 3.9 s, and failed 0 to 2 times in the same jobs; the slowest of them is
  the baked-in choices where the app cannot be run, which failed at 23.2 s. "Slowest" includes the failures; the median
  and p99 count a case under 0.3 s as 0, because vitest prints a time only past that and the
  others are not in the log. The cases that wait
  on a timer (the source that blocks, the app slow to start, the one that ignores `TERM`, a
  list of 20,000) read up to 8.5 s, with 40 s of their own, and the list of
  20,000 keeps the `< 15_000` of SIG-1144 -- 8.5 s was the slowest of 1,734, and on each
  of the seven stalled jobs it read 3.0 s to 5.8 s.

  The slow runs do **not** cluster on node 22, which SIG-1166 asks about for the process
  listing:

  | node | jobs | a case at 5 s or more | at 10 s or more, or failed |
  | ---- | ---- | --------------------- | -------------------------- |
  | 22   | 569  | 3 (0.5%)              | 1                          |
  | 24   | 578  | 6 (1.0%)              | 2                          |
  | 26   | 587  | 6 (1.0%)              | 3                          |

  The three kinds of failure are different and the budget is for the first alone. (1) A case
  at 10 s to 23 s that finishes: in three jobs, passed at 9.8 s in a fourth. (2) `spawnSync
  ... bash.EXE ETIMEDOUT` once, `tab()`'s own 60 s, on a runner that was slow throughout
  (run 49152026759, the one SIG-1167 found: the file took 135 s, where its median is 32 s),
  after which the hook timed out at 10 s as well. (3) `bash.exe: *** fatal error - add_item ("\??\C:\Program
  Files\Git", "/", ...) failed, errno 1` from Git Bash itself, after about 15 s a case, for
  six cases in one job and for seven in a cancelled one: a shell that did not start, which no
  number here makes pass, and which SIG-1212 is for (the entry after this one).

  So the bound is one number for the describe and for `tab()`'s spawn: 23.2 s tripled is 70 s,
  and a limit above what `tab()` waits would never be the one to fire. It was 60 s, 2.6 times the
  slowest stall that ended. SIG-1234 raised that shared constant to `BASH_BOUND` (152 s) so the
  longest crash outage on record fits in it; the stall math still holds, and a hang still fails
  with the spawn's own error. The one runner slow throughout read 99.7 s against the old 60 s,
  so the bound is not exact there either. A hang now takes 152 s a case to fail, where it took
  60 s. Two cases call `tab()` twice, so they can wait longer than the bound; their
  slowest was 4.3 s and 2.1 s. The 15.1 s rows above are mostly kind (3), the shell that did not start. A case's own `timeout` argument wins over it, which is why the four that have one
  on Windows were unchanged -- SIG-1212 took those four's 40 s off, for the reason in the next entry -- and a describe's does not reach a hook (SIG-1167):
  `afterEach` stays at 10 s, having timed out once, after (2). The zsh block does not run on Windows (zsh is not on the
  runner; 150 cases skipped in the logs) and has no figure. Sabotaged by taking the option
  out and adding a case that waits 12 s: it fails with `Test timed out in 10000ms` at 12.1 s
  and passes with it. The test lives in `@ttylabs/cli` because it needs the built package
  (see above), and is recorded here because its subject is these scripts, not the toolchain.

- **A Git Bash that crashed at startup is started again, by one helper that every test starting a
  bash goes through, and it is bounded (SIG-1212).** On Windows CI a Git Bash sometimes dies before it
  reads its script: `bash.exe: *** fatal error - add_item ("\??\C:\Program Files\Git", "/", ...)
  failed, errno 1` on stderr, exit status 3221225477 (`0xC0000005`), nothing on stdout, and after
  15.1 s to 15.9 s. It is Git for Windows' mount table setup and not a test or the app, which is
  why the case that spawns it can only fail. Three Windows jobs read for this had it, and a rerun
  of each passed: run 49090787722 (2026-12-13, node 26: six cases of `command-surface.test.ts` and
  seven of `completion-live.test.ts`), run 49219751930 (PR #1116's first attempt, node 26: four and
  five) and run 49249973608 (PR #1102, node 24: five and six). A fourth, cancelled, is the one the
  SIG-1208 entry counts. In each the failures were **spawns in a row in two files at once**,
  nine to thirteen of them, which made each file 75 s to 107 s longer than its median (the file was
  117 s, 107 s and 139 s against 32 s), and the later cases of the same files passed.

  `packages/sigil/test/bash.ts` is the helper -- `spawnBashSync()`, which answers like `spawnSync()`,
  `execBashSync()`, which throws like `execFileSync()`, and `bashError()` -- and it starts the
  program again **only** for a non-zero exit whose stderr holds `fatal error - add_item (`. A
  script that fails, a bash that is not there, a timeout, an exit of zero that wrote the line and the
  line on stdout are the test's answer at the first try, each pinned by a stand-in. It starts at most
  `BASH_ATTEMPTS` (9) times, and a bash that crashes on every one fails with the stderr of
  **every** attempt in the message, not only the last. `timeout` is the bound of the whole call: a
  retry has what the attempts before it left, and none is made once it is spent, so the 152 s `tab()`
  gives its spawn is still what the case waits. There is no pause between attempts, because a
  crashed attempt is 15 s long. The helper lives in `packages/sigil/test/` because both packages'
  tests use it, as `executable.ts` is, so `packages/cli/turbo.json` names it in the `build` and
  `type-check` inputs, which the guards in `cli.test.ts` fail without (sabotaged).

  **Which spawns, and which not.** Routed: `completion-live.test.ts`'s `tab()` and
  `command-surface.test.ts`'s `passed()` (every shell it is given, which is free for zsh) --
  the two that failed -- `completion.test.ts`'s `driveBash()` and its three `-n` and one `-c` bash
  checks, `completion-escape.test.ts`'s two and `cli.test.ts`'s backstop script. The last two
  only run off Windows, and are routed so that "every test that starts a bash" is one claim.
  Left: `completion-words.test.ts` (it reads the shell's output as bytes, which the helper does not
  give, and `findShells()` finds nothing on Windows), every zsh spawn (zsh is not on the runner),
  and `completion-live-interrupt.test.ts` and the interactive pty block in `completion.test.ts` (a
  bun harness starts the shell, and both were skipped on the Windows job SIG-1234 read). The
  website's home captures were a fourth until SIG-1396 took the shell completion off the home page. `bash.test.ts` reads the
  tests' source under `packages/*/test` and fails for a spawn of `bash`, or of a `shell` that may
  be one, that is not the helper's, with that one file named and its reason held.

  **The budget, with the retry in it.** One retry costs 16 s and the answer: 17 s at the median
  and 39.2 s with the slowest stalled answer (23.2 s). Both retries cost 32 s and the answer: 55.2 s
  with that stall and 40.5 s with the slowest of the cases that wait on a timer (8.5 s), both
  inside `BASH_BOUND` and **over the 40 s** those four cases (the source that blocks, the
  slow app, the one that ignores `TERM`, the list of 20,000) had, so they have the describe's bound
  and not a number of their own. Eight crashes and then an answer end at 128 s plus the answer,
  151.2 s with that stall, which is what the 152 s is for. In `completion-live` the case's limit
  is that same 152 s, so 151.2 s is 0.8 s under it; past it the pass is a vitest timeout. Nine
  crashes end the case at about 144 s with every stderr, still inside the bound, so the failure
  is the helper's message and not a vitest timeout. What they assert about time (`< 30_000`, `< 15_000`) is read on the attempt that
  answered (`answered`) and not on the call: the 16 s before it is a crash, and says nothing about
  a source that never returns.

  **A retry needs a limit it fits in, and the two other files had the config's 10 s.** A crashed start
  is 15 s, and vitest cannot end a synchronous spawn: it fails the case once the spawn returns, as
  `Test timed out in 10000ms` with none of the stderr. So a crash that was started again still
  failed `command-surface.test.ts`'s "a reference with nowhere to go" and every bash case of
  `completion.test.ts`'s "the scripts as shell programs" -- the first review of this found it, and
  reproduced it with a `bash` first on `PATH` that crashed once after 11 s. Both describes have
  `BASH_TEST` (182 s, in `bash.ts`) now, and their calls have `BASH_BOUND` (152 s, the helper's bound
  for the whole call): nine crashed starts are 144 s, and the 30 s left over is for the case's
  other spawns of node (a `sigil reference` is a second or two; a stalled Windows spawn is 10 s to
  23 s). Neither figure is measured on those files, which have no Windows times of their own: they
  are `completion-live`'s bound with that headroom, and 9 x 16 s + 30 s is under 182 s. Run again
  with the same `bash`, they pass over a crash of 11 s.

  **What the cap is sized to (SIG-1234).** Run 49436891170 is the future job SIG-1212 said to read
  first: PR #1134's node 26 Windows job. Both files failed one case each. The durations artifact
  holds a duration per test and no clock time. The times below are that file's reporter line in the
  job log (`completion-live` at 01:22:20.734, `command-surface` at 01:21:59.855) minus the durations
  of the cases after the one named, so they carry the reporter's flush lag. On that reading the
  failed `completion-live` case runs 01:20:49.7 to 01:21:35.2 (45,538 ms) and the failed
  `command-surface` case runs 01:21:03.5 to 01:21:49.6 (46,126 ms). Six crashes are in the log,
  three per file: 15,315 / 15,087 / 15,125 ms and 15,110 / 15,104 / 15,091 ms. The next
  `completion-live` case took 15,981 ms and passed, which is one crash and an answer. A pass
  records no attempts, so that start is not in the log. `command-surface`'s next case took 1,080 ms
  and its bash ran. A start at the end of the failed case died, and a start about one crash length
  later ran, so when bash came back is known to within a crash length. The three starts SIG-1212
  allowed all died inside that window, and five would cover it only when the fifth begins as the
  fourth crash ends, which is no margin past it: an outage of 75 s, the short end of what SIG-1212
  recorded, needs six. Those jobs made each file 75 s to 107 s longer than the 32 s median (the
  file was 117 s, 107 s and 139 s). A call rides out L seconds with `ceil(L / 15.1) + 1` starts,
  because a start that begins while bash is down dies about 15.1 s later. 107 s is 9. The bound is
  152 s: eight crashes at the 16 s the logs round a death up to, plus the 23.2 s stall, is 151.2 s.

  **What it still does not do.** An outage longer than 107 s still fails, now with nine stderr.
  No pause was added. A crash is already 15 s, and on this job a start about one crash length
  after the failed case ran, so a wait would have spent the same time the next start spent
  finding out. A case that calls `tab()` twice, and both calls ride out eight crashes, is over
  152 s. That is a run the retry does not ride out. Sabotaged seven ways
  for SIG-1212, each failing the test written for it: retrying any non-zero exit, no retry, a full
  timeout for every attempt, one more attempt than the cap, zero read as a bound, an exit of zero
  retried, and a bash spawned the old way. SIG-1234's is putting the cap back at SIG-1212's 3 and
  the bound back at its 60 s: the four-crash and eight-crash stand-ins come back failed, and the
  bound check expects at least 151.2 s. Run end to end on a Mac with a `bash` first on `PATH` that
  crashed once for each script and then was the real one: all 29 cases of the block passed, and
  each of the 35 scripts was started twice.

  **A bash that never starts fails each case after the first in one start (SIG-1234).** Nine starts
  made a Git Bash that is down for the whole job cost every case about 144 s, where SIG-1212's
  three cost 48 s. So a call that ends with no start of it having run marks an outage in
  `bash.ts`, and every call after it is given one start until a process runs: a later case fails
  in about 16 s, and the first process that runs, whatever it answers, puts the nine back for the
  next outage. No start having run is every start crashing, **or the bound ending the last one
  partway through a crash**, and the second half is not a corner: nine crashes fit in 152 s only
  while each is under 16.9 s, against 15.1 s to 15.3 s logged, so on a runner a tenth slower the
  ninth start is killed mid-crash and a rule that waited for nine crashes would never mark at all
  -- every case would then cost the whole 152 s, which is worse than what the mark is for. The
  first review round of the mark found that, by a stand-in scaled down 76 times. A spawn that never
  ran (a `zsh` that is not installed) and a single start that hung leave the mark alone, because
  neither says whether Git Bash starts; one start that hung is a hang, and the bound ending a
  second start counts only because the start before it crashed. The mark is the module's, and
  vitest evaluates a module once for each test file, so an outage marked in one file never reaches
  another and each file pays the nine once; that holds while `isolate` is left at its default,
  which no config sets. A call given one start says so, as `outage` on the result, and as a line
  in `bashError()`'s message where that start was the crash. What it gives up: an outage that
  outlasts nine starts and is still on at the next case's one start fails that case too, where
  nine more starts might have ridden it out. Sabotaged eight ways, each failing the test written
  for it: never marking, never clearing, marking every call of nine starts whatever it ended in,
  ignoring the mark, not marking a call the bound ended mid-crash, marking one start that hung,
  clearing for a program that is not there, and the message's line on a start that ran. Without
  the reset between the helper's own cases, seven of its tests fail.

### Completing inside a mounted extension: the app is asked at every level (SIG-1026)

SIG-1002 made a mounted sigil extension a leaf in the script: listed by name and
description, nothing under it. Completing inside one is the same thing a `complete`
source already does -- the script runs `app completion --live=<the line>` at the tab --
with the question widened from "what does this source say" to "what could be typed here".

- **The script asks for every level under the extension, not only the first.** The
  question was whether to ask for the extension's own commands and bake nothing deeper.
  Once the script has to run the app for the first level it holds nothing of the
  extension at the second either, and a script that answered the first level and went
  quiet below it would offer the _host's_ options and files inside a command that does not
  take them. So the rule is one sentence: at a path that is a mounted sigil extension, and
  in any word after it, the app answers. `spec.ts` marks that entry `extension: true`
  (absent everywhere else, so the spec of an app with no extension is what it was), and
  `asksApp()` is true for it, which is what makes the script carry the query function.
  The script's own walk is unchanged and is enough: it reaches the extension's path, finds
  no subcommand under it to resolve a later word against, and so stays at that path for
  every word that follows -- which is the question it asks, "is the path an extension".

- **The name and description stay in the script.** The alternative the ticket named was
  leaving a mounted extension out of the printed script and offering it at the tab, which
  would also remove the need to print the script again after an install. Refused, because it
  makes **every tab at the root** of an app with a mounted extension cost a process, for every
  user of that app, to save one `completion` run after an install. The cost of the choice is
  the one SIG-1002 recorded: installing or removing an extension changes what the root lists,
  so the script is printed again. What is _inside_ an extension is never in the script, so
  adding a command to one, or upgrading it, does not need that.

- **The app's answer is `everything()` in `command-line.ts`, through the same protocol.**
  `values()` answers when the line's chain passes through a command whose
  `[Internal].extension.kind` is `'sigil'`, whether or not its slot has a source: the
  marker, then one value per line with a tab and a description where there is one, so
  nothing in the scripts' parsing of an answer changed. What it offers is what the baked-in
  script offers at the same slot, unfiltered, which is the script's to do: a dashed word
  gets every option's every spelling (the chain's, so the host's global options too), the
  word after a valued option gets that option's values, a source's included and narrowed to
  `choices` as everywhere else, and any other word gets the subcommands' listed tokens and
  the positional's values. It reads the line with the REPL's own walk, `read()`, so the
  extension is loaded by the walk argv parsing already uses -- `loadCommand()`, in the
  query's process -- and a command the line does not name is never imported.

- **A failure completes nothing and prints nothing, and that is files.** An extension that
  cannot be loaded is `broken` to the walk, is not in the chain, and has no answer: the
  query exits `1`, which for every other slot means "offer what you carry". Here there is
  nothing carried that is right -- what the script holds under that path is the host's own
  options -- so the script does not fall back. In bash that is an empty `COMPREPLY`, which
  `-o default` turns into files (bash 3.2 has no `compopt` to say otherwise, the same limit
  SIG-783 measured); in zsh it is `_files`, so the two agree. The cause is logged under
  `DEBUG=sigil:repl`, where the REPL logs the same load, and stderr is `/dev/null` as always.
  The three-second watchdog bounds a slow load and a program that is not on `PATH` is a
  failure like any other.

- **A node or an executable extension offers nothing below its name.** It has no schema the
  host can read, so there is nothing to ask the app _for_: it is a leaf in the spec, not
  marked, and the script treats it as it treats any command that claims the rest of argv --
  a passthrough, which has no options of its own to offer, so files. Not asking is deliberate and is not a
  limitation of the mechanism: the question the app would answer is about a command tree.

- **The prefix of `--opt=value` is the script's.** The app answers a value slot with the
  values alone, as it does for a `complete` source, so bash passes `--opt=` as the prefix
  `_add` puts back and filters against the whole word, and zsh runs `compset -p` first so
  that `_describe` matches the value. Unlike a source's slot the script does not know that
  the option takes a value, so a `--flag=` on a flag is asked, and `everything()` answers
  nothing when the word holds an `=` and the slot is an option's spelling, which is files. Two
  rarer shapes are left: an opened quote (`"--target=<TAB>`), which the app reads as a positional
  while the script strips the quote and keeps the prefix, and a pending valued option followed by
  an `--x=` word.

- **A subcommand is listed by what its placeholder knows.** `everything()` lists the
  leaf's children through `offeredChild()` without settling them, as the REPL's popup does:
  a child declared by a path whose module hides itself is offered, and has no description,
  until a line names it. The baked-in script imports every module and so does better, but
  that would import the whole extension at every tab. Inline and `!`-prefixed hiding are
  honored.

- **What it costs.** A process per tab at and below an extension, and the extension's
  module is imported in it, which is the same top-level code a run of the extension would
  run. That is the one cost this mechanism has always had, and it lands only on the paths
  the script knows are extensions. A script for an app with no mounted sigil extension is
  the script it was, byte for byte; one with a `complete` source and no extension differs only in
  comments and in zsh's `_describe` taking its tag as an argument.

- **Hidden is honored by the line the walk is in.** A hidden command is not listed, and a
  line that names one anyway -- `deploy secret <TAB>` -- is answered with nothing, as is a
  hidden option's value, whose source is not run (`values()` asks before it calls one): the baked-in script never walks under a
  hidden command either.

- **Limits shared with the REPL's walk, which `everything()` reads through.** Review found
  these and each is the REPL's own reading of a line, so they are left and recorded rather
  than fixed in a ticket about the script: only the innermost command's default is followed;
  a value taken by an undeclared option counts as a positional; `--out -- <TAB>`, where a
  valued option precedes the terminator, is read as the option's value; a dashed prefix after
  a pending valued option (`--target --f<TAB>`) is read as that option's value; a
  `subcommandLoaded` hook that returns a copy loses the extension marker, so the answer is
  `undefined`, and so does a failing nested extension under a loaded one (an empty answer,
  which is files either way). In bash 3.2 the line is rejoined by `_join` and sent whole, so
  text to the right of the cursor reaches the app, and a zsh word that is quoted or escaped
  (`"deploy" <TAB>`) is compared raw by the script's walk, as it is for every command. The
  generated file does not parse under zsh's `sh_glob`, because of the query function that
  every live script carries. Follow-ups, none specific to extensions.

- **Not done.** Offering a mounted extension at the tab only, which is the alternative
  above; asking the app for a node or executable extension, which has no schema; and
  `commandSurface()`, which leaves every mounted extension out by default because a surface is
  a snapshot that has to be the same on every machine (`{ extensions: true }` takes them in).

Pinned by `test/extensions/completion.test.ts` for the spec, the script text and the app's
answer at every level, and by `packages/cli/test/completion-live.test.ts` for both shells
over a spawned app with three extensions mounted -- a sigil app, one that cannot be loaded,
and a node program. Sabotaged by taking out the app's extension branch (four of the
in-process cases and the shells' cases fail), the bash call site (four fail), and zsh's
`compset` (the `--target=b` case fails).
