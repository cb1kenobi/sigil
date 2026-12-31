# `packages/sigil/src/config` — deliberate decisions

These are the entries from [../../../../AGENTS.md](../../../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### A layered config module: one merged view over an ordered stack

SIG-148 is the **read** half. `src/config/` is the whole of it: the layer stack,
the merged read, dotted paths, the schema, `.json` and `.jsonc` reading, and the
`ConfigStore` interface three other tickets are blocked on. Writing a file back
without destroying it is SIG-154's.

- **This is not oclif parity, which is the thing to know first.**
  `this.config` in oclif is CLI _metadata_ -- `configDir`, `cacheDir`,
  `platform`, `plugins`. Its own documentation says oclif "does not provide
  built-in mechanisms for loading, merging, or saving user configuration files"
  and demonstrates reading a `config.json` with `fs-extra` in a base class, and
  the feature request asking for precisely this layered merge is **closed as not
  planned** (oclif/oclif#136). The ecosystem answer is cosmiconfig, which is a
  dependency. So this is a differentiator rather than a gap, and a better one
  than the component runtime in one respect: every CLI with settings wants it,
  where only some want a TUI.

- **Core does not load config, and does not accept one either -- which reverses
  an earlier decision taken here.** The first design made config a third source
  inside `applyFallback()`'s chain -- argv, environment, config layers, the
  option's `default` -- on the argument that this repository writes every
  precedence chain out as a single chain. That is withdrawn. **Options and config
  settings are separate, and the app decides how to mix them.**

  They are not the same kind of thing. An option is something a user types for
  one run; a config setting is something that persists. Coupling them means every
  option wants a config key and every config key wants an option, and neither is
  true -- most config settings have no flag, and most flags have no business
  being persisted. And the mixing an app actually wants is one line, in either of
  two spellings, neither of which needs anything from core: `argv.port ??
  config.get('server.port')` inside `run()`, or `default: config.get(...)` at
  schema-build time, which gives argv then env then config through the chain that
  already exists. The second works _because_ core does not load config, so the
  app has one before it builds its schema.

  What that deletes, none of it missed: discovering a config file, a `--config`
  in every app's namespace, a naming convention -- `--config <path>` in eslint,
  prettier, webpack, rollup and vite, `--config-file` in babel, a **directory**
  in docker, `KEY=VALUE` **or** a path, repeatable, in cargo, a path **or** a
  JSON blob in jest -- deciding what a `--config` does to the layer stack, and
  answering what happens when somebody passes both a file and a blob, which once
  the app owns it is not a conflict at all but two layers. Every one of those was
  a question only because the framework was going to own the flag. This is the
  opposite call from `--help`, `--version` and `completion`, and the distinction
  is sharp: those three the framework can answer identically for every app, and
  this it cannot.

  What is given up, stated plainly: there is no automatic "this option falls back
  to this config key."

- **It imports no parser module at all, and that is a test rather than a
  coincidence.** Measured as transitive static import byte weight off `dist/`,
  at the time: **38,064 B over seven modules**, of which **9,880 B over six** is
  what it starts from -- `paths.mjs`, `i18n.mjs`, the `transform` and `debug`
  chunks, the 66-byte `env-value` chunk the parser shares, and the 525-byte
  `mkdir-owner-sync` one the update cache shares. So the module itself was
  28,184 B, and the graph **5.09x** the root entry's 7,518 B and a **sixth** of
  `components.mjs`'s 240,792 B over 27 -- all three measured the same way, which
  is the only comparison that means anything. It was
  **20,649 B over six** before SIG-154, which is the write half costing about
  11.5 kB, **32,523 B** before SIG-149's store kit, and **32,625 B** before
  SIG-153's watcher, which is 5,439 B and no new module. Re-derived after every
  change that moved it: a figure only a re-run can confirm is the stale snapshot
  this file warns about -- and a running tally of how many times is a second
  such figure, which is why there is no longer one. The two copies of that tally
  had drifted to five and six, two lines after the sentence warning about
  exactly this. The shape the ticket's own projection predicted, even though its
  figure was the starting point rather than the total. `should not reach any
  parser module to import the config module` holds it, keyed on symbols the
  minifier keeps.

  The reverse direction is the ticket's own ask in as many words -- "nothing in
  `main()` or `parse()` loads or accepts a config, and a test that says so" --
  and it is a pair rather than an absence, for the reason every pair in
  `dist.test.ts` already gives. Which cost a round: the first markers included
  `mergeLayers`, a name that is only ever _called_ and is therefore in no bundle
  at all, so the absence half passed while saying nothing. The presence half
  failed immediately, which is what the presence half is for.

  Sabotaged by appending `export * from './config/index.js'` to `src/index.ts`:
  **five** assertions fail -- the four absence halves, and the root entry's own
  20 kB ceiling, which 10.7 kB of config walks straight through. The first
  version of this entry said ten, from a `grep -c` that counted vitest's two
  lines per failure rather than the failures, which is the stale-figure hazard
  this file keeps recording arriving in its own measurement.

- **Titanium's `--config-file` pattern works and core is not involved in
  either half.** `titanium-cli`'s `initGlobals()` declares `--config-file [file]`
  and handles it with Commander's `on('option:config-file')`: `this.config.load(
  file)` and then `loadCustomCommands()`, which reads `paths.commands` from the
  **reloaded** config and registers what it finds -- so there, `--config-file`
  really does change the command tree, which an earlier draft of this analysis
  asserted was impossible and was wrong about. A sigil app does both: the first
  load shapes the tree, because the app loads config before building its schema
  and puts `paths.commands` into `schema.commands`, which is what
  core-not-loading _buys_ rather than prevents; and the reload is a `parse` hook,
  which fires inside `parseArgv()` and is handed the registries, so
  `await commands.add({ ... })`, with a declaration (SIG-1106), takes effect immediately.

  Two things are true of the reload that are not true of Commander's. It is
  **positional** -- `mycli --config-file x build` can see the option in
  `state.$` and `mycli build --config-file x` cannot, which is the same shape as
  the recorded limitation about a subcommand's option used before its
  subcommand. And it **does not survive `sigil build`**, which reads `commands`
  statically off the entry, so an app computing it from config gets the "there is
  one I cannot read" diagnostic `readAppCommands()` already produces. So
  config-driven command paths are an unbundled feature, and the build says so
  rather than silently disagreeing.

#### The store interface, and the two refusals that are two shapes

- **`ConfigStore` is public API rather than an internal seam, which is why it is
  drawn whole here and not left to fall out of whichever store was written
  first.** The reason is about **variance** rather than about version numbers.
  Both packages are at `0.0.1` and `0.y.z` carries no stability guarantee, so
  nothing here is locked today. What makes an interface the expensive thing to get
  wrong is which way the obligation points: adding an optional parameter to a
  function **callers** use is backwards-compatible, while adding a required method
  to an interface **implementors** write is breaking for every one of them and
  cannot be softened by a default. So the cost of being wrong is paid by somebody
  else's package, and it is paid at 1.0. Drawing it whole now is cheap; drawing it
  twice is not.

- **`read()` and `readSync()` are both required, and that is what dropping the
  `.js` layer buys.** Two earlier shapes were wrong in opposite directions and
  both are recorded so neither comes back. The **first** made `read()` required
  and had a synchronous store write `async read() { return this.readSync(); }` --
  a store lying about itself to satisfy a signature, which defeats the point of
  the interface. The **second** made both optional with the presence of
  `readSync()` as the capability, which moved the lie into a **ternary at every
  call site**: `store.readSync ? store.readSync() : await store.read()`. Honest,
  and it leaks into every caller that ever grows one.

  Both existed to accommodate exactly one store kind -- `.js`, where `import()`
  leaves no choice. With that layer gone and an object layer in its place every
  store can do both, so both are required and the problem evaporates: no
  optionality, no union, no ternary, no wrapper. And the two methods are **two
  real implementations** over one shared parse rather than one wrapping the other,
  which is what `file.ts` does: two different I/O calls, one `parse()`. A
  third-party store that genuinely cannot do sync -- a remote one -- throws from
  `readSync()` with its own message saying so, which is strictly better than the
  optional shape: the failure is localized to the store that has it and worded by
  the author who knows why, and **no caller branches**.

- **Will not write is a separate interface; cannot represent this value is a
  predicate.** A read-only store is a `ConfigStore` and a writable one is a
  `WritableConfigStore`, so read-only is something TypeScript enforces and
  `isWritableStore()` narrows, rather than a method that throws at run time.
  `canRepresent()` is the other refusal and it is **synchronous on purpose**,
  because `set()` is: a value the format cannot hold is refused at the call that
  wrote it, naming the layer and the format, rather than discovered by a `save()`
  in an exit handler. TOML is the case that proves the second is needed -- it has
  no `null` at all, in 1.0 or in the newly released 1.1, with the question
  deferred to 1.2 or later -- so "I am read-only" and "I cannot hold that" are two
  answers, and an interface with only the first makes the second surface as a
  corrupt file.

- **`ConfigLayer.readOnly` is the _other_ read-only statement, and both are
  real.** The store's says "this format cannot be written"; the layer's says
  "this one is not mine to write" -- an `/etc` file an app reads and must not
  touch, whose store could write perfectly well. One mechanism for each, because
  they are different sentences, and writability is `!layer.readOnly &&
  isWritableStore(store)`.

- **`ConfigStore.source` is on the interface because the `delete()` message
  needs two paths.** The ticket drew the interface with `format` alone, and the
  message it specifies -- "Set it in ~/.config/app/config.jsonc to override the
  value, or remove it from /etc/app/config.json" -- names the path to write
  instead and the path to edit by hand. A layer's _name_ is what the app chose to
  call it, which is not a file a user can open. An optional readonly property is
  free for implementors to add later, so this is cheap either way; it is here
  because drawing it now is cheaper than drawing it twice.

- **`write()` and `writeSync()` are declared here and have no caller, and
  `wouldLose` has no producer in core.** Both are deliberate and each is the
  shape this file already records twice: a property with no reader is dead, and a
  property with no **producer** is a contract -- the `Command.choices` entry in
  the root `AGENTS.md`, whose example of one was `Schema.routeInfo`.
  `save()` is SIG-154's, so `write()` is the contract SIG-149 and SIG-152 are
  blocked on; `wouldLose` is **absent** for a store that edits spans even over a
  comment-rich file and populated by one that reprints, which is what a YAML or
  XML store will fill. It is given a **reader** so it cannot go quiet:
  `config.layers` carries it per layer.

  The file stores were therefore `ConfigStore` rather than `WritableConfigStore`
  in that ticket, which is the clean line the split falls on; they are
  `WritableConfigStore` since SIG-154, and `write()` has a caller. A _reprinting_ JSON
  writer here would destroy the comments a `.jsonc` file is read for, which is
  exactly what SIG-154's span writer exists to prevent -- so there is no file
  write until there is a correct one, and `object()` is what gives `set()`,
  `delete()` and the array methods a real writable layer to target. An app whose
  only layers are files gets `No writable config layer`, naming the
  `object()` layer on top, which is the in-memory override every other answer to
  that reduces to.

#### The object layer, which is what replaces `.js`

- **A `.js` config is the popular shape and reading one is the only thing in this
  design that cannot be done synchronously**, because `import()` is async and
  there is no synchronous ESM loader. One store kind was forcing the entire
  interface to carry optional methods, so it is dropped and an **object layer**
  takes its place: a store constructed over a plain value the app already has.
  **Nothing is lost in capability**, only in convenience -- and what the app gains
  in exchange is control over _how_ its module is loaded: TypeScript, with
  arguments, conditionally, or not at all.

  It also moves the ESM module-cache problem to the app, which is the only party
  that knows whether it cares: a `.js` layer could never be reloaded, because the
  loader caches a module for the life of the process and a cache-busting query
  string leaks one per reload. An app that wants to re-import with a buster may;
  that is its leak and its decision. SIG-153's "`.js` layers are not watchable"
  rule retires with the layer kind.

- **`object()` with nothing handed in is the in-memory layer**, which is the
  runtime override: a run that overrides a setting for its own duration and
  persists nothing. One store rather than an `object()` and a `memory()` that are
  the same thing under two names, which is the drift this repository refuses
  everywhere.

- **`apply(layer, value)` replaces a layer's content, and that is the decision
  rather than a default.** It is the same mechanism as construction after
  construction, which is what a reload is. A merge _inside_ a layer would be a
  second merge semantics sitting beside the cross-layer one, and the two would
  then need to agree about depth and about arrays -- where the cross-layer merge
  already has an answer. And it is unnecessary, which is the better half of the
  argument: **two objects that should merge are two layers.** The stack _is_ the
  merge, it already works, and it already has the array rule. It is allowed on a
  **read-only** layer, because re-reading one is not writing it -- which is what
  makes it a reload rather than a write.

#### The one precedence chain

- **A setting's environment variable, then the layers from last to first, then
  the setting's `default`.** Written out as a single chain, which is the form this
  repository keeps for every precedence rule it has. The environment is on top
  because a variable is a statement about one run and a file is a persistent one,
  which is the same reading argv gets against the environment one layer up; the
  default is underneath everything because it is what the app ships rather than
  what anybody configured.

  Both are **materialized into the merge** rather than consulted on a miss, so
  that `get('server')` holds a defaulted `server.port` and there is one object to
  read. Making them synthetic _layers_ was the other candidate and was refused
  over the name collision it creates: the ticket's own example declares an app
  layer called `defaults`, so a synthetic one would need a reserved spelling and a
  rule about which names an app may not use.

- **The environment is read once, at construction.** A `get()` that re-read it
  would be a different answer to the same question at two moments, which is the
  parser's answer too -- it reads `state.env` at parse time. `ConfigOptions.env`
  is how a test asks what a variable does without setting one on the process every
  other test in the worker shares, which is the reason `ParseState.env` is an
  option.

- **`envValue()` moved to `src/util/env-value.ts`, because there are two readers
  now.** The parser's rule is `if (state.env[env])`, so `''` is skipped while
  `'0'` and `' '` are returned -- only the empty string is falsy among the values
  a variable can hold. Config reads it **from the same place** rather than
  reimplementing it, because a config setting declaring `env` and an option
  declaring `env` disagreeing about what `PORT=` means is the two-readers-of-one-
  question drift this file has half a dozen entries about. `parse.ts` calls
  `envValue(state.env, envs)` now, and what the function asks is the same
  comparison it always asked -- only the parameter it reads it off moved.

- **The file's own version of that rule: a key absent and a key set to `null`
  are both "not configured"; a key set to `""` is an empty string.** Which is the
  `--port=` side of the same question. A `null` at a setting's path is
  **removed** rather than validated, and that is not tidiness: left in place it
  would be a _value_, and a value replaces the layer under it -- so a user writing
  `"theme": null` would be shadowing the default to `null` rather than falling
  back to it.

#### The schema is config's own, and shares the parser's types

- **A config setting is declared in the parser's own type vocabulary** --
  `type`, `choices`, `multiple`, `default`, `env` -- and validated with
  `transformValue()`, `checkValue()` and `assertChoices()`, which are the most
  heavily tested code in the repository. Three obvious answers were build a
  validator, inject one, or drop the feature; this is the fourth and it is better
  than all of them. What it buys: zero dependencies, which is the hard
  constraint; no new grammar; and a config setting and an option that happen to
  cover the same thing **cannot come to disagree about what `on` means**, which
  is the precise drift the `bool` entry is written about.

  What it does not give is nested object shapes, whole-subtree requiredness or
  `oneOf`. For CLI config that is probably not missed, and saying so is better
  than a half-built JSON Schema. The toolchain's own migration is where that line
  shows: `build.external` is typed by the schema and `build` itself cannot be, so
  "build must be an object" stays in `packages/cli/src/config.ts`.

- **A path the schema does not declare is left exactly as it arrived.** The call
  `allowUnknownOptions` already makes for argv: a config file legitimately holds
  things this app's schema has nothing to say about -- a plugin's own settings, a
  key a newer version reads -- so the schema is a partial typing over a free-form
  document rather than a closed shape. What that gives up is a typo being caught,
  and saying so is better than refusing a file somebody's plugin wrote half of.
  There is deliberately no `strict` option, because nothing has asked for one.

- **A setting whose path runs through another setting's is refused where the
  schema is read.** `server` as a `json` object and `server.port` as an `int`
  would each validate the other's value, so it is refused rather than resolved by
  a precedence nobody would remember.

- **`checkValue(value, type)` sits beside `transformValue()`, in the same
  file.** `transformValue()` turns a **string** into a value, which is the wrong
  function for the only source this module exists for: a JSON or YAML file hands
  back `true`, `8080` and `{...}` already typed. Measured on the parser's own
  `default` path, which is the closest existing analogue, on a `--port [n]`
  declared `type: 'int'`: `'8080'` lands as the number 8080 and `'yes'` throws,
  while `true` and `{"a":1}` pass through **untouched**. For a `default` that is
  deliberate and is recorded -- "non-string defaults pass through untouched",
  because the author wrote it in code in the right type. A user's config file is
  not that.

  A **string** is handed straight to `transformValue()` rather than being
  refused, and that is the decision rather than a convenience: it is what makes
  an all-strings format work at all, since XML has no other scalar kind, and it is
  what stops `--shake=off`, `SHAKE=off` and `"shake": "off"` meaning three
  different things. So there is **no flag on `ConfigDocument`** saying which kind
  of store a value came from, which the ticket's "XML needs `transformValue()`,
  YAML needs `checkValue()`" framing would otherwise have needed: one function
  answers both, and the interface the ticket drew stands unchanged.

  What that cost the toolchain's own migration is one strictness: `"sourcemap":
  "false"` used to be refused and is now coerced. The old reason was that
  coercion invents a setting nobody chose, and `transformValue()`'s vocabulary is
  strict and symmetric -- `false/f/no/n/off/0/''` and `true/t/yes/y/on/1`,
  anything else throws -- so there is no silent wrong answer available. Three
  readers agreeing is worth more than that refusal.

- **What a `default` does is `applyFallback()`'s behaviour, measured on a real
  parse rather than read off the code -- and two of the three answers are not
  what "non-string defaults pass through untouched" predicts.**

  | a `default` of | on an option declared | lands as                       |
  | -------------- | --------------------- | ------------------------------ |
  | `'a'`          | `multiple: true`      | `['a']` -- **wrapped**         |
  | `['a']`        | `multiple: true`      | `['a']`                        |
  | `'z'`          | `choices: ['a', 'b']` | **throws** `Invalid value "z"` |
  | `8080.5`       | `type: 'int'`         | `8080.5` -- untouched          |

  All three are kept, and the first version of `defaultsOf()` had two of them
  wrong: a scalar default on a `multiple` setting was left a scalar, so
  `get('plugins')` answered `'a'` where a list was declared, and a default
  outside `choices` was never checked at all. A string is coerced and a
  non-string is not, which is the recorded rule; a non-array is **wrapped**,
  because a declaration can only write one value and the wrap is what makes the
  shape not depend on how many were written; and `choices` is checked, because a
  `default` is a producer and the rule is that a value is validated by whoever
  produced it.

  A non-string default is deliberately **not** type-checked, which is the one
  place this is looser than it could be and is the one of the four that was
  already right. Diverging would make the two declarations disagree about a value
  written in code, and the reason it is defensible is the recorded one -- the
  author wrote it in the right type, and a config schema is as much the app's own
  source as an option declaration is. Measured rather than assumed, which is how
  the other two were found.

- **Every refusal `checkValue()` makes is one of the parser's own keys, with the
  **value** through the slot rather than a word for its kind.** The first version
  wrote `Expected an integer, got ${describe(value)}`, which puts the English
  words "a number" through a slot -- and the i18n work already records that as
  the wrong shape, because a translator needs the whole sentence and `Invalid
  {0}: {1}` with a noun in the first slot is a sentence they cannot write. So it
  reuses `Invalid boolean: "{0}"`, `Invalid integer: {0}`, `Invalid date: "{0}"`,
  `Invalid number: {0}`, `Value must be "{0}" or "{1}"` and both
  too-large-to-be-exact keys, and costs **one** new key -- `Invalid string: {0}`,
  new because argv hands over nothing but strings so the parser never had to
  refuse a non-string for a `string` option.

  `show()` is what makes the slot readable, and the one value kind whose JSON
  **lies** about it is a `Date`: `Date.prototype.toJSON` answers `null` for an
  invalid one, so `JSON.stringify(new Date(NaN))` is the string `"null"` -- a
  message about a date that says nothing about a date. `String()` answers
  `Invalid Date`, which is the one thing a reader needs to see. Found by a test
  rather than by reading.

- **`DATA_TYPES` is one list where `init-arg.ts`, `init-option.ts` and a config
  schema each had their own.** Exact membership rather than a pattern, which is
  what the anchoring entry was reaching for all along: `/^auto|bool|...|yesno$/`
  bound the alternation looser than the anchors, so any string merely
  _containing_ one of the middle names passed. A `Set` cannot be got wrong that
  way. Two sets because the vocabularies really differ by one -- an option may be
  a `count` and an argument may not, and neither may a config setting, because a
  counter is a thing argv increments and a config file has nothing to increment.
  `should name only types the coercion branches on` is the guard, and its table
  has to cover the list exactly, so a type added without a probe is the hole
  again.

- **`assertChoices()` moved out of `parse.ts` for the same reason**: two
  implementations of "is this value allowed" is how a second copy quietly
  disagrees. Membership is by value since SIG-1463, `sameValue()`, the function
  a reload already asks whether a value moved (now in `util/same-value.ts`); it
  was `includes()`, which refused every `Date` and object choice.

- **A choice the setting's type can never produce is refused where the schema is
  read (SIG-1511).** `{ type: 'int', choices: ['1'] }` refused every value, so
  `readSchema()` asks `assertProducibleChoices()`, the parser's own function and
  code, which lives in `util/` so that config still imports no parser module. The
  parser's rule holds as it is for a setting: a file or object layer hands over
  typed values, and `checkValue()` accepts for each type only what that type
  produces from a string. `auto` and `json` are not judged, a non-string
  `default` still makes its choice reachable, and a setting has no `transform`,
  so one written on it is not passed on to switch the check off. A `false` entry
  is passed over as it is for an option, although no negated twin writes one here,
  so `[false]` on an `int` is still accepted and then refuses every value.

- **A scalar where a `multiple` setting was declared is refused rather than
  wrapped, and an environment value is wrapped.** Those are two answers to one
  question and both are right: the parser wraps an environment value because argv
  and the environment can only hand over one value at a time, and a _file_ can
  write a list -- so a scalar there is a mistake worth reporting.

#### Sync accessors, async at load

- **`get()`, `set()`, `has()`, `delete()` and the four array methods are
  synchronous; `createConfig()` is async and `createConfigSync()` sits beside
  it.** What could force an async accessor was enumerated rather than assumed:
  reading a file (no -- `readFileSync` exists and three modules here already use
  it), parsing (no), loading a store from a sibling package (no -- that is the
  _app's_ static import, resolved before any of this runs), a store's own
  `read()` (**yes**, for a remote store somebody else writes), a store's own
  `write()` (**yes**, which is why `save()` is), creating a layer lazily on first
  `set()` (refused, below), and watching (a callback, so it does not reach this
  question). So the async is at load and at save, and **an async `get()` would be
  a promise per read of data already in memory.**

  An earlier draft leaned hardest on the parser -- `applyFallback()` and
  `envValue()` are plain synchronous functions and `processOptions()` contains no
  `await` at all, so config-as-a-fallback-source had no asynchrony available to
  it. That is still true of `processOptions()` and is now **irrelevant**, because
  config is not a fallback source. Recorded so it is not cited later as though it
  still carried weight.

- **Lazy layer creation is the one thing config-kit's async buys, and it is
  refused.** A `set()` targets a layer that is already **registered**, and
  registration is `createConfig()`'s -- which is where the async is. The _file_
  need not exist: `save()` creates it and `mkdirOwnerSync()` creates the
  directory. So the reason config-kit forces async does not arise here, because
  this design registers layers up front rather than conjuring one on a write.

- **The two entry points are two real implementations of one loop, and the
  shape that looked obvious is a bug.** `createConfigSync()` cannot be written in
  terms of the async one: `then()` runs on a later microtask whatever the promise
  holds, so a synchronous entry point that awaited an already-settled promise
  would not be synchronous. The first version did exactly that -- `void
  buildLayers(...).then((built) => { layers = built })` followed by a check that
  `layers` was filled -- which **always** threw. One shared `layerOf()` between
  them is the honest split, which is the same two-real-implementations rule the
  store interface asks of every store it describes.

- **`createConfigSync()` is withdrawn from an earlier refusal, and the caller is
  better than a preference.** The earlier draft refused both sync entry points on
  the rule `which` waited eighteen months on -- real surface for no caller. An
  exit or signal handler **cannot await**, which is the same reason
  `Terminal.syncRestore()` exists, and "read the config on the way in and write it
  on the way out" is that shape exactly. Every core store implements both halves,
  so all four entry points work and nothing branches. `.js` was the one layer kind
  that could not, and it is gone.

#### The merge, and what it owns

- **The merged view is structure this module owns, and sharing one sub-object
  with a layer was a real bug.** `mergeInto()` answered with `over[key]` by
  reference wherever the base lacked the key -- so the merged view held a layer's
  own nested object, `deepFreeze()` then froze **the layer**, and the next
  `set()` on it threw `Cannot delete property 'c' of #<Object>`. Found by a test
  rather than by reading, which is why it is written down. Everything that comes
  from `over` is copied now; `base` needs no copy, because it is either the first
  copy or the result of a previous step.

- **The merged view is deeply frozen, and that is the call every initial value in
  the property table already gets.** It is a computed value an app holds a live
  reference to until something recomputes, so mutating it would change what a
  later `get()` answers while changing no layer -- a value with no writer, which
  is the parser's own phrase for the same shape. Freezing makes the mistake loud;
  `structuredClone(config.get('x'))` is the mutable copy.

- **The merged view is built when it is read, not when a layer changes**
  (SIG-377). Every mutator used to re-merge and deep-freeze the whole stack, so
  N `set()` calls with no read between them were N full merges. A mutator now
  only marks the view stale and `#view()` -- the one way anything reads it, which
  is `get()`, `has()` and the watch diff -- rebuilds it on demand. That includes
  `apply()`, which builds the view it diffs against only while somebody is
  watching (`#before()`): with nobody, there is no diff to make, and building it
  anyway was one merge per call that nothing read. Measured over two
  object layers whose entries are `{ a, b: [1, 2, 3], c: { d } }`, with the two
  builds run alternately on one machine under heavy parallel load, so the
  absolute figures are that machine's and the ratio is the finding:

  | entries | 200 x `set()` + 1 `get()`, before | after    |
  | ------- | --------------------------------- | -------- |
  | 500     | 185-194 ms                        | 2-4 ms   |
  | 2,000   | 969-1,120 ms                      | 6 ms     |
  | 8,000   | 4,025-4,487 ms                    | 17-19 ms |

  What stays eager, and why it can: **every refusal**. Nothing a mutator refuses
  is decided by the merge -- the schema (`coerceLayer()`), the list and
  not-an-object checks, `canRepresent`, read-only, an unsafe key and a cycle are
  all asked at the call, before the layer is marked. The merge's only throws are
  `copyValue()`'s unsafe key and cycle, and every value that reaches a layer is
  already a `copyValue()` output -- a coercion writes back through one too -- so
  a deferred merge has no refusal left to move to a later `get()`. The defaults
  and the environment never change after construction, which still merges
  eagerly. That rests on one assumption nothing enforces: **a leaf stays a
  leaf.** A class instance carried by reference that the app later
  re-prototypes to `Object.prototype` and gives a key referring back to itself
  is a plain object the merge walks and refuses -- from the next mutator under
  the eager merge, from the next read now. Both are equally far from the app's
  own mutation that caused it, so it is recorded in `#settle()` rather than
  guarded. The one check that read the **built** view was `#assertWritable()`'s
  list test, and it would have forced a merge per dotted `set()` on its own, so
  it reads the stack through `shapesAlong()` instead -- the merge's rule said a
  second time, which is tolerable only because it is asked a kind rather than
  contents, and is held to the merge by a differential fuzz over random stacks.

  What did not move: `get()` hands back the same frozen object between writes
  and a new one after; a refused write, or a `set()` of `null` or `undefined`
  where the layer holds nothing, leaves it the same object, while a write of the
  value already there makes the next read a new, equal one, as it always did;
  and while anybody watches, `apply()` and a reload build the view they diff
  against before replacing the layer, so a handler is handed the same `before` and `after` at
  the same moment, synchronously inside the call. `lazy-merge.test.ts` pins each
  of those over both implementations; only its two merge-count tests fail over
  the eager one.

- **Only the structure is copied and only the structure is frozen.** A `Date`, a
  class instance, a `Map` and a function are leaves carried by reference, which is
  what lets an object layer hold a plugin -- the thing a `.js` config was _for_.
  `structuredClone()` is the obvious alternative for the copy and **throws on a
  function**, which is exactly the case this has to serve. And freezing a `Date`
  an app handed in, or a function, would be freezing somebody else's object on the
  way past.

- **A plain object is one whose prototype is `Object.prototype` or `null`, and
  everything else is a leaf.** Merging into a class instance makes no sense --
  what would the result be an instance of -- so the structure this module owns is
  plain objects and arrays, and `copyValue()`, `mergeInto()` and `deepFreeze()`
  all ask the same `isPlainObject()`. One definition, because two would be two
  answers about what the merge and the freeze are each walking.

- **Arrays replace by default and `merge: 'concat'` is opt-in per key.** Replace
  because it is the less surprising of the two -- a user writing `exclude: [...]`
  in their own file means "this is my list", not "append mine to whatever
  shipped" -- and because concat has no ordering or de-duplication story without
  further decisions, so defaulting to it imports those decisions silently.
  `concat` is asked **by path** rather than by value, which is what keeps the two
  array rules one decision the schema makes rather than a guess at what the values
  look like; it concatenates bottom first and does not de-duplicate.

- **`push` appends to that layer's array rather than to the merged one**, and
  that is the array rule said once rather than twice: with `merge: 'concat'` it
  reads as appending to the merged list, and with the default `replace` it appends
  to that layer's own list, which then replaces what is underneath. Seeding from
  the merged value would copy a lower layer's values into this one, after which a
  change to the defaults never reaches the user again.

- **One value per call rather than a variadic list**, so that every mutator has
  one shape: a path, maybe a value, maybe a layer. A trailing layer name and a
  trailing string value cannot be told apart, which is what rules the variadic
  form out -- and one shape for all six is worth more than the convenience.

- **A mutator with no layer named writes to the topmost writable layer.** The
  stack is ordered and the top is what wins, so writing to a lower one means
  `get()` does not change -- a mutation that looks like it did nothing.

- **A dotted path does not reach into a list, in this layer or in the merged
  view, and `set('items.0', 9)` is refused rather than written as an element.**
  The same-layer half was already refused -- `writePath()` used to replace the
  list with `{ "0": 9 }` -- and the guard asked only the layer being written. So
  with the list in a lower layer and nothing in the user's, which is the ordinary
  arrangement, the write made `{ items: { "0": 9 } }` in the user layer and an
  object replaced the list in the merge (SIG-250). `#assertWritable()` now walks
  the merged view beside the layer -- read off the stack by `shapesAlong()` since
  SIG-377, for the reason the lazy-merge entry gives -- and refuses where an
  ancestor is a list there
  and the layer has nothing of its own, with a message naming the whole-list ways
  to say it: `set('items', [...])` or the four array methods.

  Writing the element was the other choice, and it is refused for the reason
  `push` already gives: the user layer would have to be seeded with a copy of the
  merged list to hold one changed element, after which a change to the defaults
  never reaches the user again. And `readPath()` does not walk a list either, so
  `get('items.0')` is `undefined` -- a setter that wrote what the getter cannot
  read would be two answers about what a path addresses. Refused from a
  read-only layer, a `default` or an environment variable alike, because what is
  refused is what `get()` would come to answer.

  **Only a list.** A lower layer's scalar is still shadowed by the object a
  nested write makes: `server: "off"` underneath and `set('server.port', 1)` in
  the user layer is an override, because a scalar has nothing inside it a path
  could have meant -- where `items.0` reads as an element and destroys the list
  it names. Refusing scalars too would have been one rule rather than two, and it
  would also have been a behaviour change to working overrides that no defect
  asked for. A layer holding its own **object** under a list that a higher layer
  wins with is writing its own structure, and is left alone.

- **A mutation validates the whole layer rather than the setting at its own
  path, and the narrower version was a hole in both directions.** A path can be
  _inside_ a declared setting or _outside_ one declared under it, and a pass that
  asked only about `parts.join('.')` missed both. Measured rather than reasoned:
  with a schema of `{ server: { type: 'string' } }`, `set('server.port', 1)` left
  `{ server: { port: 1 } }` on the layer, which `createConfig()` over a file
  holding the same thing refuses outright; and with `{ 'a.b': { type: 'int' } }`,
  `set('a', { b: 'nope' })` put the string on an `int` setting. Either way a
  `set()` could leave a layer in a state the load path says is impossible, which
  is the worst shape a validation hole has -- the next run of the same app over
  the same file refuses to start.

  So there is **one** validation pass and `apply()` already ran it, which makes
  this hole-free by construction rather than by a rule about which settings a
  path touches. What it costs is a path read per declared setting per mutation,
  which for a config is a handful of lookups. Restoring the one path is enough
  even though the pass rewrites every setting it validates, because
  `coerceSetting()` is **idempotent**: a coerced value coerces to itself, and a
  `null` that was dropped is absent on the second pass -- so a run that threw
  part way through has changed nothing but the path being put back. Found by
  self-review, and `settingAt()` went with it, because a function with no reader
  is dead.

  What that does **not** do is constrain an undeclared parent: `a: [1, 2]` with
  `a.b` declared leaves the array alone and reads `a.b` as absent, because a
  config schema has no nested object shapes. Which is why the toolchain keeps its
  own "build must be an object", and is pinned so that the absence is a decision
  rather than an accident.

- **A refused mutation puts the layer back, and back to what was there rather
  than to nothing.** The rule `Show` and `For` already keep about a branch that
  threw. Deleting where there was nothing rather than writing `undefined`, because
  `deletePath()` prunes the objects the write made on its way down -- without
  which a refused `set('a.b.c', ...)` leaves `{ a: { b: {} } }` behind, and an
  empty object is a difference the merged view can see.

#### `delete()` on a key in a read-only layer: throw

- **Not a tombstone.** The fatal objection is that TOML cannot represent one, and
  there are two more: a tombstone is a new value concept **every** store must
  support, and it needs a sentinel that can collide with a `null` the user wrote
  in a file. The useful half already works without it -- `set(path, value)` on a
  writable layer **shadows** a read-only value -- and what cannot be expressed is
  shadowing to _absent_, which is the limitation to document rather than to invent
  a mechanism for.

- **It throws only for a read-only layer, and a `default` or an environment
  variable still answers after a delete.** Those two have the same confusion --
  delete it and `get()` still answers -- and including the environment would make
  `delete()` throw over an unrelated variable, breaking a legitimate "clear this
  from my config file". A default is not something you delete; it is what you get
  when nothing is configured.

- **It throws only where the writable layer has nothing at that path.** Where it
  does have something the delete works, and `get()` then answers from the
  read-only layer -- which is the merge rather than a surprise.

- **The message is one key, not three.** `Cannot delete "{0}": it is set in {1},
  which is read-only.\n  Set it in {2} to override the value, or\n  remove it from
  {3}.` -- a sentence per line would hand a translator three fragments and no way
  to reorder them, which is what the suggestion work already refuses.

- **`set(path, undefined)` and `set(path, null)` do not throw it, and that is
  the line between asking and not asking.** `set()` of either was routed to
  `delete()` whole, so `config.set('x', argv.x)` with no `--x` -- the spelling the
  README calls the ordinary way to reach this -- threw `Cannot delete` over the
  ordinary stack of system defaults under a user file (SIG-250). The throw is for
  a caller who **asked** to remove a value and can be told it is somewhere a
  delete cannot reach; a `set()` of nothing asked for "this layer does not
  configure `x`", which is already true where the layer holds nothing, so it is
  a no-op there. Where the layer does hold something it is still removed, which
  is the null rule above unchanged. A no-op rather than a write of nothing, so
  the layer is not marked dirty and a `save()` has nothing to do. `delete()`
  keeps its throw, and the test beside the new one asserts that it does.

#### A dotted path setter is where prototype pollution lives

- **`__proto__`, `constructor` and `prototype` are refused at both doors.** A
  path segment, and a key anywhere in a document. Those are the two places a
  hostile key can **enter**: `set('__proto__.x', 1)` on a plain object goes
  through `Object.prototype`'s own accessor and changes the target's prototype
  rather than writing a property, and `set('constructor.prototype.x', 1)` is the
  same attack two steps along -- with a path that can arrive from a file in a
  repository somebody cloned. Past the doors nothing internal can be handed one,
  so the ordinary assignments need no second check, which is the whole reason the
  guards are at the entrances.

  `prototype` on its own is harmless and is refused anyway, because the set is
  easier to be sure of than the reasoning about which two of the three are the
  live ones.

- **A file that holds one is refused rather than carried through.** `JSON.parse`
  puts `__proto__` on an object as an own property rather than through the
  accessor, so a file holding one is read without incident -- and then the first
  `Object.assign({}, config.get('x'))` an app writes triggers the setter. Refused
  rather than skipped, because a file that holds one is either a mistake or an
  attack and in both cases the app should not start quietly.

- **An inner empty segment is refused too**, which is a different thing from an
  empty path: `get()` with nothing is the whole merged view, and `a..b` is a path
  somebody got wrong rather than a key called `''`.

#### JSONC strips rather than parses

- **The JSON value grammar is `JSON.parse`'s and this scans only for what JSONC
  adds.** The obvious shape is a JSON parser that happens to allow comments, and
  it is the wrong one: `JSON.parse` is the reference implementation of that
  grammar -- `-0`, `1e400`, a surrogate pair written `😀`, the exact set
  of legal escapes -- and a second one here would be a second grammar to get
  wrong in a way nobody notices until a number comes back slightly different. So
  a comment and a trailing comma are each replaced with a **space**, every newline
  is kept, and what comes out is ordinary JSON at the **same offsets** -- so
  `JSON.parse`'s own message still points at the character it was about, and
  SIG-154's span editor works over the original text with this same scan.

- **A `.json` reports a comment rather than letting `JSON.parse` meet it.** That
  is the one thing this adds over calling it directly: `Comments are not allowed
  in <path>, on line 2` is a sentence somebody can act on, where `Unexpected token
  /` is one they have to work out. Same for a trailing comma.

- **A line comment ends at any of the four JavaScript line terminators, and a
  U+2028 or U+2029 outside a string is then refused by name.** `LINE_END` is
  `\n`, `\r`, U+2028 and U+2029, shared by the scanner and the writer so the two
  agree about where a comment ended. JSON gives the last two no meaning outside a
  string -- they are not its whitespace -- so a document holding one there was
  never JSON, and `JSON.parse` met it as `Unexpected token` pointing at a
  character no editor draws, just past a comment that looked as though it ran to
  the end of its line. So the scan refuses it itself, with `Unexpected U+2028 in
  <file> on line <n>: JSON allows it only inside a string`, which is the reason
  this layer reports a comment in a `.json` rather than letting `JSON.parse` meet
  it. The two alternatives are both refused. Reading it as whitespace is a dialect
  wider than JSON's, which the entry below says no to. Letting the comment run on
  to the next `\n` would follow JSON's rule that the character is ordinary text,
  but `tsc` over a `tsconfig.json` and anything else built on a JavaScript scanner
  ends the comment there, so the two readers would disagree in silence about
  whether the text after it is data. Inside a string the character is content,
  and inside a block comment it belongs to the comment, both as before. Pinned by
  `should name U+2028 in a line comment rather than calling it a bad token`.

- **A leading byte order mark is blanked rather than trimmed.** An editor writes
  one and `JSON.parse` refuses it, and it is not a character the document holds --
  blanked so that every offset after it still means what it meant.

- **Not JSON5, and the list is explicit.** No single-quoted strings, no unquoted
  keys, no `+1`, no hex, no `NaN`, no bare fractions. This is the flavour
  `tsconfig.json` and VS Code's settings are written in, which is what people mean
  by a `.jsonc`, and widening it would be inventing a dialect other tools cannot
  read.

- **The scan is fuzzed differentially, and the fuzzer is what found the one
  nesting case.** `fuzz.test.ts` generates a value, re-prints it as JSONC with
  comments and trailing commas scattered through it, scans that and requires
  `JSON.parse` of the result to deep-equal the value it started from -- plus the
  two properties the strip rests on, that the output is the same length and has
  the same number of lines. 400 seeds, with the corpus counted: a run that never
  met a comment or a trailing comma is a green test about nothing, which is the
  rule the composite fuzzer records.

  It earns its keep rather than corroborating. Five sabotages were caught by the
  hand-written cases and the fuzzer alike -- not skipping strings, not resetting
  the pending comma on a value, blanking a newline, resetting it on a comment,
  and blanking the brace instead of the comma -- and a sixth, **not closing the
  pending-comma window on a `[` or a `{`**, was caught by the fuzzer and by
  nothing else. `[1, []]` is the shape: without the reset the inner `]` finds the
  _outer_ comma still pending, blanks a real separator, and the document stops
  parsing. It has a named test now, because a seed is a worse thing to read than
  a case -- which is the rule the layout fuzzer's own entries already keep.

- **A document whose root is not an object is refused where it was read.**
  Merging `42` or `[1, 2]` would make every key of every layer below it vanish, so
  it is refused rather than discovered as a missing setting later.
  **And at the write, in `claim()`, which every file store renders through
  (SIG-1462).** With `paths`, an array, a `null` or a string read as an object
  lacking each claimed key, so the keys were deleted; without, `json()` wrote the
  value and then refused to read its own file. Refused before the render returns,
  so nothing is written. A class instance is not a root, which is what the XML
  and YAML stores already said, and neither is an object with a `toJSON`
  method: `jsonCanHold()` passes one unwalked, so `toJSON: () => [1, 2]` wrote a
  file the next read refused.

- **A `toJSON` is asked once a write, by `resolveToJson()`, and what is checked
  is what is written (SIG-1519, SIG-1523).** The JSON store asked
  `JSON.stringify` alone, so an answer that led back to its object overflowed,
  and one written over an object the file held was diffed by the method's own
  object rather than by its answer. The answer is then normalized by a
  `JSON.parse(JSON.stringify())`, so `NaN`, `undefined`, a `Date` and a second
  `toJSON` on an answer mean what they did: the walk drops that method, which
  `JSON.stringify` would otherwise call. `canRepresent()` asks too, for the
  cycle and the throw alone, so `set()` refuses them; what an answer holds is
  still not judged by `jsonCanHold()`. The YAML store shares the walk, without
  `json`, and keeps its limit of 100 nested answers. The JSON store has none:
  no limit may refuse what saved before, and an endless chain runs out of stack.

- **A value nested too deeply is refused by name, and there is no depth limit
  (SIG-1520).** Every walk recurses, so where it fails is the runtime's stack.
  `rewrite()` reads a stack overflow out of a render as that refusal, before
  anything is written, and `canRepresent()` through `answerWithinStack()` does
  it for `set()` where the check itself runs out. The write recurses further than
  the check, so there are depths `set()` takes and `save()` refuses. The message
  from a write says the value or what the file holds, since a render walks both.
  A stack overflow out of a `toJSON` call is this refusal too, at any depth: the
  method can be what the stack ran out in, a few thousand levels down a plain
  value, where it was reported as throwing at a path thousands of segments long.
  A method that recurses for ever by itself reads the same way.
  The `config` entry's ceiling in `dist.test.ts` rose from 56 to 64 KiB for
  `resolveToJson()`, 50,227 B to 52,710 B. Only V8's and JavaScriptCore's own message counts, so no
  other `RangeError` is renamed.

- **A layer too deep to walk is refused by the file, or the layer where there
  is none (SIG-1533, SIG-1534).** `json()` reads 100,000 levels and `Config`'s
  copy, merge, freeze and diff each recurse over them, and the XML store's own
  walks run out near 3,000. Each says `Failed to read ...: it is nested too
  deeply`, through `readTooDeeply()`, the YAML store's words. That is a
  catch round each walk rather than a limit or an iterative rewrite: a store's
  read, the copy and coercion of what it read, the merge, and what a save
  builds. The merge is one walk over every layer, so the layer named there is
  the one nested deepest, measured without recursion. A reload merges inside its
  own `try`, even with nobody watching, so that a value only the merge cannot
  walk leaves the old one in place and is reported as any failed reload is. Its
  diff is caught too, since a throw from a timer's callback ends the process;
  the value is committed by then, and the watchers are not told. `apply()` and
  `set()` are not covered: they are handed the app's own value.

- **A file that is not there, and a file holding nothing but whitespace, both
  read as an empty document.** The first is the ordinary state of a config file --
  an app ships defaults and the user has written nothing yet -- which is the call
  `readSigilConfig()` already made. The second is because `JSON.parse('')` is a
  syntax error, and reporting one over `touch config.json` would be refusing to
  start over an empty file. **`EISDIR` is deliberately not in that set**: a path
  naming a directory is an app pointing at the wrong thing, and answering "there
  is no config" for it is the silence that costs an afternoon.

- **The path is expanded through `paths.expand()` rather than taken literally.**
  A `~` is the single most likely thing an app writes by hand, and
  `readFileSync()` of one is an `ENOENT` naming a path with a `~` still in it --
  which reads as "the file is missing" rather than "the `~` was not expanded". One
  implementation of that rule, which is the one `paths.ts` already holds; on
  Windows it expands `%VAR%` too, for the same reason.

#### What is translated and what is not

- **The line is whose mistake it is.** Anything a _user's config file or
  environment_ can provoke is translated: every JSONC message, the unsafe-key
  refusal, `Failed to read`, `{0} must hold an object`, `Invalid value for "{0}"
  in {1}: {2}`, `Expected a list of values`, the read-only `delete()` message, the
  `canRepresent()` refusal, and `"{0}" in {1} is not a list` with its
  `is not an object` sibling. Anything only the
  _app's own code or a store's own code_ can provoke stays English: a dotted path
  that cannot mean anything, a layer name that is not there, a schema declaration
  that cannot mean anything, `No writable config layer`, a store whose document is
  not an object, and `apply()` handed something that is not one. That is the line
  the i18n work already drew -- a translated `Expected option choices to be an
  array` is a bug report in a language the maintainer cannot read.

- **`setting "{0}"` is a key, matching `option {0}` and `argument <{0}>`.** It
  is a label fragment interpolated into `Invalid value "{0}" for {1}`, which is
  exactly what the parser already does with its own two.

- **The four array methods share one key rather than putting the method name
  through a slot.** `Cannot {0} to "{1}" in {2}` was the first version, and `push`
  is an API name a translator sees as prose. `"{0}" in {1} is not a list` is one
  complete sentence for all four, and what it loses -- which call it was -- is in
  the stack trace.

- **16 new keys, and 77 in total once the two strict-reader keys went.** `SIGIL_KEYS.length` is the figure and the
  generator prints the count it wrote; no number here should be read as the
  current one.

#### `paths.config()` is `paths.configHome()`

- **A prose collision rather than a code one.** `@ttylabs/sigil/config` is a
  module about config _files_ and `paths.config()` beside it is two things called
  the same word, one of which is a directory and the other a layered merge.
  Renamed rather than explained, and renamed to the spelling that makes the pair
  obvious: this reads `XDG_CONFIG_HOME` and `configDirs()` reads
  `XDG_CONFIG_DIRS`, so each function is named for its own variable. A breaking
  change to a published export, taken because the package is at `0.0.1` -- which
  is the call `heading()` already got.

  The ticket's own example spells it `paths.userConfig()`; `configHome()` was
  chosen over it because it names the variable the function reads, which is the
  rule that makes both names obvious rather than one of them explained.

  It cost one shadow in `paths.test.ts`: a local `const configHome` inside the
  `XDG_*_DIRS` block was fine while the import was called `config` and shadows it
  now, so the local is `declared`. Which is the kind of thing a rename finds and a
  type-check does not.

#### `readSigilConfig()` migrated, which is the acceptance test

- **One layer, which is this file.** The stack is what an _app_ reaches for; the
  toolchain has exactly one place its own settings live, and a second layer would
  be a second place to look for an answer to one question.

- **What the migration changed is three things.** A file that is not there, one
  holding nothing, and one holding valid JSON read exactly as before. A **string
  where a boolean was declared is coerced** rather than refused, which is the
  shared vocabulary arriving and is argued above. The **type messages are the
  shared ones** -- `Invalid value for "build.sourcemap" in <path>: Invalid
  boolean: "42"` rather than a sentence written in the toolchain -- which name the
  file, the setting and what was wrong. And a **field written `null` reads as
  absent** rather than throwing, which is the entry below.

- **Three checks the schema's vocabulary cannot say stayed in the toolchain**,
  and finding them is what the migration was for. `"build": []` is a mistake
  nothing in the schema would report, because a schema declares settings by dotted
  path and has no nested object shapes -- and declaring `build` as well is refused
  by the setting-inside-a-setting rule. An empty `components` or `locale` passes
  `type: 'string'` and is right to, because a key written `""` is an empty string
  somebody chose. And "relative to the app" is a fact about what a field is _for_
  rather than about what kind of value it is.

- **The migration was walked check by check against the old reader, which is
  the only way an acceptance test means anything.** Eleven validations, nine
  unchanged -- `build` must be an object, every name non-empty, every list a list
  of non-empty names, `components` relative, `locale` a non-empty string, a
  parse failure reported, an absent file empty -- and the two that moved are the
  coercion and the messages, argued above. Two further differences turned up by
  walking it rather than by reading it:

  An **unknown key under `build`** used to be dropped, because the reader named
  each field it read; the merged view holds whatever the _file_ holds, so passing
  it through handed back an object with keys `BuildConfig` does not declare. That
  is a value that lies about its own type over a key which is almost always a
  typo for one of the six, so `readSection()` picks by a list. An unknown key
  _beside_ `build` was and is ignored.

  And a **directory where the file was named** used to answer `{}`, because
  `isFile()` is false for one -- so an app pointing at the wrong thing looked
  like an app with no config. It is `Failed to read` now, which is the
  `EISDIR`-is-not-absence rule arriving at its first real caller.

  A third turned up the same way, by walking the inputs rather than reading the
  checks, and it is a **class** rather than one field: **a field written `null`
  used to throw and now reads as absent.** `{"build": null}` was `"build" must be
  an object`, because the old reader asked `!value` before it asked about the
  type; `{"locale": null}` and `{"components": null}` were `must be a non-empty
  string`; `{"build": {"shake": null}}` was `must be true or false`. All four are
  `{}` now, because `null` is "not configured" wherever it is written -- the
  config module's own rule and the ticket's, arriving at its first real caller.
  Correct rather than dropped: somebody who writes `"shake": null` is saying
  nothing about shaking, and what nothing means is the default. So "nine
  unchanged" above is nine for every value but `null`, which is the honest form of
  it -- a check that still fires for `[]`, for `42` and for `"nope"` and no longer
  fires for the one value the module reads as silence.

  Worth knowing where each half of a message comes from: the type messages name
  the **layer**, which the toolchain calls after whichever of the two files it
  found -- `sigil.json` or `sigil.jsonc` -- while the parse and read messages
  name the store's **source**, which is the absolute path. So
  `Invalid value for "build.external" in sigil.json` and
  `Failed to parse /path/to/sigil.json` sit side by side, and each names the
  thing its own reader can act on.

- **A file that is not there and a file holding `{}` are now the same answer.**
  The keys are set only where the file said something, where the hand-written
  reader set every one of them to `undefined` and distinguished the two cases only
  by returning early. A reader cannot tell "absent" from "present and undefined"
  and no longer has to.

#### The public surface, and what the emitted declaration said about it

- **The constructor's parameters are public types, because the published
  `.d.mts` is where that is visible and nowhere else.** `Config`'s first
  signature took the built `Layer[]` and the read `Setting[]` -- both this
  module's own, neither exported -- so the generated declaration held
  `constructor(layers: Layer[], settings: readonly Setting[], ...)` over two
  interfaces a consumer could not name: a constructor in the public surface that
  nobody can call. Found by reading `dist/config.d.mts` rather than the source,
  which is the only place it appears, and the type-check is perfectly happy with
  it either way.

  So the reading happens outside and the **building** happens in the
  constructor, which takes `(opts: ConfigOptions, docs: readonly
  (ConfigDocument | undefined)[])`. What it costs is that `readSchema()` and
  `assertLayers()` run twice -- once in the entry point, so that a declaration
  which cannot mean anything is refused **before** any store is read, which for
  a remote store is a network call, and once in the constructor, because that has
  to be correct when called directly. Both are pure. What it buys beyond the
  declaration is that `new Config(opts, docs)` is a coherent thing to call: build
  a config from documents somebody already read.

  Exporting the two interfaces was the cheap alternative and is refused for the
  reason the rest of this section is written: `Layer` is `ConfigLayerInfo` plus
  the mutable value, and publishing it would be surface nobody should use.

- **`scanJsonc()` and `lineAt()` are not in the barrel, which is the rule
  `transformValue()` already follows.** They were, and they have no caller
  outside this package: SIG-154's span editor is in it and imports relatively,
  the tests import the module directly, and nobody has asked for a JSONC scanner.
  Real surface for no caller is what `which` waited eighteen months over. Since
  SIG-371 there is no `lineAt()` at all -- `lineCounter()` replaced it, under "A
  line is counted once per file" -- and the rule holds for its replacement.

  What the barrel does export is `createConfig`, `createConfigSync`, `Config`,
  `isWritableStore`, the three stores, and the eleven types -- and `Config` is
  there for an app's own signatures rather than to be constructed, which the
  honest constructor above now makes safe to say.

> Moved: _Two of these headings collided, and that is how the prose went in the wrong section_, _What the sabotage pass found, and the one declared survivor_, _What the first review round found, and the third prototype door_, _Walking the degenerate inputs, which found four things no guard was aimed at_, _Walking the comma shapes, which found the scanner wider than its own rule_, _What the second review round found, and it was twelve tests and sentences_, _What the third round found, and the review half of it never ran_ — see [docs/history/a-layered-config-module-one-merged-view-over-an-ordered-stac.md](../../../../docs/history/a-layered-config-module-one-merged-view-over-an-ordered-stac.md).

#### What is deliberately out

- **`mkdirOwnerSync()` stays internal**, and it has a caller now: `writeAtomic()`
  creates the directory it writes into, which is the "apply the parent
  directory's owner under sudo" rule the update cache already reads. Still no
  subpath publishes it, so a third-party store writes its own.
- **No `strict` schema option**, for the reason the unknown-key entry gives.
- **No `memory()` beside `object()`**, which would be two names for one store.
- **No discovery, no `--config`, no naming convention**, for the reason core does
  not load config.

### Writing a config file back without destroying it

SIG-148 read a layered config and mutated it in memory; SIG-154 persists it, and
the whole difficulty is in **not damaging a file somebody hand-wrote.**
`src/config/spans.ts` is the span-and-edit layer, `jsonc-write.ts` is the JSONC
writer, `atomic.ts` is the temp-plus-rename, `represent.ts` is what JSON cannot
hold, and `Config.save()` is the one caller of all four.

- **Comment preservation is a span problem rather than an AST problem, and the
  idiom was already here.** A faithful CST per format -- model the trivia, attach
  comments to nodes, print the tree back -- is what `yaml`'s document model is
  and is a large amount of work per format. The other way is to **parse for spans
  and apply minimal text edits to the original source**: to change a value,
  replace the span it occupies; to add a key, splice at an offset. Everything
  untouched stays untouched _by construction_, because it is still the same
  bytes. That is what `compile-templates.ts` already does to an app's module and
  what `shake.ts` already does to a `utilitySheet()` call site, so it is this
  repository's own answer to "modify somebody else's file" rather than a new one.

  `magic-string` is what the toolchain uses for the same job and is a dependency,
  so the applier is written here: ordered splices over a string, which is small.

- **It also makes a subset reader _safer_ than a complete one, which is the
  property the sibling stores rest on.** A construct the reader does not
  understand but nobody edited survives byte for byte, where a reprinter corrupts
  it -- so CRLF line endings, a missing final newline, the user's indentation
  style and their key order all come through for free. Which is the lossless rule
  stated backwards: **a span store cannot lose what it was not asked to change**,
  so it never trips the guard. The guard is for everybody else.

- **The structure is scanned over the _blanked_ text, and that is the whole
  trick.** `scanJsonc()` replaces every comment and trailing comma with a space
  and keeps every newline, so what it hands back is ordinary JSON **at the same
  offsets as the source** -- which its own doc comment already said this editor
  would use. So the structural pass reads the blanked text, where there are no
  comments and no trailing commas and the grammar is plain JSON, and every span
  it records is a span of the source. One grammar with two readers that cannot
  come to disagree, because one feeds the other.

  Two texts are in play and each answers what it is for. **Structure** is the
  blanked text's: where a value starts and ends, and -- because a comment is
  whitespace there -- where the comma between two entries is, which is what lets
  a comment sitting between them survive a removal. **Trivia** is the source's:
  what a line is indented by, whether a comment follows a value on its line,
  whether the container spans lines at all.

  It also lets the structural scan be written to the grammar with **no error
  handling at all**, because `editJsonc()` parses before it structures: a text
  `JSON.parse` has accepted has no malformed shape left in it for a guard to
  describe.

- **A node tree rather than the path-to-span index the ticket named.** The
  obvious shared shape is a map from dotted path to span, and it cannot answer
  the question insertion asks: where the closing brace is, whether the container
  spans lines, what its last entry is indented by, whether a comma already
  follows it. A tree carries all of that and the index is a walk of it, so the
  tree is what is built -- and a separate lookup over it is not, because it would
  have no caller.

- **An object member and an array element are one shape, because the hard half is
  the same question for both.** The comma handling, the line handling and the
  indentation differ not at all between them; only the serialization of a _new_
  one does. So `Entry` carries a span and a node and optionally a key, and `key`
  is what says which it is.

- **The applier's two rules about a shared offset, and both are load bearing.**
  **An insertion goes before a replacement** that starts there, which is what
  lets a new key be spliced in at the offset a removed one starts at -- otherwise
  every emitter has to get that order right, and one that has to is one that gets
  it wrong. Measured as exactly that: with the emitters ordered the other way,
  replacing every key of an object produced `{\n\t,\n\t"b": 1\n}`, which is a
  dangling comma and invalid JSON. **Two insertions keep the order they were
  emitted in**, because adding a key to an object with no trailing comma needs a
  `,` after the last value _and_ a new member after the line's trivia, and when
  there is no trivia both land on the same offset.

- **The comma is decided against what _survives_ rather than against what is
  there, and that is the half that cannot be done one entry at a time.** Dropping
  the last two of three has each of them reach for the comma in front of it, and
  a pass that looked only at its neighbours would have both reach for the same one
  and produce two overlapping edits. So an entry takes the comma that **follows**
  it, and only one with no survivor after it and a survivor before it reaches
  backwards instead -- which means a container being emptied takes every comma in
  it forwards, where a rule about "no survivors either side" leaves a dangling one.
  Found by probing a duplicate-key object whose every key was replaced, which came
  out `{\n\t"b": 1\n\t,\n}`.

- **And the insertion anchors on the last entry that is _staying_.** An insertion
  anchored on an entry that is being removed lands inside the removal, which is
  the same dangling comma by the other road -- so `insertInto()` takes the drop
  set, and a container whose every entry is going anchors just inside the brace,
  which is the one offset no removal can reach.

- **The trailing whitespace of a removal is the entry's unless it is the
  container's padding.** `{ "a": 1 }` emptied has to keep the space in front of
  its brace, while `{ "a":1, "b":2 }` with `a` removed should not come out
  `{  "b":2 }` -- so the scan forward over spaces and tabs is committed only
  where what follows is not the closing brace. The **whole line** goes on top of
  that where the entry owned one, which is what an editor does and is what stops
  a removal leaving an indented blank line behind; it cannot fire for an entry
  that reached backwards for its comma, because the range then starts at the
  comma and a comma owns no line.

- **The gap between an entry and its comma is swallowed when it is whitespace and
  left alone when it is not.** Which is what keeps a comment that sits there -- at
  the cost of the whitespace around it, which is the lesser loss. Asked of the
  **source** rather than the blanked text, because in the blanked text a comment
  _is_ whitespace and the question is exactly whether one is there.

- **An inserted member's own value is indented by the line it lands on, which is
  not where its separator goes.** A multi-line container puts the new entry on a
  line of its own, so its value's continuation lines take the entry's indent; a
  single-line one puts the entry _beside_ the last, so the value lands on the
  container's own line. Reading the entry's indent there pushed a nested object
  one level further in than the line it sits on -- measured,
  `{"a": 1, "b": {\n\t\t"c": 2\n\t}}` -- and the test for it is what found the
  two apart.

- **The indentation, the line ending and the trailing-comma style are read off
  the document.** One level of indentation is the first container with an entry
  that owns a line and is indented further than the container's own line; the
  default is **two spaces**. The line ending is `\r\n` where the document holds
  one. And a trailing comma is put back where the object had one, because the
  user's trailing-comma style is one more thing a write is not being asked to
  change.

- **That default was a tab, and the reason written down for it was false.** The
  entry said "a tab, because that is what npm writes into a `package.json` and
  what this repository's own formatter uses". The first half is wrong, measured
  rather than argued: `npm init -y` indents with **two spaces**. The second half
  is true and does not transfer -- that formatter formats this package's
  **TypeScript**, and what a tool writes into somebody else's data file is a
  different question from how it formats its own source. Written down because the
  sentence was specific enough to be believed, which is what kept anybody from
  checking it.

  Three places emitted a tab and every JSON file this repository **owns** is two
  spaces, including its own `sigil.json` -- so the practice and the output
  disagreed, and the scaffold disagreed with itself: it wrote `package.json` and
  `tsconfig.json` with two spaces and `sigil.json` with a tab, in one function.
  `DEFAULT_STEP`, that scaffold line and `generate-registry.mjs` are all two
  spaces now. Reported by the repository owner, who was right on both counts.

  What it changes is **only a document with nothing to read from**, because
  `detectStep()` copies whatever the file already uses -- so an existing
  tab-indented config stays tab-indented, which is the rule that matters and is
  untouched. The one place the default is visible beside the user's own bytes is a
  container holding a comment and no entries: the comment keeps its tab and the
  new entry gets two spaces, which is mixed and is honest about which half is
  whose. `should insert into an object that is empty, behind a comment in it`
  pins it, and reading an indent off trivia would be a new rule for the one shape
  that is a comment and nothing else.

- **`lineTriviaEnd()` skips comments as comments rather than scanning for the
  next newline, and the case that forces it is a block comment holding a line
  break.** Scanning for the next line terminator lands _inside_
  `"a": 1 /* long\n comment */` and breaks it. A line comment ends at the
  terminator, which is exactly where the new member belongs -- so it goes under
  the comment and the comma stays in front of it, where a comma written after the
  comment would be _inside_ it. And a container whose closing brace is on this
  line has no line to end, so the insert goes straight after the value.

- **Duplicate keys are the one thing in the writer that reads as pedantry and is
  not.** `{"a":1,"a":2}` is legal JSON and `JSON.parse` answers `2`, so the last
  member of a name is the live one -- which means a _change_ edits that one and
  leaves the shadowed ones shadowed, while a _removal_ has to take every one of
  them or the shadowed value becomes live and the round trip changes a value
  nobody touched. That is the worst class of failure a writer can have, so it is
  handled rather than hoped about. What is left is a stale shadowed member in the
  file, which is the lossless answer: it is already dead, and removing it would
  be changing something nobody asked about.

- **An array is diffed by index, so a `push` is one insertion and an `unshift` is
  a rewrite of every element plus one.** The second is the worse of the two and is
  still correct, and what it keeps is everything _between_ the elements -- so a
  comment on a line of its own inside a list survives either. By identity would
  need a notion of element identity that JSON does not have.

- **A no-op write touches no file, which is not tidiness.** The store compares the
  rendered text against the bytes it read and returns where they are equal, which
  keeps the mtime SIG-153's watcher is reading and makes `apply()` of a freshly
  read value a no-op rather than a rewrite of the same bytes.

#### `write()` reads the file itself, and the cache was the dangerous shape

- **The store holds no source text between calls.** A cache is the faster shape
  and is the one that corrupts: a `write()` computing edits against text the file
  no longer holds splices at the wrong offsets, which is the single failure mode a
  span writer has. So `write()` reads the current bytes itself, which costs a
  second read per save -- `save()` already read for the three-way merge -- and
  makes the method work standalone, which is what public API should do.

- **It validates its own input, which is what makes `canRepresent()` the _early_
  answer rather than the only one.** `set()`'s call names the one value and the one
  path at the moment they were written; `write()`'s answers for the document,
  because a caller who went straight to `write()` has had nothing checked.

- **A value JSON cannot hold is refused, and the third of `JSON.stringify`'s three
  answers is why.** It **throws** for a `BigInt`. It answers `undefined` -- the
  value, not a string -- for `undefined`, a function and a symbol, which reaches a
  file as broken output. And it **silently rewrites** `NaN`, `Infinity` and
  `-Infinity` as `null`, a `Map` or a `Set` as `{}`, and a class instance as
  whatever its own enumerable keys happen to be. The third is the silent-loss class
  every other decision in this module refuses, so it is what `represent.ts` is for.

- **A value with a `toJSON` passes and is not walked.** This asks what
  `JSON.stringify` will do rather than what the value holds, and `JSON.stringify`
  calls `toJSON` first and never looks at the rest -- so an object that said what
  it is in JSON has said it. A `Date` is the case that matters, because its JSON
  form is an ISO string and the schema's own `date` type reads one back, so it
  round trips through this module rather than through JSON alone. Found by a test:
  the first version asked the structure first, so `{ toJSON: () => 1 }` was walked
  as a plain object and refused for the function inside it. What that method
  **answers** is not judged by this table. It is still called by the guard, for
  the two refusals in the entry below.

- **The refusal names the path rather than the value it was handed.**
  `set('server', { retries: Infinity })` is a plain object holding something JSON
  turns into `null`, and a refusal naming `server` would be pointing at the thing
  that is fine. The walk adds and removes around the recursion, which is
  `copyInto()`'s own rule and for its reason: a value referenced twice is a DAG
  that JSON writes twice, and only a genuine cycle is refused.

#### The atomic write, which is new machinery in this repository

- **The temp file goes in the target's own directory.** `rename()` is only atomic
  **within one filesystem**, so a temp file in `tmp()` is a copy and a delete
  rather than a rename -- which has the half-written window back, plus a
  cross-device failure on the platforms that refuse `EXDEV`. The cost is a stray
  `.tmp` beside the config when a process is killed between the write and the
  rename, which is litter rather than damage.

- **The temp name is unpredictable and the open is exclusive, and it takes
  both.** It was `<path>.<pid>-<seq>.tmp` with `seq` from 0, opened `'w'` -- so a
  symlink planted at that name redirected the write to its target, and the
  `rename()` then moved **the link** over the config, after which every later
  save wrote through it as well. Reproduced, and found by review (SIG-250).
  `'wx'` is `O_CREAT | O_EXCL`, which refuses a name that exists and does not
  follow a symlink at it, dangling or not; 64 random bits from `randomBytes()`
  are what make that refusal a coincidence rather than a save anybody can make
  fail by guessing the next pid. Either alone leaves half of it open.

  A name that turns out to be taken is **left alone** and another is drawn,
  because whatever is there is not this process's -- which is why the open sits
  outside the bracket that unlinks the temp file after a failure. Four draws in a
  row taken is raised as the `EEXIST` it is, since that is a directory answering
  `EEXIST` for everything rather than bad luck. The tests plant the file through
  the wrapped `fs` at whatever name the open is handed, sync and async both:
  planting at a guessed name would pass for any name at all the moment the
  spelling changed, whether or not the open had become exclusive.

  `randomBytes()` is asked of `node:crypto` when a name is drawn rather than
  imported (SIG-328): `@ttylabs/sigil/config` is loaded on every run of an app
  with a config file, writing or not, and crypto was the costliest thing on it
  -- 5.92 to 3.76 ms of a fresh node's import. `process.getBuiltinModule()` is
  synchronous, so `writeAtomicSync()` is what it was. `node:fs/promises` is not given
  the same treatment, because `atomic-temp.test.ts` and five component tests
  replace it with `vi.mock()` and a `getBuiltinModule()` call would go round the
  mock without a word.

- **Where it goes is pinned by a wrapped `fs` rather than by reading the
  directory afterwards.** The temp file exists only between the open and the
  rename, so nothing outside can look -- and the first version of that test read
  the directory _after_ the write and would have passed for a temp file in
  `tmp()`. `atomic-temp.test.ts` wraps `node:fs` the way `bundle-close.test.ts`
  wraps `rolldown`: the real calls run, and the wrapper adds a record of which
  paths were opened, renamed and unlinked plus a way to make one of them fail. A
  file of its own, because `vi.mock` is hoisted and module-wide.

  The same pass retired a second vacuous test. "Should remove the temp file where
  the write failed" wrote to a path under an existing _file_, which
  `mkdirOwnerSync()` refuses before any temp file exists -- so it asserted the
  cleanup over a run that had nothing to clean up.

- **The mode is preserved and the setuid bits are not.** A `600` config has to
  come back `600`, or writing a setting hands its contents to every user on the
  machine. The setuid, setgid and sticky bits are deliberately not copied, because
  re-creating one on a file this just wrote is a privilege decision a config
  writer has no business making; a file that did not exist gets whatever the umask
  says, which is what every other new file on the system gets.

- **And the owner, under sudo.** `sudo mycli config set` must not leave a
  root-owned config in somebody's home directory, after which they cannot edit
  their own settings without sudo again. So when the process is root the temp file
  is chowned before the rename: to the target's own owner where there is one, and
  to the containing directory's where the file is new. That is `mkdirOwnerSync()`'s
  rule read one level down, which is what makes the directory and the file it holds
  agree.

- **Both are set on the open file, and never on its path (SIG-1414).** They were
  `chmod()` and `chown()` of the temp name after it was closed. Whoever owns the
  directory can replace that name with a symlink in between, and both calls
  follow one, so `sudo mycli config set` in a user's directory could change the
  mode and owner of any file that user named. Reproduced on macOS with the swap
  staged by the test. The writers call `handle.chown()` and `handle.chmod()`, or
  `fchownSync()` and `fchmodSync()`, before the close and the flush, so the call
  reaches the file the exclusive open made whatever is at the name by then. The
  owner goes first, since a `chown` can clear setuid and setgid bits; the mode
  copied here holds neither, so that is a precaution. A refused `chown` or
  `chmod` still fails the save and removes the temp name, as before. `atomic-temp.test.ts`
  records the `chmod` and `chown` calls, by path and by descriptor.

  **What this does not cover.** The `rename()` is by name, so the directory's
  owner can still have something of theirs moved over the config, which is a
  directory they could already write anything in. The owner and mode to keep are
  still **read** by name, in `keepOf()` (the directory they are read in is what
  SIG-1435 below holds the temp file to): a link swapped in just before that read
  gives the new config the owner and permission bits of the file it names, and
  changes nothing about that file. And a config file that is
  already a symlink is followed on purpose, as `realPathOf()` says, so under
  `sudo` the app's text can be written over the file it
  points at, which keeps its own owner and mode.

- **The temp file is given away only in the directory the owner was read from
  (SIG-1435).** Node has no `openat()`, so a directory swapped for a symlink
  between `keepOf()` and the exclusive open had root create the temp file in a
  directory the user named and `fchown()` it to them, and the rename then
  replaced the file of the config's name there. Swapped and swapped back, the
  rename failed and left the user's file behind. Both reproduced on macOS in both
  writers, with the swap staged by the test; a swap after the open gave nothing
  away. Now, as root, `keepOf()` records the directory by device and inode
  before it reads the target's owner, and after the open both writers ask that
  the directory is still that one (`isUnmoved()`, which `mkdirOwnerSync()` asks
  too) and then that the temp name in it is the opened file with no second name.
  It is asked before anything is written, so what is left behind where the path
  no longer leads is empty and root's.

  **A save where the check fails is an error**, `ESTALE`, and not one that keeps
  the file root's: the rename is by path, so going on would have root write into
  wherever the path now leads. It is shaped as a system error so that it prints
  as a report, and so it costs no import. A save as root also fails this way
  where somebody re-links the directory during it for no bad reason.

  **What this does not cover.** This is the save made by path, which is every
  save as root but the one on Linux that SIG-1453 below describes. Somebody who
  swaps before the open, puts the directory back before it is asked about, and
  swaps again before the temp name is asked about gets through, and so does
  somebody who swaps before the directory is read, back for the look at the
  target and away again before the open. The first is three moves in order, between
  system calls. The second is two during the save where the directory swapped to
  has no file of the config's name, since the first swap can then be made at any
  time before, and three where it has one. And the `rename()` looks up its two
  paths one after the other, so a single swap between those lookups moves a temp
  file made in the right directory, and by then the user's, into the other one.
  No check before the call can see it. A directory swapped before the owner is
  read and left there is the one it is read from, and is written into as any
  linked directory is. And a file system that does not keep a directory's or a
  file's inode steady, or gives a new file a link count other than one, would
  fail every save made as root: none is known, and overlayfs and network mounts
  have not been tried as root.

- **On Linux, root holds the directory open for the whole save (SIG-1453).** With
  real root on Ubuntu, a process swapping the config's directory for a link while
  root saved got a file of its own into a directory only root can write 181 times
  in 2,011,070 saves: 178 times the temp file was made there and passed the check
  above, and 3 times it was made in the right directory and the `rename()` moved
  it. Now `holdDirectory()` opens `dirname(real)` once, the owner is read from
  that descriptor, and the target's stat, the temp file, both sides of the rename
  and the unlink are named `/proc/self/fd/<n>/<name>`, which the kernel looks up
  in the open directory whatever its path leads to. Node has no `openat()`, and
  this is as near as it gets without `process.chdir()` or `seteuid()`, which
  change the whole process.

  Every caller of the two writers has it, not only a config save: the
  completion installer, the extension records, the REPL's history and a config
  store of another package.

  Decided with it:

  - **The check of SIG-1435 is kept**, so a save whose directory is elsewhere by
    the time the temp file is open is still an `ESTALE` rather than a success
    at a path that does not hold it. It is now about reporting: a move after the
    check succeeds, into the directory held. A directory swapped and swapped back
    before the check saves, where by path it failed.
  - **`/proc` is asked, not assumed.** `stat()` of the descriptor's name has to
    answer with the device and inode of what was opened, or the save is made by
    path as before. That covers a chroot with no `/proc` and a `/proc` that is
    something else.
  - **A directory that cannot be opened fails the save** rather than falling back,
    since somebody who can take it away for a moment would otherwise choose the
    way the save is made. So root without `CAP_DAC_READ_SEARCH` saving into a
    directory it may write and not read now fails where it succeeded.
  - **An error names the config's own path.** `withOwnPath()` puts it back into
    the message, the stack, `path` and `dest`.
  - **Which way is asked of `process.platform` per call**, as `isBusy()` does, so
    `atomic-owner-swap.test.ts` runs every case both ways on any POSIX machine,
    standing in for `/proc` where there is none. The real one is tested by the
    Linux jobs, and Bun's by a test that runs only there.

  **What stays open.** `realPathOf()` and `mkdirOwnerSync()` run before the open,
  by path. A directory swapped before it is the one held, and its owner is the
  one used, which is the linked directory case. `mkdirOwnerSync()`'s own gaps are
  as SIG-1426 records them. The name of the target in the held directory is still
  whatever whoever can write there put at it, as above. macOS, and Linux with no
  usable `/proc`, save by path, with everything the paragraph above lists.

- **A directory made as root is given away through a descriptor (SIG-1426).**
  `mkdirOwnerSync()` made the tree and then ran `lchown()` on each new level by
  path. `lchown()` refuses to follow a link only at the end of a path, so the
  owner of the existing parent could replace a middle level with a symlink and
  have the level below it, in another tree, handed to them. Reproduced on macOS
  with the swap staged by the test. As root it now makes one level at a time,
  opens each one it made with `O_DIRECTORY | O_NOFOLLOW`, and sets the owner with
  `fchown()`. Node has no `openat()`, so the open can still be led through a
  link, and what it opened is given away only if the directory the walk started
  from and every level between still lead to the same ones by device and inode,
  and if it is owned by root. Once that fails, the rest are still made and stay
  root's. A level `mkdir()` found already there is not this call's to give away,
  so a link or a directory somebody else made is left alone.

  **What this does not cover.** The check is by path too, so somebody who moves
  a directory above away after the `mkdir()` and puts it back before the check,
  between a handful of system calls, can still have a root-owned directory of
  the same name handed to them. What was opened is never compared with what
  `mkdir()` made, since `mkdir()` answers with no inode, so somebody who holds
  the directory a new level is in can rename another root-owned directory of
  theirs to that name before the open and be given it, with no rename back. A
  directory made through a link that replaced a level this call had made stays,
  empty and root's. The first of these holds for a link too: one pointed
  somewhere else before the `mkdir()`, and back again once the open has gone
  through it, reads as unmoved. Closing the first would take `openat()`, which is
  `/proc/self/fd` on Linux only, or `process.chdir()` or `seteuid()`, which
  change the whole process.

- **The inherited owner is the one of where a link leads (SIG-1437).** A link
  that was there when `mkdir()` found it, whether before the call or since the
  walk, is followed, as a linked `~/.config` has to be. The owner and group the
  caller left out came from the walk up, which asks `lstat()` and so passes over
  such a link to the directory the link is in: somebody who planted one into a
  directory they could not write was given what root made there. They are read
  now with `stat()` at each level found already there, so from the nearest
  directory above the new one that this call did not make, links followed: the
  one that what this call made is physically under. A link to the user's own
  folder behaves as it did, and one into a root-owned directory leaves the new
  one root's. An owner the caller named is applied as before, wherever the link leads, and
  nothing at or above the directory the walk found is ever given away.
  `physicalPath()` in `atomic.ts` is not used for this: `stat()` already follows
  the link, and `atomic.ts` imports this module.

- **It flushes the file and not the directory.** Without an `fsync()` the rename
  can be visible after a power loss while the data behind it is not, which is the
  truncated file this exists to prevent arriving by the other road. The
  **directory** is not flushed, which is where `write-file-atomic` -- the package
  npm itself writes with -- draws the same line: what that gives up is durability
  of the rename across a power loss, and what it buys is one fewer disk round trip
  per save on every filesystem. A flush that fails is **swallowed**, because the
  filesystems that refuse one refuse it always -- `EINVAL` and `EPERM` are what a
  network mount or a container layer answers, and failing a save over a durability
  hint the kernel declined is refusing to write a file that would have written.

- **One bracket around everything the temp file exists for.** Whatever fails,
  there is no temp file left behind -- which is the rule `bundleApp()`'s own
  `finally` keeps about a handle it opened, and is why the close is nested inside
  the cleanup rather than beside it. `writeFile` rather than one `write`, because
  a `write` may be short and a config half written into the temp file is the thing
  this is for.

- **A save that fails escapes Node's message, on the error Node threw (SIG-571).**
  `atomic.ts` rethrows what the file system raised -- `EACCES: permission denied,
  open '<path>'` -- and the path is the app's root as it is on disk, so a root
  holding `ESC ] 0 ; T BEL` retitled the terminal of whoever read `config set`'s
  failure. The message is rewritten **on the original error** by `inertError()`
  in `util/escape-controls.ts`, and not on a new error carrying it as `cause`.
  Callers read `code` (`isMissing()`, the store kit, the watcher), and a caller
  that kept the caught error can read `errno`, `syscall`, `path` and `dest`; an
  edit leaves every one of them what Node set, `instanceof` and identity hold, and
  `path` stays the real path because code uses it to find the file again. A
  wrapper would have to copy each property across, would be a different object to
  anything that held the first, and is a change to what every store throws, which
  is the reason this was left open by SIG-551. The cost of editing is two things
  and both are handled: `stack` is built once with the old message in its header,
  so the message is replaced in it, and an error whose
  `message` cannot be written (frozen) is thrown as it was rather than replaced by
  a failure about the escape. Escaping is idempotent -- a backslash is not
  escaped -- so applying it at more than one level changes nothing the first pass
  did.

  The wrap is at **the two exported writers**, around the whole body, and not at
  each of the ten `throw` sites: the failures that reach a user are not all this
  file's -- `mkdirOwnerSync()` raises its own -- and one place cannot miss a site
  added later. `physicalPath()` is the third, being exported and having its own
  raw rethrow; `realPathOf()` is not: its callers are `writeAtomic()`, the watcher
  and the build, which discard it, and the completion installer's uninstall
  (`unlinkSync(realPathOf(...))`), which does not. That is not a config save and
  is left alone here, and the installer wraps its own call: see "The installer
  echoes a path inert" in `packages/sigil/src/completion` (SIG-576). The codes `isMissing()`,
  `endsChain()` and `declinesFlush()` read are untouched, which is what a
  rewrite of the message cannot move. None of the tests provokes a failure by
  permission, which a CI job running as root does not have: a target name that
  leaves the temp name over the limit (`ENAMETOOLONG` on the open), a directory
  where the file should be (`EISDIR` on the rename), and a path under a file
  (`ENOTDIR` from the resolution). `test/config/atomic-escape.test.ts` holds them.

- **It is not published.** No subpath reaches it. SIG-152's YAML store would want
  it, and the rule is to decide against the first caller that does rather than
  against one that does not -- which is the same call the span applier gets.

#### `set()` mutates and `save()` persists, which is forced rather than chosen

- **A synchronous `set()` cannot report an asynchronous write failure, so it does
  not try one.** Every accessor is synchronous and a store's `write()` may not be
  -- a remote store is async by nature -- so one that tried would be the
  silent-loss class every other decision here refuses. That is better anyway: a
  run that sets five keys writes once rather than five times, and the
  temp-plus-rename and the re-read are one operation rather than five.

- **`autoSave` is deliberately out**, because a `set()` that schedules a write is
  a `set()` that cannot say the write failed. The hazard that leaves is named
  rather than guarded -- an app that sets and exits without saving loses the write
  -- and `ConfigLayerInfo.dirty` is what makes it actionable: an app that wants to
  warn, or to ask before discarding, needs to be able to ask. It is also what makes
  the tracking testable without reaching into a private field, which is the
  decider, because a mechanism with no observable is one a test cannot pin.

- **`saveSync()` is beside `save()` rather than instead of it**, for the reason
  `createConfigSync()` is: an exit or signal handler **cannot await**, which is the
  same reason `Terminal.syncRestore()` exists, and "read the config on the way in
  and write it on the way out" is that shape exactly. Two real implementations of
  one loop, because a synchronous entry point that awaited an already-settled
  promise would not be synchronous -- so everything between them is a shared
  method rather than one calling the other.

- **It re-reads before it writes, and what gets applied over the fresh read is
  the _paths_ this process touched.** Which makes the common cross-process case
  work: two invocations setting two _different_ keys both survive, where a blind
  write loses one of them. Paths rather than a before-and-after copy of the layer
  is the cheaper shape _and_ the more honest one -- what a three-way merge needs
  is "what did **this** process change", and a path is that said directly where a
  deep diff is it inferred.

  The residual race is **last-writer-wins on the same key**, documented rather
  than guarded: a lock is the only real fix, nothing has asked for one, and a
  half-guard here would read as safety and not be.

- **The empty string is the whole layer, which is what `apply()` records.**
  Consistent with the rest of the module, where an absent path is already the
  whole merged view -- and it is what makes `apply()` replace rather than merge on
  the write side too, so the other process's keys are not honoured for a layer
  that was replaced wholesale. A reload is the same statement and costs nothing:
  re-applying what was just read diffs to no bytes at all, so the write is
  skipped.

- **Two values are staged and they are two different readings of one result.**
  What is **written** is the freshly read document with this process's own paths
  applied over it, _uncoerced_: a layer holds `false` where the file says `"off"`,
  so coercing what goes back would rewrite a spelling nobody asked to change. What
  is **held** is the coerced copy of it, because a layer's value is always one the
  schema has validated -- and it is built before the write, so that a document the
  schema cannot hold is a refusal rather than a file already on disk.

- **`copyDocument()` is `copyValue()` with a `null` kept, and the write path is
  what it is for.** `copyValue()` drops a `null` because _this module_ reads one as
  a format saying nothing, which is right for a layer; a file that says
  `"theme": null` is a file whose `null` the write was not asked to change, so
  dropping it on the way to the writer would delete the line -- and with it
  whatever comment sits above it. `undefined` is still dropped, and that is not an
  inconsistency: `null` is a value in every text format and `undefined` is a value
  in none.

- **A layer the save re-read may come back holding keys it did not hold before**,
  so `get()` can answer differently after a `save()` than before it. That is the
  file being right about itself, and the alternative -- a view that disagrees with
  the bytes just written -- is the worse of the two surprises.

- **A clean layer is skipped and a named read-only one is refused**, which is the
  split every mutator here already keeps: `save()` with no name over a stack
  holding an `/etc` file is an ordinary thing to ask, and naming that layer is the
  app asking for something it cannot have. The message distinguishes the two
  refusals the types already distinguish -- a store with no writer at all, and a
  layer that is not this app's to write.

- **One method with two signatures rather than two methods**, which is the shape
  `InputRouter.bind()` already takes. A trailing layer name is the idiom every
  mutator here keeps and `save()` has no positional argument for a name to trail,
  so `save({ lossy: true })` has to work or the common escape hatch is spelled
  `save(undefined, { lossy: true })`.

#### The lossless rule, and the one place a message is not translated

- **The thing to guard is not comments, it is loss.** Comments are the visible
  casualty and every other one is silent in exactly the same way -- key order, an
  anchor, an indentation style, CRLF line endings, a missing final newline, an XML
  attribute that was spelled as an attribute. A guard that greps for comments
  protects the one people notice and leaves the rest. So the property is: **a write
  either preserves everything it was not asked to change, or it names what it would
  lose and refuses.**

  That is `clipboardSequence()`'s rule one subsystem along: over the cap it refuses
  by default and truncates only when asked, because sending and hoping is the one
  answer that cannot be observed. A config file quietly stripped of its comments is
  the same failure with a slower fuse -- the user finds out next time they open the
  file.

- **It is a property of the write rather than of the store.** The cheap version is
  a `lossless` flag on each store and it is wrong in the direction that annoys
  people: a reprinting store writing a file that **has no comments in it** loses
  nothing, and refusing that write is a guard firing on correct code. So the
  question is asked of the _document_, which a span store answers for free because
  it already parsed it. Which means the guard is mostly **for the sibling
  packages**: the stores in here never report a loss, so nothing in core ever trips
  it, and the tests for it are written against a store that reprints.

- **Per call and per layer, never one global setting.** A global "allow
  clobbering" is set once in a scaffold and never thought about again, which
  defeats it. Per **layer** is the legitimate case -- this file is generated, so
  clobber it freely -- and per **call** is the escape hatch, which is where
  `truncate` already sits on the clipboard rather than on a config object.

- **The message names both ways out, and its detail is the one thing here that is
  not translated.** `Loss.kind` is an open string the _store_ chose -- `comment`,
  `anchor`, or whatever a format this package has never heard of calls its own
  trivia -- so the phrase is assembled out of words this package did not pick and
  cannot translate. `kind:line` is the `file:line` convention the toolchain's own
  diagnostics already use, it needs no English of its own, and it carries the count
  by being a list, so there is no plural to translate either. Capped at ten, because
  a store reporting five hundred losses would otherwise produce a message nobody
  reads to the end of.

  It is `lossy: true` rather than `{ lossy: true }` in that sentence, because a
  `{...}` in a key is what `should number a slot per interpolation, never name one`
  refuses -- and it is right to: a translator meeting one has no way to tell a
  literal brace from a slot somebody spelled with a name.

- **Format conversion is no longer a thing core can be asked for**, because there
  is one file store and it reads both extensions. What this records is the entry
  that was here: `json()` over a `.jsonc` path used to throw, on the argument that
  such an extension exists to say comments are allowed and the strict store exists
  to say they are not. The asymmetry it rested on -- that the _reverse_ was not
  refused, because `tsconfig.json` is JSONC under a `.json` name -- is what
  eventually overturned the whole distinction. See "One reader for both extensions"
  below. A store that genuinely cannot preserve what it was handed still refuses
  where the layer is built, which is the rule; core just has no such store.

#### One reader for both extensions, and `sigil.json` stays `sigil.json`

This reverses a decision recorded here, at the repository owner's call, and the
reversal is better than what it replaces -- so what the entry below is for is the
argument rather than the history.

- **A `.json` is read as JSONC, and so is a `.jsonc`.** One reader rather than one
  per extension. What this replaced read the `.jsonc` one with comments allowed
  and the `.json` one strictly, on the argument that an extension should mean what
  it says -- and the counterexample was already written into this file one
  paragraph away, as the reason the _reverse_ conversion was not refused:
  **`tsconfig.json` is JSONC under a `.json` name**, and so are VS Code's own
  settings. An extension is a file name rather than a declaration about the bytes,
  and a config file is the file people most want to annotate. So the rule that
  "each extension means what it says" was being applied to a convention the
  ecosystem had already settled the other way.

- **What it gives up is the `Comments are not allowed in {0}, on line {1}`
  message**, which named the line where `JSON.parse`'s `Unexpected token /` does
  not. It bought strictness nobody asked for: this store never _writes_ a comment,
  so reading one strictly could only refuse a file every other tool accepts. An
  app that needs a file to stay strict JSON has something that says so -- its own
  validator, or whatever consumes it -- and that something is not this. Two i18n
  keys went with it, 79 to 77.

- **So `json()` and `jsonc()` collapsed into one `json()`**, because two names for
  one behaviour is the drift this file deletes everywhere else. `json()` is the
  surviving spelling: it is the one that reads naturally over a `config.json`,
  which is the extension an app already has. A breaking change to a published
  export, taken because the package is at `0.0.1` -- the call `heading()` and
  `paths.config()` already got.

- **And the format-conversion refusal went with it.** `json('x.jsonc')` used to
  throw, which was coherent only while the two stores read differently: with one
  reader there is nothing to convert and nothing to refuse. `fileStore()`'s
  `jsonc` parameter, `scanJsonc()`'s and `parseJsonc()`'s `allow`, and
  `EditOptions.allow` all went the same way -- an unused parameter is worse than
  no parameter, and the strict branch they fed had no caller left.

- **Both at once is refused, naming them.** The two-routes-one-name rule said about
  a config file: with both there, picking one picks it by the order an array happens
  to be written in and the other silently does nothing. `sigil.json` is first and
  is what `sigil new` writes, because it is the name an app already had and there is
  nothing left for the other extension to buy.

- **This repository's own is a commented `sigil.json`**, which is what makes the span
  writer dogfood rather than a feature with a test of its own. Four sabotages over the
  reversal, all four caught: refusing a comment again fails **42** tests across
  both packages, reporting the store's format as `json` fails 3, putting `.jsonc`
  back at the head of `CONFIG_FILES` fails 3, and having `sigil new` write a
  `.jsonc` fails 1. So the new behaviour is pinned rather than incidental, which
  for a reversal is the thing worth checking: a decision reversed without a test
  is one the next round reverses back.
  `packages/cli/test/config-write.test.ts` copies it, sets `build.sourcemap`,
  saves, and asserts the result is the original with that one token changed and
  **every other byte identical** -- over the real `CONFIG_SCHEMA` rather than a
  copy of it, so what is asserted is that the writer preserves the file the
  toolchain actually reads. It also asserts the file **has** comments, because a
  commit that took them out would leave every other assertion true and empty.

- **There is deliberately no `saveSigilConfig()`.** The toolchain has no setting
  it persists -- every one of them is a literal somebody edits -- and a function
  with no caller is the dead code this file has an entry about, where the exported
  half outlived the script it told the reader to run. `CONFIG_SCHEMA` is exported
  instead, which is what the acceptance test needs and is API only inside the
  package, since `@ttylabs/cli` publishes a bin and no subpaths. A
  `sigil config set` is where a write would get a caller.

- **`inputs` names both file names in both turbo configs**, because `inputs`
  replaces rather than extends and a build that reads either name and does not
  hash it is the stale-`dist/` hole the `registry/**` incident is written about.

> Moved: _What the sabotage pass found, and the two declared survivors_, _What the first review round found, and two of them wrote invalid output_, _What the first round's own fixes cost, measured_, _What the second review round found, and it was all prose and tests_, _Reading the two rounds' own guards, which nobody had_, _What the third review round found, and the entry above it was wrong_ — see [docs/history/writing-a-config-file-back-without-destroying-it.md](../../../../docs/history/writing-a-config-file-back-without-destroying-it.md).

#### And "both of its callers" was false, which counting settled

Round 3's own fix rewrote `writePath()`'s doc to say that "both of its callers
refuse one before they get here", and there are **six functions** with eight call
sites. Found by reading the claim rather than the code -- the shape this file
records as unestablishable by tracing the route you had in mind, written into the
doc of the function it is about, one commit after a round had corrected the
sentence it replaced.

The claim it was reaching for is true, and it is true for a **different reason per
caller**, which is why the doc enumerates them now: `#assertWritable()` for
`set()`, `delete()` and the four array methods; ancestors the undone write had
just made, for the rollback; `overlay()`'s own walk, for a claimed path; a path
`readPath()` found a value at, for `coerceLayer()`; and a **fresh** document plus
`readSchema()`'s refusal of overlapping setting paths, for `defaultsOf()` and
`envOf()`.

Two things were measured on the way, and the second is why the first is not a
finding. `push('a.b', 1)` over a layer whose `a` is `5` **refuses**, which is
`#assertWritable()` covering the array methods as well. And an **environment**
value at `a.b` over the same layer answers `{ b: 7 }` where a `default` at `a.b`
answers `5` -- which looks like the same defect one door along and is not: both
write into a fresh document, so no `writePath()` ancestor is involved at all, and
what differs is the **merge** putting the env layer over the file and the default
layer under it. A scalar meeting an object is the merge's own rule, the asymmetry
is the precedence chain working, and neither is this branch's: `schema.ts` is
untouched by it.

#### And the applier enforced half of its own one rule

`applyEdits()`'s rule is "ordered and non-overlapping", and it threw for the
first half and **corrupted silently** for the second: an edit whose `end` is
before its `start` leaves the cursor behind where the slice ended, so `[2, 1)`
over `abc` came out `abXbc` -- the text duplicated rather than replaced. Found by
walking the function's degenerate inputs rather than by a round.

A tripwire rather than a reachable defect, exactly as its sibling is: round 1
recorded that no input reaches the overlap throw either, and both are kept on the
same footing -- the day an emitter produces one, it is a bug report in English
rather than a config file with a line written twice. Both directions are
sabotage-checked, and the second is what says the comparison is `<` rather than
`<=`: an **insertion** is `start === end`, which is the shape every new key is
spliced in by, so refusing it fails twenty-seven tests.

Three other things in `spans.ts` were walked and left alone. `lineStartAt()` of a
negative offset answers that offset, which its own doc declares -- "every caller
hands over a span of this text", and a sabotage of the clamp changed no answer.
`lineAt()` past the end answers the last line, and of a negative offset the first.
And an edit whose offsets are `NaN` prepends, which is unreachable for the same
reason the inverted one is and which the guard above does not catch, since every
comparison against `NaN` is false -- written down rather than guarded, because a
second tripwire for a value no emitter can produce is a guard the first one
already stands for. `lineStartAt()` and `lineAt()` are gone since SIG-371, below;
`lineCounter()` keeps the past-the-end answer.

> Moved: _What the fourth review round found, and five of the six were the last two commits' own prose_, _What the fifth round found: the insertion arithmetic nobody had read_, _What the first round of PR review found, and the CI it was reading_, _What the second round of PR review found: the dangling half of the symlink fix_, _What the third round of PR review found: lexical `..` against the kernel's_, _What the fourth round of PR review found: the kept entry's own comment_ — see [docs/history/writing-a-config-file-back-without-destroying-it.md](../../../../docs/history/writing-a-config-file-back-without-destroying-it.md).

#### A line is counted once per file, not once per thing on it

`lineAt()` walked from the start of the text, which is the right cost for one
message that needs a line and was the wrong one for the scanner, which asked it
for **every comment** (SIG-371). N comments were N walks of the file:

| comment lines | bytes  | load before | load after |
| ------------- | ------ | ----------- | ---------- |
| 5,000         | 60 KB  | 1,502 ms    | 30 ms      |
| 10,000        | 120 KB | 5,755 ms    | 13 ms      |
| 20,000        | 240 KB | 23,221 ms   | 16 ms      |
| 40,000        | 480 KB | 92,259 ms   | 23 ms      |

The "before" column is the ticket's, measured through `createConfig()` over a
`json()` layer; "after" is the same script over the built `dist/`, with the first
row paying for the warm-up. `sigil.json`, `commands.json` and every JSONC store
read through this scanner, so it was a denial of service wherever an app reads a
config it did not write. A 400 KB file of `/*` repeated took 118 seconds to say
`Unterminated comment` and takes 15 ms: that is the **same** loop rather than a
second one, because `/*/*/*` is a run of six-byte block comments each closed by
the next opener's star, and each one asked `lineAt()` before the last opener
failed to close.

- **`lineCounter()` is `lineAt()` resumed, and `lineAt()` is gone.** The scanner
  was its only caller -- its comments and its three refusals -- so once all four
  asked the counter, the one-shot walk had nothing left to run for, and a fresh
  counter asked once is the same answer. One rule about what a line is, then --
  every `LINE_END`, a CRLF once -- with nothing beside it to disagree. The
  counter keeps the loop's own cursor rather than the offset last asked, because
  a CRLF steps the cursor one past the `\n`, and an offset behind the last one
  restarts the walk rather than answering wrong. The scanner's questions only ever
  go forward, the refusals included, so all four ask it.

- **The writer had the same shape four more ways, and on a minified file each was
  the whole document.** A single-line file puts every entry on line 1, so a walk
  back to a line's start is a walk to offset 0: `detectStep()` asked
  `ownLineIndent()` of every entry on every save, `diffObject()` asked every
  object's indentation whether or not it gained a key, each container that
  did gain one asked again, and every member a removal took asked whether it
  owned its line. Measured over the built `dist/`, one `set()` and
  `save()`, on a machine with a load average near 80 -- so read the after column
  as a magnitude, which is the point of it:

  | one-line document                 | before    | after  |
  | --------------------------------- | --------- | ------ |
  | 5,000 scalar keys, add one        | 4,553 ms  | 21 ms  |
  | 10,000 scalar keys, add one       | 25,291 ms | 31 ms  |
  | 3,000 one-key objects, add one    | 4,453 ms  | 39 ms  |
  | 10,000 objects, add a key to each | 17,535 ms | 71 ms  |
  | 40,000 one-key objects, add one   | --        | 191 ms |
  | 20,000 scalar keys, keep one      | 19,852 ms | 12 ms  |

  The last row is the PR review's, through `editJsonc()` directly. The same
  `ownLineIndent()` change closed it without anybody aiming at it, which is why
  the table did not have it until the review measured it -- and why it has a
  growth test of its own now rather than riding on the others.

  So `ownLineIndent()` walks back over whitespace and stops at the first thing
  that is not -- the same answer, since `\s` is what `trim()` takes, and the walk
  is the indentation rather than the line. Every other line start the writer
  needs comes from `lineStarts()`, an index of the text built once per edit and
  read by binary search, which agrees with the old `lineStartAt()` walk at every
  offset in the text: both answer just past any `LINE_END` character. That walk
  had no caller left once the index existed, so it went, and `lineIndent()` now
  takes a line's start rather than an offset on it; the test keeps the walk as
  the reference the index is pinned against. A **negative** offset is the one
  place the two differ -- the walk handed it back and the index answers 0 -- and
  no caller passes one. `detectStep()` walks its queue by index rather than by
  `shift()`, which moves every element behind the one it takes, and
  `diffObject()` asks an object's indentation only when it gains a key. Neither of
  those two is pinned by a growth test, and neither needs one: once every line
  start comes from the index they change the constant rather than the shape.

- **Pinned by counting rather than by timing.** `test/config/lines.test.ts`
  counts how often `LINE_END.test` runs at a size and at twice it, which is 2 for
  a linear walk and 4 for a quadratic one, and asserts under 3 -- for the comment
  file, the `/*` file, a minified save, a key added to every object and every key
  but one removed. Counted by
  hand rather than through `vi.spyOn()`, because a spy keeps every call's
  arguments and the quadratic version exhausted the heap before the assertion
  could fail. Every sabotage was run: the comment line back on `lineAt()` fails
  the first two at 3.99, the old `ownLineIndent()` fails the writer's two at 4.1,
  the writer's indentation off the index fails both at 4.09, and a counter that
  forgets the CRLF step fails the any-order test. Exactness is a seeded corpus of
  300 documents mixing all three line endings, comments flush against strings,
  strings holding U+2028 and comment markers, and block comments running over
  lines, with every comment's line compared against a fresh counter asked once
  -- what `lineAt()` was -- and against an oracle that splits on a regex and
  shares no code with either.

- **Swept, and nothing else in config reads a line per item.** The YAML store
  takes lines from `yaml`'s own `LineCounter`, which is a binary search, and only
  for a refusal; its `align()` is a longest common subsequence, already capped by
  `LCS_CELLS`. The XML store counts a line once per residual kind, which is a
  fixed table, and its `contentOf()` skips past each region it blanks. The
  stylesheet parser's `countLines()` is message-only, so it counts once per
  refusal rather than once per token.

#### A file that is not UTF-8 is refused at the read, because the write is lossless only over what was read losslessly

- **`readText()` and `readTextSync()` decode with a fatal `TextDecoder`, and a
  file that is not UTF-8 fails naming itself (SIG-413).** They used to read with
  `readFile(source, 'utf8')`, which is the _lossy_ decoder: every invalid
  sequence became U+FFFD. Every store spliced its edits into that decoded text
  and wrote the whole of it back, so `set()` of one unrelated key rewrote a
  Latin-1 `e9` in a comment as `ef bf bd` -- permanently, in a file the span
  writer exists to leave alone, and in all three stores, because all three read
  through this pair. Measured on `{\n  // caf\xe9 owner\n  "a": 1\n}\n` before
  the fix: the comment came back `63 61 66 ef bf bd`. The span writer's guarantee
  is that it cannot change what it was not asked to change, and it was being
  handed text that was already changed. Now they read the bytes and decode them
  with `TextDecoder('utf-8', { fatal: true, ignoreBOM: true })`.

- **Refused rather than round-tripped, which was the user's call.** The other
  shape was a latin1-preserving decode, or carrying the raw bytes through the
  splice, and both make every store responsible for an encoding it does not
  parse in -- XML's declaration, YAML's spec, and JSON's RFC 8259 all either
  require or default to UTF-8. A config file that is not UTF-8 is rare and is
  better told about once than handled silently forever. `Failed to read <file>:`
  is the prefix an unreadable file already gets, and a refused read is the same
  failure as one in every caller: a load throws, a `save()` throws before it
  writes -- `rewrite()` reads through the same function, so no write path can go
  around it -- and a watcher reload keeps the last good value and reports to
  `onError`, which is the rule a file that will not parse already follows.

- **The message names the offset of the first bad byte, and a UTF-16 byte order
  mark by name.** A `TextDecoder` says the data was invalid and not where, so
  `invalidUtf8At()` scans for it -- only on the failure path, so a valid file
  pays nothing for it. Its ranges are the Unicode well-formed table, which is
  the one the WHATWG decoder implements, and `test/config/utf8.test.ts` holds it
  to the decoder over every two-byte input and twenty thousand seeded longer
  ones. `ff fe` and `fe ff` are never valid UTF-8, so naming them is a better
  message for a file the decoder refuses anyway and never a second rule: that is
  what Windows PowerShell 5's `Out-File` and `>` write, and "offset 0" points at
  a byte nobody can see. UTF-16 used to fail as whatever the parser made of it --
  `Unexpected content outside root element` in XML, and `must hold an object` in
  YAML, which is wrong about the file. UTF-16 **without** a mark is not detected:
  ASCII in UTF-16 is NUL bytes between letters, which is valid UTF-8, so it gets
  past the decoder and fails later. In JSON and XML that is a parse error. In
  YAML it is `must hold an object`, because `yaml` reads the bytes of `a: 1\n`
  as a string with no errors and `rootOf()` refuses a scalar root. Measured: in
  all three stores both the read and a write throw, and the file is never
  written. A guess at UTF-16 without a mark would be a heuristic, not a rule.

- **`ignoreBOM: true`, and it is the half that looks wrong.** The option's name
  reads as "skip the mark" and means the opposite: without it a `TextDecoder`
  _strips_ a leading UTF-8 BOM, where `readFile(source, 'utf8')` kept it as
  U+FEFF -- and every store writes back text made from what it decoded, so a
  mark missing from that text is a mark missing from the file after a save.
  Measured by dropping the option: five tests fail across the three stores, two
  of which were already there.

#### A store escapes the path it quotes, where it builds the message (SIG-551)

- **A config file's path is an app's root as it is on disk, and a control
  character in it reached stderr raw.** `readSigilConfig()` reads an app's
  `sigil.json` through `json()`, and every message a store built named the file by
  `${source}` -- so a root holding `ESC ] 0 ; T BEL` retitled the terminal of
  whoever read `Failed to read <root>/sigil.json: ...`, from `build`, `check`,
  `package` and `reference` alike. The rule is the one the parser already keeps,
  that a value an error echoes is escaped where it is thrown, and the thrower here
  is the store: so `escapeControls()` goes inside the placeholder, where the
  message is built, and every app reading a config file gets it. Nothing wraps it
  in `readSigilConfig()`, which was the other place it could have gone and is
  refused for being a second place for one rule -- an app calling `createConfig()`
  on its own `json(path)` would have been left with the hole.

- **Every message that names the file, which is more than the four the ticket
  listed.** `Failed to read` in `readText()`, `readTextSync()` and `decode()`'s two
  UTF-8 refusals; `must hold an object` and `Cannot write` in `file.ts`;
  `Failed to parse` and the three scanner refusals in `jsonc.ts`, which already
  escaped V8's half and not `what`; and `claim()`, which hands the file to
  `overlay()` as the `where` of `is not an object` and `Unsafe config key`. The
  tripwire `Too many levels of symbolic links` in `atomic.ts` is escaped too, for
  the same reason though nothing reaches it. Two in `config.ts` name a store's
  `source` rather than a file the store read: the read-only `delete()` sentence,
  which names the file a value is set in and the one to set it in, and the
  "source that is not a file path" report. **What the operating system said is
  the other half of `Failed to read`**: Node's `EACCES` and `ENOENT` quote the
  path they failed on, so `(e as Error).message` is escaped as well. A fixture for it
  has to be one Node quotes a path for: `EISDIR` does not, which is why a
  directory proves nothing about that second escape and a path **under a regular
  file** (`ENOTDIR: not a directory, open '<path>'`) is the test.

- **A store outside this package does the same, through the published subpath.**
  `@ttylabs/config-xml` and `@ttylabs/config-yaml` build their own messages and
  import `escapeControls()` from `@ttylabs/sigil/error-handler`, which is where
  it already was for the XML and YAML parser messages -- never a copy. Both carry
  the path as a `what` in their read shape, used by nothing but messages, so it is
  escaped **once where the shape is built** and the twenty-odd messages that use
  it need not each remember; the messages that name `source` directly escape it
  where they throw. The two reads still go through core's `readText()`, which is
  why the UTF-8 and unreadable-file cases need nothing of their own.

- **What is not done.** A write that fails inside `atomic.ts` rethrew Node's own
  error, whose message quotes the path it failed on, unescaped; that is closed
  by "A save that fails escapes Node's message" in the atomic write section above
  (SIG-571). The layer name and the key path were
  left here as the app's own strings, and are closed by the entry below. The text a message quotes **from inside** a
  file -- a YAML tag, an XML element name -- is the file's content rather than its
  path, and is escaped in both stores now (SIG-570): every element and attribute
  name, the declared encoding, the `root` option, a tag, an integer's spelling,
  what it reads back as and a key's kind. Only the XML names can be filled
  **by a file** with a character that `escapeControls()` changes -- U+200C and
  U+200D, and more the parser accepts -- and each of those four refusals is
  tested, as is the `root` option, which the app supplies; the rest are defence
  and recorded as such in `packages/config-xml` and `packages/config-yaml`.

- **Tested at three heights**, since the defect lived at the bottom and was
  reported at the top: `test/config/path-escape.test.ts` for core's store,
  `test/path-escape.test.ts` in each of the two stores, and
  `packages/cli/test/config-escape.test.ts` through `sigil build`, `check`,
  `package` and `reference` over a root with the sequence in its name. Each is skipped on
  Windows, which cannot create the name. Sabotaged by reverting every source
  change and leaving the tests: all four files fail, and the cases in the
  toolchain's file fail for each of the four kinds of failure.

  Four of the escapes have no test that fails without them, because nothing
  reaches the message: the symlink-loop tripwire in `atomic.ts`, the XML store's
  `it has no root element` and its collected-errors `Failed to parse` (the parser
  throws first), and the first line of what the YAML `toJS()` threw.

#### A config message escapes every value it echoes (SIG-558)

- **The key path and the layer name are not the app's own, so they are escaped
  like the file path was.** SIG-551 left `layer.name` raw on the reading that an
  app names its layers, and left the key path alone because nobody had asked about
  it. Both are argv in the shape an app actually has: `config set <path> <value>`
  hands what was typed to `set()`, and a layer named after its file or taken from
  the command line is a string somebody else chose. So `"${path}" in ${layer.name}
  is not a list` printed whatever the user wrote, which is the SIG-412 class
  exactly. **The rule is one sentence: a config error message escapes every value
  it echoes** -- a key path, a prefix of one, a layer name, a setting path, a
  setting's declared type, the kind and detail of a loss, what a store's
  `canRepresent()` answered -- with `escapeControls()` inside the placeholder where
  the message is built, so a `__` key is the same string it was.

- **Every site, in five files.** `config.ts` (the mutators' refusals, the layer
  lookup and the names it lists, `save()`'s, `apply()`'s, the layer declaration
  checks, the unrepresentable value and what the store answered, the read-only
  `delete()` and the losses' `kind` and `detail`), `dotted.ts` (an invalid path,
  which is what the mutators call first), `merge.ts` (`overlay()` and
  `copyValue()` escape the `where` they are handed, so a caller hands over a raw
  name and the escape is one place rather than each caller's), `schema.ts` (six
  `Setting "${path}"` refusals, the type, and `settingLabel()`, the one spelling
  of `setting "${path}"` that six sites used to write) and `represent.ts`
  (`atPath()` and the hole label, built from a value's own keys). Escaping is
  idempotent -- the output holds no character it escapes -- so a message that
  passes through two of these is not doubled, and `claim()` no longer escapes
  `source` itself because `overlay()` does.

- **The stores escape the answer a refusal quotes, where they throw it.** A
  store's `canRepresent()` answer is built from a value's own keys, and `apply()`
  then `save()` reaches the store's `write()` with no early check in front of it,
  so `Cannot write ${source}: ${ok}` escapes `ok` in all three stores -- core's
  `json()`, `@ttylabs/config-xml` and `@ttylabs/config-yaml` -- rather than trusting
  every `look()` in every store to have escaped its labels. `config-yaml`'s
  `write.ts` names the key path in seven refusals (`Cannot write` and `Cannot
  remove` over an alias, an anchor, a merge key and a tag) and escapes it, the
  anchor's path, the tag and the value. Tested by a `message-escape.test.ts` in
  each of the two packages, over an ordinary file name, so they run on Windows.

- **Two escapes are defence rather than a fix, and no test can fail them.** The
  segment in `Invalid config path ... is not a safe key` and the key in
  `Unsafe config key` are only echoed when `isUnsafeKey()` is true, so the value
  is one of three fixed identifiers. They are escaped so that the rule has no
  exception to remember. Likewise `merge.ts` escapes a `where` that is sometimes
  `settingLabel()`'s translated phrase: a catalog whose translation of `setting
  "{0}"` holds a zero-width non-joiner would print `\u{200C}` there, in the one case
  where a setting's `default` or environment value holds a cycle or an unsafe key.
  Accepted rather than split into two code paths.

- **What stays unescaped is not a value.** `Cannot ${what} without a path` is the
  mutator's own name, and the message text that comes back from `checkValue()` in
  `Invalid value for ...` is the parser's and escapes what it echoes where it is
  thrown.

- **Tested by `test/config/message-escape.test.ts`**, in memory with no file
  system name in it, so it runs on every platform: a key path through `set()`,
  `push()`, `unshift()`, `pop()`, `shift()`, `delete()`, `overlay()` and
  `atPath()`; a layer name through a duplicate, an unknown layer and the names
  listed beside it, `apply()`, `save()`, a read-only write and `delete()`, an
  unrepresentable value, a loss, a cycle and an unsafe key; a setting path through
  every `readSchema()` refusal and the value refusals. **Sabotaged site by site**:
  each added `escapeControls(` call was replaced by `String(` in turn and the file
  run, and every one fails a test but the two defence escapes above and SIG-551's
  own `escapeControls(at)` on a non-file source, which this file now pins as well.
  A whole-source revert alone is a weaker check than that, since one test can
  fail for several sites at once.

#### What the write half costs

- **The config module's graph was 32,625 B over seven modules**, against 20,649 B
  over six for the read half -- so the span writer, the atomic write and the
  representability check are about 11.5 kB between them, which is measured
  before the store kit's own 102 B joined the entry and is why the two figures
  do not subtract to each other. The seventh module is the
  `mkdir-owner-sync` chunk the update cache already shares. It still imports no
  parser module at all, which is the property the read half's own test holds and is
  why the ceiling did not move.

- **No new dependency**, which is the hard constraint: the applier is ordered
  splices over a string rather than `magic-string`, and the value grammar is still
  `JSON.parse`'s and `JSON.stringify`'s rather than a second one here.

- **A rename Windows refuses is retried on Windows, for about a second, and that
  was added without being reproduced (SIG-415).** A `rename()` over a file
  another process holds open without `FILE_SHARE_DELETE` -- an antivirus
  scanner, an indexer, some editors -- fails there with `EPERM`, `EBUSY` or
  `EACCES`, and the hold is usually over in milliseconds. `graceful-fs`, which
  npm writes through, retries the same three codes on `win32` (read from its
  `polyfills.js`, 4.2.11) -- **but only when `stat()` then says the destination
  is absent, for up to 60 s**, which is the window where a rename's own target
  momentarily is not there. That is the precedent for the code set and not for
  the scenario above: where the destination exists and is held, it gives up at
  once. Ours retries whether or not the destination exists, because a held
  existing file is the case the ticket names. So
  `renameWithRetry()` and `renameWithRetrySync()` in `atomic.ts` retry them on `win32`
  with a fixed backoff of 10, 20, 40, 80, 160, 320 and 370 ms -- seven retries,
  summing to the 1,000 ms bound -- and every other errno and every other
  platform fail on the first refusal, as before.

  **It was not reproduced on Windows.** The ticket's own scope said to reproduce
  first, and Chris decided to add it on the strength of the known behaviour and
  the precedent instead; nobody has held a destination open on a Windows machine
  and watched this fix it. What the suite pins is the staged shape, in
  `test/config/atomic-busy.test.ts`: a mocked `rename` that answers with the code
  a scripted number of times, with `setTimeout` and `Atomics.wait` stubbed to
  record the delay they were asked for, so no assertion reads a clock. If a real
  Windows run ever shows a different set of codes or a hold that outlasts the
  second, the table and the schedule are the two constants to move.

  Four things are decided, because each looks like something else:

  - **The last attempt's own error is what is thrown**, code and all, so the temp
    file is cleaned up by the same `catch` as before and `inertError()` sees what
    Node said. A bound spent is not a new error.
  - **The sync walk blocks**, with `sleepSync()` -- `Atomics.wait()` on a private
    `SharedArrayBuffer`, no spin and no dependency, and one definition in
    `src/util/sleep-sync.ts` since SIG-741, shared with `renderer/app.ts`'s
    synchronous exit path and the REPL's history lock. It is a module of its own
    rather than a function in `atomic.ts` because the other two cannot import the
    config module, and it cost the config entry a fourteenth module and 90 B. A test
    that stubs `Atomics.wait` still controls it, since that is what the leaf calls.
    `saveSync()` is what an exit handler calls, and it has nowhere to yield to.
  - **All three can be permanent, and are retried anyway.** A read-only or
    ACL-denied destination answers with one of them too -- `EPERM` most likely,
    from libuv's mapping of `ERROR_ACCESS_DENIED`, which was recalled rather
    than checked -- and the code cannot say which, so that save costs the whole
    second before it fails with the same error it always did.
  - **The platform is read per call**, as `which()` and `paths.ts` read it, so
    the Windows half is testable on the machine it is written on.

  The completion installer's `.bashrc` and `.zshrc` writes and every store
  go through `writeAtomic()`, so they have it without a line of their own; this is the only `rename()` into place in `@ttylabs/sigil`. A
  retried save leaves its temp file in the directory for up to the second, which
  the watcher below does not mind: it never reads an event, compares the file's
  bytes, and the target does not change until the rename lands.

  **The retrying rename is published, because a second caller turned up
  (SIG-723).** `sigil package` moves a downloaded and verified runtime into the
  cache with two `renameSync()` calls of its own, and an antivirus scan holding
  the target for a moment failed the install and threw the download away. The
  fix is the same retry rather than a copy of it -- the code set and the schedule
  are one decision, and a second spelling of either is how the two would come to
  disagree -- so `renameWithRetry()` and `renameWithRetrySync()` are exported from
  `@ttylabs/sigil/config` beside `writeAtomic()`, named for what they do rather
  than for where `writeAtomic()` uses them (they were the private `renameInto()`
  and `renameIntoSync()`). Both are published because the
  pair is one decision, as `writeAtomicSync` rides with `writeAtomic`; the async
  one has no caller outside `writeAtomic()` today. Nothing about the schedule, the
  codes or the **not reproduced on Windows** above changed, and it is still true of
  the second caller: the cli's tests stage it with a mocked `renameSync`
  (`runtimes-integrity.test.ts`), which reaches the retry because `vi.mock` of
  `node:fs` covers the built chunk the cli imports it from.

  **The two sync ones take a `check`, run before every attempt (SIG-1545).** The REPL's
  history trim holds a lock that is taken over after three seconds, and has to ask whether
  it is still its own at the last moment before the rename -- which is inside this file,
  and again after each wait, since the retries alone are a second. It throws rather than
  answering a boolean, so the temp file goes by the `catch` that was there, and it is
  called outside the rename's own `try`, so an error of its own with a busy code is not
  retried. The async pair has none, because nothing asks.

### A config watcher that survives our own atomic write

SIG-148 refused watching, and what stood was the _reason_ it refused, because it
is the specification: **our own atomic write breaks a naive watcher.** SIG-153 is
the watcher. `src/config/watch.ts` is the diff, the compare and the two event
sources; the state -- the handler set, the debounce, the reload -- is on
`Config`, because that is where the layers and the merged view it reads live.

- **`fs.watch(file)` is a feature that works until the first save and then stops,
  silently, for the life of the process -- measured before a line was written.**
  Over a real temp-plus-rename on macOS:

  | what was watched             | first rename | second rename |
  | ---------------------------- | ------------ | ------------- |
  | the **file**                 | one event    | **nothing**   |
  | the **directory** holding it | three events | three events  |

  A rename swaps the inode, so a watch registered on the path is watching a file
  nothing will ever write to again -- which is why an editor that saves
  atomically is the known case that breaks `fs.watch`, and `save()` is one. The
  directory entry is what changes and the directory's own inode does not.

  The measurement is **not** in the suite, and that is this repository's own
  standard for a platform claim rather than laziness: it is unportable (inotify
  watches the inode too, so Linux dies for the same reason by a different route),
  and a platform claim in a suite that runs on nine node-and-os combinations is
  the flakiest thing there is. What pins the **design** is the integration test
  that sees a _second_ atomic replace; if `fs.watch` on a file ever survived one,
  it would go on passing and this module would merely be doing unnecessary work.
  The first attempt at asserting it in the suite failed for a third reason worth
  knowing: a watcher written to immediately after it is created misses the event
  on macOS, so the measurement needs a warm-up sleep -- which is the shape the
  whole test file is written to avoid.

- **The event is never read: not `eventType`, not `filename`.** Any event in the
  watched directory means re-read and compare. A basename filter is the obvious
  saving and is refused on an asymmetry rather than a preference: **a filter can
  only ever _lose_ an event, and the one it is most likely to lose is the rename
  this module is named for surviving**, because which name a rename reports is
  precisely the platform-dependent thing. Measured, our own write fires
  `rename config.json.tmp`, `rename config.json` and the directory's own name on
  macOS. What not filtering costs is a wasted read of a small file, which the
  compare absorbs; what filtering wrong costs is the feature silently not
  working. The residual is named rather than guarded: a directory with sustained
  churn means one `readFileSync` per debounce window for as long as the other
  writer runs.

- **Re-targeting down the climb is correctness rather than tidiness, and that is
  the measurement the shape rests on.** `fs.watch` on a missing path throws
  `ENOENT`, measured, and a config file the user has not created is the ordinary
  case on a fresh install -- so the watcher climbs to the deepest existing
  ancestor, which is `mkdirOwnerSync()`'s own idiom for a different reason.
  Watching `a` because `a/b` is missing: creating `a/b` fires on the `a` watcher,
  and then **writing `a/b/config.json` fires nothing at all**, because
  `recursive` is off. So without moving the watch down the file is never seen.
  The same rule covers the other direction, measured too: removing `a/b` fires on
  both watchers, so the climb runs again and the watch goes back up.

- **And an event can be dropped, which makes a stuck climb permanent.** The one
  thing no amount of reading the documentation would have said, and it cost the
  suite three flaky runs before it was measured rather than guessed at -- the
  guesses were a `watchFile` baseline race (**false**, it fires at every gap) and
  an `fs.watch` warm-up window (**false** on an idle machine, 0 of 40 at every
  gap). What is true: a **cold** watcher -- created and then written near
  immediately -- loses its event about **3% of the time under heavy parallel
  filesystem load** and 0 of 30 times idle, where a **warm** one does not (0 of 40
  replacements under the same load).

  In the steady state that costs latency and recovers, because the next write
  fires and the reload reads whatever the file holds by then. During the **climb**
  it is permanent: the one event that would ever move the watch down is the one
  that creates the directory, and the watcher was created microseconds earlier.
  Lose it and every write to the config is invisible for the life of the process,
  which is the silent-death failure mode point 7 is about arriving on a
  filesystem that works.

  So **while the watch is not on the directory it wants, something keeps
  asking**: an unref'd interval that re-targets and tells the listeners when it
  moved. Self-limiting -- it exists only in the degenerate state and is cleared
  the moment the real directory is reached -- and it reuses `interval` rather
  than inventing a number, because it is the same idea as `poll` applied to a
  narrower question. It also makes `MAX_CLIMB` giving up recoverable rather than
  final. What is **not** closed is the cold-start drop in the steady state, which
  is one stat per second per layer forever to guard -- which is `poll`, and `poll`
  is the answer for anybody who cannot accept it. (SIG-1312 closed it for a clean
  layer, with a one-shot re-read after every arming rather than a guard; a layer
  holding an unsaved edit still waits for the next event. It is trailing,
  with a maximum wait of `REARM_MAX_WAIT` so that an app calling it more often
  than every `REARM_SETTLE` cannot postpone the read for ever -- see "A re-read
  has a maximum wait" below. And the stream is per event loop, so it is no answer
  for a watcher in a worker thread.)

- **Polling turned out to be a different shape rather than the same one with a
  flag, and four measurements say so.** `fs.watchFile` polls **a path**, so each
  poll is a fresh `stat()` and it is immune to everything the event source
  handles: a missing file fires **once** and goes quiet, it fires when the file
  appears, it survives a rename-over and a second one, and
  `unwatchFile(path, listener)` removes one listener and leaves the others --
  **Node already refcounts per path**, so there is no map, no climb, no
  re-target and no refcount of its own. Which is why `WatchSource` is "watch this
  **file**" rather than "watch this directory": the directory is `fs.watch`'s
  problem, and hiding both behind one question is what keeps the caller from
  having to know which.

- **A reload is **synchronous**, which is what makes it atomic.** `readSync()`
  rather than `await read()`, so the whole reload happens in one timer callback:
  a second event's reload cannot start inside it, there is no race for a latch to
  fix and no older read that can win. Every store here and in both siblings
  implements both halves. A store that genuinely cannot read synchronously -- a
  remote one -- throws from `readSync()`, which arrives as the retry path and is
  reported; such a store has no file path to watch either, and `apply()` from the
  app's own `await read()` is its way into the diff.

- **The compare is what makes the debounce's value not matter, which is the right
  way round.** 50ms, on the recorded precedent -- `ESCAPE_TIMEOUT` is 50 because
  bytes from a terminal arrive at machine speed and `SEQUENCE_TIMEOUT` is 500
  because a finger does not -- and a timer whose correctness rests on the number
  being right is a timer that is wrong on a slow machine. One logical save is two
  to five events, so a reload per event reads a truncated file and clobbers a good
  config with nothing; the debounce coalesces them and the compare publishes
  nothing for a value already held.

- **A read that fails is retried once rather than reported.** A read that lands
  mid-write is **expected**, so only a failure that persists past another window
  is reported, with the last good value kept -- replacing a working config with a
  parse error because the editor had not finished writing is the worst available
  outcome. One retry rather than a count, because the number that matters is the
  debounce: the window has already waited for the write to settle, so a read that
  fails twice with no event between is a file that is actually broken, and a third
  attempt would be a second number to justify. A new event resets it, which falls
  out of rescheduling from scratch.

  The error passed on is **the store's own**, unwrapped: it is already translated
  and already names the file, where a sentence of ours would be a second one about
  one failure and would name the layer instead -- which is what the app called it
  rather than what the user can open. So this feature added **no i18n key**.

- **`touched` is cleared on every successful read, whether or not anything is
  published**, because a successful read means the layer **is** what the file
  says, which is exactly what `dirty` reports. The compare decides whether to
  _publish_, which is a different question. That is also the
  reload-overwrites-an-unsaved-`set()` rule said where it takes effect: **a reload
  is a reload**, an unsaved `delete()` is restored by one, and two rules there
  would mean a reloaded layer is neither what the file says nor what you set.

- **A diff rather than the fact of a change, which is the half that makes this
  worth having.** `config.get(change.path)` always equals `change.value`, and a
  change in a lower-precedence layer that a higher one **shadows publishes
  nothing** -- the one thing a per-file watcher can never tell you. Walked to the
  finest granularity: two plain objects recurse and anything else is one change
  at the path it sits at, so an array is a leaf, which is what an app watching
  `exclude` wants.

- **A key no dotted path can name is reported at its parent**, which is what makes
  `get(change.path) === change.value` an invariant rather than a hope. A config
  file may hold `{"server.port": 8080}`, which is a key _named_ `server.port`
  rather than a nested one and which `get()` does not find -- already this
  module's documented state. Reporting a change at that key would hand the app a
  path that reads as a nested one, so the whole object is one change at the
  object's own path and the walk stops: coarser, unambiguous, and
  non-overlapping. The rule fires on a dotted key that **moved** rather than on
  one that is merely there, or every config with a flat dotted key in it would
  report every change at the root.

- **A path handler reads its own path out of both views rather than matching a
  change by prefix.** The prefix reading over-fires: `{a: 1}` becoming
  `{a: {b: 2}}` is one change at `a`, and a handler watching `a.c` is
  prefix-related to it while `a.c` is `undefined` on both sides. One `readPath`
  on each side costs less than the prefix arithmetic and makes the rule exact --
  _a path handler fires when the merged value at its path moved, and is handed
  that value and the one before it._

- **`apply()` publishes and `set()` does not**, which is the one asymmetry here
  worth stating rather than smoothing over. `apply()` is a **reload** -- it
  replaces a layer with what some source now says, which is what `watch()` is
  about, and for a layer with no watchable source it is the **only** way into the
  diff at all. `set()` is the app composing a value it will later save, so
  publishing it would be telling the app what it just said; it would also make a
  handler that sets loop, with nothing but the value compare to stop it.

- **`onError` has no default that can be right, so the floor is the debug log and
  an app that watches config should pass one.** `console.error` from a library
  corrupts a full-screen app's screen and throwing from a timer callback is an
  uncaught exception. Two kinds through one channel, because an app's answer to
  both is the same -- write it down somewhere a human will see it -- and two
  options would be two things to pass.

- **`onError`, `source` and `poll` are refused where they are written; `debounce`
  and `interval` fall back.** The asymmetry has a reason rather than being an
  oversight: a **delay** that is not a finite number at or above zero falls back,
  which is the rule every timer option in this library keeps, while a
  **function** has nothing to fall back to that is not a different answer -- a
  `source` that is not one would silently get the built-in watcher, so an app
  that handed over its own file watcher would be watching with ours and never
  know. And `poll` is neither: a truthy non-boolean read as `true`, or a
  non-`true` value read as `false`, is the works-in-dev-dead-in-Docker failure the
  option exists to prevent, chosen by a typo.

- **`interval` has a floor and `debounce` does not.** `debounce: 0` means "do not
  wait", which fires once; an **interval repeats forever**, so zero is not a rate
  but a spin -- `setInterval(fn, 0)` is clamped by node to 1ms, measured, so
  `interval: 0` over a missing directory put a `statSync` of the ancestor chain
  through a thousand times a second for the life of the process. Clamped to 10ms
  rather than fallen back to the default, because somebody who wrote `0` meant
  "as fast as you can".

- **What it costs is 5,439 B on the config entry's graph and nothing anywhere
  else.** 38,064 B over seven modules against 32,625 B over the same seven -- no
  new module, because the entry already reached `debug` through `i18n` and
  `atomic.ts`, which the watcher imports for `realPathOf()`, was already there
  for the write half. The root entry was **7,518 B** and `components.mjs`
  240,792 B over 27, both unchanged by this -- all three measured the same way,
  which is the only comparison that means anything. It read 4,406 B before
  the first review round's fixes and 5,064 B before the second's, which is why
  the instruction is to measure it again rather than to carry the number.

#### A watcher added or closed in the same event loop drops an event in flight (SIG-1312)

SIG-1306 measured about 35,000 probes on the macOS runner with no loss, and every
one of them kept its watchers fixed. SIG-1307's reviewer saw one of several cold
watchers hear nothing for 600 ms and suspected libuv. This is the measurement of
that suspicion, and **it is real, on macOS, and it is a loss and not a delay.**

- **The mechanism is libuv's, read rather than inferred.** On macOS every
  `fs.watch` in an **event loop** is served by one FSEvents stream, and
  `src/unix/fsevents.c` destroys and recreates it whenever a watcher is added or
  closed. `uv__fsevents_init()` appends the handle and sets
  `fsevent_need_reschedule` (L838), `uv__fsevents_close()` removes it and sets the
  same flag (L878), and the CF thread's `uv__fsevents_reschedule()` then calls
  `uv__fsevents_destroy_stream()` (L428: `FSEventStreamStop` L389,
  `FSEventStreamInvalidate` L392) and builds a new stream over every remaining
  handle's path (L468). The new one is created with `kFSEventStreamEventIdSinceNow`
  (L366), and the comment above it (L357-361) says in so many words that the last
  seen event id is **deliberately not remembered**, so nothing is replayed: an
  event the old stream had not yet handed over, and a write that lands between
  the old stream and the new one, are gone for **every** handle -- not only the
  one that was added. The flag is what makes a burst of adds one restart rather
  than one each (L416-424). `fsevents.c` is **byte-identical** at libuv 1.50.0
  (node 24.0), 1.51.0 (node 22.19 and 22.22) and 1.52.1 (node 24.18 and 26.15),
  all 906 lines, and `latency` is 0.05 with `NoDefer | FileEvents` (L340, L354).
  The stream is per `uv_loop_t` (`handle->loop->cf_state`), so a worker thread has
  its own and is not deafened by the main thread's watchers.

- **Measured with a bare `fs.watch` and no sigil code**, macOS 27.2.0, node
  26.15.1 (libuv 1.52.1), load average 7 to 37 while the add and close runs went
  (`uptime`; another builder's work was on the machine). Watcher A on directory X;
  a unique file written in X; watcher B added on, or closed on, directory Y
  `off` ms after the write (negative: before it); 40 trials per cell, 800 ms to
  hear it and the same watcher listened for 1.5 s more:

  | `off` (ms)   | -200 | -20 | -10 | -5  | -2  | 0   | 2   | 5   | 10  | 20  | 50  | 200 |
  | ------------ | ---- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | B **added**  | 0    | 0   | 0   | 1   | 0   | 6   | 2   | 1   | 6   | 0   | 0   | 0   |
  | B **closed** | 0    | 0   | 0   | 0   | 0   | 1   | 0   | 0   | 11  | 0   | 0   | 0   |

  Events A never heard, of 40. **16 of 240 within -5..10 ms for an add, 12 of 240
  for a close, and 0 of 480 outside it**, with 0 of 390 for a run that changed
  nothing and 0 of 400 for a single cold watcher written to 0 to 40 ms after it
  opened -- so a stream's first start loses nothing and a _restart_ does. **Every
  miss was a loss: none arrived in the 1.5 s after.** The window is the time an
  event is in flight, which is why it ends where it does: the median latency of
  an event is 11 to 12 ms, and a restart before then discards it. Node 24.18.0
  (the same libuv) agrees: of 40, an add lost 1 at 0 ms and 2 at 10 ms, a close
  lost 8 at 10 ms, nothing elsewhere.

- **What it costs this module, measured on the real watcher.** Two layers in two
  directories, `config.watch()` arming the first and then the second -- which is
  the restart -- and an atomic replace of the first layer's file written the
  moment `watch()` returned: **19 of 300 lost** (6%), and 1 of 140 at 1 ms, none
  of 140 at 2 or 4. A lost edit stays lost until the next write, which is the
  cold-start loss `watch-real.test.ts`'s `changed()` re-applies around, for
  one of its causes. It is closed for a clean layer now, which is why
  `watch-real.test.ts` has a `warm()`: a first write inside the re-read's wait is
  published by the re-read whether or not any event arrived, and four of its tests
  would have passed with a watcher that hears nothing, the symlink one included.

- **The fix is a re-read, from the source and not from `Config`.** `fsSource()`
  sets one unref'd, trailing timer (`REARM_SETTLE`, 100 ms) at every `fs.watch`
  it opens and every one it closes -- asked there, and not at "the watch moved",
  because a close followed by a failed open, and two restarts that end where they
  began, are restarts too (review round 1 found both) -- and when it fires every
  directory's listeners are told, so `Config` re-reads each layer through its own
  debounce and publishes what moved. After the same loop: **0 of 300**, the
  slowest event heard at 163 ms. The file is read _after_ the new stream is up,
  so what the old one dropped is in it; the compare makes the read free where
  nothing was dropped. It is the re-read the design already had a place for and
  **not a poll**: set by a change, cleared by firing and by the last listener
  going, and a steady watch holds no timer.

  **The re-read says nothing was seen, and a layer with an unsaved edit does not
  take it** (review round 1). `WatchSource`'s `onEvent` takes an optional
  `recheck`, and the source passes `true`. It is typed `unknown` and only exactly
  `true` counts, so a custom source written against the old `() => void` that
  hands `onEvent` straight to `fs.watch` or an emitter's `change` listener still
  compiles and still means "re-read": a `boolean` parameter refused those under
  `strictFunctionTypes` with TS2345, a type break the runtime did not need (found
  in review, and pinned by `watch-source-types.test.ts`). A reload is a reload -- an event
  overwrites an unsaved `set()` and says so -- but a re-read with no event is
  not one: without the flag `config.set('a', 2)` followed by `config.watch(h)`
  put `a` back to the file's value 150 ms later with no write by anybody,
  reproduced by the reviewer on `set`, on `watch()` and on a re-target. `touched`
  is asked at the read and not at the request, so an edit made while the
  debounce waited is kept too; a read that fails is neither retried nor
  reported, since nothing is known to have moved; and a re-read never replaces
  an event's own timer already waiting. What it costs: a dropped event for a
  layer that holds an unsaved edit waits for the next event, which is the same
  loss on the layer whose edit would have been overwritten anyway. A file edited
  between `createConfig()` and `watch()` is now published 150 ms after
  `watch()` rather than at the next event, which is the better answer and is
  recorded because it is new.

  Not in `Config`, for two reasons: only a real `fs.watch` loses an event, so a
  re-read after every arm would add one to every injected source and every poll
  for nothing; and a retarget inside the source is invisible to `Config`, which
  sees `source()` called once. Not `debounce`, because that is the caller's
  number and may be zero, and a read at zero is a read before the stream is back.
  Not gated on `darwin`, for the reason the Linux and Windows paragraph below
  gives.

- **What it does not fix is a watcher this source did not add.** Another
  `fs.watch` in the app, or another `Config`, starting or closing within about
  -5 to 10 ms of a config write restarts the stream under this one and it is
  outside anything sigil can see: there is no module-level registry of watchers,
  deliberately, and a poll to catch it is what `poll: true` is. An app that
  cannot accept a few-in-a-thousand lost edit while it churns its own watchers
  passes `poll: true`. And `REARM_SETTLE` is set from measurements of the CF
  thread's restart time, taken on Chris's Mac and on the macOS CI runner (the next
  entry), at about ten times the last write lost after a restart there -- 100 ms
  over about 10 ms, and that figure is a lower bound on how long the stream is deaf
  rather than the restart's length -- and is not itself one: a restart slower than it and the debounce together reopens the loss
  with nothing to say so, and nothing here can say so (the entry after that).

- **`REARM_SETTLE` holds on the macOS runner, at a load of four to eight per CPU
  (SIG-1318).** One throwaway CI run (run 50530475817 on PR #1281, the probe a
  test file in the ordinary suite and reverted in the next commit, no workflow
  edit; `darwin` only, and a probe that logged and could not fail) on the
  self-hosted runners `yojimbo` and `yojimbo-2`, two of the three runners on the
  one Mac mini, and each job's probe reported `cpus=10`, so both jobs' load is
  divided by ten. The one-minute load average the probe
  saw was **41.6 and 50.3 at the start of the two jobs and 54.9 and 76.1 at the
  end**, which is 4.2 to 7.6 per CPU -- the suite's other jobs and other pull
  requests' were running beside it, which is the load a config test meets there. Two of the three macOS jobs ran:
  node 26.15.0 (job 155918352497, `yojimbo`) and node 22.24.0 (job 155918352513,
  `yojimbo-2`). The third, node 24, sat queued behind other pull requests' jobs
  for about fifty minutes and was abandoned; node 24.18 and 26.15 are both libuv
  1.52.1 and `fsevents.c` is byte-identical across every libuv above, but node
  22.24.0's own libuv version was not checked.
  Each job, per mode, 60 trials: watcher A on directory X, watcher B added on
  (or closed on) directory Y, then a file written into X every 2 ms for 350 ms
  starting at the call, and the writes A never heard counted 200 ms after. **The
  last write lost after the call was at most 9 ms later on an add (node 26; 4 ms
  on node 22; p90 1 ms), and on a close it was under half a millisecond in every
  trial** (the figures are printed to the whole millisecond, so `0` is below
  0.5). Those are maxima, so they hold for every one of the 240 trials: by the
  last write lost, the stream was deaf for **about ten milliseconds or less** where
  the setting is a hundred. One figure reads otherwise: the first write heard _after_ the last lost one is an upper
  bound on the deaf period (it is wherever the probe happened to write next), and
  its maximum was **120 ms** in node 26's add run, against at most 16 ms in the
  other three runs. The run's last-lost-write maximum is 9 ms, so a trial with 120
  there had no write observed in between -- most likely the call itself and its
  first write taking that long under the load, since the probe's clock starts
  before `fs.watch()` -- but the logged figures are quantiles and not trials, and
  **the data cannot separate that from a stream that was down for 120 ms.** How
  many trials it was cannot be read off them either: at least one, and at most six
  of that run's 60, since its p90 was 5 ms and so no more than a tenth were above
  that -- the per-trial values were not logged (with 60 trials the p99 is the
  maximum, so it adds nothing). It is a bracket by write times in any case: a
  restart shorter than the gap between two writes is seen as the gap.

  What carries the decision to keep 100 is the real watcher, as the 300-trial loop
  above does it (two layers, an atomic replace the moment `watch()` returned):
  **0 lost of 120**, event latency p50 57 and 58 ms, and the maximum of each job
  153 and 154 ms -- the re-read's 100 ms plus the 50 ms debounce, which is what a
  repaired loss looks like. Latency p90 was 151 to 153 ms, so between 6 and 29
  trials a job were ones the re-read answered and the rest heard the event
  themselves: the sample that tested `REARM_SETTLE` is the 12 to 58 trials of the
  slow kind, not 120. So `REARM_SETTLE` stays **100**, with the last write lost a
  tenth of it (a lower bound on the deaf period, not its length) and no loss at a
  load the local measurement never reached, and the unresolved 120 ms trials are
  recorded rather than explained away. The probe is not
  kept: it took about 140 s and is a claim about the platform, which the suite
  does not make.

- **A restart that outlasts the settle cannot be detected, and is left to be
  undetected (SIG-1318).** The loss is an event that **never arrives**, so there
  is nothing to notice: what the source holds is a timer firing at
  `REARM_SETTLE` and a re-read that compared equal, which is exactly what
  "nothing happened" looks like too. What could tell them apart is more observation after the settle: another read
  later, which is a poll under another name -- the thing this source is the
  alternative to and `poll: true` is for -- or a canary file written into the
  watched directory to see whether its event arrives, which puts a file in the
  user's config directory and adds a timing dependency of its own, and is refused.
  The one cheap signal there is, that a re-read **found** a change no event had
  announced, is a repaired loss and not a lost one, and it is ambiguous besides:
  a file edited between `createConfig()` and `watch()` looks the same. So no
  detector and no log line, and the limit is the one the entry above states: a
  restart slower than the settle is silent. A retry loop is refused for the same
  reason it is everywhere here. If the runner ever shows a lost edit after a
  watcher was added, `REARM_SETTLE` is the number to question, and the probe is
  rewritten from the description above.

- **Linux and Windows lose nothing, as the source says they would.** One
  throwaway CI run (run 50526091747 on PR #1277, since reverted; a probe script
  and a workflow of its own, with the `test` and `leaks` jobs switched off) ran
  the same bare probe on GitHub's hosted images, node 24.24.0 (libuv 1.52.1),
  30 trials per offset at -200, -20, -5, 0, 5, 10, 20 and 50 ms, in the four
  modes: **0 of 240 missed in each of control, add, close and cold on both
  platforms, and none arrived late either**. Ubuntu (job 155901947946, kernel
  7.0.0-1024-azure) heard every event in under 4 ms; Windows (job 155901947681,
  10.0.26100) in a median of 1 ms, 64 ms at the worst. Linux gives each
  `fs.watch` its own `inotify` watch and Windows its own
  `ReadDirectoryChangesW`, so neither has a shared stream to restart -- it is
  libuv's macOS file alone. So the re-read is a read for nothing there, a
  `readFileSync` and a compare per arm, and it is left ungated for that price:
  a platform check would be a second mechanism, and a source that behaved
  differently by platform is how the suite comes to pass on the one it was
  written on.

- **The tests.** `the re-read after the source changed what it watches` in
  `watch-fs.test.ts` is deterministic (a wrapped `node:fs`, fake timers) and
  sabotaged: no re-read on a close, none on the error path, none cleared with
  the last listener, a timer the process has to wait for, one that is not
  trailing, a settle of zero and a call without `true`. The `Config` side is
  `a re-read the source asked for with nothing seen` in `watch.test.ts`,
  sabotaged at the dirty guard, the downgrade guard and the silent failure. The
  300-trial loops above are **not** in the suite: it is a claim about the platform, and a platform
  claim in a suite that runs on nine node-and-os combinations is the flakiest
  thing there is.

#### An app tells `Config` it changed a watch: `config.recheck()` (SIG-1320)

The last paragraph of the section above says what the re-read cannot reach: a
watcher the app opens or closes itself. `recheck()` is the answer for the ones
the app can name, and it is deliberately the smallest thing that is one.

- **It is `Config.recheck(): void`, and the source does the work.** The settle
  timer is the source's -- `rearmed()` in `fsSource()`, trailing, unref'd, one for
  every directory -- so a second timer in `Config` would be a second mechanism
  with its own idea of when "settled" is, and the two would double-read. So
  `WatchSource` gained an **optional** `recheck?: () => void` property
  (`WatchSource` is the call signature intersected with it, so a bare function is
  still one), `Config` keeps the source it built in `#source` from `#start()` to
  `#stop()`, and `recheck()` is `this.#source?.recheck?.()`. The source's is
  `rearmed()` behind a `dirs.size > 0` check: the last disposer clears the timer,
  and one set after it would fire over nobody.
- **Everything else is what the source's own restarts already do, because it is
  the same call.** One trailing re-read, so calls close together and one close to
  the source's own are one read; listeners told `onEvent(true)`, so a layer with
  an unsaved edit keeps it; `Config` yields to an event's timer already waiting
  and says nothing of a read that fails. Those guards have their own tests above;
  the ones here pin that a `recheck()` reaches them rather than going round them.
- **Where it does nothing, on purpose.** Before the first `watch()` and after the
  last disposer (there is no source; the first `watch()` re-reads on its own);
  under `poll: true` (the poll source has no `recheck`, because a `stat` on a
  timer loses nothing to a restart); and over a custom `source` that does not
  carry one (the app wrote it and knows what it can drop). The last is a decision
  and not an oversight: a fallback in `Config` that scheduled the read itself
  would be the second mechanism, over a source whose notion of settling is its
  own. A `recheck()` that **throws** goes to `onError`, as a source that refuses to
  start does: a method called from an app's own watcher setup should not be what
  kills it.
- **Not gated on `darwin`**, for the reason the Linux and Windows paragraph gives
  the re-read: a platform check is a second mechanism, and the cost elsewhere is
  one `readFileSync` and a compare.
- **Named after the flag, not after a verb of the app's.** `onEvent(recheck)` is
  already what the source says when it asks for a re-read with nothing seen, and
  this is the same ask from the other side. An alternative that was weighed is a
  method on the `watch()` disposer; refused, because a disposer says nothing
  about what the app did and a config can have many.
- **Sigil's own other `fs.watch` users: there are none.** Searched every
  `packages/*/src`, `examples/*/src` and `demos/` for `fs.watch`, `watchFile`, the
  `node:fs/promises` iterator and `chokidar` -- the file picker, the extensions
  installer, `sigil build` and the log browser read a directory when asked and
  never watch one. The only call in the tree is `config/watch.ts`'s own, which
  already re-reads after what it opens and closes. So nothing in the framework
  calls `recheck()`, and the one that would is an app that opens a watcher
  beside a watching `Config`. Another `Config` is such a watcher too: each builds
  its own source, so `b.watch()` restarts the stream under `a`, and `a.recheck()`
  after it is the published answer. Recorded so the next search starts from the answer;
  a new `fs.watch` user in the same loop as a watching `Config` should call it.
- **The limit, as the ticket asked it stated.** It narrows the window for
  watchers the app tells it about and does nothing for ones it does not. It is
  also only as good as the settle: an event lost to a restart slower than
  `REARM_SETTLE` and the debounce together is still lost, and a loss on a layer
  holding an unsaved edit still waits for the next event.
- **The tests.** `config.recheck()` in `watch.test.ts` (through a fake source:
  asks once per call, publishes through the debounce, keeps an unsaved set, does
  not replace an event's timer, nothing before or after the watch, a source
  without it, a throwing one) and `the re-read after the source changed what it
  watches` in `watch-fs.test.ts` (every directory told once with `true`,
  trailing, one timer shared with the source's own, no timer while nothing is
  watched, no `recheck` on the poll source, and a real `Config` over the default
  source). Each was sabotaged: no ask, `#source` never set or never cleared, no
  `catch`, an unguarded optional call, no `dirs.size` check, an untrailing timer,
  a call without `true`, the downgrade guard removed, and the property not
  attached.

#### A re-read has a maximum wait (SIG-1327)

`rearmed()` was a trailing debounce with nothing to end it: every call cleared the
timer and set a fresh `REARM_SETTLE`. The source's own restarts are bounded by how
many watches it opens, but `config.recheck()` is an app's, and an app that calls it
every few tens of milliseconds -- a file-tree pane opening and closing watchers as
the user scrolls -- never let the timer fire, so a change libuv's stream restart
dropped stayed lost for as long as the churn lasted. SIG-1320 documented the limit
and did not cap it, because a cap also changes SIG-1312's own restarts; this is
the cap.

- **`REARM_MAX_WAIT = REARM_SETTLE * 5`, 500 ms, counted from the first call of a
  burst.** The ticket's range was five to ten settles. The low end is chosen
  because the cap exists for the worst case and not the ordinary one: a `watch()`
  arming a handful of layers, or a pane opening a few watchers, finishes in well
  under 100 ms of each other and is still one read, and a burst that lasts longer
  than half a second is one the app is churning, where a read every half second
  costs a `readFileSync` and a compare per layer and a loss waits at most the cap
  plus the debounce. Ten settles, a full second, is the same mechanism with a
  longer worst case for nothing it buys. It is a number and not an option: the
  settle is measured (SIG-1318) and the cap is a multiple of it, so one knob would
  be two measured things pretending to be independent. Overrule it by changing the
  multiple.
- **Still one one-shot timer.** The burst's start is a `performance.now()` taken
  when a call finds no timer pending, and a later call sets the timer to
  `min(REARM_SETTLE, what is left of the cap)`. Nothing runs while the watch is
  steady, there is still exactly one timer to clear, and the last listener going
  clears it as before -- the next burst then starts from nothing, not from a
  spent cap. `performance.now()` and not `Date.now()` because the cap is a
  duration: a wall clock that steps back an hour would push it back an hour.
- **A call past the cap leaves the timer alone.** The pending timer is never set
  past the cap, so one that is due is already due, and moving it would be the
  postponement again. The first call after it fires starts a new burst with a
  new cap and a settle, so a long churn reads every `REARM_MAX_WAIT` and not
  once per call.
- **A read the cap brought forward owes one more, a settle after the latest call.**
  A read at the cap can land while the stream is still restarting from a call a
  few milliseconds earlier, and where that call was the last of the churn nothing
  would start another burst -- so an edit that restart dropped stayed lost until the
  next real event, which is the loss the settle exists to close (found in review:
  a call every 60 ms with the last at 480 was read at 500, 20 ms into its restart,
  and never again). So the source keeps the time of the latest call, the ones the
  cap left alone included, and when the timer fires with that call less than a
  settle before the time it was **due**, it reads and then sets one more timer for
  a settle after that call, as a new burst. Compared with when the timer was due
  and not with the clock, so a read the cap did not bring forward -- due exactly a
  settle after the latest call -- owes nothing however early or late the timer
  ran, and an ordinary burst is still one read. Still one timer, and a churn that
  keeps going still reads every `REARM_MAX_WAIT`.
- **What it does not fix.** The cap narrows the worst case from "never" to
  `REARM_MAX_WAIT`; it does not make a read in the middle of a restart see what
  that restart dropped.
- **The tests.** In `watch-fs.test.ts` beside the coalescing tests, which are
  unchanged: `should read within the cap while recheck() keeps arriving, once per
  burst` (a call every 50 ms for two seconds, the first read no later than the cap
  and a handful of reads, not forty), `should not push the pending read back once
  the cap is reached`, `should follow a read the cap brought forward with one a
  settle after the last call`, `should start a new burst, and a new cap, with the
  call after the read` and `should clear the cap with the last listener, so the
  next burst starts fresh`. Sabotaged: no cap (the first two fail), no `min`
  against the cap (the pending-read one), the burst start never reset (the new
  burst one), the last listener not clearing the timer (the last-listener one and
  the older one beside it), a pure leading wait (six, the coalescing tests among
  them), and the owed read both ways: never owed fails the follow-up test alone,
  and owed after every read (`>=` for `>`) fails it and six of the coalescing
  and arming tests.

#### How it is tested without a flaky suite

- **The source is injectable, so everything but the filesystem is tested with no
  sleeps.** The debounce, the compare, the retry, the diff, the dispatch, the
  latch, the handler sets and every refusal run against a function that fires on
  demand, with vitest's fake timers for the debounce -- which is the repository's
  own idiom rather than a new seam. That is `watch.test.ts` (73 tests as of
  SIG-1319, under a tenth of a second in a one-file run: 71 to 86 ms, re-measured
  for SIG-1318).
  Its `fakeSource()` calls `onEvent()` for an event and `onEvent(true)` for a
  re-read, and `fireRaw()` passes anything else, as a source handing `onEvent`
  straight to `fs.watch` does; `watch-source-types.test.ts` is the compiler's
  half, which compiles that pass-through. SIG-1319 first pinned the opposite, an
  `@ts-expect-error` on it, and #1277's review reversed that: the parameter is
  `unknown`, so a source written against the old `() => void` still compiles.
- **The fs source's climb, refcount and re-target run against a wrapped
  `node:fs`**, which is `atomic-temp.test.ts`'s and `shake-walk.test.ts`'s own
  technique and for their reason: which directory the source ended up watching is
  visible nowhere outside, and the alternative is a seam whose only reader would
  be that file. That is `watch-fs.test.ts` (48 tests as of SIG-1319), likewise.
- **The integration tests in `watch-real.test.ts` await real events, sequenced rather than slept.** A
  negative is asserted by waiting for a **later** event and then counting, never
  by waiting a fixed time and hoping -- so "our own `save()` published nothing" is
  established by an external write afterwards whose own publish arrives, by which
  time the save's event has certainly been handled. Seven of
  them as of SIG-1319, about 2.3 s in a one-file run (about 800 ms when
  the first was written), against under a tenth of a second each, in the same kind of run,
  for the files above them and `watch-debug.test.ts` (57 to 86 ms, re-measured
  for SIG-1318), which is what says the injectable source is worth having. A
  count here is anchored to the change that took it and is no claim
  about the tree today: re-derive it with `pnpm vitest run <file>` rather than
  trusting it.
- **And the first change in each of them is re-applied until it lands**, which is
  not a sleep dressed up: every one writes microseconds after `watch()`, so every
  one is in the cold-start window by construction. Re-applying is safe because the
  content is identical, so the compare means at most one publish however many
  writes it took and an assertion on the exact change set stays exact.
- **`watch-debug.test.ts` sets `DEBUG` before the import**, which is the only way
  to observe the floor: `debug()` reads the variable once at its own load, from a
  `const` nothing can reach afterwards. Which makes the log exactly the kind of
  thing a test asserts with `not.toThrow()` and thereby says nothing about -- two
  tests named for it would have passed with the logging deleted.

> Moved: _What the sabotage pass found, and the two it declared_, _What review round 1 found, and it could run nothing at all_, _What review round 2 found, and the save it could silently undo_ — see [docs/history/a-config-watcher-that-survives-our-own-atomic-write.md](../../../../docs/history/a-config-watcher-that-survives-our-own-atomic-write.md).

### A config watcher on a machine that is not delivering events (SIG-1302)

**The watcher was not the thing missing the replace: `fs.watch` itself delivered the
event late, or not at all, and the watcher publishes about 50 ms after every event
it is given.** `demos/config/04-watch.js` and `watch-real.test.ts` failed on most macOS
CI jobs from 2026-12-18, `main` included, on a **later** atomic replace as a rule,
with the earlier ones published correctly. The ticket named two causes -- a race
in the re-arm, or load -- and the first is not available to this source: there is
no re-arm. `fsSource()` watches the **directory**, whose inode a rename-over does
not change, so after the first event it holds one `fs.watch` it never reopens
(`retarget()` returns at once when `deepest()` is the directory already watched).
That is what the SIG-153 design is for, and there is no window between a watch
dying and another being armed for a replace to fall into. Reading the code said so;
what settled it is the measurement.

- **Measured on the runner, with a control.** A throwaway diagnostic ran on a
  failing macOS job -- `yojimbo-2`, node 22, 10 CPUs, load average 45 to 62 (three
  jobs share the machine) -- with a bare `fs.watch(dir)` **beside** the config
  watcher, on the same directory, and replaced a file atomically 60 times, 100 ms apart
  for two writes in three and back to back for the third. The bare watcher saw a write a median of 225 ms later,
  1.3 s or less for 49 of the 55 it did report, the slowest 5.5 s, and **5 of 60 not at all within 6 s**. The
  config watcher published for exactly the writes the bare one reported, 50 ms
  later (the debounce; the spread was -31 to +60 ms), and for **none** of the five
  it did not -- never a publish the platform had not announced, never an announced
  write left unpublished. A second run replayed `watch-real`'s second-replace test
  with fresh watchers 25 times: it failed 6 times, and in each the bare watcher saw
  nothing either, for 15 s past the failing wait; in three of them one later write
  woke it, 1.1 to 1.7 s afterwards. The same code on this Mac, at a load average above
  70 from 24 spinning processes and 48 runs of the demo, failed 0 times, and a bare
  `fs.watch` under six processes creating and deleting small files saw 180 of 180
  writes within 55 ms. So it is not CPU load and it is not this module: what is left
  is the platform's event delivery on a machine with several jobs on it. That was a
  conclusion by elimination when it was written, and the next bullet is what was
  measured on the runner afterwards (SIG-1306).
- **Measured on the machine afterwards (SIG-1306): the cause is not settled, and what
  is settled is narrower than "the machine's own file traffic".** Only a CI job can
  look, since the runner is not reachable, so a throwaway diagnostic (three pushes to
  PR #1270, removed before it was ready) ran a bare `fs.watch` beside an atomic-replace
  loop in three directories -- `TMPDIR`, the checkout and `RUNNER_TEMP` -- every
  0.3 s for the whole of `pnpm coverage`, with a sampler beside it (load, `fseventsd`'s CPU,
  the other runners' processes by working directory, free space, and a recursive
  `fs.watch` counting file events), all written under `RUNNER_TEMP`. What it found:
  - **The failures were a period, and it ended.** The 100 most recent `test.yml` runs,
    listed at 15:58Z on 2026-12-19, held 285 macOS jobs, the first started at
    2026-12-18T21:59:28Z. **130 started before 02:46:39Z and none of them failed**: 87 passed
    and 43 were cancelled. Of the 155 after it, **66 failed and 19 passed**, 23 were
    cancelled, and 47 were still queued or running when the list was taken.
    The first failure is job 155608821437. 61 of the 66 name `04-watch.js`, 6 of those also `watch-real`, and
    the other five are one `ENOSPC` job and four others (an `ENOSPC` first shows in a log at
    07:19:43Z, job 155642599183). They fell on all three runners, and on jobs between 09:00Z
    and 10:45Z that ran on two of them and took 5.2 minutes, so it was not three jobs at once. They stopped when the machine was fixed: the runner had run out of disk, and
    it was rebooted at about 15:40Z (`uptime` reported 15 minutes at 15:55Z). Nothing in
    a log says the disk was nearly full at 02:46Z, when the first watch failure happened and
    four hours before the first `ENOSPC`; the SIG-1302 job (155638731395) holds no
    disk signal at all.
  - **On the machine as it is now, nothing reproduces it.** Run 50507711325 (jobs
    155844936264, 155844936280 and 155844936281: node 22, 24 and 26 on `yojimbo-2`,
    `yojimbo` and `yojimbo-3`, three jobs at once, load average up to 122, 10 CPUs,
    `TMPDIR` taking 1,160 file events a second under the suite) and the two after it
    (jobs 155850985578 and 155873093248) made **about 35,000 probes and lost none**:
    p99 61 ms, and the slowest 774 ms. The slow ones are the probe's own process not
    being run -- its event loop lagged up to about 700 ms in those windows -- and not the platform
    being late. Churning 107,000 create-and-remove pairs in 40 s from a fourth process
    (about 7,200 events a second under the runners' directory, load 72) lost none either.
    So load, three jobs, file traffic at several times what the suite makes, and the `fseventsd` CPU
    (up to 317% in a window) do not reproduce it. No watch test has failed since the fix
    either: 44 macOS jobs of 16 PRs were rerun after it, 42 finished green, and the two
    that failed (both in run 50442174199) failed other tests, with every watch test in
    them passing. Counted from each run's rerun attempts, once per job, for jobs that
    started after 15:40Z.
  - **Disk pressure is neither shown nor ruled out.** A 256 MiB APFS image under
    `RUNNER_TEMP`, which `df` reports as a volume of 262,104 KiB, was filled step by step
    with a probe on it. With 26,000 KiB available, which is 90.1% used and which `df`'s
    capacity column shows as 91% because it rounds up, 249 probes lost none. Filled
    further, the volume stopped at 5,700 KiB available (98%): APFS refuses the writes
    themselves with `ENOSPC` there, so a probe has no event to wait for, and no steady state with
    writes working and less than 26,000 KiB available was observed -- on a small image and not on
    the Data volume `fseventsd` keeps its log on. Free space on that volume fell from 105.6 to 103.4 GB over the
    two hours the reruns used it, which is a rate to watch and no more.
  - **Which of the reboot and the disk mattered is not known**, and nothing since can
    separate them: both changed together before the first measurement. `fseventsd`'s own
    log cannot be read by the runner's user (`log show` fails with "Operation not
    permitted" and `log stream` with "Must be admin"), and `fs_usage` needs root, which was
    not asked for. A longer-lived `fseventsd` is the other candidate, and so is the
    shared FSEvents stream libuv restarts when a watcher is added or closed in a process
    (SIG-1307): the probes held their watchers fixed, so they cannot tell, while a vitest
    worker arms and closes many. A freshly armed watcher does report the directory's
    own name and an earlier write about 30 ms after arming (`change <dir>` and `rename
    probe.json`, jobs 155844936264 and 155844936280), which is the cold-start report a second watcher
    can mistake for the platform delivering.
  - **If it comes back,** read `df` and `uptime` on the runner before anything else, and
    count the skips (SIG-1305) -- a skip is this in a test's own words. The count a
    healthy machine gives is zero, as it was for every one of the 35,000 probes, so a
    threshold on it is answerable now, and a nonzero count says to look at the machine
    before the code. It is still reported and does not fail a job.
- **Nothing in the watcher is the answer, and a longer wait is not either.** A
  platform that delivers nothing for 15 s cannot be waited out by a test whose
  budget is a few seconds, and re-applying the write (what `changed()` already does
  for the cold first change) only wakes it sometimes. A stat per interval beside the
  event source would hide it from an app, and is `poll`: the entry above names it as
  the answer for anybody who cannot accept a dropped event, and **this is not
  reopened** -- a library that polls forever beside a watch it already trusts has
  made the cost of the rare case everyone's. What was wrong is what the two checks
  concluded: that **no publish means the watcher is dead**, which holds only if the
  platform said something.
- **So each check asks the platform too, and fails only when it did.** The test
  and the demo each hold a second `fs.watch` on the directory the config watches.
  If it saw an event after the write and the config watcher published nothing, the
  watcher is dead and the check fails exactly as before. If it saw nothing either,
  the config watcher cannot have: it is the same `fs.watch` on the same directory,
  so there is no input it could have acted on. The test is then **skipped** with
  the reason, and the demo prints that the platform delivered nothing and goes on
  -- not a pass and not a failure, because a skip is the honest answer to
  "was the claim tested". A skip is only ever that case: with the watcher's own
  notification removed, six of the seven tests fail and the demo throws on its first
  step, and with the second watcher pointed at a directory that says nothing the
  same removal skips five, passes the poll test and fails the one test that holds no
  second watcher (the one that creates the directory), while the demo reports three
  steps as undelivered. The poll test is not skippable, since polling reads no
  event, and the directory test writes through no helper that holds a second
  watcher.
- **The waits for a change are one figure, 4 s, in both places.** The demo waited
  2 s and the test 4 s, so a wait that was long enough for one was not for the other. Neither
  was the cause -- a platform that goes quiet for 15 s outlasts both -- but two
  numbers for one question is how they come to disagree again. The demo cannot
  import from a package's `test/`, so each names the other. The demo's wait for
  **silence** stays 2 s, a fixed wait for what must not happen, so that a run on a
  machine that delivers nothing -- the warm-up, three 4 s change steps and two
  2 s ones, about 20 s -- ends inside the 30 s `demos.test.ts` allows a demo;
  a step with no file in it (`apply()`) waits for nothing and has no platform to
  blame, so it still throws. `watch-real.test.ts` gives its tests **21 s**
  rather than the 10 s default: the longest makes three waits, 12 s when each
  is waited out, and that would fail the test for the same stall by another route.
  When the platform reported something at the very end of a wait, the watcher is
  owed one more debounce before it is called dead.
- **What is not guarded, and is not a defect:** a real watcher on a machine whose
  event stream stalls is late, or silent (a further write woke it in some of the
  replays and not in others), for as long as the platform is. It is the cold-start residual above at a larger size, and `poll` is
  its answer. A CI job that skips here has said the platform did not deliver an
  event, and reports it; a **dead** watcher on a healthy platform is still a
  failure, which is the property the tests are for.

#### The second watcher counts what it was asked about, not what the platform said (SIG-1307)

**"An event since the write began" counted the platform's late news about things that
happened before it.** The second `fs.watch` in `watch-real.test.ts` and `04-watch.js`
was a counter of every event on the directory after a mark, and a bare watcher is
told things nobody asked about. Measured on this Mac (load average 3 to 7), a
watcher armed on a fresh `mkdtempSync()` directory with **nothing written** was told
`change`, `filename` = the directory's own name, 12 ms after it was armed; one armed
after a `writeFileSync()` was told `rename` for that file about 15 ms after, and
one armed beside a `mkdir` was told that name too. Every test here writes its config
file and then arms the second watcher, so each had an event of its own waiting. With the
config watcher made deaf and the second watcher on an empty, fresh directory -- the
sabotage SIG-1305 expected to skip everything -- the old test failed 3, 4 and 4 of
its 5 event-driven tests with a plain `Timed out`, in three runs, and skipped the rest.

- **An event counts only if it names a temp file this test wrote, or names nothing.**
  The test and the demo each write a temp file and rename it, and write the temp
  **name** down on the second watcher before the write (`expected`). A temp name is
  the one thing the platform cannot have reported earlier: it did not exist, and
  it is never reused (the demo's was `<path>.tmp` every time, so an earlier step's
  late event could be mistaken for a later step's, and it counts up now). The
  directory's name, the config file's own name and any other file are not the
  platform delivering **this** write. A `null`, `undefined` or empty `filename`
  counts: a platform that does not say what moved has still moved something, and
  that errs toward failing, which is the direction a verdict should be wrong in.
  `isAboutTheWrite()` is the decision, a function of `(expected, filename)` that a test
  calls directly, so the claim is proved by handing it names and not by waiting for
  a platform.
- **The config file's name does not count, though the ticket said it should.** The
  measurement above is the reason: a `rename` for `config.json` arrived after the
  watcher was armed for the `writeFileSync()` that **made** the file, and the first
  atomic replace follows microseconds after arming, so the late event for the first
  write would sit after the mark and be counted as the second. Only the
  temp name tells the two writes apart. The cost is a platform that reports the
  rename's destination and never its source, which would skip where a dead watcher
  should fail. Measured on this Mac it does not: 100 of 100 trials, five at a time, each re-applying the
  write with a fresh temp name as `changed()` does, were told about at least one
  of the temp names; inotify and Windows are expected to name the temp file too (a create and a
  moved-from name; an added and a renamed one) but **were not measured** when this
  was written, and nothing would have reported a platform that names only the
  destination: the config watcher reads no filename, so it publishes and every test
  passes, and only a dead watcher there would skip rather than fail. SIG-1311 added the
  report and measured both: every platform names the temp file (the entry
  below), so this rule stands. **Revisit it if a platform is found to report only the
  destination** -- the replace line in a job's durations artifact says so, and a job's
  summary does when no temp name is told at all.
- **The mark forgets what came before.** `mark()` empties the expected names and the
  count together when a write starts, so a late event for the previous write's temp
  file is a stranger by the time the next one is waited on. `changed()` marks once
  before its re-applies, so an event for any of the twenty temp files counts.
- **No warm-up, and nothing armed early.** The ticket offered arming the second
  watcher when the directory is made, to give a pre-write event time to arrive.
  It would not be enough -- the config file's own creation can arrive after any
  such delay on a runner that delivers seconds late -- and a delay is the shape
  the file's header rules out. Filtering by name needs neither.
- **Both directions, by hand.** With the config watcher's own callback made to return
  at once: against a live platform 5 of the 5 event-driven tests fail (three runs), with
  `Timed out waiting for ...`; with the second watcher moved onto an empty fresh
  directory as well, all 5 skip (three runs) and the demo prints the undelivered
  line for its steps, where with the live platform it throws on its first. The
  skip and the failure are each also pinned without a platform, by handing a canary
  with no watcher in it names and asking `ranOut()` for the verdict.

#### A wait that succeeded while the second watcher heard nothing is reported, apart from the excused ones (SIG-1311)

**The rule above has a blind spot it could not see itself: a platform that names a
rename-over by its destination alone.** The second watcher counts an event only if it
names a temp file the test wrote, so on a platform that reports `config.json` and never
the temp name it hears nothing, and a dead config watcher there would **skip**
instead of fail. A healthy run hides it, since the config watcher reads no filename: it
publishes, the wait succeeds, and every test passes with its control silently blind.

- **A wait that succeeds while the canary was told things and none was a temp file leaves a
  note.** `until()` and `changed()` call `noteIfBlind()` on the way out, which writes `the second watcher heard nothing about
  a write that was published (waiting for <what>; it was told: <events>)` into
  `task.meta.notes`, and `scenario()` hands the list to the durations reporter. Nothing
  fails and nothing skips -- the watcher published, which is the thing under test. The
  demo prints the same words on a line of its own for a `change` step that published
  while its second watcher heard nothing, and `demos.test.ts` keeps that line as a note
  beside the excused ones. The `it was told` half is what answers the ticket's question
  on the next run: the events the second watcher _did_ get since the write began, as
  `type:name`, with a temp file this test wrote written `<temp>`.
- **"Blind" is narrower than `heard === 0`, because the first version said it of a
  healthy Mac.** Run 42 times at once on this one (load average 18 to 21), 7 of 42 runs of
  `watch-real.test.ts` carried a note, all of them with every test passing and no skip,
  and the platform does name temp files (`rename:<temp>, rename:config.json,
  rename:config.json` for one replace, in 39 of 42). Two causes, both a canary and not a
  platform. The canary was **told nothing** (6 of 7: `mark(canaryOn(dir))` makes it
  microseconds before the first write, so it is cold, and the config watcher is already
  warm and publishes first), which is the platform's hour and says nothing about what it
  names. And the one told only an **earlier** write's temp name, which `mark()` had
  rightly forgotten as a stranger but which proves the platform names temp files. So a
  note needs the canary to have been told something, and nothing it was told to name a
  temp file -- one the test **ever** wrote on that directory (`Canary.written`, which a
  mark does not clear); and a verdict waits `GRACE` (250 ms, what `ranOut()` gives the
  watcher the other way) and is asked again, because the config watcher is first in line.
  (A name ending `.tmp` that this test did not write was counted as one for a while,
  because `config.save()` writes a temp file of its own and run 50524069307's one blind
  note was a canary told that and the destination, on macOS node 22 in the test that
  saves; SIG-1325 took the suffix back out, see the entry below.)
  The same 42 runs then carried none, and that was a sample: 120 runs, 24 at once, still
  carried one. It was the first wait of a canary, in `should publish nothing for a real
  change a higher layer shadows`, told only `rename:config.json`. `changed()` arms the
  canary a few milliseconds after the test wrote `config.json`, and a watcher armed that
  soon is told that write late (12 of 192 at a gap of 0 to 2 ms, none of 96 at 10 ms,
  measured with a bare `fs.watch`) -- an event, and not a temp file, so a lost or late
  temp event after it read as a destination-only platform. So a canary is not asked on
  its **first** wait (`Canary.marks`): the waits after it, on a canary that has been
  through a mark, are the ones a platform's naming shows in, and a job makes several (the
  second and third replace, the second `changed()` of the last test). The cost is
  that a blind platform is not noted for a test's first wait, and is for the others. What
  the rule detects is narrow and is meant to be: a platform that never names the temp
  file **anywhere** in a warm wait. One that names the temp file for its creation and only
  the destination for the rename still has `heard > 0`, and says so in the `<events>`
  line of the replace it records, which is where such a platform would show.
- **Its phrase is its own and it is not in the platform-silent number.** `CANARY_BLIND` in
  `scripts/platform-skips.mjs` is the third spelling, held in place by
  `platform-skips.test.ts` for the test and the demo, and a test that the two phrases
  do not contain each other. The summary's number means **a check was excused** -- the
  platform said nothing, so nothing was tested and a skip is the honest verdict. This is
  the other thing: the check _was_ made, the watcher published, and what was lost is the
  control that tells a dead watcher from a silent platform. Counting it as excused would
  make the number say both, and a rise in it would mean either a bad hour on a runner or
  a platform that names things differently, which want different answers. It is listed
  in its own paragraph under the number, as `The second watcher heard nothing about N
  published writes, so it could not have told a dead watcher from a silent platform (not
  counted above)`, only when N is above 0; a job that has none prints the summary it
  printed before.
- **No name is a temp file for being spelled `.tmp`, and nothing is lost by it (SIG-1325).**
  The suffix rule was a guess at how `config.save()` names its temp file, kept beside a
  mechanism that did the same job -- a canary's **first** wait is not asked -- so it was
  removed and measured rather than left as a belt over braces. Measured on this Mac,
  `watch-real.test.ts` and `demos/config/04-watch.js` run together, 24 pairs at once, 3
  rounds then 6 then 3 more, the load average 12 to 29 over the runs (`uptime` quoted
  between rounds; other agents were on the machine, and 24 pairs is a heavy load of its
  own): **288 runs of each, 1 note**. A probe that logged every `.tmp` event the canary was
  told that the test had not written, run over 72 of them, found one or more in **20** runs (21 events) --
  `config.save()`'s own temp file, heard late, which is the case the rule was written for --
  and **all 21 events were on a canary's first wait** (`Canary.marks` of 1), which the first-wait
  rule does not ask. So the suffix was never load bearing in the test once that rule
  existed. The demo asks no first-wait question and was **not probed**: its 288 runs printed no
  blind line, and its save step expects silence, which is never blind. A residual case is
  left, and is a line rather than a failure: the save's own temp event arriving more than
  `SETTLE` late, after the next step has reset what it counts, and that step's own temp
  name then not being heard either. The one note
  was a canary told `rename:config.json` twice in a warm wait of
  `should stop seeing anything once the last handler goes` and no temp file at all -- a
  late or coalesced temp event, which the old rule would have noted too, and which is the
  case a platform that names the destination alone would produce, so it is left a note
  rather than argued away. What remains is the rule the entry above states: a temp file this test wrote,
  ever. A name this test did not write is a stranger, and a rule for one would have
  to be `config.save()`'s own temp-name function imported (`tempFor()`, which is not
  exported and would then be, for a test's sake) and not a suffix; nothing measured asks for
  it. `should not take a name ending .tmp for a temp file this test wrote` is the
  regression, sabotaged by putting the suffix back, and the first-wait test also tells its
  canary a stray temp name, which documents the case and does not discriminate (a first wait
  is not asked whatever it was told).
- **One replace per run is recorded, and it is a measurement, not an assertion.** The
  second-replace test waits 300 ms after its second replace and puts `what the second
  watcher was told for one atomic replace: <events>` in the notes, with the events since
  that one write began. That is the answer to "what does inotify, or Windows, name in a
  rename-over" and it is read from a run's durations artifacts. It cannot fail: it is a
  note, and a fixed wait for what is _reported_ rather than for what must not happen.
- **What each platform reports for a rename-over: the temp file, on all three.** Run
  50524069307 (PR #1274, commit `65defd45e`), the one replace the second-replace test
  records, read from each job's durations artifact, `<temp>` being the name the test wrote:

  | platform         | events, in the order they arrived                                                             | jobs                                                                                               |
  | ---------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
  | macOS (FSEvents) | `rename:<temp>`, `rename:config.json`, `rename:config.json`                                   | node 22 `yojimbo` 155895764583, node 24 `yojimbo-2` 155895764544, node 26 `yojimbo-3` 155895764558 |
  | Linux (inotify)  | `rename:<temp>`, `change:<temp>`, `rename:<temp>`, `rename:config.json`                       | node 22 155895764603, node 24 155895764543, node 26 155895764579                                   |
  | Windows          | `rename:<temp>`, `change:<temp>`, `rename:config.json`, `rename:<temp>`, `rename:config.json` | node 22 155895764577, node 24 155895764525, node 26 155895764609                                   |

  Linux reads as the create, the modify, then the moved-from and the moved-to name, which
  is what SIG-1307 expected and had not measured. Windows lists the temp name three times
  and the destination twice; which Win32 action each one is was not asked. The temp name
  arrives on all nine jobs, so **no platform here reports the
  destination alone**, the rule is kept as it is, and nothing about "a fresh config file
  name per test" is needed. What a job lists is the events that landed within 300 ms of
  the publish, and a platform may coalesce, so a list is what arrived in that window
  and not a count of what happened. All nine
  printed `Platform-silent checks: 0`. **The note is kept, and so is the one line that
  records the replace**: it is one line per job, and it is what answers the question
  again the day a runner image or a node version changes what a rename-over is named.

#### A check that was excused is counted, and a count is reported rather than failed on (SIG-1305)

**A skip is the right verdict for one run and says nothing about a hundred of them.**
The entry above turns a run where the platform delivered no file event into a skip
(`watch-real.test.ts`) or a printed line and exit 0 (`04-watch.js`), and neither
turns anything red. A runner that excused them on most runs would leave the
watcher untested on macOS with every job green -- the "a check that is skipped is a
check that rots" shape. So every `Test on ...` job now says how many checks it
excused, in its summary: `### Platform-silent checks (macOS, yojimbo-2): 2`, then
the checks by name and what each said, or `unknown` when the job has no durations file to
count from, which is never printed as `0`.

- **The count is read from the durations file, not from the log and not from a
  second reporter.** `scripts/test-durations-reporter.mjs` already writes every
  test's state, so it now also writes what a test said about itself: a skipped test's
  reason and the strings in `task.meta.notes`, as a fifth element on the cases that
  have any (see "The durations file keeps what a test said about itself" in
  `packages/sigil/src/testing/AGENTS.md`). A test skips with `ctx.skip(reason)`; the demo's
  steps arrive by `demos.test.ts`, which has the demo's stdout, and puts each
  excused step in `task.meta.notes` of its own test. That test **passes**, which is why the
  demo cannot be counted from states alone. `scripts/platform-skips.mjs` reads the file
  after the tests, `if: always()`, and appends to `GITHUB_STEP_SUMMARY`. A grep in YAML
  was refused: it is a second parser of a format a file already holds, and a
  workflow line is the one place a later edit drops a check without anything failing.
- **One phrase, `the platform delivered no event`, and a test that fails when the
  spellings part.** The demo cannot import from `test/` or `scripts/`, so its line is a
  literal, as is the test's reason, and `PLATFORM_SILENT` in the script is the third
  spelling. `packages/cli/test/platform-skips.test.ts` reads the test and the demo and
  fails when either stops containing it -- a reworded reason would otherwise be a skip
  that counted as nothing, with the count at `0` and every job green, which is
  the failure this exists to catch. A skip with some other reason is not counted, which is
  the point of matching rather than counting every skip.
- **It reports and does not fail, at any count.** A threshold -- every watch test
  skipped on one job, the same test on every macOS job of a run -- would turn a job red
  over the platform's bad hour on a runner that is not the change's, on a PR that touches
  nothing here, which is the cost SIG-1302 measured (five unrelated PRs, then `main`).
  The entry above already says the skip is the right verdict **per run**. What a
  threshold needs is a rate that means something, and today it cannot have one: the
  rate on `yojimbo` is a property of the machine's load and of what else it runs,
  which is what SIG-1306 measures. Until that says what a normal rate is there is no
  number to put in a workflow that would not be a guess, and a red job on a guess is
  how a check gets turned off. A count in the summary is what makes the question
  answerable at all: read it over the jobs of a few runs (the summaries are kept with
  the run) and the threshold follows from what normal turned out to be. **Revisit it
  when SIG-1306 has a figure.**
- **What turns the summary on for a skip is not the sabotage the ticket named.**
  Pointing only the second watcher at an empty directory skips nothing on a healthy
  platform, because a wait that the config watcher satisfies never reaches the
  question the second watcher answers (measured: nine watch tests passed). A throwaway
  commit made the config watcher's `fs.watch` callback pass nothing on **and** put the
  second watcher on an empty directory, which is "the platform delivered nothing" as
  far as both checks can tell, and was reverted in the commit after it. Run 50507777967:
  every `Test on ...` job that finished printed `8` -- five skipped watch tests and
  the demo's three steps -- in the step's log and so in its job summary, macOS
  (`yojimbo-2`, node 22, job 155845115058) as well as Linux and Windows. Those jobs
  were red as well, which is the sabotage and not the count: the two watch tests that
  hold no second watcher, and any test that really needs an event, fail on a platform
  that is told nothing, as they should. The reverted tree prints `0` on a platform
  that delivers.

#### The count over runs: `test-durations.mjs --platform-silent` (SIG-1308)

**The summary above is one job's count, and this is the same count over a range of runs.**
`node scripts/test-durations.mjs --platform-silent --runs 40` (or `--since 2026-12-19`)
downloads the `test-durations-*` artifacts the way the durations table does and prints one
row per OS, node and runner: the jobs seen, how many had **no data**, how many of the rest
excused a check, the checks excused in all, and each job's count newest run first. It
is the first step of the ticket only. The baseline and the threshold need what SIG-1306
says a normal rate on the runner is, so neither is here and the entry above still says
**Revisit it when SIG-1306 has a figure.** What this is for until then is that the
question has a command: a runner that has begun to excuse the watch tests on most runs
is a column of non-zero numbers in `per job`, which a summary read one job at a time
never is.

- **One definition of the count.** It imports `count()` and `hasCount()` from
  `scripts/platform-skips.mjs` and spells no phrase of its own, so a reworded reason
  is the failure `packages/cli/test/platform-skips.test.ts` already raises and not a
  second reader quietly counting nothing.
- **A file from before the notes is "no data", shown as `-` and never as `0`.** The
  durations file has no fifth element on a test with nothing to say, so an old file and a
  new one that excused nothing look the same from their tests, and reading the first as
  `0` would say a job tested everything it never reported on. The reporter now writes
  `notes: true` at the top of the file, and `hasCount()` is true for a file with that
  marker. A file from before the marker that has a note anywhere is read as having them
  (the runs of #1271 itself), and a run whose `reason` is `interrupted` -- a stall's end,
  a cancel -- is "no data" too, since it may not have reached what it would have
  excused. A run that **failed** is data: its tests ran. The cost of the marker is one
  key in a file and no bump of `format`, which the entry on the file records as unbumped
  for the notes themselves.
- **The runner is read from the file, and `gh api` is the fallback for a file that does not
  name one (SIG-1310).** The first version of this had no field to read, so with
  `--platform-silent` each run's jobs were asked for once, kept as `<dir>/<run>/.jobs.json`,
  and an artifact was matched to its job by node, OS and attempt (`Test on node 22 and
  macos-latest` and `test-durations-node22-macOS-a1`). The reporter now writes `runner` and
  `runnerEnvironment` (see "The durations file keeps what a test said about itself" in
  `packages/sigil/src/testing/AGENTS.md`), and `runnerOf()` reads them first: the file is what
  the job said of itself and wins over the jobs file when a run has both. `gh api` is asked
  only for a run with at least one file that names no runner, so a run from after the change
  costs no network call and has no `.jobs.json`. A hosted job is `github-hosted`, because its
  runner is a VM named for that one job and would make a row of every run; a file with
  neither field and no job found is `?`. A re-run of a job is its own job and may be on
  another runner, which is the reason runner is a grouping and not a note.

  **The fallback is kept, and has a date.** The history it serves is days old, but the fields
  exist only from the first run of the PR that wrote them, and an old file read without
  its jobs file would group as `?`. The artifacts are kept 14 days, so 14 days after that
  PR merges every artifact `gh` can still download names its runner, and `fetchJobs()`,
  `runnersOf()`, `MATRIX_OS` and the `.jobs.json` skip in `jsonFiles()` can be deleted with
  the jobs-file half of the tests. A `--dir` that kept older runs would then show them as `?`,
  which is what it would be asked for.

- **`--notes` is the same files read for the notes themselves (SIG-1326)**, and its entry is
  under "A file names its runner" in `packages/sigil/src/testing/AGENTS.md`. It shares
  `runnerFor()` with this mode, so the two agree about a runner, and the jobs figure in this
  mode's summary line is the sum of the rows it prints, which the filter had not narrowed.
- **`--since` goes to `gh run list --created`, and an offline directory is read whole.**
  A range by date has to be asked of GitHub, so `--since` is refused with run ids or
  `--offline`, which name their own range. `--offline` reads the runs in `--dir` newest
  first by id.
- **Tested** by `test-durations.test.ts` over files it writes, with a `.jobs.json` beside
  the older ones and no network (the one test that says what `gh` is asked puts a stand-in
  script for it first on `PATH`, so it is skipped on Windows; the decision it checks is not
  a platform's): a skip and a step counted, a re-run on another runner, a file with
  no notes, a file with a note and no marker, an interrupted run and a run with no jobs
  file. Sabotaged: the matcher made exact (three tests fail, one of them the existing
  summary's), `hasCount()` made always true (the two row tests fail), the attempt dropped
  from the runner join (the same two) and the reporter's marker removed (the reporter test fails).
  For SIG-1310, sabotaged: the reader ignoring the file's runner (four tests fail, the `gh`
  one among them), the reporter not writing it (the reporter test), `github-hosted` decided
  by name and not by the environment (three), and `gh` asked for every run (the `gh` test).
