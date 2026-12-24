# `packages/cli` — deliberate decisions

These are the entries from [../../AGENTS.md](../../AGENTS.md) that are about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

How each of these was arrived at — the review rounds and sabotage
passes — is under [docs/history/](../../docs/history), linked from
the entry it belongs to.

## Deliberate decisions — do not "fix" these

### The build: reading an app off disk

Lives in `packages/cli/src/build/`. Four passes over a tree of source files,
none of which runs any of it, and then rolldown. The bundler is stage five and
is not written yet; everything below produces source and data, which is what
makes it testable with a fixture directory and no bundler at all.

- **A built app can be mounted by another, and the build writes the module a host
  imports (SIG-994, under SIG-146).** The generated entry called `main()` at
  module scope, so importing it ran the app, and nothing it wrote exported the
  schema. An app whose `package.json` says `"sigil": { "extension":
  "./dist/extension.mjs" }` now builds a second module, `extension.mjs`, beside the
  executable: everything the entry had up to `compose()`, with a default export
  `async () => compose(await <what the app exported>)`. The executable imports it
  and keeps what has to be its own -- the shebang, `main()`, and the routing of
  anything that goes wrong before `main()` exists to `errorHandler()`. They are two
  rolldown inputs (`bin` and `extension`), so the commands and the runtime are one
  set of chunks and not two copies; `generateExtension()` and `generateBin()` share
  `bakedSchema()` and `DECLARED`, because a host and the app's own bin disagreeing
  about what the schema is would be the defect. What was settled, and why:
  - **Only when the key is there.** An app without it writes the one file it always
    did, byte for byte; a second entry in every build would change the chunk table of an app that has not
    asked for it, and `sigil new` is what asks on a new app's behalf. `extension` on `bundleApp()` is a boolean
    the command answers from `wantsExtension()`.
  - **The build checks the key and never writes it.** The manifest is the author's
    -- published, reviewed, read by other tools -- and a build that rewrote it would
    leave a diff nobody asked for. A key that is not a path, or that names a file
    other than `extension.mjs` in the build's output directory, is a **warning** from
    `sigil check` (asked of `sigil.json`'s directory) and from `sigil build` (asked of
    the `--out` it was given, which is only known after the first report, so it is
    written and counted by `reportMore()`). A warning because the build is right
    about what it wrote and the author may publish from somewhere it is copied to.
  - **A mountable app's `description` is checked too, and a scaffold writes it.** A
    host lists a mounted extension in its help without importing it, so the line
    comes from its declaration's `desc`, else the manifest's `description`; the
    schema's own `desc` counts only once the module has loaded. `sigil new` wrote
    `"description": ""` beside `desc: 'What <name> does'`, so a default scaffold
    mounted with a blank line. Both now come from `appDesc()` in the scaffold, one
    source rather than two literals, and `checkExtension()` warns -- never fails,
    never rewrites -- when the key is there and the `description` is missing, not a
    string or blank. Silent without the key: an app that does not ask to be mounted
    owes no host a description.
  - **The file is always `extension.mjs`**, not named after the executable: the key
    says where to find it and a name that followed `--name` would make the key depend
    on it. Which is also why `--name extension` is refused -- the executable would be
    written over the extension. The comparison is case-insensitive, because a
    case-insensitive disk (and rolldown's own output-name dedupe) treats
    `Extension.mjs` as the same file and renamed the executable to `Extension2.mjs`
    while `chmod` landed on the module -- an exit-0 build of an app that did nothing.
    `sigil new extension` is refused for the same reason, and since every scaffold
    carries the key now, it is refused for every scaffold -- in `nameProblem()`, so
    the prompt refuses a typed one as the command refuses an argument.
  - **"An app with its own `bin`" is `--bin`, the flag.** A manifest's `bin` field
    only names the executable; an executable bundled from `--bin` calls `main()`
    itself, so there is no schema to export, and combining it with the key is a
    `CLIError` before anything is built.
  - **ESM only.** `form: 'cjs'` is one file with `codeSplitting: false`, and
    extensions stay outside packaged binaries, so `bundleApp()` refuses the pair
    and `sigil package` never passes `extension` -- the key in a packaged app's
    manifest is ignored, not refused.
  - **No top-level `await` in `extension.mjs` or any chunk it reaches
    statically (SIG-995).** In a Node single executable (25.9+) the only way to
    load a module from disk is `createRequire(process.execPath)(file)`, which
    fails with `ERR_REQUIRE_ASYNC_MODULE` on a module that awaits at module
    scope. The module exports a function that awaits inside it, which is why it is
    `async () => ...` and not a resolved value, and the executable's own `await`
    stays in the executable. `test/extension-build.test.ts` `require()`s the built
    file in a spawned node beside the `import()` test, which also reads the
    shared chunks. Anything added to the generated module has to keep it so.
  - **rolldown writes `extension.mjs` as a one-line re-export of a chunk**
    (`export{t as default}from"./chunks/extension-<hash>.mjs"`), because the
    executable imports the same module statically. That is rolldown's own choice and
    costs a file, and `chunkLoads()` calls both `extension.mjs` and the executable an
    `entry` -- accurate, since each is one, though only the executable is the process.
  - **Every app `sigil new` scaffolds carries the key, and there is no flag for it
    (SIG-994).** The first version was `sigil new --extension`, which wrote the key
    and left out the manifest `bin`; an ordinary scaffold then mounted as a spawned
    Node program, because a host with no key falls back to the package's `bin`, and
    a child cannot know the host's path -- its help said `Usage: my-ext
    [options] <command>` where mounted in-process it says `Usage: my-cli my-ext
    [options] <command>`. So any sigil app is mountable in-process by default, and
    deleting the key is the opt-out. The flag meant two things, "write the key" and
    "no bin of its own", and the first is now the default and the second is not
    worth a flag: an app that wants no executable deletes `bin` from its manifest,
    and a second spelling of one thing is what this repository refuses. The
    scaffold keeps its `bin`, and the key beside it is not a conflict -- only
    `--bin`, the flag, is, because that bundles an executable that calls `main()`
    itself. The scaffold's `dev` still builds to `dist/<name>.mjs`, and the README
    and the agent instructions it writes say what the key does and how to remove it.
    The cost is a second file in every scaffolded app's `dist/` and a build that
    refuses `--bin` on a scaffold until the key is deleted.

  Pinned by `test/extension-build.test.ts`, which builds a fixture, imports the
  built `extension.mjs` in a spawned node, and asserts that nothing ran and the
  schema came back.

- **A build does not ask rolldown for its plugin timings (SIG-627).** rolldown
  warns when JavaScript callbacks take most of a build -- `[PLUGIN_TIMINGS]
  JavaScript callbacks ran for 3.4s of the 3.5s build (97%)` -- and every callback
  in this build is the toolchain's own, so it tells whoever builds an app to
  optimize a plugin they did not write, and it depends on how busy the machine
  was. A slow Windows runner put it in the summary `output-forms.test.ts` compares
  exactly. `checks: { bundlerTimings: false }` turns the check off rather than
  filtering the log, so the build also stops measuring every hook. It is
  delivered at `close()` rather than at `write()`, and needs a build of at least
  three seconds on rolldown's clock, as the SIG-648 paragraph below reads the gate
  -- a first attempt at provoking it read the logs too early and
  concluded it could not be provoked, which was wrong.
  `test/build/bundle-timings.test.ts` asserts what the build asks rolldown for
  rather than the warning, for the reason the SIG-687 paragraph below gives; it
  held a build and provoked the warning until then.

  **What provokes it is not a share of the build (SIG-648).** The report prints
  `%build`, but the gate is `BuildTimings::is_plugin_bound()` in rolldown's own
  source: the build ran at least **3 s** on rolldown's clock, and non-link time is
  more than **100 times the link stage**, and then some callback row has to be a
  second or more (`MIN_ROW_MS`), which a single held `transform` always is. The
  link stage is the one stretch with no plugin in it, so it is what machine load
  grows -- a few milliseconds idle, past 30 ms when the process is starved -- and a
  hold of exactly three seconds had no margin on the floor and needed a link stage
  under 29 ms. Seen in rolldown 1.3.3 by reading the source, then by bisecting:
  2.9 s never warned and 3.0 s did, in the loaded runs measured the ones that did
  not warn were the builds that ran 45 ms or more past a 3 s hold, and with the summary callback instrumented it was
  never even requested on a failure, which is the gate refusing before the callbacks are asked. Waiting
  cannot make that impossible, only less likely, so the control then held five seconds
  and, if that build did not warn, ten, and took the first that did; the
  sibling then held as long as the control had to, so that its negative is made
  under a hold known to provoke the warning. (Retired by SIG-687, below; this
  paragraph and the next say what was done and why it was not enough.)
  One fixed hold on a machine with 30 busy processes over 18 cores failed 2 of 12
  at 3.5 s, 1 of 12 at 5 s and 0 of 12 at 6.5 s. A longer test timeout was never
  the fix: the build finishes on time and is judged not worth reporting.
  It showed most on CI's macOS jobs, two of three on one run: a small shared
  virtual machine, so the likeliest to pass 29 ms of link stage on this fixture's
  graph. That is an inference -- the clock is not exposed -- and it is why the first
  hold is five seconds rather than four.

  **The hold was the wrong variable, and the graph is the right one (SIG-667).**
  SIG-648 failed again on CI's macOS node 22 job, after 16.5 s -- which is the
  five-second hold and the ten-second one both, in a row, with nothing logged at
  all. A hold can only ever be bought against a link stage that is wall clock, and
  the one the control paid for was `bundleApp()`'s, which links the toolchain's
  whole runtime: the gap from `buildEnd` to `renderStart`, which contains it,
  measured 5 to 27 ms warm and 74 ms cold on a machine at load average 79. Ten
  seconds needs under 99 ms, so a link stage that was already 5 to 27 ms took an
  ordinary stall to cross it. The control has no use for that graph: it needs
  rolldown's defaults provoked, not an app built. So the held build became **one
  module**, run through the unmocked `rolldown()`, and `bundleApp()` is built for
  real with no hold only to learn what it passes as `checks`, which is then given
  to the same held build the control gave `{}`. The two differ in `checks` and
  nothing else, which is the comparison -- and what it cannot see is a later
  rolldown that gates the report on an option outside `checks` which `bundle.ts`
  sets, which the old sibling's held `bundleApp()` would have; before, the sibling's silence could also
  be the larger graph's ratio refusing. The same gap on the one-module graph was
  about 1 ms in twelve fresh processes, cold. Measured on that machine with sixty
  busy processes over eighteen cores and thirty copies of the file racing (load
  average near 120): the old test failed 4 of 90 runs and about half of them ran past 26 s, which is the
  first hold failing, where the new one passed 150 of 150 and fell back
  to the second hold once. At 250 busy processes and forty copies (load average 530) the old test failed 27 of 120 and the new one passed 120 of 120. A link
  stage is still wall clock, so a starved process can still stall inside it --
  standalone, 5 of 120 one-module builds at five seconds with forty racing -- and
  the escalation stayed for that reason: nothing here is a guarantee, it is a
  margin of tens where there was one of two. Checked by sabotage both ways: a
  control holding 100 and 200 ms fails, and `checks: {}` in `bundle.ts` fails the
  sibling on the held build alone, with the `toMatchObject` assertion beside it
  removed.

  **The test stopped provoking the warning, because a clock is not a thing a test
  can hold (SIG-687).** SIG-667's build was in place and the control failed a
  third time on CI's macOS node 22 job: `expected [] to include 'PLUGIN_TIMINGS'`
  after 15.4 s, which is both holds missing, with nothing at all logged. The job
  log says no more than that, and the gate is rolldown's own clock inside a native
  binary, so what took the warning away was not recovered -- the candidates are a
  link stage that stalled on a starved runner, rolldown's clock counting a
  different stretch than the wall, and a report dropped some other way, and none of
  them can be told apart from outside. That is the finding: SIG-648 bought margin
  with a longer hold, SIG-667 with a smaller graph, and each left the test passing
  by a probability, which a runner shared with other jobs spends eventually.
  A fourth tweak was refused. A test of what **this build** asks for does not need
  rolldown to emit anything, and what it did need the control for was to say that
  `bundlerTimings` is still a name rolldown knows.

  That has a deterministic answer, which is rolldown's option validator: it reads
  `checks` through a schema before the native binding sees it, and says
  `Invalid input options ... For the "checks.<key>". Invalid key` through
  `console.warn` -- not `onLog` -- for a key it does not know. So the test asserts
  `bundleApp()` hands rolldown exactly `{ bundlerTimings: false }`, read off the
  options of its real `rolldown()` call; that the real call draws no validator
  warning; and, as the control that keeps a silent spy from passing for rolldown's
  answer, that an unknown key on one module **does**. Nothing in it waits. Checked
  by sabotage: `checks: {}` and `{ bundlerTimings: true }` in `bundle.ts` fail the
  equality; a misspelt key is refused by `tsc` first (`ChecksOptions` is closed),
  and cast past it fails the same assertion. Thirty copies of the file passed 30
  of 30 under forty busy processes over eighteen cores, at a load average of 164.
  What is no longer asserted is that rolldown **suppresses** the warning when told
  to, which is rolldown's documented contract and now unobserved: a rolldown that
  kept the key and changed what it does would not be caught here, nor would one
  that renamed it and kept the old name as a deprecated alias in its schema --
  `pluginTimings` is that for `bundlerTimings` already, and the validator is
  silent for it. The validator is also skipped when `ROLLUP_TEST` is set, which
  fails the control loudly rather than passing it. It is the cost
  of the change, and the hand check is to build one module under a plugin holding
  `transform` for five seconds with `checks: {}`, then with `{ bundlerTimings:
  false }`, and read what `onLog` is given after `close()`.

- **The route rules live in `@ttylabs/sigil/internal/routes`, because there are two
  walks.** The runtime's reads one level when argv names it; the build's reads
  every level ahead of time. They have to agree _exactly_ -- an app that routes
  differently bundled and unbundled is the one divergence a user cannot debug,
  since both halves are behaving as designed -- so neither of them decides
  anything. `readRoutes()` answers "what is in this directory" and both callers
  read the answer: the names, the six extensions, the declaration file that is
  not a route, the `.` and `_` prefixes, the `index` that is the directory
  itself, the package that renames itself out of its own manifest, and the
  collision between two routes claiming one name. It was a refactor rather than
  a new module -- `init-command.ts` had all of it as private functions -- and
  the point of moving it is that a second copy is a copy that drifts. Same rule
  `LAYOUT_PROPERTIES` and `COLOR_PROPERTIES` already follow, except that this
  one drifts into an app that works until it is built.
- **A `_` prefix is not a route, and that is a decision somebody makes rather
  than a thing that was always true.** A `.` is not a route because nothing
  starting with one ever was -- `.gitkeep`, `.DS_Store`, a `.git` directory.
  A `_` is the one way to put a helper module, a shared component, a fixture, or
  a `__tests__` directory inside a `commands/` tree without it becoming a
  command, and without it `commands/_helpers.js` _is_ a command called
  `_helpers`, which is a footgun the moment a routes tree is the normal way to
  write an app. SIG-74 deliberately did not invent it, since nothing had decided
  it; it belongs here because the build and the runtime walk have to agree on
  it. It is the prefix and only the prefix, so `my_command.js` is `my_command`.
  It takes an index module too -- a `_index.js` is a helper that happens to be
  called index, not the directory's own command -- which is why `isPrivateRoute()`
  is asked in `routeName()` _and_ in `indexEntry()`: one rule with two readers,
  because `_` hiding a module from the listing and then loading it as the
  directory itself is the one combination that makes no sense.
- **...but it is a rule about a walk, not about a path somebody wrote.**
  `commands: { helpers: './_helpers.js' }` is `mycli helpers`, because a
  declaration naming a path is an explicit statement. That is the same asymmetry
  already recorded for a path nobody named being a directory _of_ commands while
  a named one is _one_ command. It is also why the check is not inside
  `moduleName()`, which is asked about full paths from a declaration as well as
  about entries from a listing and could not tell the two apart.
- **A `commands/` directory that is itself a package is refused rather than
  walked.** The runtime asks `readPackage()` _first_ for a path nobody named, so
  such a directory is **one** command rather than a directory of them -- and a
  `commands/package.json` carrying `{ "type": "module" }`, which is how a
  package forces ESM on a directory, is one. Walked instead, the build emitted a
  whole tree where the runtime emits a single command, which is precisely the
  divergence the shared rules exist to prevent, and it took a test asserting both
  halves against each other to see it. It cannot be resolved correctly either,
  which is why this is a refusal and not a special case: the runtime names such a
  package from the module it _imports_ -- `cmd.name ?? packageRouteName(pkg)`, the manifest's name with its scope off (SIG-389) -- and the build
  cannot read that without running it. The error says to declare it under a key,
  which makes it one named command, or to drop the manifest. A side benefit: an
  unnamed one is refused by the runtime too, with
  `Expected command name to be a non-empty string`, and the build now says what
  is actually wrong.

- **`load` is `path` said as a function, and it exists because a bundled app has
  no file to read.** Its command modules are chunks a bundler named, reached by
  a dynamic `import()` the bundler rewrote, so `path` -- a file to `stat` and a
  `file://` URL to build -- has nothing to point at. `sigil build` emits
  `load: () => import('./commands/build.js')` where the unbundled tree had a
  directory to walk, and the deferral that makes `mycli --help` fast survives
  bundling instead of being flattened into the entry chunk. A literal specifier
  inside a dynamic import is the one thing a bundler can see, follow and split
  on, which is what makes this the shape rather than a registry or a manifest.
  Otherwise it is `path` exactly: the module _is_ the command, its default export
  is merged over what the declaration left `undefined`, and it is not called
  until the command is matched. So `fetchModule()` is where the two part company
  and the whole merge below it is shared -- a second copy of that merge is a
  second set of answers about aliases, labels and `hidden`.
- **It is refused beside `path` and beside `run`.** Three answers to "what is
  this command" and no right one to pick between them, which is the rule
  `path` and `run` already follow -- and picking silently is what makes it a
  trapdoor. A `load` beside a `path` would fetch the module twice by two
  mechanisms and merge whichever won.
- **A load that fails says which module it was, and neither branch could before.**
  `Failed to load command module: no chunk` identified nothing at all for a
  bundled app, whose loader is an anonymous closure -- while the export check
  immediately below it in the same function already said which command it was
  reading. Two errors about one failure, disagreeing about whether the reader is
  told where to look. The `path` branch had the hole too and it is narrower than
  it looks, which is why it is worth writing down rather than inferring: a missing
  file never reaches that `catch` at all, since `existsSync()` answers first with
  a message that names the path, and a module whose own `import` is missing
  already reports `imported from <that module>`. What is left is the module that
  exists and will not **parse** -- measured, one that stops mid-declaration
  reports `Unexpected end of input` and names no file whatsoever, so a routed
  tree of sixty commands said only that one of them would not parse. That is the
  case the test is named for. It is `(the "build" command's loader)` for a loader and
  `(<path>)` for a `path`, which is the `source` vocabulary that export check was
  already using. That is also the whole of what "decorate its errors" wanted out
  of a load hook, answered by the message rather than by a seam.
- **And `load` is not a hook, which is the question its being a function
  invites.** It is one of three mutually exclusive answers to "what is this
  command", and every hook here is the opposite in each respect: without a hook
  the command works fine, hooks combine freely, a hook observes or modifies a
  command rather than constituting one, and `initCommand()` **copies** the
  `hooks` object precisely so a hook can replace a hook. Moving `load` under
  `hooks` would also put two of the three exclusive answers at different nesting
  levels, and would make `sigil build` **merge** into an app's existing `hooks`
  object where it now assigns a property -- a new failure mode in generated code,
  bought for nothing. Dynamic command _registration_ is already a hook's job and
  already works: an `init` or `parse` hook is handed the registries and can
  `await commands.add({ ... })`, with a declaration (SIG-1106).
- **`subcommandLoaded` is the hook, and it is the parent's rather than the
  command's own.** A hook wrapping a command's own load cannot usefully exist and
  that is the whole of why one looked unbuildable for a while: the command has to
  be loaded before anything of its own can fire, so its module body and its `init`
  hook already _are_ that moment. The direction with nothing in it is a parent
  watching its children arrive, and that one is real -- a command declared with a
  `path` or a `load` is a placeholder until it is matched, so its description, its
  options and its own subcommands are unknowable to anything above it until the
  module lands. An option a parent adds there is matchable on that same parse, the
  way an `init` hook's is, which is what makes it the moment a parent can give its
  subcommands a flag it could not have declared for them in advance.
- **The schema _is_ the root command, so there is one mechanism rather than
  two.** `parse()` builds `contexts[0]` from `initCommand({ ...schema, name:
  schema.name ?? 'global' })` and `initCommand()` copies `hooks`, so a
  `subcommandLoaded` declared on the schema is already the root command's and
  fires for every top-level command with no special case anywhere. That is what
  collapsed the ticket's "whose hook is it" question: the answer is "the parent's"
  and the schema is a parent. `loadCommand()` therefore takes one extra argument
  -- the parent -- rather than a parent and a schema, and `SubcommandLoadedHookData`
  has no optional `parent` to branch on.
- **It fires after _both_ halves of a load, which is what makes "loading a
  command is two events" a non-problem.** A directory command reads its own level
  in `loadCommandDir()` before `fetchModule()` is reached, so the only point at
  which the command is final is after the second -- and `announceLoaded()` is one
  function reached from both of `loadCommand()`'s returns rather than a call beside
  each, because a module that was fetched and one that never existed are the same
  event to whoever declared it.
- **And it fires for a command with no module at all, because the alternative is
  an asymmetry.** An inline `run` loads nothing and a namespace directory with no
  `index` fetches nothing, and a hook that skipped them would show a parent some of
  its subcommands and not others according to how each happened to be declared --
  which is the shape this file records from the animator, where two rows of one
  list behaved differently according to which hook built them. It also means the
  `help` command the framework adds is announced on a parse that named it, which
  is correct rather than noise: it is an ordinary registered subcommand of the
  root, and it is **not** announced on a parse that did not name it, because
  nothing loaded it. Both halves are pinned, since the second is the one that
  would be noise.
- **A replacement is a command, not another module to fetch.** Returning nothing
  leaves the loaded command alone -- so mutating it in place is how to adjust one,
  which is how every other hook changes a command -- and returning one replaces
  it, the way `beforeError` replaces an error. What it may not carry is a `path` or
  a `load`, and that throws: this fires _past_ the fetch, so nothing would read
  one, and such a command would reach the parse with its module never imported and
  nothing saying so. Fetching it instead would be this hook re-entered on its own
  answer. A declaration keeps the replaced command's name unless it brings one,
  because a replacement for `migrate` is a `migrate`, and it is initialized against
  the **parent's** `baseDir` -- the hook is the parent's code, and a path in a
  declaration is relative to the file that declared it. That last one is only
  reachable through a replacement's own `commands`, since `path` and `load` are
  refused, and it survived its first sabotage for exactly that reason.
- **The hook is reached only after both `loaded` flags are set, which bounds
  re-entrancy by construction rather than by a depth count.** A hook that reaches
  back into `loadCommand()` for the command it was just handed takes the early
  return instead of looping. It is also why a hook that throws leaves the command
  marked loaded, which is the opposite of what a module that throws does and is the
  right way round: the module failing means the command is not loaded, while the
  hook failing means it loaded and the parent's own code is what broke, and
  re-importing a module over a buggy hook would run its `init` a second time.
- **Fourteen mutations, fourteen caught.** The one that survived first time was
  the parent's `baseDir`, and it is the entry above: every test for a replacement
  used one that declared no paths at all, so nothing could see which directory it
  was initialized against. Two others are worth recording for what they pin rather
  than for being caught -- reading the parent **after** `contexts.unshift(cmd)`
  rather than before, at each of the two `parse.ts` sites, which hands the hook the
  command that just loaded as its own parent. The first run of the harness also
  reported a pattern matching twice rather than passing over it, because both
  `parse.ts` sites had become the same line of source.

- **A loader gets no `baseDir`, because there is no file for a path to be
  relative to.** A bundled module declaring a `path` is already asking for a
  file that is not there, so it resolves from the working directory -- which is
  the answer a schema written inline already gets, and is why every example
  passes an absolute path.
- **A loader that hands back the command rather than a module is taken.** `.default`
  is read the way an imported module's is, so `() => import('./build.js')` is
  the whole of the ordinary use; not reading past it would make a loader
  silently a different contract from an import.
- **The module is read, never imported, and that is the same deferral from the
  other end.** A command module is allowed to do things at top level -- read a
  config file, open a connection, exit -- so the build parses it. `oxc-parser`
  is the parser rolldown already embeds, so the toolchain has one and not two,
  and it reads every extension a route may have with no compile step of its own.
  A node's `start` and `end` are **UTF-16 code unit offsets**, which `slice()`
  takes directly; they are not UTF-8 byte offsets, which is the other plausible
  convention and the one that would corrupt every sliced expression the moment a
  module held a non-ASCII character -- silently, and only for that app. Pinned by
  `should slice an expression by string index rather than by byte`, because a
  parser that changed its mind about this would look exactly like one that had
  not. A line and a column are counted only when a diagnostic is built, which is
  the rule the stylesheet parser already follows: counting newlines per node
  makes reading a module with nothing wrong with it quadratic in its own length.
- **`desc` and `hidden` are lifted statically, and this is the part with no
  runtime answer.** A lazily loaded command appears in help by name alone
  because its `desc` is inside its module and reading it means importing it.
  That was rare when a `path` was hand-written; filesystem routing makes it the
  common case, so a root `--help` over a routes tree listed sixty commands by
  name alone -- which is not help. The runtime cannot fix it, and that is not a
  gap in it: not importing is the entire point of the deferral. So the build
  reads each module and bakes the answer into what it emits. A built app answers
  a question an unbundled one can only answer after a load, and that asymmetry
  is the point rather than a divergence to avoid: unbundled is the one that is
  wrong, and the `!` name prefix already exists precisely because `hidden` could
  not be seen in time.
- **`name` and `alias` are deliberately _not_ lifted from a module.** They are the
  two it would be tempting to bake next and doing so would be a bug: they decide
  _routing_, and the runtime rule is that only the placeholder's name can match,
  because a command has to be matched before the module that renames it can be
  loaded. Baking a module's own `name` would make a command reachable bundled
  under a spelling that does not resolve unbundled, which is exactly what the
  shared route rules exist to prevent. The one module whose names _are_ read is a
  package a schema key points at, because there the runtime reads them first --
  the entry after next.
- **...and a module that declares one is warned about, because help used to print
  it and nothing routed it.** SIG-316. `commands/list.ts` saying `name: 'list, ls'`
  answered to `list` alone -- `mycli ls` was `Unexpected argument "ls"`, from
  source, under `dev.ts` and after a build -- while `mycli help list` printed
  `Alias: ls`. Reproduced over every way a module is reached, and none routes: a
  walked route, a route one level down, a directory's `index`, a declared `path`
  and a `load`. A `default: true` in a module is the silent twin: it is read after
  the module loads, by which time the command was matched by name, so it does
  nothing and says nothing. Help leaves the spelling out (see "The help label is the
  name string's", its last paragraph, in `packages/sigil/src/help/AGENTS.md`); this is the
  half that tells the author, in the file.

  `factsOf(parsed, routedBy)` takes how the module is reached (`RoutedBy`) and
  returns the warnings in `Extracted.routing`, **apart from `diagnostics`**, and
  the reason is who can silence them. `moduleFacts()` drops a module's
  `diagnostics` when the placeholder already declares a `desc`, because those are
  about what help shows before the module loads and the placeholder answered that.
  A module's `alias` does not start to route because the placeholder has a `desc`,
  so these are never dropped. `RoutedBy.name` is the file or directory name of a
  walked route, and for a schema entry the placeholder's name string with its
  `alias` property joined on: everything argv matches before the module is read.
  Only what **differs** from it is reported -- `name: 'list'` in `list.ts` repeats
  the route and says nothing wrong, `default: true` repeats a placeholder that
  says it too (`RoutedBy.default`), and a warning that fires on correct code
  teaches people to ignore warnings -- compared as spellings, so a `!` or `@`
  prefix and an inline `<argument>` do not count, a spelling written twice is one,
  and `default: false` is not `default: true`. A property written as `undefined`
  is not declared, as `placeholderRouting()` and the runtime read it, and shares
  that helper (`isUndefined()` in `literals.ts`). A value the source does not hold
  (`name: spelling()`, `alias: names`, `default: flag`) is reported, since nothing
  says it matches. A caller that does not say how the module is reached gets no
  warning, which is `extractCommand()` without a `routedBy`, and a tree resolved
  with `facts: false`.

  **Two places say nothing on purpose.** A **package a key's value is the path
  of** (`commands: { foo: './pkg' }`) is imported when the schema is built and
  names itself, so from source its module's own `name` and `alias` are what route
  and the key is not: warning there is wrong, and following the advice loses the
  spellings that work. `keyedPackage()` in `discover.ts` reads it before
  `routedByPlaceholder()` is reached, and bakes those names (SIG-332, the entry
  below). Only the string value is exempt: `registerCommandPackage()` is reached through
  `commandAtPath()`, which a key's string value or an unnamed path goes through
  and an object's `path` property does not -- that is imported as a file, a
  directory there is refused (`Directory import ... is not supported`), and a
  package is checked like any other module. A `load` is a function and is no more a
  package than the object form. And a
  **directory's `index` module** gets advice that names the _directory_
  (`RoutedBy.index`): pointing a key at `db/index.ts` is one command with none of
  `db`'s subcommands, so `database migrate` would stop working. Its `default: true` is told there is
  no spelling for it, rather than a `path`: only a string value walks a directory
  and a string cannot carry `default`, while `{ db: { path: './db', default: true } }`
  crashes from source on the directory import
  (`NO_WAY_TO_DEFAULT_A_DIRECTORY`; a _walked_ directory's `index` is told to use
  its parent's `commands.json`, which can say it -- see the entry below). What is **not
  checked at all**: a package a directory walk finds (`tree.ts` takes its
  description from the manifest and does not read the module), and the routes under
  a directory a schema points at by key (`dd: './commands/dd'`; the build reads
  its `index` and not what is beside it).

  The advice for a module a schema points at is one sentence,
  `DECLARE_ON_THE_ROUTE` in `extract.ts`: declare the spelling on the schema key
  that routes it (`commands: { 'list, ls': './path/to/this-file' }`). A **walked**
  module has no schema key, so since SIG-324 it is told to use the `commands.json`
  beside it instead, with the entry that says it --
  `` `{ "list": { "alias": ["ls"] } }` `` -- through `declareIn()`, which
  `RoutedBy.manifest` turns on. `tree.ts` sets it for every walked route, naming
  the file the level has (`commands.jsonc` where that is the spelling) or
  `commands.json` where it has none, and joins the entry's own `alias` onto
  `RoutedBy.name`, so a module repeating what the file already routes is
  silent. A walked directory's `index` is pointed at its parent's file, which
  can make it the default where a schema key cannot. An alias declared there
  routes and stays out of help, as the `alias` property does; a spelling help
  shows still needs a name string on a schema key. A warning and not an error,
  because the app runs: the declaration is just ignored by routing.

- **A package a schema key points at is named the way the runtime names it, and
  refused where its names cannot be read.** SIG-332. `commands: { foo: './pkg' }`
  over a directory with a `package.json` is imported when the schema is built
  and registered as `cmd.name ?? packageRouteName(pkg)` -- the manifest's name with its scope off, refused if no route may have it, by the one function both sides call (`registerCommandPackage()`; "A
  package names itself, wherever it was found" in the root `AGENTS.md`), so from
  source a module saying `name: 'lazy, lz', alias: 'pk'` ran as `lazy`, `lz` and
  `pk`, and `foo` was `Unexpected argument`. The build baked the key, so the built
  app answered exactly the other way round. The runtime's rule is the recorded
  one, so the build moved: `keyedPackage()` in `discover.ts` reads the package
  through `readPackage()` (the runtime's, so the entry is the manifest's
  `exports` or `main` rather than whatever `index` sits beside it), keys the tree
  by the module's literal `name` or else the manifest's, and reads the module's
  `alias` and `default` through `placeholderRouting()` -- this module _is_ the
  declaration the runtime registers, so it is read as one. The key is not a
  spelling. `desc` is the module's, else the manifest's `description`, which is
  the runtime's order and the reverse of a _walked_ package's (described from its
  manifest because its module is not imported).

  Where the build cannot read those names it **refuses**, as it refuses a walked
  `commands/` that is a package: a computed `name`, `alias` or `default`; an
  accessor or method for one; a spread or a computed key in the export, either of
  which can carry one; a default export it cannot read; neither the module nor
  the manifest naming it; and a manifest the runtime itself refuses. A warning
  would ship an app that routes differently from source, which is the one
  divergence nobody can debug. Making the key win at runtime was the other way to
  agree and was not taken: it changes what every app that already points a key at
  a package answers to. Covered by `a package the schema points at answered to its
  own name from source and to the schema key once built` in
  `test/build-command.test.ts`, which runs both and compares, and by the
  `package-names` fixture for the refusals.

- **The build reads a routed directory's `commands.json` through the runtime's
  reader and bakes it.** SIG-324. `readRoutes()` reads the file out of the
  listing it already has and applies each entry to its route, so `tree.ts`
  receives routes with `desc`, `hidden`, `alias` and `default` already on them
  and prints them through `generate.ts`'s existing `alias` and `default` fields
  (SIG-315's) -- which is what makes an entry's alias or default route after a
  build exactly as from source. No second reader, so no second wording: a file
  that is not JSONC, a property of the wrong type, both spellings in one
  directory or two defaults throw out of `readRoutes()`, which `walkCommandDir()`
  turns into an error diagnostic, with the runtime's own message. An entry's
  `desc` beats the lifted one (and drops a lifted `descTranslated`, since the
  entry is prose), and a route with no entry, or an entry with no `desc`, keeps
  the lift -- the settled fallback. When an entry has a `desc`, the module's own
  pre-load diagnostics are dropped, which is `moduleFacts()`'s rule for a
  placeholder with a `desc`; its routing warnings are not. What the runtime
  ignores is a warning here, naming the file and no line: an entry naming no
  route (`DirectoryRoutes.stale`), saying which alias does not route, and a
  property that is none of the four (`RouteManifest.unknown`). `commands.json` is
  read from the _app's_ tree, so nothing in this repository's own build reads
  one; were the toolchain to grow one, it would sit under `src/**`, which its
  `build.inputs` already hash. The build does not walk the routes under a
  directory a schema points at by key (`dd: './commands/dd'`), so a
  `commands.json` there is read from source and not by the build -- the same
  pre-existing gap the SIG-316 entry records for their modules, and not
  settled here.

- **...but a _placeholder's_ `alias` and `default` are carried, because the same
  rule is what requires it.** The runtime reads both off the placeholder when the
  command is registered, which is before any module could be loaded, and a built
  app's baked tree is the only declaration it has -- so `alias: 'del'` ran the
  command from source and was `Unexpected argument "del"` after a build, with
  `hidden` from that very placeholder surviving. Two different things were
  being called "the alias": the module's, known only after the load and so
  rightly left out, and the placeholder's, known to the build as plainly as its
  `desc` and not baked for no reason but that nobody had asked. `readCommand()`
  in `discover.ts` reads them through `placeholderRouting()`, `generate.ts`
  prints them, and nothing about what help, completion or the markdown reference
  list changes: the `alias` property is resolved and not offered in a build
  exactly as from source (SIG-225, SIG-229). A string and a list of strings are
  both read, printed as a list since the runtime reads a string as a list of one;
  one that is computed is a warning naming the command, because a missed alias is
  a spelling that cannot be reached rather than a command listed wrongly, and it
  is all-or-nothing for a list for the reason a partly readable list says nothing.
  Covered by `a command whose placeholder declares an alias` in
  `test/build/bundle.test.ts`, through a real bundle.

  **A placeholder's `name` is carried too, by being the tree's key.** The runtime
  lets a `name` on the declaration win over the key it was written under, so
  `remove: { name: 'remove, rm', path: ... }` is registered as `remove, rm` and
  `rm` routes from source (and `purge pg`, `@zz, clear`, `!hid, hx` the same;
  probed). `placeholderName()` keys the baked tree by that string and does not
  parse it: the built app's own `initCommand()` reads the name-string rules, which
  is why none of them is written down a second time here. The advice a warning
  gives is per property (`advice()` in `discover.ts`): "declare it in the command's
  module" is right only for what a module's merge supplies -- `run`, `options`,
  `args`, `examples`, `format`, `help`, `hooks` -- and wrong for anything that
  routes, since a name or an alias declared inside a module does not route.

  Which spelling of `name` is read is the runtime's, the **last** (SIG-433), and
  a `name` the build cannot read is **refused**, where an `alias` or a `default`
  in the same position is a warning. `placeholderName()` called
  `plainProperty()`, which answers with the first plain spelling and skips
  spreads, so `{ name: 'first', name: 'second' }` was keyed `first` where the app
  answers to `second`, and `{ name: 'early', ...named }` was keyed `early` where
  `named` says `later` -- built, `later` was `Unexpected argument` and `early`
  ran, under a build that reported success and warned about every key but this
  one. `placeholderIdentity()` reads it through `placeholderSpelling()` now, like
  the other keys the tree takes off a placeholder. The severity is the
  difference: an `alias` the build does not bake leaves a spelling unreachable
  and says so, which is the built app being less than the app, and a `name` it
  guesses is the built app being a **different** app, with the command it routes
  to under another name. Nobody can debug that, because nothing fails: the
  command is simply not there. What is read and what is refused is the entry
  below, "A name and a module the build cannot read are refused", which covers
  `name`, `path` and `load` together because they fail the same way.

  A literal of the **wrong type** is not that case and fails the build:
  `alias: 42`, `['del', 42]`, `alias: null` and `default: 'yes'` throw
  `Expected alias in "remove" command to be a string or list of strings` (and the
  boolean one) from source on every run, so a build that warned and carried on
  would turn an app that cannot start into one that does. `undefined` is read as
  the runtime reads it, as not declared. Only a value the source does not hold --
  an identifier, a call -- is "computed", and only that says so.

  "Wrong" means the source settles a type **and it is not the one the property
  takes**, which is why `literalType()` answers with a type rather than a yes or
  no. The first version asked only whether the type was known, and took any
  operator over a literal for a literal: so `default: !0`, which is `true` and is
  registered as the default from source, failed the build as not a boolean, and
  `void 0` anywhere, which the runtime reads as not declared, failed it as the
  wrong type -- the reverse of what the rule is for. Found by review. An operator
  decides its result's type whatever it is applied to: `!` is a boolean, `void`
  is `undefined` (and so absent, as the identifier is), `typeof` is a string, and
  `-`, `+` and `~` are numbers. So `default: !flag` is a boolean whose value is
  not in the source, and is "computed", not wrong; `!0` and `!1` are read as the
  booleans they are.

  **A module's own alias is refused too, and a name string's is not (SIG-703).**
  `factsOf()` reads the literal `alias` of a command module a placeholder or a walk
  routes to and fails the build or the check on one `invalidAlias()` refuses, as
  `placeholderRouting()` does for the placeholder's -- the runtime throws on it when
  the module loads. Recorded with its limits, and with the decision that a name
  string's aliases stay outside the rules, under SIG-703 in
  `packages/sigil/src/parser/AGENTS.md`.

  **The spelling read is the one the runtime registers, which is the last.**
  SIG-430. `placeholderRouting()` took `alias` and `default` through
  `plainProperty()`, which answers with the **first** plain spelling and skips
  spreads, while the runtime registers the object the literal ends up as. So
  `{ default: 'yes', default: true }` and `{ alias: 42, alias: 'rm' }`, which
  start from source, failed the build with the wrong-type errors above, and
  `{ alias: 'del', ...base }` and `{ default: true, ...off }` baked `del` and
  `true` where the app answers to `base`'s alias and runs no default -- all four
  reproduced, from source and built. Both keys are now read through
  `placeholderSpelling()`, the function `placeholderFacts()` reads `desc` and
  `hidden` through, so the four keys a placeholder bakes cannot disagree about
  which spelling runs: the last spelling, `undefined` being not declared, and an
  accessor read as computed and a method refused, as the runtime refuses a
  function for either key. A spelling a later spread or computed key may
  replace, and a key spelled nowhere that a spread may carry, are unknown --
  asked through SIG-421's `mayCarry()`, `lastReplacing()` and
  `unspelledCarrier()`, with literals read and expressions not evaluated -- and
  are a **warning** with nothing baked, the severity a computed `alias` already
  had, since the outcome is the same; never an error, since the value that runs
  may be a fine one. What is unknown shrank afterwards (SIG-433, SIG-434): it is asked
  of `flatten()`'s list, so a spread of an object literal and a computed key
  written as a string are read for these keys too, and a conditional or a logical
  expression of literals is what its arms carry. The warning stands for what is
  still unread -- a name, a call, a member. "Nothing baked" is exactly what the warning says it is: the
  built app answers to no alias of that property and does not take the command
  as the default, so it differs from source only where the spread or the key
  really carries one. `plainProperty()` itself is unchanged, because its other
  callers read a `commands`, a `path`, a `name` or `settings`, and changing what
  it returns is not this entry's to decide. `keyedPackage()` never reaches the
  new branches, since it refuses any spread or computed key in a package's export
  first; it does now read a key written twice there by its last spelling too. A
  `commands.json` entry already agreed, and needed nothing: the runtime and the
  build both read it through `readRoutes()`, which is `JSON.parse`, and that
  keeps the last of a duplicated key -- probed with `"alias": 42, "alias": "del"`
  both ways round. Covered by `read a placeholder's alias and default from their
  first spelling ...` in `test/build/discover.test.ts`, which asks `main()` what
  it refuses over the same schema, and by its built-against-source twin in
  `test/build-command.test.ts` over `discover/placeholder-spellings`.

  **A name and a module the build cannot read are refused, rather than guessed
  at.** SIG-433, SIG-434. The three keys that decide which command argv matches
  and which module a built app holds -- `name`, `path` and `load` -- are read by
  `placeholderIdentity()` from the last spelling, off the list `flatten()` makes
  of the literal, and anything it cannot read fails the build. Both tickets were
  one defect: `placeholderName()` and `moduleSpecifier()` asked `plainProperty()`,
  which skips spreads, so the built app routed by a spelling the app does not,
  or -- `{ desc: 'carried', ...pathed }` with `const pathed = { path:
  './commands/three.js' }`, which runs `three.js` from source -- bundled no
  module, matched the command, found nothing to run, printed help and exited 0,
  with the build reporting success. `load`, a computed key (`{ [key]:
  './x.js' }`) and a `path` that is an expression (`join(import.meta.dirname,
  ...)`, the shape `demos/parser/11-dispatch.js` writes) are the same defect.

  **What is read** is literals, and a literal is read rather than evaluated:

  - The **last** spelling of a key, `undefined` being not declared. `{ path:
    './a.js', path: './b.js' }` bundles `b.js`, as the runtime runs it.
  - A spread of an object literal is what the literal holds, recursively --
    `...{ path: './a.js' }` is `path: './a.js'` -- and a computed key written as a
    string, `['path']`, is `path`. `flatten()` in `literals.ts` makes that list
    and `placeholderSpelling()` reads it for **all seven** keys the baked tree
    takes off a placeholder, so `desc`, `hidden`, `alias` and `default` agree with
    these three, and `...{ alias: 'x' }` is baked where it used to warn.
  - A conditional or a logical expression is what its arms can carry, so
    `...(on && { hidden: true })` and `...(on ? { hidden: false } : {})` carry
    `hidden` and nothing else, and `[Symbol.for('meta')]` is never a string key.
    `mayCarry()` says which keys.
  - What a command **module** spells is read the same way: `factsOf()` lifts a
    `desc` and a `hidden` off `flatten()`'s list too, so `export default {
    ...{ desc: 'x' }, run() {} }` lifts `x` and no longer reports a spread "that
    may carry a desc this cannot see". `warnUnbaked()` reads it as well, so an
    inline `run` inside `...{ }` or under `['run']` warns as one written plainly
    does. One definition of what an object literal spells, asked wherever it is
    asked.
  - A `path` that is a string literal, and a `load` that is an arrow returning a
    literal `import()` -- `async` or not.

  **What is refused**, with the one-line fix for each, and always with the
  command and the file and line:

  - An **identifier, a call, a member or an import** spread, or a computed key
    that is not a string, where it may carry a key the placeholder does not spell
    after it, or may replace one it does: spell `name`, and one of `path` or
    `load`, literally, after the last spread or computed key -- never both of the
    last two, which is refused below. One error per placeholder, naming every key
    the spread blocks. A name is resolved to the literal it was declared as only
    behind the guard in the entry below (SIG-440); every other name is refused, and
    so is a `const` that guard gives up on.
  - A **`name` that is not a string literal** -- a template with a substitution,
    a call, an identifier -- and an **accessor** `name`: write it as a string
    literal. A computed `name` was a warning that routed the built app by the key,
    and a package's has always been refused (SIG-332).
  - A **`path` that is not a string literal** (`join(...)`, shorthand `{ path }`,
    `path: p`, a template with a substitution), a **`load` that is not an arrow
    returning a literal `import()`** (a block body, a function expression), and an
    **accessor or a method** for either: write `path: './x.js'` or `load: () =>
    import('./x.js')`. Unread, the build bundled no module and said nothing.
  - **`path` and `load` together**, in the runtime's own words (`Cannot combine
    "load" with "path"`): one is the module and the other would never be.

  A module that is spelled, that nothing replaces and that reads decides, and the
  other key beside it is not asked about: `{ ...base, name: 'x', path: './a.js' }`
  builds although `base` may carry a `load`. That is a divergence left on
  purpose. From source the runtime refuses the pair (`Cannot combine "load" with
  "path"`) wherever `base` carries a `load`, which is loud and is not the silent
  kind this is for -- but only wherever: a `base` that carries `load` on one code
  path, `lazy(process.argv.includes('--lazy'))`, starts fine for `x` and fails
  only for `x --lazy`, while the built app runs the `path` for both. Refusing
  every spread beside a spelled module would refuse the commonest shape there
  is, and the decision stands. Said once, here, since
  `p-settled-after-load-spread` in the review of the ticket was the case that
  asked.

  Why an error and not the warning an `alias` gets: an `alias` the build leaves
  out leaves a spelling unreachable, and a `desc` leaves a command listed by name
  alone -- each is the built app being less than the app. A name or a module the
  build guesses is a different app, and the failure is the worst kind, an app
  that runs and does the wrong thing. It is the refusal the build already gives
  everywhere it can see that coming.

  What the refusal newly turned up is every placeholder with a spread or a
  computed key it cannot read that does not spell its `name`, `path` and `load`
  after it. Four tests of `desc`, `hidden`, `alias` and `default` spread a name to
  show what happens to those, and they leave the one refusal each is owed out of
  what they assert (`withoutPlacement()` in `test/build/discover.test.ts`, which
  names the commands and fails if one of them is not refused);
  `discover/placeholder-spellings` spelled `name` after its spreads, until SIG-440
  made that unnecessary for a `const` nothing else touches. No example, no
  demo and no command of the toolchain is refused: `pnpm build` and a build of
  each example under `examples/` were run against it. Covered by `read a
  placeholder's name ...` and `read a placeholder's path and load ...` in
  `test/build/discover.test.ts`, and built against source by
  `test/build-command.test.ts` over `discover/placeholder-names` (builds, and the
  built app answers as source does), `discover/placeholder-refused` (every
  refusal in one app) and `discover/placeholder-single` -- one placeholder with
  one thing wrong per file, built with `--entry`, so the exit code alone says
  which refusal it was and a refusal that is only a warning cannot hide behind
  another error.

  **A spread of a name is read when the name is a `const` nothing else touches,
  and refused as above when it is anything else (SIG-440).** `{ ...base, path:
  './a.js' }` with `const base = { hidden: true }` was refused, and the fix it
  asked for -- spell `name` after the spread -- said nothing the key did not
  already say. `sealedObject()` in `bindings.ts` is the one place that decides, and
  `flatten()` takes it as an optional resolver, so the seven keys, the module lift
  and `warnUnbaked()` all read one list and cannot disagree about which spread was
  resolved: a resolved spread is the literal's own members, in place, and
  `mayCarry()`, `lastReplacing()` and `unspelledCarrier()` -- which only ever see
  that list -- needed no signature change. The module is what `flatten()` is
  handed rather than what those three are, which is where the ticket's scope said
  to thread it and is a smaller change for the same effect. Callers with no module
  to ask (`update-check.ts`) pass nothing and read a name as a spread, as before.

  What it gives a name is **only** a reading, and a wrong one is the SIG-433/434
  divergence, so it is the conservative half of every question. The binding has to
  be a `const` of the module's own that is **not exported**, **bound exactly once
  in the whole file** (a parameter, a block `let` or a function of the same name
  anywhere gives it up, since the walk has no scope tree to say which a use means,
  the rule `importBindings()` gives its own names), initialized with an object
  literal itself -- not a call, not `command({ ... })`, which `bindingObject()`
  alone looks through for the `desc` lift -- whose members are properties a spread
  copies as they read: no accessor, no `__proto__`, no computed key that is not a
  string, no array or object literal as the value of a key the build reads -- a
  spread is a shallow copy, so `{ ...base }.alias.push('x')` writes the const's own
  array without the name ever being assigned, which review found; and which keys
  that is is the entry below (SIG-725) -- and no spread of anything but a literal, so
  a spread of a spread is refused rather than resolved twice. A module with a
  `with` statement or a direct `eval` gives every name up, and so does a spread
  textually above the declaration (a `ReferenceError` from source). And the name
  may occur **nowhere** but its declaration and as the operand of an object spread: an assignment, a member
  assignment (`base.path = ...`), a call argument (`Object.assign(base, ...)`,
  `mutate(base)`), a closure, an export, a member read, an array spread and a type
  query are all the same answer, because each is a use the build cannot follow and
  one of them might write. That is more than the writes -- `base.hidden` read is
  harmless -- and it is the cheap side to be wrong on: an app answers a refusal by
  spelling the key, and a read is the one occurrence worth refusing for the
  simplicity of the rule. The whole tree is read rather than the code after the
  declaration, since a function declared above it can be called below. The cases
  that are refused are a list in `test/build/sealed-binding.test.ts`, one line
  each, so the next one is a decision somebody makes.

  **The `desc` lift gets the resolution and not the mutation guard on its _own_
  binding.** `export default cmd`, where `cmd` is a `const`, is `bindingObject()`'s
  and stays what it was: the default export _is_ a reference to the name, so the
  guard above would give up on every module this repository writes
  (`--isolatedDeclarations` makes that the only shape), and a mutation there costs
  a `desc` warning that was always the severity of that read. What the lift does
  get is the spread resolution, since it asks `flatten()` the same question as a
  placeholder: `export default { ...base, run() {} }` with a guarded `base` lifts
  `base`'s `desc` and no longer reports a spread "that may carry a desc this
  cannot see". One rule for a spread, and the older looser one only for the export
  that cannot be guarded. Covered by `test/build/sealed-binding.test.ts` (the
  guard, one line per refusal), `read a spread of a const that is only ever
  spread ...` and `refused a spread of a const that something else can change ...`
  in `test/build/discover.test.ts`, and built against source by
  `test/build-command.test.ts` over `discover/placeholder-sealed` (the natural
  shape, all seven keys, built and source agree) and three more files of
  `discover/placeholder-single` -- `name-mutated`, `path-passed` and
  `load-captured` -- each a const the guard must give up on. The consts the older
  refusal tests spread are `let` now, so they still describe a spread the build
  cannot read; `discover/placeholder-spellings` is the natural shape again.

  **Only the keys the build reads keep a const refused for an array or an object,
  a resolved member is placed at the spread, and a routed module and a nested
  `commands` are read through the same list (SIG-725, SIG-726).** The refusal of
  an array or an object value was written for the one key that review found it on,
  `alias`, and applied to every key -- so the commonest shared base there is, one
  carrying `options`, was refused for a danger it cannot have. A shared array or
  object matters only where the build **read what it held**, since that is the
  only way a mutation through a copy makes a baked value wrong. What is read as a
  value is the keys of a placeholder, `PLACEHOLDER_KEYS` in `literals.ts` (seven when
  this was written, eight since `passthrough`, SIG-1003),
  and `commands`, which is walked into; `options`, `args`, `examples`, `hooks`,
  `run` and custom data are named by `warnUnbaked()` and never looked inside, so
  `holdsReadObject()` in `bindings.ts` asks only those and `commands`. That the list is
  complete was checked rather than assumed, by reading every consumer of a
  resolved list -- the placeholder reads, `factsOf()`'s `desc` and `hidden`,
  `unroutable()`, `warnUnbaked()` and the nested read, which are the only callers
  handed a resolver -- for a value they follow: `warnUnbaked()` reads a key's
  presence, which a copy fixes at the spread and no mutation of a nested value
  changes, and none of the others reads inside an `options` or an `args`. A key
  the build starts reading is a key added to that set, and the test that lists
  the keys is what says so. `desc: []` and `name: {}` are refused as well though
  a runtime refuses them too, since the question asked is what the build reads and
  not what is plausible. A schema module could not hold a `commands` object in a
  const at all -- it was read as a second schema -- so that refusal was asserted
  on the guard and not through a build; it is driven through one now, by
  `commands-held` in `discover/placeholder-single` (SIG-728, the entry below).

  **A member read off a const is a copy placed at the spread.** `flatten()` used
  to hand back the const's own nodes, so a diagnostic about a resolved member
  pointed at the declaration at the top of the file, and `placeholderIdentity()`'s
  `at`, which takes the earliest position of everything it quotes, reported the
  declaration whenever one was quoted. The line the author changes is the spread,
  so every node under a resolved member is a copy whose `start` and `end` are the
  spread's (`relocated()` in `literals.ts`), the property, its value and anything
  inside the value alike, because which of them a message names differs by key.
  A copy and not a move: the trees are shared by every pass and never written to,
  and one const is spread by many commands. Nothing that reads a placeholder's
  member slices the source by a node's span, so the span is a position and nothing
  else -- which is the thing to check before a reader that does is handed a
  resolver.

  **A routed module's `name`, `alias` and `default`, and a placeholder's nested
  `commands`, were read off the properties written in the literal and nothing a
  spread carried.** `unroutable()` and the nested read used `plainProperty()`,
  which skips every spread, so a `{ ...base, run }` whose `base` carried an
  `alias` was said nothing about although the runtime reads it, and a
  `commands: { old }` written before `...{ commands: { fresh } }` baked `old` for
  an app that runs `fresh`. Both read `spellingOf()` now -- the function the seven
  placeholder keys read, moved to `literals.ts` so there is one -- over
  `flatten()`'s list with the same resolver. Two decisions, and neither is the
  error a placeholder's `name` gets:

  - **A spread or computed key it cannot read is a warning in a routed module.**
    A module is loaded only after argv has matched its route, so a `name`, an
    `alias` or a `default` in it routes nothing in the app and nothing in a built
    app; the two agree and no build is wrong, which is the difference from a
    placeholder's `name`, where a guess is a different app. So it is the shape the
    placeholders use for "may carry", a warning naming which of the three a spread
    may set that the module does not spell -- or spells before it, which it may
    replace -- and asked of each spread for what it can carry, every one of them,
    so a conditional that can only carry an `alias` is not said to carry a `name`
    and two spreads each say all they may set. A refusal would
    fail builds that are correct, on every routed module that spreads a mixin it
    cannot read. The cost is one more warning at a spread that `factsOf()` already
    warned about for `desc`, at the same position.
  - **The same shape for a placeholder's `commands`**, through `readSpelled()`: a
    spread that may carry the subcommands is a warning and **nothing is baked in
    their place**, as for `alias`. One that may replace the ones written is a
    warning too, and **what is written is baked**, which is the one place this
    differs from `alias`: a mixin that carries no `commands` is the usual one, and
    a built app without subcommands the app has is a worse way to be wrong than
    one with the ones it was written with, which is also what it did before --
    but only for a value the build reads, an object literal: `commands: undefined`
    beside a spread is the question of what the spread carries. It
    is a warning because the divergence is a built app with different commands
    than the app, which `warnUnbaked()` already says for every other key it drops
    and which SIG-320 is for. It is newly said for a placeholder with a spread the
    build cannot read and a name and module spelled after it, which was silent --
    a warning each, in the shape of the `desc`, `hidden`, `alias` and `default` it
    already gets. None of the toolchain's own commands or the examples gains one,
    which was measured by `sigil check` over each.

  `holdsReadObject()` asks what each reader asks. The nested `commands` read looks
  through a one-argument call, so `commands: command({ ... })` is as refused as
  the literal it wraps; no other key's does, and a `desc: t({ ... })` shares
  nothing the build reads, so it is not refused.

  Covered by the guard's list in `test/build/sealed-binding.test.ts`, `read a spread
  of a const carrying options ...`, `pointed a refusal about what a const carried at
  the spread ...` and `read a placeholder's nested commands through its spreads ...`
  in `test/build/discover.test.ts`, `through a spread` in
  `test/build/extract.test.ts`, and built against source by
  `test/build-command.test.ts` over `discover/placeholder-sealed` (a const carrying
  `options` and `args` builds and answers as source does), `alias-pushed` in
  `discover/placeholder-single` (a shared array written through a copy, still
  refused) and `discover/placeholder-routed`.

  **A `const` that is only a shared base is a part of the schema that spreads it,
  and is not a second schema (SIG-728).** The schema was the outermost object
  literal spelling `commands`, or `locales` for the catalogs, so a base holding
  one and spread into a schema that spells its own was counted as one: `sigil
  build` said `found 2 schemas in this module` and read no commands, and the
  catalog check took the first literal found, which is the base. `schemasWith()` in
  `bindings.ts` is the one rule for both readers -- `outermostWith()` is gone, with
  no caller left, rather than changed -- and it does two things. It claims an
  object through `flatten()` and the same resolver as every other read, so `{
  ...base, run() {} }` with a sealed `base` holding `commands` is a schema, as it
  is to the runtime; and it leaves out a literal that is **the initializer of a
  `const` named nowhere but as an object spread's operand, where that spread is
  inside another literal it found**. The schema is then read through
  `lastPlain()`, the last plain property of `flatten()`'s list, so `commands`,
  `baseDir` and `locales` come from a sealed base when the schema does not spell
  them and the last spelling wins when it does -- `plainProperty()` took the
  first, which for a key written twice is the one the runtime does not read.

  What is left out is decided by the occurrence half of `sealedObject()` alone
  (`onlySpread()`, split out of it) and **not** by what the const holds. That is
  what lets SIG-725's refusal be driven through a build: a base whose `commands`
  is an object literal is not read through, so the spread of it in a placeholder
  is refused as any spread the build cannot read is, and the const that carried it
  is no longer a second schema in the way. Said exactly, because "keeps today's
  behaviour" is three answers:

  - **Two literals that each spread one sealed base are two schemas**, where the
    base alone used to be read: both claim the key through it, which is the
    ambiguity the warning is for, and the old answer was the base, which is
    neither of them.
  - **A const the build cannot show is only spread** -- a `let` or `var`, an
    exported `const`, a name bound twice, one assigned, passed to a call, captured
    or read by a member -- **is still a schema of its own**, and a module with it
    and a second literal still says `found 2 schemas` and reads nothing. The
    catalog check took the first literal, which is the base, until SIG-737 gave it
    the same rule: it says `found 2 schemas` too and checks nothing (the entry on
    SIG-737 and SIG-738 below).
  - **A const that is only spread but whose content is not read** -- an object
    literal under `commands`, an accessor -- is left out when it is spread inside
    a literal that has the key **and every spread of it is inside a literal
    found**, and what spreads it reports the spread: a placeholder gets the refusal
    or the warning it always gets for a spread it cannot read, and a schema that
    spells `commands` or `locales` **before** such a spread gets a warning that the
    spread may replace it, since the app runs the last and the build read the one
    written (review of SIG-728 found the build baking `stale` over a `real` with
    nothing said, once the two-schemas warning no longer covered it). Before, the
    module said `found 2 schemas` and nothing at all was read, so no such report
    was ever made. The warning is new for any schema with a spread it cannot read
    after its `commands`, an imported mixin included, which used to read the
    written one in silence. A base that is spread **nowhere** inside
    a literal that has the key stays the schema -- including `{ ...base, run() {} }`
    over a base holding an object-literal `commands`, which does not spell the key
    itself and cannot be seen to carry it, so `base` is read directly as it was.

  `locales` is **not** in `holdsReadObject()`'s set, which is a decision and not
  an oversight: that set is the keys whose value the build _bakes_, since a wrong
  read of one is a built app that differs from the app. A catalog is read for the
  check and for the files the clean guard keeps, and the bundler follows the
  literal `import()`s itself, so what a mutation through a copy of a shared
  `locales` could cost is a check that is wrong about a catalog, and an object
  literal of loaders is the only shape `locales` has -- adding it would make the
  commonest shared base unreadable for a danger that cannot reach a built app.

  Covered by `the schemas a module has once a shared base is not counted as one` in
  `test/build/sealed-binding.test.ts`, `read the schema that spreads a shared base
  ...`, `read a baseDir a sealed base carries ...`, `read what a base spread inside
  a placeholder holds ...` and `kept reading ... as a schema of its own` in
  `test/build/discover.test.ts`, `through a shared base spread into the schema` in
  `test/i18n.test.ts`, and built against source by `test/build-command.test.ts` over
  `discover/shared-base` (`override`, `path` and `locales`, each compared with the
  app run from source) and `commands-held` in `discover/placeholder-single`.

  **What may set a key of the schema, or replace one, is decided by what the
  build can see in a spread and in an accessor (SIG-729, SIG-730).** Three
  decisions, all in the question "may something later change what I read", and
  each through the one definition rather than beside it.

  - **A spread the build cannot read may carry a `baseDir`, and the check says
    that rather than that there is none (SIG-729).** The relative-`commands`
    warning asked `lastPlain()` and said `the schema sets no "baseDir"` whenever
    it found none, so `{ ...base, commands: './commands' }` with an unsealed
    `base` -- a `let`, an import, an exported `const`, a call -- was told it sets
    none while the runtime reads one through the spread. It asks `spellingIn()`
    now, with computed keys counted: a spelling of any kind is a `baseDir` (an
    accessor included, which the runtime reads and `lastPlain()` skipped), and
    where there is none -- or the last is `baseDir: undefined`, which is none, as
    it is to the runtime -- and a spread or a computed key after it may carry one,
    the warning says `a spread in the schema may carry a "baseDir" this cannot
    see`, at the first such spread, with the same fix, written after the last of
    them. A spread of a same-module `const` that visibly holds no `baseDir` (the
    rule below) is not one that may carry it. "Sets no `baseDir`" is kept for a
    schema nothing in can carry one. A `baseDir` written before a spread still
    counts as one -- what the spread may replace it with is not a reason to say
    there is none.
  - **An accessor or a method written after a plain `commands` or `locales` is the
    spelling that runs, and the build says so (SIG-730).** `lastPlain()` skips it
    by design, so `{ commands: './x', get commands() { ... } }` read `./x` and
    reported nothing, and `spellingOf().replaced` never saw it because it asks
    about a later spread or computed key and the accessor is the last spelling of
    the key rather than something after it. `spellingOf()` answers `shadowedBy`
    -- the accessor or method, where a plain spelling was written before it --
    and the two readers that use `lastPlain()` (the schema's `commands` and its
    `locales`) warn on it in the shape they use for a spread, worded for what it
    is: `an accessor or a method of the same name, which replaces it`, with no
    `may`, because it does. What is read is still the plain value, as it is for a
    spread. `replacerPhrase()` says it, so the two messages cannot disagree. The
    placeholder readers needed nothing: they read `spellingOf().declared`, which
    is the accessor, and each already refuses or warns about an accessor under
    its own key (`name`, `path` and `load` refused, `alias` and `default`
    warned, a nested `commands` named by `warnUnbaked()`). `mayCarry()` is
    unchanged for the same reason -- an accessor is a spelling, not something
    that carries -- which also keeps `{ default: true, default() {} }` the
    refusal it was rather than a warning.
  - **A spread of a same-module `const` that visibly holds no such key does not
    replace one, sealed or not (SIG-730).** `lacksResolver()` in `bindings.ts` is
    the question, asked by `mayCarry()` of a spread of a name and so by
    `lastReplacing()`, which is what the schema's `commands` and `locales`, a
    placeholder's keys and a routed module's lifted `desc` and `hidden` all ask.
    It is **per key**, which is what lets it answer for a const `sealedObject()`
    gives up on: a `const` of the module's own, not exported, bound once, whose
    literal spells no such key -- no property, no `__proto__`, no accessor of any
    key (a getter runs when the object is spread, and what it does is not read),
    no spread or computed key that may carry it and no spread of a name at all,
    which is not looked into twice -- and which occurs nowhere but as an object
    spread's operand or as the object of a member access with a **different**
    static key, **and that member is not called**. `mixin.tags.push('x')` cannot
    write `commands`; `mixin.valueOf().commands = x` can, because a called member
    is handed the object as `this` and returns it, as do `mixin.set('commands',
    x)`, `mixin.__defineGetter__(...)`, a tagged template, `new mixin.x()` and
    `(mixin?.valueOf)()` -- refused whatever the key (review found them by running
    them). **Not covered, and accepted:** an accessor inherited from
    `Object.prototype` that a test or a module installs and then runs with the
    const as `this` by a plain read or write (`mixin.late = {}`); it is the
    general case of the `__proto__` exclusion, and nothing a schema module does.
    **A member assignment of that key keeps the warning, and so does a read of it
    and every use the build cannot follow** -- `mixin.commands = x`,
    `mixin['commands'] = x`, `mixin[k] = x`, `delete mixin.commands`,
    `Object.assign(mixin, x)`, `mutate(mixin)`, a closure over it -- which is the
    rule `sealedObject()` already has, cheap side first: the app answers a warning
    by writing the key after the spread. An imported, exported, `let` or called
    mixin still warns, because the build cannot see what it holds. It is applied
    to what may replace a spelling, and to the `baseDir` carrier above, and was
    **not** applied to `unspelledCarrier()` -- the question of what a spread may
    carry for a key spelled nowhere -- until SIG-731, the entry below, which
    moved the refusal a placeholder's `name`, `path` and `load` get for a const
    something writes `path` to from "may carry its name, path or load" to "may
    carry its path". The one visible consequence for an existing test is
    `refused a spread of a const that something else can change`: a const only
    ever written `path` to no longer leaves a placeholder's `alias`, written
    before the spread, unknown.

  `sigil check` over `packages/cli` and every example under `examples/` was run
  against it and gained no warning and lost none -- there were none to lose.
  Covered by `what may set the baseDir, or replace the commands, of a schema` in
  `test/build/discover.test.ts`, `an accessor after the locales` and `a spread of a
  const that visibly holds no locales` in `test/i18n.test.ts`, `a spread of a const
  that visibly holds no such key` in `test/build/extract.test.ts`, and built
  against source by `test/build-command.test.ts` over `unsealed-basedir`,
  `getter`, `lacks` and `mutated` in `discover/shared-base`: the first agrees with
  source, the second and fourth are apps whose built form differs from the app
  and so are held to the warning, and the third agrees with source and says
  nothing.

  **A spread that visibly lacks a key carries it nowhere, a getter-only `commands`
  is the unbaked warning, and `baseDir: null` is none (SIG-731, SIG-732,
  SIG-733).** Three follow-ups of the entry above, each in the question it was
  left asking.

  - **`unspelledCarrier()` takes the `lacks` resolver, so the carried side and
    the replacing side are one answer (SIG-731).** `spellingOf()` hands it
    `lacksResolver()` and `factsOf()` does for the module lift's `desc`, so a
    spread of a same-module `const` that visibly holds no `name`, `path` or `load`
    is no carrier of it. `{ ...mixin, path: './x.js' }` with `const mixin = {
    tags: ['a'] }` and `mixin.tags.push('b')` -- a const `sealedObject()` gives up
    on for the member read -- was refused for a `name` it cannot hold and is read
    now; every placeholder key that goes through `placeholderSpelling()` moves
    with it (`desc`, `hidden`, `alias`, `default`, a nested `commands`), and so
    does the module lift's "may carry a desc". What stays a carrier is what
    `lacksResolver()` keeps, which is the list in the entry above: a member write
    of the key, a called, tagged or constructed member, `Object.assign`, a call,
    a closure, an import, an export, a `let`, a getter, a spread of a name --
    pinned for `name` by `refused a spread of a const put through ...`.
    The messages that change are the ones that quoted the three keys for a const
    that holds only some of them, and each now names what it may carry:
    `alias-pushed` is "may carry its "path"" (its const holds `alias` and `path`),
    `load-captured` is "its "load"", a const only ever written `path` to is "its
    "path"", and a const that holds a `name` array beside `path` is "its "name" or
    "path"". `commands-held` gained a `name` so that it stays the refusal it was
    written to drive through a build: a const holding only `commands` is no
    carrier of the three, and builds with the warning for the `commands` it cannot
    see, which is the divergence that is real.
    **What the refusal used to report and no longer can** (review): it was the
    only thing that said what else the const holds, since `warnUnbaked()` reads
    what `flatten()` resolves and a const `sealedObject()` gives up on is not
    resolved. A const holding `run`, `options` or `hooks` that something reads a
    member of built silently into an app that prints help where the app runs
    `run`. `visibleLiteral()` in `bindings.ts` hands `warnUnbaked()` the literal
    of any same-module `const` whose members are all plain properties, and its
    keys are reported at the spread as a sealed const's are. Round 2 widened it
    from "holds none of the three": the refusal is decided per key and skipped
    for one the placeholder spells after the spread, so a const holding `path`
    that the placeholder respells, or one something merely reads `path` of, was
    neither refused nor reported. A const that is also refused is reported twice
    at worst. A key written to the const later (`shared.options = {}`) is not in
    its literal, and was not reported until SIG-736, the entry below.
  - **A placeholder whose only `commands` is an accessor or a method is
    `warnUnbaked()`'s, and its wording is the right one (SIG-732).** The build
    cannot run a getter, so the built app has none of the subcommands the runtime
    gets from it; the message `declares "commands" in the schema, which sigil
    build does not carry into a built app ... it applies when the app runs from
    source and not after a build, so write it as an object literal of commands`
    says exactly that, for a getter, a setter and a method, and it is the message a path or a
    list of paths gets. A second message for the accessor was not written: it
    would say the same thing in more words, and two messages for one dropped
    property is two to keep in step. Pinned for all three, and built against
    source by `placeholder-getter` in `discover/shared-base` (`x sub` runs from
    source and not built). The same shape on the **schema** was reported as `no
    "commands" found in this module`, and a schema whose only `locales` is one
    was not claimed at all, so `sigil check` said `no problems found`: SIG-734 and
    SIG-735, the entry below.
  - **`baseDir: null` is none, as the runtime reads it (SIG-733).**
    `resolveDeclaredPath()` asks `baseDir ? resolve(baseDir, file) : file`, so
    every falsy `baseDir` leaves a relative path to the working directory --
    measured by running an app with `undefined`, `null` and `''` from a directory
    its commands were not under: all three failed to find them, and with the real
    directory all three ran. A non-string truthy `baseDir` throws from
    `resolve()`, which is the runtime's. `isNoBaseDir()` in `literals.ts` is the
    one definition: `undefined`, and a literal that is falsy -- `null`, `''`, an
    empty template, `false`, `0`. Only a literal is read, since a name or a call
    is not known to be falsy, and the warning is the same one `undefined` gets,
    with the same carrier rule for a spread after it.

  `sigil check` over `packages/cli` and every example under `examples/` was run
  against all three and gained no warning and lost none (`system-monitor` has no
  entry module, on `main` as here). Covered by `read a placeholder that spreads a
  const visibly holding no name, path or load`, `refused a spread of a const put
  through ...`, `should say a placeholder whose only commands is ... not carried
  into a built app` and `warned that a baseDir of ... sets none` in
  `test/build/discover.test.ts`, `should not say a spread may carry a desc nobody
  wrote` in `test/build/extract.test.ts`, and built against source by
  `test/build-command.test.ts` over `mixed` in `discover/placeholder-sealed`
  (agrees with source), `placeholder-getter` and `null-basedir` in
  `discover/shared-base` (the built form differs from the app, and the warning is
  what says so).

  **A schema whose only `commands` or `locales` is an accessor or a method is
  claimed, and the build says it cannot read it (SIG-734, SIG-735); a key written
  to a spread `const` is a key it carries (SIG-736).** Follow-ups of the entry
  above, the two it listed as not fixed and the one it listed as not covered.

  - **`schemasWith()` claims a literal that spells the key as a getter or a method,
    but only the schema the module hands the app and the `const` literals it spreads.**
    The runtime reads the accessor, so that literal **is** the schema; left
    unclaimed, it was `no "commands" found` for the command tree and nothing at all
    for the catalogs. `exportedLiterals()` in `schema-module.ts` is "hands the app":
    `export default`, `export { x as default }`, the `schema` export and the object
    (or its `schema` key) a `main()` call is given, each a literal, a one-argument
    call over one or a `const` of the module holding one -- the places
    `findSchema()` reads -- and `exportedParts()` adds the `const` literals those
    spread, **only where the schema spells no plain key of its own** (a base with a
    getter under a schema that writes `commands` after it was a second schema, and
    the plain one is what runs). **Not followed:** a two-argument wrapper, a `let`,
    a spread of a conditional and a wrapped base; a second spread level, a spread of
    a literal written in place and a computed `['commands']` were followed by
    SIG-738, the entry below. A plain `commands: x`
    is claimed wherever a literal writes one, and the first version claimed an
    accessor the same way -- review found that a helper `{ commands() {} }` read by
    a member, or a getter in a literal nested in a `run`, turned a working app into
    an error or into `found 2 schemas`, and a helper above the schema took the
    catalog check's `schemas[0]`, so the real catalogs were never read. **A setter
    alone is not claimed**: the runtime reads `undefined` from it, the app has no
    such key and `no "commands" found` is true of it. `lastPlain()` still answers
    `undefined` for an accessor, and the two readers ask `spellingIn().declared`
    for what is there.
  - **For `commands` it is an error, and for `locales` a warning, because that is
    what each already was for the computed shape.** A computed `commands` is an
    error since a built app would silently lack the commands the app has, and so
    is a getter: `"commands" is an accessor or a method rather than an object
    literal, so it cannot be read at build time and a built app will not have
    these commands; it applies when the app runs from source and not after a
    build, so write it as an object literal of commands, or pass --commands to
    name a command directory` -- SIG-732's wording for the placeholder, which is
    a warning there only because the rest of that app is still baked. `readAppCommands()`
    returns `found: true`, so `sigil check` does not add `no "commands" found` on top.
    `locales` is read for the check and the bundler follows the literal `import()`s
    itself, so what is lost is the check: `"locales" is an accessor or a method
    rather than an object literal, so the catalogs cannot be read at build time
    and are not checked`, a warning, with the computed message's wording, and
    `declared` is `true` as it is there.
  - **`warnUnbaked()` reports a key a member write puts on a spread `const`
    (SIG-736), from the scan `lacksResolver()` already does.** `writtenKeys()` in
    `bindings.ts` is `onlySpread()`'s own walk, handed a collector, so what counts as
    a use cannot differ: a static-key member that is the target of an assignment
    (`=`, `??=`, `+=`), an update, a `for ... in/of`, or a leaf of a destructuring
    target (`writeTargets()`), is a key the const carries -- and not what is read to
    reach it, so `cache[shared.id] = x` and `[a = shared.d] = []` write nothing to
    `shared`, and the key is reported at the spread
    unless the literal already held it. A **read** of a key is not a write and is
    not reported -- `lacksResolver()` refuses a read of its own key, which is the
    cheap side for a question about one key, while a list of every key somebody
    read would name keys the const never held. **A computed write (`shared[k] =
    x`), a call with the const in it, a closure and a called member are a use the
    scan cannot follow, so no list of keys exists and nothing is added**: the
    spread is the one the build cannot read and is reported by nothing, as before.
    A written `commands` is always reported, since the build reads no write; a
    written baked key (`shared.desc = 'x'`) is the other readers' (`mayCarry()`).

  `sigil check` over `packages/cli` and every example under `examples/` was run
  and gained no warning and lost none (`system-monitor` has no entry module, as
  on `main`). Covered by `said a schema whose only commands is ... cannot be
  read`, `read the schema that holds the getter through a shared base` and `a key
  written to a spread const after its declaration` in `test/build/discover.test.ts`,
  `should warn that a schema whose only locales is ... cannot be checked` in
  `test/i18n.test.ts`, and built by `test/build-command.test.ts` over
  `getter-commands`, `getter-locales` and `written-options` in
  `discover/shared-base`. Each was sabotaged: removing the claim fails the first
  two groups and the getter's build test, and emptying `writtenKeys()` fails
  all of the third.

  **Two schemas mean neither for the catalogs as for the commands, and a getter of
  `commands` is followed as far as the runtime reads it without guessing (SIG-737,
  SIG-738).** Follow-ups of the entry above, from its review.

  - **`soleSchemaWith()` in `bindings.ts` is the one rule: a schema only where
    there is exactly one (SIG-737).** `readAppCommands()` already warned over two
    and read nothing, while `readAppCatalogs()` checked `schemas[0]`, so a module
    with two exported literals holding `locales` -- or an export and what `main()`
    is given -- checked whichever came first in the source. Both ask the one
    function now. The catalog warning is `found 2 schemas in this module that
    declare "locales", so the catalogs are not checked`, at the second, as the
    commands one is, with `declared` `true` and no catalogs. It names no flag,
    because there is none that picks a schema's catalogs. **The files are still
    collected, from every candidate**, through the loader reads the check itself
    makes: `files` is what stops `--out` emptying a directory the bundle imports a
    catalog from, and the bundle imports whichever loaders the schema it runs
    holds, so dropping them with the check would make the clean guard forget a
    catalog it kept before. Keeping more than one schema's files errs towards
    refusing to clean, which is the safe side. **A helper literal with a plain
    `locales` key counts as a candidate**, an `Intl` options object such as
    `{ locales: ['en-US'] }` at the top level included, so one beside the schema
    gets this warning; the `commands` reader has always counted a helper with a
    plain `commands` the same way, and before this the check read whichever came
    first, which for a helper above the schema was the helper, and then said its
    `locales` were computed. Moving the key into the call that uses it, or
    renaming it, is the way out.
  - **Followed now (SIG-738):** a computed accessor written as a string, `get
    ['commands']() {}`, and a spread of a literal written in place,
    `...{ get commands() {} }` -- `spellsAccessor()` reads `flatten()`'s list, the
    one definition of what an object literal spells, under which `['path']` was
    already `path` -- and a base **any number of levels deep**: `exportedParts()`
    walks the bases of a base with the first level's condition at each, that what
    spreads it spells no plain key, and a set of what it has visited ends a cycle
    of consts spreading each other (a `ReferenceError` from source, and a walk that
    has to end anyway).
  - **Not followed, on purpose:** a `let`, which can be reassigned before the
    module runs -- the rule `export default cmd` already has for the `desc` lift --
    and a wrapper called with two arguments, since which of them is the schema is
    the wrapper's business and the unwrap stops at exactly one argument for that
    reason. A spread of a conditional and a wrapped base stay as they were, a
    conditional because literals are read and expressions are not evaluated.
  - **What stays unfollowed is pointed at rather than called absent.**
    `unclaimedAccessor()` finds the first getter or method of `commands` in the
    module when no schema with `commands` was found, `readAppCommands()` returns
    where it is as `accessor`, and `sigil check` and `sigil build` give the `no
    "commands" found` error **there**, saying the getter is not in an object the
    build takes for the schema and could not be read at build time if it were. A
    helper with a method of that name gets the same sentence, which is true of it
    too. It is a different message only where the old one fired, so no app gains
    or loses an error by it: a single-command app with a `run` still says nothing,
    and the `locales` reader gained no such hint, since a module with no `locales`
    at all and a helper with a getter of the name is a working app, and a new
    warning there is the review finding SIG-734 was rewritten for.

  Covered by `claimed the getter of commands in ...` and `did not claim the getter
  of commands in ..., and said where it is` in `test/build/discover.test.ts`,
  `should check no catalogs when ... each declare locales` in `test/i18n.test.ts`,
  and through `sigil check` by `should point at a getter of commands it did not take
  for the schema` over `discover/let-getter`. Each was sabotaged: reading
  `schemas[0]` in `soleSchemaWith()`, `object.properties` in `spellsAccessor()`, one
  level in `exportedParts()` and no `unclaimedAccessor()` each fail their tests.

  **A known divergence, not a rule: a built app carries none of the rest of what
  a placeholder declares.** The runtime reads every property off a placeholder
  (`initCommand()` copies the declaration and `loadCommand()` merges it over a
  module that left the key `undefined`), and the baked tree holds `desc`,
  `hidden`, `alias`, `default`, `name`, the module and a nested `commands` written
  as an object literal. So `run` (an inline handler with no module prints help and
  exits 0), `options`, `args`, `examples`, `format`, `hooks`, `help`,
  custom data, and a nested `commands` given as a path or a list are
  dropped, and a placeholder with `options: { '--force': { type: 'bool' } }` and
  `args: [{ name: 'target' }]` answers `remove --force x` as
  `{"force":true,"target":"x"}` from source and `{"force":"x"}` built. That is a
  bug, tracked as SIG-320, and not something the design wants. What this ticket
  did about it is the warning: `warnUnbaked()` in `discover.ts` names the command
  and the property for each one, so the build no longer says nothing. Add a
  property to the baked set and to `BAKED` together, and delete the warning for it
  with the fix. A spread or a computed key can carry any of them and is reported
  by nothing -- except `commands`, which a spread the build cannot read is warned
  about (SIG-726).

  **Settings are no longer one of the divergences, and a warning covers what is
  left of that one.** A built app used to lose every `settings` its own `main()`
  call passed, because the generated entry calls `main({ schema })` and reads the
  schema module alone (SIG-333). `Schema.settings` is the fix and the entry needed
  nothing for it -- it spreads the schema, so `settings` comes along, a function
  such as `errorHandler` included. `settings-build.test.ts` builds an app declaring
  `allowUnknownOptions: false`, `helpExitCode: 3` and an `errorHandler`, then runs
  it from source and built through one `describe.each`, so the two are asserted to
  agree and neither is the reference. What cannot be fixed is an app that keeps
  passing `settings` to `main()`: the build never sees that call. So `main-settings.ts`
  warns about it, from `sigil check` and `sigil build` alike (both run
  `inspect()`), naming the file, line and column of the `settings` key, for a call in
  the root `dev.*` runner.

  **A warning fires only where it is certain the settings are lost, which is the
  one file the build never bundles.** The first version read the schema module as
  well and was wrong in a way that would have done harm: the schema module _is_
  bundled, so a function in it that composes another app -- the README's "Running
  one command from another", `await main({ argv, schema: inner, settings: {
  allowUnknownOptions: false, errorHandler: false } })` inside a `try` -- keeps
  those settings built, behaving identically from source (`Error: step failed:
  Unknown option "--typo"`, exit 1), and the warning's advice would have put
  `errorHandler: false` on the **outer** app, turning every one of its errors into
  an unhandled rejection. So the schema module is not _searched_ for calls (it is
  read for one other thing, what its `settings` say, below). A **top-level**
  `main()` in it is a different problem and is deliberately not reported: it runs
  in the built app in addition to the one `sigil build` generates (measured on a
  built executable: `--typo` printed the refusal and then `root ran`), and its own
  settings apply to that call, so the warning's claim -- settings lost -- is false
  of it. That double run is not a settings fault, and a warning that says the wrong
  thing about the right call is worse than silence; it stays in the list of what is
  not reached. What is read is the root `dev.*` runner, where `sigil new` puts the
  call and which nothing bundles, and **every** call in it is reported, nested or
  not.

  The match is a binding and an object literal and nothing looser. The callee must
  be the `main` imported from `@ttylabs/sigil` -- named, aliased, default, or a
  member of a namespace import, decided by `bindings.ts` like `ui` and
  `utilitySheet`, so a local `main` and one the module binds again are not it -- and
  the first argument must be an object literal with a literal `settings` key
  (shorthand counts: the key is written down). `settings: {}`, or one whose every
  key is `undefined` (which the merge reads as not named), is not reported, and
  `main({ schema: { settings } })` is the right place and is not either.

  **The message names each key and what a built app uses for it**, where the call's
  `settings` is a literal with literal keys and the schema can be read **fully**: a
  default-exported literal, followed to a module-scope `const`. The sentence is
  ``A built app uses the schema's `allowUnknownOptions` and the default `errorHandler`.``
  Anything that could change what the literal says keeps the general sentence
  instead, because "the default" is a claim that needs the whole schema known: a
  spread or a computed key at the top level, two `settings` keys (JavaScript keeps
  the last; the same inside a `settings` literal, where the last may be `undefined`),
  a `__proto__: value` inside `settings` (or in the call's literal), which sets the
  prototype `read()` walks,
  a `settings` that is not a literal, and a default export that is **anything but an
  object literal** -- parentheses and `as`/`satisfies` are looked through, a call is
  not. `objectLiteral()` unwraps any call with one object argument, on purpose, so
  that the `desc` lift sees through `command()`; reusing it here read
  `withHouseDefaults({ name: 'a' })` as a bare literal, and a wrapper that returns
  `{ ...s, settings: ... }` made the message say the built app uses the default when
  it does not. No identity helper for a schema exists in `@ttylabs/sigil` (`command()`
  and `options()` are for a command and an option set), so no call is allowed. And
  a binding **mentioned anywhere but its declaration and the `export default`** --
  one rule that covers `schema.settings = ...`, `schema.settings.errorHandler =
  false` and `Object.assign(schema.settings, ...)`, each of which the first version
  got wrong by saying the built app uses the default. Counted by identifier name over
  the module, which over-reaches on purpose (a local that shares the name also
  counts), in the direction that only costs the detail. This is for the
  deliberate dev-only override, which is real, measured: schema
  `allowUnknownOptions: false` with a call passing `true`, and `--typo` exits 0 from
  source and 1 built. **It stays a warning, and there is no opt-out.** A `main()`
  that disagrees with its schema is exactly the source-versus-built divergence the
  warning exists to name, and a suppression comment would be a way to ship it
  silently; the message tells the author what the two now do, so they can decide
  that the difference is intended and live with a line of build output.

  **Shapes this misses, all silent:** any `main()` in a file other than the root
  `dev.*` runner -- the schema module is not searched (above), and neither are a bin
  under `bin/`, a non-entry `src/cli.ts` or a test -- one reached through a
  re-export or a wrapper function, a call whose **argument** is a variable
  (`main(opts)`) or a spread (`main({ ...opts })`), a computed `settings` key
  (`main({ ['settings']: ... })`), `main.call(...)`, and a top-level `main()` in the
  schema module. A `settings` whose _value_ is a variable or has a spread inside it
  (`settings: shared`, `settings: { ...shared }`) **is** reported, with the general
  message. Those
  are reachable only by following the module graph from a bin, which is a much
  larger pass than a warning earns. And the message's own claim reads the schema's
  file alone, so a mutation of `schema.settings` from **another module** before
  `main()` runs (a plugin loaded by a top-level `await import()`, or `eval`) is not
  seen. Nor is a schema property **inherited through a prototype** (a top-level
  `__proto__: base`): the generated entry spreads the schema, and a spread copies own
  properties only, so such a property -- `settings` included -- reaches `main()` from
  source and is silently gone from a built app, and nothing warns about it. The message
  is right about that case (the built app does use the default), which is why the
  top-level `__proto__` is deliberately **not** a bail. `settings: { __proto__: ... }`
  is: `settings` travels by reference and `read()` walks its prototype, so the
  object-literal readers bail on it (and on the call side), as they do on a spread,
  while a method, a getter or a shorthand named `__proto__` is a key and keeps the
  detail. **Left as it is:** a call-side key that is not in `Settings` (`{ foo: 1 }`)
  is named as "the default `foo`". `SETTING_KEYS` lives in `@ttylabs/sigil`'s parser
  and is not exported, and an export for one message would be a published surface for
  nothing; such a key does nothing on either side, and untyped code is the only way to
  write it.

- **`export default cmd` is followed to the `const` it names, because that is
  the shape this repo's own rules force.** `--isolatedDeclarations` refuses to
  infer a default export, so an app that has it on _cannot_ write the literal
  inline -- and this toolchain is one of those apps: every command module in it
  ends `export default add`. A lift that stopped at the reference reported "help
  will list this command by name alone" about all four of its own commands,
  which is the acceptance test earning its keep on the first run. `export { cmd
  as default }` resolves the same way, since it is the same statement spelled
  differently. Only a module-scope `const`: a `let` can be reassigned between
  the declaration and the export, so what the binding held when the file was
  read is not what it holds when the module runs, and a lift that guessed there
  would bake a description the app does not have.
- **A computed value is reported, never guessed, and the severity is the
  interesting half.** `desc: greeting()` cannot be read from source, and both
  obvious answers are wrong -- inventing something, or failing the build. It is a
  **warning** with a file and a line: the command keeps the description it would
  have had unbundled, which is none until it loads, and the author is told which
  file and why. A module with no default export at all is an **error**, because
  the runtime would refuse it too and the build is merely finding out first. An
  `export { cmd as default }` is a warning rather than an error for the same
  reason read backwards: the runtime takes it, so what is wrong is what this pass
  can read rather than the module.
- **A `__` tag is read, because its key is in the source.** `` desc: __`Build
  the app` `` is as readable as a template literal with no substitutions and
  was reported as computed for a while, which made the lift and a translated
  description a choice between two -- see "Translating: the English is the
  key" in `src/i18n` for what the generated tree then carries. Whether the tag
  is the `__` imported from `@ttylabs/sigil/i18n` is asked through
  `bindings.ts` rather than by spelling, so the shapes that count are the ones
  `findTemplates()` already counts and a local `__` is not one. An
  **interpolated** tag gets a message of its own rather than the generic
  computed one, because the value really is the running app's and "computed
  rather than a string literal" about a tag whose neighbour lifted fine names
  nothing the author can act on.
- **...and the flag travels with the `desc` it was lifted beside, whichever
  spelling reached the module.** SIG-352. `factsOf()` returns `descTranslated`
  with the key, and a string path (`pathed: './commands/build.ts'`) spread the
  facts and kept it, while the object form in `readCommand()` --
  `{ load: () => import(...) }` and `{ path: ... }` -- rebuilt the command from
  `desc`, `hidden` and `module` and dropped it. So one module listed as
  `pathed  Die App bauen` beside `loaded  Build the app` in the same built help,
  two spellings of one declaration disagreeing about whether help is translated.
  The rule is the one `described()` in `tree.ts` already follows for a
  `commands.json` entry: the flag is carried when the `desc` used is the
  module's, and goes with the placeholder's own reading whenever the placeholder
  declares one. `moduleFacts()` returns `CommandFacts` so the compiler sees the
  field rather than it riding along untyped. Covered by `a translated desc was
  baked as English ...` in `test/build/discover.test.ts` and
  `test/build-command.test.ts`, the second over the
  `discover/translated-placeholders` fixture, built and run from source.
- **A placeholder that declares a `desc` or a `hidden` decides it, readable or
  not.** SIG-352, from review. The runtime registers the placeholder as written
  and merges the module in only where the placeholder left a key `undefined`, so
  whatever the placeholder declares is what an unloaded command shows -- and the
  build took only a plain literal, falling back to the module's answer for
  anything else. So `{ desc: words, load }` listed the module's description built
  where it listed `computed words` from source, and a `hidden: flag` that was
  `false` was replaced by a module's `hidden: true`. `placeholderFacts()` in
  `discover.ts` reads the declaration (the last spelling of the key, `undefined`
  being not declared): a string literal is baked; a `__` tag is baked as
  **prose**, without `descTranslated`, because the schema module is evaluated
  before `main()` loads a catalog and from source that tag answers in English
  (`DescThunk` in `@ttylabs/sigil`'s types); a thunk over a tag or a string,
  `` () => __`...` ``, is evaluated after the catalog and is baked as the key with
  the flag, so it is printed as the same thunk. A value it cannot read bakes
  nothing and warns, naming the command, and a literal of a type the runtime
  refuses fails the build in the runtime's own words -- `Expected desc for the
  "x" command to be a string or a function`, `Expected hidden to be a boolean in
  "x" command` -- the rule a placeholder's `alias` and `default` already follow.
  Any declared `desc` silences the module's pre-load diagnostics, readable or
  not, since the placeholder has answered the question they are about. Covered by
  `a placeholder's ... were replaced by the module's` in
  `test/build/discover.test.ts` and its built-against-source twin in
  `test/build-command.test.ts`, over `discover/placeholder-decides`.
- **...and what the runtime refuses at start includes the shapes that only look
  readable.** SIG-421. `desc: async () => 'x'` was baked as `x`, so the built app
  worked where the app from source threw at start; `hidden() { return true }`
  and `desc: () => 42` only warned. A thunk the source settles cannot answer a
  string -- `async`, a generator, an arrow whose body is `undefined` or a literal
  of another type -- and a method `hidden`, are now errors. The words are the
  runtime's own definitions rather than copies: `descTypeMessage()`,
  `descReturnMessage()`, `hiddenTypeMessage()` and `defaultTypeMessage()` are
  re-exported from `@ttylabs/sigil/internal/routes` beside `parseName()`, which moved out
  of `initCommand()` into `src/parser/command/declaration.ts` for it -- the
  subpath the build already reads the route rules through, rather than a new
  one. A command is named the way the runtime names it in each message, which is
  not one rule: a `desc` message names the **parsed** name (`'build, b'` is
  `build`, `'!secret'` is `secret`), while `hidden` and `default` name the name
  string **as declared**, and a build repeating the runtime's refusal repeats
  that rather than improving on it. The build's own warnings use the parsed
  name. An interpolated `__` tag on a placeholder, or a thunk over one, gets
  the interpolation message a module's already got. The test asks `main()` for
  its refusals over the very schema the build read, so the wording cannot
  drift.
- **A `!` name drops one warning and nothing else.** A `!` and `hidden` are
  additive and a **boolean** cannot un-hide a `!` name, so for a `hidden` the
  build cannot read -- `hidden: flag`, an accessor -- "the built app will list
  it in help" is false under a `!`, and it is the only thing that warning says,
  so it is not given. Everything else is reported under a `!` as anywhere: a
  `hidden` of the wrong type or a method is the runtime's error, since
  `initCommand()` checks the type before it applies the `!`, and a `hidden` a
  later spread or computed key may replace, or a spread may carry, is still
  warned about, saying that the `!` hides the command unless the value that
  runs is neither a boolean nor `undefined` -- `initCommand()` refuses only a
  `hidden` that is defined and not a boolean.
- **...and a refusal applies only to the spelling the runtime will see.**
  SIG-421, from review. `{ desc: async () => 'x', ...base }` and
  `{ hidden() {}, ...{ hidden: false } }` start fine, because the spread
  replaces the refused spelling -- and the build failed on them. A `desc` or
  `hidden` whose last spelling comes before a later property that **may carry
  it** is unknown: a warning naming the key, nothing baked -- not the module's
  answer either, since the placeholder declares one -- and never an error,
  whether the spelling was refusable, a literal, computed or `undefined`. That
  last one is asked before an `undefined` is set aside, because
  `{ desc: undefined, ...{ desc: 'x' } }` registers `x`; an `undefined` with
  nothing after it that may carry `desc` is still not declared. Whether a
  property may carry a key is **read**, by `mayCarry()` and `lastReplacing()`
  in `literals.ts`, which `factsOf()` asks too, so the module lift and the
  placeholder read cannot disagree about which spelling runs: a computed key
  that is a literal may carry only the key `String()` makes of it (`['path']`,
  ``[`path`]``, `[1]` and `[1n]` are `"1"`, `[true]`, `[null]`, `[/a/g]` is
  `"/a/g"`); a spread of an object literal only what that literal carries, read
  through its own spreads; a spread of a string or a template literal only its
  indices, and of an array literal too unless an element is itself a spread; a
  spread of any other literal, or of `undefined`, nothing; and a spread of a
  name or a call, or a key computed from a name, may carry anything. A module
  that rebinds `undefined`, by any declaration or import, is not modeled: the
  build reads the identifier as the value `undefined`. Nor is an expression
  that throws when the schema module is evaluated (`...[[...null]]`), since
  the built app evaluates that module too and throws in the same place. **Literals
  are read and expressions are not evaluated**, so a spread of a conditional,
  logical or sequence expression and a key like `['de' + 'sc']` may carry
  anything too, even when every operand is a literal -- which can only turn a
  bake into a warning, never bake a wrong value. A call is not looked through,
  not even the one-argument wrapper `objectLiteral()` unwraps, because a wrapper
  adding a `desc` is the very case in question. So `{ desc: 'Build', ['path']:
  ... }` and `{ desc: 'Build', ...[1, 2] }` bake `Build`, `{ desc: async () =>
  'x', ['path']: ... }` and `{ desc: async () => 'x', ...null }` are the
  runtime's error, and `{ hidden: true, ...{ path } }` bakes `true`. The other
  half is a key the placeholder spells **nowhere** that a spread may carry,
  which `unspelledCarrier()` answers for both readers: `{ ...{ desc: 'x',
  hidden: true }, path }` registers both from the spread, and the runtime
  merges the module in only where the placeholder's key is `undefined` -- so
  the build no longer bakes the module's `desc` and `hidden` in their place,
  and says so, as a module's absent `desc` beside a spread already was. Spreads
  only, there: a computed key beside an absent key is not reported on either
  side. Covered by the three `main()`-checked tests in
  `test/build/discover.test.ts` that name a later spread or computed key, and by
  the `nothing can replace it`, `carries no desc` and `nothing is evaluated`
  cases in `test/build/extract.test.ts`.
- **A spread is the case that looks harmless.** `export default { ...base, hidden: true }`
  may well carry a `desc` inside `base` and nothing here can see it, so an absent
  `desc` beside a spread is _reported_ rather than taken as "there is none" --
  which is the difference between a description the build missed and one nobody
  wrote.
- **...and a key written _before_ a spread is the same unknown, because order is
  what the module runs with.** SIG-352. In `{ desc: 'early', hidden: false,
  ...base }` both values are whatever `base` carries, and the build lifted
  `early` and `false` with no warning -- so built help listed `spread  early`
  for a command whose loaded `desc` is `from base` and which hides itself. A
  lifted key written before the **last** spread is now reported, by name
  (`"desc" is written before a spread, which may replace it when the module
  runs ...`), and **nothing is baked for it**, which leaves the command where an
  unbundled one is until its module loads -- the answer an absent `desc` beside a
  spread already gets, and the reason the absent-key warning does not fire again
  for a `desc` that was written early: one warning per key, naming what to move.
  A key written after the last spread is read as before, and a key written on
  both sides is silent, because the later spelling wins whatever the spread
  carried. A key between two spreads is before the last one and so unknown.
  A **computed key** counts as a spread here, because `[k]` may be `desc` as
  easily as anything else -- the reason `keyedPackage()` refuses either -- so
  the warning says `written before a spread or a computed key` and the last of
  either is the line. Covered by `a desc or hidden written before a spread ...`
  and `a desc written before a computed key ...` in `test/build/extract.test.ts`
  and by `test/build-command.test.ts` over the `discover/spread-order` fixture,
  built and run from source.
- **...and a key written twice is its last spelling, whatever that turns out to
  be.** SIG-352, from review. Each `desc` or `hidden` clears what an earlier one
  lifted before it is read, so `{ desc: 'a', desc: f() }` bakes nothing and its
  warning that help lists the command by name alone is true, where it used to
  bake `a`; the same for a later accessor and a later computed `hidden`. And
  ``{ desc: __`key`, desc: 'plain' }`` is prose, where the earlier tag's
  `descTranslated` used to survive and print `plain` as a catalog key. A later
  `undefined` is not declared, as the runtime reads it, so it leaves nothing and
  says nothing. SIG-421 finished it from the other side: only the last spelling
  is read at all, so `{ desc: f(), desc: 'a' }` bakes `a` **without** the
  earlier spelling's warning, which was about a value the module never runs
  with -- the same for an earlier accessor, computed `hidden` or interpolated
  tag. For the same reason a `desc` after the last spread, readable or not,
  is no longer also reported as one the spread might carry.
- **It looks through the wrappers that change nothing and stops at the one that
  might not.** `command()` is documented as the identity function and exists only
  so inference reaches a nested literal; `as` and `satisfies` are type syntax that
  erases; parentheses are nothing at all. A call is unwrapped whatever it is
  _called_, because the name is the app's to choose -- imported under an alias, or
  a wrapper of the app's own -- so matching on `command` would miss the ordinary
  case. What that costs is a `withDefaults({ desc: 'a' }, ...)` whose own body
  overrides `desc`, which is a warning-free wrong answer, and it is why the unwrap
  stops at a call with exactly _one_ argument that is an object literal: a wrapper
  doing anything more interesting than passing its argument through almost always
  takes something else too.
- **A computed key is unreadable even when it holds a string.** `['desc']` and
  `[key]` are the same syntax and only one of them is readable, and a pass that
  reads the easy half of a construct it does not support is worse than one that
  skips both -- because the half it skipped is silent. A template literal with no
  substitutions _is_ read, since `` `build the app` `` is a string somebody wrote
  and refusing it would make the two spellings of one thing disagree. A
  non-boolean `hidden` is refused rather than read as truthy, because the runtime
  throws on one rather than coercing it: reading `hidden: 1` as `true` would bake
  a value the app it came from refuses to start with.
- **A package is described from its manifest rather than from its entry
  module.** That is the description the runtime uses, so taking the same one is
  what keeps the two walks agreeing. Reading its entry would mean reading
  somebody's compiled output, where a `desc` is very likely computed, to answer a
  question its `package.json` has already answered.
- **A module that does not parse throws rather than warning.** Guessing past a
  syntax error is how a build comes to report a missing description for a file
  whose real problem is a missing brace.
- **`findTemplates()` matches the tag as a _binding_, not as a spelling.** A
  template is `ui` only because something imported `ui` from
  `@ttylabs/sigil/template`, and the name at the call site is whatever the import
  called it -- `import { ui as html }` is the same tag, and a local variable
  called `ui` is not one. The binding is read off oxc's own module record, which
  answers it without a scope walk; a type-only import is skipped because it
  erases. This is the question `emit()` answers by holding the function itself,
  and getting it wrong means rewriting a stranger's template literal into calls
  it never asked for.
- **Which _shapes_ of that binding count is the other half, and a miss is
  silent.** Getting it wrong in this direction rewrites nothing and says nothing:
  the template is left interpreted, the build's count omits it, and the parser
  stays in the bundle. So a **namespace member** counts -- `import * as t`
  followed by ``t.ui`...` `` is statically the same import, answered off the same
  module record with no scope walk -- and **parentheses come off**, because
  ``(ui)`...` `` is the same call and oxc preserves the parentheses as a node, so
  a matcher reading the tag straight off declined a template with nothing wrong
  with it. A **computed** property does not count even holding a literal:
  `t['ui']` and `t[key]` are the same syntax and only one is readable, and
  reading the easy half of a construct this does not support is worse than
  skipping both -- the rule the static `desc` lift already records for a computed
  key. Neither addition loses a negative: a local `ui` nothing imported, a
  namespace of some other module, a wrong property, and a type-only namespace
  import are all still declined.
- **A name the module binds again is given up on, because there is no scope tree
  to ask.** The bindings come off oxc's module record, which says what was
  imported and nothing about where that name is still the import -- so a
  parameter, a variable or a catch binding of the same name is, to this walk,
  the same name. That was a live defect rather than a documented limit: the entry
  above promises that "a local variable called `ui` is not one", and
  ``function f(ui) { return ui`...` }`` in a module that also imports the tag was
  compiled anyway. Adding the namespace shape made it sharper rather than
  introducing it, because the shadowed name is then the _namespace_ local -- `t`,
  which collides far more often than `ui` does -- and the failure is not even
  quiet: a shadowed ``t.ui`<div class="${x}">` `` is an HTML template this then
  tries to compile, so a build that worked now fails on a file with nothing wrong
  with it. So every name the module binds anywhere else is removed from the
  candidates, module-wide, since per use site is exactly the scope question there
  is no answer to. It over-approximates on purpose: the names are collected off
  the _keys_ a binding hangs off -- `id`, `param`, `params` -- rather than off a
  list of node types, for the reason `walk()` is driven by `visitorKeys`, and
  reading one key too many costs a template that stays interpreted while reading
  one too few costs a rewrite of somebody else's code. That asymmetry is the
  whole of the decision, and it is the same one the entry below makes for a
  barrel: loud and wrong is worse than quiet and right.
- **A tag re-exported through another module is unreachable here, and that is a
  boundary rather than a bug.** `export { ui } from '@ttylabs/sigil/template'` in
  a barrel, imported from the barrel, is the same function at run time and cannot
  be recognised from one parse -- the specifier naming the tag's module is not in
  the file, so the native `code` filter never even calls the handler. Answering
  it means resolving a specifier and reading what is behind it, which is the
  bundler's job; doing it in a parse would be a second module resolver. Such a
  template stays interpreted, which is correct output at the cost of the bundle's
  parser. Worth knowing that the _re-export_ could be warned about cheaply --
  oxc's `staticExports` on the barrel names the specifier, and that file does
  contain it -- while the **use site** cannot be, which is the half that would
  actually help.
- **...and it is not the only one, which is why there is a list rather than a
  sentence.** Calling the barrel "the one remaining miss" was wrong within a day
  of being written. Also uncompiled, each silently, each the same function at run
  time: `const { ui } = t`; `(t).ui`, where the parentheses are around the object
  rather than the tag, so the unwrap does not reach them; `const ui = t.ui`;
  `(ui as any)`, `(ui satisfies ...)` and `(ui<T>)`; `(t as any).ui`; `(0, ui)`; `ui!` and `t.ui!`, where the
  `!` erases; a dynamic `await import()`; and a specifier written with an escape
  -- `'@ttylabs/sigil/\u0074emplate'`, which oxc decodes, so `findTemplates()`
  finds the template while the substring fast path and the rolldown `code` filter
  both search the raw source and do not. What they share is that answering them
  needs something one parse of one module has not got: another file, or a value
  flow. Enumerated rather than summarised, because the summary is what went
  stale, and because the count cannot see any of them.
- **A _callee_ is read through the wrappers that erase, and a _tag_ is not, and
  the two are different on purpose** (SIG-579). `bindingName()` takes
  parentheses off and stops there, which is right for a template tag -- the list
  above records `(ui as any)` as a miss because rewriting a stranger's template
  is the louder failure. A call is the other way round: `(<T>githubChecker)(...)`,
  `(main as Main)(schema)` and `(utilitySheet!)()` are the same call at run time
  and a miss is silent, so the update-check reader, `main()` in the schema
  finder and the settings check, the utility-sheet rewrite and the plural key
  reader each ask `calleeName()` in `bindings.ts` rather than `bindingName()`.
  The tag readers (`findTemplates()`, `translatedKey()`, `keysIn()`'s tag) are
  left as the list above says, and `templates.test.ts` and `i18n-keys.test.ts`
  pin that they still decline every wrapper below.

  `calleeName()` reads the callee through `unwrapShallow()`, and the _object_ of a
  namespace member through it too (SIG-589): `(t as any).main(...)`,
  `t!.main(...)` and `(<any>t).main(...)` are `t.main(...)`. It is a helper
  beside `bindingName()` rather than a change inside it, because the tag readers
  ask `bindingName()` directly and a change there would have reversed the
  decision above. `unwrapShallow()` strips an instantiation expression, `fn<T>`,
  as well (SIG-588) -- type syntax that erases, like `as` -- so `(main<T>)(...)`
  is seen, and every other caller of `unwrapShallow()` reads through it on a
  value too. Each was checked: they all ask what a value _is_, and `x<T>` is `x`.

  `?.` is the one wrapper that is **not** in `unwrapShallow()` (SIG-590), because
  it can change a value, to `undefined`, and that helper is the list of wrappers
  that change nothing. It is looked through only by `importCall()`, which returns
  the call only when its callee is the import -- so every link the chain could
  short-circuit at is on the import itself, `main?.(...)` or `t?.main(...)`, and
  an import binding is never nullish. A chain that ends past the call,
  `githubChecker()?.x`, is not the call. Only two readers needed it: the value of
  a schema's `updateCheck` and an entry's forwarding statement in
  `forwardsOnly()`, which look at one expression and ask whether it is the call.
  The other three _walk_ to a `CallExpression` and reach the one inside the chain
  on their own; their tests pin that rather than test a fix.

  What stays missed, silently: `(t?.main)(...)`, where the chain is inside the
  parentheses around the callee rather than around the call, so neither helper
  looks into it.

  `updateCheck: wrap?.({ checker })` was missed too and is read now (SIG-591): an
  optional call to something that is _not_ a builder read as asking where the
  plain `wrap({ checker })` reads as naming (as `'wrapped'` since SIG-593, which
  is the same refusal-free read with a warning). The argument above does not carry
  over -- `wrap` may be nullish, and then the value is `undefined` rather than
  the object -- so the answer is a different one. `objectLiteral()` takes
  `{ optional: true }` and looks through the chain **only for a caller that
  asks**, and `namesChecker()` is the one that does. It is safe there for a
  reason particular to that reader: a nullish `wrap` leaves the schema with no
  `updateCheck` at all, so reading it as naming costs a declaration the build
  did not demand, which is the direction a reader that errs towards not refusing
  is allowed to be wrong in. (It also suppresses the `import` signal for that
  app, as the plain `wrap({ checker })` already does: a nullish `wrap` plus a
  hand-written `check()` with no checker ships a binary whose check does
  nothing. Said at build time since SIG-593, under the entry on the import half
  of the refusal.) The default stays off because every other caller of
  `objectLiteral()` would be wrong the other way, and each was checked rather
  than assumed: `extract.ts`'s `literalOf()` and `discover.ts`'s inline command,
  `commands` and unbaked-key readers bake a `desc`, a `hidden` or a subcommand tree out of
  the literal, and `command?.({ desc })` with a nullish `command` is no command
  when it runs, so the build would describe something that is not there;
  `i18n.ts`'s `locales` would bake catalogs for a schema that declares none. A
  chain past the call, `wrap?.({ checker })?.x`, is a member read and not the
  object, so it still reads as asking.

- **Only the outermost template is claimed.** A `ui` written inside an
  interpolation stays interpreted, which is already recorded: an expression is
  not the compiler's to read, so it is printed back verbatim and the runtime tag
  handles it there. Returning both would be worse than useless -- the outer
  template's expression source is a span of the original module, so it still
  holds the inner template's text, and splicing a compiled replacement for both
  writes the inner one twice. So the walk claims a tagged template and does not
  descend into it.
- **The walk is driven by oxc's `visitorKeys` rather than by a list of node
  types.** A hand-written list is a second copy of the grammar, and the day the
  parser grows a node this file has not heard of is the day a template inside it
  stops being found -- silently, since a template nobody found is simply not
  compiled.
- **The generated tree emits no `name`, because the key is the name.** A `name`
  beside it would be a second answer to the same question. A namespace directory
  emits no `load` at all, so nothing is ever imported for it, which keeps the
  runtime's behaviour of matching, listing and having nothing to run. And a
  `desc` the extractor could not read is simply absent, which leaves the command
  exactly where an unbundled one is.
- **A specifier is a specifier, not a path.** `relative()` answers with the
  platform's separator, and a backslash in an import specifier is an escape
  rather than a separator -- so a Windows build would emit
  `import("./commands\build.js")` and fail at run time on the machine that
  produced it. Every specifier is written with forward slashes and carries an
  explicit `./`, since a bare `commands/build.js` is a _package_ specifier to
  every resolver there is. A description is quoted by `quote()` in `src/template/emit.ts`, the one
  helper for every string the toolchain prints as source -- prose is somebody
  else's and may hold a quote, a backslash or a newline. What it escapes, and
  why, is the entry on it under the async schema.
- **The app is discovered, not assumed, and `@ttylabs/sigil` in the manifest is
  what makes a directory one.** Asked before anything else, because every error
  after it would be a worse version of the same message -- "no `commands/`
  directory" is a poor way to say "this is not a sigil app". Any kind of
  dependency counts, since which one an app declares is a packaging decision
  and none of them makes it less of an app.
- **Source before the manifest, because `bin` usually names built output.** The
  obvious entry is `bin`, and following it means parsing a minified bundle whose
  import specifiers are chunk names a bundler invented -- `packages/cli`'s own
  `bin` points at `dist/sigil.mjs`, so the toolchain would have been unable to
  read itself. `check` reads what the author edits and what the build will
  compile, so it looks for `src/index.*` and the rest of the conventions first
  and falls back to what the manifest names only when there is none. That is a
  heuristic, so the entry it picked is **reported** in the summary rather than
  assumed, and `--entry` overrides it: a guess nobody can see is the kind that
  costs an afternoon.
- **An app's `commands` is read off its entry, and it is one of two things.** A
  path is the filesystem router, which `resolveCommandTree()` already walks; an
  object is the schema having written its commands out, which is already the
  tree. Both are read from source, because running the entry would run the app --
  the same reason a command module is parsed rather than imported.
- **The outermost object literal with a `commands` property is the schema.** A
  command may hold `commands` of its own, so everything nested inside one is a
  subcommand the walk reaches anyway. More than one _outermost_ schema in a
  module is an ambiguity this cannot resolve, and choosing by source order would
  be choosing by accident, so it says so and asks for `--commands`.
- **...and a schema with no `commands` but a `run` is a single-command app,
  which the build refused outright.** `no "commands" found in this module` is the
  right answer for an app that forgot them and the wrong one for an app that has
  none: `main()` dispatches a `run` on the schema, so the absence _is_ the
  answer. What that cost is the divergence the shared route rules exist to
  prevent, arriving through the schema rather than through a route -- the layout
  `sigil new --single` scaffolds ran from source and could not be built at all,
  so `pnpm build` failed on a brand-new app. Both halves of the test are
  load-bearing and each alone is wrong in the case the other covers: without the
  `run` test an app that simply forgot its `commands` builds in silence, and
  without the absence test the scaffolded layout is refused. Pinned in both
  directions, and the positive assertion of that message did not exist before --
  it was asserted only as a `not.toContain`.
- **It is a presence test, and so it is `outermostDeclaring()` rather than
  `outermostWith()`.** Those two differ in one thing that matters here:
  `plainProperty()` answers with a **value**, so it leaves out a method, an
  accessor and a computed key -- right for reading a `desc` or a `commands`
  path, and wrong for `run`, whose commonest spelling by a long way is the
  method `run({ argv }) { ... }` the scaffold itself writes. Getting that wrong
  is silent in the direction that hurts: the schema reads as declaring no `run`
  and the app is refused exactly as before, which is why the sabotage that swaps
  the two is one of the four recorded for this. One walk with two membership
  tests rather than two walks, for the reason the walk is shared at all --
  "which object is the schema" must have one answer. Nothing is _read_ out of
  the literal, so a module with two run-bearing literals needs no ambiguity rule
  of its own: the runtime reads `schema.run` off the module's own export, and
  what this decides is only whether a missing `commands` is a problem. A
  **spread** still does not count, which is the recorded rule for a `desc` read
  from the other side.
- **`0 commands` is what the summary must not say about it, which is the count
  earning its keep.** A build that compiled none when the author wrote twelve
  and a build of an app that has none are the same sentence, and only the first
  is a problem -- so a single-command app is `the root command` in both
  summaries. `commandsFound()` is shared between `check` and `build` rather than
  written out in each, which is `diagnosticLocation()`'s own rule one file along:
  they read the same app through the same pass and must not come to disagree
  about what to call what they found. Nothing else about the build moved --
  `generateBin()` writes its baked `commands` over a schema that has a root `run`
  instead, which is an empty object over an absent one, and the executable it
  produces answers `single-app Ada` and bare `single-app` exactly as the app does
  from source. The measurements and the sabotage pass are in
  [docs/history/a-run-on-the-schema-which-is-how-a-single-command-app-is-writ.md](../../docs/history/a-run-on-the-schema-which-is-how-a-single-command-app-is-writ.md).
- **A `load: () => import('./check.js')` is followed to the `check.ts` beside
  it.** Not a guess: a TypeScript ES module imports its neighbour with a `.js`
  specifier while the file on disk is `.ts`, which is the convention this repo
  follows itself and is written down under Conventions. Without the swap every
  command a schema declares through `load` would come back unresolved, which is
  an `error` -- a command whose module is not there is an app that fails when
  that command is run.
- **What the placeholder declares wins, and silences the module's diagnostics.**
  The runtime's merge read from the other side: a `desc` on the placeholder is
  what help shows before the module loads, so a module that cannot be read
  statically is not a problem anybody has. Found by dogfooding --
  `src/commands/check.ts` ends `export default check`, a _reference_ rather than
  a literal, because `--isolatedDeclarations` refuses to infer a default export
  -- and the warning it produced claimed "help will list this command by name
  alone", which was simply false. An `error` still comes through, because a
  module with no default export at all is unusable however well it is described.
- **A schema that names commands this cannot read is reported once.** The first
  version said it twice -- a warning that `commands` was computed, then an error
  that no `commands` was found -- and the second was wrong, since it had been
  found and not read. `readAppCommands()` answers `found` separately from
  `commands` so the caller can tell "there is none" from "there is one I cannot
  read".

- **`build` type-checks, and SIG-73 leaned the other way.** The ticket asked
  "does `build` type-check, or is that the app's own `tsc`? Delegating is
  simpler and faster", and the answer is that it checks: an app that builds and
  then fails its own `tsc` has been told it is fine by the tool whose job is to
  say so, and simpler-and-faster does not buy that back. A type error is
  **fatal**, because "it type-checks" has to mean the build stops -- a warning
  nobody reads is the same as not checking. It is a gate rather than a pass that
  produces anything: nothing here emits, since Node strips types on its own and
  the bundler handles the rest.
- **It checks with the _app's_ compiler and the _app's_ config, both resolved
  from the app.** `typescript` is an **optional peer dependency** rather than a
  dependency, so the build never brings one of its own. A bundled TypeScript
  would check the app with a compiler the app never chose, and a version skew in
  a type checker is not a small disagreement -- it is new errors on code that
  was fine, or silence on code that is not, with the editor and CI saying the
  opposite. The `tsconfig.json` is looked for in the app's root and **nowhere
  above it**, which is where this deliberately parts company with `tsc`: walking
  up finds a monorepo's own config, whose `include` describes a different
  program, so the build would report errors about files the app does not contain
  and miss the ones it does.
- **It runs the CLI rather than the programmatic API, and that is a version
  decision rather than laziness.** TypeScript 7 is the native port: its root
  export is a version string, `createProgram` is gone, and the replacement lives
  under `typescript/unstable/` and says so in the specifier. TypeScript 5 and 6
  have the old API and not the new one. Supporting an app on any of the three
  through the API means two adapters, one written against a surface that has
  announced it will move. `tsc --noEmit --pretty false` is the one interface all
  three have, it has not changed in a decade, and it is the same command the
  app's own `type-check` script runs -- so the build agrees with CI by
  construction rather than by coincidence. Spawning is the **build's** to do and
  the one-process rule is about the **output**: nothing `sigil build` emits may
  spawn anything, and a compiler invoking a compiler is ordinary. It is invoked
  as `node <bin/tsc>` rather than executed, because that file is a Node script
  behind a shebang and a shebang is not how anything starts on Windows.
- **Nothing to check is not a failure, and a check that did not happen is.** An
  app with no `tsconfig.json` is a JavaScript app and is skipped with a reason;
  an app with one but no resolvable `typescript` is skipped with a different
  reason that says what to install. What is _not_ tolerated is a compiler that
  exited non-zero without saying anything parseable -- a `composite` project
  that cannot be told `--noEmit`, an option it does not know -- because
  swallowing that reports a clean type-check for a check that never ran. The raw
  output becomes the diagnostic instead.
- **One diagnostic shape across every pass, in `diagnostic.ts`.** The static
  lift, the type check and whatever bundling turns up are reported together, so
  there is one reporter and one `isFatal()` rather than a second vocabulary --
  which is how two halves of one build come to disagree about whether something
  was fatal. The type checker's paths are made absolute on the way in, because
  it is run with the app as its cwd and writes relative ones, and a report
  holding both spellings is one nobody can sort.
- **A diagnostic is escaped where it is printed, which is the opposite of a
  framework error, and a newline is the one thing that rule cannot reach
  (SIG-443).** The location printed its file exactly as it is on disk, so a
  routed directory named `c<ESC>]0;T<BEL>d` made a piped `sigil build` print an
  OSC that retitles the reader's window -- while the message after it was already
  escaped, because the route refusals escape what they echo where they are
  thrown. `diagnosticLocation()` now escapes the file and `diagnosticMessage()`
  escapes the message, both in `diagnostic.ts`, and both forms read them:
  `formatDiagnostic()` for a pipe and `diagnosticRow()` for a terminal, so the two
  still say one thing. The sink and not only the producers because there are
  dozens of producers, because a message quotes names the app's own source chose
  (a command called `'\x1b]0;T\x07'` is a string literal) as readily as ones the
  file system did, and because nothing here is styled: a framework error is
  escaped at its throw site since the handler may be printing an app's own SGR,
  and a diagnostic is the toolchain's text.
  The message keeps `\n` and `\t` and runs everything else through
  `escapeControls()`, which is where the rule for what is escaped lives. A
  newline is how a message carries a type checker's whole output; a tab moves
  the cursor and acts on nothing, which is why the build's own escape pass spares
  it, and TypeScript 7's compiler is a native binary whose Go panic indents each
  frame with one. `\r` is escaped, because it can overwrite a line. The
  **location** escapes a tab too, since a file name has no business holding one.
  Escaped **after** `displayPath()`, since the escape is spelled with a
  backslash. A producer that escaped first is safe: `escapeControls()` writes
  printable characters and no control one, so the second pass changes nothing --
  asserted by `should not escape twice what a producer already escaped`.

  **The sink handles everything but a newline, and a newline in an echoed value
  is the producer's to escape.** The sink cannot tell a message's own line break
  from one inside a name it quotes, and a command declared as
  `'a\nsrc/forged.ts:1:1: error: ...'` made `sigil check` print a second line
  that an editor's problem matcher or a CI log parser reads as a real
  diagnostic. So every producer that echoes a value from the app's source or the
  file system escapes it with `escapeControls()` where the message is built:
  `discover.ts` (command names and name strings through `commandName()`, keys,
  package names, import specifiers, and the messages of the errors it catches),
  `i18n.ts` (locales, and the catalog path and parse error), `extract.ts` (the
  route a module is reached by, the spellings it declares and the manifest's
  path), `tree.ts` (a `commands.json` key, alias and property),
  `compile-templates.ts` (a template error, which quotes the source of an
  interpolation, and that can be a nested template literal holding a newline),
  `main-settings.ts` (the keys of a `main()` call's settings) and
  `parse-module.ts` (a parse failure's path and message). The route rules'
  refusals of a `commands.json` are escaped at their throw site in
  `packages/sigil/src/parser/command/routes.ts`, which is the parser's own rule
  and fixes the runtime's raw message too; `_inspect.ts` turns that thrown
  message into a diagnostic and needs no change. That list is what has been
  audited, not a promise about every producer. The guards are the tests in
  the `a name in the source that holds a newline` block of
  `test/diagnostic-escape.test.ts`, and `should escape a control character in a
  key it echoes` in `packages/sigil/test/parser/routing.test.ts`.

  On a terminal the canvas already strips a raw sequence, so the visible change
  there is that the name is shown as `\x1B` instead of vanishing. What rolldown
  and the bundle step throw is the next entry's. The `Failed to parse` of a
  manifest (`discover.ts`) and of a routed module (`parse-module.ts`, caught in
  `_inspect.ts` and turned into a diagnostic) escape their path and message at
  the throw. The summary lines are not diagnostics either.

- **What rolldown refused is a diagnostic where rolldown said where, and its own
  sentence escaped where it did not (SIG-447).** `bundleApp()` rethrew
  rolldown's error as rolldown wrote it, so a helper at
  `src/h<ESC>]0;PWN<BEL>d/helper.js` with a syntax error passed every check of
  sigil's own and then retitled the reader's window from a piped `sigil build`.
  Unresolved imports took the same road through a message of the build's own
  that quoted rolldown's. Both now go through the diagnostic writer, which was
  the ticket's other option and is the one that keeps one rule: `bundleError()`
  turns each error rolldown **located** into a `Diagnostic`, the unresolved
  imports become one each, and `bundleFailure()` writes them the way it writes
  a template that cannot be compiled, ending in the same `N errors in <app>`.

  The location comes from rolldown's `loc` and `id`, never its text, and the
  message from the first line of rolldown's plus its plain `frame` -- **not** the
  boxed code frame in `message`, which names the file again: a newline is the one
  character `diagnosticMessage()` lets through, so a file name holding one would
  still forge a line through that frame. The first line can quote a file too
  (`"x" is not exported by "b.js"`) and is cut at its first newline for the same
  reason. An unresolved import is named by its specifier, escaped by the
  producer for SIG-443's newline rule, rather than by rolldown's sentence, which
  quotes the importer's path. An error rolldown did not locate -- an entry it
  could not resolve, a write the file system refused -- stays a sentence, because
  pinning it on a file it is not about is a wrong answer said confidently; it is
  escaped with `escapeMessage()`, which is `diagnosticMessage()`'s rule given a
  name rather than a second copy of it, and a newline inside a path it quotes is
  the one thing left that the rule cannot tell from rolldown's own line breaks.

  **rolldown colours its messages itself** -- under `FORCE_COLOR`, and in a CI it
  recognises -- so SGR is taken off before the escape, with `ansiMatcher()` and
  `isSgr()` saying what a sequence and an SGR are. Escaping it instead printed
  `\x1B[31m[PARSE_ERROR] \x1B[0m` into exactly the log the colour was for. Only
  SGR: every other sequence, the retitle among them, is left for the escape to
  show, and an SGR inside a file name goes with rolldown's, which costs it only a
  sequence the terminal would have hidden anyway.

  **A warning rolldown prints itself is escaped before it is handed over.** Every
  log but an unresolved import and the one suppressed conflict goes to
  rolldown's own printer, which names `loc.file` and then the message as they
  stand -- so a module at that path calling `eval` wrote the retitle on a build
  that succeeded, found by review. `onLog` hands it a copy with the file through
  `escapeControls()` and the **first line** of the message through
  `escapeMessage()` -- the rest is the boxed frame, and a directory called
  `h<LF>WARN forged` printed a line of its own through it. Turning warnings
  into diagnostics was the larger answer and would change what every warning
  looks like, which is not this ticket's. A log counts as located only when its
  file is a non-empty string, because a JavaScript plugin's error comes back as
  the object it threw and `loc: null` beside an `id` threw a `TypeError` over
  the error it was meant to report.

  **And `bundleFailure()` escapes what it passes through**, which is the sink
  for the bundle step the way `writeDiagnostics()` is for a diagnostic: a file
  system error is Node's text and quotes its path as it stands, and an app root
  holding a retitle with a `node_modules/.sigil` that was a file printed
  `ENOTDIR: ... mkdir '.../h<ESC>]0;PWN<BEL>d/...'` raw (review round 2). It
  runs `escapeMessage()` over the message and keeps the error itself, so its
  class, `code` and `exitCode` survive; a sentence already escaped passes
  through unchanged. A newline inside such a path was the residual the rule
  could not tell from a line break, as above, and `escaped()` closes it for the
  errors it can tell (SIG-552).

  **A system error is one line, so `escaped()` escapes it whole (SIG-552).**
  `escapeMessage()` keeps line breaks for rolldown's own messages, which have
  structure of their own, and so a root called `h<LF>src/forged.ts:1:1: error: x`
  with a `node_modules/.sigil` that was a file printed `ENOTDIR: ... mkdir '/h`
  and then a line starting `src/forged.ts:1:1: error:` -- the shape an editor's
  problem matcher and a CI log parser read as a diagnostic. Node is the producer
  of that message and `escaped()` acts on its behalf, as `package`'s `quoting()`
  already does for the file system errors it catches: an error carrying a string
  `code` **and** a string `syscall` goes through `escapeControls()`, which writes
  the newline as `\x0A`, and anything else keeps `escapeMessage()`. Both
  properties, where `quoting()` asks for a `code` alone, because `escaped()` is
  also handed rolldown's errors and a `code` is not enough to say whose a message
  is: rolldown's own error has no `code`, the logs inside it carry one
  (`PARSE_ERROR`, `UNRESOLVED_IMPORT`) and none carries a `syscall`, measured
  against a failed write, a parse error and an unresolvable entry. A `syscall`
  with no `code` is not Node's either, and keeps line breaks. What was **not**
  closed was a file system failure rolldown met itself -- a `write()` into an
  `--out` under a file -- which arrives as rolldown's `UNHANDLEABLE_ERROR` with
  the path inside its own multi-line text and is rebuilt by `bundleError()` as an
  `Error` with neither `code` nor `syscall`; nothing in it tells the path's
  newline from rolldown's. SIG-559 closed it the first of the two ways: see
  "A write the file system will refuse is asked of Node first" below. The one that did lose its shape was `clean()`'s, which
  runs inside a rolldown hook: the hook kept `e.message` and `bundleApp()` threw
  `new Error(refused)`, so an `rmSync` failure reached `escaped()` with no
  `syscall` and printed the forged line (found by review). It keeps the error
  itself now, and a `chmod 555` directory under `dist/` provokes it unprivileged.
  Guarded by `escaped()` in
  `test/bundle-escape.test.ts` in both directions, and by a spawned build whose
  root holds a newline and a diagnostic-shaped line.

  The audit of everything else a failed bundle prints, each escaped where its
  sentence is built: the build's own refusal to write over a module the bundle
  read, a chunk that still holds JSX, `clean()`'s and `assertCleanable()`'s
  refusals in `_inspect.ts` (reached through `beforeWrite`, and naming both the
  output directory and an app module), the `N errors in <name>` line that ends
  every failed `check`, `build` and `package` -- the manifest's name is the
  app's -- and the `Not type-checked: no tsconfig.json in <root>` note. And
  `relativeTo()` names a file against the app's real root when the root as
  spelled does not hold it, because rolldown reports a module by its real path,
  and an app under a link was told about `../../../private/var/...`.
  `test/bundle-escape.test.ts` is the guard, spawned and piped, with rolldown's
  colour both off and on. The success path's tables and summary -- chunk names
  among them -- are not this entry's; they are the next one's.

- **A build that succeeds escapes what it names, and so do the type checker's
  two throws (SIG-456, SIG-457).** The two entries above escaped what a
  _failing_ build prints. A successful one still printed the app's name, its
  entry and its output path as they stood, in the plain form a pipe gets: a
  manifest named `n<ESC>]0;PWN<BEL>d` retitled the reader's window from every
  piped `sigil build`, `check`, `package` and `reference`, and one named
  `a<LF>FORGED` printed a line of its own. `writeSummary()` is the sink now, the
  way `diagnosticLocation()` and `diagnosticMessage()` are for a diagnostic: it
  runs `escapeControls()` over every run, for **both** forms, so a terminal
  shows `\x1B` where the canvas used to drop the character and the two still
  say one thing. `escapeControls()` rather than `escapeMessage()`, because a
  run is a word of one line with no line break of its own to keep. So
  `appRuns()` stays as it is and every other run a summary carries is covered
  with it; a run a producer already escaped, such as the `Not type-checked`
  note, passes through unchanged.

  The tables are the producers' to escape, cell by cell -- `printSizes()` and
  `printInlined()` in `build.ts`, `printBinaries()` in `package.ts` and
  `printTree()` in `_inspect.ts`. `table()` never let a raw sequence through,
  since the canvas drops it, but it dropped only the control character and kept
  the rest, so the size table called the entry `nh]0;PWNd.mjs` beside a summary
  that now calls it `nh\x1B]0;PWN\x07d.mjs`. A description in `--tree` goes
  through `escapeMessage()` instead, since its own line break is the table's to
  lay out. The failure sentences the SIG-447 audit missed go with them, each
  printed by `main()` as it stands and each found by review of this change rather
  than by a finished audit: `--bin`'s refusal of a walked command, whose name is
  a file's; `reference --check`'s `out of date in <name>`; `discover.ts`'s four
  refusals of a root it cannot read (no manifest, no runtime dependency, no
  entry, an `--entry` that is not there); `package`'s refusal of an `external`,
  which is `sigil.json`'s or the flag's; `config.ts`'s refusal of a root holding both
  `sigil.json` and `sigil.jsonc`; and `tree.ts`'s three, which name a
  command directory and are escaped by reading -- the one a review tried to
  reach arrived as a diagnostic first. Review round 2 found the same shape in `package`'s
  own refusals, which SIG-510 took: `parseTarget()`'s and `parseSpec()`'s echo of
  a `--target` or `--runtime` from `sigil.json` or the flag, `codesign failed for
  <file>` and the other `compile.ts` sentences quoting the output path, and
  `@ttylabs/sigil`'s update-check refusal of a `repo` that is not `owner/name`.
  The audit went past the three it was filed for: every path or program output a
  `throw` in `compile.ts`, `runtimes.ts` and `package.ts` interpolates -- the
  `bun` or `node` executable, the output path, the version a `node` printed, what
  a failing `tar` said, the cache root -- goes through `escapeControls()`, and
  what is left raw is a value already validated by `isVersion()` or built from
  a constant. A **file system** error is the other source: Node's `ENOTDIR` and
  `ENOENT` quote the path they failed on, so `package` catches the ones from
  `mkdirSync(out)`, the runtime fetches and the compile stage and escapes them
  with `escapeControls()` -- the whole line, since it is one line and a newline
  in the path is the path's -- where `escaped()` keeps line breaks for a message
  with structure of its own and would let a forged line start. What `tar` said is
  written a line at a time and indented, as `said()` writes a compiler's. Not
  done, and shared with `build` where it is not `package`'s alone: the bundle
  stage's `escaped()`, which no longer lets a newline in a root start a line
  for a system error (SIG-552, at the end of SIG-447's entry). `test/package-escape.test.ts` drives each one through a stub
  compiler or signer, skipped on Windows, which cannot make the names; the `tar`
  one is in `test/runtimes-integrity.test.ts`, the version a `node` printed in
  `test/package-command.test.ts`, and the `repo` in `test/updates.test.ts`.

  The three wraps that catch a file system error rather than a message
  -- the executable's and the embedded runtime's fetches, and `clean(out)` --
  are driven end to end in `test/package-command.test.ts` and each fails alone
  when removed. The cache is made unusable by pointing the mocked `cache()` at a
  file with a control character in its name, since `download()` makes its
  directory before it reaches for the network; and `clean()` is made to fail
  with a real `ENOTEMPTY`, by mocking `rmSync()` for one path to `rmdir` it,
  because a permission-based failure is not one under root and a CI job can be
  root. `--runtime bun@1.2.0` is the wrong version to provoke the first: a
  version in Bun's own download cache is resolved by `local()` and sigil's cache
  is never touched.

  `typecheck.ts`'s `ENOBUFS` error and its two `Failed to run the type checker`
  throws quoted the app's root and the `tsc` under it raw, and `main()` prints
  a thrown error as it stands. Each path goes through `escapeControls()` after
  `displayPath()`, and the suggested `-p` after `word()` -- a config whose name
  holds a control character is one that command cannot spell for a shell
  anyway, and printing it raw is the retitle. Node's own `run.error.message`
  is escaped the way `compile.ts` already escapes its spawn failures -- and no
  test pins that one, because Node's sentence names the executable it spawned,
  which is `process.execPath` and not the app's. The guards are the `an app
  whose root holds a control character` block of `test/build/typecheck.test.ts`,
  the `a build that succeeds` and `an app the toolchain refuses` blocks of
  `test/bundle-escape.test.ts`, spawned and piped, and `should escape what a
  summary names, on a terminal as well as off one` in `test/report.test.ts`.
  The spawned ones are skipped on Windows, which cannot make the names.

- **The compiler's output is read with one line ending, and with no 1 MiB
  ceiling.** SIG-355, both found with a stand-in `tsc` printing one error line.
  Ending it `\r\n` made `DIAGNOSTIC_RE`'s `.*$` miss every line, since `.` does
  not match `\r`, so the build said `tsconfig.json: error: the type checker
  exited 2 without reporting a diagnostic:` over the raw text and `1 error`
  where it should have said `src/index.ts:3:5: error: TS2322: ...`. The output
  is normalized to `\n` before it is read, which also keeps a `\r` out of the
  unlocated dump, where a terminal would read it as a cursor movement. It is
  load-bearing for an app on TypeScript 5 or 6 on Windows, by reading their
  source rather than by running one there: `ts.sys.newLine` is `os.EOL`, and the
  `--pretty false` reporter ends each diagnostic with `host.getNewLine()`, so
  every such error used to collapse into the fallback -- the build still failed,
  with no file or line. TypeScript 7.0.2 writes `\n`, which is why
  `should report a type error, with the file and the position` already passed on
  Windows CI. And `spawnSync()`'s default `maxBuffer` is 1 MiB, so 15,000 lines
  (about 1.2 MiB) failed the build with `spawnSync .../node ENOBUFS` instead of
  printing them -- an app mid-migration is exactly the one with that many.
  `TSC_MAX_OUTPUT` is 128 MiB **per stream** -- `maxBuffer` counts stdout and
  stderr apart, so the two together can reach twice that -- about a million and
  a half diagnostics, and finite on purpose: `Infinity` works (checked) but leaves V8's longest string,
  536,870,888 code units, as the real bound, which fails as
  `ERR_STRING_TOO_LONG`. Past the limit the error says so in words and names
  `tsc --noEmit -p <project>` rather than passing `ENOBUFS` through, and the
  partial output is not parsed, because the compiler was killed and a prefix
  of the diagnostics is not all of them. The `-p` it prints is relative to the
  app's root, where `tsc` ran -- usually just `tsconfig.json` -- and goes
  through `word()`: the first version printed the absolute path bare, so an app
  under `app dir`, which a Windows profile directory often is, got a command a
  shell splits in two. `word()` moved out of `commands/reference.ts` into
  `src/shell.ts` for it rather than being copied. `maxOutput` exists for the
  test, the way `tsc` does.
- **A compiler stopped by a signal did not finish, and the report says so.**
  Found by review of SIG-355, and older than it: a diagnostic followed by a
  `SIGKILL` came back as that one diagnostic, reading as the whole report, and a
  silent `SIGKILL` as `the type checker exited without a status`, which names
  no cause. `run.signal` now adds an error naming the signal -- "may not be all
  of them" when something was reported, the raw output when nothing was --
  which is the `ENOBUFS` branch's own reasoning: a prefix is not the whole. The
  test is skipped on Windows, where a process killing itself is
  `TerminateProcess` and the parent sees an exit code rather than a signal.
- **The type-check fixtures are excluded from the package's own tsconfig.**
  `test/fixtures/typecheck/broken/` holds a deliberate type error, and a suite
  that fails on its own fixture is a suite nobody can run. Same exclusion the JSX
  template fixture already needs, for the same reason.

- **rolldown is a devDependency of the app, and what the build produces still
  depends on nothing.** Three dependency questions that are easy to conflate and
  are not the same: `@ttylabs/sigil` has none and that stays a hard constraint;
  `@ttylabs/cli` is a devDependency of an app, like `tsc`, so it may take a
  bundler and a parser; and the _output_ is the app plus sigil's runtime inlined,
  which depends on nothing because sigil has nothing to bring and a bundler is a
  compiler rather than a runtime -- nothing it emits imports it. rolldown rather
  than rollup because tsdown already builds this repo with it, so there is one
  bundler and not two, and because it embeds the same oxc the extraction pass
  reads. `should declare every dependency it has taken, and no more` in
  `packages/cli/test/cli.test.ts` writes them out rather than counting them, so taking a new one is an edit somebody
  makes on purpose.
- **The toolchain runs from its own source, and that is a different thing from
  building itself.** `node packages/cli/src/sigil.ts build ...` works with no
  build step, which is the dev loop the acceptance test wants -- edit a pass,
  run it against a fixture, see the bundle. What it does _not_ do is make
  `@ttylabs/cli` self-buildable, and the two got conflated once: `sigil build`
  can never produce a standalone bundle of it, because `oxc-parser` and
  `rolldown` are **native `.node` binaries** and no bundler inlines those. The
  published bin imports them externally and npm installs them, which is correct
  and is why the toolchain is a devDependency rather than a bundled artifact. A
  zero-dependency bundle is a promise about _apps_, and an app with a native
  dependency is the one kind that cannot have one.
- **Running from source costs the angle-bracket type assertion.** `<Error>e` is
  ambiguous with JSX, so Node's stripper refuses it outright rather than
  guessing -- `(e as Error)` is the spelling that survives. That is the same
  rule already recorded for a command module, where an `enum` or a namespace
  with a runtime body is Node's limit rather than this package's, met from the
  inside for the first time.

- **`sigil build` generates the executable rather than looking for one, which
  is the Next.js answer.** Next never hunts for your entry, because you do not
  write one: routes are a directory convention, config is found by filename, and
  the framework supplies the server -- `output: 'standalone'` literally
  _generates_ `server.js`. The same applies here. A sigil bin is a shebang, an
  import and a call to `main()`; nobody should have to write it, and a build
  that goes looking can pick the wrong file. That is not hypothetical: this
  package's own `bin` names `dist/sigil.mjs`, so a build that followed the
  manifest would have parsed its own minified output.
- **The generated entry composes rather than transforms.** It imports the app's
  schema module and spreads it, then passes `commands` over the top -- so there
  is no source rewriting anywhere, and everything the app said about its name,
  options and hooks survives untouched. `commands` is the one property the build
  knows better than the app does; `version` and `defaultLocale` fill in only
  what the schema left out (see the entry on `version` below). A schema export
  may be a function, because a
  schema that reads the environment has to be built rather than declared, and it
  is called exactly where the app would have called it -- and awaited, which is
  the entry below.
- **A schema function is awaited, so an `async` one is a schema rather than a
  Promise.** SIG-353. The entry called `declared()` and spread the result, so an
  `async` schema spread a Promise: the built app said `Usage: app1.mjs`, with no
  description and none of the root options, and the build reported success with
  no warning. `sigil reference` already awaited the same export
  (`schemaFrom()` in `src/reference/load.ts`), so two commands of one toolchain
  disagreed about what a valid schema export is. The entry now awaits **what
  the export resolves to**, a function's result or the export itself: awaiting a
  plain object hands it straight back, a sync function returning a Promise is
  an async schema too, and so is a Promise exported outright -- which
  `await declared()` alone still spread into nothing, and which `sigil
  reference` took only because an `async` function adopts a Promise it returns,
  so its check for a schema was asked of the Promise. Both now say
  `await (typeof declared === 'function' ? declared() : declared)`, and both
  **refuse what that resolves to unless it is an object**, in one sentence,
  `SCHEMA_EXPORT` in `generate.ts`: "the schema object, a function returning
  one, or a Promise of one". A Promise of a _function_ is not called -- the
  message first said "a Promise of either" while refusing exactly that -- and the
  entry used to spread `null`, a string or a function into an app with no name
  or options, which is this ticket's silent loss by another door. The build
  cannot see that statically, so the generated entry refuses at startup, through
  the handler below; `undefined`, an entry with neither export, is refused with
  it, since reference refuses it and agreeing is the point. The `cjs` form `sigil package
  --runtime node` bundles cannot hold a top-level `await`, so there the same
  chain runs inside the async IIFE the call was already in, which is the same
  code moved rather than a second rule. `test/async-schema.test.ts` runs the
  fixture from source, built, and as the `cjs` bundle node would embed, through
  one `describe.each`, and asserts the three print the same help; it builds a
  Promise export and a throwing one from the same fixture with `--entry`; and
  `tree.test.ts` pins both shapes of the entry.

  **A schema that throws or rejects is rendered by `errorHandler()`, and only
  the schema's failure is.** It was not a regression and it was the same line:
  a schema function that threw reached Node's own uncaught report, with a stack
  and the whole minified source line it sat on -- about 1.8 kB in the ESM entry
  and 11 kB from line 1136 of the `cjs` bundle, measured -- where the rule
  `main()` keeps is the message and never a stack. There is no `main()` yet to
  catch it, so the entry resolves, composes and dispatches in one chain,
  `Promise.resolve().then(resolve).then(compose).then((schema) => main({ schema
  }), (err) => errorHandler(err))`, which renders `Error: schema threw` and sets
  the exit code through `errorExitCode()` as anything `main()` catches is, an
  `exitCode` on the error included. The built-in handler and no other, because
  the settings that could name another are on the schema that failed to arrive.
  It is the built-in handler's rendering and not quite `main()`'s: no catalog is
  loaded this early, so the `Error:` prefix is the English one whatever the
  locale. The **two-argument** `.then()` rather than a `.catch()` is the
  decision: with `errorHandler: false` an app asks `main()` to reject, and a
  `.catch()` after the call would render that rejection instead of leaving it to
  the app -- `should leave a rejection main() was asked to make as a rejection`
  fails against exactly that sabotage, and the render tests fail against
  dropping the handler. The spread of `{ ...schema, commands }` is
  **`compose()`, a step of its own**, for the same reason read the other way:
  written inside the call it ran in the fulfilment handler whose sibling is
  `errorHandler`, so a schema with a throwing enumerable getter escaped to
  Node's report, where from source `main()` reads the getter and renders it
  (review round 2; `should render a getter that throws when the schema is
  spread` fails against moving it back). Nothing an app relies on moved: every
  path that changed used to crash or lose the schema. One case the entry cannot
  reach: an ESM schema module that exports a **rejected Promise** and then
  awaits at top level has its rejection reported by Node before the entry has
  attached a handler to it -- the same report a source runner gets, since the
  module is still evaluating when it happens.

  **Not settled here:** the dev runner `sigil new` scaffolds
  (`src/scaffold/index.ts`) passes the export to `main()` as it stands, so an app
  whose schema is a function or a Promise behaves the same from source and built
  only if its own runner awaits it, as the fixture's `dev.mjs` does.

  Every other place the toolchain reads the schema export was checked for the
  same sync-only assumption, and none has it, because none runs the export:
  `readAppCommands()` (`discover.ts`), `readAppCatalogs()` (`i18n.ts`) and
  `readSchemaUpdateCheck()` (`update-check.ts`, which `sigil package` refuses on)
  each look for the outermost object literal declaring a key **anywhere in the
  module**, so a literal returned from an `async` arrow is found exactly as a
  bare one is -- measured for `readAppCommands()` and `readSchemaUpdateCheck()`,
  which give the same answer for a literal, a sync function and an async one,
  and `readAppCatalogs()` is the same `outermostWith()` walk. `main-settings.ts` reads the default export
  as a literal and gives up on a function of either kind, keeping the general
  message, which is its recorded rule. `sigil check` is `inspect()`, which is
  the static passes above.

- **A built app's `version` is the schema's when the schema states one, and the
  manifest's fills in the rest (SIG-536).** The entry wrote `version` over the
  schema's own, so a schema saying `'9.9.9'` over a manifest saying `1.0.0` was
  `9.9.9` from `main({ schema })` and `1.0.0` from `node dist/app.mjs
  --version` -- the same app answering differently from source and built, and a
  version the app stated silently replaced. The override had a reason, and it
  was **measured before it was narrowed** rather than assumed: a bundle has no
  `package.json` beside it, and a version read off `import.meta.url` reads
  wherever the bundle was written.

  Three shapes of that read, built and run. A schema **function** reading
  `../package.json` from `src/index.ts` printed the right version by coincidence
  -- `dist/app.mjs` and `src/index.ts` sit at the same depth -- while the same
  function in `src/lib/version.ts` reading `../../package.json` threw `ENOENT`
  out of `--version`, and with a `package.json` one directory above the app
  printed **that** file's version instead. A version **computed at import**
  from such a read threw at import in the deep case, which is before
  `compose()` runs, so the override never saved it -- and printed the wrong
  file's version in the wrong-file case, which it did save.

  So the rule is **a string the schema declares wins; a function is still
  replaced; nothing declared is filled in.** In the generated entry it is
  `typeof schema.version === 'string' ? schema.version : '<manifest>'`, applied
  to the _resolved_ schema, so a function or Promise export is covered too. A
  function stays replaced because it is the spelling `Schema.version` documents
  for exactly this read, and a plain `??` was tried first and broke it. The
  limit, stated plainly: a version **string computed eagerly** from a read that
  resolves to the wrong file is now what the app prints, where the bake used to
  hide it, and a string cannot be told from the literal it was computed from at
  run time. No warning and no comparison against the manifest is added for it --
  the app that computes its version should declare a function, which is what
  the type's own documentation says. The same holds for a string computed from
  the environment, `process.env.npm_package_version ?? '0.0.0'`: set under
  `pnpm dev` and unset when the built bin is run directly, so the built app
  prints `0.0.0` where the bake used to supply the manifest's. And "a function
  is still replaced" means when the manifest has a `version`: with none,
  nothing is baked and the function stands.

  `defaultLocale` is the same precedence with none of the exception: nothing
  computes a locale from a path, so a `defaultLocale` the schema declares simply
  wins over `"locale"` in `sigil.json`, and the config fills in only a schema
  that said none. The consumers of the baked version were checked for a reliance
  on the manifest always winning, and there is none: `--version`, and the update
  check, which reads the same composed schema (`updates/auto.ts`) and so now
  checks against what `--version` prints. `sigil package` bundles through the
  same `writeEntry()`. `a version and a default locale the schema states` in
  `test/build/bundle.test.ts` builds each shape and runs it, and was swept: the
  old override fails three of its five, and a plain `??` fails the function
  case.

- **One `quote()` for every string the toolchain prints as source, and it
  escapes the union of what the two copies did.** SIG-353. `generate.ts` and the
  template emitter each had one: the first escaped the two line separators after
  `JSON.stringify` "because they would end the string", the second escaped
  nothing after it and said JSON "escapes every control character". Both
  reasons were wrong. The separators have been legal in a string literal since
  ES2019 and node parses one; they are escaped anyway because V8 still **counts
  them as line breaks** -- measured, a raw U+2028 in a string on line 1 reports
  a throw on line 2 as line 3 -- while editors and sourcemaps count `\n`, so a
  raw one moves every line number after it. And JSON leaves `DEL` and the C1
  controls raw, so the second claim was false of exactly the set the root
  `AGENTS.md`'s escape rule adds to C0. The shipped bytes were never at risk --
  the build's own escape pass runs after the minifier, which would fold any
  escape back -- so escaping `\p{Cc}` here is about the generated module being
  what its comment says, not about what ships. The regex names the separators
  as `\p{Zl}` and `\p{Zp}` rather than spelling their escapes: an edit tool
  turned a typed escape into the raw character on the way into the file,
  which is a regex literal containing a line terminator. This file's own bullet
  about specifiers held the two raw characters between backticks too, where it
  meant to show their escapes; it says it in words now.
  It lives in `src/template/emit.ts` and `generate.ts` imports it, because the
  build already depends on the template emitter and not the other way round.
  Its second step is `escapeUnseen()`, which `generate.ts`'s `backtick()` uses
  too: a translated description is a `__` key printed as a template literal,
  which JSON cannot quote, and it wrote `ESC`, `DEL` and C1 into the module raw
  while the untranslated path escaped them. `\uXXXX` cooks back to the
  character, so the key the tag looks up is unchanged. The other two places
  that printed a string as source with a bare `JSON.stringify` use `quote()` as
  well: the utility sheet `shake.ts` splices into a module, and the `define`
  value `update-check.ts` hands the bundler -- each pinned by a test that fails
  with the bare `JSON.stringify` put back.
- **The build summary's `Loads` column reads rolldown's graph, not "is it the
  entry".** SIG-353. Every chunk but the entry said `lazy`, and on a scaffolded
  app the 0.8 kB entry statically imports about 12 kB more, so what `--help`
  pays for was labelled as though a command had to ask for it -- which is the
  opposite of what the column is there to say. `chunkLoads()` in `bundle.ts`
  walks the static closure of the entry through each chunk's `imports` and calls
  what it reaches `startup`; everything else is `dynamic`. Walked rather than
  read off `isDynamicEntry`, which answers a different question: a chunk that is
  an `import()` target and also statically imported by the entry loads at
  startup, and one only a dynamic chunk imports statically is no dynamic entry
  and is still reached only through an `import()`. `BuiltChunk.entry` became
  `BuiltChunk.loads` rather than gaining a second boolean beside it, so there is
  one answer to "when does this load". The labels are not translated, as nothing
  else in that table is.

  **The third label is `dynamic` and not `lazy`, because `lazy` claimed what
  the graph cannot prove.** Review round 2 traced the loads of a built app: the
  parser (31.8 kB) and the topic table load on **every** run, and `--help` adds
  the theme (127 kB), help, output and label -- all of them labelled `lazy`,
  because `main()` reaches them through its own `await import()`. That is the
  mislabelling `startup` was introduced to fix, arriving through the runtime's
  imports instead of the app's. Making `lazy` true would mean proving which of
  the runtime's dynamic imports `main()` always reaches, which is a question
  about its control flow over argv, asked of a minified bundle, and an answer
  that moves whenever the runtime does. So the label says what the graph does
  prove -- reached only through a dynamic `import()`, the runtime's own
  included, which says how a chunk is reached and nothing about how often --
  and `build-command.test.ts` asserts a `dynamic` row and no `lazy` one.

- **A `sigil.json` error names the file that was read.** SIG-353. Every message
  `config.ts` writes opened with `CONFIG_FILE`, which is `sigil.json`, so a
  mistake in a `sigil.jsonc` sent its author to a file that was not there. The
  readers now take the layer's own name, which is what the shared validator's
  messages already used. `CONFIG_FILE` stays for what it says it is -- the name
  `sigil new` writes and the one named where there is no file. Not fixed here
  and worth knowing: `sigil package`'s `Using bun from sigil.json.` note has the
  same shape, because `readSigilConfig()` does not report which file it read.
- **The namespace is spread before it is read.** `app.default ?? app.schema` is
  a _static_ reference to a named export the module need not have, and a bundler
  resolves that at build time -- rolldown warns that it will always be
  undefined. `{ ...app }` asks at run time, which is when the answer is known.
- **An import the bundler cannot resolve is an error, not a warning.** Left
  alone it becomes an _external_, so the bundle reaches for it at run time and
  the zero-dependency promise is broken with nobody told. Found immediately: a
  fixture app with no real `node_modules` built "successfully" while importing
  `@ttylabs/sigil` at run time.
- **...which is asked after the write, because that is the only place the answer
  exists, and for a while it was asked where there was no answer at all.**
  `rolldown()` builds nothing -- its own documentation says the module graph is
  not built until a method on the bundle is called -- so a check sitting between
  it and `bundle.write()`, which is where this one sat, read an empty array every
  single time. The entry above was true when it was written and had quietly
  stopped being: measured, an app importing `totally-not-a-package` built and
  reported success, and so did one whose JSX reached for `react`. What hid it is
  that a **relative** specifier is a hard error out of rolldown itself, so the
  obvious repro still failed the build; only a **bare** one is downgraded to
  "treating it as an external dependency", which is exactly the shape the gate
  exists for. It was untested, which is how a check comes to be dead.
  Neither plugin hook can host it -- `buildEnd` and `generateBundle` both run
  _before_ the warning is reported, measured -- and `generate()` first with
  `write()` after is worse: the `transform` hook runs again for the second call,
  so every template would be compiled twice and `templates` would come back
  doubled. So it is one write, asked afterwards, and what was written is
  **unwound**: exactly the files rolldown reported, the sourcemaps among them,
  plus any directory of theirs that is now empty -- and the unwind never throws
  over the error it is unwinding for, since `force` covers a file that is not
  there and not a name that turns out to be a directory, which is
  `ERR_FS_EISDIR`. Two guards of the same kind sit in that function, each closing
  something rolldown 1.2.11 cannot produce -- a path that climbs out of `--out`,
  and a removal that fails -- because the one operation there is a delete on a
  failure path, which is not where to rely on somebody else's validation or to
  swap a real diagnostic for one about the file system. A refused build that leaves a
  bundle which would die on first use has answered the question and then handed
  the thing over anyway. The output directory itself is never removed, because
  `--no-clean` means it may hold somebody else's files.
- **The bundle is closed in a `finally`, and there is exactly one leak rather
  than the three the ticket named.** `close()` releases a **native** handle, so
  what it does not release is not something the garbage collector will get to,
  and rolldown's own documentation says to call it even when the build failed --
  and it was written as the statement immediately after `bundle.write()`, which
  is the one path where none of that is true. Measured before anything was
  changed: an `--out` that is an existing file makes `write()` reject with
  `Could not create directory for output chunks: <out>`, and `close()` was never
  reached. An `--out` inside a read-only directory does the same. What the ticket
  also said, and what the first version of this entry repeated, is that the
  unresolved gate, `undo()` and `escapeControls()` could leak it too -- and that
  is **false**: `git show main:packages/cli/src/build/bundle.ts` puts `close()`
  above all four of them, so every one of them already ran with the bundle
  closed. Found by review round 1, and worth keeping because it is the argument
  that was inherited rather than checked.
- **So the wide bracket is about where the correctness lives, not about a second
  leak.** A `finally` around the write alone would have closed the same one
  path. The eager call was right only because nothing between the write and it
  threw, which is a property of the fifty lines under it rather than of the call
  -- everything added since happened to be added _after_ the close, and one
  statement added before it would have brought the leak back with nothing to
  notice. A `finally` over the whole use of the bundle is right by its shape, and
  it closes exactly once on one path, so "was it closed" has one answer to check
  rather than one per exit. The bracket begins where the bundle **exists**, which
  is after `await rolldown()` returns rather than at the call, because a
  `rolldown()` that rejects hands back no reference for anything here to close;
  measured against rolldown 1.2.11, an `options` hook that throws rejects before
  a bundle is constructed and a missing input resolves to one, so there is no
  reachable path where a bundle exists and this function cannot see it.
  `writeEntry()` is before all of it.
- **`close()` never decides what the build answered, on either path.** A
  `finally` that rethrows swaps the real diagnostic for one about releasing a
  handle, which is the rule `undo()` already follows one function along -- and it
  is swallowed on the success path too, rather than raised there, because the
  asymmetry would have to be stated as "releasing the bundle is fatal only when
  everything else worked". What that reading produces is a refused build sitting
  beside a bundle that is complete, escaped and executable: the shape `undo()`
  exists to prevent, with nothing left to unwind. Unlike the two guards in
  `undo()` this one is **reachable** -- measured against rolldown 1.2.11, a
  plugin whose `closeBundle` hook throws throws out of `close()` as a
  `PLUGIN_ERROR`, and this build's one plugin has only a `transform` today.
- **A second `close()` is not a no-op, which is why the eager call was replaced
  rather than joined to the `finally`.** The first version of this said closing
  twice was harmless, from a probe that only asked whether it threw; review round
  2 asked the rest. Measured: a second `close()` resolves and leaves `closed`
  true, and it runs every `closeBundle` hook **again** -- a counting hook reached
  3 after three closes, and a throwing one threw from each. So a joined pair
  would run a plugin's teardown twice for one build, which makes one close a
  correctness argument rather than the tidiness one ("two closes would be two
  answers") it was first written as.
- **Whether `close()` was called is asked by mocking `rolldown`, because the
  bundle is `bundleApp()`'s own.** Nothing outside that function can see it, and
  the alternative is a seam whose only reader would be the test. So
  `test/build/bundle-close.test.ts` wraps the real `rolldown()` the way
  `blame.test.ts` wraps `compile()`: the real bundler runs, the real app is
  bundled, the real files are written, and the wrapper adds a record of the
  `close()` calls and a way to make one fail. `close` is redefined **on the
  instance** rather than reached through a `Proxy`, because rolldown's bundle
  reads private fields off `this` and a proxy receiver fails `write()` with
  `Receiver must be an instance of class` -- measured. It is a file of its own
  because `vi.mock` is hoisted and module-wide, so every test in the file it sat
  in would run through the wrapper. Whether the next `close()` fails is set by
  the same call that clears the record rather than reset in a `beforeEach`,
  because a reset no assertion can see is a guard that reads as load-bearing and
  is not -- review round 1 deleted one and started from `true`, and all four
  tests stayed green.
- **What the record holds is each `close()`'s _outcome_, because a test about a
  `close()` that throws has to be able to see that one did.** Asserting only the
  absence of the thrown message locks the `catch` and not its premise: review
  round 2 deleted the line that arms the failure and all four tests stayed green
  again, which is the same defect one level in. So the mock records
  `close:threw` or `close`, and the two swallow tests assert which -- the second
  time this file was told that a line you can delete while the suite stays green
  is the shape to look for.
- **The command-level pin uses `--no-clean`, because that is what makes an
  existing file reach the write.** `clean()` is a single
  `rmSync(out, { force: true, recursive: true })`, so without the flag an `--out`
  that is a file is simply **deleted** and `write()` makes a directory where it
  was: exit 0, measured. The directory is `write()`'s rather than the clean
  step's, which is the half the first version of this got wrong. A read-only
  parent provokes the same rejection and would have to be skipped on Windows,
  where a mode of `0o500` stops nothing being created inside it, so the file plus
  `--no-clean` is the spelling that runs on all nine of CI's combinations.
- **JSX compiles against `@ttylabs/sigil`, because rolldown's default is
  `react`.** A `.tsx` holding one JSX element built, reported success, and died
  the first time the command was run: `Cannot find package 'react' imported from
  <out>/chunks/show-….mjs`. That is the shape `--external` is written for one
  entry along -- a build that reported success and an executable that dies the
  first time it is used -- and it hit the syntax this file calls _canonical_. It
  was not the template work that caused it: with `MODULE_RE` at its old
  `/\.[cm]?[jt]s$/` and at its current value the output is identical down to the
  content-hashed chunk name, because rolldown transforms a `.tsx` whether or not
  the template plugin's handler is ever called.
- **rolldown reads the app's `tsconfig.json` itself, and that was measured before
  anything was written.** `tsconfig` defaults to `true` and is resolved by
  walking up from each _module_ rather than from the working directory -- proved
  by building an app from a different cwd and watching its own config win. So an
  app naming `jsxImportSource` always built correctly and the defect was only
  ever rolldown's default; byte for byte, such an app's bundle is what it was
  before this changed. Which is also the argument against the other candidate:
  a `sigil.json` key, or a `tsconfig` reader of the build's own, would be a
  second place to say a thing the app's editor and its own `tsc` already obey,
  and reading one means JSONC and an `extends` chain rather than a lookup.
- **`importSource` and nothing else, which is the whole of the decision.**
  Measured against rolldown 1.2.11: `transform.jsx.importSource` beats a
  `jsxImportSource` from the tsconfig, and everything else about the transform
  stays the app's -- `jsx: "react-jsxdev"` still reaches
  `@ttylabs/sigil/jsx-dev-runtime`, `jsx: "react"` still emits
  `React.createElement`, and `jsx: "preserve"` still preserves. Adding
  `runtime: 'automatic'` beside it was tried and **rejected**: it does fix
  `preserve` and the classic runtime, and it silently costs `react-jsxdev` its
  dev runtime, which is a configuration this framework publishes a runtime for
  and whose positions are the only way a JSX frontend carries one. Re-measured
  against rolldown 1.2.11 when `preserve` was closed, because that was the
  candidate for closing it, and the rejection holds -- with a distinction the
  first re-measurement missed. **Which** marker disappears depends on whether the
  output is minified, and only one of the two is what `sigil build` writes:
  unminified, `runtime: 'automatic'` takes the `jsx-dev-runtime` region and
  `_jsxFileName` with it, while **minified**, which is the default, both are
  already gone and what the option removes is the `panel.tsx` string and the
  `fileName` property. That is exactly the marker the `jsx-dev` fixture was built
  to pin -- a string survives minification where an identifier does not -- so the
  test was right and the sentence describing it was measured on the wrong build.
  A third cost turned up with it: the option makes rolldown report a **second**
  `CONFIGURATION_FIELD_CONFLICT`, about `compilerOptions.jsx`, which the
  suppression above does not match because it is scoped to `jsxImportSource`, so
  that path would have printed a warning on every build of exactly the app it was
  meant to fix. Both halves are already pinned, which is the part worth knowing:
  `should leave the rest of the JSX transform to the app` asserts that the bundle
  contains `panel.tsx` **and** that no `CONFIGURATION_FIELD_CONFLICT` reached
  stderr, so adding the option fails that one test twice.
- **`jsx: "preserve"` is refused, and it is refused by _detecting_ it rather
  than by configuring it away.** It is the third door onto "the build reported
  success and the executable dies the first time it is used": rolldown obeys the
  setting, the bundle keeps its JSX, and running it dies with
  `Unexpected token '<'`. The first version of this file said that was worth
  knowing rather than fixing, on two arguments, and the first of them is weaker
  than it looks. `tsc` leaving JSX in place is _useful_ -- a bundler or Babel
  picks it up next -- while a bundle is the end of the pipeline, so there is no
  next tool and the only executable the setting can produce is one that will not
  parse. A setting with no reachable good outcome is not a preference the build
  has to honour. The second argument -- that refusing needs a tsconfig reader of
  the build's own -- is answered by not reading the tsconfig: what the gate asks
  is a question about **what was written**, which needs no config at all and
  answers for every other route to the same end state. Measured, that set is
  smaller than it sounds: `preserve` on a `.tsx` is the **only** tsconfig `jsx`
  value that leaves raw JSX behind -- `react-native`, which `tsc` also treats as
  preserving, is compiled by rolldown -- and `compilerOptions.jsx` does not reach
  a `.jsx` at all, exactly as `jsxImportSource` does not. So configuring would
  have needed to enumerate a set the detection never has to know -- and review
  round 1 widened the sweep without finding another member of it: an `extends`
  chain whose base says `preserve` and a `@jsxRuntime`, `@jsx` or
  `@jsxImportSource` pragma over a `preserve` tsconfig all leave raw JSX, and the
  gate catches each. Two near misses are worth knowing because they look like
  routes and are not. `"jsx": "Preserve"` with a capital P **compiles**, so
  rolldown does not read the value the case-insensitive way `tsc` does. And a
  `.js` holding JSX never reaches the gate at all: rolldown refuses it with
  `[PARSE_ERROR] Unexpected JSX expression` whatever the tsconfig says.
- **The gate parses; it does not search, and that is measured rather than
  cautious.** A regex over minified output is what the ticket warned about, and
  it fired **twice** while this was being written: the runtime's own error
  strings carry `<box>`, `<text>` and `<raw>`, so a probe for `<text` reported
  JSX in bundles that had none, and `panel.tsx`'s doc comment carries the word
  `jsxDEV`, so a probe for that reported the dev transform in a bundle that had
  preserved. What is asked instead is that the chunk's tree holds a `JSXElement`
  or a `JSXFragment`, found by parsing with `lang: 'jsx'` and walking with the
  repo's own `visitorKeys`-driven `walk()`.
- **It asks the tree because a parse differential got it wrong, and the
  differential's failure is the entry worth keeping.** The first version asked
  whether the chunk fails under its own name and _parses_ when the same source is
  offered as `.jsx`, on the reading that the extension moves one axis. It moves
  **two**: oxc reads the _source type_ off the filename as well, so a `.mjs` is
  always a module while a `.jsx` with no `import` or `export` in it is inferred a
  **script** -- and a script may do things a module may not. Every module-only
  error therefore read as "JSX must be why". Reported by the coordinator with an
  Annex B HTML comment, which the build refused with a message naming `jsx` about
  a file holding no JSX at all; hunting the class turned up four more shapes -- a
  `-->` line, and `await` used as a variable, a class name or a label -- and
  nobody had enumerated the set, which is the argument. A JSX **node** is the
  thing the gate is entitled to say, so it says that instead of inferring it.
- **Pinning the source type was the other candidate and it is a false-negative
  machine.** It is the obvious tidy-up once the source type is known to be the
  confounder, and `should still find JSX in a chunk a module is not allowed to be`
  exists to stop somebody taking it: measured over 180 combinations of a name, a
  body and a JSX element, pinning `sourceType: 'module'` on the JSX parse loses
  the JSX in **50** of them -- every chunk that holds real JSX _and_ something a
  module may not do, where the pinned parse fails before the walk can see
  anything. The only job of that parse is to hand the walk a tree, so the
  permissive reading is the right one. The same measurement says pinning the
  _first_ parse changes no answer in any of the 180, so neither is pinned and
  there is one mechanism rather than two masking each other -- which is what the
  first attempt at this fix had, with each of the two sabotages passing because
  the other guard covered it.
- **The first parse is a cost filter, not half the answer.** It cannot change
  what the gate reports, and that is a proof rather than a measurement: JSX is a
  syntax error in JavaScript, so a chunk that parses under its own name cannot
  hold a JSX node and the walk would find nothing. What it buys is that the
  **AST is never deserialized on a build that is fine** -- measured, asking only
  about the errors over 9 chunks is 2.0ms and touching `.program` as well is
  9.9ms, which is why `parses()` and `parseTree()` are two functions. Deleting it
  changes no answer and fails no test, which is what a filter should do and is
  said here so the next reader does not take the silence for a gap.
- **What makes the gate safe is structural, not the corpus.** A chunk is oxc's
  own parse-and-print output of the app's modules, so anything rolldown could
  emit, rolldown has already parsed -- which is why a chunk that parses as
  neither JavaScript nor JSX can be left alone without that being a hole. The
  corpus is corroboration and is worth keeping as such: zero false positives over
  114 chunks (every fixture's bundle, `packages/cli/dist`, `packages/sigil/dist`),
  and 37 hand-built spellings run against the shipped gate -- the coordinator's
  nine, and `a < b > c`, a regex holding `<`, a comparison that looks like a
  generic call, a shebang, top-level `await`, `import.meta`,
  `with { type: "json" }`, `import defer`, `using`, a class static block,
  `#x in o`, `with`, a decorator, an empty chunk, a BOM, CRLF, an emoji string, a
  `<const T,>` arrow, a `<string>y` assertion, an IIFE, a lone sourcemap comment,
  and the five module-only shapes above. Two of those spellings had been recorded
  wrongly before, which is the other reason the structural argument leads now: an
  HTML comment was filed under "parses as both" and does not parse as either.
- **A chunk that parses as neither JavaScript nor JSX is deliberately left
  alone.** Refusing it would be the false positive the ticket said is worse than
  the status quo:
  `oxc-parser` and the oxc inside rolldown are separately versioned, so a grammar
  this one is behind on would read as a broken bundle and fail a build that works.
  What that gives up is the bundle nothing can parse for some other reason, which
  is not this failure and has nobody claiming it. It also settles the sourcemaps
  for free -- a `.map` fails both parses -- which is why the skip for an asset is
  a **cost** guard rather than a correctness one: the maps are the largest files
  in the output -- 288 kB of maps against 111 kB of chunks on the fixture, which
  is 399 kB together and was written down as the maps alone until review round 1
  weighed them -- and reading them takes the pass from 2.33ms to 3.14ms. Finding a test for it took three goes, and the
  two rejected ones say where the line is. A sourcemap proves nothing, because the
  conservative branch excludes it anyway. An asset named `.jsx` proves nothing,
  because its own extension makes the first parse succeed. What is left is two
  things the skip really does decide: an asset with no file behind it is not
  **opened**, and an asset that is JSX under a name that is not -- `notes.map`
  holding `const a = <text>x</text>;`, which is what an app shipping a template as
  an asset looks like -- is not **reported**. The second is the one a
  `try`/`catch` around the read could not fake, which is why both are asserted,
  and it is why this is a cost guard for what rolldown emits rather than for
  everything.
- **What it does not catch is `jsx: "react"`, and that is the boundary rather
  than a gap.** That emits `React.createElement` and parses perfectly: a bundle
  that will not _run_ rather than one that will not _parse_. It is what this file
  already records as the app's own choice, and an app that really does depend on
  React can make it work with `--external react`. The gate proves one thing --
  node cannot load this -- and refuses exactly that.
- **It reads the files rather than `written.output[].code`, which is byte
  identical.** Measured: `write()` hands back exactly what is on disk, sourcemap
  comment included, so reading would have cost nothing. The file is read anyway
  because the whole reason `escapeChunks()` exists is that rolldown's
  in-memory view of a chunk and the bytes it finally writes came apart once, and
  a question about whether **node** can parse the bundle has to ask the bytes
  node will read. The cost is 2.7ms for a 9-chunk 111 kB bundle and 4.8ms for 44
  chunks of 182 kB; end to end a `sigil build` of the fixture goes from 118ms to
  121ms, interleaved.
- **The message names `jsx`, because that is the fix.** A message about a syntax
  error in generated code sends the author to the generated code, which is not
  where the problem is. It names the offending chunk too, since an app with one
  `.tsx` among fifty modules has to be able to find it, and it says why
  `preserve` cannot work here rather than only that it did not. The build is
  refused through the same shape as the unresolved-import gate, `undo()`
  included: a bundle that would die the first time it was run is precisely what
  the refusal is about, so leaving it there would answer the question and hand
  the thing over anyway.
- **`parses()` lives beside `parseModule()` rather than beside its caller.**
  There is one definition of "does not parse", and `parseModule()` already
  encodes it as _any_ entry oxc hands back whatever its severity; a second reader
  counting only the ones marked `Error` would be a second answer to one question.
  The two agree today -- measured over those 114 chunks, oxc returns no entry of
  any severity for code that is fine -- and this is about keeping them agreeing.
- **The control-character pass refuses a raw control byte in a tagged template
  or a regular expression,
  and moves the sourcemap with what it widens.** SIG-394. The pass that escapes
  every `\p{Cc}` in what a build wrote lives in `src/build/escape-chunks.ts`, and
  `\xNN` is "the same string to JavaScript" only for the _cooked_ value: a tagged
  template's `.raw` is the text as written, so `` String.raw`<ESC>x` `` was two
  characters from source and five once built, and a tag reading `strings.raw`
  was handed seven where its source said four. Measured on a built fixture before
  the fix: `{"rawLen":4,"strRaw":2}` from source, `{"rawLen":7,"strRaw":5}`
  built. Nothing can be written that has no raw byte and keeps the `.raw`, and
  "leave it raw inside a tagged template" breaks the rule that nothing ships one,
  so the choice was between rewriting it silently and **refusing**; it refuses,
  naming the chunk, the line and column, and the code point, and tells the author
  to write the escape in source -- which is what the pass would have written, now
  done where the author can see it and where `.raw` is what they meant. The
  chunk's quasis are found with the oxc parse the build already uses and only for
  a chunk the pass would change. Only a _tagged_ quasi is asked: an untagged template's raw is
  unreadable and its cooked value is the same either way. Asked of every chunk
  before any is written, so a refusal leaves the files as rolldown wrote them for
  `undo()` to remove, and it is the same shape as the raw JSX gate beside it.
  What reaches it is only source: the minifier folds a constant into a string or
  an untagged template and prints it escaped there, and does not fold into a
  quasi a tag reads. A dependency that ships a raw byte in a tagged template
  would refuse an app that cannot edit it, which is accepted over a pass that
  quietly changes what a tag reads; none of this repository's own packages can,
  because `sources.test.ts` holds their source free of a raw control character.
  A regular expression literal is refused the same way -- found by review round
  1, and the same shape: matching is unchanged but `re.source` and `String(re)`
  came back longer (`4:6` from source, `10:12` built), and the minifier leaves a
  raw byte in a literal raw. A raw `U+2028` or `U+2029` in a quasi is the third
  thing the review found: they are not control characters and are left alone, but
  a sourcemap starts a new line at either, so the pass counts them as line starts
  when it records where it widened. Round 2 found a fourth: a backslash before
  a raw byte in an **untagged** template (`` `a\<ESC>b` `` cooks to `a<ESC>b`),
  which the pass turned into `\\x1B` -- a backslash and the text `x1B` -- because
  the minifier prints a template's text as it found it, where a string literal is
  reprinted and is safe. Refused with the rest, for an odd run of backslashes only.
  A pass that throws, as opposed to refusing, unwinds the output through
  `undo()` as well, since what rolldown wrote still holds the raw bytes; that
  path is covered by `escapeChunks()` writing nothing when a map is malformed,
  and not end to end, because rolldown does not write a malformed map.

  The other half was real and is fixed. The pass rewrote the chunk **after** its
  sourcemap was written, and a minified chunk is one line, so each escape moved
  every later token three columns off the entry the map recorded for it:
  measured, four raw C1 characters ahead of `console.log` put the map's entry for
  it on the `c); console.wa` of the source. The ticket reasoned about this and
  had not shown it, and it is not rare -- the runtime's own `U+009B` is folded
  back raw, so every app has one. `shiftMappings()` reads each segment's
  generated column, which is the one field that is a difference from the segment
  before it, moves it by three per replaced character before it, and writes it
  back; the other fields are copied untouched. A segment at the replaced
  character stays where the character starts. `packages/sigil`'s copy needs
  neither half: it writes no sourcemap, and its sources are held free of raw
  control characters by `sources.test.ts`, so no quasi of its own can hold one.
  Pinned by `test/escape-chunks.test.ts`, whose two build tests fail with either
  half taken out.

- **`parseModule()` keeps what it read, keyed by the path and checked against
  the source.** SIG-355. Every pass with a question for a module parsed it
  again to ask, so a comment in `extract.ts` saying the build "parses each
  module once" was true inside one pass and false across them: counted by
  wrapping `parseSync()` over a `sigil build`, the `styled` fixture was 12
  parses of 4 files (`src/index.ts` 3, `panel.ts` 3, `tpl.ts` 4, `dev.ts` 2)
  and `i18n` 5 of 2 (`index.ts` 3, `commands/build.ts` 2). After, 5 and 2: the
  one repeat left is `tpl.ts`, parsed once as written and once as the template
  compile left it for the utility rewrite, which is a different source and is
  right. A synthetic 244-module, 2.8 MB copy of `styled` went from **852 parses
  to 365** -- 244 plus its 121 templated modules -- with in-process parse time
  at a median of about 590 ms against 330 ms and the build at 1,232 ms against
  921 ms wall, interleaved, nine runs each, on a machine busy with other work
  (so the absolutes are loose and the delta is the claim). The small fixtures,
  `examples/hello` and the toolchain's own build moved by nothing measurable.
  Output is byte-identical with and without it, `diff -r` over all three.

  Three things were checked before sharing a tree, and each is why the cache is
  the shape it is. **Nothing writes to one**: every tree was deep-frozen
  (`Object.freeze` over the whole `ParsedModule`, ESM being strict so a write
  throws) and the toolchain's suite (1,817 tests) and four real builds ran clean, and a
  search for in-place writes and sorts over AST arrays found none. **The parse
  options are the same everywhere**, because there are none: every caller goes
  through `parseSync(file, source)`, which takes the language from the
  extension, and the extension is in the key. **The key is the path and the
  source, never the path alone** -- every caller already hands the source it
  read, so a stale hit cannot happen, and the sabotage proves it is not
  hypothetical: keyed by path alone, the `styled` build reads `tpl.ts`'s
  pre-compile tree for the utility rewrite and the test fails.

  What it costs is memory, and it is bounded by the build. **`forgetParsedModules()`
  empties the map where `inspect()` starts**, so a process that builds again --
  `check`, `build` and `package` all start there -- holds one build's trees. That
  call is pinned by two in-process builds in a row, the second of a different app:
  without it the first app's trees are still there after the second, since nothing
  in the second reads their paths. Measured on the 244-module app as of SIG-355, the heap left after a forced GC
  at exit was 77.5 MB against 24.4 MB, so about **53 MB of trees for 2.8 MB of
  source**, and peak RSS about 40 MB higher (702–710 MB against 660–672 MB). A
  one-shot `sigil build` pays that once; there is no watch loop in the toolchain
  today, and one would get the right lifetime from `inspect()` for free. A failed
  parse is not kept, so asking again throws again.

  **A path keeps every source it was read as, for the build, and it was one
  entry per path until SIG-436.** The old bound was "a changed source replaces
  the tree it had", and it made the build's parse count depend on the order
  rolldown ran things in. `tpl.ts` in `styled` is read as two sources: as
  written, by discovery and the tree, and as the template compile left it, by
  the utility pass -- and then as written again by the utility scan, which
  reads every file off the disk. Transforms run concurrently, so
  which module asks for the sheet first is not fixed. If `panel.ts` does, the scan
  runs before `tpl.ts` is rewritten and the entry is still the original. If
  `tpl.ts` does, its pass has parsed the compiled source first and replaced the
  entry, and the scan then read the original again: one source, two parses,
  `expected [ Array(1) ] to deeply equal []` on `parse-once.test.ts` once in CI
  (node 22, ubuntu, run 43565499629) and never in 300 local runs under load.
  Forced, it is not rare at all: an `async` transform ahead of the template pass
  that waits on `panel.ts` made the build fail the test on the first run, and the
  stacks of the three parses were `tree.ts` (original), `shakeStyles()` (compiled),
  and `readFile()` inside the scan `shakeStyles()` had just asked for (original
  again). The cause is the replacement and not the ordering, which is why the
  fix is in the cache and the order is left alone: nothing a build does can fix
  which transform runs first, and a build that is correct only in one of the
  orders is the one that flakes.

  What that costs is one more tree for each module whose rewritten source
  reaches the style pass. The template rewrite alone adds none, because
  `compileTemplates()` parses the source it was handed and returns text; only
  `shakeStyles()` parses a rewrite, and its filter needs the code to contain
  `@ttylabs/sigil/style`. So a templated module that never asks for the sheet
  keeps one source -- the `templated` fixture's `greet.ts` records `[706]` -- and
  `styled`'s `tpl.ts` keeps `[1001, 1405]`. A build has at most those two sources
  of a path, since every other caller hands the disk's. Not measured as a heap
  figure, and not an addition of work: in the usual order, with `panel.ts` first,
  the old cache kept the compiled tree and dropped the original, and the fixed
  one keeps both. The lookup is a linear
  `find()` over a list of one or two. `should parse a module once when the utility
  scan comes after its template rewrite` forces the order that flaked, with the
  real passes called in sequence rather than through rolldown, so it
  fails every time without the fix and needs no load; `should keep a path's
  earlier source when a changed one is read` is the cache's own half of it. The
  first also asserts that the shaken sheet names `gap-1` and `dim`, which only
  `tpl.ts` does: on the fixed code the scan's read of it is a cache hit and
  leaves no record, so without that a scan that stopped walking
  `src/commands` would still pass.

- **The fixture differs from `jsx-dev/` by one tsconfig field, and it
  type-checks.** `preserve` still checks the JSX against the `JSX` namespace
  `jsxImportSource` names, so `test/fixtures/jsx-preserve/` is an app the build
  has to refuse on its own rather than one the type-check has already refused --
  which is the whole of what makes it worth a fixture. `rawJsxIn()` is exported
  for the reason `undo()` and `MODULE_RE` are: two of its three answers cannot be
  reached through a bundler at all.
- **What it costs is a tsconfig that named a different automatic import source,
  and the escape hatch is the most explicit spelling rather than the least.** A
  per-file `@jsxImportSource` pragma beats this option -- measured -- so an app
  with a genuine reason says so on the file that has the reason. Overriding the
  tsconfig is deliberate rather than reluctant: the JSX in a sigil app has to
  produce sigil `Element`s for anything in the framework to render it, so an app
  that names something else is telling its editor its JSX is not sigil's, which
  is a thing to say on the file that says it rather than once for the app. And
  the case a tsconfig-conditional rule could not have covered is bigger than "an
  app with no tsconfig": measured, `compilerOptions.jsxImportSource` **does not
  reach a `.jsx` at all** -- a `.jsx` beside a tsconfig naming `from-tsconfig`
  still compiled against `react`, while the `.tsx` beside it did not -- so a
  `.jsx` has never been configurable that way in any app, with a tsconfig or
  without. It is the second property the build knows better than the app, after
  `commands`.
- **The same line is read by vite in an example's tests, and that is not a
  second rule.** `examples/*`'s in-process mount compiles its JSX with vite, which
  (unlike this build) **follows** the example's own `tsconfig.json`, so a wrong
  `jsxImportSource` fails there on a cold cache with a missing package instead of building. The two
  agree on the outcome and differ on the mechanism, which is what the override
  above allows. Measured in SIG-312, including why it once looked as though vite
  ignored the line (vitest's transform cache is keyed on content, not the
  tsconfig): see "Vite does follow an example's `tsconfig.json`" in
  `examples/AGENTS.md`. Do not pin the import source in a vitest config to make
  them agree; that removes the mount's own check of the line.
- **The conflict warning rolldown emits for that is dropped, and only that
  one.** Setting the option makes rolldown say `compilerOptions.jsxImportSource`
  was overridden -- **without comparing the two values**, measured, so an app
  naming `@ttylabs/sigil`, which is what `sigil new` scaffolds and the only thing
  a sigil app can name, is warned at for being right. A warning that fires on
  correct code teaches people to ignore warnings, which is the rule already
  written down for reading a file off `import.meta.url`. Scoped to the field
  rather than switched off with `checks: { configurationFieldConflict: false }`,
  so a conflict about any other option this build sets still reaches whoever is
  building; matching the message is what that costs and it fails safe, since a
  rewording brings the warning back. It fires once per build, and **a `.ts`
  module is enough** -- measured, since loading the tsconfig is what reports the
  conflict and a TypeScript module loads it whether or not it holds any JSX, so
  every app `sigil new` scaffolds would print it on every build. A `.js` module
  does not, which is the same line the entry below draws. The suppression is
  therefore load-bearing rather than tidy: "an app with no `.tsx` never saw it"
  was the first version of this sentence and it was wrong. Rolldown reports the
  conflict even where the tsconfig did **not** win: a per-file
  `@jsxImportSource` beats both, and the warning still says the option beat the
  tsconfig -- so in that case what is suppressed is a statement that is not true.
- **The fixture has no `tsconfig.json`, and that is the whole of what it pins.**
  `test/fixtures/jsx/` is the only shape the defect had; an app with a config
  naming the import source cannot reproduce it. `test/fixtures/jsx-dev/` is the
  other half and says `react-jsxdev`, so the narrowness above is a test rather
  than a sentence: the development transform passes the module's own file name to
  `jsxDEV`, which is a **string** and therefore survives minification where every
  identifier does not, so `panel.tsx` appearing in the bundle is what fails the
  day somebody adds `runtime: 'automatic'`. Neither has a source-run twin, for
  the reason `templated-tsx` records: node cannot load a `.tsx` at all, so an app
  with one is a built app by construction.
- **A command per chunk, because the deferral is the point.** A literal
  specifier inside a dynamic import is the one thing a bundler can see, follow
  and split on, so `load: () => import('./commands/build.js')` becomes a chunk
  and rolldown rewrites the specifier. Measured on the fixture app: a 3.2 kB
  entry with the parser, the help renderer and every command body in chunks of
  their own.
- **...and the last sentence of that entry used to say flattening would undo the
  whole reason the tree is lazy, which is measurably false.** SIG-138 had to
  flatten -- a Node single executable cannot `import()` at all from 25.9.0 on, and
  25.5.0 could (SIG-995) -- so the claim
  finally got measured, and it is a wash. Interleaved, 40 spawns per figure,
  comparing minima within a run: at 13 commands the chunked build answers
  `--help` in 40.7ms and the flattened one in **37.1ms**; at 60 commands and
  1.3 MB of command bodies it is 46.5ms against **46.2ms**, and one command is
  26.9ms against 27.1ms. Flattening is never slower by anything measurable and
  is faster where the file opens dominate.

  Two things make that true, and neither was obvious. V8 **pre-parses** cheaply
  and compiles a function body only when it is called, so the parse a chunk
  defers was nearly free to begin with -- the dominant cost in every figure is
  node's own startup, 19ms, which no bundle shape changes. And
  `codeSplitting: false` keeps the `import()` itself: rolldown inlines the
  module and the call still returns a promise, so a command body is still only
  **executed** when its command is matched. The deferral that matters survives
  flattening; the one that was being defended is the parse, and the parse was
  not worth defending.

  What the chunks are still right for is a build whose output is _read from
  disk_, which is every `sigil build`, because there the entry is what `--help`
  pays for and a chunk nobody loads is a file nobody opens. So nothing changed
  about the default. What changed is that "the whole reason the tree is lazy" is
  a claim about `load` being a deferral of **execution**, which is in `load`'s
  own entry above, rather than about chunk boundaries -- and the `cjs` form is
  not the compromise it looks like.

- **`--bin` is refused beside a filesystem command directory.** An executable of
  the app's own is bundled as it stands, so whatever `commands` it declares is
  what it gets -- and a router bundled that way reads directories that are not
  beside the executable. A run-time failure the build can see coming is a build
  error.
- **A package carrying a native binding is left as an import, and the build says
  so.** Nothing inlines a `.node`, and a package like `oxc-parser` or `rolldown`
  is JavaScript around one (`sigil package` now carries one a literal `require()`
  reaches, which `sigil build` cannot -- see SIG-1246 under `sigil package`): the JavaScript resolves perfectly well, gets
  inlined, and then looks for a binary beside a file that is no longer there.
  The build could not see it coming -- the _specifier_ resolved, so there was no
  unresolved import to raise -- and the result was a build that reported success
  and an executable that died the first time it was used. `--external` is the
  answer, and it is deliberately explicit: an app that names one is saying its
  bundle is not self-contained, which is a true thing to say about an app with a
  native dependency and a lie about any other. It is **reported** for the same
  reason, because "these must be installed where the app runs" is not something
  to find out from a crash. An external is not an unresolved import and is not
  counted as one: one is a deliberate answer to "this cannot be inlined" and the
  other is the absence of an answer.
- **A dependency can say it cannot be inlined under a runtime, and the build passes
  that on (SIG-1090).** `@ttylabs/pty` reaches node-pty through
  `createRequire(import.meta.url)` on its first spawn, which neither rolldown nor
  `bun build` follows -- on purpose, so that a Bun binary carries no native module.
  Under Node the cost was the shape the entry above refuses: `sigil build` inlined it
  and reported success, and the first `spawn()` died with the generic crash line, and
  `sigil package --runtime node` did the same with a 140 MB binary. Nothing
  unresolved, so no gate saw it.

  The package says so in its own manifest, `"sigil": { "external": ["node"] }`, beside
  the `"sigil": { "extension" }` an app already writes. `packageOf()` reads it on the
  walk that already reads each inlined module's manifest for its name, so it costs no
  extra file, and it lands on `InlinedPackage.externalOn`. Two other answers were
  refused. Recognising `@ttylabs/pty` by name is a rule about one package that the
  next one has to be added to. Reading the code for a `createRequire()` of a literal
  name looks general and is wrong both ways: it is also how a package reaches an
  optional dependency it falls back without, so it warns about a correct build, which
  this toolchain will not print -- and it cannot see that the call is unreachable under
  Bun, which is the whole of why this package is fine there. A field a package sets is
  exact, and only a package that knows it loads something from where it is installed
  sets it. A value it cannot read -- a non-array, a runtime it does not know -- is read
  as saying nothing, because a dependency's manifest is not the app's to fix.

  What each command does with it follows from what runs the result. `sigil build`
  **warns**, as a note naming `--external <pkg>`, because the bundle may be run by
  Bun, where it works, and because an npm install that hoisted node-pty beside the app
  resolves it by accident -- so the sentence says the app fails "unless that module
  happens to resolve from where the bundle is", which is true of both. It warns for
  `node` only, since that is what the executable's first line names.
  `sigil package` **refuses** a runtime an inlined package names, in
  `assertInlinable()`, because a single executable's `require` resolves builtins and
  nothing else and so no install rescues it, and no `--external` can either, since a
  binary refuses those. It refuses after the bundle, which is the first moment the
  graph exists, and before the compile: `assertUpdateCheckDeclared()`'s place for the
  same reason. That is after the runtime has been fetched, a cost paid once per
  version and accepted rather than moving the bundle ahead of the fetch for one check.
  The way out it names is `--runtime bun`, unless the package names Bun too.
  `sigil check` says nothing, since it bundles nothing and an inlined package is a
  fact about the graph.

  It sees what the inlined table sees and no more, and two gaps follow from that
  rather than from anything here. A package whose modules sit inside the app root with
  no `node_modules` between -- an app rooted at a monorepo's root, its dependency under
  `packages/` -- is the app's own to `isAppsOwn()`, so it is in neither the table nor
  the check. And the `--external` it suggests is the name the manifest gives, which is
  not the specifier an app that installed the package under an npm alias imports it
  by. The name is put through `word()` as well as `escapeControls()`, so a manifest
  name npm would never publish still prints a command that pastes.

  Tested in `build-command.test.ts` and `package-command.test.ts` against the real
  `@ttylabs/pty`, linked into `fixtures/pty-app` by `linkedFixture()`: the warning and
  the `--external` build that then runs a child under a pty; the `--runtime node`
  refusal, with the stub node proving the compile was never reached; and a
  `--runtime bun` binary that runs the child from a directory with no
  `node_modules` near it. Sabotaged: without the manifest field both of the first two
  fail and the Bun one passes, and without the `assertInlinable()` call the stub node
  runs.

- **The bootstrap runs, and it is what proved the mechanism.** A toolchain built
  by `sigil build --external oxc-parser --external rolldown` checks an app,
  builds an app, and the app it built runs. Before the externals existed it
  built cleanly and then failed on `Cannot find native binding` the moment any
  command that reads source was reached, which is stage 1 of the bootstrap
  failing in the one place the stage-0 escape hatch exists for.
- **The zero-dependency claim is asserted by parsing the output, not by grepping
  it.** The naive pattern matched `Error(\`...command name from "${e}"\`)`-- the
  word "from" inside a message followed by a quoted template -- and a test that
  reports a dependency an app does not have is worse than no test. The module
  record also tells a *computed* dynamic import from a literal one, which
  matters:`import(pathToFileURL(path).href)` survives into every bundle from
  the runtime's own path loader, and it is code choosing a module rather than a
  package the app must have installed.
- **A bundled app cannot read files relative to `import.meta.url`, and that is
  the app's problem rather than the build's.** Found by building this toolchain
  with itself: `version()` reads `../package.json` off its own module URL, which
  points somewhere else once the bundle is written to another directory. Every
  bundler has this property. It is deliberately _not_ warned about, because the
  pattern is also how an app correctly locates something it ships alongside, and
  a warning that fires on correct code teaches people to ignore warnings. It is
  also not a thing to fix here: the toolchain is not a bundleable app at all,
  for the native-binary reason above, and its own bin is built by tsdown into
  `dist/`, where `../package.json` resolves exactly as that function's comment
  says it does.
- **`_inspect.ts` is one pass for two commands, and the `_` prefix is this
  repo's own rule read from the inside.** `check` is that pass and a report;
  `build` is that pass, the same report, and a bundle. Two implementations that
  agree for now is how the fast one stops meaning anything. Nothing walks
  `src/commands/` today, but it will once the CLI routes itself, and a helper
  that quietly became a command called `_inspect` is the footgun the prefix was
  invented for.

- **`sigil check` and `sigil build` are both wired, and both are the whole of
  what they claim.** `packages/cli/src/index.ts` records
  that a command which exists and refuses is worse than one that does not exist
  yet, because only the second is honest in `--help` -- so a `build` that cannot
  bundle would be exactly the thing that comment was written against. What the
  read passes add up to on their own is a **complete** `check`, which is what
  `tsc --noEmit` and `astro check` are -- and it stayed that once bundling
  landed rather than being absorbed: `build` runs the same pass through
  `_inspect.ts`, so a failure in one is a failure in the other and the two
  cannot come to disagree about what a valid app is. `build` refuses an app that
  does not check out, because finding out at run time what a compiler knew at
  build time is the thing a build is for. The one way `build` refuses more than
  `check` is a `ui` template that cannot be compiled in a module only the bundler
  reaches -- a helper the commands import -- which `check` does not read; see "A
  template that cannot be compiled is a diagnostic" under "Compiling an app's
  templates" for why it stops at the modules it already reads.
- **`sigil check` reads `sigil.json` through `readSigilConfig()`, in full, and
  reports what it says as a diagnostic (SIG-535).** It never read the file, so
  `{ "build": { "out": 5 } }` and a `sigil.json` beside a `sigil.jsonc` were
  "no problems found" and then a `build` error -- the one thing the fast loop
  exists to prevent. `checkConfig()` in `_inspect.ts` is a call to the one reader
  every command reads the file through, so there is one verdict and the sentence
  is `build`'s own; it is not folded into `inspect()`, because `build` and
  `package` read the file after their report and raise it as the plain error
  they always did. `check` asks the whole file rather than the sections `build`
  reads, because `check` is about the app: `readSigilConfig()` already validates
  every section, and the two things it leaves to `sigil package` -- whether
  `package.runtime` and `package.target` are a runtime and a platform -- are
  asked here with `parseSpec()` and `parseTarget()`, the functions `package`
  asks, and `updateCheck` is run through `bakedUpdateCheck()`, which `build` and
  `package` both call. The output directory is asked of `assertCleanable()` too
  (SIG-540), with what `build` does when given no flags: `build.out` from the
  file, cleaning on and no `--bin` -- over
  `buildReads()` of the very `Inspection` `check` already holds, which is what
  `build` hands it before it bundles, so the sentence is `build`'s and a
  `"out": "src"` or `"out": "."` is one `check` refuses. It is reported against
  `sigil.json` when the file chose the directory, and against the entry when it
  did not and the refusal is of the default `dist`. What stays with the command is what depends on how it was
  run or what only the bundle knows: `--out`, `--bin`, `--name` and `--no-clean`
  on the command line (so `check` can refuse a `"out": "."` that
  `build --no-clean` would take -- the one way it is stricter, deliberately: a
  file that needs a flag on every build is one whose `check` should say so), a
  module in the graph that `inspect()` never read, which `clean()` refuses
  once the bundle exists, and `package`'s refusal of `build.external`.
  A `package.out` the file names is asked the same question as `build.out`
  (SIG-1399). `build.external` is **not** reported as a warning or an
  error: `build` accepts it and only `package` refuses it, so either would fail
  an app that never packages, and `check` has no tier between the two that
  says "fine to build, not to package". The echoed values in those messages are
  escaped where they are thrown. A section's rule goes
  in its reader, never in `check`; `sigil reference`
  and `sigil add` read the file themselves and were never affected. Pinned in
  `test/check.test.ts`.
- **The CLI declares its own `check` the way `sigil build` generates an app's
  commands: a `desc` on the placeholder and a `load` beside it.** Dogfooding,
  and it pays immediately -- the module behind it imports `oxc-parser`, which is
  a native binary, so leaving it on the startup path would make
  `sigil --version` load a parser it never uses. The `desc` sits on the
  placeholder so `sigil --help` can describe the command without any of that,
  which is the static `desc` lift solving its own author's problem.
- **A tree that cannot exist is a diagnostic, not a stack.** Two routes claiming
  one name, or a `commands/` that is really a package, throw out of
  `resolveCommandTree()` -- which is right for a library and wrong for a
  command, where it would take the process down with a trace. `check` catches
  and reports, so every way an app can be wrong arrives through one channel.
- **`--tree` goes to stdout and the diagnostics go to stderr.** The tree is data
  somebody asked for and can be piped; the problems are not, and piping the tree
  must not lose them. It is printed with the framework's own `table()`, which is
  the acceptance test working as intended -- a framework whose toolchain is not
  written in it has not been tested by anyone who had to live with it -- and it
  gets the column arithmetic right for free.
- **A command loaded from a module annotates its export `AnyCommand`.**
  `--isolatedDeclarations` refuses to infer a default export, and `Command` is
  the wrong annotation for the reason that type exists: a command whose `run`
  takes a narrow `argv` is not assignable to one whose `run` takes the wide
  default, because a function parameter is contravariant. Nothing is lost by
  annotating, since `command()` has already typed the literal's own `run` and a
  module-loaded command is one the schema above could not have inferred into
  anyway.

- **The end-to-end test writes the tree out, imports it, and parses against
  it.** Everything else in `test/build/` reads source or prints it; `a generated
  tree at run time` is the only place that asserts what the output _does_, which
  is the claim the whole thing rests on -- a generated tree routes the way the
  directory it came from did, and help has every description without importing
  anything. It asserts that last part by reading `loaded` back off every
  registered command, because "the description is right" and "nothing was
  imported to learn it" are two claims and only the second one is the feature.

#### Compiling an app's templates

`compile-templates.ts` is the splice SIG-73 left out and the last join in a
pipeline whose every other piece was already written and tested: `findTemplates()`
finds each `ui` template and its span, `parse()` reads it into IR with an `Expr`
per interpolation, `analyze()` folds the constants out, `compile()` prints the
JavaScript, and this writes each expression back over its template, the hoisted
block and the imports at the top. A rolldown `transform` runs it on the way in.

- **The payoff is the bundle, and it is _not_ startup -- which the ticket had
  backwards.** SIG-115 promised "a faster first frame and a smaller bundle".
  Measured on a one-template fixture, the bundle goes from 122.9 kB to 116.7 kB
  and the parser's own error string disappears from it, so the tag, the parser and
  the IR walk really do shake out. Startup is **identical**: 39.4ms median either
  way. A template parse is **1.6µs**, so five hundred of them come to 0.8ms
  against node's own 39ms -- parsing templates was never the cost, and a claim
  that it was would have gone on being repeated. What that reframes is the
  _stylesheet_ half of the ticket, which is a different shape: a sheet is parsed
  at startup rather than per render, and 383 rules are 0.63ms with the full
  utility set at 7.29ms. That one may be a real startup win; this one is not.
- **A `transform` rather than a pass over the app's files, and the filter is
  native.** rolldown is what knows which modules are actually reached, so a
  template in a file nothing imports costs nothing. The hook carries a `filter`
  with a `code` pattern and an `id` pattern, which rolldown applies in Rust: a
  module that cannot hold a template never crosses into JavaScript. That is worth
  16ms against 2ms. Parsing every module to find out cost **16ms of a 101ms
  build**; a substring test in the handler brought it to about 7; the native
  filter brings the cost of having the plugin at all to **2ms**, measured
  interleaved rather than sequentially because the noise is a few ms wide.
  Verified rather than assumed: the handler is reached **zero** times for the
  `buildable` fixture and **exactly once** for `templated`. There is deliberately
  no second check inside the handler -- a guard that reads as load-bearing and is
  not is the `nowrap` mistake in `report.ts`, one file along.
- **The source map is not optional, and that is measured.** A rolldown transform
  that returns code without a map does two things and only the first is loud: it
  warns `SOURCEMAP_BROKEN`, and it **drops the module from the map altogether** --
  a two-source map became one and the transformed file was simply not in it.
  Sourcemaps are on by default here, so a code-only transform would quietly cost
  every template-bearing module its map in exchange for a smaller bundle.
  `{ mappings: "" }` is half an answer: it keeps the module listed and maps
  nothing inside it. So the rewrite goes through `magic-string`, which tracks the
  edits and produces a real map. This is also the sourcemap the emitter's own
  entry defers to `sigil build` -- "_where in a module_ that template sat is what
  `sigil build` knows, so the map belongs there" -- and it is why the `loc` values
  the emitter prints stay **template-relative**: those are what make a compiled
  template's error name the same line the interpreted one does, and the module
  position is the map's job rather than theirs.

  What the map resolves to is a span rather than a line, and that is the honest
  limit of it: the replacement for a template is one `overwrite()` over the whole
  tagged expression, so every generated line _inside_ it maps back to the
  template's opening `ui`, not to the line of the template each piece came from.
  A stack frame therefore lands on the right template in the right file, on the
  line the template starts. Everything **around** the splice is exact to the
  character -- that is what `hires: true` buys, verified by decoding the VLQ
  rather than by checking the map is non-empty -- and the prepended imports and
  hoisted block are deliberately unmapped, which is the right answer for code
  that was never in the file. Spreading the interior would mean emitting per-node
  positions from `compile()` and splicing chunk by chunk, which is a real
  redesign for a line number inside generated code somebody is about to read
  beside the template anyway.

- **`magic-string` is a new dependency and `RolldownMagicString` was the
  alternative.** rolldown exports a native MagicString of its own, which would
  have been zero new dependencies -- and it is marked `@experimental`, which is
  not a thing to put on the critical path of every app's build when the
  alternative is the 10 kB library rollup and vite both use for exactly this, and
  which rolldown already brings into the lockfile. `should declare every
  dependency it has taken, and no more` in `packages/cli/test/cli.test.ts` writes the list out so that taking one is an
  edit somebody makes on purpose; this is that edit.
- **...and it is a `devDependency`, because the bundle inlines it (SIG-357).**
  It sat in `dependencies` from the day it was taken, while `sigil.json`'s
  `external` names only `@ttylabs/sigil`, `oxc-parser` and `rolldown` -- the
  three that really are imports at run time, two of them for the native-binding
  reason above. So `sigil build` inlines `magic-string` into the toolchain's own
  bundle (no file under `dist/` imports the bare specifier, grepped), and every
  install of `@ttylabs/cli` downloaded a package nothing loads. The list in
  `should declare every dependency it has taken, and no more` is three names
  now, and two tests hold the move from both sides:
  `should not make an install download what the bundle already inlined` asserts
  the manifest and that `external` does not name it, and `should inline
  magic-string, which is why it is only a devDependency` reads the built chunks
  for an import of it (none) and for its own warning text (present). Should it
  ever join `external`, it has to go back to `dependencies`, and the first test
  says so. Running from source (`node src/sigil.ts`) still finds it, since a
  workspace install brings devDependencies.
- **The prefix contract is the caller's, and `choosePrefix()` is the whole of
  it.** `compile()` puts a prefix on every name it generates and cannot check that
  the prefix is free, because it is handed IR rather than a file. It matters both
  ways: outward, a local at the splice site shadows a generated name; inward, an
  interpolated expression is printed back into the scope those locals are declared
  in, so a template whose expression reads `$uie0` would read the generated one.
  The scan is a plain `includes()` over the **whole** module -- comments and
  strings included, which costs a longer name in a module that merely mentions the
  prefix in prose and keeps the search from having to know where it is looking.
  The test for it was **vacuous at first** and is worth knowing why: it declared
  `$ui` and `$ui0` and passed with the scan disabled, because a prefix of `$ui`
  generates `$uie0` and `$uis0` and collides with neither. A collision needs names
  the emitter would actually produce, which is the prefix plus `e0`, `s0`, or an
  imported helper.
- **The imports go after a shebang, not before it.** `#!` is only a shebang on the
  first line, so an `import` in front of it leaves a module whose first line is a
  syntax error to node and which the kernel will not exec either. `'use strict'`
  needs no such care: a module is strict anyway, so an import before it merely
  makes it an ordinary string expression.
- **Nothing is rewritten until every template in the module has parsed.** A
  half-spliced module is a worse thing to hand a bundler than an error, so the IR
  for all of them is built first and a failure throws a `TemplateCompileError`
  naming the file, the line and the column. What is decidable from the IR fails
  the build rather than the frame, which is the rule the utility generator already
  follows by parsing every declaration it generates on the way out.
- **A template that cannot be compiled is a diagnostic, and every one in a
  module the bundle reaches is reported.** SIG-354. The error was thrown raw out of the `sigil:templates`
  hook, and rolldown folds a hook's throw into `Build failed with 1 error:
  [plugin sigil:templates] ...` with the error's stack inside the message, so
  `main()` printed seven of the toolchain's own frames under an absolute path.
  Now the hook catches `TemplateCompileError`, turns it into `Diagnostic`s
  through `templateDiagnostics()`, returns the module untouched (still valid
  JavaScript, so rolldown carries on and finds the next broken module), and after
  the write `bundleApp()` unwinds the output and throws a `DiagnosticError`
  sorted by `byLocation()`, since rolldown transforms in no fixed order. `build`
  and `package` hand that to `bundleFailure()` in `_inspect.ts`, which writes it
  with `writeDiagnostics()` and the same app-relative path `reportDiagnostics()`
  uses and then throws the same `N errors in <app>` sentence a type error gets.
  So it is one located line per template, coloured on a terminal, plain on a
  pipe, and no frame anywhere. The unresolved-import and raw-JSX gates still
  throw a sentence, because what they report is about the bundle and has no
  line in the app's source.

  `TemplateCompileError` carries `failures`, every failing template in the
  module, with `file`, `line` and `column` the first's. Every template `parse()`
  or `analyze()` refuses is collected, and when any is, each template that did
  parse is compiled on its own, so a `compile()`-only failure beside a parse
  failure is reported in the same run; that path is already failing and
  compiling alone says what compiling in the module says (the property `blame()`
  rests on). When every template parses and the module's `compile()` throws,
  `blame()` compiles each alone as it always did, and now reports every one that
  fails rather than stopping at the match: the template the module's message was
  about comes **first**, with that message, so `line` still names the culprit
  `blame.test.ts` pins, and the rest follow with their own. The first version
  stopped at the culprit, so two bad `<raw>`s and a `<box>` in a `<text>` were
  `1 error`; found by review, pinned by `should name every template when all of
  them parse and only compile() refuses`.

  `sigil check` reports it too, by compiling the templates in the modules it
  already reads -- the entry, the file the schema is written in (SIG-568) and every
  command module -- in `checkTemplates()`, once each by the path as resolved, so a
  symlink or a differently cased spelling of one file is two.
  Not every module in the app: only the bundler knows what is reached, and
  walking the tree would refuse an app over a fixture or a test nothing imports,
  which the build would not. A template in a helper the commands import is
  therefore found by `build` and `package` and not by `check`, with the same
  line. Pinned by `a template that cannot be compiled` in
  `test/build-command.test.ts`, which asserts no frame on either stream.

- **The count is reported, because "no parser shipped" and "no templates" look
  identical from outside.** `sigil build` says `1 command and 1 template into
  ...`, and omits the clause entirely at zero rather than saying "0 templates" --
  the toolchain's own build is the case that reads, since it has none. A build
  that silently compiled none when the author wrote twelve is the failure worth
  being able to see. What it cannot see is a template nothing _claimed_: a shape
  the matcher does not reach leaves the count short with no diagnostic, so the
  count is a signal about templates found rather than a proof that none was
  missed. Which is the whole reason the shapes below are worth being exhaustive
  about.
- **Every shape the matcher misses is silent, so the shapes are the feature.** A
  template that is not claimed produces no error at all -- it is bundled
  interpreted, the count omits it, and the parser stays in the bundle -- so a
  miss costs exactly what the pass exists to buy and says nothing. Three of them
  were shipped in the first version and each was found by review rather than by a
  test. The **extension** was one: `MODULE_RE` gated the `transform` on
  `/\.[cm]?[jt]s$/`, so a `ui` template in a `.tsx` or a `.jsx` was never asked
  about, though `compileTemplates()` compiles one perfectly well -- oxc reads the
  language off the filename, which is why the extension is the right gate and
  why leaving the `x` out was a silent miss rather than a safe one. JSX being the
  canonical syntax is what makes a `.tsx` a _likely_ place for the tag rather
  than an exotic one: the two live side by side in one app. Spelled as two
  alternatives rather than one `x?`, because the eight real extensions are not a
  product of their parts -- there is no `.mtsx` or `.cjsx`, and oxc reads neither
  as JSX, so the lazy spelling admitted four ids whose JSX is a syntax error. The
  other two misses are `findTemplates()`'s and are recorded there -- a namespace
  member and a parenthesized tag -- along with the shadowing defect that
  supporting the first of those made sharper, and with the list of shapes that
  stay unreachable because one parse of one module cannot answer them: a barrel
  re-export, a destructuring, `(t).ui`, an escaped specifier, and the rest.
- **A `.cjs` and a `.cts` are CommonJS, so each of the eight extensions is given
  source it can legally hold -- and one ESM fixture for all eight was asserting
  something about a file that cannot exist.** `should admit every extension the
  compiler can actually read` fed one `import { ui } from ...` module to every
  extension in the list, which passed only because oxc-parser took it. **0.153
  refuses it for a `.cjs`** where 0.152 did not -- measured in an isolated
  install of each, 0 errors against 2 -- so a dependency bump failed exactly one
  test in 5,268 and the failing test was the one in the wrong.

  oxc is **right**, which is what decided the fix. Node refuses ESM syntax in
  both a `.cjs` and a `.cts` and takes `require()` in both, checked by running
  all four rather than inferred from the stripping rule this file already
  records -- so compiling a template in such a module would be the build
  reporting success over a module that cannot load, which is the failure class
  refused under `--external`, under the JSX gate and under the unresolved-import
  gate. The alternative was `parseSync(file, source, { sourceType: 'module' })`,
  which restores the old answer by making `parseModule()` read a file as
  something Node will not, and `should refuse a CommonJS module written as an ES
  module, as Node does` is what fails when somebody reaches for it -- the one
  test in 750 that does, so nothing else here rested on the leniency.

  So the module extensions carry a static import and the two CommonJS ones carry
  a `require`, and what all eight have to do is **parse**. A CommonJS module has
  no static import for the tag to be a binding of, so there is no `ui` to find
  and nothing is claimed: that is the recorded limitation rather than the gap
  this entry's sibling is about -- a template reached through `require()` stays
  interpreted, which is correct output at the cost of the parser staying in the
  bundle, and is the same answer a barrel re-export already gets.

  It does not rest on which of the two oxc refuses today, which is the half worth
  keeping: **0.153 still reads a `.cts` as a module**, so an ESM `.cts` parses
  there and does not in Node. Giving both the `require` fixture is what makes the
  test survive that inconsistency being fixed, and pinning the oxc-only answer
  would have been pinning the bug. The refusal is asserted against
  `parseModule()`'s own `Failed to parse <file>` rather than against oxc's
  wording, so a reword does not fail it and oxc going back to taking this does.
  All three `MODULE_RE` sabotages are still caught after the rewrite -- the
  original `.tsx`/`.jsx` gap, the lazy `x?`, and dropping the CommonJS pair.

- **A whole-module `compile()` failure is attributed by re-compiling each
  template alone.** `compile()` takes a module's templates at once, so what it
  throws names none of them, and the first template's position was the answer for
  one commit: a module whose _second_ template held a bad `<raw>` reported the
  first one's line, which is a location pointing at code the author would read,
  find correct, and be stuck on. A diagnostic that names the wrong line is worse
  than one that names no line, because it is believed. So the culprit is found by
  compiling each on its own until one throws the same message -- the error path
  only, so the happy path pays nothing, and sound in the direction that matters
  since nothing `compile()` does across templates can _rescue_ one that fails
  alone. The parse and analyze failures never had this problem: those are per
  template already.

  Under the match are two ordered fallbacks -- a template that threw _something_,
  then the module's first -- and they exist because the match rests on a property
  of a set of throw sites rather than a guarantee: no message `compile()` throws
  mentions a generated name or an index, so it is the same compiled alone or in a
  batch. Checked against every throw site, the prefix check included, which
  throws one identical message however many templates it was handed and so lands
  on the first template through the _match_. An earlier note claimed that one as
  the fallback's reason and was simply wrong about it. With today's emitter all
  three rules pick the same template -- `compile()` throws on the first failure it
  meets, so there is never an earlier failing template for the match to disagree
  with -- which means no test over the real emitter can tell them apart, and two
  attempts at writing one were green with the branch they named deleted.
  `test/build/blame.test.ts` mocks `compile()` to separate them, because
  machinery nothing exercises is machinery that stops working silently.

#### Shaking an app's stylesheets

`shake.ts` is the stylesheet half of SIG-115 taken together with SIG-81, which
is what both tickets asked for -- shaking and compiling read the same sheet and
should be one pass. The pass does one of the two things they asked for, and the
other is refused with numbers.

- **"Emit the sheet as data" was measured and is a loss.** SIG-115's wording was
  _parse, resolve, mangle scoped class names, and emit them as data rather than
  as source to be parsed at startup_, on the theory that a compiled sheet ships
  no CSS parser. Measured, minified, on this repository's own sheets: the
  utility sheet is 383 rules, **13,343 B** of CSS and **103,246 B** as a JS
  literal, and the framework sheet is 19 rules, **1,390 B** and **5,430 B**. The
  parser that would shake out -- the `Parser` class, the selector cursor and the
  media query reader, measured as the difference between a bundle importing
  `parseStylesheet` and one importing only `Cascade`, `matches` and `keysFor` --
  is **9,067 B**. So emitting the utility sheet as data trades **90 kB for
  0.59 ms**, and emitting the framework sheet's 19 rules would save 5.0 kB and
  0.023 ms only if _no other sheet_ were ever parsed, which is not reachable: an
  app that writes one line of CSS puts the parser back.

  No encoding rescues it, and that is the general statement rather than a fact
  about this printer: **a parsed rule is more information than the CSS that
  produced it.** A `Selector` carries its source, its bucket key, its
  specificity and its steps, all of which the string it was parsed from already
  implies -- so any faithful data form is bigger, and a compact one is a second
  grammar with a decoder, which is the "two spellings of one thing" this file
  records over and over. A parser for a grammar this small is 9 kB, and that is
  the whole of what data could ever buy back.

  What the measurement _does_ say is that shaking is the thing that pays, and it
  pays on both axes at once: fewer rules is fewer bytes **and** less to parse.
  Which is the same finding the template half arrived at from the other side --
  the startup cost stage 2 was supposed to remove was never there, and here the
  bundle cost stage 3 was supposed to remove goes the wrong way.

- **Only the utility sheet is shaken, and that is SIG-81's own argument taken at
  its word.** Hand-written CSS cannot be shaken soundly -- "can this app ever
  produce `class="error"`?" is a question about arbitrary JavaScript -- and a
  hand-written sheet has no bytes in it to win back. The generated vocabulary is
  the opposite on both counts: the build knows the whole grammar that produced
  it, and it is 383 rules an app names a dozen of.

  It is also the only sheet with a **seam**, which is the half that decided it.
  `utilitySheet()` is opt-in, so it is a call in the app's _own source_, and a
  transform can rewrite it -- which is what makes `UTILITY_CSS` unreferenced, so
  the 13.3 kB leaves the bundle rather than being replaced in it. The framework
  sheet has none: nothing in an app calls `frameworkSheet()`, because every
  built-in reaches it through `themedCascade()` from inside the runtime. Every
  candidate for reaching it was rejected -- a `load` interception cannot find it,
  since tsdown chunks `theme/index.ts` in with other code and an app reads the
  published `dist`; a `renderChunk` string replacement is a regex over minified
  output; and a runtime override leaves _both_ copies in the bundle, since the
  original constant is still statically referenced. At 19 rules and 0.023 ms
  that is not a loss worth inventing a seam for.

- **A shaken sheet carries the variant rules an app names, which the committed
  sheet does not hold (SIG-526).** The shake used to filter the base set and print
  it with `variants: false`, so nothing with a `focus:` or an `md:` in front of
  it ever reached a build. `shakeUtilities()` now also asks the evidence about
  each `variant:utility` name and generates just those, and the summary says
  `25 of 383 utility rules, plus 2 variant rules` when there are any -- the
  phrase an app with none reads is unchanged, since several tests and every
  reader of that line depend on it. The reasoning, the clock-shaped evidence that
  is refused, and what an unbuilt app gets are under "The utility layer" in
  `packages/sigil/src/style/AGENTS.md`. `--no-shake` ships the base set and no
  variant, because nothing reads the evidence; `emptyShakeNotes()` counts a
  variant as something kept.

- **Measured on `test/fixtures/styled/`, which draws with utilities**: 383 rules
  shaken to 25, and the bundle **133,692 B to 122,234 B**. Startup goes with it,
  and by more than the parse alone, because 11.5 kB less source is also less for
  node to read and compile: **34.9 ms against 37.0 ms** at the fastest, 35.8
  against 37.9 at p25, and 36.4 against 38.4 at the median.

  Timed as **60 interleaved pairs** -- one spawn of each per iteration -- rather
  than as two batches, and that is the method rather than a tidy-up. Two batches
  minutes apart disagreed with each other and, run in the other order, with
  themselves: one of them put the shaken build 2 ms _slower_, because something
  else was compiling at the time. Alternating makes whatever the machine is
  doing happen to both, which is the same reason the invalidation benchmark
  reads a median rather than a slowest pass. Run again on a quiet machine the
  interleaved answer moved by 0.1 ms and the numbers above are that run; the
  loaded one said 38.2 against 40.3, which is the same 2 ms carried on larger
  absolutes. The delta is the claim, and it holds at all three points of the
  distribution.

  The rendered output is byte for byte what the unshaken build produces and what
  the app produces run from source, which is what `should render what the
  unshaken sheet does` asserts three ways.

- **The analysis is evidence, not proof, and the direction it falls is the whole
  design.** A class reaches the cascade as a string, so the question is which
  strings the app's source can produce: every string literal and every template
  quasi in the app's own files is tokenized, and a utility survives if some token
  could be it. That is Tailwind's scanner. Like Tailwind's it is unsound in
  exactly one direction -- a class assembled entirely out of values that never
  appear as literals leaves nothing behind and its rule is dropped -- and
  `build.safelist` is the escape hatch that admits it, with `build.shake: false`
  and `--no-shake` for an app that would otherwise need a long one. SIG-81 listed
  three possible answers and leaned towards refusing a computed `class`
  outright; refusing is not available here, because nothing in this pass knows
  _which_ expressions are class values -- a `box({ class: x })`, a JSX attribute
  the app's own `tsc` has not compiled yet, and a `ui` template's `class=${x}`
  are three different shapes and only one of them is this build's to read. So
  the answer is the conservative one with a declared safelist, which is what
  every tool that took the other two ended up with.

- **What makes it better than a regex is that the open ends are read off the
  tree.** A literal sitting next to an interpolation is _open_ on that side, so
  `` `text-${colour}` `` and `'text-' + colour` both leave the token `text-` open
  on the right and every `text-*` utility survives them; a literal with nothing
  beside it is closed and matches by equality, so `'Hello, '` keeps nothing.
  Which end is open is not a property of the characters, and a scanner over raw
  source cannot know it.

  **A string an app builds is a sequence of parts, and the unit is a _run_ of
  the known ones rather than a part.** That is the model, and reading part by
  part is what a review round found five shapes wrong with -- every one of them
  a **dropped** rule. `` `text-` + colour `` and `` colour + `-red` `` put a
  _template_ where a string literal was expected, so the concatenation saw no
  known operand at all and the template was later read on its own as closed;
  `` c += `-red` `` is that again; and `` `${'text-'}${colour}` `` put the
  literal inside an interpolation, where nothing was looking -- the walk found
  it and read it closed with no idea an unknown sat beside it. A run is open on
  an end where an unknown part sits beside it and closed at the ends of the
  expression, and a template literal and a `+` chain are then one rule rather
  than two. It is also _tighter_ where it differs, correctly: `'a' + 'b' + c` is
  the prefix `ab`, where per operand it was a prefix `a` and a both-ends-open
  `b` -- both safe, one of them the string.

  Three details each cost a test. A token is open only when it **touches** the
  open end, so `'Hello, '` before an interpolation makes `Hello` closed --
  without that, every string in an app would be a prefix of something. A `+`
  chain is **flattened** first, because `x + 'b-' + y` parses as `(x + 'b-') + y`
  and a chain whose literals sit at its _ends_ reads the same either way, which
  is why the obvious repro passes with the flattening deleted. And a **tagged**
  template is not a concatenation: its value is whatever the tag returns, so its
  quasis are read as chunks and its interpolations are never folded in --
  folding `` ui`p-${x}` `` would turn the prefix `p-` into whatever `x` happened
  to be. Reading those quasis at all is the only reason a `ui` template's
  `class="p-2"` is visible, since the class sits inside the template's text
  rather than in a string of its own.

  What counts as **known** is a string and nothing else -- a string literal, or
  a template with no interpolations. Not a number, though `'p-' + 2` really is
  `p-2` and folding it would be tighter still: tighter is where a mistake
  _drops_ a rule, so an unknown part simply ends the run and opens its
  neighbours, which is the safe answer for every operand there is.

  **An operand is read through `unwrapShallow()`, and `shake.ts` keeps no list of
  wrappers of its own** (SIG-574). It had a private `bare()` that stripped `as`,
  `satisfies`, `!` and parentheses and did not know the angle-bracket assertion,
  so `(<string>'text-') + colour` was a closed `text-` and a `.ts` app building a
  class that way shipped **3 of 383** utility rules where the `as` spelling of
  the same expression shipped **22** -- a dropped rule, measured with
  `sigil build` on both. `literals.ts` had gained `TSTypeAssertion` (SIG-569)
  while the second list went unchanged, which is the failure a second list is.
  `<T>x` only parses in a `.ts` file; in `.tsx` it is JSX, so no fixture for it
  can be a `.tsx`.

  **A nested concatenation or template is spliced into the run around it, by one
  function** (SIG-577). `partsOf()` is what `flatten()` and `literalText()` were:
  a string literal is one known part, a `+` is its operands' parts one after
  another, an untagged template is its quasis with the parts of each
  interpolation between them, and anything else is one unknown part. Before it,
  only the **left** operand of a `+` was flattened and a `+=` took a bare literal
  on its right, so `colour + ('-red' + x)`, `c += '-red' + x` and
  `` colour + `-red${x}` `` each left `-red` a closed chunk with an unknown
  beside it -- a dropped rule, in all three shapes. Measured with `sigil build`
  on a copy of `test/fixtures/styled/` whose `text()` class was the only thing
  changed: **8 of 383** utility rules kept for each nested spelling and **13**
  for the flat one (`colour + '-red' + x`, `` `${colour}-red${x}` ``,
  `c += '-red'`), and 13 for all of them now. The same went for
  `` `${a}${`-red${x}`}` `` and `c += '-r' + 'ed'`. The spliced chunk
  itself keeps more: it is open on a side where the unspliced one was closed, and
  an open reading matches a superset of the closed one. What a splice also does
  is join a known neighbour to it, as the flat spelling always did, so
  `'p-' + ('2' + x)` is the prefix `p-2` rather than `p-` and no longer keeps
  `p-4`. That is tighter and correct, the string really does start `p-2`, and it
  is the same trade `'a' + 'b' + c` makes; it is measured in
  `should join a spliced run to its known neighbours`, and it is not a rule the
  build can lose that something could produce. A tagged template stays one
  unknown part and its quasis are still read as chunks, for the reason above.

  **Each spliced node is read once** (SIG-584). `collectLiterals()` records the
  `+` chains and untagged templates `partsOf()` has read into, and the walk
  still descends into them -- a call in an operand holds literals of its own --
  but does not read one as a run again. The walk used to, so a chain of n terms
  was read about n times over, each read O(n) parts: on SIG-577's tip **2,000
  terms took 1.2 s and 4,000 took 8.2 s**, and **3 ms** now. Those re-reads were not only slow.
  A nested `+` read alone is a whole string, so `a + '-red'` inside
  `a + '-red' + 'x' + b` was a string that ends in `-red` and kept `text-red`,
  `bg-red`, `border-red` and their `-bright-red` forms, and no string that expression builds can end
  there: it holds `-redx`. The same went for `` `x${`dim ${y}`}` `` keeping
  `dim`, and for `a + 'p-3' + 'p-4' + b` keeping `gap-3` and `top-3`. Those
  rules are dropped now, and they are rules nothing could match. It is the
  same tightening a splice already made for the flat spelling, so the chain and
  the flat form agree. Measured over every `shake.test.ts` case, every fixture
  and 25 shapes of nested chains, templates, `+=`, calls and wrappers: all
  identical but three, and no rule is ever added. A string literal is still
  read on its own as well as in its run, which keeps its closed reading and
  costs one read per literal. The cost is pinned by a **count** in
  `test/build/shake-cost.test.ts`, operands unwrapped at twice the terms over
  the terms, for the reason `shake-walk.test.ts` gives: a clock flakes under the
  suite's parallel load and a count does not.

  **`?:`, `||` and `??` are read when they are certain, and `.concat()` and
  `.join()` are the safelist's** (SIG-578, decided by Chris; a literal on the
  right of `||` and `??` joined it in SIG-595, which he approved after the
  first decision left it out -- the table and the bullet on it are the
  current reading). The ticket offered
  three answers -- read the cheap ones, read all of them, read none -- and the
  first is taken. It is one case in `partsOf()` and `knownParts()` is where it
  lives. Measured with `sigil build` on a copy of `test/fixtures/styled/` whose
  `text()` class was the only thing changed, `` `text-${label}` `` keeps **25 of
  383** utility rules and every shape below kept **8**, which is what the
  fixture keeps for no `text-*` evidence at all:

  | shape                                                 | before | after  |
  | ----------------------------------------------------- | ------ | ------ |
  | `(dark ? 'text-' : 'bg-') + label`                    | 8      | **41** |
  | `(dark ? 'text-' : dark ? 'bg-' : 'p-') + label`      | 8      | **49** |
  | `('text-' \|\| label) + label`                        | 8      | **25** |
  | `('text-' ?? label) + label`                          | 8      | **25** |
  | `(dark ? 'text-' : label) + label` (a branch unknown) | 8      | **25** |
  | `(label \|\| 'text-') + label` (literal on the right) | 8      | **25** |
  | `(label ?? 'text-') + label` (literal on the right)   | 8      | **25** |
  | `(label \|\| 'text-' \|\| 'bg-') + label`             | 8      | **41** |
  | `'text-'.concat(label)`                               | 8      | 8      |
  | `['text', label].join('-')`                           | 8      | 8      |
  - **A `?:` whose every branch is a literal is a choice between those texts**,
    and a choice is a part holding several of them. A run containing one is read
    once per text, each open and closed where the run is, so `'p-' + (w ? '2' :
    '4') + x` is the prefixes `p-2` and `p-4`. A branch that is itself a `?:` of
    literals counts, which is how `a ? 'x' : b ? 'y' : 'z'` is written, and a
    template with no interpolation is a literal. A branch that is anything else
    is the unknown alternative (SIG-624), below; a `?:` with **no** literal in
    any branch is an unknown part, as it always was.
  - **A `?:` with a literal in one branch and something else in the other is that
    literal or something unknown** (SIG-624), which is the whole of what SIG-595
    did for `||` said again for `?:`. `(dark ? 'text-' : x) + colour` dropped
    every `text-*` rule while `(x || 'text-') + colour` kept them, and the two
    are the same expression as far as what the source can produce goes. It is
    the same part -- a choice holding an `undefined` -- through the same
    `readRuns()`, so the cap and its `fresh` guard apply unchanged, and the
    collector is one: `addAlternatives()` reads a `?:`, a `||` and a `??` the
    same way down to whatever is none of them, so `a ? 'x' : b || 'y'` is `x`,
    `y` or unknown. Measured with `sigil build` on the `styled` fixture, `(label ?
    'text-' : label) + label` keeps **25 of 383** where it kept 8. A `?:` of
    literals alone still carries no unknown, and `(a ? 'm' : 'l') || y` still
    does, as before. It is also tighter in one place than the `?:` it
    replaces: a branch that is a `||` or `??` with a literal on the left, as in
    `'bg-' + (c ? ('text-' ?? z()) : '-red')`, was an unknown part and kept
    `bg-*`, and is now the closed `bg-text-` and `bg--red` -- which is what the
    expression builds, by the same rule `'x' || y` is `'x'`. Pinned by `should read a ?: with a literal in one branch as
    that literal or something unknown` and, for the cost,
    `shake-cost.test.ts`.
  - **A choice multiplies the run around it, so the product is capped at 16
    texts** (`MAX_RUN_TEXTS`). Forty `(a ? ' ' : ',') + ...` in a row is 2^40
    strings uncapped. Past the cap the choice is read as an unknown part, with
    each of its texts read on its own open on both ends: the neighbours it would
    have been joined to are read separately, which keeps every base class the
    product would have, and costs a handful of reads rather than a doubling. It
    is **not** a superset for a variant assembled across the choice:
    `'md' + (w ? ':' : '-') + 'flex-row'` is evidence for `md:flex-row` under the
    cap and none past it, because none of the pieces is half of a qualified name.
    That is the safelist's, as the same pieces joined by a call always were, and
    it is pinned only as far as the cap itself is.
  - **`&&` is not read, and neither is a call to the app's own helper.**
    `'a' && x` is `x`, so reading its left would close the literal beside it and
    drop `aflex` from `('a' && x) + 'flex'`; `cx('text-', colour)` is whatever
    `cx` returns. Both are in the README's list, and `should not read an empty
    left of || or any left of &&` pins the first.
  - **`'x' || y` and `'x' ?? y` are `'x'`**, because a non-empty literal is
    always truthy and a string is never nullish, so the right side is never the
    value. An **empty** literal on the left of `||` is falsy and the value _is_
    the right side, so the left is skipped and the right is read in its place:
    `'' || y` is unknown and `'' || 'x'` is `'x'`. `'' ?? y` is `''` and is read.
  - **A literal on the right, `y || 'x'` or `y ?? 'x'`, is `'x'` or whatever `y`
    is** (SIG-595). The first decision left it out on the reasoning that the
    value is `y` whenever `y` is truthy, which is true and not a reason: reading
    it keeps more rules and never fewer, because `'x'` is one of the values the
    expression can produce, and `(x || 'text-') + colour` is the commonest way
    an app writes a default class prefix -- so it dropped every `text-*` rule
    unless they were on the safelist. It is a choice with an unknown
    alternative, and `readRuns()` reads the run around it **once with the
    literal in it and once ended by an unknown part**: `(x || 'text-') + colour`
    is the closed-left prefix `text-` and, from the other alternative, nothing
    known at all, and `(x || 'a-') + 'red'` is `a-red` and an open-left `red`.
    That is the one thing a choice of texts could not say, and the reason the
    openness belongs to each text of a run rather than to the run. A `||` or
    `??` nested on either side is read the same way, so `x || 'a' || 'b'` is
    `a`, `b` or unknown, with every literal kept even where an earlier one is
    always truthy; `&&` and a `?:` with an unknown branch are the unknown
    alternative there as they are everywhere. It counts toward the cap above
    (the unknown alternative is one more text), **but never costs a run more of
    it than the unknown part it replaced did**: each text of a run is marked
    `fresh` while it is what the run was before such a choice, and when the cap
    would be passed the texts that are not are ended -- read open on the right,
    as that unknown part would have ended them -- and the rest is what main kept.
    Without it a right-hand literal doubled every choice after it, `(x || 'p ') +
    (s ? 'sm' : m ? 'md' : 'lg') + (v ? ':' : w ? ':hover:' : ':focus:') +
    'flex'` went past the cap, and `sm:flex` -- which the app really builds, when
    `x` is unset -- was dropped (found by review round 1). Each side is read
    once, so a chain of n of them is linear: `shake-cost.test.ts` pins the
    operands unwrapped, and separately the chunks read, since the operand count
    cannot see `readRuns()` growing a text per term -- uncapped that is
    quadratic in reads, and was 55 s at 4,000 terms.
  - **`'' || 'u'` is tighter, not only more kept.** It is the closed text `u`
    where it was an unknown part that opened its neighbours: the value is
    exactly `'u'`, so this is the same trade as `'a' + 'b' + c`, and
    `should not read an empty left of || as the value` pins it.
    The three rows above that name it are measured with `sigil build` on the
    `styled` fixture; `'md:' + (label || 'flex-') + 'row'` keeps `md:flex-row`
    and, because `label` may be `flex-col`, `md:*` as well.
  - **`.concat()` and `.join()` stay the safelist's.** A method's value is
    whatever the method returns, and the receiver here is a value this pass has
    not typed: `a.concat(b)` is a string for a string `a` and an array for an
    array one, and `.join()` has a separator to read besides. Reading the
    spelling of a literal receiver would be a rule for `'text-'.concat(x)` and
    none for `prefix.concat(x)`, which is the half-reading this file declines
    elsewhere -- a shape that works for the one spelling and silently drops the
    next.
  - **The shapes that are not read are listed where an author will find them**,
    which is `packages/sigil/docs/sigil-json.md` under "What the shake reads", the
    `build.safelist` JSDoc in `src/config.ts`, and `skills/sigil-cli/SKILL.md`.
    The message `emptyShakeNotes()` writes is unchanged: it is only printed when
    _everything_ was dropped, and naming the shapes there would say nothing to an
    app that dropped some.

  **Nothing in the shake recurses on the tree, and the parser's own limit is
  the one that is left** (SIG-625). A review probe fed it a right-nested `||`
  chain 8,000 deep and it ended with nothing printed. Measured on macOS, node
  24, the default 8 MB stack: that was **three** failures at three depths, and
  only the last was the parser's.

  | what                                                   | breaks at     | how it showed                                            |
  | ------------------------------------------------------ | ------------- | -------------------------------------------------------- |
  | `walk()`, `addParts()`, `addAlternatives()`, recursive | ~3,500 terms  | a `RangeError`, caught by `readFile()` and **swallowed** |
  | `oxc-parser`, `(a \|\| (b \|\| ...))`                  | ~4,500 levels | **SIGSEGV, exit 139, nothing printed**                   |
  | `oxc-parser`, nested arrays / `a ? b : c ? ...`        | ~7,900 levels | the same                                                 |
  | `oxc-parser`, a template inside a template             | ~3,900 levels | the same                                                 |
  | `oxc-parser`, flat `a \|\| b \|\| ...` / `a + b + ...` | ~57,700 terms | the same                                                 |

  The first is the shake's and is fixed: `walk()` and the three readers under
  `collectLiterals()` keep a stack of their own, so they reach as deep as the
  parser does. What made it silent is worth more than the overflow, because it
  was a `catch` around `collectLiterals()` meant for a file that does not parse:
  it answered **any** failure with a raw scan of the whole file, every token
  closed, so the rules the unread half of a file opened were dropped and nothing
  was said -- `'bg-' + colour` after the chain kept no `bg-*`, measured at 3,000
  levels. The `catch` is around the parse alone now, and a failure reading a tree
  that did parse is an error naming the file. `main` overflows where this does not.

  The rest is native and cannot be caught: a segmentation fault is not an
  exception, and it ended a **build**, not only a probe -- a deep file nothing
  imports, under `src/`, was enough, because the shake reads every file under the
  root and `--no-shake` built the same app fine. So `readFile()` does not hand
  the parser a file whose brackets nest past `MAX_NESTING` (512), counted
  naively without reading strings, comments or regular expressions: that would
  be a lexer, and a second parser is the wrong thing to be wrong in. It is read
  by `readUnparsed()` instead, every token open on both ends, which keeps more
  for a plain class. That is **not** the fallback a file that does not parse
  gets -- tokens closed -- because that one drops the rules a literal beside an
  unknown opens, and a file refused only for its depth is a file that parses. It
  is still not a superset for a variant assembled across a literal `:`
  (`'md' + ':' + 'flex'` is three unrelated tokens, since a lone `:` is not
  counted as evidence, and `md:flex` is dropped): that is the safelist's, as it
  is for a file that does not parse. A count that is too high refuses a file
  that would have parsed, and it costs a lot -- 513 unbalanced `(` in strings
  appended to a file kept 377 of 383 rules where it kept none. The repository's
  deepest naive count is 246 over 1,631 files, inflated by brackets in strings;
  that is why the ceiling is not lower.

  **That cost is said, once per file** (SIG-638). `sigil build` prints a note
  naming each file it read without parsing, why, and what the file keeps **on
  its own**: `scanClassEvidence()` reads the file into a scratch `Evidence`
  holding nothing else and counts the rules that answers `mayName()` for, so
  `src/deep.ts ... keeps 377 of 383 utility rules`. On its own is an upper
  bound on what it added, since the rest of the app may have kept some of the
  same rules, and it is what can be named per file where the summary's count is
  one sum over all of them. It goes through `writeNote()` beside
  `emptyShakeNotes()`, a note rather than a diagnostic for that function's
  reason -- the build's own finding about the app's whole sheet, with no line to
  point at -- so it is dropped under `--quiet` and is not counted in the
  summary's warnings. The path is shown relative to the app root through
  `displayPath()` and is escaped, since a file can be named anything and a pipe
  does not strip a control character the way a canvas does. `build.safelist` is
  deliberately not offered as the fix: it adds rules and this is about having
  too many. What does work is making the file shallow enough to parse, or
  `--no-shake`, which keeps every rule anyway. `sigil package` says it too
  (SIG-645), through the same function: `unparsedNotes()` lives in
  `commands/_inspect.ts` beside `utilityRules()`, which is the other thing both
  commands say about a shake, rather than in `build.ts` with a copy in
  `package.ts`. It prints after the update-check refusals, so an app that is not
  going to be packaged is not also told what its sheet would have cost, and
  before anything is compiled. It is tested with a stub `node` that fails
  `--build-sea`, so no compiler is needed and the test is skipped on Windows
  with the other tests that use one. That run ends before the summary, so
  "not counted as a warning" is not asserted for `package`: it holds because a
  note never touches the counts, and `build`'s test reaches its summary.

  **`emptyShakeNotes()` is shared the same way** (SIG-655). It had stayed in
  `build.ts` when `unparsedNotes()` moved, so a packaged binary could ship with
  an empty utility sheet and no word about why -- the same absence `sigil build`
  prints a note for. It lives in `commands/_inspect.ts` now and `package` calls
  it before `unparsedNotes()`, in `build`'s order, after the update-check
  refusals `package` has and before anything is compiled. Its tests sit in the same stub-`node` block as
  SIG-645's, and are skipped on Windows with it.

  **Windows was measured, and its default stack is not the 1 MB one**
  (SIG-638). A throwaway test spawned one `node` per depth on the Windows runner
  and recorded each child's exit status, so that a native crash was a number
  rather than a dead test run. On node 22, 24 and 26, `win32 x64`, with the
  default main thread: nested function bodies parsed at 256, 384, 420, 512, 768,
  1,024, 1,536, 2,048 and **3,000** levels, and crashed at **4,000** with exit
  status `3221225725`, which is `0xC00000FD`, a stack overflow; a right-nested
  `||` chain parsed at every depth tried, up to **4,500**. The same script on
  macOS, node 24, crashed at 4,000 function bodies too, so Windows is where the
  default 8 MB figures below already were, to within the resolution of that
  probe -- the crash is somewhere between 3,000 and 4,000 and was not
  bisected. The ceiling of 512 is therefore about six times under it, and the
  guard covers Windows' default stack. The "1 MB" in the gap below is a **small
  stack someone chose** (`ulimit -s 1024`, a thread started with a small stack
  size), not a platform default, and **420 nested function bodies under it
  remain a gap**: a file nested between about 420 and 512 is parsed, and on such
  a stack ends the build. The probe was removed rather than kept, because the
  number it prints is the parser's and the platform's and not ours, and a test
  asserting it would fail the day oxc changes.

  What it does **not** cover is depth with no brackets in it -- a flat `+` chain
  past ~57,000 terms, a bare `?:` chain past ~7,900, an `if ... else if` chain
  past ~6,400, `a = b = c` and `a => b => c` past ~7,900 -- nor nested function
  bodies, which crash at about 3,450 on 8 MB, and nothing at all on a smaller
  stack, which moves every number above down: under `ulimit -s 1024` the same
  parser crashed at about 560 levels of the `||` chain and **420 nested function
  bodies, which is below the ceiling of 512**. Windows' default is not that
  stack (see above). A file that deep is a data file rather than source, and
  it is the parser's to report: **`sigil build` still ends with exit 139 if
  discovery or rolldown reads such a file**, which is oxc's, and the shake can
  only refuse to be the first thing that does. The tests keep clear of the
  parser's limit on purpose, since a vitest worker has a bigger JavaScript stack
  than a main thread and a native one that is not: a chain long enough to
  overflow the old reader in-process is close to what crashes the parser. The
  reader's limit is moved instead, by starting a child with `--stack-size` an
  eighth of the default and a few hundred levels, which is under what a 1 MB
  native stack parses (`shake-depth.test.ts`).

  It changes one documented limit, in `packages/sigil/src/style/AGENTS.md`:
  `` `${wide ? 'md:' : ''}flex-row` `` used to leave no evidence for
  `md:flex-row` -- the `?:` was an unknown part, so `md:` and `flex-row` were
  two tokens -- and is now read as the two strings it is, `md:flex-row` and
  `flex-row`. That is the same trade a splice already made (a known neighbour is
  joined to it) and it is tighter _and_ correct; the half that stays the
  safelist's is a variant and a utility joined by `.join(':')`, which is what
  `should not assemble a variant out of two literals` pins now, beside
  `should assemble a variant out of a ?: of literals beside the utility`.

- **The scan is lazy, and what it costs is measured rather than optimized.** It
  is asked for on the first module that turns out to hold a `utilitySheet()`
  call and never for an app that does not, which is most of them: **0.4 ms**
  for a three-module app, **100 ms** for a 238-module 2.17 MB tree -- 76 ms
  parse, 9 ms walk, 2.5 ms reading the files. The parse is the cost and the
  obvious way to skip it is not available: a file whose raw text holds no token
  any utility could match still might, because a literal's cooked value is not
  its source text and `'\u0070-2'` is `p-2` to the parse and nothing to a
  substring search. Skipping there would be a silent **drop**, which is the one
  direction this analysis does not trade in -- unlike the escaped specifier the
  filters already miss, which is a silent _keep_.

- **Everything uncertain resolves towards keeping, and two guards that did not
  were deleted.** Keeping a rule nothing can match costs 35 bytes; dropping one
  something can match costs a layout subtly wrong in a terminal with nothing to
  point at. So a file that does not parse falls back to a **raw token scan of its
  own text**, which reads identifiers and comments as though they were class
  names -- strictly more conservative than the parse, where skipping the file
  would lose evidence and failing the build would refuse an app over a file
  rolldown never reads. Files nothing imports are scanned too. A `utilitySheet`
  the matcher cannot claim is left alone with the whole sheet behind it, and that
  is correct output rather than a miss: the shaken sheet is a _subset_, so the
  two disagree only about rules the evidence says nothing can match.

  What the walk must not read is a **previous build's output**, which holds the
  whole sheet as a string and is therefore evidence for every rule it kept. So it
  leaves out the **configured build output** as well as the directory being
  written: `build.out` from `sigil.json`, `dist` by default, through
  `buildOutDir()` in `_inspect.ts`, which both commands pass as
  `BundleOptions.outputs` beside `bundleApp()`'s own `out`. Excluding only `out` was SIG-354: it was
  right for `sigil build` into its configured directory, and wrong for everything else -- `sigil package` bundles into a
  staging directory under `node_modules/.sigil`, which the walk never entered, and
  `sigil build --out dist2` excluded `dist2`. Either way the `dist/` an earlier
  `sigil build` left was parsed as source, which is the ordinary state of an app
  that ran `build` before `package`, and of a JSX app whose scaffolded `dev`
  script rebuilds `dist/`. Measured on `test/fixtures/styled/` through
  `build --out dist2`: **25** of 383 with no `dist/`, **58** with a shaken one and
  **383** with an unshaken one, for an app whose source names 25 (52 with a shaken
  one through `package`). The package summary printed no count, so nobody saw
  it; it prints one now, through `utilityRules()`, the same phrase `build` uses.
  An earlier version of this entry called this "a second, stale output directory
  elsewhere in the app" and the safe failure, which was true of the count's
  direction and wrong about how rare it was.

  Both are compared by **physical path**, through `landsAt()`, and the exclusion
  is the whole of the guard: since SIG-350 `clean()` empties `out` only once the
  bundle's graph has been read, which is after this walk, so a previous bundle is
  still on disk while it runs. The build's `out` and the walk's `join()` are two
  spellings of one directory -- `/tmp` for `/private/tmp`, a symlinked `--out`,
  `DIST` on a volume that folds case -- and a spelling that missed kept 52 of 383
  rules, then 58, where the app names 25. The exclusion never applies to the **app
  root** itself: under `--out . --no-clean` the root _is_ `out`, and excluding it
  skipped every source file, so the build shook all 383 rules down to the
  safelist and reported success -- too little, the one direction this walk must
  not err in (`--out . --no-clean shakes to what a separate --out keeps`).

  **The build's directory and nobody else's**, and the first version of the fix
  got that wrong in the unsafe direction. It excluded `package.out` and the
  binaries' `--out` too, on the reading that every output directory is a
  previous build's output -- and `release/` holds **binaries**, which no
  `MODULE_RE` matches and no walk reads as evidence, while `compile.ts` stages its
  own work in a temp directory. So excluding it protected nothing and could only
  lose evidence: `release` is an ordinary name for a directory of source, nothing
  cleans it for an app that never packages, and an app keeping
  `'justify-around underline'` in `release/extra.ts` was built with both rules
  dropped (**25** of 383, against **27** with the same file under `lib/`). Found
  by review; pinned by `should still read source in release/, which a build never
  writes`. SIG-350 had `sigil package` exclude its binaries' `--out` as well, as
  `BundleOptions.exclude`, for a `sigil build` into that directory; the two met
  in a merge, and that field is gone for the same reason. The default build
  directory is in `outputs` already, which is the case its test pins
  (`should not read the build it is about to replace as evidence for a class`).

  What still gets through is a stale bundle directory **nobody configured** --
  one written by hand, by another tool, or by a `sigil build --out` that is not
  the one this run names and is not in `sigil.json`. Its failure is the safe
  one: rules are kept rather than dropped, and the summary says so with its
  count. The configured build directory holding source would be read as output
  and its evidence lost, which is the unsafe direction, and is not guarded:
  `clean()` empties that directory on every `sigil build`, so it cannot hold
  source for long.

  The count is what makes any of this visible, and it is why the summary says
  nothing at all when no module called `utilitySheet()` -- `383 of 383` about an
  app with no utility sheet in its bundle would describe a sheet that is not
  there. Pinned by `a previous dist/ read as class evidence` in
  `test/build-command.test.ts` (no `dist/`, shaken, unshaken, a renamed
  `build.out`, and source under `release/`), by `the utility sheet it embeds` in
  `test/package-command.test.ts`, which needs Bun or a Node that can build a
  single executable and so does not run on CI, and by two that need neither:
  `the class evidence a bundle into a staging directory reads` in
  `test/build/bundle.test.ts`, which asks `bundleApp()` with `buildOutDir()`, and
  `test/package-wiring.test.ts`, which mocks `bundleApp()` behind a stub `node`
  and asserts the `outputs` `sigil package` hands it -- the line that is
  otherwise pinned only where a compiler is installed.

- **The count describes the sheet the build produced, which is narrower than
  "what is in the bundle".** Two things part them and neither is detectable from
  here. A second call in a shape the matcher cannot claim --
  `const { utilitySheet } = style` -- is left alone with the whole 383-rule sheet
  behind it, so both ship while the count names one; that is the silent miss the
  matcher documents everywhere else, seen from the report's side. And a
  rewritten call that tree-shaking then drops takes its sheet with it, so the
  count names one that is not there at all. Asking the written bundle whether a
  dropped rule survived would catch the first and is refused: it is a substring
  search an app writing its own CSS can fool, which is a false alarm about a
  correct build, and this file already records what a warning that fires on
  correct code teaches people to do.

- **A flag beats the file, and for a _flag_ that is only true in one
  direction.** A declared flag always has a value -- `false`, or `true` when
  negated, never `undefined` -- so an explicit `--shake` is indistinguishable
  from the default and cannot beat a `"shake": false` in `sigil.json`, while
  `--no-shake` over a `"shake": true` works. That is the direction that matters,
  because off is the only thing either flag is offered for, and it is the same
  imprecision `--out` already carries a comment about: what a defaulted option
  holds when nobody passed it is that default rather than `undefined`. Telling
  the two apart means re-reading argv for a spelling, which is a second parser
  disagreeing with the first over a case nobody has. `--sourcemap` is the same
  and always was.

- **Zero is the one count the summary cannot speak for itself, so it gets a
  sentence.** An app that asked for the utility sheet and named none of it is
  either carrying a call it no longer uses or naming its classes somewhere the
  scan cannot see, and the second is the unsound case arriving as a layout that
  is subtly wrong with nothing to point at. Both have the same two answers --
  the safelist, or `--no-shake` -- so both get told. It is a note rather than a
  diagnostic and carries no file or line, because the finding is an absence
  spread over the whole app and a diagnostic naming the `utilitySheet()` call
  would be pointing at the one line that is certainly right. That is also the
  closest thing there is to the dev-mode parity SIG-81 asks for: the unbuilt
  path uses the whole sheet, so the divergence is always one-directional --
  works unbuilt, missing once built -- and what the build can do about it is
  say what it dropped rather than guess which drop was wrong.

  Four guards have been deleted here for failing a sabotage, and they are
  recorded because every one of them read as load-bearing.
  A `claimed` set stopped a `+` chain's literals being read a second time as
  closed; sabotaging it failed no test, and it cannot, because a closed reading
  matches by equality while the open reading it duplicates matches a superset --
  redundant rather than wrong. A `resolve()` on the lookup side of the exclusion
  was dead, because the walk starts at a resolved root and `join()` normalizes;
  the one on the _set_ side is real and is pinned. A template with no
  interpolations was asked how many expressions it had, which its single quasi
  already answers. And a `sites` counter in `bundle.ts` decided whether to report
  at all, which the shaker's own result already decides: the sheet is asked for
  only after a call has been found, so a shaker that has a result rewrote at
  least one site.

  The one guard that survived a sabotage without failing a test and was **kept**
  is `reachable()` in `shakeStyles()`, and it is kept because it is a fast path
  rather than a claim: without it the walk runs and finds nothing, which is the
  same answer, and the case it skips is the common one for this filter -- a
  module importing `Cascade` or `declare` from the same place. It says so.

- **The walk's loop guard is asserted as a count, because it always was one.** The
  `entered` set of real paths is what stops a symlink pointing back up the tree
  being followed forever, and what it is for is **cost** rather than termination:
  the operating system ends an infinite walk anyway, since a path through more
  than MAXSYMLINKS links fails `readdir` with ELOOP and the walk treats that as an
  unreadable directory -- so without the set the recursion stops after about
  thirty levels having read every directory and every file about thirty times
  over. `should walk a symlink loop once rather than once per level` asserted that
  by **timing** the same tree with and without the link and requiring the ratio
  under four, and the test's own name is the reason that was the wrong shape: read
  once rather than once per level is a number, not a duration.

  It flaked, and the numbers say why the obvious hardening was already in place
  and still not enough. Correct behaviour gives ratios of 0.69, 0.93, 0.98, 1.04
  and 1.27 over five full-suite runs -- the loop genuinely costs nothing -- while
  each side's own absolute moves by a factor of 1.8 between runs, 3.2ms to 5.7ms
  on twenty files. One run reported **5.41** and failed a build over a walk with
  nothing wrong with it. The test took the **fastest** of three runs per side,
  which is the right statistic and only helps where contention is intermittent
  _within_ the sampling window: the two sides were timed in separate windows, so a
  sustained stall over one inflates all three of its samples and the minimum with
  them. That is the batched-against-interleaved failure this file already records
  for the style-shaking measurement, met in a suite that runs eighteen workers at
  once. Interleaving would have narrowed it and left a timing test behind.

  `shake-walk.test.ts` counts instead, and `node:fs` is mocked there the way
  `bundle-close.test.ts` mocks `rolldown` and for its reason: the walk is inside
  `scanClassEvidence()`, nothing outside can see what it read, and the alternative
  is a counter on production code whose only reader would be that file. The real
  `readdirSync` and `readFileSync` run and the wrapper only records, filtered to
  the tree so that the rest of the process's reads are none of the count's
  business. What is asserted is exact: two directories and twenty files, no path
  twice, and the same paths whether or not the loop is there -- a loop costs one
  `realpath` and changes no count at all. Removing the `entered` check fails three
  of the four, and the fourth is the tree with no loop in it, which is right.
  A file of its own, because `vi.mock` is hoisted and module-wide.

  It also cost a Windows round trip, which Conventions now records as a fourth
  instance of its own rule: one assertion matched a path with a regex ending in a
  forward slash, so it found nothing against the `src\one` that `join()` builds
  there. The counts and the differential were unaffected, because those compare
  paths against other paths built the same way rather than spelling one.

  Two things about the fourth test are worth knowing, because the first version of
  it asserted the wrong one. The walk records the path it **walked** rather than
  the real path it resolved to -- `join()` builds each path from the link it came
  through -- so a tree reaching a directory through two links reads it once and the
  target's own spelling appears nowhere in what was read; an assertion on
  `startsWith(target)` therefore found nothing and looked like a missing read. And
  which of two links to one directory wins is `readdir` order, so what is asserted
  is that exactly one of them was entered rather than which.

- **The shaken sheet is regenerated, not printed.** `generateUtilities({ only })`
  filters the set the generator produced and prints it the way it always did, so
  a surviving rule's text is byte for byte the text it has in `UTILITY_CSS` and a
  shaken sheet is a **subset** rather than a second sheet that happens to agree
  -- asserted line for line. The alternative was a printer over a parsed
  `Stylesheet`, which is a second spelling of the grammar and the thing this file
  records as how two halves of one library come to disagree. A name nothing
  generates is ignored rather than refused, because a safelist is written by hand
  against a vocabulary that moves between releases.

- **The rewrite is what `utilitySheet()` already is: a hoisted function over a
  `var`, memoized.** `utilitySheet()` memoizes, so a rewrite that parsed per
  call site would be slower than what it replaced -- and it is reached whenever
  it is called, which a `const` is not. A `const` was the first shape and is
  wrong in two ways: it parses the sheet at module evaluation whether or not the
  call is ever reached, and it sits in a temporal dead zone, so a module reached
  through an import cycle before its own body has run throws a `ReferenceError`
  where `utilitySheet()` answered. `var` and a function declaration hoist, so
  neither can. What it is not is the same _object_ across modules the way the
  memo is, which nothing can observe: a `Stylesheet` is frozen and a `Cascade`
  only reads it.

  The head it prepends is an `import`, and that can only ever reach a module
  that already has one: the matcher reads oxc's record of the module's **static
  imports**, which a CommonJS file cannot have -- a `.cjs` calling
  `require('@ttylabs/sigil/style')` passes the filter, finds no binding and is
  declined. A `'use strict'` that stops being the first statement is no loss
  either, since a module is strict anyway. The prefix contract is
  `compileTemplates()`'s, with `$css` in place of `$ui` -- two passes may run
  over one module and two passes choosing one prefix is two sets of names that
  collide. `test/fixtures/styled/src/commands/tpl.ts` is a module both of them
  rewrite, and what it pins is that the two survive each other: what it renders,
  and its entry in the source map with its **original** text in
  `sourcesContent`.

- **An import is a binding, not a spelling, and there is now one implementation
  of that.** `bindings.ts` holds it, because `findTemplates()` asking whether a
  tag is the `ui` from `@ttylabs/sigil/template` and this pass asking whether a
  call is the `utilitySheet` from `@ttylabs/sigil/style` are the same question --
  the alias, the namespace member, the parentheses, the type-only import and the
  name the module binds again all decided once. Same rule `readRoutes()` already
  records for the two route walks. The list of shapes that stay unreachable is
  the same list, and it is under "Every shape the matcher misses is silent".

- **What the build says about a dependency the app declares** is the other item
  SIG-73 left and SIG-115 carried, and it is the same honesty argument: the
  zero-dependency promise is about what _sigil_ adds, an app that imports
  something is bundling it, and a build that silently inlines two megabytes of
  somebody else's library has told the author nothing. So every package whose
  code went into the bundle is reported with its size, `@ttylabs/sigil` included
  -- what the runtime costs is exactly as worth knowing as what a dependency
  costs. It found something on the first run: `magic-string` is **46.3 kB** of
  the toolchain's own bundle -- inlined, which is why it is a devDependency (see
  "...and it is a `devDependency`" above).

  A module is the app's **own** when it is inside the app root _and_ under no
  `node_modules`, and a dependency's otherwise. Both halves are load-bearing and
  each alone is wrong in the case the other covers, which is what a review round
  found: an _installed_ dependency lives at `<app>/node_modules/left-pad`, inside
  the root, so "outside the root" alone reports a normally installed app as
  having inlined nothing; a _linked_ one resolves to a real directory with no
  `node_modules` in its path, so "contains `node_modules`" alone reports a bundle
  that inlined the whole runtime as having inlined nothing -- which is every app
  in this repository and exactly what a test written here would have been blind
  to. The owning package is read from the nearest `package.json` above the
  module, which is how node itself decides, cached per directory and caching the
  misses too.

  The bytes are `renderedLength`, which is **after tree shaking and before
  minification** -- measured, not assumed: the sum is identical with `minify` on
  and off. So they do not add up to the chunk sizes printed beside them and are
  not meant to, minification being an output stage that runs after the modules
  are rendered; apportioning a per-module share of it would be inventing
  precision. The column is called `Code` rather than `Size` for that reason. What
  the number is good for is the question anybody asks here -- is something
  enormous in this bundle, and what -- which needs the magnitudes right rather
  than the total.

- **Whether route files co-locate their templates and stylesheets is still
  open, and now for a reason rather than for want of the compile steps.** SIG-74
  could not answer it without them; they exist, and the answer they suggest is
  that there is nothing to co-locate. A template lives in the module that renders
  it, which is already co-located as far as anything can be, and a stylesheet is
  not a file type this build reads at all -- an app's CSS is a string in its own
  source, and the only sheets the build knows about are the two the runtime
  generates. A `panel.css` beside `panel.ts` would mean inventing a file type, a
  resolution rule and an origin for it, which is a feature rather than a
  co-location convention. Revisit it when an app has a sheet big enough to want
  its own file.

- **The bundle's three literal patterns are `escapeRegExp()`'s (SIG-358).** An
  `external` package name, `TAG_MODULE` and `STYLE_MODULE` each became a
  pattern through the same inline `replaceAll()`, and the pager had a fourth.
  The one helper is in `@ttylabs/sigil`, published from
  `@ttylabs/sigil/reference` beside `byCodeUnit()`, which is where the toolchain
  already reached for the runtime's string helpers; `RegExp.escape()` is not at
  the Node 22.19 floor. The debug logger's escape is the one left alone on
  purpose: it skips `*`, which is a `DEBUG` wildcard.

- **A schema the entry imports is read where it is written, by one function
  every reader asks (SIG-566).** `schemaModule()` in `src/build/schema-module.ts`
  says which file holds the schema, and `readAppCommands()`, `readAppCatalogs()`,
  `readSchemaUpdateCheck()`, `schemaWantsUpdateCheck()`, `checkSchemaUpdateCheck()`
  and `schemaSettingsKeys()` open that file instead of the entry. Before it each
  opened the entry, so an app with `export { default } from './schema.js'` was an
  app with no schema, and **what that meant differed by reader, which is the
  measurement the ticket asked for**: the update-check readers stayed **silent**
  (`readSchemaUpdateCheck` `undefined`, `checkSchemaUpdateCheck` no diagnostics, so
  a binary that asked and declared nothing was never refused and a hand-written
  checker `check()` refuses was never reported); the command tree gave a loud
  **error**, `no "commands" found in this module`, with the app's `--commands`
  escape the only way to build it; the catalogs read `declared: false` and checked
  nothing, **silently**; and the settings warning fell back to its **general**
  sentence. Nothing fell back to a wrong answer, and nothing said it was looking at
  the wrong file.

  **What it follows is what the generated entry reads, so the answer is the
  schema the built app has.** `generateBin()` spreads `import * as app` of the
  entry and takes `default ?? schema`, so those two exports are asked, in that
  order: an `export default name` or `export { x as default }` whose name is an
  import, an `export { default } from './schema.js'`, and the same for `schema`.
  A re-export in the file reached is followed in turn, so a barrel costs nothing,
  and a `.js` specifier answers to the `.ts` beside it as it does everywhere
  (`resolveSpecifier()`). An entry with **neither** export is an app that starts
  itself, and the object its `main()` call is given is the schema: `main({ schema })`,
  `main({ schema: x })` and, as the ticket wrote it, a bare `main(x)` where the name
  is an import. The export is asked first because it is what a build bakes in,
  and an entry with both is read as a built app would read it.

  **Anything not readable for certain is the entry, which is what every reader did
  before.** A package import, a specifier nothing answers to, a namespace import,
  a file that is not a script or does not parse, a re-export cycle, an
  `export *` that may supply the name, a call or a spread in place of the schema, a
  local binding, and a `main()` whose schemas are in two files or one in a file and
  one written in the call. A schema written in the entry is the entry. The
  direction is the one this file records everywhere: a missed schema is a check
  that does not run and a wrong one is a check run over the wrong file. It
  decides which **file** a reader opens and nothing else, so the readers' own
  heuristics (the outermost literal with the key) are unchanged, and `generateBin()`
  still imports the entry, which is why the bundle and the generated entry are the
  same bytes as before for every app that built.

  Positions and paths are the schema's file's: a diagnostic names it with its own
  line and column, `commands: './commands'` and the `baseDir` warning resolve against
  its directory, and a `locales` loader's specifier does too -- which is what the
  runtime does for a schema that sets `baseDir: import.meta.dirname`. The import
  resolution is `bindings.ts`'s (`importedAs()` is the inverse of `importBindings()`,
  with the same giving up on a name the module binds again) and `resolveSpecifier()`,
  so there is no second resolver.

  **It follows only a module that does nothing but forward, because an app that
  builds today can add to its schema in the entry.** `Object.assign(schema, {
  commands })` after an import, or `base.commands = ...` before
  `export { base as schema }`, writes part of the schema in the entry, and the file
  it imported is then not all of it -- round 1 of this ticket reproduced both as
  apps that built and ran on the base branch and were refused by the first version
  of this. So the entry, and every module a re-export passes through, may hold
  imports, re-exports, `export default name` and type declarations only (the entry
  may also hold the `main()` call a `main()` follow is about), and one that holds
  anything else is where the walk stops and answers the entry. **And every module
  those statements load has to be one being followed**, because an import runs its
  module whatever it binds: `import './patch.js'`, `export { ready } from
  './setup.js'` and `import { type T } from './patch.ts'` each run a file that may
  change the schema, which round 2 reproduced for the re-export. A type-only
  import or re-export is erased and the runtime cannot know the schema, so those
  pass. A `main()` call counts only with one argument, one `schema` key and no
  spread, since `main()` reads the last key and evaluates every argument. That is also what
  makes the settings warning's "a built app uses ..." sentence safe: nothing on the
  way can have assigned to `settings` after the literal.

  **A TypeScript wrapper around the name forwards it (SIG-569).** `export default
  schema satisfies Schema`, `schema as Schema` and `<Schema>schema` erase to
  `export default schema`, and the walk stopped at them: oxc gives such an export no
  local name, so the module was read as writing its own schema, and every reader
  answered a file with no schema literal in it. `defaultName()` reads the name off
  the statement through `unwrapShallow()` -- `literals.ts`'s unwrapper, which gained
  `TSTypeAssertion` for this (`shake.ts`'s `bare()` had its own list and
  lacked it, which SIG-574 fixed by deleting `bare()`), so `main(<Schema>schema)` is followed too and every
  other reader of it sees through `<T>{ ... }` as it already did `as`. A wrapper
  around anything that is not a bare name (a spread, a call, a member) is not a
  forward and still stops the walk, as the unwrapped one does, and the
  forwards-only rule is unchanged: a module that also does something to the schema
  is the entry whether or not its `export default` is wrapped.

  **An entry that reaches its schema only through `main()` is checked like any
  other app, and is an `inspect()` error** -- under `--commands` and for a schema
  written in the call as well, which SIG-567 added (below). A built app imports the
  entry for an export, so it would build and then stop at start with
  `This app's entry exports no schema`. That app was refused before, with
  `no "commands" found`, so the verdict is the same and the message is the true
  one. The schema module is also in `buildReads()`, so a clean never removes it.

  **The `ui` templates in the schema file are checked (SIG-568).** `checkTemplates()`
  read the entry and the command modules, so a template that cannot be compiled in
  an imported schema file passed `sigil check` -- measured: exit 0, `no problems
  found` -- and was found only by `build`'s bundler transform, which compiles every
  module it bundles, as the same located line and `1 error in <app>`, exit 1. It
  asks `schemaModule(app.entry)` for the file rather than finding it again, and the
  files are a `Set`, so a schema file that is also the entry or a command module
  (a `load` of itself) is compiled once. The rest of the app's modules are still
  the bundler's, for the reason under "A template that cannot be compiled is a
  diagnostic".

  **Not followed, and recorded rather than guessed:** the `dev.*` runner's own
  `main()` (that call is what `main-settings` warns about and not where a schema
  is), and any other file the entry imports.

- **An entry that exports no schema is refused by `build` and `package` however it
  reaches `main()`, `--commands` does not excuse it, and `check` says it as a
  warning (SIG-567).** The generated entry takes `default ?? schema` from the
  entry's namespace, so the question is whether the entry exports one of those two
  names and has nothing to do with where `main()` finds its schema. SIG-566 asked
  it only of an entry whose `main()` is given an imported schema and only without
  `--commands`, so two forms built and then died at start, `--help` included, with
  the same message: a schema written in the call,
  `main({ schema: { commands: './commands' } })`, and anything under `--commands`.
  `exportsNoSchema()` in `src/build/schema-module.ts` asks it of the same two names
  with the same reader `findSchema()` uses (`exportedFrom()`), so what counts as an
  export is one rule. Measured: building the `unbaked` fixture, whose entry was
  exactly this, wrote an app whose every run, `--help` too, printed `This app's
  entry exports no schema` and exited 1.

  **Why `--commands` stops being an exemption: it says where the commands are, and
  the export is about where the schema is.** The SIG-566 reason was that
  `check --commands` passed for those apps before. It did, and what it passed is
  an app a build produces and a start refuses; "it passed before" is the verdict
  being wrong rather than a reason to keep it. So no flag moves it.

  **Why `check` warns and does not fail, which is the one place the three differ.**
  `build` and `package` produce an app, and an app with no schema export cannot
  start, so there is nothing to be lenient about: an error. `check` is "check an app
  without building it", and an app that is only ever run from source by its own
  `main()` call is one it is asked about -- `test/fixtures/ts-app` is that app, and
  `typescript.test.ts` runs it -- so failing it would turn a check of an app that
  runs correctly into a failure over a build it will never make. A warning says what
  a build would say, leaves the exit code to what else is wrong, and is the severity
  the readers use for a thing that is wrong only for some caller. `inspect()` takes
  `checkOnly` for it, and the default is the strict answer, so a caller that forgets
  the option refuses rather than waves through. The alternative, error everywhere,
  was the simpler one and is the one to move to if source-run apps turn out not to
  want `check`.

  **Only when it is certain.** A module with no ES module syntax is CommonJS, whose
  `module.exports` is the namespace's `default`, and so is one that has an `import`
  and also names `module` or `exports` -- the bundler still treats it as CommonJS,
  and round 1 found `import { sep } from 'node:path'; module.exports = { ... }`
  building and running on main -- and `export =` is the same in TypeScript; a module that cannot be read or does not parse and an `export *` that
  may supply `schema` are ones this cannot see into. Each of them is not refused,
  the direction this file records everywhere. Covered by `an entry that exports no
  schema, however it reaches main()` in `test/build/schema-module.test.ts`.

- **A placeholder's `passthrough` is baked, and a module's is not lifted
  (SIG-1003).** `PLACEHOLDER_KEYS` is eight keys now, and `passthrough` is the one
  that is neither description nor routing: the parser asks the **loaded** command
  whether it claims argv (SIG-991), and `loadCommand()` fills a module's
  `passthrough` in from the placeholder only where the module left it `undefined`.
  So `tool: { path: './tool.js', passthrough: true }` claimed argv from source and,
  built, parsed `tool --verbose` as the host's own option -- the key was in no
  list, so `warnUnbaked()` reported it as one more property a built app does not carry
  (SIG-320) -- a warning about a key that is a claim on argv rather than a feature
  the app could do without. It is read by
  `placeholderPassthrough()` as `default` is, through `readSpelled()`: the last
  spelling, a computed value or a spelling a later spread may replace bakes nothing
  and warns, and a literal that is not a boolean **fails the build** in the
  runtime's own words (`passthroughTypeMessage()`, now one definition shared with
  `initCommand()`), since the app would throw at every start. It is read for an
  inline placeholder only and not through `placeholderRouting()`, which a package a
  schema key points at also goes through: that module is bundled and says its own.
  What is **not** done is lifting a module's own `passthrough` the way `desc` and
  `hidden` are, because nothing before the load reads it -- the completion walk and
  help both load the module first, so the module's declaration reaches them as it
  reaches the parse. The build does not refuse `passthrough` beside `options`,
  `args` or `commands` on a placeholder: the runtime does, from source, and a built
  app is told that those are not carried (SIG-320) while the claim is. A spread that
  may carry the key now adds a third warning beside `alias` and `default`, for the
  same reason: a mixin that claims argv is the case where silence is wrong. Covered
  by `baked the passthrough a placeholder declared` in `test/build/discover.test.ts`,
  the emitter case in `test/build/tree.test.ts`, and `a placeholder's passthrough was
  dropped` in `test/build-command.test.ts`, which builds and runs
  `fixtures/discover/placeholder-passthrough` beside the source.

  **The "computed" warnings say only what is certain (SIG-1032).** They were written as
  "the built app will parse everything after its name as the host's own arguments", which is
  false where the command's own module declares `passthrough`: the module is bundled and its
  value applies after the load, so the build not reading the placeholder's is no claim about
  the app. It says "if the command's own module does not declare it" now, in the one
  `consequence` that the computed, replaced and spread-carried messages share (measured on a
  built app both ways). The wording was the same for an inline command, which has no module,
  where the condition is vacuously true -- harmless and odd to read, so SIG-1054 split it:
  a command that **certainly** has no module (no `path` or `load` declared, and no spread or
  computed key that may carry one -- `hasNoModule()`) is told "the built app will parse
  everything after its name as the host's own arguments" and "the built app will not run it
  when argv names no command", with nothing about a module. A command a spread may give a
  `path` keeps the module wording, since it may have one. `default` is worded to match and is **not**
  conditional, because the ticket's premise did not hold for it: a module whose own export
  says `default: true` is not dispatched when argv names no command, since a command's
  `default` is read when the placeholder is registered, before any load (pinned by
  `should ignore a default declared inside a module that is only a path` in
  `test/parser/default-command.test.ts`). So its message says the default is read from the
  placeholder before the module loads, and does not claim that a module's can never route:
  review found one case where it does. With `topicSeparator: ':'`, `app d:bogus` loads `d`
  during the topic walk, `replace()` re-reads the module's `default`, and the claim outlives
  the refused walk, so `d` is dispatched -- a leak in the runtime, left alone here and a
  follow-up. A package a schema key points at is the other exception: its entry is imported when
  it is registered, so its `default` does route -- which is why that case is refused by
  `refusal` rather than given this warning, and the text of that refusal is untouched. Pinned by
  the strings in `baked the passthrough a placeholder declared` and the `default` warning cases
  in `test/build/discover.test.ts`.

- **The code a build writes is a protocol with the app's runtime, and the toolchain
  declares the range it speaks it over (SIG-1114).** What `sigil build` writes imports
  names out of the app's own installed `@ttylabs/sigil`, and that list is the protocol,
  read off the emitters rather than from the ticket's (which said eight template helpers and
  was one wrong): from `@ttylabs/sigil/template`, `rootElement`, `applyProp`, `applyRef`,
  `applyText`, `appendValue`, `rawElement` and `runComponent` -- seven, since the emitter in
  `src/template/emit.ts` writes `applyProp` per prop through its own private `#applyProps`,
  and the runtime's `applyProps` is not exported (SIG-1225); `box` and `text` from
  `@ttylabs/sigil/element`; from the root, `main`, `errorHandler` and `CLIError`; from
  `@ttylabs/sigil/i18n`, `loadMountedCatalog` and the `__` tag (`src/build/generate.ts`);
  and two baked keys, `Symbol.for('@ttylabs/sigil.builtCrashes')` and
  `Symbol.for('@ttylabs/sigil.bundledExtension')`. **A change to the signature or meaning of
  any of those is semver-major for both packages.** Everything the generators and emitters
  write is on that list, so a new import in either is a new entry on it. The toolchain's manifest says so with a
  `peerDependencies` range on `@ttylabs/sigil` (`workspace:^`, which publishes as
  `^<version>` -- the shape SIG-1104 gave the opt-in packages), and `inspect()` asks it
  of the app's copy before it reads anything: `checkRuntime()` in
  `src/build/runtime-range.ts`, so `check`, `build` and `package` refuse the same way.
  Out of range, and no runtime installed at all, are each a `CLIError` naming both versions and
  the install command, exit 1. The type check would otherwise report the missing helpers
  one at a time, as errors in code the author never wrote.

  **It keeps its own exact dependency on the runtime as well, and what that buys depends on
  the package manager -- measured on both (SIG-1120).** The toolchain runs a runtime of its
  own -- every command is written in sigil -- while the peer says what the _app's_ must be, so
  the two declarations answer different questions. It is the one published package that has
  both. Measured with the real packed tarballs of both packages served from a local registry
  for the `@ttylabs` scope (npm 11.21, pnpm 12.23, node 26.14), the app on a runtime of
  `0.0.2` and the toolchain at `0.0.1`, whose exact dependency is `0.0.1` and peer
  `^0.0.1`:

  - **npm** installs a copy of the toolchain's own, `node_modules/@ttylabs/cli/node_modules/
    @ttylabs/sigil` at `0.0.1`, so the toolchain runs on the runtime it was written against
    and `sigil check` prints the refusal. It says nothing at install.
  - **pnpm** gives a package that lists a name as both a dependency and a peer the **app's**
    copy: the virtual store holds `@ttylabs+cli@0.0.1_@ttylabs+sigil@0.0.2`, the exact
    `0.0.1` is not installed at all, and the toolchain runs on the app's runtime. Install
    prints `Issues with peer dependencies found` and `pnpm peers check` names it. A runtime
    that still loads is refused as under npm; one that has dropped what the toolchain imports
    when it starts -- measured with the `./error-handler` export removed from a copy -- fails
    first with Node's `ERR_PACKAGE_PATH_NOT_EXPORTED`, whose path names the runtime and its
    version, before any refusal can be printed.

  **Decided: keep both declarations, and put a launcher in front of the toolchain for that last
  case (SIG-1120, then SIG-1152, Chris, 2026-12-16).** The dependency is what makes the refusal
  print under npm, and dropping it would give npm the failure pnpm has. SIG-1120 added no
  mechanism for the rest: `dist/sigil.mjs` is the entry `sigil build` generates, it imports
  `@ttylabs/sigil` at the top, and a hand-written bin over a renamed build output looked like
  more than a runtime that had dropped an export in a release that is not the toolchain's own,
  while the two packages ship in lockstep. That was reversed, and the reason is the one thing
  the measurement above could not rule out: **a peer dependency cannot be relied on to be in
  range**, because pnpm links the app's own copy whatever it is, and nothing stops an app
  depending on both packages at different versions either. Not measured then: a registry
  install of the published versions, because the only versions on npm are the `0.0.1`
  placeholders (the `0.0.2` here is the `0.0.1` tarball re-versioned, and the incompatible one
  the same with an export removed), and Yarn and Bun.

  **A launcher in front of the toolchain: the `sigil` bin asks the range of the runtime it is
  about to import, and imports nothing from the runtime until it has (SIG-1152).** `bin` is
  still `./dist/sigil.mjs`, and that file is now `src/launcher.ts`, bundled. What `sigil build`
  generates is moved to `dist/toolchain.mjs` by `scripts/build-launcher.mjs`, which runs after
  it in the package's `build` script -- a plain script, because `sigil build` writes one
  executable, empties its output directory and treats `@ttylabs/sigil` as external, which is
  the one thing the launcher must not. The launcher resolves `@ttylabs/sigil` the way the
  toolchain's own `import` will (`import.meta.resolve()`, not `require.resolve()`, which also
  reads `NODE_PATH`), reads the version off the nearest manifest above the file it found, and
  asks `refuseRuntime()` -- the judgement `checkRuntime()` makes, over a version that is asked
  for rather than read off an app -- so the refusal is **the same words and the same install
  line**, and the two cannot come to disagree. Only then does it `import('./toolchain.mjs')`.

  What it may import is the point of it, and it is held three ways. The build bundles
  `runtime-range.ts`, the semver reader (`@ttylabs/sigil/extensions/install`) and the error
  handler **from the copy of the runtime the toolchain was built against**, so the launcher
  holds its own and loads nothing of the app's; it fails the build when the bundle imports
  anything that is not a Node builtin (an unresolved import is only a warning to the bundler,
  which leaves it external, so the check reads `chunk.imports`); and `should import nothing but
  node builtins` reads the written file. To make that possible `runtimeVersion()`,
  `ancestorsOf()` and `RUNTIME` moved to `src/build/runtime.ts`, which imports no parser:
  `discover.ts` and `bundled-extensions.ts` do, and a bundle that included `oxc-parser`'s
  bindings would load a native binary before the check it exists to make. `discover.ts`
  re-exports `RUNTIME`, so its readers are unchanged. Unminified, **44 kB** as of this change
  -- the error handler and the semver reader are most of it -- and it is written without a
  minifier so the raw-control-character rule in the root file has nothing to fold.

  **What it cannot judge it does not refuse.** A runtime it cannot resolve, or whose version it
  cannot read, is left to the toolchain's own `import`, which says what is wrong with it; a
  range that is not one (`workspace:^` in a checkout) says nothing, as in `checkRuntime()`. The
  directory the package manager is read from is `process.cwd()`: no command has been read yet,
  and `sigil build ./other` names an app only after the toolchain has loaded -- so a workspace
  root run against a member is told the root's manager, which is the member's, and a directory
  outside the app (`sigil build ../app`) is told `npm`, whatever the app uses. **`--version` and
  `--help` are refused too**, which they were not before: under pnpm with an out-of-range
  runtime the toolchain could not print either, and the refusal names both versions. Built apps
  get no launcher, because `sigil build` has already judged the range, and `pnpm --filter
  @ttylabs/cli dev` (`node src/sigil.ts`) goes straight to the toolchain, where `inspect()`
  makes the same check for an app.

  **Measured on pnpm and npm, with the real packed tarballs, before and after.** The recipe is
  SIG-1120's: a registry for the `@ttylabs` scope that serves the packed `@ttylabs/cli` and
  `@ttylabs/sigil` (everything else from npm), pnpm 12.29.0, npm 11.21.3, node 26.14.0, an app
  that depends on `@ttylabs/sigil` `0.0.2` and `@ttylabs/cli` `0.0.1`, whose peer is `^0.0.1`.
  The `0.0.2` is the `0.0.1` tarball re-versioned, and the "missing" one has `./error-handler`
  taken out of its `exports`. "Before" is the same toolchain tarball with `dist/toolchain.mjs`
  copied over `dist/sigil.mjs`, which is the bin as it was.

  |              | runtime `0.0.2` that loads                                     | runtime `0.0.2` without `./error-handler`                                                                            |
  | ------------ | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | pnpm, before | `sigil --version` is `0.0.1`; `sigil check` prints the refusal | **`ERR_PACKAGE_PATH_NOT_EXPORTED`** from both, path naming the runtime's `0.0.2`                                     |
  | pnpm, after  | both print the refusal, exit 1                                 | both print the refusal, exit 1                                                                                       |
  | npm, after   |                                                                | `sigil --version` is `0.0.1`; `sigil check` prints the refusal (the toolchain's own nested `0.0.1` is what it loads) |

  The "after" refusal under pnpm is `Install a matching runtime: pnpm add '@ttylabs/sigil@^0.0.1'`.
  Not measured: Yarn and Bun, and a registry install of the published versions.

  Covered by `test/launcher.test.ts`, which lays a copy of the built toolchain out the way pnpm
  does -- the toolchain and the runtime side by side in one `node_modules` -- with a runtime that
  exports its root and nothing else: the toolchain run directly fails with
  `ERR_PACKAGE_PATH_NOT_EXPORTED` (the control, so the layout cannot stop reproducing it
  unnoticed), the bin prints the refusal naming `pnpm add`, a runtime in range and a `workspace:^` range load the toolchain, and a
  runtime with no version is left to the import. Sabotaged by taking the `refuseRuntime()` call out
  of `launcher.ts` and rebuilding: the two refusal tests fail and the others pass.
  `runtime-range.test.ts` spawns `dist/toolchain.mjs` and not the bin, because the launcher
  would refuse in that layout first and the tests there are about the toolchain's own check.

  **Which copy and which range are each read once, from the same place the rest of the
  build already looks.** The app's is `runtimeVersion()` in `runtime.ts` (SIG-1152; it was in `bundled-extensions.ts`) -- the
  nearest `node_modules` above the app's **real** path, which is where the bundler finds it
  (a symlinked root is resolved first, or a hoisted runtime is not above it), and not
  `require.resolve()`, which also reads `NODE_PATH` -- and the judgement is `satisfies()`
  from `@ttylabs/sigil/extensions/install`, the semver reader a host already holds an
  extension's range against; this adds no second one. The toolchain's range is read from its
  own manifest by walking up to the package named `@ttylabs/cli`, because the built
  toolchain runs from `dist/chunks/` and the source from `src/build/`, and a fixed `../`
  is right for one of them.

  **What it cannot judge it does not refuse, and that is what keeps this repository
  building.** A range `isRange()` does not read is no range: a checkout's manifest holds
  `workspace:^`, which only a package manager turns into `^<version>` when it packs, so the
  examples, the demos and every fixture build against a toolchain with nothing to hold them
  to -- measured by building all of them. An empty range says nothing either. A
  **pre-release** is judged, by npm's rule, which is the semver reader's: the toolchain at
  `1.0.0-rc.2` packs `^1.0.0-rc.2`, and the runtime at that candidate is in range while the one
  before it, and the final release, are not. A pair published together agrees, and a pair
  that does not is the thing being refused. Caret on a `0.0.x` is one exact version, which
  is the same lockstep and is what these packages are while they are on that line.

  Covered by `test/runtime-range.test.ts`: the three cases the ticket names against
  fabricated apps, the walk from `src/build` and from `dist/chunks`, and `check` and `build`
  run from a **copy of the built toolchain** whose manifest says a range -- the one path that
  reads the real chunks. The peer is held to the other packages' by `should declare the
  runtime as a peer in every package that is built against it` in `test/cli.test.ts`.

  **The install line is the app's package manager's, read off the app (SIG-1120).** It said
  `npm install` whatever the app used, which for a pnpm app writes a `package-lock.json`
  beside the `pnpm-lock.yaml`. `packageManagerOf()` in `src/build/package-manager.ts` reads
  directory by directory from the app's real path upward, because a workspace keeps its
  lockfile at the root: the first directory with an answer wins, and within one directory the
  order is `devEngines.packageManager`, then `packageManager`, then a lockfile, then a
  `pnpm-workspace.yaml`; nothing found is `npm`. The walk is bounded (SIG-1150, below). The vocabulary is its own and not the scaffold's `MANAGERS`, which is what `new` _offers_. The ticket asked for the function `sigil new`
  detects with, and there is none: `new` asks which managers are **installed** and offers a
  choice, which says nothing about an app that already exists, and `npm_config_user_agent` is
  the manager that invoked the toolchain, which is nothing when it is run directly -- the
  reason `new` stopped reading it. So this is the one definition of reading an app, over the
  walk `runtimeVersion()` already makes (`ancestorsOf()`, so the runtime, the manager and the
  Plug'n'Play file are found from the same directories). It is asked only when something is
  refused. The verb is the manager's own: `npm install` and `vlt install`, `add` for the rest.
  What is **not** fixed: the quoting is `word()`'s, which is for bash, zsh and PowerShell by
  design, and `cmd.exe` reads a caret as its escape character -- a Windows `cmd` user pastes
  `^^` and not `^`. Left, since the same caret is what every package manager's documentation
  prints.

  **Yarn Plug'n'Play is not supported, and is refused as that (SIG-1120, Chris, 2026-12-12).**
  An app with no `node_modules` was refused as having **no runtime installed**, which told
  its author to install what Yarn had installed. When the runtime is not found and a
  `.pnp.cjs`, `.pnp.js` or `.pnp.loader.mjs` is beside the app or in a directory above it
  (Yarn writes one per workspace), `checkRuntime()` says so plainly and names
  `nodeLinker: node-modules` in `.yarnrc.yml`. Nobody established whether the toolchain built
  a PnP app before, and it is not the question: the build reads the runtime out of a
  `node_modules`, as the bundler does, and the toolchain does not try to work without one.
  The runtime's own resolver does read PnP (`extensions/AGENTS.md`), by asking `pnpapi` when
  the **running process** is Yarn's, which is a question about how a program is run and not
  about how an app was installed -- so the toolchain uses the files, and shares no code with
  it. No other Yarn-specific mechanism was added; `yarn` appears only as a name in the
  install line, for an app that has `node_modules` and a `yarn.lock`. An app that has a
  `.pnp.cjs` **and** the runtime in a `node_modules` builds as it did, since a stale one is
  common after switching the linker and the refusal is for what cannot be read. A PnP file is
  not taken for the app's when the app's own directories name another manager (a `.pnp.cjs`
  left in a home directory by a stray `yarn`, a pnpm app below it), which would send a pnpm
  author to configure Yarn.

  **Caret on `0.0.x` is exact, and it goes away at 1.0.0 (SIG-1120, recorded only).** `^0.0.1`
  is `>=0.0.1 <0.0.2`, so while the packages are on `0.0.x` every runtime patch release needs a
  toolchain release that names it, and the refusal is the thing that says so. At `1.0.0` the
  range is the usual one. Nothing here widens it: the lockstep is what the protocol above
  needs, and a range wider than it is a promise nobody has tested.

  Covered by `test/runtime-range-followups.test.ts`: each lockfile and the field, the nearest
  directory, a workspace root, a linked app, the line for each manager, and the Plug'n'Play
  cases -- each file name, a root above, and the stale one beside a real runtime.

  **The walk for the package manager stops at a boundary, and the tests plant their own
  (SIG-1150).** SIG-1120 walked to the file system root, as node does for the runtime, and the
  nearest answer won -- so a `pnpm-lock.yaml` or `.pnp.cjs` a stray command left in a home
  directory named the manager of every app below it that had none, and the tests that expect
  `npm` passed only while nothing above the temp directory held a lockfile (on Windows the temp
  directory is under the profile, which is where one is). Three things hold now, and the
  runtime's own walk (`ancestorsOf()`, which `runtimeVersion()` shares) is **not** changed -- it
  goes to the root on purpose, as node and the bundler do:
  - **It stops at the nearest directory with a `.git`** (a directory, or the file a worktree and a
    submodule have), **a `pnpm-workspace.yaml`, or a `package.json` with a `workspaces` field**
    (an array, or Yarn classic's object), **inclusive**: that directory is read, nothing above
    it is. A member package therefore still finds the lockfile of its workspace root, which is
    the reason for walking at all, and an app in a repository never reads past the
    repository. The Plug'n'Play file is looked for over the same directories. **A `.git` with a
    workspace root above it, short of the home directory, is not a boundary**: a submodule or a
    clone checked into a workspace is a member, and stopping at its `.git` cut it off from the
    root lockfile and told it `npm install` inside a pnpm workspace -- the regression SIG-1120
    fixed, back again from review. The walk goes on to the workspace root and stops there. It
    does not read the workspace's member globs, so a clone the workspace does not list is read
    as a member too; and the look for a workspace stops short of the home directory for the
    reason the walk does, so a stray `pnpm-workspace.yaml` there does not reopen the walk.
  - **It never goes above the user's home directory, and never reads it** unless the app is in
    it -- and then it reads that directory and stops, so `/Users/package-lock.json` is not an
    app in `~`'s either. A home directory that is a dotfiles repository or a workspace is read by neither rule,
    since a stray file there is the case being refused. `os.homedir()` is asked on each call, so
    a test moves it by mocking `node:os` -- `HOME` set in a worker thread does not reach it.
  - **Within one directory, `devEngines.packageManager` ranks above `packageManager`, which
    ranks above a lockfile, which ranks above a `pnpm-workspace.yaml`.** The last is what only
    pnpm writes and is all a workspace has before its first install -- which is when the line
    is printed -- so a workspace root, and a member under it, is told `pnpm` and not `npm`. `devEngines` is what npm and pnpm read to refuse a different
    manager, so it is the app's most explicit statement, and a lockfile is what a command left
    behind. It is an object or a list of them: the first entry naming a manager there is a line
    for is the answer, and an entry or a field naming another (`deno`) or malformed is no
    answer and the next kind is asked. Ranking holds only inside one directory: a nearer
    lockfile still beats a `devEngines` at the workspace root, which is what nearest means.

  **On Windows an 8.3 home is the kernel's path (SIG-1178).** One of the two gaps the boundary
  above left. The comparison asks `realpathSync.native` and then folds case. Folding case was
  already the comparison (SIG-1150): `C:\Users\chris` and `C:\Users\Chris` were one directory,
  and a test that only changes case still passes with the native call removed. What
  `realpathSync` leaves unexpanded is an 8.3 short name (`RUNNER~1`, which is how a junction
  stores a target), so `C:\Users\CHRISB~1` was a different directory and the walk went on into
  the profile. The native call is the long name, in the casing on disk. It is asked of the home
  directory once per walk and of each ancestor, since each ancestor is a different path. Where
  it cannot answer, the strings are compared as they are, still folded. It is Windows only. A
  home path that differs from the real one only in case on macOS is still not recognized: that
  volume is case-insensitive by default and the comparison there is exact, and closing it would
  be a second platform's walk rather than the gap this ticket names.

  **The file system root is read only when it declares a project (SIG-1178).** The other gap.
  A lockfile at a root that is not a workspace and holds no `.git` named the manager of every
  app outside home with nothing nearer (`/srv/app` under a bare `/package-lock.json`). The root
  is a project when it is a workspace root (`pnpm-workspace.yaml`, or a `package.json` with
  `workspaces`) or it holds a `.git`: a container whose workdir is `/`, or a Windows `subst`
  drive whose root is the repository, keeps the lockfile the walk was built to find, and a
  submodule under that root still walks up to it. Anything else at the root is not read, so
  the lockfile there is not an answer. The walk asks whether the root is one of those and,
  when it is not, reads no lockfile. The directories between the app and the root are still
  read, because a workspace can sit in any of them (`/srv/pnpm-lock.yaml` is the workspace's)
  and a tighter ceiling would be a guess. The app's own directory is read when the app is the
  root. A root the home boundary already removed is not asked, so home stays unread unless the
  app is in it. `ancestorsOf()`, which the runtime walks, is unchanged and still goes to the
  root. A test cannot write the root, so those layouts are a temp directory served in its
  place, the same kind of seam as the 8.3 home.

  The tests are hermetic by the same rule an author has, not by a seam beside it:
  `test/boundary.ts` plants a `.git` at the top of each app a test builds, and `should not read
  a lockfile above the repository the app is in` plants the
  lockfile above one. Checked with `TMPDIR` pointed under a directory holding a
  `pnpm-lock.yaml`, a `yarn.lock` and a `.pnp.cjs`: the SIG-1120 file failed three tests there
  and these pass. A planted `.git` is no ceiling under a **workspace root**, though, since the
  walk goes past a `.git` with one above it: so `runtime-range-followups.test.ts` also mocks home
  to the temp directory unless a test names another, and nothing at or above `TMPDIR` is read.
  A spawned toolchain cannot mock `node:os`. The refusals in `runtime-range.test.ts` plant a
  workspace root that names no manager (`capped()`, SIG-1179), which stops the walk whatever is
  above. The one spawned app that is in range never walks.

  **The rest of the suite was audited for a lockfile and for a workspace root above the temp
  directory (SIG-1179).** SIG-1150 planted the boundary in the tests it was looking at. The
  walk is reached from a test in exactly two files, and `should list every test that reads a
  package manager from a temp directory` fails when another file under a `test/` directory
  imports `build/package-manager` or `build/runtime-range`. Matching the import is what sees
  a renamed binding (`packageManagerOf as pm`, then `.map(pm)`) and a helper that is not
  itself a `*.test.ts`, which a scan for `name(` missed.
  `runtime-range-followups.test.ts` plants `bounded()` and mocks home to the temp directory,
  and each assertion that names a manager plants that answer in a directory the test owns.
  `runtime-range.test.ts` plants `bounded()` and `capped()` on every app whose refusal walks.
  `capped()` writes `workspaces: []`, a workspace root that names no manager, so a
  `pnpm-workspace.yaml` above the temp directory cannot reopen the walk the way a planted
  `.git` allows. The hoisted runtime reached through a symlink used to discard the bounded
  root `appWith()` had made, so a `yarn.lock` above the temp directory changed `npm install`
  into `yarn add` while the assertion matched only the version. It now plants that lockfile
  under a workspace root, and the repository is `capped()`, so the refusal has to say `npm
  install`. Taking `capped()` off fails that test on `yarn add`, and fails `should refuse
  with npm install when a workspace root sits above the app` on `pnpm add`. A spawned `sigil
  check` or `sigil build` from this checkout does not walk: the toolchain's peer range is
  `workspace:^`, and `checkRuntime` returns before the install line. The only spawned
  toolchain with a real range is `toolchainWith()` in that same file. The app it lets through
  is in range, so the walk never runs; the three it refuses are `capped()`.

  The first pass ran the suite with `TMPDIR` under a `yarn.lock` and a `bun.lock`: 630 files
  passed, 2 skipped; 25897 tests passed, 48 skipped. The review then ran it under a
  `pnpm-workspace.yaml` and a `package.json` with `workspaces`, and six tests failed, four
  of them in-process `checkRuntime()` calls in `runtime-range.test.ts` and two spawned
  `sigil check` / `sigil build` refusals from the same file. With `capped()` on those
  refusals, the same shape -- a `pnpm-workspace.yaml` and `workspaces: ["members/*"]`, a
  root the walk cannot pass and a glob that does not name the temp directory -- passed:
  630 files, 2 skipped; 25902 tests passed, 48 skipped. Nothing was written above `TMPDIR`.
  A glob of `**` is a different question: npm then treats every temp package as a member of
  that root, which is npm's own workspace membership and not this walk.

  Two nested vitest runs read that same workspace root to place their module cache, and with
  one above `TMPDIR` they used to write `node_modules/.vitest-cache` there. The pass or fail
  did not change, and a lockfile alone did not trigger it. They are the guides' `$ npm test`
  steps (`guides.test.ts`, the Testing guide among them) and the scaffolded suites in
  `new-tui.test.ts`. Both spread `NESTED_VITEST_CACHE`, which sets
  `VITEST_FS_MODULE_CACHE_PATH` to `node_modules/.vitest-cache` and vitest resolves inside
  the app. `should keep a nested vitest cache inside the temp app when a workspace root is
  above it` fails when that variable is absent: the cache appears above the temp directory.
  Vitest still asks `searchForWorkspaceRoot` for `server.fs.allow`. That read writes nothing
  and changes no result. A real `npm install` (`new-linters.test.ts`) and a real `bun install`
  (`dependencies.test.ts`) do not treat a `yarn.lock` or a `bun.lock` above the temp directory
  as a workspace. Nothing in the suite runs a real `pnpm install` in a temp directory.
  `installedVersion()` only asks `--version`, and the website's package manager is
  browser storage.

  **`pnpm add` at a workspace root says `-w`, measured (SIG-1150).** Adding a tarball in a
  scratch workspace (`pnpm-workspace.yaml` plus a member package, a scratch store): **pnpm 9.15.9
  exits 1 with `ERR_PNPM_ADDING_TO_ROOT`** and asks for `-w`, while **10.34.10, 11.29.1 and 12.23.0
  add it without** and all four accept `-w`. So `installCommand()` prints `pnpm add -w` for a
  pnpm app whose **own** directory holds a `pnpm-workspace.yaml`, which is right on every
  version and needed on one a Node 22 app can still be using, and not for a member package, where
  `-w` would put the runtime in the root's manifest. The same was measured for the others and
  nothing was added: npm and bun add to a workspace root as they are, and **Yarn classic
  (1.22.22) refuses without `-W`** where Yarn 4 has no such flag, so telling them apart needs the
  version and not only the name -- a Yarn-specific mechanism, which the Plug'n'Play decision
  above declines, so a Yarn classic workspace root is told `yarn add` and meets the one line
  of Yarn's own error.

- **The `Not type-checked` note is for an app with TypeScript and no `tsconfig.json`, and for
  nothing else (SIG-1113).** A JavaScript app with no `tsconfig.json` is what `sigil new --lang
  js` writes and has nothing to type-check, so the note on every `check` and `build` of a
  correct, fresh app read as a problem with it. `typeCheck()` answers `checked: false` with no
  `skipped` there, and `reportDiagnostics()` prints nothing for it. Three limits are chosen
  rather than missed. The note reads `so the app is not type-checked`, since "nothing to type-check" was untrue exactly when it was shown; it is shown for a JS app that `sigil add` has ejected a component into, which is TypeScript with no config and is news. TypeScript is any `.ts`, `.tsx`, `.mts` or `.cts` file under the
  app's root, a declaration file included -- one is TypeScript with nobody checking it, which is
  the news -- found by a walk that skips `node_modules`, `dist` and directories starting with a `.`,
  follows no link, and stops at the first hit. A config **named** with `project` that is not
  there is still reported whatever the app holds, because the caller asked for that file. And
  the two other reasons nothing ran (no `typescript` to check with, a config that is there) are
  untouched. `should skip a JavaScript app without a word` and the two beside it in
  `test/build/typecheck.test.ts` pin it; sabotaged by taking the guard out, which fails the
  JavaScript case and the node_modules one. A `.ts` that is not TypeScript (an MPEG stream) counts; nothing here reads the file.

### Writing the CLI in sigil

- **The toolchain routes its own commands, and that is what the acceptance test
  means.** `src/commands/` is the source of truth: adding a command is adding a
  file, and `index.ts` no longer writes the tree out beside the directory that
  _is_ the tree. What it declares instead is `commands: './commands'` with the
  `baseDir` SIG-75 added, which is the same declaration `sigil new` scaffolds
  and the same one `sigil build` reads -- so the toolchain is now an ordinary
  app as far as its own passes are concerned. `should read this toolchain's own
  schema as a routed directory` in `test/build/discover.test.ts` is that said
  from the other side.
- **Which immediately cost it its own `--help`, and that is the finding rather
  than a snag.** A filesystem route keeps its description inside the module, so
  a routed `sigil --help` listed four bare names -- worse than what it replaced,
  and shipped by a package whose users would never see a description again. The
  static `desc` lift exists precisely because routing makes name-only help the
  common case; the toolchain is built by tsdown rather than by itself, so
  nothing was lifting anything. `scripts/generate-commands.mjs` **was** that
  lift run as a build step, and it walked with `readRoutes()` -- the _runtime's_
  reader -- so the thing that described the walk could not come to disagree with
  the walk. Past tense throughout: the script is gone, and so is the module
  behind it. The three bullets below are where it went, what was left behind
  when it went, and what that left saying the wrong thing.
- **`pnpm build` is the toolchain building the toolchain, and that deleted the
  bridge.** A hand-run `scripts/generate-commands.mjs` used to do the lift and
  write a committed `src/route-info.ts`, because tsdown knows nothing about
  command trees. `sigil build` has always known: it walks the directory, lifts
  `desc` and `hidden` out of each module, and bakes the tree into the entry it
  generates. So the script, the committed file and its drift check all went in
  the change that stopped needing them, and the toolchain stopped filling the
  schema's `routeInfo` -- the shape to reach for when a generator appears beside
  a build is whether the build should have done it. `routeInfo` itself did
  **not** go then, and an earlier wording of this bullet said it had, which was
  the one sentence here capable of causing damage: it was live runtime API, read
  in `init-command.ts` wherever a placeholder was built. It went in SIG-324, on
  purpose rather than as a cleanup -- see the last bullet of these three.
- **Except the lift-and-print module outlived everything around it, and dead
  code carrying instructions is worse than dead code.**
  `packages/cli/src/build/route-info.ts` -- the _generator_, which is a
  different file from the committed `src/route-info.ts` it generated, and the
  one-directory difference between the two names is most of why this survived a
  change that deleted the other -- was 224 lines reachable only through a barrel
  re-export, with `liftRouteInfo()` and `printRouteInfo()` named nowhere else in
  `src`, `test`, `scripts`, `demos` or `website`. What it printed was a header
  telling the reader to run `node scripts/generate-commands.mjs` and pointing at
  a drift check called `the committed route info`. **Both of those were real and
  both had been deleted**, which is a sharper thing than a header that was
  always wrong: `describe('the committed route info')` lived in
  `test/commands.test.ts` and called these two functions, and the commit that
  made `pnpm build` self-hosting took the suite, the script and the committed
  file and left the printer still describing all three. So the lesson is not
  "somebody wrote a fictional instruction", it is that a **correct** comment
  becomes a false one when what it names is deleted around it, and nothing in a
  build catches a string. An uncalled function is a thing somebody deletes; an
  uncalled function telling you to run a script that is no longer there is a
  thing somebody goes looking for the script for. It was also not merely
  uncalled but **superseded**: `tree.ts` walks with the same `readRoutes()`,
  reads the same `desc` and `hidden` through the same `factsOf()`, prefers a
  package's own manifest the same way, and reports through `diagnostic.ts`
  rather than a flat `problems: string[]` -- so it is the same pass with the
  repo's one diagnostic shape and a `load` per command at the end of it.
  rolldown had been shaking it out, so nothing shipped was wrong and nothing
  measurable is reclaimed; what it cost was paid entirely by whoever read it.
- **What replaced `routeInfo` is not `routeInfo`, and that is why three
  sentences about it were wrong.** `sigil build` emits a `commands` literal
  whose entries carry `desc`, `hidden` and a `load` -- `generateBin()` writes
  `commands` and `version` and nothing else -- so the descriptions arrive as
  what the **placeholder declares**, which the runtime already honoured, rather
  than as a cache beside a walk there no longer is. `Schema.routeInfo` is for a
  build that keeps the walk, which this one does not -- and the README saying
  `sigil build` writes it for you, `RouteInfo`'s own doc comment, and the entry
  above under the route rules had all been saying otherwise. Each was false
  before the module was deleted rather than made false by deleting it, which is
  the only reason to correct them here: the deletion is what removes the last
  thing in the tree those sentences could have been pointing at.

  **And then `routeInfo` went, because a file replaced it.** SIG-324. Its one
  writer was the test that pinned it, the runtime does not read it on a baked
  tree, and a routed directory's `commands.json` covers the use it was published
  for -- a build that keeps the walk writes that file instead -- while also saying
  `alias` and `default`, which `RouteInfo` could not. `Schema.routeInfo`,
  `Command.routeInfo`, `InternalCommandBase.routeInfo` and the `RouteInfo` type
  were removed together, with the internal map that carried a subtree down the
  walk: each level reads its own file now. A leftover `routeInfo` on a
  declaration is custom data and is ignored, with no compatibility read and no
  warning; `a commands.json` in `test/parser/routing.test.ts` pins the precedence
  rules `a lifted description` used to, over the file.

- **Stage 2 is the check that the compiler is a fixed point, and it holds.**
  Stage 1 is what stage 0 produces; stage 2 is what _stage 1_ produces, and the
  two are byte-identical. Two runs of one binary agreeing proves only
  determinism -- what two _different_ binaries agreeing proves is that the
  output depends on the source rather than on something about the builder,
  which is the claim "written in itself" actually rests on. It is a test rather
  than a CI step because it costs 336ms, and a check that only runs somewhere
  else is one nobody sees fail until later. Both stages are built _inside_ the
  package, since what `sigil build` emits imports `@ttylabs/sigil`,
  `oxc-parser` and `rolldown` rather than inlining them and node resolves those
  by walking up from the file.
- **It asserts a working fixed point, not only a matching one.** Two identical
  broken binaries satisfy every byte comparison there is, so the stage 2 binary
  is asked for `--help` and then asked to build an app that then runs. A
  self-hosted compiler that cannot compile is a fixed point and nothing else.
- **Testing that guard took two attempts, and the first one is the lesson.**
  Sabotaging the build with a `Date.now()` in the generated entry's _comment_
  changed nothing: the minifier strips comments, so the output was identical
  and the check passed. The guard was not vacuous -- the sabotage was. Injecting
  a value the minifier keeps failed it immediately, naming `sigil.mjs`. The file
  _set_ still matched, because an entry's name is not hashed and only its
  contents moved, which is why the names and the bytes are two assertions.
- **Stage 0 is `node src/sigil.ts`, and it needs no build.** That is what keeps
  a broken build able to build its own fix, and it is why the build script is
  `node src/sigil.ts build` rather than `sigil build`: the bin it would run is
  the thing being produced.
- **From source the commands list by name alone, which is the lift's absence
  rather than a defect.** A filesystem route keeps its description inside its
  module, so an unbuilt tree has nothing to show until something imports one --
  exactly what every unbuilt sigil app does. The built toolchain names and
  describes all four. `should behave the way the source does` compares what each
  one _does_ -- the version, the exit code, the commands offered -- rather than
  the screens byte for byte, because the descriptions are the one thing that
  legitimately differs.
- **The toolchain publishes a bin and nothing else.** `./build`, `./template`
  and `./utilities` are gone, along with every `.d.mts`: it is an app rather than
  a library, `sigil build` emits an executable, and the three subpaths had
  exactly zero real importers anywhere -- every reference in the repo was inside
  a comment. Their declarations were 33 KB of an 85 KB `dist`, `build.d.mts`
  alone 22 KB.
- **`@ttylabs/sigil` is external in that build, and it is the reason the bundle
  is smaller than what tsdown produced.** Inlining the runtime is right for an
  _app_, whose promise is that it ships depending on nothing; the toolchain is a
  devDependency that declares its dependencies and npm installs them. Inlined it
  is 177 KB, external 38 KB, against tsdown's 52 KB of code and 33 KB of types.
- **The build minifies, which needed the control-character escape brought with
  it.** Both tsdown configs minify and `sigil build` did not, so every app it
  built shipped unminified. Turning it on reintroduced the defect
  `packages/sigil`'s own build carries a plugin against: the runtime writes
  `ESC` as `String.fromCharCode()` so a raw control character never sits in
  source, and a minifier folds it straight back. Three of them in one fixture's
  bundle, and three is all it takes -- one opens a hyperlink nothing closes. The
  escape runs over the **written files** rather than in `generateBundle`, which
  is where it started: minification is an output stage that runs after the
  hooks, so the escapes were folded straight back.
- **The build keeps the framework's component names and minifies the app's own
  (SIG-940, SIG-941).** An owner path on a coded diagnostic (SIG-902) is
  `Function.prototype.name`, so a minifier that renames `For` to `gn` writes
  `in <gn> > <$> > effect`, which is what a built app said -- measured, by
  building one. `minify` is `{ mangle: { reserved } }` with
  `COMPONENT_NAMES`, which `@ttylabs/sigil/renderer` publishes and
  `tsdown.config.ts` reads for the package as it ships, so there is one
  definition and `@ttylabs/cli` works out nothing. It is the renderer's subpath
  and not a new one because the owner path is the renderer's, and it is a bare
  array literal so that an app that does not read it does not carry it (an
  `Object.freeze()` call was kept as a statement in every bundle, `hello`
  included, and was removed). It is a written list held
  to `src/` by `test/component-names.test.ts` and not a scan, because a
  published package has no `src/`; a component added without joining it fails
  there and names itself. `keepNames` was refused for the reason
  `packages/sigil` records, and the cost of reserving measured on four examples
  built with `--no-sourcemap`, before and after: `file-manager` 549,223 to
  549,303 B (+0.015%), `dashboard` 524,143 to 524,293 (+0.029%), `editor`
  551,697 to 551,839 (+0.026%), `log-browser` 481,026 to 481,093 (+0.014%), and
  `hello`, which uses no component, identical.

  **A clash with the app's own binding is written back, and that is the half
  `mangle.reserved` could not reach (SIG-957).** A reservation is by name and a
  chunk is one scope, so an app's top-level binding that shares a name with a
  framework component is told apart from it before anything is minified: rolldown
  keeps one and writes the other `Name$1`, and it was the framework's that was
  renamed -- measured, `in <For> > <Vv> > <Show> > effect`, with the app's own
  `Show` reading as itself. `$1` is not on the list, so it was minified.
  `src/build/keep-names.ts` is a `renderChunk` pass, which runs after the bundler
  has decided what to call things and before the minifier has, that finds a
  function declaration spelled `<a framework name>$<n>` and writes
  `Object.defineProperty(Name$1,"name",{value:"Name"})` after it. The minifier
  renames the binding as it likes, because the statement refers to the binding
  and not to its spelling, and `.name` is what the owner path reads.

  Picked over the two the ticket named. **Reserving the `$1` spellings** keeps the
  component, and makes the path read `<Show$1>` -- a name nobody wrote, from a
  list that has to guess how many a bundle will need. **Renaming the app's
  binding** wants every reference found, through a scope analysis nothing in this
  build has, over modules written in TypeScript, JSX and `ui` templates, and it
  changes what an app's own `.name` says. The chunk is the one place where a
  renamed component is a plain declaration with its final spelling, so a walk over
  it finds all of them, and a single scan for `Name$<digits>` dismisses a chunk
  that has none before anything is parsed.

  What is **not** distinguished is whose `Name$1` it is: the app's own
  `function Show` that was the one renamed is written back as `Show` too, which
  is what it is called in its source, and a binding the app spelled `Show$1` itself
  would read as `Show`. Both are accepted for the same reason the reservation
  already shows the app's `Show` as `Show`: it is a name somebody wrote. The
  app's own components that do not share a name are still minified (SIG-941).

  **Where it happens, which is narrower than the first write-up said.**
  `examples/cloud-shell` declares its own `function Pane` and does **not** clash:
  it never uses the framework's `Pane`, so that component is shaken out and
  there is nothing to deconflict -- measured, in the `esm` and the `cjs` form.
  The clash needs both in one chunk. `sigil package --runtime node` is one chunk
  by construction (`codeSplitting: false`), so every app that declares a name and
  uses the framework's is there; an `esm` build gets it when a framework module lands in
  the entry chunk and not a shared one, which is the ordinary shape of a
  single-command app with its own `function Button` (found by review round 1; a
  framework component that raises a coded diagnostic from there was not
  produced, so `.name` is what the `esm` test reads). Both forms are tested.
  `sigil package --runtime bun` is not covered: it re-bundles the `esm` output with
  `bun build --compile`, which deconflicts as `Name2` and runs after this pass --
  in every case built the framework's kept its name, because its chunk comes first,
  but a bun rename of the framework's would not be seen. Measured on ten examples built
  `--no-sourcemap`, before and after, in `esm`: byte-identical on all ten
  (`chat` 504,131, `cloud-shell` 477,636, `dashboard` 524,293, `disk-usage`
  511,820, `editor` 551,839, `file-manager` 549,303, `git-client` 517,790,
  `hello` 405,157, `log-browser` 481,093, `settings` 473,504), and in `cjs` on
  three with no statement written. Where there is a clash it is about 51 B each:
  an app declaring **all thirty-one** names went from 873,423 to 875,066 B
  (+1,643 B, +0.19%).

  `should name the framework's component, whatever the app called its own`,
  `should keep every framework component name when the app declares each of them`
  and `should have had a clash to answer` in `owner-path-build.test.ts` build the
  `owner-path` fixture in the `cjs` form with a module written from
  `COMPONENT_NAMES` that declares every name and reads each, so a component added
  tomorrow is covered. With the pass dropped they fail with
  `in <Uv> > <Vv> > <Show> > effect` and `["For","Loading","Show"]`;
  `keep-names.test.ts` is the pass on its own, and it writes after any function
  declaration spelled that way, so a bare `if (x) function Pane$1(){} else ...` -- which
  no bundler emits -- would be a syntax error.

  **Whether a built app may keep _its own_ component names is decided as not now.**
  A setting is not a few lines here, because the thing it would reserve is not
  there to read: `COMPONENT_NAMES` is a list the framework writes down about
  itself, while an app's components are every capitalized function in every
  module it bundles -- most of them not exported -- so reserving them means
  parsing each module for its declarations, a pass nothing in the build has, or
  `keepNames`, which names every function in the bundle, the framework's own
  included, and cost a median of 9% per entry on `@ttylabs/sigil`. Against that,
  what it would buy is the app's part of a path **in a built app**, and a built
  app prints a crash as one generic line (SIG-602), so the person who reads that
  path is reading it from a source run, from `crashes: "stack"` or from a test,
  where the names are already as written. Nobody has asked, and a setting
  designed by guessing is the one the `which` entry above waited on a caller
  to avoid. The shape is known when one does: `"keepNames"` in `sigil.json`,
  read by `readSigilConfig()` and handed to the bundle as `minify.mangle.keepNames`
  and `minify.compress.keepNames`, with the cost above in its documentation.
  `should minify the app's own component` in `owner-path-build.test.ts` holds
  the current answer, so reversing it is a decision somebody makes.

- **A build config is type-checked with its package, and SIG-940's
  `@ts-expect-error` is now one that is checked (SIG-958).** `tsdown.config.ts`
  was in no tsconfig's `include` in any of the five packages that have one --
  `include` was `./src`, `./test` and `./vitest.config.ts` -- so `pnpm check` never
  read it. A type error in a config was invisible, and so was the directive on its
  one `.ts` import: with nothing compiling the file, it would have gone on
  silently after the error it expects went away. `./tsdown.config.ts` is in
  each package's `tsconfig.json` `include` now, which is the file the
  `type-check` script runs and the one that task's `inputs` already hash
  (`tsconfig*.json` and `tsdown.config.ts` were both there), so an edit to a config
  re-runs the check and no turbo configuration changed. A small tsconfig of its own
  was the other shape and is not needed: the build reads `tsconfig.build.json`,
  whose `include` is `./src` and overrides this one, so the config joins the
  check without joining the build.

  The directive stays, and it is **necessary**: `./src/renderer/component-names.ts`
  has to be spelled with `.ts` because tsdown loads the config with node's own
  import, which does not map `.js` to a `.ts` source, and
  `allowImportingTsExtensions` is deliberately `packages/cli`'s alone. Measured
  both ways: with the directive deleted the check fails on `TS5097`, and a
  `const broken: number = 'a'` appended to each of the five configs failed that
  package's `tsc`. `the build configs` in `test/cli.test.ts` holds the `include`
  of every package that has a config, read off `packages/` so a sixth joins or
  fails, and the `type-check` inputs. What is still outside every tsconfig is the
  repository root's own `vitest.config.ts`, which is not a package's build config.

- **The options live in `sigil.json`, because there was already a
  `sigil.json`.** `sigil add` read it for where ejected components land and
  `sigil new` writes it, so the question a build option raised was never "config
  file or flags" but "this file or a second one" -- and two files answering for
  one tool is worse than a long script line. `pnpm build` is now
  `node src/sigil.ts build` with nothing after it. A flag beats the file and the
  file beats the default: the file says what this app is always built with, a
  flag says what this invocation wants.
- **One reader, not two.** `readSigilConfig()` is the only thing that opens the
  file, and `readConfig()` in the registry goes through it. One file with two
  readers is two ideas of what it may contain, and the second one to grow a
  field is the one that silently ignores the other's.
- **A `next.config.ts` was the other candidate and is deferred with a reason.**
  It has to be _executed_, and everything else this build does is reading: the
  app's entry is parsed rather than imported precisely so an app that opens a
  connection at module scope does not do it during a build. Running
  app-adjacent code would be a new surface, and none of the four options needs
  computing -- they are literals. The day one of them does is the day to
  revisit it, which is the rule `which` waited on for a caller.
- **A build generates its entry into a directory named after its output, and
  removes it again.** `writeEntry()` used to write `node_modules/.sigil/entry.mjs`
  -- one path per _app_ -- so every concurrent build of one app wrote the same
  file. Two builds of one app at once is ordinary: two terminals, or a script
  producing two `--out` directories. What it produced was not a flaky failure but
  a **silently wrong bundle**, and it is worth stating how silent: two builds
  differing only in `--commands` baked the same tree into both outputs, four runs
  out of four, whichever wrote last winning for both, exit 0 and nothing said.
  This repo's own suite had it -- `output-forms.test.ts` builds the `app` fixture
  twice in one `Promise.all` -- where it passed only because two builds of one
  tree generate identical entries, leaving a torn read as the only way to see it.
  That is the likeliest explanation of an unexplained twelve-failure run that
  never reproduced.

  It cannot move somewhere neutral, which is why this is a subdirectory: the entry
  does `import { main } from '@ttylabs/sigil'`, which resolves by walking up from
  the file, and it reaches the app's own modules relatively. Those specifiers cost
  nothing to move, because `generate.ts` computes them with `relative(from, ...)`
  rather than assuming a depth.

  The name is a hash of the resolved output rather than random, and that is the
  half worth knowing. `mkdtempSync()` was the first version: it is unique per
  invocation, so it closes one case this does not -- two builds of one app to one
  `--out` -- and it costs reproducibility, because the directory name reaches the
  sourcemap as a `sources` entry, so two identical builds would differ in bytes.
  That would have gone unnoticed here, since the toolchain builds with
  `--no-sourcemap` and the bootstrap's byte-identical fixed point never sees it,
  which is luck rather than design. The case the hash gives up is two builds
  already fighting over every file they write, where the entry is the least of
  what they would clobber. So: deterministic, and separated for every pair of
  outputs that does not collide -- which is a weaker sentence than it wants to be,
  and the paragraph below is where the width that makes it true, and the part of it
  that stays false at any width, are written down.

  Removed on the way out, in the same `finally` that closes the bundle, and
  unconditionally -- a refused build has no more use for a generated entry than a
  finished one, and one directory per failure is how `node_modules/.sigil` fills
  up. What that costs is measured rather than assumed: the bundle's sourcemap
  _names_ the entry, so `sources` points at a path that is gone -- and
  `sourcesContent` carries its 914 bytes, verified to be the generated entry, so
  every consumer that honours embedded content still shows it. Only one that
  insists on reading from disk loses it, which for generated code is the less
  useful behaviour anyway. `BundleResult.generated` went with it: it handed back
  that path, nothing in either package read it, and after this it would be a
  published path guaranteed not to exist -- the same call `Command.file` got, for
  the same two reasons.

  **The width is a claim about accident and is worth stating no wider.** Twelve
  characters shipped first, and the review found the hole: 48 bits puts a birthday
  search at 2^24, so twenty million paths turned up `/tmp/sigil-c-10001357` and
  `/tmp/sigil-c-11986969` sharing `94e17cf76917` in about ten seconds -- and
  building two trees into those two outputs put the same one in both bundles, which
  is this defect back with two outputs that share no file at all. Sixteen puts that
  search at 2^32, which is what makes "two real output directories cannot collide"
  true; a pair built on purpose still can, at any width short of the whole digest,
  and the whole digest is refused because this is a name somebody reads in a stack
  trace and the failure it would close is somebody deliberately corrupting their own
  build. The width is pinned by a test rather than left to the comment.

  **Two edges are known and declined, both measured.** Two builds to _one_ `--out`
  is the case the hash gives up, and it is also where the cleanup is unreliable:
  two processes removing one directory means an `rmSync` can throw, and a swallowed
  throw leaves it behind -- a few kB inside `node_modules`, in a case whose bundle
  was already whichever process wrote last. Seen once in four runs by one review
  and **not** in about seventy barrier-synchronised attempts by the next, including
  removals raced against an open file handle, so the rate is unknown and may be
  platform's rather than ours. The `catch` is the right shape whether or not it
  fires; what is not claimed is how often. A `.sigil` the user has replaced with a symlink
  pointing outside the app is removed through the link, which is the same class
  `undo()` documents and declines to close -- and such a build fails anyway, because
  the entry's relative specifiers no longer reach the app.

  **Naming the directory and writing the file are two steps, because only the name
  has to come first.** The path is `rolldown()`'s `input`, so it is chosen before
  the call -- but the file is not: measured against rolldown 1.2.11, `rolldown()`
  resolves an input that does not exist yet and `write()` bundles it happily if it
  has appeared by then, provided the path is **absolute**, which this one is. A
  relative input fails either way, which is what made the first measurement of this
  look like the opposite and is worth knowing before anybody re-measures it. So the
  write happens inside the same `try` that removes the directory, and there is no
  window where one exists with nothing bound to clean it up. That window was real:
  a throw between the two -- while the options object was still being built, say --
  leaked a directory. It was going to be written down as unreachable through
  `sigil build`'s own options, which it is, until the fix turned out to be moving
  two lines.

  **A rolldown virtual module is the design that has none of this, and it was
  tried.** An id shaped like the path it would have had -- `resolveId`/`load`
  returning `generateBin()`'s output, never writing a file -- builds, keeps the
  shebang, and puts the same source in `sourcesContent`; a NUL-prefixed id does
  not, because the relative specifiers need an id that looks like a path inside the
  app. It drops the shared file, the collision and the cleanup together. What it
  gives up is that during `bundle.write()` the entry is a real file somebody can
  read, which is worth something while this is the layer being debugged, and it
  reaches further than a bug fix should: it is the shape to take if this area is
  opened again.

- **A test copies a fixture with `copyFixture()`, which never reads a
  `node_modules`.** The work directory above is the app's own, so a fixture
  built in place by one test file has a directory appearing and vanishing under
  its `node_modules/.sigil/` while other workers run. A whole-tree copy of that
  fixture lists the directory and then finds it gone: `ENOENT` with `syscall:
  'cp'`, from a test that passes alone (SIG-331, `an import nothing can
  resolve`). Forced with a probe -- 33 of 8,445 copies of `buildable` failed
  against four real build loops, and the test itself failed 3 runs in 10 against
  synthetic churn and 0 in 10 after the fix. The four copies in
  `package-command.test.ts` had each met the same race and been given a filter
  of their own, a substring test that would also have dropped a command called
  `node_modules.js`, so the five are now one helper in
  `test/copy-fixture.ts`. A refused directory is not descended into, which is
  what closes the race rather than dropping what it found. A test proves it by
  making the scratch directory unreadable, on POSIX and not as root, since
  Windows has no mode bit to take away and root reads it anyway. Leaving
  `node_modules` out loses nothing: no fixture commits one. `copying a fixture`
  in `test/copy-fixture.test.ts` scans the tests of every package, the examples
  and the website's tests for a tree copy, or an import renaming one, that does
  not go through the helper. The exemptions are by name and by count: the
  helper's own call, and `update-check.test.ts`'s two, since it copies
  `package.json` and `src` alone into variants under the fixture's own `out/`. The fixture walk in `cli.test.ts` is the same race on `readdirSync`
  and was fixed there earlier by skipping `node_modules`.

- **A directory `sigil.json` named is emptied only inside the app, and a typed
  one anywhere (SIG-1399).** `build.out` and `package.out` may be absolute or
  climb, so a cloned repository could make a plain `sigil build` or `sigil
  package` delete any directory its reader can write -- `"out": "../Documents"`
  -- with no `node_modules` installed; `"out": "link/sub"` did it through a link in the app, and `sigil check`
  passed both. An outside `--out` was allowed because a sibling is an ordinary
  place to build into, which holds for a flag somebody typed and not for a value
  read from a file. So when the file chose the directory and cleaning is on,
  `assertCleanable()` also requires it to be inside the app (`guard.fromFile`),
  and the message says to pass `--out`. It is one function for `build`,
  `package` and `check`, and it is asked after the two older refusals, so the
  app, its parents and a directory of source keep their own messages.

  **What is asked about is what `rmSync()` would remove, by real path**: every
  link on the way followed (`landsAt()`) and one at the end not, because
  removing that unlinks it. So a `dist` that is itself a link still works
  wherever it points, while `link/sub` is judged where `link` leads and a link
  _outside_ the app pointing into it is refused. The app's root is compared by
  real path too, so an app reached through a link is inside itself. A directory
  that is there and cannot be resolved is **refused** rather than judged by its
  spelling, as `landsAt()` would: `realpath` and the kernel need not give up on
  the same path, and one the kernel follows could leave the app. One that is not
  there (under a file, a link loop) has nothing to remove. So on a volume where
  `realpath` fails for directories that exist, an inside `out` is refused and
  `--out` is the way; do not fall back to the spelling there. `clean()` removes the
  path the check returned rather than resolving the name a second time, and
  asks again just before it does.

  What it costs: `"out": "../dist"` in `sigil.json` no longer builds without
  `--out`. What it does not cover: `--no-clean` still writes the file's bundle
  or binaries wherever it says, over files of the same names; `--out dist` is
  indistinguishable from no flag (the rule in the flag table of the guide), so
  it does not override a file that points outside and is refused, which is why
  the message suggests `--out ./dist`; and
  `reference.out`, `reference.snapshot` and `components` are writes rather
  than removals and are not held to it. Pinned in `test/out-inside-app.test.ts`.

- **`sigil build` empties its output directory, and refuses the one that would
  hurt.** A build that leaves the last one behind publishes the union of every
  build ever run there -- a renamed command's chunk stays, a removed one's
  stays. Doing it here rather than in a `rimraf` beside the call is what makes
  the command the whole of the build. It refuses an `--out` that _is_ the app
  root or sits above it, which is the one way a mistyped path turns a build into
  data loss, and `--no-clean` opts out.
- **"Above the app" is asked of `relative()`, because a prefix test let the
  root through.** The guard was ``app.startsWith(`${out}${sep}`)``, and a root
  is the one directory `resolve()` hands back already ending in its separator,
  so `/` became `//` and `C:\` became `C:\\`. No path starts with either, so
  the ancestor of everything was the one ancestor allowed: `sigil build --out
  /`, a `package` with the same, or `"out": "/"` in a cloned repository's
  `sigil.json` reached `rmSync('/', { recursive: true, force: true })`
  (SIG-246). `holdsApp()` asks for the path from `out` down to the app, and
  calls the app held unless that path climbs (`..` as a whole segment, so a
  child called `..foo` is still a child) or comes back absolute (another drive).
  That fixes a second hole in the same line: a prefix is case-sensitive and
  Windows is not, so `--out c:\users` was not read as above `C:\Users\me\app`,
  and `win32.relative()` already compares the way that filesystem does. That
  rule is `isInside()`'s now, in `@ttylabs/sigil/paths` (SIG-1008), and `holdsApp()` is
  `isInside()` plus the directory itself (SIG-274): `isInside()` was a second
  copy of the question still answered with a prefix, guarding the bundle
  unwind, the runtime cache and the registry's paths, so it had the
  case-sensitivity hole and also read the root as inside itself. Both take
  the path module as a parameter, defaulting to the host's, so
  `test/clean-guard.test.ts` asks POSIX and Windows semantics -- `/`, `C:\`, a
  UNC share root and every ancestor up to each -- on every machine. Nothing in
  that file hands `clean()` the root, because a regression would make that
  removal real. The root only ever goes to the pure guard, and the one
  end-to-end case is a temp directory above a temp app.
- **...and it refuses an `--out` that holds anything the build reads, because
  "the one way" was not the only way.** SIG-350. `sigil build --out src` is
  below the app rather than above it, so it passed, and `clean()` removed `src/`
  after `inspect()` had read it and before rolldown went back for the entry --
  so the build then failed with `Module not found` over a source tree it had
  just deleted. Through `"build": { "out": "src" }` and through `sigil package`
  equally. `buildReads()` is the list, and it is everything `inspect()` has
  already read: the entry, every module the tree walk found, every file a
  catalog loader on the entry names by a literal `import()`, the command
  directory, `package.json`, `sigil.json`/`sigil.jsonc`, the root
  `tsconfig.json` the type check uses, and a `--bin`. `assertCleanable()`
  refuses an `out` that is or holds any of them and names the file -- `which
  holds` the entry for `--out src`, `which is` the file for `--out sigil.json`.
  Asked in a pre-flight, so `package` still refuses before a runtime is
  fetched and nothing is removed first.

  **A catalog is listed whether or not it read as one.** `AppCatalogs.files` is
  every literal specifier `readAppCatalogs()` resolved to a file that exists,
  recorded before the parse, because the bundle imports the file whatever it
  holds. The first version kept the path only once the file parsed as a JSON
  object, so a `.js` catalog, a JSON file with a byte-order mark, one that does
  not parse and one that is not an object were each emptied by `--out locales`
  (found by review). All four are pinned, and each fails against that first
  check; the not-an-object row is a number, because the first check took an
  array for an object and an array row passed against the code it was meant to
  catch.

  **The removal waits for the module graph, and refuses a directory holding any
  module in it.** What `inspect()` read is not all the build reads: a helper the
  entry imports, a vendored module, a catalog behind a loader that is not a
  literal `import()` are known only to the bundle, and `--out vendor` with
  `vendor/lib.mjs` imported by the entry was emptied and then failed on
  `Module not found`. So `clean(out, guard, modules)` takes the physical path of
  every module in the graph and refuses an `out` whose physical path is or holds
  one, naming it -- `which holds` for a directory and `which is` for
  `--out vendor/lib.mjs`, as `assertCleanable()` words the same two. `sigil build` calls it from `bundleApp()`'s `beforeWrite`,
  which runs in `generateBundle` -- after rolldown has read every module and
  before it writes anything -- and `sigil package` calls it with
  `BundleResult.modules` after the bundle and before `compileAll()`. Emptying
  before the bundle had been for a stale chunk a previous build left, which
  could be read back, and a stale chunk the bundle reads is a module inside
  `out`, which is now refused rather than removed. A normal build still empties
  its output directory -- pinned by a stale file that has to be gone afterwards,
  for `build` and for `package` -- and what moved is only when. The style
  shaker's walk excludes `out` for the same reason it always did, and that
  exclusion is now the whole of its guard against a previous bundle, since the
  walk runs before the removal -- which is what exposed that it compared
  spellings, and that `package` never passed its `--out` at all; see "What the
  walk must not read" under the shaking entries. One consequence is a change of
  answer rather than of safety: a failure rolldown raises while it reads the
  graph -- a missing relative module, a parse error -- now leaves the previous
  output where it was, where it used to have emptied it. The two gates that
  refuse a build **after** the write are unchanged: an unresolved bare import,
  which rolldown only warns about and externalizes, and raw JSX from
  `jsx: "preserve"` both fail after `out` has been emptied and written, and
  `undo()` takes back only what was written, so they still leave `out`
  empty. An `out` that is itself a symlink is
  unlinked rather than emptied, which is what `rmSync()` does with one, so
  nothing behind it is asked about -- `--out outlink`, a link to `lib/` holding
  a module the entry imports, builds and leaves `lib/tool.mjs` alone, and asking
  the module check of the link would refuse a build that loses nothing.

  **It is asked whether or not cleaning is.** `--out src --no-clean` removed
  nothing and wrote the bundle over the source instead: an entry at
  `src/<bin>.mjs` was replaced by the minified bundle, and the build reported
  success. A directory of source is never an output directory, so the message
  offers no `--no-clean`. The one place `--no-clean` still means something is
  the app root and above, because that is the escape hatch the root refusal
  names, and every such directory holds `package.json` -- refusing it outright
  would take the hatch away. There, what is refused is a **write** that lands on
  something the build reads: `OutputGuard.writes`, which is `bundleWrites()` for
  a build (`<bin>.mjs`, `<bin>.cjs`, their maps, `chunks/`) and the binaries'
  `outputName()`s for a package. Both commands are pinned to passing it, a
  package by a binary named `package.json` built for Linux, which lands on a
  read on every host. And a write that lands on a module only the graph knows
  -- `src/index.mjs` importing `../tool.mjs` in a package called `tool`, built
  `--out . --no-clean` -- is refused by `sigil:own-source` in
  `build/bundle.ts`, in `generateBundle` too: any output whose physical path is
  a module's fails the build, naming both.

  It is asked two ways in `heldFile()`, and each catches what the other cannot.
  By **spelling**, through `holds()` -- which `holdsApp()` now is, rather than a
  second copy of the `relative()` rule -- so a relative `out`, a trailing
  separator, `..` segments and Windows' case folding are settled by `resolve()`
  and `win32.relative()` as before. And by **identity**: `out` is `lstat`ed,
  which is what `rmSync()` decides by, and compared by device and inode with
  every directory above each file, walked from the path the build reads and
  from its physical path. That is what sees an `out` under a symlinked
  directory (`rmSync()` follows every link on the way), a module that is a
  symlink into the directory named, and `--out SRC` on a volume that folds case,
  which macOS's default does and `relative()` cannot know. An `out` that **is**
  a symlink to the source is allowed when it is to be cleaned, and correctly:
  `rmSync()` does not follow the last link, so it removes the link and nothing
  behind it -- measured, and pinned by a test that runs the removal. An `out`
  that is a link the build reads _through_ is refused by spelling, since
  removing it loses no data but breaks the read.

  **A write follows the last link where a removal does not, so `--no-clean` is
  also asked where the write lands.** `--out outlink --no-clean`, with `outlink`
  a link to `src`, wrote the bundle into `src` and replaced the entry, with the
  guard seeing only a link. So under `--no-clean` the out is asked about as
  `landsAt()` lands it as well, and so is each write at the root, which catches
  a `<bin>.mjs` that is itself a link to the entry. `landsAt()`, in
  `build/discover.ts`, is `physicalPath()` from `@ttylabs/sigil/config` --
  exported for this, the climb `writeAtomic()` already asks about its own
  target, rather than a second copy of it in the toolchain -- with a failure to
  resolve answered by the path as spelled, since the write or removal that
  follows fails with the file system's own error a moment later. It does not
  follow a dangling link at the end of a path, and need not: every file the
  guards protect exists, so a link pointing at nothing cannot point at one.
  `realPathOf()` beside it does follow one and was the other candidate; it
  answers a path that does not exist yet as itself, without resolving the
  directories above it, which is exactly the `outlink/<bin>.mjs` case. The root
  test asks the physical path too, so a link to the root, and the root spelled
  `APP` on a volume that folds case, are the escape hatch rather than a source
  directory: the native `realpath` answers in the case the volume stores. With
  cleaning, `APP` is still refused, as a directory holding the app's files
  rather than with the root's message, which is the safe direction.

  **A refusal from the bundle reaches the user as its sentence.** An error raised
  in a rolldown hook comes back out of `write()` as `[plugin sigil:own-source]
  RolldownError` with six frames of rolldown's own stack, and the root rule is
  the message, never a stack. So what `generateBundle` refuses is kept in a
  closure, and the `write()` rejection is replaced by `new Error()` of it.

  **`out` is resolved once, and that path is what is checked, tested and
  removed.** The first version asked `lstat` and `existsSync` about the raw
  string and removed `resolve(out)`, and those are different directories when a
  symlink is followed by `..`: `link/../alias/src` is the directory beside the
  link's target to the kernel and `alias/src` to `resolve()`, so the check passed
  and the removal took the source (found by review). A consequence worth
  knowing: a symlink to the source spelled with a trailing separator was refused
  before, because `lstat` of `link/` follows the link, and is allowed now, which
  is right for the same reason the bare spelling is -- `resolve()` drops the
  separator and the removal unlinks the link.

  Sabotages each fail a test in `test/clean-source.test.ts`,
  `build-command.test.ts` or `package-command.test.ts`: no spelling check, no
  identity walk, no physical-path start, `stat` for `lstat`, no catalog files or
  the first catalog check, the `--no-clean` out not asked where it lands, a
  write not asked through a link, the root not asked by physical path, no
  `sigil:own-source`, either command passing no `writes`, `clean()` not asking
  the graph, `beforeWrite` never called, `package` cleaning without the graph,
  and a refusal left wrapped.

  Every other recursive delete in `src/` was audited with it and removes only a
  directory this toolchain made for itself: the bundle's and `package`'s
  scratch directories under `node_modules/.sigil/`, the SEA config's
  `mkdtempSync()` directory, and a runtime download's `.partial-<pid>`.

- **Sourcemaps are on by default and `--no-sourcemap` turns them off, because
  "costs nothing" was only true of run time.** They are several times the size
  of the minified code they describe -- 203 KB against 38 KB -- and a package
  that publishes its `dist` publishes them too. The toolchain's own build says
  no; an app debugging its bundle says nothing and keeps them.
- **The published package ships `dist/commands/`, and nothing else would
  work.** Bundled into hashed chunks there is no directory for the walk to read,
  and the built bin fails with `Unsupported command module` -- from source it is
  perfectly happy, which is the shape of bug that reaches users and no test.
  Each command is a tsdown entry, and the entry list is _read off the directory_
  rather than written out, because a hand-kept list beside the directory that is
  the list would drift into a command that works from source and 404s once
  published. `_inspect.ts` keeps its `_`, so it stays a chunk rather than
  becoming an entry, which is that rule read from inside the repo that invented
  it.
- **Routing cost `--version` about 4ms, so `--version` stopped building a
  schema.** The walk is eager -- the top level of `commands/` is read while the
  schema is built, before argv has been looked at -- so answering "what version
  is this" read a directory and pulled the route reader onto the startup path to
  do it: 25.5ms to 29.5ms. `run()` answers before `main()` is called at all now,
  which is 24.3ms, _below_ where it was before routing, because it skips
  building the schema rather than merely skipping the walk.
- **That fast path is the whole of argv, not the flag appearing in it.** Every
  other spelling is a question with a second half that the parser already
  answers, and each answer is a decision written down somewhere: `--help
  --version` is help, because help outranks everything; `check --version` runs
  `check`; `--version extra` is an error about `extra`. A scan that fired
  wherever it saw the flag would have to reproduce all three to avoid changing
  them, and a second parser that disagrees with the first is worth a great deal
  more than four milliseconds. `should leave every other spelling to the parser`
  pins the three.
- **`--help` is unchanged at ~40ms, and that is the walk being the wrong thing
  to optimise.** The help renderer dwarfs a `readdir`, and the lift removes the
  _imports_ from the help path rather than the walk from the startup path.
  Making the walk lazy -- deferred until something actually asks the registry
  what is in it -- would close the general case rather than the one flag, and is
  a decision to take against a profile rather than in advance.
- **The toolchain renders its own reports, and `report.ts` is where they live.**
  It routed its own commands and was built by itself and then assembled its
  output with `process.stderr.write()` and a template literal, which is the half
  of "renders its own output with components" that was still outstanding: a
  framework whose own toolchain builds text by hand has not been tested by
  anyone who had to live with its renderer. So a diagnostic is a flex row, a
  summary is a paragraph of styled runs, and both go through
  `renderToString()`. `table()` was already doing this for `--tree` and the
  chunk sizes; this is the rest of what the toolchain says. `describeApp()` went
  with it -- it was the string form of what `appRuns()` now returns, and once
  both summaries were runs its only remaining reference was a comment claiming
  `failure()` used it, which `failure()` never did. That one stays a string on
  purpose: it returns an `Error`, whose message is text `errorHandler()`
  renders, and an element tree has nowhere to go inside one.
- **A diagnostic wraps in the column it started in, which is what a string
  could not do.** `file:line:column: severity: message` is unchanged -- it is
  what an editor, a terminal and a CI log all already know how to read -- and
  what the drawing adds is the two things text cannot: the severity is coloured,
  and a message too long for the line hangs under itself instead of returning to
  the margin, where it reads as a second diagnostic. That is help's own pattern,
  a flex row whose message column is a **declared** width. It used to be declared
  for the reason help declared its own: a row's intrinsic height was taken with
  every child offered the whole content box while placement hands each one a share,
  so a message that wrapped to three lines in its share measured two in the room it
  was offered and the row after it was painted over the third. SIG-125 closed that
  in the engine, so no app has to write that subtraction to get a correct layout any
  more; this one **stays**, for a second reason it turns out to have had all along.
  The message is built out of `nowrap` words on purpose, so the row's automatic
  minimum is its widest _word_ -- and a report's words are mostly paths. Asked for as
  a share it grows to that minimum, so one long path widens the whole column:
  measured, at 60 columns with a 37-column path in the message, the column went from
  29 to 37 and every line rewrapped. That is the same failure help's own attempt hit,
  which is what says it is a property of a row of unbreakable words rather than of
  either consumer. A `min-width: 0` on the container gets the old output back byte
  for byte and is the worse trade -- three properties for one, and the property
  `wordsView()` exists to _not_ set on its words meaning something else on their
  container. `room` is computed for the `MIN_MESSAGE` threshold in any case, so
  spending it differently saves no arithmetic. Below that threshold the location
  takes the line and the message is indented under it, at the same threshold and
  for the same reason help's list gives up on two columns.
- **The prefix is measured as it will be drawn, on one line.** Both halves are
  rules `table()` already carries for a cell, met here through a file name. A tab
  measures nothing and draws a space, so measuring the raw string leaves the
  message column a column out per tab -- and a path really can hold one, which is
  why `oneLine()` goes through `toDisplayText()` rather than through
  `stringWidth()` alone. And a newline becomes a space, because a location is one
  line by construction: a prefix two lines tall would leave the message indented
  against a line it does not belong to.
- **A message whose whitespace is structure is output somebody captured, not
  prose, and keeping it took three goes.** `typecheck.ts` puts a compiler's whole
  stdout in one when it exited without saying anything parseable, and the
  whitespace is the only structure such a message has. The predicate is a newline,
  **a run of two whitespace characters, or whitespace at the start**, because a
  paragraph splits on `/\s+/` and drops the empty pieces: `expected '  ' here` was
  drawn as `expected ' ' here` and `foo\t\tbar` as `foo bar`, so the terminal
  disagreed with the pipe about what the message _said_. A **single** tab between
  two words deliberately does not match, because a paragraph renders it as one
  space and so would the grid -- `toDisplayText()` draws a tab as a space either
  way -- and matching it would stop one ordinary tab's whole message wrapping for
  no gain. One rule, whitespace that carries information, rather than a newline
  special case.
  **The width is the mechanism, and `white-space` is not.** A `text` at `normal`
  keeps the author's newlines and the spaces inside each line; the only thing it
  does wrong is _reflow_ a line too long for its box, so at 60 columns a code line
  wrapped and the tilde caret under it no longer sat beneath what it pointed at.
  Give the box the content's own width and there is no such line. That is help's
  rule for a label too wide for its column, reached from the other side, measured
  through `toDisplayText()` for the reason the prefix is. The stacked case adds the
  padding on top, because `box-sizing` starts at `border-box` and a width of
  exactly the content leaves every line two columns short -- the rule this file
  already records for a themed table cell, met from the other side.

  Getting there took a wrong turn worth recording. The fix was first written as
  `white-space: nowrap`, which looks like the property that means "verbatim" and is
  a **property that does nothing** here: nothing can exceed its box once the width
  is right, and deleting it changed no output at any width. It also walks into a
  trap on its own, without the width -- `text-overflow` bites on a line wider than
  its box, so a declared column narrower than the content silently **cut** the dump
  to `1 const x: number = "hello h`, which is worse than the reflow it replaced
  because nothing says so. Both were found by sabotage rather than by reading:
  removing the width fails two tests, removing the `nowrap` failed none.

  The entry this replaced claimed such a message was "printed as it stands" and it
  was not, and the test could not see it -- it asserted a short line appeared
  _somewhere_, which survives a reflow. It is a line count now, plus a walk over
  100, 60, 40, 20 and 10 columns asserting every source line survives **with its
  own leading whitespace**: the first version of that walk compared against
  `line.trimStart()`, which excused exactly the loss it was named for at the three
  narrow widths where the border-box cut lived.

- **A terminal gets the laid-out form and a pipe gets one line per diagnostic,
  and the piped output is byte for byte what it was.** This is `tsc --pretty`'s
  split and it exists for the reason that flag does, which the first version of
  this found out the hard way: wrapping every diagnostic broke `grep`. A message
  that wrapped between "string" and "literal" is one
  `grep "a string literal"` no longer matches -- measured, 1 to 0 on this repo's
  own fixture -- and a diagnostic is the one output people really do pipe into
  tooling. So whether there is a terminal decides _what is drawn_ rather than only
  how, which is the rule the spinner and the progress bar already follow, down to
  the promise that comes with it: into a pipe, `sigil check`, `sigil check --tree`
  and `sigil build` are byte for byte what they were before any of this was
  rendered, on every fixture and with the warning count included -- exit codes
  too. `build`'s summary is `, N warnings` rather than the parenthetical the first
  version wrote, because the runs are joined by a space off a terminal and the
  comma is what `main` printed; the comma rides on the run before it, since a run
  is a _word_ and a lone comma would be drawn with a space in front of it. The
  first version of this promise had only ever been checked against `check`, which
  is how the `build` difference survived being written down as verified -- and it
  was checked by hand either way, which is the gap the two entries below close.
  The two forms cannot
  drift in the part that matters, because the location is
  `diagnosticLocation()`'s and both print it -- which is what that function was
  extracted for, and what stopped `formatDiagnostic()` being dead code the moment
  the renderer replaced it. Extracting it was not enough on its own and this
  sentence was false for three commits: the terminal path went on rebuilding
  `file:line:column` by hand, so a tab in a path really was a different location
  in a pipe than on a terminal, and editing the shared function would have changed
  only one of them. `relativeTo` is applied in `writeDiagnostics()` and nowhere
  else for the same reason -- both forms are handed the same diagnostic, so there
  is one thing that formats a location and one thing that rewrites a path. What differs is the wrapping and the colour, which is
  exactly what the destination was asked about. The question is `isTTY` and
  deliberately **not** the colour level: `NO_COLOR` on a real terminal means "no
  colour", not "no layout", and a report that unwrapped itself over it would be
  reading one setting as though it were another.
- **Both forms are spawned and asserted, and what is pinned is the claim rather
  than the bytes.** Nothing in the suite ran either of them. `report.test.ts`
  reaches `report.ts` directly and has to, since a vitest worker's stderr has no
  `columns` and no `isTTY`, so every render through `run()` comes out at the
  fallback width with no colour -- the one case that cannot fail -- while
  `check.test.ts` and `build-command.test.ts` spy on `process.stderr.write` and
  assert on substrings, which survives any amount of wrapping. The byte
  comparison the entry above records was a `diff` against a `main` worktree run
  by hand, which is not a check anybody runs twice, and the `build` regression is
  what that cost. `test/output-forms.test.ts` spawns `dist/sigil.mjs` for both
  forms, which is the precedent `demos.test.ts` set and for its reason: a test
  that renders through vite is not a test of what a user's terminal gets.

  **A snapshot was the obvious answer and is the wrong one.** Its baseline is not
  "what this was before any of it was rendered", it is whatever was current the
  last time somebody regenerated it -- and regenerating is what a failing
  snapshot teaches you to do. The regression this exists for is the proof: a
  snapshot would have flagged ` (2 warnings)` and a regenerate would have blessed
  it, because nothing in a snapshot says which of the two answers is right. So
  each claim is asserted as itself, which is the rule the canvas diff's own tests
  already follow. **One line per record**, counted twice over -- the diagnostics
  by their shape, and then every non-empty line there is, because a wrap in the
  note or in the summary adds a line that is not a diagnostic and only the total
  sees it. **The grep case derived rather than written down**: every place the
  laid-out form broke a line is read back off it, the phrase spanning the break is
  assembled, and the pipe has to contain it while the terminal must not -- the
  1-to-0 measurement automated, and it cannot go quietly stale against a reworded
  message the way a constant would. **The two forms differentially**, since
  `report.ts` claims they differ only in the wrapping and the colour: take the
  colour off, collapse the whitespace, and they are one report. And **the grammar
  of the one line a rewording moves**, because the differential is exactly blind
  to the regression that happened -- both forms are built from the same runs, so
  ` (2 warnings)` changed both and they went on agreeing perfectly. That is the
  argument for having the grammar as well as the differential rather than a
  preference: `/ into \S+, 1 warning$/` is the only assertion in the file that
  fails when the historical defect is put back. What a byte comparison would
  catch and these do not is both forms being reworded together, which is a change
  somebody makes on purpose; what they catch is every way the split fails by
  accident, and each of them names what it is for when it fails.

  **Two of them were vacuous when first written, and the sabotage is what said
  so.** The `awk -F:` test filtered stderr to the lines matching
  `file:line:column:` and then read their fields, so a form that stopped being
  that shape at all left the filter empty and every assertion under it passed --
  the glob that matches nothing, one directory along. It asserts the count first
  now. And the does-not-break-a-path test passed with the laid-out form removed
  entirely, because an unwrapped diagnostic does not break a path either; it
  asserts that the render wrapped before it asserts what the wrapping did to the
  path. Sabotage is the only thing that finds either.

  **What a sabotage catches is worth recording and how many tests it catches is
  not, which took two goes to learn.** The count was written down three times and
  was wrong twice, both times for the same reason and neither time because the code
  moved: a sabotage measured before a test was hardened, and then not measured
  again. Giving a pipe the laid-out form and colour was fourteen before the
  `awk -F:` tests grew their count assertion and is eighteen now; giving a terminal
  the piped form was six before the build-path test grew its `wrapped()` guard and
  is seven. A number in this file that only a re-run can confirm is the stale
  snapshot this entry was written against, arriving one level up -- so what is
  recorded is the shape. Making the piped diagnostics wrap is caught by the
  line counts. Colouring a pipe is caught by those and by the `awk -F:` shape,
  since a coloured location does not start with a file name. Giving a terminal the
  piped form is caught by the hanging indent, the two colour tests, the stacked
  case and both path tests. Dropping the location's column is caught by the
  differential -- and by the hanging-indent test, which cannot find a
  `file:line:column:` to measure from at all, so that one is not the differential
  doing its job however much it looks like it. Breaking a long word the way
  `paragraph()` does is caught by both path tests and both differentials. Writing
  CRLF is caught by the line counts and by the three tests that say a pipe gets a
  bare newline. Two are worth a number because the number _is_ the claim: the
  historical parenthetical fails exactly one assertion, and keying the layout on the
  colour level rather than on `isTTY` fails exactly two -- the `FORCE_COLOR` test
  and the `NO_COLOR` one, which are the two halves of that rule and nothing else.

  **A third vacuity is the build rather than the test, and nothing checks it,
  which is a decision that cost two attempts.** These spawn `dist/sigil.mjs`, so an
  edit to `src/` that has not been rebuilt is asserted against the previous binary:
  `isTerminal()` changed to return `false` with no rebuild passes every one of
  them, and the same edit rebuilt fails. A missing `dist/` is loud -- `existsSync`
  says so and names the build -- while a _stale_ one is silent, which is worse, and
  silent in exactly the loop somebody works in, since `pnpm test` builds first and a
  bare `pnpm vitest run` on one file does not.

  Two proxies for it were written and both fired on correct code. **mtimes** --
  every output against every input, directories counted so a deleted source file is
  not invisible -- fail in a way `pnpm build` cannot clear: a source file's
  timestamp moves without its content changing on a branch switch, a
  `git stash pop`, a revert or a `cp` restore, turbo's hash is then unchanged, so
  the rebuild the message asks for is a cache hit that does not touch `dist/` at
  all, the mtimes never move, and the failure is unsatisfiable. Measured on a
  pristine tree. **Turbo's own hash** is content-based and authoritative, and
  `turbo run build --dry-run=json` is the way to ask it -- and it is still worse
  here, though for one reason now rather than two. The reason that is **gone** was
  the better of the two and is worth keeping written down, because it was a defect
  and not a property: that hash used to move for _any_ modified file in the
  workspace rather than only the task's declared `inputs`, so appending a comment to
  `test/output-forms.test.ts` flipped both `@ttylabs/cli#build` and
  `@ttylabs/sigil#build` from HIT to MISS with `src/` untouched -- the guard would
  have failed for whoever was editing the test, the one situation it runs in most.
  That was the root manifest's `workspace:` dependencies putting every file of both
  packages in turbo's global hash, it is fixed, and the entry under "## Layout"
  records it; a test edit is a cache hit now. The reason that **remains** is enough
  on its own: turbo says MISS after `node src/sigil.ts build`, which is the
  package's own build command and the one to reach for while working on the
  toolchain, because turbo only records what turbo ran -- re-measured, and it
  reports `MISS` over a `dist/` that is freshly and correctly built. Combining the
  two does not rescue either, since that is the same build both of them misread.

  So there is no proxy here that is both satisfiable and quiet on correct code, and
  a check that fires on correct code teaches people to ignore checks -- which this
  file would have been teaching about itself. What actually guarantees a fresh
  `dist/` is the `test` script building first, and the rule this file already
  records: `@ttylabs/cli` needs a build before its tests mean anything, which is
  true of `commands.test.ts` and the demos as well and is answered there the same
  way. The residual hazard is written into the test rather than guarded, and every
  sabotage recorded above was run with a rebuild in between for exactly that
  reason. Worth knowing what the abandoned version got right on its way out, since
  it is the shape anybody trying again will reach for: the floor has to be the
  _oldest_ thing the build wrote, because `dist/sigil.mjs` is a 1.2 kB loader and
  the code these tests are about is in `dist/chunks/report-*.mjs` -- so comparing
  the entry alone let a corrupted chunk with a touched entry pass while failing most
  of the tests under it.

- **The terminal is a spawned child that answers `isTTY`, not a pty.** Node has
  no pty and this repo has no pty dependency; taking one to read a boolean back is
  the kind of decision `should declare every dependency it has taken, and no
  more` exists to make deliberate.
  SIG-288 measured the candidates and recorded which one a pty package would take,
  in [docs/history/a-pty-package-outside-the-zero-dependency-core.md](../../docs/history/a-pty-package-outside-the-zero-dependency-core.md).
  What `report.ts` reads about a destination is `stream.isTTY` and
  `stream.columns` and nothing else -- `ReportStream` is those two fields -- so
  the child is the real binary with real pipes, preloaded with a module that
  defines `isTTY` on its own streams, and `COLUMNS` says the width, which is what
  `terminalWidth()` documents it for. `defineProperty` rather than an assignment,
  because a piped `process.stdout` is not a `tty.WriteStream` and what it does
  with a write to a property it never declared is not a thing to depend on; a
  `data:` URL rather than a file, so the source of the fake sits beside the test
  that explains it. Everything `supportsColor()` reads is cleared out of the
  child's environment first, because `CI` and `GITHUB_ACTIONS` are set on nine of
  the places this runs and either decides the level for a destination claiming to
  be a TTY -- a test that left them alone would assert a different colour on a
  laptop than in CI. What the fake does not prove is that node reports `isTTY`
  correctly for a real pty, which is node's claim rather than this repo's, and it
  says nothing about terminal modes -- `report.ts` writes plain lines and sets
  none. `scripts/terminal-probe.mjs` is where a claim only a real terminal can
  falsify belongs, and none of these is one. The fake is itself sabotage-checked,
  for the reason the tests are: a preload that does nothing fails every test that
  is about the laid-out form, so it is load-bearing rather than decoration. The
  `NO_COLOR` test is among them only because it grew a "did this really lay out"
  guard of its own -- with no terminal at all, both sides of its comparison are the
  piped form and it passed while saying nothing.
- **A width a report is laid out in is not a length to assert, because the
  checkout's own path is in it.** The does-not-break-a-path test first asserted
  that the line holding the `baseDir` warning's absolute path was _wider than the
  terminal_, which is the overflow those two entries describe and is also a
  statement about where the repository happens to be: the line is the 24-column
  hanging indent plus the path, so a fixture path of 56 characters or fewer -- a
  checkout at `/code/sigil` -- fails it on a build with nothing wrong. Measured
  against copies of the fixture at 55, 56 and 57 characters rather than reasoned
  about. The claim it was reaching for needs no width at all: a path that was
  broken appears whole on no line, and one `text-overflow` cut appears on none
  either, so "whole, on exactly one line" is the whole of it. The one place a width
  _is_ asserted is `build`'s output path, where the temp directory is named long on
  purpose -- which is the difference between a number that holds by construction
  and one that holds by luck. Except that it did not hold there either, and the
  second measurement is the one that says so: the summary reports that path
  _relative to the app_, so a `TMPDIR` inside the fixture brings it to 72 columns
  and the long name buys nothing. Both width assertions are gone, and what is left
  is the claim in both places -- whole, on one line.
- **A pipe gets a bare newline, and that is asserted rather than tolerated.** The
  first version of this file stripped a trailing `\r` on the way in, on the theory
  that a line ending is not what these tests are about. It is: a `\r` on the last
  field is exactly what `awk -F:` hands back to whoever is reading it, and the
  plain-text path already records that a carriage return in a log file is not a line
  ending anybody asked for. A strip would have let a switch to CRLF stay green --
  measured, all of them passed with `report.ts` writing `\r\n` -- where asserting
  its absence catches it in the line counts as well as in the three tests named for
  it. The same shape as a property the engine ignores:
  tolerating something quietly is worse than saying what is meant.
- **The differential's own path handling was the Conventions entry about Windows
  fixtures, committed verbatim.** It took the absolute output directory back out of
  both summaries -- `words(text).replaceAll(dir, '<out>')` -- and `dir` is what
  `mkdtempSync()` returned, which on Windows is backslashed, while the summary
  reports that path through `displayPath()`, which forward-slashes it. Across
  drives it is worse: the runner's checkout is on `D:` and its temp directory on
  `C:`, so `relative()` hands back an absolute path and the two spellings never
  meet at all. The replacement matched nothing, the two `mkdtemp` suffixes
  survived, and the two builds' summaries differed by exactly them -- one test, on
  all three Windows jobs, on both of the first two commits, and on no other
  platform. That is the entry already written down twice over: a fixture for
  platform-dependent behaviour is written with the same function the subject uses,
  and an expectation built with `join()` is backslashed on Windows and nowhere
  else. Keyed on the directory's _name_ now, which is a token neither spelling can
  disagree about. Worth knowing that a review round found the same line by a
  different route -- a `TMPDIR` under the fixture -- which is two ways of saying
  that a test must not spell a path a second time.
- **`NO_COLOR` on a terminal is laid out and not coloured, which is the half of the
  rule that had no test.** The `FORCE_COLOR` entry below says that keying the
  laid-out form on the colour level instead would make `NO_COLOR` unwrap every
  diagnostic, and the test for the tidy-up being wrong only ever came at it from the
  `FORCE_COLOR` side. So a terminal run with `NO_COLOR` set has to be
  `strip()` of the ordinary laid-out run, exactly -- same wrapping, no sequences.
  With that, the two halves of "layout follows `isTTY`, colour follows the level"
  each have an assertion, and the tidy-up fails two rather than one.
- **The report asks the stream it is going to, and that is not the process.**
  Diagnostics and summaries go to stderr while `--tree` and the chunk sizes go to
  stdout, so that a tree can be piped without losing the problems -- and those
  are two destinations. `supportsColor()` defaults to `process.stdout` whoever is
  asking, so `sigil check 2>log.txt` from a terminal is a stdout that takes
  colour and a stderr that does not, and a report reaching for the process's own
  styler would fill that file with sequences while being perfectly right about
  the wrong stream. Nothing was wrong before this, because the diagnostics
  carried no colour to put anywhere; colouring them is what makes the rule
  load-bearing, which is why the tables were given an explicit
  `reportLevel(process.stdout)` too. They were right by luck, and right by luck
  is what stops being right when something moves. The width is the same question
  and gets the same answer. `env` is threaded beside the stream because the
  stream is only half of it -- `FORCE_COLOR`, `NO_COLOR`, `TERM` and `COLUMNS`
  all outrank what the stream says, and it is the only way a test can ask about a
  terminal at all, since a vitest worker's stderr is a pipe with no `TERM` behind
  it.
- **`FORCE_COLOR` into a pipe colours the tables and not the diagnostics, and
  that is a consequence rather than an oversight.** The two knobs are
  independent on purpose -- layout follows `isTTY`, colour follows the level --
  so `FORCE_COLOR=3 sigil check --tree | cat` is a coloured table on stdout and
  plain one-line diagnostics on stderr. Measured: two escapes on stdout, none on
  stderr -- and pinned now by `should colour the tree and not the diagnostics
  under FORCE_COLOR`, because an entry saying "do not fix this" is worth less than
  a test that fails when somebody does. It is what `main` did too, since the diagnostics carried no colour at
  all there and the table has always read the process styler, so nothing
  regressed -- and the obvious tidy-up is the one that must not be taken. Keying
  the pretty form on the colour _level_ instead would make `FORCE_COLOR`
  consistent and would make `NO_COLOR` on a real terminal unwrap every
  diagnostic, which is reading one setting as though it were another. The other
  way round -- rendering the one-line form through the cascade so it can be
  coloured -- costs the byte-for-byte promise above for a colour nobody has ever
  had here. So it stays, written down, rather than fixed into something worse.
- **Every prose path in a report is a wrapping row of `nowrap` words, because a
  report's words are mostly paths.** `paragraph()` gives each word `min-width: 0` **on purpose**, so that
  a word too long for the line is broken rather than left to run off the edge --
  that is what `wrap()` does, and a paragraph disagreeing with the wrapper is a
  help screen wider than the terminal. It is the wrong answer for a summary: at 80
  columns a long skip path came out as `.../packages/cli/t` then
  `est/fixtures/app,`, broken mid-token, and `build`'s `into <bin>` does the same
  once that path is long enough. This file already says a path is not prose and
  that wrapping one breaks the thing somebody copies -- that sentence was written
  for `sigil add`'s file list and it covers these two lines as well. So each word
  keeps its automatic minimum, which for a one-word text is the whole of it: the
  row wraps _between_ words and never inside one, and a word longer than the
  terminal overflows the way the location prefix and help's own labels do. `main`
  printed both as one line on a terminal, because nothing wrapped them at all.

  Fixing it for the summary alone was half a fix, and the half left behind was the
  one a user reads first: a **message** embeds a path as readily as a summary
  does. `index.ts:1:35: warning: "commands" is a relative path ...` names the
  directory each side would resolve against, and at 80 columns that path came out
  as `.../test/fixture` then `s/typecheck/broken` -- broken mid-token in the one
  sentence whose whole job is to say which directory. Found by running the repo's
  own `typecheck/broken` fixture while writing down how to test the change by
  hand, which is the argument for doing that at all: the suite renders at the
  fallback width with no terminal, so it had nothing to say about it. So there is
  one `wordsView()` and `paragraph()` is no longer used here at all. The cost is
  that a single word longer than the line overflows instead of being broken, which
  is the right trade when the words are paths and is why a test that had used
  `'x'.repeat(200)` to measure the prefix now uses real ones.

- **Prose wraps whatever the destination is, which is the other half of the rule
  above.** A diagnostic is a record -- something greps it, something jumps to it
  -- so off a terminal it stays on one line. A note is a paragraph somebody reads,
  and `sigil add | less` is still somebody reading it, so the answer there is the
  fallback width rather than one endless line. `writeNote()` is what `sigil add`'s
  three blocks of prose go through now; they were broken at about seventy columns
  once, by hand, which is ragged at forty and needlessly narrow at two hundred,
  and that is what a paragraph was always for. The file list beside them is left
  alone: a path is not prose, and wrapping one would break the thing somebody
  copies out of it.
- **The toolchain's classes are its own, at origin `app`.** `cli-*` rather than
  `sigil-*`: the toolchain is an app, it draws nothing a theme is expected to
  restyle, and it has no business in the vocabulary `FRAMEWORK_CSS` documents.
  The sheet is parsed at origin `app`, which is the later origin, so it beats the
  framework's defaults with an ordinary rule and no `!important` -- and that an
  app sheet can do that is the thing worth proving here rather than asserting.
  It sets colours and attributes only, which is the rule the framework sheet
  keeps for itself and which `test/report.test.ts` pins: geometry stays in props
  where the code that worked it out can see it, and `box-sizing: border-box`
  means a `padding-left` from a sheet is taken _out of_ a width the report
  measured.
- **`render()` takes a builder rather than a tree, because the width is one
  number two things have to agree about.** A diagnostic's message column is a
  _declared_ width, so the caller subtracts from the width it believes the report
  is laid out in while `renderToString()` lays it out in the width `render()`
  works out -- two computations of one number, which is the shape this file
  records over and over as how the two come to disagree. And they can:
  `terminalWidth()` caps at `MAX_WIDTH`, so a caller taking `stream.columns` for
  its width declared a message column for a 200-column terminal inside a grid
  laid out for 100, and since the grid grows to its content what came out was a
  **200-column line** -- nothing truncated, the terminal wrapping it raggedly,
  and nothing to say so. Not reachable from either command, which both asked
  `terminalWidth()`; reachable from the tests, which asked `stream.columns`, and
  from any caller who did the obvious thing. Passing the width _to_ the builder
  makes it unrepresentable rather than a rule to remember, and the type error at
  every call site is what that buys. The width is normalized the way
  `renderToString()` normalizes it, or the builder is handed a number one
  rounding away from the one it is laid out in.
- **A location wider than the terminal keeps its own width, and that is the one
  place a report is deliberately too wide.** The prefix is `nowrap` with no
  declared width, so at a narrow terminal it overflows and the terminal wraps it:
  `a/b/c.ts:1:2: warning:` is 22 columns in a 20-column terminal. That is help's
  own rule for a label -- the grid a string is painted into is as wide as what
  came out, so a name longer than the terminal survives -- and the alternative is
  worse than untidy: `text-overflow` is honoured now, so a bounded prefix would
  be _cut_, and a truncated `file:line:column` is a location nothing can jump to.
  It looks like the width arithmetic failing and is the opposite, which is why it
  is pinned by a test of its own rather than left for somebody to "fix". Wide
  characters really are handled: a CJK path, an emoji message and a combining
  mark all fit, because every measurement goes through `stringWidth()`.
- **The report's tests assert SGR parameters rather than bytes, and strip with
  the library's own `strip()`.** A transition combines what it closes with what it
  opens, so green after bold is `ESC[22;32m` and never `ESC[32m` -- a test
  pinning the latter pins one implementation of the transition rather than the
  claim that something was drawn green, which is the rule the canvas diff's own
  tests already follow. The pattern that reads the parameters back is built from
  the exported `ESC` rather than written as an escape in a character class, which
  is this repo's rule twice over: no raw control character in source, and no
  `no-control-regex` suppression for a formatter to detach from the line it was
  written over. They are asserted against `report.ts` directly rather than
  through `run()`, because a vitest worker's stderr has no `columns` and no
  `isTTY` -- so every render through the CLI comes out at the fallback width with
  no colour, which is the one case that cannot fail. `ReportStream` is an
  interface for exactly that reason. Which is also why it cannot be the whole
  answer, and `output-forms.test.ts` is the other half: what a user's terminal
  gets is what the _binary_ writes, and reaching that means a spawned child rather
  than an interface satisfied in-process.

#### There is no live display in the toolchain, and that is measured

SIG-78 asked whether "a scrolling log with progress underneath" works on the
inline canvas, which is the case the canvas ticket was parked over. The
toolchain turns out **not to be that case**, and the discipline is the one the
build measurement already set: a live progress display for a 180ms build would
be theater, so measure before writing any of it. Every candidate was measured,
and all three say no.

- **`sigil build` is too fast.** 286ms for five hundred commands, and the read
  passes plus the type check are 140ms on this package. There is nothing to
  animate.
- **The type check is too fast, which is TypeScript 7's doing.** It is the one
  step that spawns a compiler, and the native port answers in 97ms here and
  364ms on a fresh scaffold -- most of the second number being process startup.
  This was the best remaining candidate on the theory that a compiler takes
  seconds, and the theory was two major versions out of date.
- **`sigil new`'s install is the instructive refusal.** It was the chosen
  candidate -- the only command where a user waits, and a package manager's
  output is exactly the scrolling log the ticket describes. It fails in both
  directions at once. **Piped**, the manager detects no TTY and says _nothing at
  all_ until it has finished: npm's four lines of output all arrived at 3907ms of
  a 3928ms run, and pnpm's first chunk at 27ms is followed by silence until
  671ms. There is no log to scroll and no progress to report, so a bar there
  would be reporting a number it invented. **Given a TTY** it is worse: pnpm
  drives the cursor itself, writing `ESC[1A` and an erase-display to repaint its
  own progress -- measured off a pty, 21 carriage returns and 82 escapes for a
  fourteen-package install. That is precisely the "write above the region" that
  makes an inline canvas throw its anchor away, and the anchor is the whole of
  how a canvas knows where its top is. The manager already owns a live region;
  a canvas underneath it would be painting into rows something else is moving.

So `stdio: 'inherit'` is the right answer for an install -- the manager's own
progress, unmediated -- and the toolchain renders text. That is a **finding**
rather than a gap: the question the ticket asked has an answer, and the answer
is that this toolchain is not where a live region earns its keep. What would be
is a command that owns its terminal for seconds and knows its own progress, and
none of these three is that. The measurement scripts are worth re-running before
anybody revisits it, because two of the three numbers are facts about other
people's software and will move.

- **A reader that goes away ends a command's output quietly, and the listener is
  on the schema rather than in each command** (SIG-537). `sigil add | head -1`
  exited 1 every time with Node's unhandled-error dump: `head` quits at its
  line, the next write fails `EPIPE`, and an `error` event on a stream with no
  listener is an uncaught exception. `check`, `reference` and `--help` only
  looked safe because their output finishes before `head` closes the pipe; any
  command whose output grows had it. The commands write to `process.stdout` and
  `process.stderr` directly, at about three dozen references, so the guard was
  one `beforeParse` hook on `schema()` in `src/index.ts` that put a listener on
  both streams, and a hook rather than a call in `run()` because the built
  executable never reaches `run()` (the same reason `settings` lives on the
  schema). **It is `main()`'s now (SIG-538)**: `main()` attaches the same
  listener first thing for every app, so the hook and this package's own
  `guardOutput()` are gone, and what `src/index.ts` keeps is the one call on the
  `--version` fast path, which `run()` answers before `main()` exists. A command
  added next year is covered without anybody remembering to. What counts as the
  reader leaving is `isStreamGone()`, the one the terminal's own listener asks,
  and nothing here spells `EPIPE` -- which is also what puts `EOF`, Windows's
  name for the same condition, on the list once for both. Both come from
  `@ttylabs/sigil/output` now. The rest of this entry is as it was written.

  **The behaviour is the runtime's: stop noticing, do not stop the command.**
  Later writes land nowhere, nothing is printed, and the exit code is whatever
  the command's own result was -- `0` for a listing, `1` for a failed `check`,
  never `141`. A command that quits early would have to decide what "early"
  means for a build that is half way through writing files, and the runtime
  made the same call for the same reason. The listener is attached once per
  stream per process and never taken off, unlike a terminal's: a terminal
  outlives a command and a bin does not, and the `EPIPE` for the last write
  arrives after `main()` has resolved.

  **Only the reader leaving is quiet, and the terminal's listener is not the one
  to copy for that.** The terminal swallows every `error` event, which is right
  for best-effort output and wrong here: the first version of this reused that
  listener, and `ulimit -f 1; sigil add > out` -- `EFBIG` -- went from exit 1 to
  **exit 0 over a cut-off file** (round 1). The toolchain's listener throws
  whatever `isStreamGone()` does not call the reader leaving, which is the
  uncaught exception it was before the guard. `guardGone()` was exported for this
  in that first version and is not any more: with a throwing listener it was a
  second, no-op listener, and a published contract of "swallows everything" is
  the footgun that produced the bug. What the listener cannot see is a **short
  write**, which raises no `error` at all -- measured in round 2: `sigil
  reference app > out` under `ulimit -f 1` exited 0 over 1,024 of its 2,276
  bytes, because the document is one `write()`. That is SIG-539, below, and `add`,
  which writes in several pieces, was the case that reached `EFBIG`.

  **A document is written through `writeOut()`, which checks the count** (SIG-539).
  Node writes to a file with one `fs.writeSync()` and throws its return value
  away, so the kernel taking part of a write -- a full disk, `ulimit -f` -- is
  invisible to the stream, and a command that writes once has no second write to
  fail on. Measured on node 24 rather than read: one `writeSync()` of 5,000 bytes
  under `ulimit -f 1` returns 512 and throws nothing, a second call for the rest
  throws `EFBIG`, and node ignores `SIGXFSZ` so the process lives to see it.
  **`src/output.ts` is `@ttylabs/sigil/output` now (SIG-542)** -- `main()` has the
  same one-write shape for `--help`, `--version` and a command's serialized
  output, so the helper moved into the runtime behind a published subpath, and
  this package imports it rather than keeping a copy. What follows is true of it
  wherever it lives. It is that second call: stdout a regular file, write with
  `fs.writeSync()` in a loop on the returned count, and a short write becomes
  `The output was cut off: N of M bytes were written (EFBIG).`, a `CLIError`
  that `main()` renders with exit 1. A write that returns zero is refused rather
  than looped on. `sigil reference app > docs/cli.md` is the case it exists for.
  Every stdout write in `src/commands/` and `src/report.ts` goes through it --
  `writeOut()` for stdout, `writeTo(stream, text)` for the report writers, which
  are handed a stream and so cover `2> log` as well. Round 1 found why routing
  only the documents was not enough: `add --quiet` writes a table and then a note,
  a quiet run prints no note, and so the table was one write with no second to
  fail -- exit 0 over a cut-off listing, and exit 1 as an uncaught stack without
  `--quiet`. "The second write fails by itself" is never true of a command's last
  write. `the commands that write to a stream` in `test/output.test.ts` reads
  every file in `src/commands/` (and `report.ts`, `index.ts`) for a call that goes
  round it, so a command added next year is checked without anybody listing it.

  **Only a regular file takes the new path, and only the real stream.** A pipe or
  a terminal is the stream's, whose queue carries a partial write to completion
  and whose `error` event is `guardOutput()`'s, so `reference | head` is
  untouched (`closed-pipe.test.ts` holds). And a `process.stdout` whose `write`
  somebody has replaced -- an own property, which `vi.spyOn` makes and the
  prototype's method is not -- is a capture, and writing to the descriptor under
  it would bypass the capture. Checked by `Object.hasOwn()`, not by comparing
  functions. The limit of that: a capture that **restores by assignment** leaves
  `write` an own property for the rest of the process (`@ttylabs/sigil/testing`
  does), so an embedding process that ran one gets the old unchecked write
  afterwards. The bin never reassigns it, so it is the cost of not bypassing a
  capture rather than a way for the toolchain itself to be cut off quietly.

  **`--out` was never exposed.** `reference --out` writes through `writeFileSync()`,
  which loops until every byte is out and throws when the next write fails, so a
  limit exits 1 with `EFBIG: file too large, write` (pinned in
  `test/output.test.ts`). **The runtime's own output was not covered here, and is
  (SIG-542).** `--help` and, in a **built** executable, `--version` written to a
  file are `main()`'s, with the same one-write shape (measured: `sigil reference
  --help` is 1,032 bytes and `ulimit -f 1` leaves 1,024 of them, exit 0). They go
  through the runtime's `writeOut()` now and fail the same way, which
  `test/output.test.ts` pins from outside for both executables. The limit above,
  that a capture which restores `write` by assignment leaves an own property
  behind, is fixed for `runCommand()`, which takes it off again when the stream
  held none.

  **"Before any command writes a byte" has one exception, which is `DEBUG`.** The
  hook is the first thing `main()` fires once the schema is built, and a
  `DEBUG=*` trace of schema init (`sigil:init-command`) is written before that.
  Measured: ten debug lines on stdout before any listener exists. No failure was
  reproduced -- the `EPIPE` event arrives after the hook -- so it is a window and
  not a bug, and a debug trace is what a person asks for with a terminal in front
  of them.

  `test/closed-pipe.test.ts` spawns both `src/sigil.ts` and the built
  `dist/sigil.mjs` and **closes the read end itself** the moment the child
  exists, rather than racing a `head`: node has not started yet, so every write
  meets a reader that is gone. The cases that write into a closed stream (`add`
  and `check --tree` into stdout, `check` into stderr) fail on both entries with
  the hook removed; the case where a failing command keeps its own exit code
  does not, since an uncaught `EPIPE` also gives 1, so it pins the rule rather
  than the guard. The `ENOSPC` and `EFBIG` rethrow is an in-process case that
  emits the error on the worker's own streams and takes its listeners off again.
  Not covered, and said so: the close here is before the first write, so it
  proves every write is safe but not that a write racing the close is. Windows is
  unmeasured -- an `EPIPE` there can arrive as `EOF`, which is in the set for
  that reason -- and the three Windows jobs are the check.

### `sigil new`

- **The scaffold's `tsconfig.json` is not boilerplate.** `lib: ["esnext"]` and
  `types: ["node"]` are load-bearing: without them `lib.dom` is included, which
  declares `setInterval(): number` and shadows node's `NodeJS.Timeout`, so an
  ejected spinner fails to compile with `Property 'unref' does not exist on type
  'number'` -- on a component whose source already writes `timer.unref?.()`.
  Nothing about the component is wrong and nothing about it can fix it. Found by
  ejecting into a bare app and type-checking it.
- **`jsx` and `jsxImportSource` are the same kind of line, and they were
  missing.** JSX is the canonical syntax for a template here, and an app that
  wrote its first `.tsx` got TS17004 -- "Cannot use JSX unless the `--jsx` flag is
  provided" -- from its editor and from `sigil build`'s own type check. Adding
  `jsx` alone moves it to TS2875 -- "This JSX tag requires the module path
  `react/jsx-runtime` to exist" -- naming a package a sigil app does not depend
  on, so it is the pair or neither. Both were run against a scaffolded app rather
  than recalled. What they buy on top of the
  build already supplying the same import source to the bundler is _agreement_:
  the editor, the app's `tsc` and the build all say `@ttylabs/sigil`, rather than
  the build being right on its own. A JavaScript app still gets no tsconfig at
  all, which is why the build supplies the import source rather than defaulting
  to what one says.
- **An entry exports a schema and something else runs it, so a scaffold writes
  two files.** `sigil build` _parses_ the entry rather than importing it, because
  importing would run the app -- so the entry can only be a module whose default
  export is the schema. That leaves nothing to start it, which is what `dev.ts`
  is. A single module doing both would need `import.meta.main`, which node added
  in 22.18.0 and 24.2.0 and which is absent on 23 and on 24.0 to 24.1, so the
  floor here (`>=22.19.0`) does not cover it -- the reason is the versions
  `engines` admits that lack it, and not that it is a node 24 feature. The dev runner is deliberately not `src/cli.ts`:
  `cli` is one of the names discovery looks for, and a second entry candidate
  beside the real one is an ambiguity waiting for somebody to delete the wrong
  file.
- **There was a `--link`, and publishing is what removed it.** It pointed a
  scaffolded app at the checkout this toolchain was resolved from, because a
  scaffold that wrote the real version range produced an app that could not
  install while these packages were unpublished. It was always "one line to
  delete on the day the package ships", and a local path in a dependency is the
  kind of thing that keeps working right up until somebody commits it -- so it
  went with the publish rather than staying on as an escape hatch. What it cost
  on the way out is worth keeping: it was **broken**, and only a by-hand install
  could have shown that, since `new.test.ts` deliberately does not install. A
  checkout's packages declare `@ttylabs/sigil` as `workspace:*` between
  themselves, so a manager that installs a local path by _resolving_ its
  dependencies meets a protocol with no workspace to resolve it in, while one
  that _symlinks_ never asks. pnpm's `link:` symlinks and its `file:` resolves;
  npm has no `link:` at all. Exactly opposite -- which is the shape to expect
  from any future "use what is on this machine" flag.
- **A scaffold never names a tool it does not install, and the check for that is
  in the generator.** The linter versions were read off this repository and
  `oxlint` is a devDependency of the _workspace root_ rather than of
  `@ttylabs/cli`, so the lookup answered `undefined`, `JSON.stringify` dropped
  the key, and the app got a `lint` script for a tool nothing installed --
  silently, because a missing JSON value is indistinguishable from one nobody
  wrote. The versions are written down in the scaffold now, as carets rather than
  pins: these are tools whose releases this repository does not track, and
  pinning one hands out whatever was current the day it was written. The app's
  own lockfile is what pins them. **Except** where something else the scaffold
  writes depends on the exact version -- see the entry on a linter being run, below.
- **Where it goes and what it is called are two questions, so they are two
  inputs.** The argument is validated as an npm package name -- it is the app's
  name, and without its scope its `bin` and its directory -- so it can never be a
  path, which made `sigil new ~/projects/my-cli` an error rather than a
  location. It also left an `isAbsolute(name)` branch that could not be reached,
  because the name check runs first and refuses every absolute path: a branch
  that reads as support for a feature and cannot run is the same failure a
  property the layout engine ignores is, one layer along. `--cwd` is the other
  question and the branch is gone. The argument is `[project-name]` rather than
  `[name]` for the same reason -- `name` reads as though a path would do.
- **`--cwd` expands a `~` and does not have to exist.** A tilde only reaches a
  process when the shell did not eat it, which is `--cwd "~/projects"` -- and
  `resolve()` alone would make a directory _called_ `~`, which is the failure
  `paths.ts` already carries an entry for, met from the one place a user hands
  this tool a path to write into. So it goes through `expand()`, the runtime's
  own, rather than a second spelling of it. It is not required to exist because
  the scaffold makes each file's directory as it goes, so naming somewhere new
  is `mkdir -p` rather than an error. The test points `HOME` at a temp directory
  rather than writing to a real one.
- **It asks about what changes the files and works out the rest.** The name, the
  language, and one command versus several have no defensible default for a
  project that does not exist; a linter is a preference and a config file nobody
  enjoys writing twice. Git is just done.
- **What `sigil new` starts is told not to look in the working directory** (SIG-1425). `git`,
  the version asked of pnpm or vlt, and the install are each started by a bare name, through
  `cmd.exe` on Windows, which looks in the working directory first. Each gets
  `NoDefaultCurrentDirectoryInExePath=1` (`spawnEnv()`), on every platform, since nothing else
  reads it. Setting a variable rather than resolving the name with `which()` keeps the shell
  that a `.cmd` needs without quoting a path into it, and covers a shim's own lookup of
  `node`. The cost is that the install's scripts inherit it, so one that runs a file in its own
  directory by bare name is not found on Windows. Not run on Windows before CI.
- **The release workflow keeps the repository token away from code nobody
  reviewed, and it does it without a second job (SIG-418).** It used `@v7`-style
  tags and one job that installs the app's devDependencies and runs them, so a
  moved tag on any action, or any dependency's `postinstall`, ran beside a
  `contents: write` token -- the exposure SIG-356 closed in this repository's own
  workflows. Four decisions, all Chris's, recorded so they are not re-litigated:
  - **Actions are pinned to a commit SHA with a `# vN.N.N` comment**, from the
    `ACTIONS` table in `src/scaffold/index.ts` -- one definition, which the
    workflow's `uses:` lines are built from and the test reads back. The table is
    frozen at scaffold time, so the scaffold **also writes
    `.github/dependabot.yml`** with a `github-actions` entry (weekly, and only
    that: the app's own dependencies are the author's policy). A pin with nothing
    to move it is an app that ages from its first day. The checkout and
    setup-node pins are the ones this repository's workflows use, and the test
    does **not** assert they stay equal: Dependabot moves this repository's and
    nobody else's, so equality would fail every automerged bump.
  - **One job, not two.** SIG-356's build/publish split costs a second job, an
    artifact hand-off and a tar filter, which is too much ceremony for a starter
    workflow. What it buys here is bought in place: the install runs
    `--ignore-scripts` (`npm ci`, `pnpm install --frozen-lockfile`), the checkout
    sets `persist-credentials: false` so the token is not left in `.git/config`
    for a test to read, and `github.token` is passed to the **one** step that
    uses it, in `env`, never in a `run` block and never at job level. vlt takes
    no flag because there is none to take: `vlt install` leaves a dependency's
    lifecycle scripts unrun until `vlt build`, measured on 1.1.1 and again
    on 1.8.2 (the latest then) with a dependency whose
    `postinstall` writes a file. There is **no `NPM_TOKEN`** in
    this workflow -- the ticket was written about the token the release is made
    with, which is the GitHub one; an app that adds an npm publish step should
    give that step the same treatment. What `--ignore-scripts` does not do is
    stop `vitest` and `sigil package`, which are the app's devDependencies
    running as intended: the install is the part that runs _other people's_
    code unasked.
  - **pnpm is the developer's pnpm, exactly.** `sigil new` reads
    `pnpm --version` (from the temp directory, since pnpm reads the
    `packageManager` of the project it is run in and a repository pinned to
    another pnpm answers with that one -- 11.9.0 against 12.21.0, seen on the
    machine this was written on) and writes it as the manifest's
    `"packageManager": "pnpm@<exact>"` and into the install step, so CI runs the
    pnpm that wrote `pnpm-lock.yaml`. SIG-351's major pin followed _this
    repository's_ pnpm, so a developer on 9 or 10 got CI on 12, which holds a
    lockfile to a minimum release age 9 and 10 never checked. Anything that is not
    a plain `MAJOR.MINOR.PATCH` (a failed spawn, a banner, a range) is treated as
    no answer: no `packageManager`, and the install falls back to `PNPM_MAJOR`,
    which is what it did before. `scaffold()` refuses a non-exact `managerVersion`
    rather than write a field pnpm cannot switch to; `isExactVersion()` is the one
    definition. The install is `npm install --global --allow-scripts=pnpm pnpm@...`
    to silence npm 11's `allowScripts` warning.
    Pinned by `what runs with the repository token`, `which pnpm the workflow
    installs`, `the pnpm sigil new reads off the machine` and `the Dependabot
    config` in `new.test.ts`, each sabotaged: an unpinned action, a dropped
    `--ignore-scripts` and a dropped `persist-credentials` each fail one.
  - **vlt is the developer's vlt, exactly, installed with scripts off (SIG-1412).**
    The workflow ran `npm install --global vlt`: whatever was newest that day, with
    install scripts allowed, in the job that holds `contents: write`, where one step
    can change what a later step runs through `PATH`. `sigil new` asks
    `vlt --version` the way it asks pnpm's, the workflow installs
    `vlt@<exact>`, and with no answer it installs `vlt@1` (`VLT_MAJOR`), the
    fallback pnpm has. A major is not a pin: it still takes a new 1.x release, and
    is what a machine without vlt gets. `--ignore-scripts` is on because vlt's
    package has no install script and no dependency (checked on 1.10.1, which was
    installed with scripts off and ran). pnpm keeps `--allow-scripts=pnpm`: 12's
    `preinstall` and `postinstall` are what put its binary in place. There is no
    `packageManager` for vlt, since corepack refuses a manager it does not know,
    so the comment in the workflow says to move the version by hand. npm installs
    nothing.

- **This repository's release refuses a partial set of packages, and the check is
  a script (SIG-1103).** `pnpm -r publish` skips a version already on npm without
  saying so, and `publish.yml` compared the tag with the manifests and nothing
  with the registry. With `@ttylabs/sigil@0.0.1` and `@ttylabs/cli@0.0.1` published
  in September and the other five never, a release at the current versions would
  have published five new packages beside a runtime that lacks the subpaths four
  of them import (`ERR_PACKAGE_PATH_NOT_EXPORTED` for `./i18n`, `./config`,
  `./output` and `./png`). `scripts/check-release.mjs` is what the workflow's
  `build` job runs, before the install: `npm view <name>@<version>` for every
  published package, passing when **none** exist (a fresh release) or **all** do
  (a re-run, where `publish` skips every one) and failing otherwise, naming the
  ones that exist. Decisions, so they are not re-litigated:
  - **A script and not shell in the YAML**, so the logic is a function over an
    injected lookup and `check-release.test.ts` runs it without GitHub or a
    registry; the one test that runs the file as the workflow does puts a fake
    `npm` first on `PATH`. The suite reaches for no network, and an answer that
    changed the day a package was published would not be a failure anybody caused.
  - **The package list is read off `packages/*`, every manifest that is not
    `private`**, the way `the root build filter` reads the workspace, so an eighth
    package joins the check without anyone remembering to. The test compares the
    script's list with its own read of the workspace and, with a synthetic
    workspace, that a private package is left out -- the real one has none to
    leave out.
  - **"Could not ask" is not "not published".** `npm view` is read as three
    answers: exit 0 with a version is there, an `E404` (on either stream, which npm
    has put it on both) is not there, and anything else -- a network failure, a
    5xx, no `npm` -- fails the check. Reading every failure as absence would make
    an outage look like a fresh release, which is the one case the check exists
    to stop. It asks `--registry https://registry.npmjs.org/`, the registry the
    publish step names with the same flag, so the two cannot disagree.
  - **It runs in `build`, not in `publish`, and not again there.** It needs no
    token, and it should fail before the install, the suite and the build. And a
    release that stopped half way -- three packages up, then a network error -- is
    finished by re-running the **failed job**, where `pnpm -r publish` skips what
    is there and publishes the rest. Run again in `publish`, the check would
    refuse exactly that half-published set. Re-running **all** jobs is refused by
    it, which is the cost: the workflow's comment says which to press.
  - **The dist-tag has to agree with the version.** The publish step tags from the
    release's `prerelease` flag alone, so `1.0.0-rc.1` on a release not marked as
    one would have gone out as `latest` and `1.0.0` on one marked as one as `next`.
    A version with a `-` before any `+build` is the prerelease. The flag arrives
    as `RELEASE_PRERELEASE` in `env` and anything but `true` or `false` fails: a
    workflow that stops passing it must not be read as `false`.
  - **No version is changed here**, and there is no root `version` script: a
    bump is a release decision, and the check is what makes forgetting one loud.
    A manual bump of all seven plus this is enough, since the tag check already
    holds every manifest to the tag.
  - **The first release needs names the workflow cannot create itself.** A token
    scoped to named packages cannot create a package, and neither can trusted
    publishing, so the five names that did not exist are created by hand. The
    entry below says how.
  - **What it cannot see.** A version that was published and then unpublished is
    `E404` to `npm view` and can never be published again, so the check passes it
    and the publish fails on it. That is rare enough to be left to the publish.
- **The release authenticates by npm trusted publishing, with no token at all
  (SIG-1117).** `publish.yml` reads no secret. The `publish` job holds
  `id-token: write`, and pnpm 12 trades the job's OIDC token for a publish token
  per package (`crates/publish/src/oidc/` in the pnpm binary does the exchange).
  The token route was dropped rather than kept as a fallback: npm removes direct
  publishing with a granular token in January 2027, and a token that bypasses 2FA
  already lost every account-management right in August 2026 (npm's "About access
  tokens", read 2026-12-12). Decisions, so they are not re-litigated:
  - **The runbook is the workflow's own header comment**, where whoever cuts the
    release reads it: create a never-published name by hand as a `0.0.0`
    placeholder and deprecate that version, add each package's trusted
    publisher with `npm trust github` within the 2 days before the first
    release that uses it (an unused configuration expires), and keep `publish`
    on GitHub's hosted runners, the only ones trusted publishing accepts.
  - **The placeholder is deprecated as soon as npm can read it.** It is `latest` until a
    release that is not a prerelease moves the tag, and a prerelease publishes as
    `next`, so a first release cut as a prerelease would leave
    `npm install @ttylabs/mcp` installing a package with no code. Deprecating
    `0.0.0` makes that install warn. It was chosen over a rule that the first
    release may not be a prerelease, which nothing would enforce. The
    deprecation waits until `npm view` can read the new version, because npm
    accepts a new package minutes before it can be read back and until then
    answers `npm deprecate` with `E404 Not Found - GET
    https://registry.npmjs.org/@ttylabs%2fconfig-xml?write=true` (SIG-1141).
    That was found on the first real run, on 2026-12-13, for
    `@ttylabs/config-xml`, whose publish had succeeded. With `npm view`
    answering as the gate, all five were then deprecated. The gate was seen to
    work that once, not measured against the write path, so the runbook also
    says to run a `404` again.
  - **No `registry-url` on `setup-node`.** It writes an `.npmrc` that
    authenticates with `NODE_AUTH_TOKEN` and sets a placeholder when none is
    given, which a publish could try before the OIDC exchange. The publish passes
    `--registry` instead, the one `check-release.mjs` asks.
  - **The `npm whoami` pre-check went with the token.** There is nothing to ask
    `whoami` about before the exchange, and the exchange happens inside the
    publish. A missing trusted publisher fails that package's publish with npm's
    `404`, after the packages before it went up; the fix is the configuration
    plus a re-run of the failed job, which SIG-1103's check is built to allow.
  - **No GitHub environment.** A trusted publisher can name one, and an
    environment with required reviewers would put an approval in front of the
    publish. It is left out because the release itself is the approval, and
    adding one later means changing every package's configuration to name it.
  - `should read no secret in any workflow` and `should publish by trusted
    publishing, from a GitHub-hosted runner` in `cli.test.ts` hold all of it.
    Sabotaged: a `NODE_AUTH_TOKEN` put back fails both, and `runs-on` moved to
    the self-hosted machines fails the second.
- **"This `uses:` is pinned" has one definition, `unpinned()` in
  `test/workflow.ts`, over three shapes (SIG-626).** `cli.test.ts` held this
  repository's workflows to one regex and `new.test.ts` held the scaffolded one
  to another, anchored differently, and neither had a case for the other forms
  GitHub accepts -- so a `uses: ./local` or a `uses: docker://alpine:3.19`
  passed or failed by what the pattern happened to match. Both read `usesOf()`
  and ask `unpinned()` now; it returns the reason, or `undefined`.
  - **A remote action** is `owner/repo[/path]@<40 hex digits> # vN.N.N`: the
    commit is what is trusted and the comment is what Dependabot and a reader
    see the release by. Unchanged from SIG-356 and SIG-418.
  - **A local action, `./path` or the `$/path` self reference, needs no pin.**
    It is code in the checkout the job is already running, so there is nothing
    to move. An `@ref` on one is **refused**: it reads as a pin and pins
    nothing, so it is a mistake to say so, not a form to accept.
  - **A container, `docker://image`, is pinned by `@sha256:` and 64 lower case
    hex digits, and a tag alone is refused.** A tag can be moved exactly as a git
    tag can, and the examples in GitHub's own syntax reference for `docker://`
    are all tags or no tag at all -- the reference does not mention a digest
    there, so the digest form is the ordinary image reference, which the
    runner hands to the container engine, rather than a documented GitHub
    feature. `image:tag@sha256:...` is accepted, the digest being what decides
    what runs. No `# vN.N.N` comment is demanded: an image has no release of
    that shape to name.
  - Anything else -- a quoted value, a branch, a bare `owner/repo` -- is
    refused rather than guessed at. The repository's own workflows and the
    scaffold's use remote actions only, so neither other shape is exercised by a
    real file; `a pinned uses:` in `workflow.test.ts` is a case per shape,
    including the tag-only container, and each refusal asserts _which_ branch
    refused it. Each branch, each anchor and the digest's length and algorithm
    were sabotaged one at a time and each failed a test; `usesOf()` reads a
    `-` followed by any number of spaces, as the rest of the reader does.
- **Which package manager is a question about the machine, and it used to be
  answered by asking the wrong thing.** It read `npm_config_user_agent`, on the
  argument that a question whose answer is already on the table is not worth
  asking -- and the answer was on the table less often than that assumed. The
  variable is set by the package manager that _invoked_ the process, so running
  the toolchain directly, which is the dev loop and every global install, sets
  nothing at all and the scaffold silently said `npm` to somebody who has not
  used it in years. What _is_ knowable is which ones are installed, which is
  what SIG-48's `which` is for: one installed is not a question, several is a
  real preference that nothing here can infer, and none means a `PATH` this
  cannot see rather than a machine with no package manager on it -- so it says
  `npm`, which ships with node, rather than refusing to finish a scaffold that
  is already written. pnpm is preselected because it is the one somebody went
  and installed on purpose. **Run by `create`, the manager that ran it comes
  first** (SIG-1431): `@ttylabs/create-sigil` passes it in, so `npm create`
  preselects npm over pnpm. `sigil new` itself still does not read the variable.
  A single installed manager outranks it, and `--pm` beats all of it outside a
  workspace (inside one see "`sigil new` in a monorepo"), which is also what makes
  the rule testable: the suite owns `PATH` and hands the command a directory of
  fakes, because asking the machine would make the answer depend on what happens
  to be installed on it -- different on every laptop and on each of CI's nine
  combinations.
- **`new` writes without confirming, and `add` does not, because they are not
  the same risk.** `add` puts somebody else's code into a source tree somebody
  already owns, and the file it would overwrite is by construction one they
  edited -- so it prints a plan and stops. `new` writes into a directory it has
  already refused to touch unless it is absent or empty, so there is nothing to
  lose and nothing a listing could warn about: what it printed was a dozen paths
  under a name the user had just typed, followed by a question with one sensible
  answer. The asymmetry is the point rather than an inconsistency to iron out.
- **Removing the listing took the destination with it, which is the half worth
  knowing.** It was the only thing printing where the project went, and the
  closing `cd <name>` had been wrong since `--cwd` existed -- it is the _name_,
  not a path, so `--cwd apps` told the user to `cd demo` from a directory with no
  `demo` in it. The summary names the directory in full and the `cd` is
  `relative()` from the working directory, so it is `cd demo` in the ordinary
  case and `cd apps/demo` under a `--cwd`. Both go through `displayPath`, which
  is what makes them forward-slashed on Windows -- and is what a test asserting
  a `join()`ed path would get wrong there and nowhere else.
- **A `sigil.json` is written rather than left to the convention.** A scaffold is
  exactly where a project's conventions should be explicit, and it is what stops
  `sigil add` having to guess -- and then print the guess, which is what it does
  when there is no config.
- **The `AGENTS.md` it writes is the block Getting started tells everyone else
  to paste, read out of the runtime rather than copied (SIG-533).** One text for
  an app `new` made and an app somebody pasted it into, so the two cannot be told
  different things. `packages/sigil/docs/agents.md` ships in `@ttylabs/sigil`,
  which this package depends on at its own version, so `src/scaffold/agents.ts`
  resolves it the way any import would and fills the two placeholders the
  website fills. The site's domain is spelled in that module too, because a
  published package cannot import the private website, and
  `should name the site the website is published on` keeps the two spellings one.
  `CLAUDE.md` is one line, `@AGENTS.md`, because Claude Code reads that file and
  not the other. Neither is a question: they are a few lines that cost an app
  nothing, and an agent that never finds the skills is the failure they exist
  to prevent.
- **A full-screen app is something a command does, so it is a question after the
  layout and not a third layout (SIG-279).** "Include a full-screen app (TUI)?"
  follows "Will it have subcommands?", and a multi-command app is then asked
  where it launches from -- `myapp`, whose root `run` opens it, or a command of
  its own, whose name has no default -- and every app that has one is
  asked "Which template syntax?". One TUI per scaffold. The placements are the
  schema's `run` for the app itself and `commands/<name>.ts` for a command, and
  both are the same four lines in `launcher()`. A root TUI is the "`main()`
  dispatches a `run` on the schema" rule in the root `AGENTS.md`, so
  `commands/hello` stays beside it and `myapp --help` is still help; a command
  placement leaves the root with no `run`, so `myapp` shows help as it always did.
  A **single**-command TUI drops the `who` argument and the greeting: a root
  `run` that opened a screen and also said hello would be two programs under one
  name, and `test/app.test` for it only describes itself.
- **Flags: `--tui`, `--no-tui`, `--tui-command <name>`, `--syntax jsx|ui`.** Two
  TUI flags because an option that takes a value must be given one here, so a
  bare `--tui [command]` cannot work. `--tui` is the root and `--tui-command` is
  a command, and **`--tui-command` implies a commands directory**: `askLayout()`
  does not offer the question, since "No, a single command" would otherwise fail
  with the scaffold's own guard after every question had been answered.
  **Refused, before any question** -- `checkTuiFlags()` is the first thing `run`
  does, ahead of the name -- and writing nothing: `--tui-command` with
  `--layout single` (the message names `--layout multi` and `--tui`, because the
  intent is clear and only the spelling is wrong), `--tui` with `--tui-command` (the command used to win
  silently), a command name that is not lowercase letters, digits and hyphens
  starting with a letter or that is on `RESERVED_COMMANDS`, `--no-tui` with any
  of `--tui`, `--tui-command` and `--syntax`, and `--syntax` under `--yes` with no
  TUI flag. A flag that is accepted and does nothing is how a typo becomes an app
  that is not what was asked for. `--syntax` followed by a "no" to the app
  interactively is refused for the same reason, late, because the answer was not
  known earlier.
- **`RESERVED_COMMANDS` is one list: `hello`, `index`, `help`, `completion`.**
  `hello` is the example beside it and `index` is the directory itself. `help`
  and `completion` are the two commands the runtime adds to every app and marks
  `builtIn`: declaring one replaces the framework's, so `myapp help` would open
  the screen and lose its description and `completion` would break shell
  completion install. Those two are everything `@ttylabs/sigil` registers under
  that mark, read off `parser/help.ts` and `parser/completion.ts`.
- **No TUI is the default, and `--yes` takes none, JSX, and the root.** The one
  question whose default is "no": most CLIs are not full-screen apps and one that
  is knows it. `--yes` with `--tui` takes JSX because the ticket said so, and
  because it is the syntax an editor can check.
- **`--no-tui` is how a script that passes every flag but `--yes` opts out, and
  it needed no new parser feature.** The first version had none, on the
  reasoning that the parser gives a flag `false` rather than `undefined`, so an
  unanswered question and a refused one would be one value. That is true of a
  negated twin and was the wrong conclusion: `'--no-tui': { negate: false }` is a
  destination of its own (`noTui`), exactly the opt-out the pairing rule in the
  root `AGENTS.md` describes, and `--tui` stays an ordinary flag. Without it,
  `sigil new foo --js --single --lint none --pm npm </dev/null` (as the flags were
  spelled then), which worked before the question existed, failed with `Cannot prompt for "Include a
  full-screen app (TUI)?"`. A script that passes neither `--yes` nor `--no-tui`
  still meets the question without a terminal and is refused, as it is for any
  other unanswered question; `--no-tui` is how it says it does not want it.
- **The component is in `src/ui/`, never `commands/`, and it is imported inside
  `run`.** `.tsx` is not a route extension and Node cannot import it from source,
  so a component in `commands/` is not a command; and a static import would load
  the renderer for `myapp login`, which has nothing to draw. `runApp` is imported
  there too, for the same reason. The specifier names the file as it is --
  `app.tsx`, `app.jsx`, `app.ts` or `app.js` -- and not `app.js`: **`sigil build`
  does resolve `import('../ui/app.js')` to `app.tsx`**, in rolldown and in the
  app's own `tsc` (measured by editing a scaffolded command and building, and
  pinned by `should resolve a .js specifier to the .tsx` in `new-tui.test.ts`), so
  no build change was needed. The `ui`-tag scaffold is the reason for the real
  extension: it runs unbuilt, and Node does not map `app.js` to the `app.ts`
  that is there.
- **A JSX app has no dev runner, and `dev` builds quietly.** `sigil build --quiet
  && node dist/<name>.mjs`, since Node cannot load a `.tsx` and `sigil build`
  type-checks on the way, so the loop is also the check. `--quiet` because the
  size tables are about 25 lines before every run of the app; a failed build
  still prints its error, which a test pins. `dev.ts` would start a
  schema whose launcher fails on the one thing the app is for, so it is not
  written and `tsconfig.json` does not name it. The `ui` scaffold keeps
  `node dev.ts` unchanged. A JavaScript app with JSX gets `.jsx` and the same
  `dev`, and its `vitest.config.js` carries `oxc.jsx.importSource` -- a
  TypeScript app says it in `tsconfig.json` and vite reads it there, and a
  JavaScript one has no tsconfig. Not done, deliberately: a bundle-only
  `--no-check` dev build, and `jsx: "react-jsxdev"` in the scaffold's tsconfig,
  which would ship file names in the release bundle.
- **The summary says once that the `ui` tag is the build-free alternative, and
  only to somebody who was given JSX.** After the steps rather than among them,
  because it is not a step, on **one line**: the terminal wraps, and a hard break
  at 88 columns is wrong at every other width. The hint is `otherSyntaxCommand()`,
  a command that runs as written -- `sigil new <name> --tui --syntax ui`, or the
  `--tui-command` form, with `--pm`, `--linter`, `--lang` and `--layout` always
  printed (`--layout multi` too: it printed no layout at all, which the test that
  re-ran the hint under `--yes` could not see) -- and not
  `--syntax ui` alone, which is refused under `--yes` and asks the TUI question
  again interactively. The README and the component's header comment print the
  same function's output, and `new-tui.test.ts` reads each form back out of the
  summary and runs it.
- **A script with arguments is spelled per package manager, by `runScript()`, and
  it was measured.** `pnpm run dev -- dash` hands the app `-- dash` on pnpm 12,
  which refuses `dash` as an extra argument, and the `pnpm run dev -- --help` the
  summary printed before this fails the same way. pnpm forwards what follows the
  script name, so its spelling has no `--`; npm and vlt need it, because without
  it a flag-shaped argument is the manager's own (`npm run dev --help` prints
  npm's help). Asked of the managers rather than recalled -- the test runs each
  installed one against a script that prints its `argv` -- since a manager
  changing what it does with `--` is what the spelling depends on. The summary and
  the README both use it, `npm run build` included: it takes no arguments and
  would be right everywhere, but a README that says `npm` under a pnpm app is the
  one place a reader is told which manager to use, so it says the app's own.
  **vlt's spelling rests on a local measurement and CI skips the test that
  re-measures it.** Measured on vlt 1.1.1 (and pnpm 12.18, npm 11.19); the
  workflow installs node and pnpm only, so on all nine jobs the vlt cases are
  skipped by `whichSync()` and pnpm and npm are the ones that run. The CI workflow
  was deliberately left alone, so the gap is recorded here instead.
- **The scaffolded test is the one a TUI author copies, so it asserts on text.**
  It runs the app over `createTestTerminal()`, presses a key, reads the screen,
  and asserts `q` exits `0` and Ctrl-C `130`, and that without a terminal it
  refuses with `runApp()`'s own line. No box-drawing character is asserted:
  `Panel` draws ASCII where `unicodeSupported()` is false, which is every
  Windows CI runner. `new-tui.test.ts` scaffolds every placement, syntax and
  language, builds or starts each, runs it piped, and runs **its own test
  suite** -- the one claim about the scaffold that is not a claim about text.
- **The component is the file an author copies, so it is written to look
  hand-made, and a test holds it to the repository's formatter.** The first
  version spliced the `keyHelp(...)` object into the return at the wrong depth
  and wrote one line over 100 columns. The footer and the status are now
  constants built before the `return`, so the screen is only structure, and
  `new-tui.test.ts` runs `oxfmt --check` over `src/**` and `test/tui.test.*` of
  every variant under the repository's own `.oxfmtrc.json`. The scaffolded test
  orders its imports the way that config does (relative first), because oxfmt
  moves a comment with the import under it and a header comment above the
  packages would otherwise end up between two of them. `test/app.test.*` is the
  older file, has the other order, and is left alone.
- **The footer is sized from what is beside it, it follows a resize, and the
  status cannot wrap.** The first version gave `keyHelp()` `terminal.width - 24`,
  a number that stood for `selected: Settings` and its padding and was wrong at 30
  columns, where the status wrapped onto a second line. The width function is now
  the terminal less what the status says _now_ and the bar's padding and margin,
  measured with `stringWidth()` and not `.length`, since an item named in a script
  that takes two columns a character is measured short by the second and the
  status is pushed off the row (a test swaps in such a name and runs the
  scaffold's own test). **The width follows a resize** because it is read from a
  signal: `keyHelp()` calls the function inside an effect that runs again only
  when something it read changes, and `app.terminal.width` is a plain number, so
  the first revision kept the width the first frame was drawn at -- 60 to 22
  columns lost the status entirely. The size is a `State` fed by
  `input.onResize()`, the pattern `keyHelp`'s own `width` documentation showed
  until SIG-311, which made a footer given no `width` fit the box the layout
  gives it and refit on a resize. The scaffold still passes one, which still
  works -- an explicit width is honoured exactly as before -- and dropping it for
  `keyHelp(input)` and a status that keeps its width is a change to the generated
  text of its own. The unsubscribe it returns goes to `onCleanup()`: the file is copied into
  components that mount and unmount, and what is attached is put back. No test can
  observe a leaked listener (a disposed router stops dispatching either way), so
  the generated text is what is pinned.
  `.chosen` is `white-space: nowrap`: a status with no room is clipped and does
  not take a second row, which a test provokes at 16 columns and which fails
  without it. It once carried `flex-shrink: 0` too; nothing failed with that
  removed, so it went rather than stay as a line nothing holds up. The scaffolded
  test chooses the longest item at 30 columns, then at 60 and resized to 22.
- **The scaffolded "refuses without a terminal" test pins `process.stdin.isTTY`
  rather than trusting the runner.** Its refusal comes from `runApp()` seeing no
  terminal, and a runner that hands its own down would open the real app and wait
  for a key. Measured on a real pty: with the pin the test body refuses with
  exit 1 and without it the app opens and hangs. A vitest worker cannot show the
  difference -- its streams are always pipes -- so no sabotage inside the suite
  can reach it, and `new-tui.test.ts` pins the source instead.
- **The renderer-not-loaded probe uses `module.registerHooks()`.** `module.register()`
  prints DEP0205 on Node 26 (measured), and `registerHooks()` is synchronous, in
  the loader's own thread, and there from 22.15, under the 22.19 floor. The test
  asserts the warning is absent from what the probed run printed.
- **The scaffolded tests keep vitest's 5-second default, and `new-tui.test.ts`
  gives its own runs of them 30 (SIG-426).** A Windows runner once timed out the
  scaffold's `describes itself` at 5 seconds, and the time was the harness's.
  `link()` made `@ttylabs/sigil` a junction to the workspace then, vite followed
  it to a path with no `node_modules` in it, and vitest transforms whatever is not
  under one -- so every module of the runtime went through vite, in every app.
  Measured over the same app: with the junction `describes itself` took 72 ms and
  half the run was transform, and node's own loader received none of the
  runtime's modules; with `@ttylabs/sigil` copied under a `node_modules`, as an
  install puts it, node loaded all 73 and the test took 14 ms. The Windows log
  said `transform 64%`. So the budget was raised where the cost is, as
  `--testTimeout=30000` in `OWN_SUITE` (`test/own-suite.ts`), the argv both
  `new-tui.test.ts` and the guides' `$ npm test` steps run an app's suite with,
  and a new app gets no timeout it does not need. Thirty is six times the default
  and inside the 180 seconds the variant test gives the whole app. Raising it in
  the scaffold instead would put a number in every new app to pay for how this
  repository links them. SIG-431 replaced the junction with an installed copy
  (below), which takes the transform away; the budget was left where it is,
  because it costs a passing run nothing and no Windows run has yet shown the
  default is enough without it.
- **A JSX component behind a command is loaded by the test's own import, and the
  harness runs every app against an installed copy of `@ttylabs/sigil`
  (SIG-431).** SIG-426 found it trying the copy above: the two JSX variants at a
  command failed their own `refuses without a terminal` with `Unknown file
  extension ".tsx"` and `.jsx`, once the runtime was under a `node_modules`.
  `runCommand()` runs the real `main()`, which routes to `src/commands/<name>`
  through `import()`, and with the runtime left to node that is node's: it strips
  the command's types, loads it, and then cannot load the component the command
  imports, because node does not compile JSX. With the junction, vite had made
  that `import()` its own and compiled the `.tsx`, so the harness passed a test
  every installed app failed. The root placement was never affected, because its
  test imports `src/index` directly and vite compiles what that imports.

  The fix is the option the user settled on: `main()` and so `runCommand()` take
  `importModule`, and the scaffolded `tui.test` for a JSX component at a command
  passes `importModule: (url) => import(url)`. Written in the test file, that
  `import()` is vitest's, so the command module and everything it imports go
  through vite. Measured, not assumed: a variable specifier in a vite-transformed
  file is vite's import, and it takes the `file:` URL the parser hands it, in the
  installed-copy repro and in `new-tui.test.ts`. The parser side is "`importModule`:
  one call's way of importing what the app declared" in
  `packages/sigil/src/parser/AGENTS.md`.

  **Only that variant passes it.** The root placement's component is imported by
  `src/index`, which the test imports, so vite already compiles it; a `ui`-tag
  component is a module node imports as it is, which is that syntax's whole
  point. Passing it there too would be an option that changes nothing in a file
  an author copies, and the comment it needs ("this is for JSX") would be false.
  `should hand runCommand() the test's own import only for JSX behind a command`
  pins all twelve variants of the text.

  **The harness installs.** `installSigil()` (`test/installed-sigil.ts`) copies
  `@ttylabs/sigil`'s `package.json` and everything its `files` names under a
  `node_modules`, and both readers use it: `new-tui.test.ts` makes one copy per
  file and links every app's `node_modules/@ttylabs/sigil` to it, and the guides'
  apps (`guides.ts`) each get a copy of their own. A link to a copy under a
  `node_modules` is how pnpm installs every package, and it is what decides the
  question: vite resolves the link and finds `node_modules` in the path, so node
  loads the runtime as it does for a user. One copy for the file rather than one
  per app because an app is about a hundred entries when its test ends and a copy
  is about five hundred more, every one new to a Windows runner's scanner, which
  is the removal SIG-426 had to budget for; a link costs the removal one entry.
  The guides are two apps, so the simpler per-app copy costs nothing there. Every
  variant runs against the copy, since nothing a junction exercised is a thing an
  installed app does. **Sabotage:** with `importModule` taken out of the
  template, the full variant test fails on exactly the two JSX-at-a-command apps,
  with `Unknown file extension ".tsx"` and `".jsx"`; with the junction, it passed.

- **The two prompts that take typed text refuse what they cannot use, at the
  prompt, and suggest nothing.** Enter on an empty project name used to submit,
  fail, and end the run; the TUI command's name was pre-filled with `dashboard`
  as both a default and a placeholder, so Enter made a command nobody chose, as
  `my-cli` suggested a name nobody had. Both are `textPrompt()`'s `validate` now, which
  shows the reason under the field and does not submit, so the answer is typed
  into the same prompt. The text is whatever the same functions the argument goes
  through say -- `nameProblem()` and `commandNameProblem()`, which answer `A name
  is required` and `A command name is required` for empty or blank, so there is
  no second spelling of either for the prompt to disagree with. The name prompt also
  asks whether the directory it would make (under `--cwd`, which is why `run`
  works out the parent first) already exists and is not empty, because that is
  knowable the moment the name is. The run was already refused for it, straight
  after the name; what the prompt buys is correcting the name in the same field
  instead of losing the run and starting over. One `dirProblem()` builds the
  message for the prompt and for the check after the answer, which a name that
  came as an argument still needs, having never met the prompt. `--cwd` is
  checked the same way, before the first question: a `--cwd` that is a file, or
  under one, was `ENOTDIR` from the first `mkdir` after every answer; it is refused
  by name now, by walking up to the nearest part that exists. `DEFAULT_TUI_COMMAND`
  is deleted: `--yes` does not reach the question, since `--tui-command` is how a
  non-interactive run names it, so nothing else needed a default and a constant
  nothing reads is the dead property this file keeps recording.
- **A newcomer picks between "JSX" and "Sigil UI template", and the `--syntax`
  value stays `ui`.** "The ui tag" names a function a reader has not met. The
  prompt's label, the `--syntax` description, the summary hint, the scaffolded
  README, the component's header comment and the docs written for this ticket say
  "Sigil UI template", with "(the `ui` tag)" beside it where the reader may meet
  the function next. The flag and its choices are unchanged, so no script breaks,
  and the framework's own docs, where `ui` literally is the tagged-template
  function, keep calling it the tag.
- **`--lang`, `--layout` and `--linter` replaced `--js`, `--single` and `--lint`,
  because a flag cannot say "TypeScript", and because a rename should be a rename.**
  A declared flag is `false` when it is absent, so "not passed" and "TypeScript,
  please" were one value, and only `--yes` could skip "Would you like to use
  TypeScript?" -- for somebody who had already answered it with
  `--tui-command dashboard`. `--single` was the same shape for "several commands".
  An option with a value says it either way, the way `--pm` and `--syntax` do:
  passed is answered, absent is asked, `--yes` takes the default, and a value that is
  not one of `LANGUAGES` or `LAYOUTS` is judged by `choices` before the first
  question. `--layout [layout]` takes the `[layout]` hint and not `<layout>`, which
  would make the option itself required. `--tui-command` still implies `multi` when
  `--layout` was not passed; `--layout single` beside it is refused before any
  question, naming `--layout multi` and `--tui`, and `--layout multi` beside it is
  redundant and not an error. `--js`, `--single` and `--lint` were removed outright,
  with no alias and no deprecation: the package is pre-1.0 and the ask was a change.
  The other-syntax command always prints `--lang` and `--layout`, `ts` and `multi`
  included, because the hint reproduces the answers and a reader who runs it should
  be asked nothing it can say. That was a real hole: the multi layout printed no
  layout at all, and the test that re-ran the hint did so under `--yes`, which fills
  in whatever is missing. It is re-run without `--yes` and without a terminal now,
  for every placement, syntax and language, where a question left open is refused as
  `Cannot prompt`.
- **The toolchain refuses unknown options, and it is the rule for every command.**
  It was the trap in the entry above: with `allowUnknownOptions` on, a script that
  still said `--js` or `--lint eslint` took the removed name as a value, got the
  default, exited 0 and said nothing -- measured, on `--js`, `--js=true`, `--lint
  eslint` and `--lint=eslint` alike, and true of every mistyped option of every
  command. Chris chose refusing them toolchain-wide over a hidden flag that throws a
  custom message. Now `--js` is `Unknown option "--js"`, and `--lint eslint` and
  `--lint=eslint` are `Unknown option "--lint". Did you mean "--linter"?` (the
  parser's suggestion, which is why no custom message was written), `sigil build
  --outt x` is `Did you mean "--out"?`, and nothing is written.

  **Checked before it was flipped**, because the setting would break anything that
  relied on an undeclared option passing: every `argv.<name>` each command reads is
  an option or argument it declares (`add`: `components`, `dir`, `force`, `yes`;
  `build`, `package`: `dir`, `commands`, `entry`, `external`, `name`, `out`, `bin`,
  `clean`, `shake`, `sourcemap`, and `package`'s `target`, `runtime` and `sign`;
  `check`: `dir`, `commands`, `entry`, `tree`; `reference`: `dir`, `entry`, `out`,
  `json`, `check`; `new`: all of it), the global `--help`, `--version` and `--quiet`
  are the framework's own, `help` and `completion` take a command and a shell, and the
  completion script is static, so it calls nothing back. No command passes argv
  through to another tool, and the repository's own invocations (package scripts,
  the scaffold's, the release workflow) use only declared options. The suite agreed:
  flipping it failed no existing test. The committed command surface and the reference
  were regenerated for the `--layout` rename, which is what changed them, and not for
  this.

  **Where it is set matters, and it took a measurement to find out.**
  `allowUnknownOptions` passed to `main()` from `run()` refused in `node src/sigil.ts`
  and **nowhere that ships**: the built toolchain's executable is generated -- it
  calls `main({ schema })` and never reaches `run()` -- so a setting passed there
  never arrived (measured: `dist/sigil.mjs build --outt x` ran on to "No
  package.json"). It first rode the schema's own `beforeParse` hook, which fires
  before argv is walked and replaced `state.settings` with a copy, because `parse()`
  kept the settings object its caller passed and writing the flag onto it left it
  set for a later `main()` that reused the object. That was a workaround for the
  schema having no place for a setting, and SIG-333 gave it one: the toolchain's
  schema now says `settings: { allowUnknownOptions: false }`, the hook and its copy
  are gone, and `main()` merges into a new object, so the copy has nothing left to
  protect. `unknown-options.test.ts` still pins the properties the hook was
  written for -- the flag lands on the parse, the caller's object is untouched and a
  later parse reusing it is not refused -- and the built-executable refusal in
  `new-tui.test.ts` is the one that fails if the schema stops carrying it
  (checked by deleting the line and rebuilding: eight tests fail, that one among them).

  Any app built with `sigil build` is in the same position and now has the same
  door: `Schema.settings` is carried, a `main()` call's `settings` are not. The
  toolchain's rule is still its own rather than something `sigil build` gives
  every app -- an app opts in by declaring it.

- **`--lint` is `--linter`, and each choice's default is defined once.** `--lint`
  was renamed for the noun, outright and with no alias, as `--js` was. A finding from
  the same change: because an undeclared option lands on `argv.<name>`, `--linter
  eslint` worked even where the option was not declared, so a test that only passes
  the flag proves nothing about the declaration; the `choices` refusal and the
  `--help` text are what do.

  `DEFAULTS` in `new.ts` is the one list of what `--yes` takes -- language, layout,
  linter, template syntax and whether to include a full-screen app (`tui`, `false`) --
  and every menu and confirmation is handed its entry from it: `value:
  DEFAULTS.layout` on the menu, `default: DEFAULTS.tui` on the confirmation, so the
  highlighted entry and the value `--yes` takes are one definition. **What the test
  proves and what it cannot:** `new-defaults.test.ts` moves `DEFAULTS` -- it is a plain
  object -- to values that are not the real ones, none of them a first row, and
  asserts every menu and confirmation was handed the moved value and that `--yes`
  returns it. That is what tells the constant from a literal: `value: 'oxlint'`
  passes with the real defaults, because it is the same string, and fails with these.
  It cannot show that a real menu _highlights_ what it is handed; that is `select()`'s
  contract -- `value` starts highlighted and beats `initial` -- pinned on a non-first
  row in `@ttylabs/sigil`'s `prompt-value.test.ts`, and no real default is a
  non-first row, so nothing end to end can tell `value` from nothing at all. The
  package manager is the one default that is not a constant -- it is whichever
  installed manager `askManager()` prefers -- and is defined there.

- **The scaffold writes no `"crashes"` line, and says where it is instead
  (SIG-824, 2026-12-05).** `sigil.json` is `{ "components": ... }` and nothing else:
  JSON cannot carry a comment, so a line holding the default would read as a choice
  the author made. A new author learns that a built app hides a crash's details, and
  how to see them, from one sentence in each of two files: the generated `README.md`
  (in `readme()`, beside what `build` makes) and the generated `AGENTS.md`, which is
  `packages/sigil/docs/agents.md` and so says it to a reader who pasted the block
  as well. Nothing is asked, which is the stance `Settings.crashes` was added with.
  `should say where a crash is shown instead of writing a crashes line into
  sigil.json` holds all three.

- **A scaffolded linter is installed and run, because a config file that exists
  proves nothing (SIG-1109, 2026-12-12).** The audit scaffolded every linter and ran
  `npm run lint` on the app it had just written, and two of the three (oxlint was
  fine) did not pass while linting what they said they linted. eslint's config was
  `js.configs.recommended` and nothing else: `process` was `no-undef` in the app's own
  first command, and a flat config reads `.js`, `.mjs` and `.cjs` only, so a `.ts`,
  `.tsx` or `.jsx` was never matched -- `eslint --print-config` answered
  `undefined`, and `const unused = 1; debugger;` in `hello.ts` exited 0. biome's
  script was `biome check .`, which runs the **formatter**, whose defaults are tabs
  and double quotes where the scaffold writes two spaces and single quotes; it
  failed on `tsconfig.json`, `src/index.ts`, the workflow and the sorted-imports
  rule on the full-screen app's test. Each was a green suite over a failing app, because `new.test.ts` reads
  text and says so. `new-linters.test.ts` installs each linter from the registry
  into a scaffolded app and runs its `lint` script twice: on the app as written,
  which has to pass, and again with a `debugger;` in a file of each extension the
  language writes, which has to fail **naming each one** -- the second half is what
  says a config matches files and is not merely quiet. Sabotaged both ways: the
  config with no globals fails every eslint case, with `typescript-eslint` removed
  fails the TypeScript ones on a parse error, with the match narrowed to `.js`
  passes the first half and fails the second on `defect.jsx`, and with Biome's
  formatter settings removed fails every biome case.

  **The config.** eslint's is `defineConfig([{ ignores: ['dist'] }, js.configs.recommended,
  (TypeScript: tseslint.configs.recommended), { files: every extension,
  languageOptions: { globals: globals.node, parserOptions: { ecmaFeatures: { jsx:
  true } } } }])`. `globals` is a dependency of both languages. It is the
  non-type-aware set on purpose: type-aware rules need a `parserOptions.project`
  that a scaffold would have to keep in step with the tsconfig. biome keeps
  `biome check .`, so the formatter is on and the scaffold is written to pass it:
  `indentStyle: space`, `indentWidth: 2`, `lineWidth: 100`, `quoteStyle: single`,
  `trailingCommas: es5` (the `ui` templates close a call's last argument without
  one), `json.formatter.expand: always` (what `JSON.stringify` writes, where
  Biome collapses an array that fits -- `tsconfig.json`'s `lib`, `types` and
  `include`) and `yaml.formatter.quoteStyle: single` (Biome formats YAML, and the
  workflow and dependabot file are single-quoted). Import sorting is **off**
  (`assist.actions.source.organizeImports`): the scaffold's imports are in this
  repository's oxfmt order, which `should write a component and a test that are
  already formatted` holds the templates to, and Biome sorts packages before relative
  paths and carries a comment above the first import with it -- so the choice was
  re-sorting every template and breaking that test or leaving Biome's sort out, and
  an app with no formatter of its own is better off with the second than with
  templates in an order the repository's own tooling rejects. (The first attempt
  re-sorted the full-screen app's test and was caught by exactly that test.)
  `linter.rules.recommended` is not written: it is the default, and 2.6
  prints a deprecation notice for the field. Biome is **pinned exactly** and the
  `$schema` URL is built from the same constant, so the file names the version
  that is installed -- a caret installed 2.6.10 under a file that said 2.0.0, and
  Biome noted the mismatch on every run.

  **An eslint TypeScript app is written with TypeScript 6, not this toolchain's 7.**
  Found by installing it: `typescript-eslint` declares `typescript: >=4.8.4
  <6.1.0`, so `npm install` stops with `ERESOLVE`, and where the pair is forced
  (`--legacy-peer-deps`) eslint stops with "typescript-eslint does not support TS
  7.0". TypeScript 7 is the native port and has no JavaScript API until 7.1.
  `ESLINT_TYPESCRIPT` is therefore `6.0.3`, the newest it accepts, for
  `--linter eslint --lang ts` alone; every other combination keeps the toolchain's
  own. The way Microsoft's announcement gives for running both -- `typescript` as an
  npm alias of `@typescript/typescript6` beside a `@typescript/native` -- was
  refused: that package ships `tsc6` and not `tsc`, and `sigil build`'s type check
  resolves `typescript/package.json`'s `bin.tsc`, so the build gate would have gone
  quiet for the one app that took it. It is also a spelling every manager handles
  differently. A TypeScript 6 app type-checks, builds and passes its own tests
  here, measured on a full-screen app. **Move it when `typescript-eslint` reads 7.1**:
  `should never write typescript-eslint beside a TypeScript it cannot read` is
  what says the pair is wrong, and it asks the manifest and not the registry, so
  it will go on passing after the registry has moved on.

  **Which are pinned.** `typescript-eslint`, `globals`, `typescript` and Biome are
  exact; `eslint`, `@eslint/js` and `oxlint` are still carets, for the reason the
  entry above gives. The line is whether something else the scaffold writes depends
  on the exact version: Biome's schema URL, and the three an eslint TypeScript app
  needs written against one another. It is not a change to the rule that nothing
  else is pinned.

  **The test's gate.** A real install needs the registry, which nothing else in this
  package does, so it runs on the **Linux jobs in CI** and anywhere else when
  `SIGIL_TEST_LINTERS` is set, and skips on Windows whatever is set, where `npm` is a
  `.cmd` node will not run without a shell and the scaffold's output is the same.
  It is `describe.skipIf`, so a run says it skipped. Twenty-two cases -- the three
  linters, both languages, a plain app, the full-screen app in JSX and in the `ui` tag,
  and a pnpm and a vlt app for Biome, which formats the workflow -- take **8 to 20 s**
  in all against an empty npm cache, concurrent, which is why it is not behind an
  opt-in alone. The manifest is cut to what the lint reads before the install
  (`@ttylabs/*`, `vitest` and the manager's pin are dropped), the npm cache is a
  directory of the test's own, and nothing is written to the developer's. **What it
  costs:** it installs what the caret ranges resolve to on the day, so a new
  `eslint` rule that flags a template turns `main` red -- and the publish workflow's
  `pnpm test` with it -- with no commit to blame. That is deliberate (a new app
  installs the same) and is the thing to reconsider if a release is ever blocked by
  it: pin what the test installs, or leave it out of the publish job. The vlt case
  installs with npm and so writes no lockfile of its own: the test writes a compact
  `vlt-lock.json` beside the manifest, which is what vlt writes and what Biome
  formatted (found in review; `!vlt-lock.json` is in `files.includes`, since Biome
  leaves npm's and pnpm's lockfiles alone and not vlt's). Each defect file has a name
  that is not a prefix of another's, because `defect.ts` is inside `defect.tsx`.

  `releaseWorkflow()`'s docblock said the runtime is named in `sigil.json`, which
  is the opposite of what the scaffold does and of what the entry about
  `package.runtime` above records: the workflow names `--runtime bun` on its own
  command line, because CI cannot be asked. The `package` script's comment in the
  manifest said the same wrong thing and was corrected with it.

### `sigil new` in a monorepo (SIG-1430)

Run in a workspace, `new` makes a package of it. The root is found by the walk
`package-manager.ts` already has, shared and not copied, so `new`, the install
line `checkRuntime()` prints and the build agree on where a workspace starts.
That made a `vlt.json` with `workspaces` a workspace root for all of them. Any
`pnpm-workspace.yaml` is one too, one holding only settings included;
`--no-workspace` is the way past. Outside a workspace the same answers write the
same bytes and print the same summary as before this, except that nothing runs
`git init` inside a repository.

**The member globs were measured, not recalled** (pnpm 12.29, npm 12.2.3, Bun
1.5.0, vlt 1.10.1). All four ignore a trailing `/` and a leading `./`, and a
wildcard names no dot directory and no `node_modules`. A `!` glob excludes
wherever it stands, except that npm, Bun and vlt let a later glob naming the
directory itself put it back. vlt's `**` stops at a package. Braces and classes
are not evaluated: membership is then "unknown", which is said, and the file is
not edited. vlt reads `vlt.json`, then `package.json`, then
`pnpm-workspace.yaml`, and `vlt install` may itself move `package.json`'s list
into `vlt.json`.

**`pnpm-workspace.yaml` is edited by adding one line, and there is no YAML
parser here.** `yaml` is a devDependency only, and re-printing a document risks
its comments. The reader takes a block list, reads but does not edit a list on
one line, and refuses anchors, aliases, tags, merge and explicit keys, two
documents, lone carriage returns and anything indented further; what it does not edit is printed as the line to add.
The tests check each edit against `yaml`. The edit is atomic, read back, and
undone if the directory is still not covered. It happens after the files are
written, so a scaffold that fails never has a workspace file to restore, and
everything that can be refused is refused before either.

**Nothing is guessed without a terminal.** `--yes` takes a directory the globs
cover, or the only place a `dir/*` or `dir/**` glob offers when run at the root
or inside a package, and never `cli/`. Without `--yes` a run with no terminal
does not edit the workspace file. npm, Bun and Yarn
are refused where `package.json` has no `workspaces`: the root is another
manager's, and adding the list would give the repository a second one. A manager
nothing names is asked about, and
under `--yes` refused when several are installed. A directory a `!` glob
excludes is refused as soon as it is known, before the other questions, and at
the prompt when it is typed there, and is never one of the places offered; the
glob is not removed. `--dir` and `--cwd` are taken
at their word, inside another package included; only the offered places avoid
that. `--pm` accepts `bun` and `yarn` only to name what a workspace uses.

**Three names.** The package name may be scoped. The directory and the bin are
it without the scope, and `--bin` changes the bin, which is asked about only
when it would be `cli`. The bin names everything a user types or a file is
called after (the schema, `dist/<bin>.mjs`, tests, config); the package name is
the manifest's `name` and the titles of `README.md` and `AGENTS.md`. The reserved
`extension` names are a rule about the bin.

**What a member is not given.** No repository, no `packageManager`, no
`.github/`, which GitHub reads only at the root, and no linter setup when the
root has a linter's or a formatter's config, unless `--linter` was typed. A
typed `biome` under a root `biome.json` or `biome.jsonc` gets `"root": false`,
whatever other linter's config is beside it.

**The install is one, at the root.** Yarn is never run, so its commands are
unmeasured, and Plug'n'Play is refused. A package that did not become a member
is not installed. A standalone project inside a workspace needs help from two
managers: pnpm installs with `--ignore-workspace`, and vlt installs the outer
root unless the project has a `vlt.json` of its own, so it is given `{}`.

The four real managers were run by hand against packed tarballs: install, dev,
type-check, test, build and a `workspace:` dependency on a sibling. The suite
needs no network and no manager: `new-workspace.test.ts`.

### The registry: what `sigil add` copies

- **`sigil add` is an eject, not an install, and that is the divergence from
  shadcn worth stating.** There, nothing is installed and copying is the only
  way to get anything. Here the components ship in `@ttylabs/sigil/components`
  and work with no toolchain involved, so nobody needs `add` to use a spinner.
  The ladder is: theme it with a class, which covers colour and attributes and
  keeps upgrades; override a prop at the call site for one-off geometry; eject
  it when the _structure or behaviour_ has to change, which the cascade cannot
  reach. Only the third costs the component's upgrades.
- **The registry ships in the runtime rather than in the toolchain.** An app
  depends on `@ttylabs/sigil` at an exact version, so the source it ejects
  always matches the API it is ejected from. `@ttylabs/cli` is a devDependency
  on its own version line, and a copy of `spinner.ts` there could be a release
  ahead of the runtime the app actually imports -- which is a component that
  compiles against nothing the app has.
- **The package has to carry sources, because `dist` is not one.** `files` was
  `["dist"]`, so the published package contained no component source at all and
  `add` had nothing to copy. `dist` cannot stand in for it: it is bundled,
  minified, and chunked by something other than module boundaries, so there is
  no `spinner.mjs` in it -- and if there were, minified output is not a thing
  anybody wants in their source tree. `registry/` is generated by
  `packages/sigil/scripts/generate-registry.mjs` during the build, shipped, and
  _not_ committed: it is derived from `src/components/` in full, so a committed
  copy would be a second spelling of those files with nothing keeping the two in
  agreement.
- **The import rewrite does not depend on where the file lands, which is what
  lets it happen at build time.** `../element/index.js` becomes
  `@ttylabs/sigil/element`, read off the tsdown entry map -- the mapping this
  package already writes down twice and `test/exports.test.ts` already keeps in
  agreement. A _sibling_ import goes to that sibling's own subpath --
  `./mount.js` is `@ttylabs/sigil/components/mount` -- rather than to a copy of
  the sibling, so ejecting a spinner does not drag `mount.ts` along: what those
  siblings export is public API, and the point of ejecting is to own the
  component rather than the plumbing under it. It was `@ttylabs/sigil/components`
  until SIG-330 gave every component a subpath, and an ejected spinner importing
  the barrel loads every other component to draw itself, which is more than the
  built-in spinner it replaced; "A subpath per component" in
  `packages/sigil/src/components/AGENTS.md` has the figures. Both halves together mean
  what ships is byte for byte what lands in the app, so **`add` is a copy anybody
  can audit rather than a transform they have to trust** -- and the generator
  fails the build if a relative specifier survives or an entry imports something
  no published subpath answers for.
- **No seed entry has a `registryDep`, and the field exists anyway.** Every
  import a built-in makes is answered by a published subpath, so there is no
  file to drag along -- which means that machinery ships exercised by nothing in
  this repo. It is in the manifest because a third-party registry will have
  them, and a shape that only describes the easy case is one somebody else
  discovers to be wrong.
- **`add` resolves the registry from the app, never from the toolchain.** That
  is the other half of shipping it in the runtime: `@ttylabs/cli` is a
  devDependency on its own version line, so reading a registry out of its
  dependencies would eject a component a release ahead of what the app imports.
  Resolution goes through the package's `package.json` subpath, which every
  package publishes and which answers wherever the files actually live --
  resolving the package's _main_ would import it, which is a registry running
  code in order to be read.
- **The plan is worked out before anything is written, and the showing and the
  doing read the same one.** `add` puts code from somebody else's package into a
  source tree, so what it will write is printed first. Two walks that agree for
  now is how the printed plan and the written files come to differ, so there is
  one `planAdd()` and `apply()` only writes what it is handed.
- **A file already there stops the run rather than being overwritten.** `--force`
  is the way past it and the message says so, because the thing being overwritten
  is by construction a file somebody edited -- that is what ejecting is for.
- **`add` with nothing named lists, and the listing argues against itself.** "What
  can I add" is the question somebody has at that moment, and an empty usage line
  does not answer it. What the listing says is that most customization needs no
  copy: a built-in is restyled with an ordinary rule against the classes it draws
  with. The same note is printed at the moment of ejecting, naming the classes
  that entry draws with -- a tool that leads with copying teaches people to fork
  what they could have themed.
- **One registry per call.** Two in one plan means two `registryDeps` namespaces,
  and a dep that resolves in one and not the other is a failure nobody could
  read. Refused with the instruction rather than resolved by guessing which
  namespace a name belongs to.
- **A missing entry the user typed is their typo; a missing `registryDep` is the
  registry's bug.** They are reported differently and deliberately: the first
  lists what the registry does have, and the second says the registry is wrong,
  because the user never typed that name and telling them it is unavailable
  would be blaming them for somebody else's manifest.
- **An entry is looked up by `registryEntry()`, which answers for own
  properties only, and what it finds is checked before the plan reads it
  (SIG-435).** `entries` is a parsed object, so `entries['constructor']` is
  `Object` and `entries['toString']` a function -- truthy, no `registryDeps` --
  and `sigil add constructor` printed `Error: entry.registryDeps is not
  iterable` where `sigil add nope` listed what the registry has. The same lookup
  reads an entry's own `registryDeps`, so a registry naming `constructor` as a
  dependency got that message instead of the "bug in the registry" one. It is
  one function that `planAdd()` and the `classes` read in `commands/add.ts`
  both call.

  `Object.hasOwn()` was chosen over the other valid shape, a null-prototype
  table built at load, which is what the parser's registries are. A
  null-prototype copy keeps `__proto__` as an own key too -- there is no
  inherited accessor to hit, so assignment and `Object.assign()` both create it
  -- and so does `JSON.parse`'s own result; only a copy into a **plain** `{}`
  loses it, and that copy would not fix the bug either. The parser's registries
  are null-prototype because they are built by assignment from names argv and
  declarations supply; this one is handed a finished object, and `Object.hasOwn()`
  leaves it untouched and needs no copy to keep in agreement with it.

  What the lookup finds is not yet an entry, so `checkedEntry()` in
  `planAdd()` refuses one that is not a non-null, non-array object whose
  `registryDeps` and `files` are arrays, whose `registryDeps` are all strings
  and whose files are objects, with the
  wording `confine()` already uses for a path: a bug in the registry, naming the
  entry, nothing written. A **present** `null` is that and not a missing name,
  since "has no x. It has: x" contradicts itself; a string `registryDeps` is
  refused because it iterates one character at a time, and a `registryDeps`
  item that is not a string because `['x']` is the key `x` to `Object.hasOwn()`
  while the `seen` set holds the array, which planned the asked-for entry twice
  and called it "also needed". What is in a file item is
  still `confine()`'s to say. At load, a `registry.json` that is `null`, whose
  `entries` is `null`, an array or has no keys is refused with the sentence for
  no entries -- an empty table answered `has no "x". It has: ` with nothing
  after the colon, and nothing ships one: the generator writes one per component
  and the suite's fixtures all carry at least one. A number or a string was
  never a crash: reading a property off one is `undefined`. None of these was a
  `TypeError` a user saw as such: `main()` renders `Error: <message>`, so what
  they saw was the toolchain's own variable names.

- **`sigil add` copies TypeScript, whatever the app is written in, and that is a
  deferral rather than an answer.** Emitting JavaScript means stripping types,
  and neither `oxc-parser` nor `rolldown` -- the two the toolchain already has --
  transforms. Taking a dependency for it is a decision worth making on purpose
  rather than as a side effect of a file copy, and it is affordable to wait
  because `engines` requires node >=22.19.0, where type stripping is on by
  default: a `.ts` component runs in a JavaScript app with nothing compiling it,
  which is the rule a command module already follows. What it costs is an app
  whose own tooling is JavaScript-only, and that is the case to revisit it for.
- **An entry is one file, not one export.** `prompt.ts` holds all five prompts,
  and splitting it into five entries means splitting the source -- a refactor of
  the runtime rather than a decision about a registry. `index.ts`, `mount.ts`
  and `keys.ts` are not entries at all: they are the barrel and the plumbing,
  and what is listed is what somebody would want to _edit_.
  SIG-399 moved the glyphs and the choice helpers out of `prompt.ts` into a module
  of their own, so the `prompt` entry now imports `@ttylabs/sigil/components/prompt-choice`
  and `.../field-layout` like any sibling: names moved, the entry did not, and it is
  still one file with every prompt in it.
  What it costs somebody ejecting `prompt` is that the pointer and box glyphs are an
  import from `prompt-choice` rather than a literal in the copy: to change them they
  wrap or replace `PROMPT_SYMBOLS` where it is imported, which is the same step
  `token` and `field-layout` already ask.
  SIG-774 did the same for the key table, `PromptBack`, the line-mode switch and
  the tree's node and glyphs, so the `prompt` and `tree` entries import
  `.../prompt-keys`, `.../prompt-back`, `.../accessible` and `.../tree-choice`
  too, and `group` and `repl` import them where they had imported the whole `prompt`,
  and `tree-list-view` where it had imported `tree`: an ejected `group` no longer
  asks for `prompt` at all.
- **An entry lists the classes it draws with, so the rule it has to keep is
  checkable.** A component styles itself with classes and never with colour
  props, because a prop beats a sheet per property and a colour written into a
  template is one a theme cannot reach without `!important`. The manifest naming
  them is what tells whoever copied the component in what they may restyle, and
  is what a lint over third-party entries would read.
- **An app that ejects needs `lib: ["esnext"]` and `types: ["node"]`, and that
  is a constraint on what `sigil new` scaffolds.** Found by ejecting into a bare
  app and type-checking it: `lib.dom` declares `setInterval(): number`, which
  shadows Node's `NodeJS.Timeout`, so `spinner.ts` failed with
  `Property 'unref' does not exist on type 'number'` -- on a component whose
  source already writes `timer.unref?.()`. Nothing about the component is wrong
  and nothing about it can fix it. Left undiscovered it would have surfaced as a
  confusing bug report from the first person to run `sigil add spinner`.
- **The drift check compares the shipped entry against the component, with only
  the specifier blanked.** Not by dropping import lines: the imported _names_ are
  compared too, and an import may span several lines -- `table.ts` has one, which
  is what caught the first version of this doing it by line. A registry entry is
  `src/components/<name>.ts` with its imports rewritten and nothing else changed,
  so an entry that has quietly become a stale fork fails in
  `test/registry.test.ts` rather than shipping.
- **A registry's `from` stays inside the registry and its `to` inside the
  components directory, or the plan is refused (SIG-251).** `from` and `to` are
  somebody else's data, joined with `join()`, which normalises -- so an entry with
  `from: '../../../../etc/hosts'` and a `to` that climbed out planned a copy of
  `/etc/hosts` to wherever the second one pointed, and `--yes` wrote it without
  anybody reading the plan. Measured end to end before the fix: exit 0 and the
  file copied. `confine()` in `planAdd()` refuses a path that is not a string, is
  empty, is absolute, or resolves anywhere but strictly inside its directory, by
  `isInside()` -- absolute is refused outright rather than joined, because on
  POSIX `join(target, '/etc/hosts')` is a file under the target, which is a path
  that means something other than what it says.

  `to` is held to the **target** rather than to the app, and that is the reading
  that works for both ways of naming one. It is what the manifest says `to` is
  relative to; a registry knows nothing about an app's layout above that
  directory; and `--dir ../outside` is the user naming a place outside the app on
  purpose, where an "inside the app" rule would refuse every file it was asked
  to write. So `--dir` is the user's and is left alone, and what the registry may
  do is land inside whatever it was given. A subdirectory of the target is
  inside, however deep.

  Refused as the registry's bug, for the reason a missing `registryDep` is, and
  refused for the whole plan rather than skipped per file: it is asked while
  planning, so nothing has been written when it throws, and a registry that ships
  one path like that is not one to take the other paths from.

- **Every entry is type-checked the way the app that ejects it checks it, and the
  repository's own `tsc` could not do that (SIG-1119).** `tsconfig.base.json` set
  `noImplicitAny: false` (SIG-1121 turned it on), so a component whose source left a parameter without a
  type compiled here and failed TS7006 in an app, whose `sigil new` tsconfig is
  `strict`. `menubar.ts` was that: `Array.isArray(props.menus)` narrows a
  `readonly` array to `any[]`, so `const menus = props.menus` was `any[]` and the
  `findIndex((entry) => ...)` callback on `menu.items` had no contextual type.
  Reproduced on `main` before the fix by compiling every entry in a scratch
  app (`TS7006` at `menubar.ts(252,14)`, nothing else), and fixed in the source
  component with an annotation on `menus` -- never in `registry/`, which
  `generate-registry.mjs` writes. `test/registry-typecheck.test.ts` is the guard:
  it takes `tsconfig.json` and `sigil.json` from `scaffold()` rather than
  spelling them a second time, lays every entry where `planAdd()` says it lands,
  links the built `@ttylabs/sigil` into the app's `node_modules` so it resolves
  through the `exports` map and the `.d.mts`, and runs `tsc` once over the lot.
  A second case compiles an implicit `any` the same way and requires TS7006, so a
  harness that compiled nothing is not green for the reason a clean registry is.
  `skipLibCheck` stays the scaffold's `true`: the question is the ejected file,
  and whether a declaration checks under `skipLibCheck: false` is a separate
  question (SIG-1110). If that work lands a compile helper, sharing it with this
  test is a follow-up.

- **`sigil add` without a terminal names `--yes`, in the form `sigil package` names `--runtime`
  (SIG-1113).** The prompt's own refusal was `Cannot prompt for "Write these files?" because the
  input is not a terminal`, which names the question and not the flag that answers it. `add` asks
  `canReadKeys()` -- the definition `confirm()` itself uses, as `askRuntime()` does -- before the
  prompt and throws a `CLIError` that begins `--yes is required where there is nobody to ask`,
  the sentence `required()` in `package.ts` begins with. It is asked **after** the plan is
  printed, since the plan is what `--yes` would write and the person reading a log wants it, and
  before anything is written. `should name --yes when nobody is there to answer the question` in
  `test/add.test.ts`; sabotaged by taking the check out, which brings back `Cannot prompt`.

#### The published surface is held to its documentation, and to what it ships (SIG-1220)

`test/api-surface.test.ts`, with `test/api-surface.ts` holding the three readers it asks
questions with, is what makes the README's "What semver covers" true as the surface grows. It
reads the **built** package, as `demos.test.ts` does, and for the same reason: a source
read could not see what the bundler emitted into an entry or what the declaration
emitter left out of one. 1.0 ships nearly every backlog feature, so without it each new
export became API by default and was found at the release that had to keep it.

- **Every public value is decided.** A value a subpath exports is settled when its name is
  shown as code in `packages/sigil/README.md` or a page under `packages/sigil/docs/`, **or**
  a copied component imports it, **or** it is on `ALLOWED` with a reason, **or** it is on
  `PENDING` with the ticket that will settle it. Anything else fails, naming the subpath
  and the name. `./internal/*` is exempt: it is outside semver.
- **Every public type is decided the same way (SIG-1231).** The first version asked
  values only, on the reading that a type follows the function that takes or returns
  it and so asks a second time what the first answer settled. It does not: a type is
  covered by semver as a function is, because renaming or removing an exported
  interface breaks an app's type check as surely as removing a function breaks its run,
  and an interface that no exported function mentions (a hook's argument, a settings
  shape) is settled by nothing the value check reads. `test/api-surface-types.test.ts`
  asks of every name a built `.d.mts` declares as a **type** what the value check asks of
  a value: shown as code in the part of the README or `docs/` that is about that subpath
  (the same `documentedBySubpath()`, so the two cannot disagree about "documented"),
  imported by a copied component, on `ALLOWED_TYPES` with a reason, or on
  `PENDING_TYPES`, whose group names the ticket that will settle it (SIG-1237 to SIG-1240). The lists are in
  `test/api-surface-types.ts`, apart from `PENDING` and `ALLOWED`, so a ticket that
  shrinks one does not edit the other's array. The ratchet is the same: an entry fails
  once the type is documented, imported by a component, no longer exported as a type, or
  listed twice. Three details are not the value check's. A name that is **both** a type
  and a value is a value, as `declaredExports()` reads it, and the value check asks about
  it. A component's import decides a type **on every subpath that re-exports the same
  binding**, and not by spelling as it does a value. A type name is more generic than a
  function's, and `DiffOptions`, `Layer` and `ListOptions` are each declared
  separately on more than one subpath, so matching by spelling would let a component's import
  of one settle the other with nobody having decided it. `declaredOrigins()` follows each
  export through the chunks to the declaration it names, so a barrel and the subpath it
  re-exports agree and two declarations of one spelling do not. A component's `import type` and `{ type X }` count -- `registryImports()` records
  them in `types`, apart from `names` so a type import never settles a value of the
  same spelling -- while `import type * as ns` is a namespace of types and settles
  nothing. And `default` is never a type. `PENDING_TYPES` was grouped by what one
  follow-up would take on rather than by owner, and it is empty since SIG-1239 and
  SIG-1240 settled the last two groups.
- **The root entry's 58 undecided types were settled by how an app meets each one
  (SIG-1237).** Fifty-six are documented and two are no longer exported.
  A type an app writes is shown beside what takes it, in the section about that
  declaration: `AppOptions` under `main()`, the error handler's three and
  `CLIErrorOptions` with the handler and the error, the hook types and
  `subcommandLoaded` under Hooks, `HelpRenderer`, `HelpRenderContext` and `HelpRequest`
  under Help, `Split`, `Word`, `WordAt`, `WordQuote` and `Unfinished` under the typed line,
  the `Parsed*` entries of `state.$` in `docs/parser.md` under "Parse state", and the three
  `Internal*Base` types where the README reads a command's registry. The rest are a
  table, "The declaration types, from `@ttylabs/sigil`", whose heading is what makes the
  section about the root. `CommandDeclaration` is the parameter of `command()` and was exported "because a declaration
  file names it", which a probe did not bear out: the declarations emitted for a `command()`
  call, plain, empty and `command<any, any>()`, name `Command` and never it, and a type error on
  the call does not either. It moved to `src/command-declaration.ts`, which `index.ts` does not
  re-export, so `Command` extends it from outside. `ParseOptions` is the argument of `parse()`, which the
  root does not export, so nothing outside could use it and it moved from `types.ts`, which
  `index.ts` re-exports whole, to `parser/parse.ts`; neither is on `ALLOWED_TYPES`, which is empty again. Two mechanics of "documented" cost an
  attempt each and are worth knowing. A `type` import does not make a section about its
  subpath, so a section that needs the root has to import a value from it, as the Hooks and Help
  examples now do (`import { main } from '@ttylabs/sigil'`, and `command` for Output formats), or name it in a
  span of the same block or of a heading. And the reverse: a section that imports **two**
  subpaths documents every span in it for both, so the first draft of the extension types,
  written under the mounting section beside `import { installedExtensions } from
  '@ttylabs/sigil/extensions'`, documented `ExtensionDeclaration`, `ExtensionKind` and
  `SkippedExtension` for `./extensions` as well and made three of SIG-1240's pending entries
  stale. They are in the table instead, which imports nothing.
- **A component's types are documented in the section about the component, and the
  few that are only a function's return or argument type are allowed (SIG-1238).** The
  components half of `PENDING_TYPES` held the same names on the barrel and on each
  subpath. For the components from `markdown` to `typewriter`, 154 of the 162 distinct names
  are written as code in the README section of their component -- one paragraph at the end
  of each, naming the leaf subpath exactly, which settles the leaf and the barrel together,
  since a section under `sigil/components` documents for `./components` as well. The other
  eight are on `ALLOWED_TYPES`, which SIG-1237 had left empty, each with a reason: `EntryCache` and `ProgressTracker`, the return
  types of `entryCache()` and `trackProgress()`, and the six types of the line-prompt engine
  (`PromptAnswerSlot`, `PromptHandlers`, `PromptLineChoice`, `PromptLineKeyAt`,
  `PromptLineKeyDone`, `PromptLineRead`). The functions are public because copied
  components call them, so the types that name what they take and return are public with
  them, and a paragraph describing an engine's internals would document nothing an app can
  use. `PromptBuiltRows` is the one such type that is described, in the bullet about
  `promptBuiltRows()`, because the README already says what that function gives back.
  The components from `autocomplete` to `log-stream` were the other half, and their entry
  is in `packages/sigil/src/components/AGENTS.md`. With both merged the components group is
  gone from `PENDING_TYPES`.
- **The other subpaths' types are decided, and almost all of them by being written down
  (SIG-1240).** Eighty-six names on eighteen subpaths were the group `every other subpath`,
  and it is gone from `PENDING_TYPES`. Eighty-three are shown as code in the README section
  of their own subpath, and the evidence is the one the value half used: each is the type of
  an argument or a result of a function that section already documents -- `WrapOptions` of
  `wrap()`, `InstalledExtension` of `installExtension()`, `Check` and `AsyncCheck` of
  `createForm()` -- so an app that wants to write one into its own signature reads its shape
  beside the call and nowhere else. Each section got one paragraph that begins **The types.**
  and names them with the call that takes or returns them, and a short snippet where an app
  would write one (`Styler`, `ErrorRenderer`, `ExtensionDeclaration`, `Check`, `Catalog`).
  `ALLOWED_TYPES` is still empty: nothing here was public on purpose without a function
  to show it with. Two were **unexported**, `Definition` and `ListOptions` on `./help`,
  because the only exported functions that took them -- `definitions()`, `section()`,
  `labelLines()` and `hanging()` -- are the layout of the help screen that SIG-1229 (#1179)
  took off the subpath, which leaves the block in `help/index.ts` as
  `export { heading } from './template.js'` beside `BuiltSection`, and a type nothing public
  takes is a type nobody can use (nothing outside `src/` imported either). #1179 had left both
  exported as types, since it asked about values. `BuiltSection` stays, and is described rather
  than shown being written: it is the element of `HelpOptions.sections`, which `renderHelp()`
  takes, but its one public producer, `createSections()`, is what #1179 unexported, so an app
  does not build one and the README says so (a `help` hook's `sections.add()` is how sections are
  contributed). Putting it on `ALLOWED_TYPES` was the other answer; it is documented because the
  signature that takes it is. One was **moved**,
  `BakedUpdateConfig` on `./updates` to
  `./internal/toolchain`: it is what `sigil build` writes into a bundle and `check()` reads
  back, and `packages/cli/src/build/` is the only importer, which is the rule SIG-1222 used
  for a value. A type export costs the entry's graph nothing, unlike SIG-1229's template
  names. Prose is not read, so a name documented with a sentence has to be in a code span.
  Every other type was re-checked against what #1179 did to its value: none but `BuiltSection` was reached
  only by a value it unexported (`Styler` and `Styles` do not depend on the `codes` table, which
  goes), and none belongs to a value it documented, so the 83 stand.
  `./testing` is documented in the README rather than in `docs/testing.md`, because
  `guides.test.ts` writes the files that page shows into a generated app and runs them, which a
  block added only to document a type would join. Sabotaged by
  renaming `WhichOptions` in the README paragraph, which fails `should document, allowlist,
  or list as pending every type a public subpath exports` naming `./which exports the type
  WhichOptions`.
- **"Documented" is an identifier in a code span or a code block of the section
  about that subpath (SIG-1230).** `codeIdentifiers()` still reads a fenced block
  whole and a backtick span anywhere else, and **never prose**, one block at a time
  so a stray backtick cannot turn the rest of a page into code -- a paragraph, a
  list item, a blockquote, a heading or a table row, since a span crosses none of
  them, and a list with no blank lines between its items is one block per item --
  and an unclosed fence throws: the word `text` in a sentence documents nothing.
  Which subpath that name counts for is `documentedIn()`. A section runs from a
  heading to the next heading of the same rank or higher. It documents its names
  for every subpath the heading names, and for any subpath an ancestor heading
  names. A value import counts too, unless a heading in that chain names a
  different subpath: `./components` over an import from `./components/spinner`
  counts, because one extends the other, and `./layout` over an import from
  `./style` does not. The root is not an extension of a subpath, nor a subpath
  of one, so an import from `@ttylabs/sigil` under `./layout` does not document
  the root for that section. That is how `` `percent` of `available` `` in the layout
  table stopped counting as `percent()` on `./style` (SIG-1230). An import's own
  names are still that import's subpath. A word in a string or a comment inside a
  fence counts for a subpath a heading names, and not for a subpath the fence only
  imports, which is how the config layer `'runtime'` stopped counting as
  `runtime()`. A template literal is a string around its `${}` interpolations,
  and an interpolation is code, so a name there counts for a subpath the fence
  only imports. An import's specifier is a path and is not read for names, and
  neither is a span that spells a subpath exactly: `` `@ttylabs/sigil/jsx-runtime` ``
  does not document `jsx`, and a leaf import under `./components` does not
  document the leaf's function on the barrel. An import in a level-1 heading's
  own blocks is the introduction and is not inherited by later sections, so the
  README's opening import from `@ttylabs/sigil` does not document the root entry
  for the rest of the page. A span that is exactly `` `sigil` `` still makes that
  one block about the root
  entry, and in prose that span usually means the command. Nothing the root
  exports is decided only by that span. An import is a statement that starts a
  line. Its clause stops at `;`, at the next line that
  starts an import, or at the first `from` followed by a quote, so a missing
  semicolon cannot attach a later specifier to an earlier import, and the word
  `import` in a comment is not one. A line that starts with the word `import`
  and whose first such `from` names a sigil subpath is still read as one, which
  is what a wrapped import is, and a text fence is not told apart from code. A
  heading that names two subpaths is about both. A prose block also documents
  its own names for a subpath a span in that block spells exactly
  (`` `@ttylabs/sigil/components/palette` ``, `` `sigil/ansi` ``),
  so one sentence can name the entry it is about without the rest of the section
  becoming about it. The cost is the other spans in that same block: one span
  naming `./element` makes every span in the block count for it, which is how a
  list of Markdown block kinds counted `paragraph` for `./element`. `paragraph()`
  is written under `sigil/element`, which is the function. A guide whose first
  paragraph names exactly one subpath, and whose introduction names no other, is
  that subpath: `testing.md` is `./testing`,
  and a mention of `@ttylabs/sigil/signals` further down `errors.md` is not the page.
  SIG-1220 matched by name alone, so a name written under one subpath covered
  every other subpath that exported the spelling. `parseSelector`, written in the
  selector-syntax error and not under `./style`, was one. A name exported from
  two subpaths now has to be shown for both.
  The copied-component allowlist stays by name across subpaths, because a barrel
  re-exports the same binding the component imported from the leaf. `default` is
  never a documented name. A name that merely occurs in an example's code, as
  `box` does in a snippet about something else, still counts for the subpaths
  that section is about: the test cannot tell a mention from a definition, and a
  real page for it is the reviewer's call and not this test's. `should not count
  a name documented under one subpath as documented under another` is the guard,
  and it fails when the lookup is a flat set again.
- **The copied components' allowlist is computed.** `registryImports()` parses each
  `registry/*.ts` with `oxc-parser` and reads its import and re-export declarations, so a
  docblock's example import is not an import, and a `type` import is not a value. The
  list lives in no file, so it cannot drift from what `sigil add` copies. The set is
  asked **by name across subpaths** rather than per subpath, because a component imports
  `Button` from `./components/button` while the barrel exports the same binding.
  What a component imports can never move under `internal/*` or be unexported, which is
  the reason this list exists at all: copied code is the app's.
- **The pending list is a ratchet.** `PENDING` is grouped by the ticket that settles each
  name, and one group has **no ticket**: names nobody has decided,
  which is a follow-up and not a place to leave them. An entry fails when the name is no
  longer exported, is documented for that subpath, or is imported by a copied component -- so a list cannot
  outlive its reason, and a ticket that documents or unexports a name fails the test until
  it takes the name off. Also when it is listed twice, or is on `ALLOWED` too, since a name
  allowed on purpose is decided. `ALLOWED` follows the same rule, fails a name listed twice and
  needs a reason string; it holds `InternalState` today, which SIG-1115 considered fine.
- **The runtime and the declarations are compared as values.** Each entry's `.d.mts` is
  parsed and every exported name followed through the chunks it is re-exported from to
  the declaration it names. That is the only way to say value or type: the emitter writes
  `export { ButtonProps, Button }` with no `type` on either. A namespace holding only types
  (`JSX` on `./jsx-runtime`) erases, so it is a type. A name the runtime exports and the
  declarations do not is a failure, **except** a name on `DROPPED_BY_EMITTER`, and only
  while it stays undeclared and on `PENDING`, so that the emitter dropping any other name
  from the types still fails. That is the state `@internal` plumbing is in while the
  runtime still exports it: the emitter drops a name whose comment contains the tag. The
  list is empty since SIG-1221 unexported `saveLocale` and `mountContext`, the two it was
  written for, and stays as the one place such a name may be tolerated. A name the
  declarations call a value and the runtime does not have fails always.
  The resolver reads only the forms the emitter writes today: plain declarations, local
  `export {}` lists, named imports, `export *` and a types-only namespace. `export type *` and `export type * as ns` bring every name in as a type, a value included, which is what a TypeScript app sees; a review found them read as `export *`. A form it does not read
  (`import * as ns` re-exported, `export =`, `export import`, a cycle of re-exports) throws rather than guessing,
  so a new shape is a failure to teach the reader and never a name that passes unchecked.
- **The build protocol is asserted to be exported.** `BUILD_PROTOCOL` repeats the list in
  the SIG-1114 entry above and fails if any of those names goes. It is a hand-kept list by
  nature -- a new import in an emitter is a new entry on it -- and it is not exempt from
  anything: every name on it is documented, the template helpers since SIG-1223.
- **A copied component importing `internal/*` fails**, by a read of the registry: a static
  import or re-export of any kind (a type import breaks the app's own type check just the
  same), or an `import()` of such a specifier. A registry file that does not parse throws,
  since its imports would read as none. The test also checks that a
  name a component imports is exported by that subpath, so the allowlist cannot be built
  from names that are not there.

Measured when it was written: 132 entries in the `exports` map with code behind them (131 public and `./internal/routes`; the 133rd key is `./package.json`), 1,334 runtime exports across them, 65 registry
files importing from 63 subpaths. 300 value names were undecided on 2026-12-14 and went
on `PENDING`: 6 for SIG-1221, 1 for SIG-1222, 60 for SIG-1223, 88 for SIG-1224, 1 for
SIG-1225, 5 for SIG-1226 and 139 for no ticket. Once SIG-1221, SIG-1223 and SIG-1225 had
merged it was 234: 1 for SIG-1222, 89 for SIG-1224 (`diffCells`, SIG-1225's rename of the
canvas `diff`, joined it, since the old name passed only because the components' `diff()`
is documented), 5 for SIG-1226 and 139 for no ticket. With SIG-1222 and SIG-1226 merged
too it was 228: 89 for SIG-1224 and 139 for no ticket. With SIG-1224 merged it was the 139 with no ticket, and every ticketed group is gone. SIG-1230 documented `decrypt()` and took that name off `./components` and `./components/decrypt`, leaving 137. A second pass put `jsx` on that list beside `Fragment`, `jsxDEV` and `jsxs`, the one export whose only evidence was the spelling of `./jsx-runtime`, and took `createDecrypt` off `./components` and `./components/decrypt` because the README now has a `createDecrypt(options)` entry of its own under `sigil/components`, beside `decrypt(text)`. Being named as the caller in the `decryptReveal()` sentence would not have been enough. That left 136, and SIG-1229 settled them in two PRs, one for the components and one for the other subpaths, so the group is empty. Sabotaged each way: an export appended to
`dist/ansi.mjs` fails the decided check and the declarations check; a name taken out of
`dist/ansi.d.mts`'s export list fails the declarations check; an `internal/routes` import added to
a registry file fails the copied-component check; a name taken off `PENDING` fails the decided
check, a stale one fails the ratchet, a name documented under one subpath and read as
documented under another fails `should not count a name documented under one subpath as
documented under another`, and a name put on `DROPPED_BY_EMITTER` fails the
emitter-drop check unless it is on `PENDING` and the declarations check while it is still
declared (`./which` `candidates`, which is both).

**The non-component half of the no-ticket group is settled, and the three answers are
not interchangeable (SIG-1229).** Forty names across fifteen subpaths, and `./components`
and its per-component subpaths were the other builder's. Each went the way the evidence
said and not the way that was least work:

- **Documented, 22 entries, where something outside the package already calls the name or
  it is the only way to do a thing the README already describes.** `ansiMatcher()` and
  `isSgr()` are `sigil build`'s and the website's (the toolchain finds sequences with the
  first and asks the second which of them to keep), `createSgrState()` is the website's, and
  `tokenize()` and `ASCII_ELLIPSIS` come with `truncate()` and `wrap()`, which they are made
  of. `Emulator` is `@ttylabs/pty`'s parameter type, `FRAMEWORK_CSS` and `frameworkSheet()` are
  what two demos build a cascade from, and `candidates()` is the order both `which` walks try,
  which four toolchain tests assert on. `Fragment`, `jsx`, `jsxs` and `jsxDEV` cannot be
  unexported at all: `jsxImportSource` is a module name and TypeScript imports exactly those,
  so they got the one section the subpath never had, and `Fragment` is described as what it
  is, a function that throws. `sinkCount()` and `unowned()` are the leak test's and the keyed
  list's, `introspectSinks` was in the table as half of a slash, `MAX_PIXELS` is the default
  the README already quoted, `JSON_SCHEMA_DIALECT` is the `$schema` of every document
  `inputSchemas()` writes, `INTEGRITY_ALGORITHMS` is the default of `parseIntegrity()`'s
  second argument, and `charWidth()` is what a terminal emulator asks for each character.
- **Unexported, 13, where nothing outside `src/` and its own tests imports the name.**
  `codes` (the styler's table: the styler is the API), `createSections()`, `definitions()`,
  `hanging()`, `labelLines()` and `section()` (help's layout, which `renderHelp()` and
  `helpView()` already are the public face of), `isNewer()` and `versionFrom()` (the update
  check's internals, which `check()` is the face of), `createParser()` and `MAX_OSC` (the
  emulator's input parser, which `write()` is the face of), `wideRanges` (the generated table
  `charWidth()` searches), the emulator's `Line` class as a value (its type stays, since `vt.line()`
  returns one), whose mutators are the emulator's, and `isHost()`, which was exported from `./template` and
  called by nothing at all since the commit that added it, so it is deleted. A test that
  reached one through the barrel imports the module that defines it now. Their **types**
  are left where they were -- `Definition`, `ListOptions`, `Parser`, `CsiSequence` and the
  rest -- because this test asks about values and a type check is its own follow-up (SIG-1231).
  SIG-1239 settled them: `Parser`, `ParserHandler`, `CsiSequence` and `Param` went with `createParser()`.
- **Moved to `@ttylabs/sigil/internal/toolchain`, 5 (SIG-1272 moved fourteen more values and the six IR types: the template emitter's seven leaf rules and `parse()`, with `IRNode`, `IRElement`, `IRProp`, `IRSlot`, `IRText` and `ComponentRef`, and the style layer's `PROPERTIES`, `PROPERTY_NAMES`, `isProperty()`, `kebab()`, `readDeclarations()` and `getQuiet()`; `TOOLCHAIN` in `dist.test.ts` lists the fourteen values, since it asks about values and not types), where the toolchain is the only caller.**
  `Expr`, `emit()`, `templateDiagnostic()`, `templateError()` and `textValue()`: the ticket
  named them, and `packages/cli/src/template/` and `build/compile-templates.ts` plus two test
  files are all that import them. **This is not free, and it overturns a figure SIG-1222
  recorded:** they live in `template/ir.ts`, which is built on the renderer, so the entry's
  graph went from 7,242 B over eight files to 215,348 B over forty-three. SIG-1222 refused to
  re-export `usageTakesOptions()` for the same reason, 201,390 B against 7,242. It is accepted
  here because the cost is paid by nobody it was protecting: `@ttylabs/cli` loads
  `@ttylabs/sigil/template` in the same process and gets that graph anyway, and no app or
  copied component imports this entry. The alternative, an `internal/template` entry of its
  own, was not taken for five names in one subsystem for the reason SIG-1222 gives against
  one entry per subsystem; if a name that really is light joins the toolchain entry later,
  that is the moment to split it. The ceiling in `dist.test.ts` is `[420, 215_348]` and says
  why, and `TOOLCHAIN` there lists the five so that `the toolchain's names` asks that they
  are on this entry and on no other.

The no-ticket group in `PENDING` is empty now: the components half merged before this one did.
Sabotaged both ways. The documentation: a rename of the `charWidth()` paragraph's span fails
`should document, allowlist, or list as pending ...` naming `./width exports charWidth`. The
unexporting: `codes` put back on `./ansi` fails the decided check, and `emit` put back on
`./template` fails it and `the toolchain's names` in `dist.test.ts`, which is the guard that a
moved name does not come back through a barrel.

### `sigil package`: a binary, and which runtime is inside it

`sigil build` produces an app that still needs a runtime installed.
`sigil package` is the step after it and is the whole of what oclif's installers
buy: one file somebody downloads and runs. The probes, the timings and the
sabotage pass are in
[docs/history/sigil-package-a-binary-and-which-runtime-is-inside-it.md](../../docs/history/sigil-package-a-binary-and-which-runtime-is-inside-it.md).

It is `build` plus a compile step --
the same `_inspect.ts` read, the same refusal to package an app that does not
check out -- rather than a pass of its own, because two commands that disagree
about what a valid app is would be the worse half of the feature.

- **`tar` is two different programs, and a `.zip` only works on two of the three
  platforms.** Bun publishes its releases on GitHub as a `.zip`, and the first
  download used `tar -xf` on one -- on the reading, written down at the time,
  that "Windows 10 and newer ship bsdtar as `tar.exe`, which reads the `.zip` Bun
  publishes". That is true of macOS and Windows and **false of Linux**, which
  ships GNU tar and cannot read a zip at all: every ubuntu job failed with
  `tar: This does not look like a tar archive`, for a download that had worked
  perfectly on the machine it was written on.

  Bun's own platform packages on npm -- `@oven/bun-<platform>-<arch>` -- are
  `.tgz`, which is one format every platform's `tar` reads, and they carry the
  same binary at `package/bin/bun`. Verified for all five targets and by
  fetching one end to end. So there is one archive format and one tool, rather
  than a tool that happens to be two different programs. Node's Windows archive
  is still a zip, and that is the one platform whose `tar` is bsdtar.

- **A cached executable keeps its `.exe`, which it did not.** A fetched
  `node.exe` was renamed to `node`, and on Windows that is not an executable --
  so the download would have succeeded and nothing could be spawned from it.
  Found by auditing for the class rather than by a failing job, because no
  Windows job had reached a download. One `executable()` so the write and the
  lookup cannot disagree.

- **`--out` is refused before a runtime is fetched, not after.** The check
  needs only paths and a few stats of them, and sat inside `clean()`, which runs after
  `resolveExec()` -- so on CI `sigil package --out <the app root>` **downloaded a
  90 MB runtime** and then refused. `assertCleanable()` is the pre-flight half,
  and it deliberately does not take `clean()`'s `existsSync` guard with it: a
  directory that is not there cannot be destroyed, but an `--out` naming the app
  root is a mistake whether or not it exists yet, and reporting it only
  sometimes is worse than either.

- **A write the file system will refuse is asked of Node first, because rolldown
  rewrites its own failure into text that cannot be escaped (SIG-559).** A write
  rolldown fails itself arrives as `UNHANDLEABLE_ERROR` -- `Could not create
  directory for output chunks: <path>` or `Failed to write file in <dir>\n<file>`
  -- with the path in the middle of its own multi-line text, and `bundleError()`
  has to rebuild it as an `Error` with no `code` and no `syscall`. A newline in
  `--out` then starts a line nothing can tell from rolldown's own: `--out` set to
  `f/x<LF>forged.ts:1:1: error: y/out`, with `f` a file, printed a line starting
  `forged.ts:1:1: error:` on stderr. Reproduced on SIG-552's branch for six
  write failures, every one of which printed it: an `--out` under a file
  (`ENOTDIR`), an `--out` that is a file under `--no-clean` (`EEXIST`), a file
  the build writes that is a directory (`EISDIR`), a `chunks` that is a file
  (`ENOTDIR`), a read-only `--out` (`EACCES`) and an `--out` whose parent cannot
  be written (`EACCES`). Without `--no-clean` several of them cannot be reached,
  because `clean()` removes what was there.

  Two ways to close it were on the table and the first is taken. **Parsing
  rolldown's sentence for the path and escaping it** is refused: it is a string
  the next rolldown may reword, and a path can hold what the parse is looking
  for. **Asking the file system the questions the write would, with Node, before
  rolldown does** is `prepareOutput()` in `src/build/bundle.ts`, run from
  `generateBundle` -- after `clean()` has emptied the directory and the
  own-source check has passed, and before anything is written -- so what it finds
  is what the write would. It makes `--out` and the directory of each file the
  bundle is about to write, checks each can be written to, and checks no file is a
  directory. Each of those is a Node call with a `code` and a `syscall`, so what
  is thrown is the error `escaped()` already escapes whole; it travels out of the
  hook as `refusedWith`, the way `clean()`'s does. The one sentence that is not
  Node's is `Cannot write <file>, which is a directory.`, because no call raises
  it, and its path is escaped where it is built.

  What the check could not close, and SIG-573 did: **a failure only the write can
  discover** -- a full disk, an I/O error, a file removed or made between the
  check and the write -- and **a chain of links to nothing**, of which only the
  first was followed. A hashed chunk name that is a directory was always caught,
  since `outputBundle` already holds the final names, and so are the `.map`s. None
  is a newline problem by itself: each needs a path with a newline in it **and** a
  failure no check can see coming. A side effect is
  that `--out` and `chunks/` are made a moment earlier than rolldown would have,
  which leaves an empty directory behind a build that then fails, where rolldown's
  own failure left whatever it had made. `test/bundle-escape.test.ts` drives each
  of the six, spawned and skipped on Windows, which cannot make the names; the two
  that rely on a mode are skipped as root. Removing the call fails all six when
  the write was rolldown's; with a Node write only the `which is a directory` one
  and the assertion that nothing was written before a refusal still do, because
  Node's own write raises the same `ENOTDIR`, `EEXIST` and `EACCES`.

  **The write is Node's now, which is the first of the two options SIG-573 was
  filed with, and the second is refused (SIG-573).** `bundleApp()` asks rolldown
  to `generate()` and `writeOutput()` writes what came back with `mkdirSync()` and
  `writeFileSync()`, so every failure of the write is an error with a `code` and a
  `syscall` and `escaped()` escapes it whole. **Recognising rolldown's write
  failure** and escaping its message was the other option, and it is the parse
  SIG-559 already refused: it depends on wording and a shape the next rolldown may
  change, and a path can hold what the parse looks for. Nor was this the invasive
  option the ticket feared, which was measured rather than assumed: the output is
  **byte for byte** what `write()` made, on an app with commands and a sourcemap
  -- the one difference is the random per-build directory a sourcemap's `sources`
  names, which differs between any two builds. What `write()` did and `generate()`
  does not is only the writing: the `sourceMappingURL` comment and each `.map` are
  in the returned output, the passes that follow (`escapeChunks()`, the JSX gate,
  `undo()`) read the files from disk exactly as before, `outputBundle` hooks and
  the control-character escape pass are untouched, and the executable's `chmod` is
  still its own. `generate()` runs `generateBundle` as `write()` does, so
  `prepareOutput()` is asked at the same moment. It stays, and this does not make
  it redundant: it refuses **before** a byte is written, where a Node write that
  fails on its third file used to leave two behind (SIG-582 removes them), and it is the only thing that says
  `Cannot write <file>, which is a directory.`. The mode is the default one, as
  rolldown's was. The provocation that is not a permission, so that it holds as
  root, is a preloaded `writeFileSync()` that makes the target a directory just
  before the real call -- a file made between the check and the write, and an
  `EISDIR` from Node quoting the path as it stands. Putting `write()` back fails
  it, because rolldown writes without going through Node, so the preload is not
  reached at the write and the build does not fail with an `EISDIR` of Node's
  (a later pass that rewrites a chunk reaches it, with a different error). Measured the other way too, with the check removed: a directory at an
  output file under `--no-clean` printed `forged.ts:1:1: error: pwned-` at the
  start of a line through rolldown's write, and printed `EISDIR: ... open
  '...\x0Aforged.ts...'` through Node's.

  The chain is followed by `realPathOf()`, which `writeAtomic()` already asks the
  same question with and which is exported from `@ttylabs/sigil/config` beside
  `physicalPath()` rather than copied (SIG-573): it walks the links to a bound of
  32 and resolves each relative target against the directory that holds the link.
  A chain that ends where the directory is missing or cannot be written is
  `ENOENT` or `EACCES` from `accessSync()`, naming the path the write would have
  landed on. `prepareOutput()` is exported so a test can ask it directly: with a
  Node write a chain nothing checked is still a Node error, so what a build
  prints cannot tell the check from the write, and the unit test is what fails
  when the walk goes back to the first link. A **cycle**, and a chain of 31 or
  more, answer `ELOOP` from the `statSync()` before the walk is reached, so the
  bound is a tripwire, as it is in `atomic.ts`.

  `bundle-close.test.ts` and `build-command.test.ts` named rolldown's `Could not
  create directory` as the proof the write rejected, and name Node's `EEXIST`
  now.

  **A write that fails partway removes what it wrote, and the error is the one
  Node raised (SIG-582).** `prepareOutput()` refuses before a byte is written,
  but a failure only the write finds -- a full disk, a file that became a
  directory -- on the third file left the first two in `--out`, a partial bundle
  that read as a build. Every gate after the write already ended in
  `undo(out, written.output)` and the write itself did not. `writeOutput()` now
  catches, calls `undo()` and rethrows the same error object, so `escaped()`
  escapes it whole as before. Three decisions, each a consequence of `undo()`'s
  own rule rather than a new one:

  - **What is handed to `undo()` is the files the write _began_, not
    `written.output`.** Under `--no-clean`, `--out` may hold an earlier build's
    file under a name this build had not reached yet, and `undo()` removes
    whatever it is given -- `force` makes a missing file a no-op, which is why it
    copes with an entry that was never written, but it cannot tell an absent file
    from one somebody else left. The file that failed is in the list, because a
    full disk leaves it truncated; one that failed in `mkdirSync()` is not, since
    nothing of it was touched. A file this build rewrote is removed like any
    other gate's `undo()` removes it, whether or not the failed `open()`
    got as far as truncating it: that is `undo()`'s rule and it is unchanged.
    One test fails a write after it wrote some bytes (`ENOSPC`), which is what
    pins the failed file being in the list.
  - **Directories follow `undo()`: those a removed file sat in, while empty, and
    never `out`.** A directory `prepareOutput()` made that held no file this
    build began to write stays -- failing the first write leaves an empty
    `chunks/` -- which is the empty directory behind a failed build this entry
    already records, and removing it would mean a second rule about which
    directories are the build's. `out` is never removed, as everywhere.
  - **A cleanup that fails cannot replace the error.** `undo()` swallows each
    removal's failure and moves on, so nothing is added around it; the test
    makes `rmSync()` throw after the write has failed and asserts the report is
    still the `EISDIR`.

  `test/bundle-escape.test.ts` fails the Nth write with the same preload
  SIG-573 uses (a directory made at the target just before the real call, so it
  holds as root), and asserts the files before it are gone, that a stray file and
  a previous build's file that was not reached survive `--no-clean`, and that a
  throwing cleanup is not reported. Without the `undo()` call the first and
  third fail; with `output` in place of the files begun the third fails.

- **`assertCleanable()` cannot raise a file system error, and a test says so
  (SIG-560).** It runs before the bundle, outside what `escaped()` covers, so an
  `ENOTDIR` from it would reach `main()` with its path as it stands. Every file
  system call reachable from it, and from its callers, was listed rather than
  assumed:

  | call                                       | where                                                             | can throw for an unusable path                                                                       |
  | ------------------------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
  | `existsSync`                               | `buildReads()`, `clean()`                                         | never; it answers `false` for `ENOTDIR`, `EACCES` and `ELOOP`                                        |
  | `realpathSync.native`, through `landsAt()` | `assertCleanable()`, `heldFile()`, `bundleApp()`                  | yes, but `landsAt()` catches everything and answers `resolve(path)`                                  |
  | `lstatSync`, through `statOf()`            | `heldFile()`                                                      | yes, but `statOf()` catches everything and answers `undefined`                                       |
  | `statSync`, through `statOf()`             | `heldFile()`'s walk up from each file the build reads             | yes, caught the same way                                                                             |
  | `lstatSync(target)`                        | `clean()`                                                         | only if `target` vanishes between the `existsSync` and it; see below                                 |
  | `rmSync`                                   | `clean()`                                                         | yes, `EACCES` for a directory it cannot empty; see below                                             |
  | `readSigilConfig()`'s reads                | `build`, `package` and `check`, before and beside the guard       | yes; not `assertCleanable()`'s; `check` catches it into a diagnostic                                 |
  | `rmSync(staging)`, twice                   | `package`, between the guard and the bundle, and in its `finally` | yes, `EACCES` for a stale directory; the first wrapped with `quoting()`, the second swallowed, below |

  The rest of what `assertCleanable()` does is arithmetic on spellings --
  `resolve()`, `relative()`, `holdsApp()`, `isInside()` -- which asks the file
  system nothing. So the function itself, and `buildReads()`, `resolveOut()`,
  `binName()` and `bundleWrites()` that build what it is handed, raise none.
  `check` asks it through `checkConfig()`, which is inside a `try` that turns a
  throw into a diagnostic, and `package` asks it in the pre-flight, before
  anything else touches `--out`. `clean-guard.test.ts` holds it for the three
  paths that make a call fail -- under a file, through a link loop and inside a
  directory that cannot be searched -- by asking the guard both ways, and
  loosening `landsAt()`'s catch fails all three.

  The two that can throw are `clean()`'s and are not in the pre-flight: they run
  inside `beforeWrite`, whose error `bundleApp()` carries out as `refusedWith`
  so `escaped()` still sees its `code` and `syscall` (SIG-552), and `package`
  wraps its own call with `quoting()`, and now the first `rmSync(staging)` too --
  the staging directory is under the app's root, and a stale one that cannot be
  removed quoted it raw, found by review. The one in the `finally` swallows
  instead, as `entryLocation()`'s does: a throw there replaces the error the
  build was reporting, and the next run's first `rmSync` reports it. That has no test: it needs an
  unremovable directory and a runtime, like `clean(out)`'s wrap. The `lstatSync` is a race between two
  adjacent statements and was left. `prepareOutput()` (SIG-559) is the other file
  system calls added before the write, and runs in the same hook for the same
  reason. What this does not cover is `readSigilConfig()`, whose read and parse
  failures quote the app root and which `build` calls with no `catch`; it is
  recorded under the escaping audit above as not done, and is not this
  function's.

- **A version listing is cached for a day, and nothing is fetched on the
  ordinary path at all.** Measured before anything was added, which is what says
  how narrow the problem was: `--runtime bun`, `--runtime bun@1.4.4` and
  `--runtime node` each make **zero** requests when the runtime is present.
  Nothing consults a registry unless the picker runs, or a version has to be
  resolved and no usable runtime is local.

  What was wrong is that the picker hit **both** registries every interactive
  run. A day is `src/updates/`'s own interval for its npm check and is chosen
  for the same reason: a release is interesting within a day and never within a
  minute. Verified as 2 requests on the first call and **0** on the next two.

  Deliberately not configurable: the thing a caller wants when it wants a
  different answer is a _specific version_, which `runtime@version` gives
  without consulting a listing at all.

  A **stale** listing beats nothing when the fetch fails, so the failure path
  re-reads the same file with no age limit -- last week's list is mostly right
  and the picker's job is to offer something. Measured offline with a cache aged
  to 1970: 34 releases rather than an empty list. An unreadable cache is the
  same answer as an absent one, and a listing that cannot be _saved_ costs a
  request next time and never fails the run, which is the rule the removals in
  `compileAll()` and `signed()` already follow.

  Two things about testing it are worth recording. The cache location cannot be
  redirected with `XDG_CACHE_HOME`, because `paths.ts` has a platform table and
  `~/Library/Caches` wins on macOS -- so the first version of those tests was
  reading and writing the developer's real cache, and passed for the wrong
  reason before it failed. They mock `cache()` instead, in a file of their own,
  which is the answer `bundle-close.test.ts` and `shake-walk.test.ts` already
  record.

  And the fresh-read test counts **requests** rather than checking the value,
  because the stale fallback reads the same file and returns the same releases:
  asserting only the value passed with the fresh read deleted. Two mechanisms
  masking each other, which is the shape this file records for the JSX gate.
  All four parts are sabotage-checked -- the read, the age limit, the stale
  fallback and the write.

- **A listing stamped in the future is stale, and so is one whose `ts` is not a
  number (SIG-420).** Only "too old" was asked, `held.ts + within < Date.now()`,
  so a listing written while the clock was ahead -- clock skew, a clock set back,
  a cache directory restored from another machine -- was fresh until real time
  caught up with it, and `sigil package` went on offering that listing for as
  long as the clock had been wrong. Measured against the old expression: a stamp
  a year ahead, `1e999` (Infinity), `"nope"`, `{}` and a string of digits
  holding the current time were all **fresh** -- the last because
  `"1762…" + 86400000` concatenates and then compares as a number twenty-odd
  digits long, and the garbage strings because `NaN < now` is `false`.

  Fresh is now `isFreshStamp()` from `@ttylabs/sigil/updates`: a finite number,
  no more than a minute ahead and no more than a day behind. It is the update
  check's rule (SIG-376) and one definition rather than two, which is the root
  rule about helpers across packages; the subpath was already a dependency of
  this package, through `update-check.ts`, so no new one was argued for. The
  minute is for a clock NTP nudged back between two runs, which is jitter
  rather than a wrong clock and should not cost a request per run.

  The **failure path** does not ask the stamp anything but its type. `cached()`
  with no `within` takes a listing however old or however far ahead it is,
  because a future stamp says the clock was wrong and not the versions, and
  offline the stale listing still beats nothing. A `ts` that is not a finite
  number is refused on both paths, as a file this did not write, which is the
  same answer as an unreadable one. That moves the offline answer both ways,
  and both are fine: it now offers a listing stamped `ts: 0` or a negative
  number, which `!held.ts` used to refuse at `0`, and refuses one stamped
  `"nope"` or `{}`, which it used to offer. The releases in it still go through
  `isVersion()` either way, so what reaches the picker is no less checked.

  Tested in `test/runtimes-cache.test.ts` without a network: a year ahead,
  65 s ahead, 30 s ahead, a digit string and eight stamps that are not finite
  numbers, plus both fallback cases. Sabotage-checked four ways --
  the old expression back, the helper's future clause dropped, its type guard
  dropped, and the fallback given an age limit -- and each fails a test.

- **One picker for the runtime and its version, because it is one choice.**
  `--runtime` takes `bun`, `node`, or either with an `@version`, and there is no
  second `--runtime-version` beside it: two flags for one row is two ways to say
  the same thing and a third way to say something incoherent
  (`--runtime node --runtime-version 1.3.14`). A bare runtime means whichever
  version resolves, which is the installed one if there is one -- pinning is for
  an app that cares and most do not.

  The picker offers **both** runtimes whatever is installed, and that is the
  correction rather than a nicety. `sigil new` pinned `"runtime": "bun"` into
  `sigil.json` for one release, so `sigil package` arrived with the question
  already answered, the picker never fired, and an author with no Bun got
  `bun is not installed` for an app they had never been asked about. The scaffold
  writes no runtime now and the release workflow names it on its own command
  line -- which is where it has to live anyway, since CI cannot be asked and that
  file installs Bun itself.

  Offering a runtime that is absent is only honest because sigil can **fetch**
  one: refusing on the grounds that the author's laptop lacks Bun is refusing on
  a fact about the laptop rather than about the app. What is left out is a Node
  below the `--build-sea` floor, because a row nobody can pick should not be
  there; naming such a version explicitly still explains itself in
  `parseSpec()`, which points at `bun@1.3` being node-compat 24.

  **Every versioned row has passed `isVersion()`, and a `PATH` runtime that is
  not a release is one bare row (SIG-553).** `isVersion()` calls itself the one
  test every source of a version goes through, and three sources went around it:
  what the runtime on `PATH` printed for `--version`, the directory names in
  sigil's own cache, and the ones in Bun's. A row is `<runtime>@<version>`, which
  `parseSpec()` refuses for anything else, such as a Node `v27.0.0-rc.1` or a
  wrapper printing its own banner, and its label is drawn, so a control
  character in it is garbled by the canvas. (A Bun canary prints its release
  number for `--version` and only `--revision` says `-canary`, so it reaches the
  picker as an ordinary row.) The registry's LTS codename is escaped in its label
  for the same reason. The cache names
  are left out of `local()`: nothing legitimate is named otherwise, and a
  directory name is a string somebody else chose. `choices()` asks again of
  every version it is handed, since it is a pure function of lists and a row's
  value has to survive `parseSpec()` whoever built the list.

  The `PATH` runtime is **not** filtered in `installed()`, because `resolveExec()`
  resolves a versionless spec to it, canary or not, and filtering there would make
  `--runtime bun` with a canary installed download a release instead -- a change
  to what the flag means in order to tidy a menu. It is offered as one row whose
  value is the bare name, `bun`, which is what that spec already resolves to, and
  whose label is `bun <version, escaped>  (installed, not a release)`, cut at 40
  characters before it is escaped because it is whatever the executable printed.
  `local()` answers it last and apart from the sorted releases, since it has no
  place in an order and `compare()` of a canary is `NaN`. A `PATH` runtime that
  _is_ a release keeps its ordinary `bun@1.4.4  (installed)` row and no second
  one. A non-release **Node** gets the row only when `canBuildSea()` accepts it,
  which is the test `resolveExec()` applies to that same executable: one it
  refuses is downloaded over, so a row saying "the one on `PATH`" would be untrue
  of it, and is left out. Covered by `test/runtimes-picker.test.ts`, and the
  bare row building with the `PATH` executable and fetching nothing by
  `a bun on PATH that is not a release` in `test/package-command.test.ts`.

- **A version is a path, so it is exactly `<major>.<minor>.<patch>` wherever it
  came from, and where it lands is checked as well (SIG-251).** The version
  names the directory a downloaded runtime is renamed into and `chmod 0755`'d in,
  `<cache>/<runtime>/<version>`, and `parseSpec()` checked it with
  `/^\d+\.\d+\.\d+/` and no `$` -- so a version only had to _start_ like one.
  `join()` normalises, and
  `node@26.12.1/node-v26.12.1-darwin-arm64.tar.gz#/../../../../../../tmp/pwn` put
  the install at `~/Library/tmp/pwn`, measured. Three things reach that path:
  `--runtime`, `package.runtime` in `sigil.json` (through the same
  `parseSpec()`), and a registry's release listing, which `latestNode()` and
  `latestBun()` passed through unchecked. All three now go through one
  `isVersion()`, a listing row that is not a version is not offered -- the line
  falls through to its next row that is -- and a cached listing is held to the
  same rule, because a file on disk is one more place a version comes from.

  `cacheDir()` is the last gate, and it asks two questions rather than one: the
  pattern, and whether the directory it names is inside the cache by
  `isInside()`. They are two locks on one door and that is measured, not
  asserted -- with the `$` sabotaged away, the tests on `cacheDir()` and on
  `resolve()` still pass because containment holds, and they fail only when
  both are removed. A pattern is a claim about what a string may say; containment
  is the claim about where the write lands, and it is the one that survives
  somebody loosening the pattern without knowing what it was for. The tests stub
  `fetch` and mock `cache()`, and nothing is downloaded.

  `isInside()` lives in `@ttylabs/sigil/paths` (SIG-1008; it was in `discover.ts`
  beside `isFile()` until the installer wrote a second copy of it, with a
  different answer for `..foo`), and it is one definition of a question that was
  written out twice before this needed it twice more: `undo()` and `isAppsOwn()`
  in `bundle.ts` ask it now instead of spelling the separator rule themselves. `assertCleanable()` asks the opposite question --
  whether the output directory is or holds the app, or anything the build
  reads, not whether a path is under a directory -- through `holds()`, which is
  `isInside()` plus the path itself, and by identity on disk; see "...and it
  refuses an `--out` that holds anything the build reads".

  Prereleases were already refused by `latestBun()` and are now refused when
  typed, too: `bun@1.3.14-canary.1` used to pass `parseSpec()` on the strength of
  its first six characters. That is a narrowing, and the right one -- the cache
  directory and the npm tarball name are both built from the string, and a
  version grammar that is "starts with three numbers" was never a grammar.

  The 404 message named `--runtime-version list`, a flag this command has never
  had -- the entry above is the reason there is no such flag. It names
  `--runtime <runtime>@<version>` now, and the picker, which is the real way to
  see what exists.

- **A downloaded runtime is checked against its own origin's digest before it
  is extracted, and a cached one is checked again on every use (SIG-411).** The
  runtime is executed on the author's machine and then embedded in every binary
  they ship, and `download()` used to `fetch` it, `tar -xf` it and cache it with
  no comparison of any kind -- so a CDN, a mirror or a TLS-intercepting proxy
  serving a modified `node` or `bun` got it run, kept indefinitely under the XDG
  cache, and shipped. The URLs were already sound (hard-coded HTTPS, the strict
  `isVersion()`, `cacheDir()` containing the path); the bytes were what nobody
  asked about.

  What it is checked against is the digest the origin publishes **for that
  file**, so an arbitrary `--runtime node@x.y.z` keeps working: there is no table
  of digests shipped here to go stale, and no signature is checked.
  - **Node:** the line for the exact archive name in `SHASUMS256.txt` beside the
    release (sha256). No line, or two lines with different digests, is a refusal.
  - **Bun:** it is downloaded as npm's `@oven/bun-<triple>` tarball, so the
    digest is the `dist.integrity` (sha512, SRI) of that version of that package,
    read from the registry's per-version document
    (`registry.npmjs.org/@oven%2fbun-<triple>/<version>`), not the full
    packument, which is megabytes. The `bun` packument that `latestBun()` reads
    describes the wrapper package and says nothing about this tarball.

  The digest is fetched **first** and the archive hashed **before it is written
  or extracted**, so a version the origin does not list costs a few hundred
  bytes, and `tar` never parses bytes nothing has vouched for. A mismatch names
  the runtime, the file, the digest document, expected against actual, and says
  nothing was extracted or run; a missing line or integrity names the runtime,
  the document and the file and says nothing was downloaded. The test serves bytes that are not an archive at all, so a
  refusal that came from `tar` would read `Could not extract` instead.

  `redirect: 'error'` is on both requests a runtime makes (the digest document
  and the archive), because none of these hosts redirects for the four URLs: probed with `curl -sI`, Node's archive and
  `SHASUMS256.txt` and npm's tarball and version document all answer `200` with
  no `Location`. A host that starts redirecting fails loudly rather than handing
  the digest or the bytes to somewhere nobody named. That arrives as undici's
  `fetch failed` with the reason in `cause`, which `errorHandler()` never
  renders, so `get()` rethrows a sentence naming the runtime, the URL and the
  reason -- "answered with a redirect" for that one. The reason is not always a
  `message`: a refused connection to a host with both an IPv4 and an IPv6
  address is an `AggregateError` with an empty one and the answer in `code` and
  `errors`, so it falls through those, and it is escaped, being text from the
  network. The **body** is read inside the same translation, which it was not at
  first: the archive is tens of megabytes and the read most likely to fail, and a
  reset mid-body is a bare `terminated`, a timeout one is `The operation was
  aborted due to timeout`, and a captive portal answering `200` HTML to the Bun
  version document was a raw `SyntaxError` -- now "did not answer with JSON". The version **listings**
  (`fetchJson()`) are not part of this and are unchanged.

  **The cache.** What is written beside an executable is `sigil-verified.json`:
  the runtime, the version, the archive's file name, its origin digest and
  source, and the sha256 of the executable that came out of it. `resolve()` calls
  `distrust()` for an executable under sigil's own cache and re-hashes it against
  that record on every use; no record, an unreadable one, or a mismatch removes
  the **whole entry** and falls through to a fresh download, so a refusal never
  leaves the unverified binary behind for next time -- and the run says so
  (`The cached node X has no verification record, so it was removed.`) rather than
  claiming the runtime was never on the machine (`fetchNote()`, so the sentence
  is asserted rather than only printed; a record that exists and does not parse
  is `has no readable verification record`). The record is written to the
  scratch directory and **renamed** in, never written in place, since a write in
  place truncates first and a concurrent build reading that window would remove
  a good entry; and it lands **before** the binary is renamed into place, because
  the binary's presence is what makes an entry visible to `local()` and a binary
  with no record is one `distrust()` throws away.

  **An interrupted run's scratch directory is removed once it is an hour old.**
  Ctrl-C ends node without running a `finally`, and with a directory per run each
  interrupted one stayed for good -- measured, four left behind and 9.5 MB each
  for a 5 MB archive, a few hundred MB for a real one. `sweep()` removes
  `<version>.partial-*` entries older than an hour at the top of `download()`,
  and a live download touches its directory at least every few minutes, since each
  step is capped by `TIMEOUT`. So only a process suspended for an hour or more, or
  a cache on a network file system with a skewed clock, can lose its directory;
  it then fails with `ENOENT` and caches nothing, which is safe. It is silent,
  best effort and per entry: one that cannot be examined or removed -- a dangling
  symlink -- does not stop the ones after it.

  **A cached runtime nothing has used for thirty days is removed, and "no sweep" was never chosen
  (SIG-1134).** The cache said "no sweep" only because `sweep()` was written for `.partial-*`
  directories, and an app that moves from one Bun release to the next kept every older one -- 60 to 150
  megabytes each (measured: `node` 147 MB, `bun` 89 MB) -- for good. The rule is last use, which a user can predict: `sweep()`
  removes a `<major>.<minor>.<patch>` directory whose last use is more than thirty days ago. The
  last use is `.sigil-used` in the entry, which `resolve()` and `bunTargetRuntime()` touch with one
  `utimes` when they hand an entry out of sigil's own cache -- _before_ the check that hashes it, so the hash's tens of milliseconds are not spent looking stale to another build's sweep -- and which `download()` touches when it
  lays down a new one. It is the entry's own record because an executable's access time is not
  one: a `noatime` mount never moves it, and `relatime` moves it once a day. Measured, a `utimes`
  is 5 microseconds a build, beside the 25 ms that re-hashing a 60 MB runtime already costs there
  (`distrust()`, on every use, on a machine at load 22). Why not a version count per runtime and
  target: a count removes what the user chose last month because they installed three newer ones to try,
  where a time cannot.

  The sweep runs where the `.partial-*` one does, at the top of `download()`, so it only runs when
  something is being downloaded into that cache -- a build that finds its runtime cached sweeps nothing,
  and a `bun-targets/<triple>` is swept by a download into it and by any other download (SIG-1158, below).
  Best effort and per entry, like it: a directory that cannot be examined or removed is skipped, silently,
  and what a Windows lock leaves of a half-removed one is either an entry `distrust()` discards (no record) or a complete one with its marker gone, which the next sweep gives thirty more days. It is
  `rmSync()` once, not `removeScratch()`'s retries, so an entry a scanner holds costs nothing and is tried
  again by the next download. **What it never removes:** an entry with no marker is given one and kept,
  because it is from before the marker existed or has just been made, so the first sweep after an upgrade
  starts everyone's thirty days instead of ending them; and the age is the later of the marker's and the
  directory's own modification time, so an entry a download is renaming into is as recent as that
  rename. A name that is not a version, and anything that is not a directory, is left alone, and so is
  a runtime from `PATH` or Bun's own cache, which sigil never wrote. **The limit, and how it sits beside the two windows of SIG-1133 below:** the sweep is a third way
  for another build to remove an entry, and it does not widen either of those. A build _using_ an entry
  has just touched it, so it is thirty days from stale, and the only entry a download fills that can be
  stale is a leftover (SIG-1129) that could not be removed -- which `lay()` touches, and renames a record
  into, before the executable moves, so the sweep reads it as fresh from then on. What is left is a
  sweep that read that leftover's marker and directory before `lay()` and removes it after: a
  window of a few milliseconds, against the tens a hash takes, needing a thirty-day-old leftover and a
  second build downloading a different version in that instant. If it lands between the record and the
  executable, SIG-1133's `ENOENT` path puts both down again; if it lands before the first `lay()`'s
  record rename, that is retried the same way (SIG-1159, below). Nothing
  unverified is used either way. Two more limits, both costing a re-download and nothing else: a cache restored from CI carries its old modification times, so an entry restored at over thirty days is swept by the first download in that run; and `utimes` with an explicit time is the file's owner's to do, so in a cache shared between users a marker the other user owns cannot be touched, and that entry is swept thirty days after the last use by its owner -- except by a build that was refused the mark, which leaves the entry alone while it runs (SIG-1196, under SIG-1181 below). A
  user can clear the whole cache by hand at any time -- it is only ever a re-download -- and
  the README's "Packaging a binary" says where it is.

  **A download sweeps every Bun cross target's directory, not only its own (SIG-1158).** SIG-1134's
  sweep ran over the directory a download writes into, so a `bun-targets/<triple>` for a target the
  app stopped building for -- never downloaded into again -- kept its last runtimes for ever, which
  is the one case the sweep exists for. `download()` now also calls `sweepTargets()`, which runs
  `sweep()` over every other directory in `bun-targets/`, for a download of the host's `node` or
  `bun` as much as for one into a triple: any download, since the sweep runs where a download runs
  and it is the only moment sigil is already touching the cache. It is the same rule and the same
  best effort -- thirty days of disuse, an unmarked entry kept and given its clock, a stale
  `.partial-*` removed, one entry per catch, silent -- and no setting: the ticket's alternative, to
  document that abandoned targets are kept, leaves the cost the sweep was written to remove. What it
  does not do: it does not sweep `node/` or `bun/` (SIG-1181 adds that, below); and it does not remove a triple
  directory the same sweep emptied (SIG-1183 removes a dormant one, below). The cost is one
  `readdir` of `bun-targets/` and one of each triple on a download, which already spawns `tar` and
  hashes an archive. A build that finds its runtime cached still sweeps nothing. A link in `bun-targets/` to a directory is followed (`statSync()`, SIG-1200: a target's directory linked to another disk is supported, and a download into it follows the link, so the sweep must agree), and the link itself is never removed as dormant (SIG-1183's `rmdirSync()` is skipped for it, since on Windows it would remove the junction); what is _below_ it is not followed (SIG-1182). **What it widens:** the window SIG-1134 records above, a sweep reading an entry stale and removing it just after another build marked it, was one a download _into that triple_ could open, and is now one any download can; it is the same microseconds, costs the other build a rerun, and uses nothing unverified. Tested in
  `runtimes-sweep.test.ts`, sabotaged by removing the call.

  **A download sweeps `node/` and `bun/` both, so moving an app from one runtime to the other does
  not strand the old one's cache (SIG-1181).** SIG-1158 reached every `bun-targets/<triple>` and
  left the two host directories to their own downloads, so an app that switched from Node to Bun
  (or back) never downloaded into the one it left and kept its runtimes -- 147 MB a Node, 89 MB a
  Bun -- for ever: the case the sweep exists for, by another route. `download()` now also calls
  `sweepHosts()`, which runs `sweep()` over whichever of `node/` and `bun/` it has not just swept.
  The same rule, best effort and silence as the triples, no setting, and a link where either
  directory belongs is followed to where it points (`statSync()`, SIG-1200: it was `lstatSync()` until then, which skipped the other directory while a download into the same link was followed, so the two paths disagreed; linking `node/` or `bun/` to a bigger disk is supported, and sweeping it follows). It is a
  second function beside `sweepTargets()` rather than a widening of it, because the two walk
  different things -- two fixed names and a directory of triples -- and a sibling edit to either
  (SIG-1182, SIG-1183) then stays in its own function. It costs one more `readdir` and a few `stat`s on a download, and it widens the SIG-1158 window again
  in the same way: a sweep reading an entry in `node/` or `bun/` stale and removing it just after
  another build marked it could be opened only by a download into that directory, and now any
  download can open it -- the same microseconds, costing the other build a rerun. One case is new and
  is guarded (SIG-1196, which began as a recorded limit): `package` resolves its bundler from `bun/` and then downloads a
  cross target's runtime, which now sweeps `bun/`; the bundler was marked a moment before, so it is
  fresh, unless the mark could not be written (a cache shared between users, SIG-1134) and the entry
  is already stale -- when the build used to remove the bundler it was about to use and fail once. A cache shared between
  users is a supported setup, so `markUsed()` now remembers, for the life of the process, every entry whose mark it tried and failed to write
  (`unmarked`), and `sweepUnused()` leaves such an entry alone, however old its marker says it is: the marker's age is
  the other user's, and what this build is using is the one thing it can say. It is per process and not on disk, because a second
  marker would be exactly what the first could not be written; a mark that later succeeds forgets it (a markerless entry the sweep itself could not mark joins the set too, which changes nothing, since the sweep keeps an unmarked entry anyway), and an entry a different
  process was refused a mark for is swept as before, thirty days after its owner's last use. A build that finds its runtime cached still
  sweeps nothing. The refused-mark guard is tested in `runtimes-sweep.test.ts` ("should keep an entry whose use this build was refused a mark for", the cross-target schedule above; sabotaged by making the check in `sweepUnused()` never true). Tested in `runtimes-sweep-hosts.test.ts` both ways, sabotaged by removing the
  call and, for the link, by `lstatSync()` (SIG-1200 reversed what the test asserts: the linked directory is swept through the link); the SIG-1134 test "should sweep only the runtime it is
  downloading into" asserted the opposite and was removed from `runtimes-sweep.test.ts`.

  **The sweep follows no link below the directory it sweeps, and neither does a mark (SIG-1182).** SIG-1158 used `lstatSync()` for what is directly
  under `bun-targets/`; `sweepUnused()` now does for a version directory and for the marker in it, which
  were read with `statSync()`. A version directory that is a link, or a marker that is not a regular file,
  is skipped: not marked, not removed, not read -- so an entry whose marker is a directory or a link is kept for ever, which a marker that is not a file has no business being. `markUsed()` follows no link either: it `lstat`s the marker before `utimes`, and creates a missing one with `wx`, which fails on a dangling link instead of making its target, because the use path (`resolve()`, `bunTargetRuntime()`, and a download filling an entry) would otherwise do what the sweep no longer does. The directory a sweep is _given_ is followed, and so is a link where the other host directory or a Bun target's directory belongs (SIG-1200): a download writes into it through the link anyway, and linking `node/`, `bun/` or a target's directory to another disk is supported, so sweeping and downloading agree. Only a link _below_ that directory is refused, which is this paragraph. Measured before the change, on macOS: `utimes` followed a link and
  put a `.sigil-used` into the directory it pointed at, and a marker that was a dangling link had
  `markUsed()` create its target through `writeFileSync()`; the thirty-day removal was _not_ a hole,
  since `rmSync()` removes a link and never what it points at (Windows measured since, below), so the ticket's "target removed" is the
  one half that did not reproduce -- the link itself was removed, which a skipped link no longer is. A
  stale `.partial-*` is read with `lstatSync()` too: a link is aged by its own time rather than its target's, and removed as a link, never through it. Tested in `runtimes-sweep-links.test.ts` with a
  junction, so Windows makes one without privilege; the dangling file link is skipped on Windows,
  where a file symlink needs one. Sabotaged by putting `statSync()` back.

  **`rmSync()` on a junction removes the junction and nothing it points at, on Windows as on macOS
  (SIG-1199).** SIG-1182 left the Windows half unmeasured, and the two `rmSync(at, { force: true,
  recursive: true })` calls on a cache entry in `runtimes.ts` -- a stale `.partial-*` and a stale
  version directory -- are the ones it would have mattered for. Measured on the three Windows CI jobs
  (node 22, 24 and 26, `windows-latest`, one PR), all with the same answer: a junction to a directory
  outside a scratch cache, holding a file and a nested one, is removed by `rmSync()` and the
  directory, the file and the nested file all survive; a junction whose target had been removed
  first is removed without throwing; and `lstatSync()` reports a junction as a symbolic link with
  `isDirectory()` false, which is what `sweepUnused()`'s skip reads. So no junction check was added
  before either `rmSync()`: there is nothing it would prevent, and `sweepUnused()` skips a link
  before it reaches the call in any case. `runtimes-junction-rm.test.ts` keeps the measurement as three tests that run
  on every platform (a junction is an ordinary symlink off Windows), and its first assertion is that
  the directory it removes in is under `os.tmpdir()`. Sabotaged by removing the target instead of the
  link, which fails the first test.

  **An empty `bun-targets/<triple>` directory is removed once it has been dormant, and a build whose
  directory vanishes makes it again (SIG-1183).** SIG-1158 left the directory of a target the sweep
  had emptied, because removing it could land between another build's `mkdirSync()` of it and the
  scratch directory that build makes inside, failing that build with an `ENOENT` for a directory it
  had just made. Three rules make the removal safe, and none needs a lock. **One:** `sweepTargets()`
  removes a triple with `rmdirSync()`, never `rmSync()`, so a directory that holds anything -- an
  entry another build made a moment ago, a file nobody here wrote -- is refused by the file system
  rather than judged by a listing that may be stale; and only after `sweep()` has been run over it.
  **Two:** only a triple that is empty and whose own modification time is more than thirty days old
  is removed -- and a triple that is a link never is (SIG-1200), since `rmdirSync()` of a junction removes it on Windows. A directory's modification time moves when an entry is made or removed in it, so the
  sweep that empties a triple starts its thirty days instead of ending them, and a target somebody
  built for last week is not a candidate: the only build that can be about to make a triple is one
  reviving a target nobody has built for a month. The cost is that an abandoned target's directory
  outlives its last entry by thirty days, and a cache restored from CI with old modification times
  loses its empty directories at the first download. **Three:** `scratch()` makes the cache
  directory as late as it can be, after the sweeps (it was before them), and when the make inside it
  finds the directory gone it makes it again and retries once; a second loss -- a third build that
  read the old directory's age before the first removal -- is a `CLIError` that
  says another build removed its cache directory twice, and an error that is not an `ENOENT` is the
  caller's as it was. It is not SIG-1159's `place()`, which retries the two `lay()`s that put a
  record and an executable into an entry: this retries the creation of an empty directory, so
  nothing in it needs the entry's record put down again, and the two do not share a helper -- they
  guard different steps, and the only line they share is "once". Nothing unverified is used either
  way. **Windows, measured (SIG-1197): a make answers `EPERM` while the removal is in progress, and
  `scratch()` waits it out.** The worry recorded here was a directory removed while another
  process holds it lingering as delete-pending and refusing a new entry with `EPERM`. Two probes on
  the three Windows jobs (node 22, 24, 26, `windows-latest`) split it in two, and the first answer
  alone was the wrong one to stop at. **Finished:** one process holds the directory and another
  removes it, and only then something is made inside. A process whose working directory it is
  refuses the removal, `EBUSY` from `rmdir`, and the directory stays usable. A process that holds it
  with `fs.opendirSync()` or `fs.watch()` does not refuse: `rmdir` succeeds, `stat` and
  `existsSync()` say it is gone at once, `mkdir` and `mkdtemp` inside it answer `ENOENT`, and
  `mkdir` with `recursive` makes it again while the old one is still held -- which is what
  `scratch()` already did, so `ENOENT` is not the problem. **In progress:** one process loops
  `mkdir -p` and `rmdir` of a directory (optionally holding it with `opendirSync()`) for eight
  seconds while another loops `mkdtemp` inside it, scratch()'s own retry included, and a tally of
  every code the second saw has `EPERM` in it on every node and both holders: 0.4 to 3.7 percent of
  the first `mkdtemp`s (node 22: 214 of 5,829 with no holder and 29 of 6,782 with one; node 24:
  260 of 9,016 and 165 of 13,590; node 26: 34 of 4,478 and 34 of 5,585), and the `mkdir -p` of the
  directory itself answered it too (136, 156 and 46 times without a holder). It is the window
  between a remover asking for the removal and closing its handle, in which Windows reports the
  directory delete-pending; the repl-history lock records the same answer for a name another
  process had just unlinked (`contended()`, in `packages/sigil/src/components/AGENTS.md`). It
  needs a loop of thousands of removals to see, which is why nothing before this saw it, and the
  dormancy rule is what keeps a real build from meeting it more than rarely.

  So `scratch()` makes both the cache directory and the scratch directory through
  `whileBeingRemoved()`: an `EPERM` **on Windows only** is tried again after 10, 20, 40, 80 and 160
  ms, the last attempt's own error is thrown if it persists, and every other code goes straight
  through to the `ENOENT` rule above -- which now wraps the make of the cache directory as well as
  the make inside it. The same tally had a third answer: the recursive `mkdir` of the directory
  itself answered `ENOENT` 380 to 739 times per job without a holder (11 to 18 percent of the
  `mkdtemp`s that had failed with it first), because a recursive `mkdir` is not atomic and a removal
  can land while it looks; it reproduces on macOS (two processes, 224,899 `ok` to 66,711 `ENOENT`).
  It was outside the `try` and escaped raw, so it is inside it now, on every platform, and a second
  loss is the same "removed twice" error. On every other platform `EPERM` is a permission the user
  lacks and waiting changes nothing; on Windows it can be that too, and costs 310 ms before the
  same error. The wait is `sleepSync()`, which the toolchain imports from
  `@ttylabs/sigil/internal/toolchain` rather than writing a fourth `Atomics.wait` (SIG-741 is why
  there is one). `renameWithRetrySync()`'s set of three codes and 1,000 ms schedule were not reused: a
  rename is held by a scanner for as long as it likes, and this is a window of microseconds, so
  `EBUSY` and `EACCES` stay unretried here. A remover that does not use POSIX delete semantics
  (an older Windows, a volume that is not NTFS, another program) is not measured. Tested in
  `runtimes-triples.test.ts` with the platform set to `win32` and the `node:fs` seam throwing
  `EPERM`, and sabotaged two ways: the platform check turned off (three failures) and turned on
  everywhere (the "anywhere else" test fails). The real race is not pinned: it is a loop
  that sees the answer in a few percent of its tries and a test must not depend on that.
  `runtimes-held-directory.test.ts` pins the finished half with real holders, on Windows only, and
  touches no cache: every path in it is the file's own temporary directory.

  Nor does the second rule hold on a file system that does not move a directory's
  modification time when an entry is made or removed (FAT, some network mounts): there the sweep that
  empties a triple removes it in the same pass, which is still safe, because of the first and third
  rules, and only costs the build the retry. `node/` and `bun/` are never removed: they are not triples and each is the cache
  of a runtime this machine uses. Tested in `runtimes-triples.test.ts` -- the race is made through
  the `node:fs` seam at the moment the scratch directory is made -- and sabotaged four ways: the
  retry removed, `rmSync()` for `rmdirSync()`, the age check removed, and the call removed.

  **A removal of the directory that fails never replaces the download's own error, and never
  fails a runtime that was verified and cached (SIG-1125).** The `finally` goes through
  `removeScratch()` from `@ttylabs/sigil/extensions/install`, which swallows, and what it leaves is
  exactly what `sweep()` is for. `compile.ts`'s two temporary directories use it too, with no sweep:
  they are the operating system's. The reasons and the rest are under `removeScratch()` in
  `packages/sigil/src/extensions/install/AGENTS.md`.
  `compile-real-busy.test.ts` holds a `sigil-compile-*` directory with a process whose working
  directory it is, on Windows only, and nothing mocked: the compile's own error is kept, a built
  binary is the result, and the directory is left -- on node 22 the real removal answers `EBUSY` from
  `rmdir` and on 24 and 26 `EPERM` from `rm`, which the swallow never reads (SIG-1131).

  **An entry that failed its check and cannot be removed is still never used (SIG-1129).**
  `distrust()` removes it through `removeScratch()` and answers "not usable" whether or not
  that worked; it never throws, so it cannot replace an error a caller is already failing with.
  The entry is safe to leave because every use asks `distrust()` again and a download renames over it,
  and the sweep above removes it once it has gone thirty days unused. The second removal of one entry in a build -- the rename `catch`'s, after `resolve()`'s was refused -- is
  tried once and not retried (SIG-1161), which cut the Windows flow from 13.4 s to 7.4 s on node 22 and from about 5.5 s to 3.5 s
  on 24 and 26; the measurements and what keeps its retries are in the same `packages/sigil/src/extensions/install/AGENTS.md` entry. Recorded in the "A cached runtime that failed its check and could not be removed is unused" entry of
  `packages/sigil/src/extensions/install/AGENTS.md`.

  **A download writes the record before the executable, and that order stays (SIG-1133).** The
  alternative -- the executable first -- leaves an entry that is a binary with no record, which is
  what `distrust()` throws away, for the whole of every download into an empty entry: so any build
  looking then loses a download in progress, in the ordinary case with no leftover at all. What the
  order costs is one window, and only where a leftover executable (SIG-1129) sits
  under the new record. Build A is the download; build B is any `resolve()`:

  1. A moves the new record into the entry. The leftover executable is still the one there.
  2. B finds the executable, hashes it, and it does not match the record it was just given.
     B removes the entry, A's record with it, and says so (`fetchNote()`: it no longer matches its
     verification record, and was removed) -- which is true of what B found.
  3. A moves the executable. The directory is gone, so the rename answers `ENOENT`.

  What A does is **put the record down again and move the executable once more**, from its own scratch
  directory, where both still are. A's outcome is the verified runtime, with no message, because
  nothing was wrong with it. B downloads, which is the whole of what the window costs: one archive
  that did not need fetching. A second removal in that gap ends in `Could not cache <runtime> <version>:
  another build removed its cache entry twice` rather than the rename's own `ENOENT`, which says
  nothing a user can act on, and nothing unverified is used. A scratch directory that is itself gone
  (`sweep()` of a download suspended for an hour) is not that: `found` is not there, and it ends with the `ENOENT` of whichever step met that
  first -- the rename's, or the mode's, which is set before it -- and caches nothing, as it always did. **The limit, in two forms:** (1) B reads the record and then hashes the
  executable before it removes -- tens of milliseconds for a real runtime (47 ms for 115 MB) -- and
  if B read the **previous** record, or none, before A's first rename and A's two renames land inside
  that hash, B would remove a complete verified entry that A has already returned. **That form is
  narrowed (SIG-1148):** `distrust()` observes the record's and the executable's identity (file id,
  size, modification and change time as 64-bit integers -- two builds fetching one version write
  byte-identical files, and `tar` restores the executable's modification time, so neither the text nor the
  size nor that time can say; the id and the change time do, which a double would not keep on Windows) before it reads and again before it removes, and an entry that is not what it
  judged is **left**, not judged again, and answered as not usable with `left` of `'replaced'`
  (the note says it was changed by another build, not that it was removed): another build owns it
  now, so the caller downloads, which costs one archive, or finds it verified by its next check. The
  observation is two `stat`s, 2.6 microseconds, beside a 25.8 ms hash of 60 MB (measured at load 7.8),
  so it was worth making. It does not close the form: what is left is the time between the second
  observation and `rmSync()`'s first unlink, microseconds, and **a record or executable renamed in
  after it** is that form's remainder. `.sigil-used` is not observed, so `markUsed()`, which runs before
  the hash, is not taken for another build; and a sweep that removes the entry during the hash is
  seen as a change -- the hash fails, the files are gone -- and is left to the download that follows.
  (2) The same is true of a removal that A's executable rename lands in the middle of: the files are
  unlinked and then the directory, and a rename between the two gets no `ENOENT` and is removed by the
  retry of the directory's removal. **That one is not narrowed**: it sits inside the removal, after the
  last point anything can be re-read. Either ends in a build that cannot find its runtime, and what they
  cost is a rerun. The executable's mode is set before it is moved, so no other step runs between
  the rename and the return. The test drives A and B in one process through the `node:fs` seam: a
  download is synchronous from its last `await` to the return, so a hook on the executable's rename
  is where B starts.

  **Both forms were reproduced between two real processes, and what is left of each is pinned
  (SIG-1147).** `runtimes-two-process.test.ts` runs A and B as two node processes over a scratch
  cache and a stand-in origin that holds a response on request; `runtimes-two-process-child.ts`
  pauses one of them at a named step, so the **schedule is chosen** and every file operation is the
  kernel's -- what a rename does to a directory another process is removing, and what a removal does
  to a file just moved in, is the platform's answer and not a mock's. Three tests, over an entry whose
  executable fails its check:

  - **Form 1, as SIG-1148 narrowed it.** B is paused after it read the stale executable and the record,
    A runs to the end, B goes on. B judges what it read, finds the entry is not the one it looked at,
    and **leaves A's entry alone** (`left: 'replaced'`, "was changed by another build while it was being
    checked"). A's path is still there and verified when A looks. B downloads anyway, so a download is
    all it cost, and B and a third build end on the verified runtime. Before SIG-1148 this same schedule
    removed A's entry, and the test failed by that: disabling the second observation fails this test
    and no other.
  - **What is left of form 1.** B is paused in `rmSync()` of the entry, before its first unlink, which is
    after the second observation. A runs to the end and B removes A's finished entry: A's path is **gone**
    when A next looks, B's note says the entry no longer matched, B downloads and ends verified, and a
    third build uses the entry with no request. That is the window SIG-1148 records as microseconds; it is
    pinned so that a change that closes it has to say so.
  - **Form 2, which SIG-1148 does not touch.** B is paused inside its removal, after the files are
    unlinked and before the directory is, and A downloads into it. A's renames get no `ENOENT` -- by
    reading the code, and not by anything the test pins -- so the recovery above is not entered; B's
    `rmdir` answers `ENOTEMPTY`, and B's retry of the removal takes A's files. A's path is gone, B
    downloads and ends verified. `ENOTEMPTY` is pinned because every platform said it: macOS, ubuntu
    (node 24 and 26) and Windows (node 22, 24 and 26), run 49094790860 of #1092, which ran the
    two tests that existed then, each in 1 to 2 s. What the three read of the observation is only
    that there is a second one: which of its fields matter (a file id, a change time, because two
    builds write byte-identical files) is `runtimes-integrity.test.ts`'s, and these tests would pass
    on a size alone, because the stale executable and the real one differ in size.

  **What none of the three does is hand out an unverified runtime**: across every run below the path a
  build was handed held the verified bytes whenever it existed, and the entry left at the end always
  did. What a build that loses its runtime sees is its own next read of the path failing with the
  operating system's `ENOENT`, which names the path and nothing about why -- the case for a re-check
  before a use is a follow-up, and not a thing this entry closed.

  **A runtime that is gone by the time it is used is resolved again, once (SIG-1156).** `resolve()`
  and `bunTargetRuntime()` answer with a path checked at that moment, and `sigil package` uses it
  seconds later, after the bundle, in `compileAll()`: the window the paragraph above ends on, and
  the one a build can be in for as long as bundling takes, not microseconds. The fix is on the use
  and not on the check. A build holds each runtime as a `Lease` -- the path and what resolves it
  again -- and `holding()` runs the use: every lease is looked at first, and a cached runtime that is
  gone is resolved again (which downloads it, as any build with nothing cached does) instead of
  being handed to whatever opens the path; a runtime that goes **during** the use, which shows as a
  throw with its path gone, is resolved again and the use is made once more. The path is only
  looked at, not hashed: the hash is the check of what was handed out, and a path that exists is
  what `resolve()` already verified, so a second hash per target would cost tens of milliseconds
  of every compile for a window it does not narrow. **Once per use, not in a loop:** a use is one `holding()` call -- a target's compile, or
  `bunVersion()` -- so a five-target build can fetch up to five times over (six with SIG-1190's look before `clean()`), each only after a loss; the budget is
  shared by the leases of one call, so a runtime that goes after another one was fetched again in the same
  call is reported removed without a fetch of its own. A second loss is a `CLIError` -- "The node 25.6.0 runtime was removed from sigil's runtime cache while it
  was in use" -- because a build that cannot keep a runtime across two fetches is losing it to
  something that will do it again. What is **not** a lost runtime is left alone: a failure of the
  use while the path is there is rethrown as it was, and a runtime from `PATH` or Bun's cache is
  never "gone" here, since it is not sigil's to fetch again and its user already gets the error
  they always did. Which is also why the compile sits inside `holding()` rather than a check before
  it: an `existsSync()` before the spawn narrows the window to microseconds and leaves a bare
  `ENOENT` in it. `resolveEmbeds()` runs `bunVersion()` through it too, since that is the first
  thing to execute the `bun` just fetched. `runtimes-lost.test.ts` is `holding()` over a scratch
  cache, `package-runtime-lost.test.ts` is that the command goes through it (the bundle and compile
  are stand-ins; deleting the `holding()` call in `compileAll()` fails all three), and
  `runtimes-two-process.test.ts` has the same schedule as SIG-1147's "what is left of form 1" with
  A's use going through `holding()`: A's path is gone, A fetches again, and ends verified, three
  downloads in all. The cross-target Bun runtime and the `bunVersion()` use are
  `package-bun-lost.test.ts` (SIG-1188, below). A refetch inside `compileAll()` happens after `clean()` has emptied `--out`,
  where the first fetch is before it, so a refetch that fails (offline) fails over an emptied directory;
  before this the same schedule failed with `ENOENT` at the same point. SIG-1190 moved the first look before `clean()` (below).

  **The refetch stays once per use, and a second runtime lost after the first was fetched again is the case that is accepted
  (SIG-1189).** The budget above is one per `holding()` call and shared by every lease in it, and the alternative the owner
  declined is a budget per build (or per lease), which would fetch again after each loss. Two runtimes found gone at one look are both
  fetched, since `refetch()` takes every lease that is gone in a round (`runtimes-lost.test.ts`, "should fetch every lease that is
  gone in one round"). What is reported removed is a use holding two runtimes where one goes and is fetched again, and then the other goes
  later in the same call: two separate deletions inside one compile. That is rare, the error names what happened and what to do ("The node
  25.6.0 runtime was removed from sigil's runtime cache while it was in use ... Run this again."), and a rerun fixes it, because
  `resolve()` and `bunTargetRuntime()` fetch whichever runtime is missing before any lease exists. A build that is losing
  runtimes over and over is losing them to something that keeps doing it, which is why the budget is not a loop.

  **A runtime is looked at once more before `--out` is emptied (SIG-1190).** The paragraph above ends on
  a refetch that fails over an emptied `--out`, and that was the larger half of it: the runtimes are
  resolved before the bundle, the bundle takes seconds, and `clean()` follows it, so a runtime another
  build removed in that time was fetched again **after** the user's previous output had gone -- and
  offline, nothing replaced it. `sigil package` now runs `holding(leases, () => undefined)` over `exec` and
  every cross-target embed immediately before `clean()`: the first half of `holding()` is "look at every
  lease and resolve a cached one that has gone", which is all that is wanted there, so it is the same
  function with an empty use rather than a second check that could disagree with it. A fetch that fails
  now fails there, with the previous `--out` untouched and no compile begun. That is also what `--no-clean`
  gets, for nothing, since the look is an `existsSync()`. **The limit, which is kept:** a loss after that
  look -- in the few milliseconds before the compile, or during it -- is still fetched again by
  `compileAll()`, after `clean()`, and a refetch that fails there fails over an emptied directory. It
  cannot be closed by looking harder, since a runtime can go at any instant, and what would close it is
  building into a scratch directory and moving it over `--out` on success, which is refused here: the
  move is a second way for a release to be half in place, and it changes what `--out` holds while a
  build runs. `package-refetch-before-clean.test.ts` pins both halves (the stand-in bundle removes the
  entry and `fetch` refuses; the previous release must survive, and a loss during the compile must not,
  so the limit cannot widen or close unannounced). Removing the call fails the first.

  **The module refusal is asked before that look (SIG-1193).** `clean()` is also where an `--out` that
  holds a module of the bundle's graph is refused, and the paragraph above put the look first, so a
  runtime lost during the bundle **and** such an `--out` fetched (online) or failed the fetch
  (offline) where it would have refused. Nothing was lost -- the previous output is untouched either
  way -- and the user was told the wrong reason. The refusal is `assertNoBundledModule()`, split out
  of `clean()` the way `assertCleanable()` was, and `sigil package` calls it before the look.
  `clean()` still asks it immediately before the removal, so the emptying stays guarded by the
  question and `sigil build`, which calls `clean()` once from `beforeWrite` with nothing between the
  two halves, behaves as before. `package-refetch-before-clean.test.ts` pins the ordering: the
  stand-in bundle returns a module under `--out`, the entry is removed and `fetch` refuses, and the
  refusal is what is printed. Calling the look before the ask fails that test with `Could not download`.

  **Bun's two uses of `holding()` are tested with a stand-in `bun` (SIG-1188).** The cross-target
  runtime that is embedded is a second lease beside the `bun` that bundles, and `bunVersion()` is the
  first use of that `bun`; `package-bun-lost.test.ts` is each, through the command, with the bundle and
  the compile as stand-ins. Nothing is a real Bun and no case needs one, so none skips when `bun` is
  not on `PATH`. Both runtimes are **fetched** from a stand-in origin that serves real `.tgz` archives
  with their npm integrity, and the cache is seeded by the same `resolve()` and `bunTargetRuntime()`
  the command calls, so each entry carries the record the real code wrote. The cache is a scratch
  directory (`cache()` mocked), never the user's. The embed cases run everywhere: `bunVersion()` is
  answered by the plan there, because what they are about is the lease and not the executable. The
  `bunVersion()` cases are POSIX only, as `runtimes-target.test.ts`'s stand-in is: the `bun` is a shell
  script that prints `--revision`, and a Windows `bun.exe` cannot be written as text. The loss is
  driven in three shapes, because `holding()` does not look at what the use threw and each is a
  different route into it: the script removes its own directory when it is asked and says nothing
  (a version never reported, path gone: the `catch` of `holding()`), the entry is removed after
  `resolve()` has answered and before the first use (the check before `run`, reached by wrapping
  `resolve()` in the module mock; the case records what `bunVersion()` was handed and asserts one call,
  because the `catch` recovers the same loss with the same download and compile counts, and only a
  second call tells the two routes apart), and the entry is removed just before `bunVersion()` spawns, so the
  spawn fails with `ENOENT` (`Failed to run bun`). A real `bun` unlinked while it is already running
  keeps its inode and reports its version, so that schedule is no loss at all. A sabotage of each
  fails: `holding([exec], ...)` in place of the embed's lease in `compileAll()` fails all three embed
  cases, and a bare `bunVersion(exec.path)` in place of the one in `resolveEmbeds()` fails all four
  `bunVersion()` cases.

  **A cross-target embed lost before `clean()` is SIG-1190's look before `clean()` (SIG-1194).**
  SIG-1190's test removes the host runtime, and the embed is the other lease in the same `holding()`
  call. The embed cases above remove it while bundling with the origin still serving, so the refetch
  succeeds and a compile runs; none of them is the failure. `should leave the previous output as it
  was when a cross-target embed went after it was resolved and cannot be fetched again` in
  `package-bun-lost.test.ts` removes the embed in the stand-in bundle -- after `resolveEmbeds()` and
  before the look -- and then `fetch` refuses. The previous `--out` survives, the error names that
  target's download, and no compile runs. Leaving the embeds out of the look empties `--out` and the
  failure moves into `compileAll()`, which wraps the same download as `Could not package`. The test
  asserts the previous output and that the error is not that wrap; the edit fails on the wrap. The
  `compileAll()` sabotage above does not reach this case: the look fails first.

  **Not a test: how often it happens unforced**, which is the answer to "reliably". Measured on macOS
  (arm64, node 26.14), 40 runs a row, two builds started a gap apart over an entry holding a stale
  executable of the given size, with a probe that was deleted, not committed -- load average 4 to 17,
  so the counts move with the machine. **Before SIG-1148**, a removal of a finished verified entry
  (form 1) happened in 0 of 240 runs with a 5-byte executable (gaps of 0, 20 and 60 ms, and with 4,000
  files in the entry), and with a 150 MB one in 0 of 40 at a gap of 0 (both hash at once and both remove
  the stale entry), 27 to 33 of 40 at 20 ms, 39 or 40 of 40 at 30 ms and 40 of 40 at 45 ms, and 0 of 40
  at 100 ms (the first build had finished before the second looked); with 50 MB it was 0 of 40 at 10 ms
  and 20 of 40 at 20 ms. Another build's renames landing **inside** a removal (form 2's window, as far
  as a probe that cannot see between an unlink and a `rmdir` can say) was 2 to 5 of 40 at 20 ms with
  150 MB and 4 of 40 with 50 MB. The path a build was handed was already gone when it looked straight
  away in 3 of 160 runs at 150 MB and 20 ms, and the file left at the end was the verified one in every
  run. **After SIG-1148**, on the merged tree: 0 of 240 for form 1 and 0 of 240 for a renames-inside
  removal, at 150 MB with gaps of 20, 20, 30, 45 and 60 ms and at 50 MB with 20 ms, no path gone at the
  return, and the final entry verified in every run. That form 2's figure fell although SIG-1148 does not touch it is not a contradiction: the ordinary way
  into it was a late removal by a build that had hashed a stale executable, which the second observation now
  skips once the other build has replaced the entry. Every one of those builds still downloaded (two
  archives a run), which is what `'replaced'` costs. So the remainders are real and were not seen
  unforced in 240 runs: a natural-timing test would pass or fail on the runner's load, which is the
  reason the committed tests choose the schedule.

  **The first record is retried like the executable (SIG-1159).** SIG-1133 put the recovery around the
  executable's rename and left the `lay()` before it outside, so a removal of the entry between that
  `lay()`'s `mkdir` and its record rename -- a sweep of a thirty-day-old leftover, or another build that
  took the leftover for a tampered one -- failed the build with the rename's own `ENOENT`, which names a
  path and nothing a user can act on. Both are now one step, `place()` in `download()`: `lay()` and then
  the executable's rename, and **if either answers `ENOENT` while `found` is still there, the whole step
  is run once more**. One helper rather than a second copy of the recovery, and once rather than in a
  loop: the second removal is the `Could not cache ... removed its cache entry twice` error the
  executable's already ended in, whichever of the two met it, and a scratch directory that is itself
  gone (so `found` is too) is still not retried and still ends with its own `ENOENT`. What the change
  moves beyond that: the first `lay()` is now inside the `try` whose `catch` uses a verified executable
  another build left there, so a **non-`ENOENT`** failure of the first record rename (a Windows lock that
  outlived `renameWithRetrySync()`'s second) also looks at the entry before it fails, and answers with the
  verified runtime if there is one -- which is the answer that catch already gave the executable's rename
  for the same cause, and an entry that does not verify is removed and fails with the rename's own error
  as before. **The limit:** the message says another build removed the entry because that is what two
  `ENOENT`s in a row almost always are, and it is inferred, not observed: a cache entry that is a dangling
  symlink makes `mkdir` answer `ENOENT` every time (reproduced by the review), and it is reported the same
  way, with "run it again" which will not help. Nothing unverified is used and nothing is cached either way,
  and it was left as it was because telling the two apart would mean a check that is itself racy against a third
  build recreating the entry (SIG-1184, below, makes the check and accepts that). `runtimes-first-lay.test.ts` removes the entry at the record's first rename (once: the
  build ends verified, with no scratch directory left; every time: the clear error), through the
  `node:fs` seam and a cache of the file's own; with the retry taken back out, all three fail on the
  rename's `ENOENT`.

  **A link at the entry path is not a removal twice (SIG-1184).** SIG-1159's limit above was that two
  `ENOENT`s were reported as another build's doing though a dangling symlink at the entry path makes
  `mkdir` answer `ENOENT` every time. After the second `ENOENT`, `download()` now `lstat`s the entry's
  directory, never following a link: a **link** there ends in
  `<path> is a link to <target>, and the cache entry has to be a directory there`, with `rm` (or `rmdir`
  and `del` on Windows) to clear it and the old message's bare "Run it again." gone, and **nothing or a
  directory**,
  which is what a removal leaves and what a third build recreating the entry leaves, keeps the
  `removed its cache entry twice` message as before. The path and the link's target are echoed through
  `escapeControls()`, since a link's target is whatever its maker wrote. A file at the path, a link to a
  file, a link to itself, and a link whose target is a path under a file do not reach a second `ENOENT`:
  `mkdir` answers `EEXIST` for a file and a link to a file and `ELOOP` for a link to itself (measured by
  the review of SIG-1184), and `ENOTDIR` for a link through a file (measured by the review of SIG-1191).
  They are the same refusal, read on those codes rather than left as Node's error (SIG-1191, below).
  **The limit that stays:** the `lstat` is a second look and is itself racy against a third build -- a
  build that recreates the entry between the `ENOENT` and the look is read as a double removal, and one
  that replaced a link in that
  window is read as nothing -- which is accepted because the answer is only which message is written:
  nothing unverified is used and nothing is cached either way, and the link is never removed or
  followed by the build. Only the entry's directory is looked at; a dangling link at the record or the
  executable path inside an entry is replaced by the rename onto it and never reached this error.
  `runtimes-broken-link.test.ts` makes the link (a junction, which needs no privilege on Windows), and
  with the `lstat` taken out the first two tests of the dangling-link describe fail; with the target
  left unescaped the second does.

  **A file, a link to a file, a link to itself, or a link through a file is the same refusal (SIG-1191).**
  The paragraph above stopped at a dangling link, because a file makes `mkdir` answer `EEXIST` and a
  link to itself answers `ELOOP`, so the build failed with Node's own error before a second `ENOENT`
  could be asked about. A link to a file is that same `EEXIST`: `mkdir` follows the link, sees a file,
  and stops. A link whose target is a path under a file is `ENOTDIR` instead: `mkdir` follows it, and
  the component before the last is a file rather than a directory (measured by the review of SIG-1191).
  Nothing unverified is used in any of them, and the message named the syscall rather than what is in
  the way or how to clear it. So an `EEXIST`, an `ELOOP` or an `ENOTDIR` from `place()` is read by the
  same `leftBy()` as the second `ENOENT`, and thrown as the same `CLIError`: the path, `is a file` or
  `is a link to <target>`, that a directory has to be there, and `rm` (or `rmdir` and `del` on Windows)
  to clear it. `leftBy()` already answers `a link to <target>` for that link, and nothing when the entry
  is a real directory or is not there, so an `ENOTDIR` whose obstacle is not the entry itself is
  rethrown. Anything `lstat` does not report as a directory or a link is called a file, because that is
  what has to be removed and `mkdir` has already refused it. A directory is still not this. Recursive
  `mkdir` does not raise on one, and `leftBy()` still answers nothing for one, so a third build's
  directory keeps the `removed its cache entry twice` message. The `lstat` is still a second look and
  still racy, accepted for the reason above: the answer is only which message is written, and the build
  neither removes what it found nor follows it. `runtimes-broken-link.test.ts` plants each shape in a
  scratch cache. A link to a file, a link through a file, and a link to itself need a privilege on
  Windows that a junction does not, and a junction is a directory link, which `mkdir` accepts, so it
  stands in for none of them. Those three tests skip there; the file runs everywhere, and on Windows
  it is what asserts the hint names `del`. With the `EEXIST`, `ELOOP` and `ENOTDIR` arms taken out, the
  file and the link to a file fail on `EEXIST`, the link through a file on `ENOTDIR` and the self-link
  on `ELOOP`.

  **The removal command is quoted for the shell that pastes it (SIG-1192).** The hint above wrapped
  the path in double quotes. bash, zsh and PowerShell still expand `$` and a backtick inside those,
  and a `"` ends the quote, so a cache path holding one of the three was a command that did not
  remove the path it printed. `escapeControls()` still runs after the quoting, so a control character
  is still not a sequence. On POSIX the path goes through `word()` in `src/shell.ts`, the quoter
  every other pasted command in this package already uses. A path that is one plain word stays bare
  there, and every other path is single-quoted, which is the form those shells do not expand. On
  Windows the commands stay `rmdir` and `del`, which PowerShell runs as `Remove-Item`, and the path
  goes through `windowsWord()` beside `word()`. A backslash is not a plain word, so `word()` would
  single-quote every native path, and `cmd.exe` has no single-quote quoting: the quotes become
  characters of the name, and a space splits the command. Double quotes are what `cmd.exe` and
  PowerShell both read, for a plain path, a space and an apostrophe, and a `"` (U+0022) cannot
  occur in a Windows name. `&` and `^` are literal inside those double quotes in both shells, and so
  is a lone `%`. `cmd.exe` also expands `%NAME%` inside the double quotes when `NAME` is set. The
  expansion happens before quoting is looked at, and the quotes do not stop it, so pasting that
  path into `cmd.exe` removes a different path. A lone `%`, or `%NAME%` where `NAME` is unset,
  stays literal at the prompt. There is no escape for `%` inside quotes at the `cmd.exe` prompt,
  and no one spelling both shells read, so that path stays double-quoted and is right in
  PowerShell only. A path holding `$` or a backtick is a PowerShell single-quoted string, because those two expand
  inside PowerShell's double quotes. PowerShell also reads U+201C, U+201D and U+201E as double
  quotes, so a path holding one of them takes the same form: each ends a double-quoted string. An
  apostrophe in that form is doubled, and so are U+2018, U+2019, U+201A and U+201B, which
  PowerShell reads as single quotes. Doubling each is PowerShell's own
  `EscapeSingleQuotedStringContent`; `'\''` is bash's, which PowerShell reads as a string that
  never closes. Those four are literal inside double quotes, so a path that holds one and none of
  `$`, a backtick or a typographic double quote stays double-quoted. `cmd.exe` reads the
  single-quoted form as characters of the name, and it does not treat the typographic quotes as
  quotes. The path that needs the single-quoted form is the rare one; an ordinary Windows path
  stays in the double quotes the hint used before. Quoting is all of it: `Remove-Item` reads its
  `-Path` as a wildcard pattern, so a `[`, a `]` or a backtick that reaches it intact is still
  wildcard syntax in PowerShell, which this does not handle. Pinned by `should quote a cache path holding` in
  `test/runtimes-broken-link.test.ts`, which hands each printed command to bash and to zsh for `$`,
  a backtick and `"`, by `should leave a cache path that is one plain word bare` for the POSIX bare
  form, and by `should quote a Windows cache path` for a plain `C:\` path, a space, `'`, `$`, a
  backtick, `$` beside `'`, `&`, `^`, a lone `%`, a typographic apostrophe, each of the three
  typographic double quotes, and `$` beside the four typographic single quotes. With the double
  quotes put back on POSIX, the three shell tests fail. A `"` cannot be a file name on Windows, so
  that one case skips there; the other two run.

  **An entry another build replaced is looked at once more, and used if it passes (SIG-1157).** The
  sentences above that say a `'replaced'` build "downloads, which costs one archive" are the state
  before this. `'replaced'` says the entry that was judged is gone, not that what is there is bad:
  another build put it there, and it is very likely a runtime that build has just verified. So
  `resolve()` and `bunTargetRuntime()` ask `distrustOnce()`, which is `distrust()` and, after a
  `'replaced'`, `distrust()` again -- the same record, the same hash, and the same removal if that one
  fails -- and the entry is used if the second look passes, with no request and no "Fetching it
  again" line. **Once and never a loop**: a second `'replaced'` is another build at work again, and
  the build downloads as it did before. An entry that fails its record the second time is removed by that second look and
  fetched, with the **first** answer as what the note says -- `'replaced'`, "was changed by another
  build while it was being checked", which is true -- except when that removal is refused (SIG-1187, below) -- because the second look is only the reason a
  download did not start, and has nothing to say when one did. The rename `catch` in `download()`
  asks it too (SIG-1185, below): it was the one place left calling `distrust()` directly, and a
  `'replaced'` there failed the build with the rename's own error. The second look is a check that
  judges and removes, run when another build is known to be writing, so it can be the SIG-1133
  step-2 remover itself: with a leftover executable under a record
  another build has just laid, a second look that observes before that build's executable rename
  removes its record, and that build recovers through its `ENOENT` path. In almost every timing the
  rename lands inside the second hash and the answer is `'replaced'` again. Nothing unverified is
  handed out either way; it is one more entrant to a window recorded above, not a new one.
  Pinned in `runtimes-reuse.test.ts` (one download, not two, for a Node runtime and a Bun cross
  target; the bad replacement downloads; a replacement that lands again is looked at twice and not
  three times;) and, between two real processes, by form 1 above:
  `archives - before` is **1** where it was 2, and `runtimes-two-process.test.ts` says so. Disabling
  the second look fails ten tests: three of `runtimes-reuse.test.ts`, form 1, the two
  `runtimes-integrity.test.ts` ones that asserted the download, SIG-1187's refused removal, and the
  three rename-refused ones (SIG-1185).

  **A second look whose removal is refused says so (SIG-1187).** The paragraph above says the note
  after a second look is always the first answer, `'replaced'`. That holds except for one case: the
  second look is a `distrust()` and removes an entry that fails its record, and when that removal
  is refused (`left: true`, SIG-1129 -- Windows' `EBUSY` over a directory a scanner holds) the entry
  is on disk, unused, and "was changed by another build ... so it was not used" would leave the
  refusal unmentioned. So `distrustOnce()` returns the **second** look's answer when its `left` is
  `true`, and the note is SIG-1129's: "could not be removed, so it was not used", with the second
  look's `why`. A second look that removed the entry, or found it replaced again, still says the
  first answer, which is the true one. `left` is whether that look's own removal threw (SIG-1195,
  below). Nothing unverified was ever used on the strength of either
  note, because every use checks again and the download lays the verified record and executable
  over what was left. Pinned in `runtimes-second-look.test.ts`; returning the first answer
  instead fails its one test of the refusal.

  **`left` is whether the removal threw, not whether the entry is there afterwards (SIG-1195).**
  `distrust()` used to set `left` from `existsSync(entry)` after `removeScratch()` returned. A
  removal that threw leaves the entry, so the two agreed for the refusal SIG-1129 is about, and
  they disagree when another build recreates the entry in between: the removal worked and the
  note said "could not be removed, so it was not used". SIG-1187 passes that answer through from
  a second look, so the wrong sentence is the one a user reads. `removeScratch()` still never
  throws -- a `finally` depends on that -- and now returns whether its own `rmSync` threw.
  That return is `left`. A path that is there again is another build's entry, and the note says
  the removal worked. Nothing unverified is used either way: every use checks again, and the
  download lays the verified record and executable over whatever is there. The removal's `code`
  and its words are still unread, for the reason SIG-1131 records. Pinned by recreating the
  entry in the `rmSync` seam of `runtimes-integrity.test.ts` the moment a successful removal
  returns; putting `existsSync` back fails that test on `left` being `true`. The same file's
  Bun cross-target case asserts the refused-removal note through `fetchNote()` with a `target`.

  **A rename over a running executable gets the same second look (SIG-1185).** Windows refuses to
  replace an executable another build is running. That build put the same verified bytes there, so
  `download()` uses what is there when `distrustOnce()` accepts it and fails with the rename's own
  error, whether or not the entry could be removed, when it does not. SIG-1157 left this catch
  calling `distrust()` once: it sat inside what SIG-1159 was changing, and a `'replaced'` here never
  started a download, so the ticket that saved a fetch did not name it. SIG-1159 has since landed
  (`place()`), and the reason to look again is the same one. `'replaced'` says the entry that was
  judged is gone, not that what is there now is bad, and it is very likely a runtime the other build
  has just verified. A second look that passes is the executable this build returns. One that fails
  its record is removed by that look, and the build still fails with the rename's own error: there
  is no fetch to start and no note to correct, which is why SIG-1187's refused-removal wording does
  not arrive here. **Once**, as everywhere else: a second `'replaced'` is that same error rather
  than a third look, and the entry the second landing left stays, because a `'replaced'` removes
  nothing. The second look can still be the SIG-1133 remover, the window SIG-1157 already
  records, and the other build recovers through its `ENOENT` path. Nothing unverified is returned.
  Pinned under `a rename over an executable that is in use` in `runtimes-integrity.test.ts`. Calling
  `distrust()` once fails all three: the verified replacement comes back as the rename's `EPERM`,
  the one that does not match is hashed once rather than twice, and a second replacement is hashed
  once and leaves the first landing rather than the second.

  **Both renames into the cache retry what Windows refuses as busy (SIG-723).**
  The record's rename and the executable's go through `renameWithRetrySync()` from
  `@ttylabs/sigil/config`, the retry `writeAtomic()` renames through (SIG-415): on
  `win32` only, `EPERM`, `EBUSY` and `EACCES` are tried again for about a second
  in all, so an antivirus scan or an indexer holding the target for a moment does
  not throw away an archive that has already passed verification. The cli does not
  carry a copy. **What a final failure leaves is unchanged**: the last attempt's own
  error is thrown, and the `catch` around the executable's rename sees exactly what
  it saw before, so the in-use fallback above, the removal of the entry and the
  `finally` that removes the scratch directory run as they did; the test compares
  the cache listing after a retried failure with the one after an un-retried one,
  and both outcomes of the in-use fallback are pinned after a spent bound.
  `download()` is `async` but synchronous inside -- `spawnSync()` for `tar`, sync
  writes -- so the blocking variant is the honest one, and the second it can
  block is no new kind of stall.
  The price is the same one the sigil entry records and lands here: a rename over
  an executable another build is **running** answers `EPERM` or `EACCES` for as
  long as it runs, so that case now waits the whole second before the fallback
  decides to use what is there. **Not reproduced on Windows**, like SIG-415 and
  for the same reason: the tests stage it with a mocked `renameSync` and a stubbed
  `Atomics.wait`, spoofing the platform for the one rename.

  **The scratch directory is `mkdtempSync()`'s, and the archive holds one
  executable.** It was `<version>.partial-<pid>`, which a process killed
  mid-extraction leaves behind and a later one with the same pid -- ordinary in a
  container over a persisted cache volume -- reused without emptying, so
  `findBinary()` returned the first `node` it met in the stale tree and hashed it
  into the record as verified. Measured with the seeded directory:
  `cached binary content: "STALE-0"`. Two `resolve()` calls in one process shared
  a directory for the same reason. `findBinaries()` also refuses an archive with
  more than one file named for the runtime, because the one that is hashed into
  the record is the one that runs; checked against real archives, which hold
  exactly one (Node 24 darwin `bin/node`, Windows `node.exe`; Bun 1.3 `package/bin/bun`
  and `bun.exe`, three platforms). An entry cached before this existed has no record and
  is fetched once more. Only sigil's own cache is checked: a runtime found on
  `PATH` or in Bun's own cache is the user's installation, not something sigil
  fetched, and `local()` is what the picker lists, so it is not re-hashed on
  every listing either -- it costs a hash of ~120 MB (Node darwin-arm64;
  measured 47 ms for 115 MB) once per `sigil package`, when a version is resolved.

  **What this does not protect against, stated plainly.** The digest comes from
  the same origin as the file, so a compromise of nodejs.org or of the npm
  registry itself changes both and passes. The record is not signed and lives in
  the directory it guards, so anyone who can write the cache can write a matching
  record -- it catches a binary that changed under it (a corrupted write, another
  tool, a swap that did not know to touch the record) and not an attacker with
  that access, who could equally edit this toolchain. What it removes is the
  case this was written for: a mirror, CDN or cache serving a modified or stale
  archive while the origin's own digest is intact, and corruption in transit. A
  proxy that terminates TLS and rewrites **every** response, the digest document
  included, is not that case and is the same as a compromised origin here.

  **A Bun cross-target embeds a runtime sigil verified, and `bun` is never
  allowed to fetch one (SIG-442).** `bun build --compile --target=bun-<other>`
  downloads that platform's runtime **itself** into
  `~/.bun/install/cache/bun-<target>-v<version>` and embeds whatever it got, by
  rules sigil cannot see -- so for a long while what sigil verified was the
  bundler it ran and not the runtime that shipped. `Bun.build()` takes
  `compile: { executablePath }`, which embeds the file it names and fetches
  nothing.

  **`bun build --compile-executable-path` exists and is deliberately not used.**
  Bun 1.4.4's `bun build --help` lists it. But Bun 1.3.0 accepts an unknown flag
  silently and **downloads anyway**, so the CLI flag cannot tell a Bun that honours
  it from one that does not, and the first you would hear of it is an unchecked
  runtime in a shipped binary. `Bun.build()` fails visibly on a Bun that cannot
  (see `assertEmbedded()`). That is the whole reason for the API, and a later
  "simplification" to the flag reopens the hole.

  So a target that is not the host's is compiled through that. `resolveEmbeds()`
  in `commands/package.ts` asks `bunTargetRuntime()` for each one before
  `clean()`, for the reason `resolveExec()` is asked there: the same
  `@oven/bun-<triple>` package at the **bundler's** version (asked of the
  bundler once per run with `bunVersion()`, which reads `--revision`, because a
  canary prints its release number for `--version` and only `--revision` says
  `1.4.5-canary.1+237bba51e`; a canary is refused), through the same `download()` --
  `dist.integrity` first, the archive hashed before it is written, a refusal
  naming expected against actual -- into `<cache>/bun-targets/<triple>/<version>/`
  with the same `sigil-verified.json`, re-hashed on every use. The record also
  carries `target`, so an entry copied into another platform's directory is not
  taken for its own. The directory is beside `bun/` rather than inside it,
  because `local()` lists everything in `bun/` as a bundler this machine could
  run. `compileWithBun()` **refuses** a non-host target handed no `embed`, before
  anything is written: a direct caller gets the same guarantee, not a fallback to
  the unchecked path. The host target is unchanged -- it embeds the `bun` that
  compiles, which is what SIG-411 already covers.

  **"Host" is node's answer, and `bun` can disagree.** `isHostTarget()` reads
  `process.platform` and `process.arch`, which are the machine **node** thinks it
  is on: an x64 node under Rosetta beside a native arm64 `bun` counts `darwin-x64`
  as the host, takes the CLI form, and Bun treats that target as foreign. For a
  foreign target Bun looks for `bun-<triple>-v<version>` in its **working
  directory**, then in its **install cache** (`BUN_INSTALL_CACHE_DIR`, else
  `~/.bun/install/cache`), uses what it finds with no integrity check of any kind,
  and only then downloads. So `offline()` closes exactly three things, one per
  place it looks, and both compile spawns run in it:
  - **the network** -- the four proxy variables point at `http://127.0.0.1:0`,
    which refuses at once (port 9 was used first and is wrong: it can be bound
    unprivileged on macOS, and a silent listener hung Bun for good, with no
    timeout on `spawnSync`), and every `NO_PROXY` spelling is deleted, matched by
    lower case because Windows keeps the user's own spelling and looks names up
    without regard to it. `NO_PROXY=*` was measured to go straight past a dead proxy;
  - **Bun's install cache** -- `BUN_INSTALL_CACHE_DIR` is an empty directory made
    for the spawn, so neither the user's own `~/.bun/install/cache` (which holds
    `bun-darwin-x64-v1.4.4` on the machine this was written on) nor anything
    planted in it is read;
  - **the working directory** -- the same empty directory, and the CLI form's
    entry and outfile are absolute for it, as the embedding form's already were.

  Measured: a renamed 1.3.0 arm64 binary as `bun-darwin-x64-v1.4.4` was embedded
  **silently** whether it sat in the cache or in the working directory, giving a
  "darwin-x64" binary that is Mach-O arm64 and reports 1.3.0 -- the dead proxy
  alone never comes into play, because Bun never reaches the download. With both
  directories empty the same compile fails with `Failed to download
  'bun-darwin-x64-v1.4.4': ConnectionRefused` (`FailedToOpenSocket` through sigil),
  and a host-target compile and a `Bun.build()` cross compile with an embedded
  runtime both still succeed. Simulated end to end by setting `process.arch` to
  `x64` under an arm64 `bun` with both places poisoned: refused, nothing written,
  and the error says `bun is not a native darwin-x64 build although node reports
  darwin-x64 (Rosetta?)` -- added because a user otherwise sees a
  `ConnectionRefused` for a proxy they never set. The directory is removed
  afterwards. What is **not** closed is anything else Bun reads, such as
  `~/.bunfig.toml`; none of it is a place a runtime can come from.

  **Baseline and musl.** The runtime npm serves for a triple is its default
  package, `@oven/bun-<os>-<arch>`, and that is what sigil always picks.
  `@oven/bun-linux-x64-baseline`, `-musl`, `-musl-baseline`,
  `@oven/bun-linux-aarch64-musl`, `@oven/bun-darwin-x64-baseline` and
  `@oven/bun-windows-x64-baseline` all exist at 1.4.4. Bun's own
  `CompileTarget.tryFrom` starts from the **host's** baseline and libc, so a
  baseline or musl host's cross targets used to get that variant of the runtime
  and now get npm's default package. Host compiles on such hosts are unaffected,
  since they embed the `bun` that compiles. sigil's targets have no such axis
  (`linux-x64`, not `linux-x64-musl`), so there is nothing to choose between; a
  musl or baseline _target_ is not something `sigil package` can produce.

  **When it is verified and when it is embedded are not the same moment.**
  `resolveEmbeds()` verifies the runtime before the bundle and `compileBun()`
  embeds it **by path** after it, so the window between check and use spans the
  type-check and the bundle. It sits inside the trust boundary this entry already
  states -- the record is unsigned and lives in the directory it guards, so
  anyone who can write the cache can already write a matching record -- and it is
  re-hashed on the way out of the cache, not between there and `Bun.build()`.

  **Measured, not read.** Three approaches were on the table; the first worked,
  so the other two were not built. With the network refused (`HTTPS_PROXY` at a
  dead port, an empty `BUN_INSTALL_CACHE_DIR`), `bun build --compile
  --target=bun-linux-x64` fails with `Failed to download 'bun-linux-x64-v1.4.4':
  ConnectionRefused` -- the control that says the block works -- and
  `Bun.build({ compile: { target, executablePath, outfile } })` writes the
  binary for all five targets, Bun's own cache staying empty. The binary is
  **byte for byte** the one the CLI form writes with the network up for the same
  outfile name, and Bun's cache entry for that target is byte-identical to the npm
  package's `bun`, so it is the same runtime arriving by a route sigil checked. A
  runtime with one byte changed is embedded as given: the marker is found at the
  same offset in the output, which is what `compile-embed.test.ts` asserts with
  the host's own `bun` -- Bun refuses a file that is not an executable of the
  target's format (`InvalidElfFile`), and a hand-built ELF was tried and refused
  for want of a real one's sections, so the host's own is the one valid runtime
  a test can supply offline. Every other test of a cross target goes through
  `test/bun-cross.ts`: a stand-in npm serving a small archive per platform, and a
  `bun` that writes the runtime it was handed as the binary. The suite refuses a
  test that reaches the network (`test/setup.ts`), which is how the three
  existing cross-target tests in `package-command.test.ts` were found: Bun
  downloaded for them out of sight, and sigil's fetch is seen.

  **Two things about running `Bun.build()` that the CLI form does not have.** The
  script runs under `bun`, and a script **loads the `bunfig.toml` of its working
  directory, `preload` included**, which `bun build` does not -- measured, a
  `preload` printed from one and not the other. So it runs in a directory made for
  it with every path absolute, rather than in the app. And a Bun that predates
  `compile` in `Bun.build()` takes the option, ignores it, writes nothing and
  answers `success: true` -- 1.2.20 does and 1.2.21 does not (measured at both,
  with 1.2.15 and 1.2.23 either side) -- so `bunVersion()` refuses a bundler below
  1.2.21 before anything is fetched (since SIG-1387, below 1.3.4), and `assertEmbedded()` stays as the backstop,
  refusing a run that left no binary, or one under half the size of the runtime
  in it. And what is at
  the output is removed **first**, because that size check passes a stale binary:
  with `--no-clean` the last release is at that path, bigger than half the
  runtime, and an old Bun would have shipped it as this run's. Half rather than all: a Mach-O runtime's signature is
  replaced on the way in and the signed result is a few hundred kilobytes under
  the file it embeds.

  **What changed for somebody offline.** A cross target used to work offline
  from `~/.bun/install/cache` if Bun had fetched it once; it needs sigil's own
  cache now, which is filled from npm on first use and re-checked after. That is
  the cost of the check, and it is the same one a host download pays. What this
  still does not cover is the one thing that section already says: the digest
  and the file come from one origin, and the `bun` that bundles is whatever
  `PATH`, sigil's cache or **Bun's own `~/.bun/install/cache`** (`bunCached()`
  lists host-platform entries there) gave it.

  Tested in `test/runtimes-integrity.test.ts` with no network: `fetch` is
  stubbed, the archives are real `tar` archives so a passing download goes
  through the real extraction, and `cache()` is mocked for the reason
  `runtimes-cache.test.ts` records. Sabotage-checked guard by guard -- the archive
  comparison, the missing-line, duplicate-line and prefix-match rules, Bun's
  missing-integrity refusal, the cache comparison, the no-record discard, the
  reason handed to the caller, `redirect: 'error'`, both rewordings of a failed
  request, the scratch directory, the one-executable rule, the record's
  atomicity and order, the empty-reason fallbacks, the body read, the HTML
  answer, the sweep and its per-entry isolation, the rename fallback, the
  unreadable record and the escaping -- and each fails a named test. The order is observed
  through a wrapped `renameSync`, so the test sees what existed beside the
  target at the moment of the move.

  The first test of that file has a timeout of its own (SIG-1069): it is the one that
  runs `tar` and `node --version` cold, and on Windows it took 10.7 s on one CI run where
  the next test, doing the same three spawns, took 0.36 s. The reason is written beside
  the number in the test. There is no shared work to remove, since every test after it is
  already the warm case.

  The archives are built in process (SIG-1083, SIG-1094), by `tgz()` from
  `packages/sigil/test/tar.ts`, which the installer's tests use too -- one tar writer
  for that file, `runtimes-target.test.ts`, `test/bun-cross.ts` and the installer, imported by
  relative path like `executable.ts` and named in `turbo.json` beside it. Each archive a
  test made used to be a `tar -czf` spawn over a directory it had written, and the code
  under test spawns the real `tar` to extract it, so the extraction is still the real one.
  `bun-cross.ts` no longer caches its archive per platform: `tar` stamped the time it
  ran, so two calls gave two digests and the one npm published had to be the one served,
  where `tgz()` writes every mtime as 0 and the same call gives the same bytes. Only
  `unpack-build-output.test.ts` still spawns `tar` to write one, because its subject is
  reading what a real `tar --format=ustar` writes.

  The cross-target half (SIG-442) is `test/runtimes-target.test.ts` (the fetch,
  the cache and the record), `test/compile-embed.test.ts` (the refusal, the shape
  of the invocation through a stub `bun`, and a real `bun` embedding a marked
  runtime) and one case in `test/package-command.test.ts` (npm vouching for one
  archive and serving another). Sabotage-checked guard by guard -- the refusal of
  a non-host target with nothing to embed, the directory the script runs in, the
  no-binary and too-small-binary refusals, the record's `target`, the archive
  comparison on a target download, `resolveEmbeds()`, handing the runtime to the
  compile, the Windows executable name, npm's spelling of the platform, the
  separate cache directory, the release-version rule, the cached reuse, the
  `--no-install -e` form and `executablePath` itself, the last asserted on the
  script's text in a test that runs without Bun (CI installs none), the stale
  output being removed, `--revision` and the canary refusal, the floor, a host-only
  run never asking for the revision, and the dead proxy, the empty install cache
  and the empty working directory in both spawns' environment -- and each fails a
  named test.

- **A missing runtime is resolved, never refused, and getting there took three
  goes.** The tool pre-flight asked `locate('bun')` before the bundle. First
  that was wrong for a **pinned** version -- `--runtime bun@1.3.14` on a machine
  with no Bun refused a build that was about to download exactly what it needed
  -- so it learned to skip the check when a version was named. Reported again,
  and the second report was right about the principle the first fix had missed:
  it is wrong for a **bare** `--runtime bun` too.

  "Package with Bun" is a complete instruction. Sigil can satisfy it by fetching
  a Bun, so `bun is not installed` was an error about the machine for an
  instruction that was about the app. Looking on `PATH` is an optimisation and
  never a reason to stop, so the check is **gone** rather than conditional --
  which took the `pinned` parameter away with it.

  `resolveExec()` is where that lands: a named version is fetched if absent, and
  an unnamed one uses the host's runtime _if it can do the job_. For Bun that is
  simply whether there is one; for Node it is also whether it is new enough to
  build a single executable, which is the symmetric case and equally worth
  fetching past. Measured, the toolchain running on **Node 24.22.1** -- which
  cannot build a SEA at all -- answers a bare `--runtime node` by fetching
  26.12.1 and embedding it, where it used to lecture the user about 25.5.

  What is still a refusal is `codesign`, and the asymmetry is the point: it is
  Apple's, it is not downloadable, and a darwin binary that is not signed cannot
  run. A tool that can be fetched is not a reason to fail; one that cannot is.

  The command-level test asserts this **without a download**, which is what
  keeps it a test rather than a network call: `PATH` is emptied, so the old
  check would fire, and the target is one Bun has no runtime for -- so the run
  still refuses, for a reason about the target rather than about `PATH`.

- **...and the node that passed that check has to be the node that compiles,
  which for a bare `--runtime node` it was not.** `resolveExec()` answered
  `undefined` for an unnamed version, meaning "whatever the host has", which is
  what the compile functions default to -- and for Node those are **two
  different binaries**. The check reads `installed('node')`, which is
  `whichSync('node')`, while `compileSea()`'s fallback is `process.execPath`,
  whatever is running sigil. So the capability question was asked of one
  executable and `--build-sea` was handed to another.

  What that costs is a refused build over a machine that has everything it
  needs, and it is **measured** rather than reasoned. With Node 26.10.0 first on
  `PATH` and sigil running under `bun` -- `bun packages/cli/src/sigil.ts package
  ... --runtime node`, which is how anybody who has bun runs a TypeScript
  toolchain -- the check passes on the Node 26 and `assertBuildSea()` then
  refuses: `Node 25.5 or newer is needed to package with Node, and
  /Users/chris/.bun/bin/bun is 1.4.4`. That is the refusal the entry above exists
  to have removed, arriving anyway, about a runtime nobody named. The same
  invocation after the fix writes a 138.9 MB `darwin-arm64` binary, ad-hoc
  signed, which answers `--help` and `greet Ada`. A sigil on Node 24 with a Node
  26 on `PATH` is the same divergence with a plainer cause, and this was measured
  with `bun` because the two nodes it needs are not both on this machine --
  what the probe has to produce is a `process.execPath` that cannot build a SEA,
  and bun is one.

  **The other direction is not fixed by this, and saying otherwise would be the
  easy mistake.** Node 24 on `PATH` under a sigil on 26 fails the check and
  resolves from the registry -- a download on a cold machine, a cached runtime on
  a warm one -- and it does that both before and after, because what fails is the
  check itself rather than the hand-off. Only the paragraph below would close it.

  The fix is to return the executable that was checked, and the shape of it is
  that `here.path` is asked in the **condition** rather than only used in the
  body: one expression decides and supplies, so the two cannot come apart again.
  It also makes a bare runtime agree with its pinned spelling, which is the
  deeper reason it is right rather than merely sufficient --
  `--runtime node@<whatever PATH has>` already resolved through `local()` to that
  same path, so one instruction written two ways had been compiling with two
  different binaries. `exec` is a `string` now rather than `string | undefined`
  through `compileAll()`, so the type says that the command always decides; the
  fallbacks in `compile.ts` stay for the exported callers they were written for.

  **Offering `process.execPath` as a candidate at all is deliberately not done**,
  and it is the fix for the direction above rather than a tidy-up this declines:
  a sigil whose own runtime can build a SEA could use it when `PATH` has no
  usable `node`, and would then neither download nor refuse. What rules it out is
  that `installed()` and `local()` are what the **picker** lists, so a resolution
  reaching for a runtime the picker never offered is this same disagreement
  pointing the other way -- a row nobody was shown deciding what the binary
  embeds. Measured in passing, with no `node` on `PATH` at all: the command
  resolves the cached 26.12.1 and builds, which is the right binary by a route
  that costs a download on a machine without one. The honest way to close it is
  to teach `installed()` about the running runtime, so the picker offers it too,
  and that is a change to what the command _shows_ rather than to one branch of
  a private resolver.

  The guard is `should compile with the node it checked, not with the one
  running sigil`, and it needs no network and no `hasBuildSea` skip. A stub
  `node` is **prepended** to `PATH` -- prepended rather than replacing it,
  because `assertToolchain()` locates `codesign` for a darwin target and an
  emptied `PATH` would refuse before the compile -- the vacuity recorded below
  under "A test that empties `PATH` to prove something about `codesign` proves
  nothing". It answers `--version` with
  `v99.0.0`, so the check passes, and fails loudly for `--build-sea`, so which
  binary compiled is visible: under the fix the run carries the stub's marker,
  and under the defect this machine's real node built the binary **successfully**
  -- a third outcome, and the reason the assertion is a marker rather than a
  message.

- **Two identical comments said the node that builds the blob cannot differ from
  the one running this, and both were false.** `canBuildSea()` and
  `assertBuildSea()` each carried the paragraph verbatim -- "Read off
  `process.versions` rather than probed by spawning, because the node that builds
  the blob is the node running this: there is no second runtime whose
  capabilities could differ from what this process reports." It was true when
  neither a version parameter nor `--runtime node@<version>` existed, and each of
  those made it false while it sat in two places: `canBuildSea()` takes a version
  precisely so it can answer for another node, and `assertBuildSea()` **spawns**
  `--version` because the node it is asked about is the one `exec` names.

  It is the premise the defect above grew out of, which is why it is written out
  rather than deleted -- and it is the shape this file keeps recording from the
  other side, a correct sentence left behind by the tree moving under it. The
  module header had the same claim in its own words, that the binary "embeds
  whatever runtime is running the toolchain", and `CompileOptions.exec`'s
  "defaults to whatever the host has" now says who that default is for.

- **When the runtime came from the file, the run says so.** The precedence is
  the ordinary one -- flag, then `sigil.json`, then ask -- and a declared value
  correctly suppresses the prompt. What was missing is that nothing said which
  of the three had happened, and "why doesn't it prompt me?" was asked **twice**,
  both times by somebody whose `sigil.json` was deciding it silently.

  So the note fires for the file and only for the file: a flag is the caller's
  own immediate act and needs no echo, and an answered prompt is already on
  screen. It names the override and the way back to being asked, because the
  question behind "why didn't it ask" is "how do I make it ask". Both halves are
  pinned -- firing when the file supplied it, and _not_ firing when a flag did --
  and the second is the one a careless edit loses.

  Worth recording as a shape rather than an incident: a value with three
  possible sources and no statement of which one won is a value somebody will
  be surprised by, and the surprise arrives as a bug report about the feature
  rather than about the silence.

- **The runtime has no default, and with nobody to ask the error is the
  feature.** `--runtime` comes from the flag or from
  `"package": { "runtime": ... }` in `sigil.json`. With neither, somebody at a
  terminal is **asked**, and a caller with nobody to ask gets a message naming
  both runtimes and what each costs.

  Those are one decision reached two ways rather than two policies: the question
  is always the app's to answer, and a prompt is the form it takes when there is
  a person there. What is still refused is _inferring_ -- which is the thing the
  rest of this entry is about.

  The TTY rule is deliberately **not** spelled in `package.ts`. `select()`
  already refuses where there is nobody to answer, because waiting on a stdin
  that will never produce a keystroke is a hung build -- so `askRuntime()` asks
  and translates that one rejection into the better message. Two readers of "is
  this a terminal" is how they come to disagree, and the prompt's is the one
  that matters because it is the one that would hang. An **aborted** prompt
  travels untouched: Ctrl-C is an answer, and turning it into
  `--runtime is required` would tell somebody who had just cancelled that they
  had forgotten a flag.

  It needs a spawned test, for the reason the completion install does: a vitest
  worker's streams are pipes, so an in-process run can only ever reach the
  branch that cannot prompt -- the one case that cannot fail. The faked-terminal
  preload fakes **all three** streams, since `prompt.ts` refuses unless both the
  terminal and stdin claim to be one. And the test asserts the **binary**, not
  only the question: a prompt whose answer is collected and dropped would
  satisfy any assertion about what appeared on screen. Both sabotages are
  caught -- never prompting, and prompting and ignoring the answer.
  Picking one silently would decide what every user's app runs on, which is a
  bigger decision than packaging and not one to infer from what happens to be
  installed on the builder's laptop. It is also not inferrable in either
  direction: node is always present, since it is running the toolchain, so
  defaulting to it would be defaulting to whatever is there rather than to
  anything chosen -- and `--runtime node` needs node >= 25.5, which this
  package's own `engines` does not require, so even that default would fail on a
  supported machine.

  The one place this question **is** answered for you is the release workflow
  `sigil new` writes, which says `--runtime bun` on its own command line. That
  is not a contradiction: refusing is right when the answer is unknowable, and
  an app with users that would be changing what it runs on is exactly that,
  while a brand-new app has no users and needs a release workflow that works on
  its first tag. Where it is **not** answered is `sigil.json`, which is the
  correction the entry above records -- answering it there answered it for the
  author's own machine too, and that is the one place the author can be asked.

- **Bun takes the bundle as it stands; Node needs a different one.** This is the
  asymmetry everything else follows from, and the ticket guessed it as "SEA
  wants a single file". It is much stronger than that.

  A Node single executable runs its embedded main script as **CommonJS** --
  `embedderRunCjs` in the stack -- and, **from the embedded main**, **cannot
  `import()` at all** on 25.9.0 and later (25.5.0 could, and `import()` from a module
  loaded through `createRequire()` works on every version: SIG-995). Measured
  inside a SEA, every spelling fails `ERR_UNKNOWN_BUILTIN_MODULE`: a relative
  specifier, an absolute `file://` URL built off `process.execPath`, and
  `new Function('s', 'return import(s)')`. The injected loader resolves builtins
  and nothing else. `createRequire()` **does** work and will even load a `.mjs`,
  which is the one escape hatch and is not taken -- it would mean a bespoke
  module loader in the generated entry, shipping chunks beside a binary whose
  whole point is to be one file.

  So the Node path asks `bundleApp()` for `form: 'cjs'`: one flat file, every
  command inlined, and a generated entry whose `main()` call is wrapped in an
  async IIFE. The wrap is not a style choice -- rolldown refuses the whole
  bundle with `Top-level await is currently not supported with the 'cjs' output
  format`, and `await main({ ... })` is the last line of every entry
  `generateBin()` has ever written.

  Bun needs none of it. `bun build --compile` reads the ESM entry and its chunks
  unchanged, `import()` and all, which is why `form` has exactly two values and
  only one consumer for the second.

- **Flattening costs nothing, which is why the `cjs` form is not a compromise.**
  The numbers are under "A command per chunk" above, along with the correction
  to the entry that used to claim otherwise. The short version: `codeSplitting:
  false` keeps the `import()` as a promise, so lazy **execution** survives; what
  is lost is lazy **parsing**, and V8's pre-parse made that nearly free. At 60
  commands and 1.3 MB of bodies the two forms are within noise of each other.

- **Packaging does not cost startup. It saves a little, and on Bun a lot.** The
  ticket's worry was that a packaged binary might answer `--version` in 200ms
  and that this would be "a worse trade than it looks". Measured, 40 spawns per
  figure, minima compared within one run, on the 13-command fixture:

  |                            | `--version` | `--help`   | one command |
  | -------------------------- | ----------- | ---------- | ----------- |
  | unpackaged, node + chunks  | 24.0ms      | 39.9ms     | 24.7ms      |
  | packaged, `--runtime node` | 23.0ms      | 36.6ms     | 23.3ms      |
  | packaged, `--runtime bun`  | **15.4ms**  | **23.9ms** | **15.6ms**  |

  The floors are what explain it: `node -e 0` is **18.7ms** and `bun -e 0` is
  **3.8ms** on the same machine in the same run. Node's own startup is the
  dominant cost of every sigil app, packaged or not, and the only thing in this
  table that changes it is not being node. That 15ms is a bigger lever than
  every bundle-shape decision in this file put together, and it is the real
  argument for Bun -- not the cross-compilation, which is merely convenient.

- **A Bun binary is compiled to bytecode, from Bun 1.4.1, and a Bun before it compiles without and
  says so (SIG-1388).** `--bytecode` stores what JavaScriptCore would otherwise parse at every
  start, and it is the one startup lever that works with the JIT runtime on every target, cross
  targets included. Measured on darwin-arm64 with Bun 1.5.0, a four-command app from `sigil new
  --layout multi` built by `sigil build`, 40 runs per variant interleaved, medians, load average
  1.1 before and after:

  |                           | size     | `hello` | `--help` |
  | ------------------------- | -------- | ------- | -------- |
  | without bytecode          | 139.3 MB | 20.0 ms | 27.7 ms  |
  | `--bytecode --format=esm` | 143.0 MB | 10.1 ms | 15.2 ms  |

  Both paths pass it: the CLI form (`--bytecode --format=esm`) for a host target, and
  `COMPILE_WITH`'s `Bun.build()` (`bytecode: true, format: 'esm'`) for a target that embeds a
  verified runtime. **`--format=esm` is not optional with it**: the entry `sigil build` writes has a
  top-level `await`, and the default format answers `Top-level await is currently not supported
  with the "cjs" output format`. The script is told which by a last positional argument,
  `bytecode` or `no-bytecode`, so that every position before it is where it was; building the
  script's text instead would have meant a template where there is a constant.

  **The floor is 1.4.1, and it is higher than the first Bun that takes the flag.** `--bytecode`
  with `--format=esm` is Bun 1.3.9's (its release notes: "now supported"), and 1.2.23 refuses it
  with `format must be 'cjs' when bytecode is true` while 1.3.14, 1.4.4, 1.4.5 and 1.5.0 write the
  binary and run it -- all five measured. Bun 1.4.1's notes are what set the floor: "cross-compilation
  with `--bytecode` is now supported", it did not work when building to or from Windows x64 on
  macOS or Linux before it, and the cache format became the same on every platform. `sigil package`
  builds for other platforms from one machine, so asking for a thing that fails for some of them
  is not on offer at a version where it does. Releases 1.3.9 to 1.4.0 were read from those notes
  and not run. A bundler under the floor -- SIG-1387 refuses anything under 1.3.4, so what is
  left is 1.3.4 to 1.4.0 -- compiles without it and says so in a note
  (`Compiling without bytecode: ...`), which `--json` carries like every note. It is **not
  refused**: bytecode is a speed-up, and the refusal below 1.3.4 is SIG-1387's, for a reason that
  is about what a binary reads. A canary is held to a version past the floor, the way
  `bunVersion()` holds one to its own.

  **The compile functions do not decide.** `CompileOptions.bytecode` is off when unset, because
  `compileWithBun()` does not know which Bun it was handed and an older one refuses the flag
  outright; `sigil package` reads the bundler's version once for the run -- it already did, since
  SIG-1387 needs it for every Bun run, host targets included -- and passes `true` from
  `BUN_BYTECODE_FROM`.

  **Behaviour a bytecode binary does not change**, probed against the same entry compiled both
  ways: `fn.toString()` is the transpiled source in both, a stack's `line:column` is identical,
  `class` and function names are, a dynamic `import()` of a chunk and `import.meta` are, and an
  uncaught error from a timer prints the same frame. The native addon hook runs under it --
  `package-addon.test.ts` and `native-packages.test.ts` pass against a 1.5.0 bundler, and
  `examples/xxhash` packaged and hashed a file -- and so does the extension loader
  (`extension-bundled.test.ts`). So there is **no `package.bytecode` setting**: the ticket's
  condition for one was a difference an app could meet, and none was found. A future one is a
  `"bytecode": false` under `package` and an entry here saying what differed.

  The bytecode is JavaScriptCore's and is not stable across Bun versions, which is a fact about
  the runtime this already guarantees: the bundler and the runtime inside a binary are always the
  same release ("Bun: the compiler and the runtime must be the same version" in `runtimes.ts`).
  A binary for another platform was built here for linux-x64 and windows-x64 with a real 1.5.0
  and embeds the verified runtime; it cannot be run on this machine, so a cross build is pinned by
  its arguments (`package-command.test.ts`, `compile-embed.test.ts`) and not by a run. A host
  build with a real Bun does run on every CI operating system, at the 1.4.4 the workflows install,
  which is over the floor.

- **All three forms render byte-identical output, which is the correctness claim
  the rest rests on.** The `styled` fixture draws a panel with utility classes,
  so its output exercises the template compile, the stylesheet shake, the
  layout engine and the SGR writer at once. Run at `COLUMNS=60`, the unpackaged
  chunked ESM, the flattened CJS inside a Node SEA, and the Bun binary each
  produce the **same 287 bytes** -- box-drawing characters and escape sequences
  included. So neither the entry wrap, nor flattening, nor embedding a different
  runtime changes what an app draws. The end-to-end tests assert the narrower
  version of this per runtime: the binary's output against the bundle it
  embeds, which isolates the compile step from the bundle.

- **Bun cross-compiles and Node cannot, so the CI shape differs.** Verified from
  this Mac: all five targets build in one invocation -- `file` reports a real
  `ELF 64-bit LSB executable` for linux-x64 and a `PE32+ executable (console)
  x86-64` for windows-x64. A Node SEA injects its blob into the **host's own
  node**, so the binary embeds whatever runtime is running the toolchain and the
  target has to be the host; `assertCompilable()` refuses anything else, naming
  the mechanism rather than only saying no.

  What could not be checked here is that the foreign binaries **run**: there is
  no docker on this machine, and a Mac cannot execute an ELF. The darwin-x64 one
  runs under Rosetta and does. So the cross-compiled outputs are proved to be
  the right file format and no further, which is a thing CI has to close rather
  than something to claim from a laptop.

  Bun ships no `bun-windows-arm64`, and that is named in `BUN_UNSUPPORTED`
  rather than discovered from a failed spawn: `bun build` answers an unknown
  target with a usage dump, and the one thing the reader needs is which
  combination is missing.

- **On Apple Silicon, signing is not distribution polish -- it is whether the
  file runs.** `node --build-sea` leaves the binary unsigned (`codesign -dv`:
  `code object is not signed at all`) and an unsigned binary is **SIGKILLed
  before it executes a line**: exit 137, no output, on the very machine that
  produced it. So `sign()` runs on darwin and a failure there fails the package.
  Ad-hoc (`codesign --sign -`) is enough and is the default.

  Proved by removing it from a finished binary rather than by sabotaging the
  code: the same file answers `--version` with `1.2.3` as `package` left it, and
  after `codesign --remove-signature` the identical bytes-minus-signature exit 137. That is what makes the end-to-end test's "the binary runs" assertion a
  test of the signing step.

  Bun needs none of this -- its output is already `adhoc, linker-signed` -- which
  is one more thing the Node path has to do and the Bun path does not.

- **`--sign` means one thing on both runtimes, and used to be silently dropped
  on one of them.** `compileWithBun()` destructured `{ entry, out, target }` and
  never read `sign`, so
  `sigil package --runtime bun --sign "Developer ID Application: ..."` exited
  **0**, printed an empty `Signed` column, and produced
  `Signature=adhoc, TeamIdentifier=not set`. The caller asked for Developer ID
  signing, was told nothing, and got a binary that fails Gatekeeper -- the exact
  failure `--sign` exists to avoid. The scaffolded release workflow makes it the
  default trap, since `sigil new` writes `"runtime": "bun"` and that workflow's
  own comment points at this flag.

  Honoured rather than refused, because a Bun binary is an ordinary Mach-O and
  `codesign --force` re-signs it perfectly well -- so the useful answer and the
  honest one are the same. `signsOn()` is the rule: a darwin target is signed by
  the Node path always, because its output is unsigned and unrunnable, and by
  the Bun path only when an identity was named, because Bun already ad-hoc
  signed it. A non-darwin target is never signed, and an identity named with no
  darwin target among the targets is **refused** in the pre-flight rather than
  dropped -- which is the same defect one platform along.

  The `Signed` column says `ad-hoc (linker)` for an untouched Bun binary rather
  than nothing, because an empty cell there read as unsigned about a binary that
  runs. Empty is reserved for a target where signing is not a thing.

- **A failed signing removes the binary, and a failed target removes the ones
  before it.** Both are `undo()`'s rule in `bundle.ts` -- a refused build must
  leave nothing -- applied where it was missing. The first matters most on
  darwin, where the unsigned binary is the one that cannot run. The second is
  about a release: the compile loop was a bare `targets.map()`, so a failure on
  target three of five threw with the first two fully written and nothing saying
  the set was incomplete, and the scaffolded workflow attaches files **by name**.
  Neither removal may fail the run over the error it is unwinding, for the
  reason `undo()` records.

- **The reported size is taken after signing, because signing changes it.** It
  was one object literal with `sizeOf(out)` written before `sign(...)`, and
  properties evaluate in order -- so every signed Node binary's headline figure
  was the pre-signature one: **138.6 MB printed for a 138.8 MB file**, ad-hoc
  signing adding about 0.28 MB. The test asserts the printed figure against the
  file to the **printed precision** rather than approximately, because a
  `toBeCloseTo(..., 0)` tolerance of 0.5 MB waves a 0.28 MB defect straight
  through -- measured, that version of the test passed with the bug
  reintroduced.

- **Notarization is explicitly a follow-up, and ad-hoc signing is not a
  substitute for it.** Ad-hoc makes a binary runnable; it does **not** get it
  past Gatekeeper on somebody else's machine, which needs an Apple Developer ID
  and a `notarytool` step. `--sign <identity>` is where a real identity goes, so
  the mechanism is in place and the secret is not this repository's to invent.
  Windows is the same shape and worse: Authenticode needs a certificate and
  `signtool`, and there is no ad-hoc equivalent at all, so nothing is done by
  default there rather than something dishonest. The scaffolded release workflow
  says all of this in a comment, because a workflow that only half works should
  explain which half.

- **Every refusal happens before the bundle, and for two of them it did not
  until a review round said so.** `assertCompilable()` covers the runtime, the
  target and the Node version -- all pure. What it did not cover is whether the
  **tools** are installed, and those are equally knowable from `PATH`: measured,
  with `bun` off `PATH` the command bundled the whole app, entry and seventeen
  chunks, and _then_ said `bun is not installed`; with `codesign` off `PATH` the
  Node path bundled, spent 2.1s building a 145 MB SEA, failed, and **left the
  unsigned binary behind** -- which on darwin is precisely the artifact that
  cannot run, sitting under the name a release workflow attaches by.

  So `assertToolchain()` is a second pre-flight step, kept separate rather than
  folded in because `assertCompilable()` is pure -- no disk, no spawn -- and
  most of `compile.test.ts` asserts it as such. The file's header used to claim
  purity of the **whole file**, which stopped being true the moment
  `assertToolchain()` got tests: those walk `PATH` through `whichSync()`, which
  is the mechanism under test rather than a detail to mock away. The header says
  which half is which now. It asks for `codesign` only where a binary will _actually_
  be signed, which `signsOn()` decides for both it and the compile step -- one
  function, because a pre-flight demanding a tool the run never uses and one
  skipping a tool the run does use are the same defect from two sides.

  What that comes to, after `signsOn()` became a function of the target alone,
  is **every darwin target** -- so this refuses a cross-compile to darwin from a
  machine with no `codesign`, which is every Linux and every Windows one. Both
  this entry and the comment on the function used to call that outcome the
  reason not to ask, in the words "a perfectly good cross-compile from a Linux
  host", and the measurement two entries down is what makes those words false:
  such a cross-compile writes a binary that is SIGKILLed. It is not perfectly
  good, and refusing up front is the honest form of saying so.

- **`assertCompilable()` is asked for
  each target in `package.ts` before `bundleApp()` is called, and asked again
  inside each compile function. That is not belt-and-braces: the compile
  functions are exported, so a caller that is not `sigil package` would
  otherwise reach the spawn with an impossible pair, and one implementation
  asked twice cannot come to disagree with itself the way two copies would. The
  pre-flight is the rule `--bin` beside a routed directory already follows -- a
  failure the build can see coming is a build error -- and it is asserted as the
  **absence of an output directory**, because a refusal that arrives after the
  bundle is one that charged for a type-check and a bundle first.

- **A test that empties `PATH` to prove something about `codesign` proves
  nothing, because `bun` is looked up first.** The first version of the
  `signsOn()` tests did exactly that: `assertToolchain()` locates `bun` before
  `codesign`, so every Bun case exited at the first check and the branch on both
  tests' names was never reached. Measured, and this is the number that matters:
  reintroducing the silent `--sign` drop by deleting `|| isIdentity(identity)`
  from `signsOn()` -- one token, round 1's finding 3 back -- left **all 38 tests
  passing**. A `PATH` holding a stub `bun` and no `codesign` is what actually
  exercises it, which is one temporary directory rather than a mock, and the
  same sabotage now fails exactly the test written for it.

  The general shape, because it is not about `bun`: a guard that short-circuits
  makes every test downstream of the short circuit vacuous, and emptying an
  environment variable short-circuits _everything_ that reads it. Remove one
  thing, not all of them.

- **An empty identity is not an identity, and all three readers thought it was.**
  `--sign=` is how a value gets deliberately emptied -- which is a documented
  rule of this parser -- and `assertSignable()`, `signsOn()` and `signed()`'s
  own `identity ?? '-'` each tested only for `undefined`. So it passed the
  entire pre-flight and reached `codesign` as `: no identity found` **after** the
  bundle and an 85 MB compile. `isIdentity()` is the one reader now, and it
  trims, because whitespace is the same mistake one step less mechanical.

- **Whoever writes the binary removes it, and the bracket starts after the
  assertions.** This took three goes and the first two were each wrong in the
  opposite direction, which is why the boundary is the thing pinned rather than
  the removal.

  `compileAll()`'s `catch` first iterated the targets already _pushed_ -- the
  successes -- so a compiler dying mid-write left a truncated file under
  exactly the name the scaffolded release workflow attaches by. Adding the
  failing target's path to that loop fixed it and broke something else: several
  failure sites fire **before any write**, so a refused rerun under
  `--no-clean`, whose documented promise is to keep what is already there,
  deleted the previous release's binary at that path. Reproduced with a
  sentinel, through the real CLI.

  So `written()` in `compile.ts` brackets exactly the part that writes --
  after `assertCompilable()`, after `assertSignUsable()`, after the `PATH`
  lookups -- and `compileAll()` cleans only the earlier successes. A pre-write
  refusal then has nothing to clean up **by construction** rather than by a
  stat, which is where a `stamp()` of size-and-mtime sat for one commit before
  the bracket made it unnecessary.

  It also has to be in `compile.ts` rather than in the command, because the
  defect is reachable without the command: with `ulimit -f 2048` the real
  `node --build-sea` dies mid-write, and the exported `compileWithNode()` left
  **2,097,152 bytes** at the output path. Real `bun build --compile` unlinks its
  own partial under the same limit, so for Bun this is a belt over Bun's braces;
  for Node it is the only thing between a full disk and a truncated
  `myapp-linux-x64` in a release directory.

  Both directions are pinned, and a stub `bun` that writes a partial and exits
  1 is the inducer two review rounds looked for and did not find -- a pre-made
  _directory_ at the outfile does not work, because Bun replaces it and
  succeeds. Removing the bracket fails one test; widening it to include the
  assertions fails the other.

  **...and "after the assertions" was true of Bun and false of Node, for three
  releases, in the one direction that destroys data.** `locate('bun')` has always
  sat above `compileWithBun()`'s bracket; `assertBuildSea()` sat **inside**
  `compileSea()`, which is inside `compileWithNode()`'s. So the refusal that
  writes nothing at all ran through `written()`'s `catch`: an exported caller
  doing `compileWithNode({ out: 'release/myapp', ... })` under a node below 25.5
  -- or handing over an `exec` that is not a node, which is what a pinned version
  nobody installed looks like -- was told `Node 25.5 or newer is needed` and
  **deleted the good `release/myapp` that was already there**. `sigil package`
  itself was never exposed, because `resolveExec()` has already picked a node
  that can do the job, and that is exactly why nothing found it: these functions
  are exported so a direct caller gets the same guarantees, and the paragraph
  above says so while the Bun half had the test and the Node half had none.

  The fix is the two lines moved above the bracket, which makes `compileSea()`
  the shape `compileBun()` already had -- an already-resolved tool handed in, so
  the bracket holds the spawn and the signing and nothing else. The temporary
  config went with them, one step further than the finding asked: `mkdtempSync()`
  and the config write have not touched `out` either, so leaving them inside
  would have left the promise a little bit false in the place nobody would look.
  Its `finally` sits where the directory exists, which is `bundleApp()`'s own
  rule about where a bracket begins.

  Each half has its own test and each sabotage fails exactly one of them.
  `should leave a file it never wrote, when the node it was given cannot build
  one` needs no stub and no `skipIf`, unlike its Bun siblings -- an `exec` that
  does not exist is a node that cannot build a SEA on every platform -- and it
  asserts the message's own tail rather than spelling the version floor. `should
  leave a file it never wrote, when the temporary config cannot be made` points
  `TMPDIR`, `TEMP` and `TMP` at nothing, all three because `os.tmpdir()` reads a
  different one per platform. That one is `skipIf(!canBuildSea())`, and the skip
  is precision rather than caution: on a host below the floor `assertBuildSea()`
  throws first and the file survives for a reason the test is not about, which is
  two guards masking each other -- so it also asserts that the throw is **not**
  the version refusal.

  And `signed()`'s own removal is guarded, which it was not: an `rmSync` that
  threw would have replaced `codesign failed: no identity found` -- the
  actionable half -- with a sentence about the file system, which is the thing
  the entry above says neither removal may do. One of the two implemented it.

- **A signature being present is not a signature being valid, so darwin is
  always signed and the producer is not trusted.** `signsOn()` read
  `runtime === 'node' || isIdentity(identity)` on the ground that Bun's output
  arrives `adhoc, linker-signed` and needs nothing. That is true of what Bun
  **writes** and not of whether it **runs**: measured, a binary compiled by Bun
  1.3.0 reports `flags=0x20002(adhoc,linker-signed)` and is still **SIGKILLed**,
  exit 137, on the machine that produced it -- and `codesign --sign - --force`
  over the same bytes makes it run.

  Which matters the moment `--runtime-version` lets somebody target a Bun other
  than the one on their `PATH`, and would otherwise have been a binary that
  built, reported success, and died for every user. Re-signing a binary that was
  already fine is harmless, measured on Bun 1.4.4's output, so the cheap answer
  and the correct one are the same: on a darwin target, always ensure a
  signature. `signsOn()` is a function of the target alone now.

  It also retires the `Signed` column's `bun` cell, which existed to avoid
  claiming credit for Bun's own signature -- there is no longer a case where
  this command leaves a darwin binary to somebody else's signing.

- **...and the first thing that rule broke was the release workflow `sigil new`
  scaffolds, which packaged two darwin targets on `ubuntu-latest`.** The two
  halves were right separately and could not both be: `signsOn()` had become a
  function of the target alone, so the pre-flight asks for `codesign` whenever a
  darwin target is named, and `codesign` ships only with macOS. So every app
  made by `sigil new` would have failed its release at the **Package** step on
  its first tag -- the one run nobody gets to redo, in a file whose whole reason
  for existing is to work without being debugged. Found by review rather than by
  the suite, and the suite could not have found it: nothing in CI runs a
  generated workflow, and `should want codesign for a bun darwin target too`
  asserts the very behaviour that breaks it.

  The runner moved rather than the rule, and the measurement above is the whole
  of why. The alternative was to re-sign Bun's darwin output only on a darwin
  **host**, leaving Bun's own linker signature in place for a cross-build -- a
  one-line change that keeps the scaffold on Linux and ships, from CI, exactly
  the binary that was measured as SIGKILLed on the machine that produced it. A
  release that attaches a binary nobody can run is worse than a build that
  refuses, because the refusal is seen by the author while the SIGKILL is seen
  by the users. Bun cross-compiles to Linux and Windows from a Mac just as
  happily, so `macos-latest` still builds all five in one job and nothing else
  about the file moves.

  The guard is `should run where a darwin binary can be signed, which is a Mac`
  in `new.test.ts`, and what it asks is `assertToolchain()` over the targets the
  **file itself names**, with `codesign` off `PATH` -- rather than looking for
  `darwin` in the text, which would be a second copy of `signsOn()`'s rule, free
  to go on agreeing while the real one moved. Both halves fail under sabotage:
  putting the runner back fails the `runs-on` assertion, and dropping the darwin
  targets fails the refusal that makes the rest of it mean anything.

- **The `Signed` column named the signer rather than asserting the signature,
  and then stopped needing to.**
  It printed `ad-hoc (linker)` for an untouched Bun binary, which is not an
  observation: Bun's output being `adhoc, linker-signed` was measured **on a
  Mac**, and the scaffolded workflow produces its darwin binaries on an Ubuntu
  runner where that has never been checked. A cell that states a property of
  bytes nobody looked at is worse than one that is vague, because the failure it
  would hide -- a darwin binary that is not signed after all -- surfaces as
  SIGKILL on a stranger's machine. It says `bun` now, which is a fact either
  way and still answers what an empty cell got wrong.

- **The exported compile functions refuse an identity they cannot use, for the
  reason they already re-ask `assertCompilable()`.** That entry's own
  justification is that an exported caller must not reach a spawn the command
  would have refused -- and `--sign` with a non-darwin target was refused only
  in `package.ts`, so `compileWithBun({ sign: 'Developer ID ...', target:
  linux-x64 })` returned success, signed nothing, and said nothing. Round 1's
  silent-drop defect, one layer below where it was fixed.

- **A scaffolded workflow installs the package manager the runner does not
  have.** npm ships with Node, and that is the only one of the three a runner
  has. `vlt` was found missing first: the generated workflow ran `vlt install
  --frozen-lockfile` on a runner where nothing had installed it -- so a vlt app's
  release failed at its first step on its first tag. The drift guard beside it
  read `pnpm` and `npm` only, and `vlt` is the ternary's fallthrough, so
  misspelling `vlt exec` as `vlt x` would have passed the suite: the one manager
  whose spellings nobody had verified was the one the test did not read. All
  three are asserted now, and the spellings are verified against a real vlt
  1.1.1 -- `install --frozen-lockfile`, `exec <executable>` and `run <script>`
  are all real.

  **pnpm was the same defect, behind a sentence nobody had checked.** This entry
  and the code comment both said "pnpm is on the GitHub images", and it is not
  (SIG-351). Read off `actions/runner-images` in November 2026: `macos-latest` is
  the macOS 26 arm64 image, and its Package Management section lists Bundler,
  Carthage, CocoaPods, Homebrew, NPM, Pip3, Pipx, RubyGems, Vcpkg and Yarn -- no
  pnpm and no corepack, and the macOS 15 arm64 and x64 images say the same.
  Corepack is not the way round it either: the workflow's `setup-node` installs
  Node 26, which carries no corepack (measured on 26.10.0: no `corepack` bin
  and none under `lib/node_modules`). The scaffold wrote no
  `packageManager` field then, so nothing else would have fetched one (it writes
  the developer's pnpm now, SIG-418, under `sigil new`). pnpm is the
  default whenever it is installed, so the default app's release failed at
  "Install dependencies" on its first tag -- and the suite asserted the opposite,
  `not.toContain('--global')` for pnpm, because it encoded the sentence.

  So pnpm gets vlt's step, `npm install --global pnpm@12`, pinned to a major
  (vlt's was not, then; SIG-1412), because a major is where pnpm changes what a
  frozen install accepts. Measured over the app `sigil new --pm pnpm` writes, a lockfile from
  each of pnpm 9.15, 10.34, 11.28 and 12.18 (all `lockfileVersion: '9.0'`) and a
  frozen install by each: 12.18 takes all four, and 9, 10 and 11 take 12's. 12
  **refuses** pnpm 8's `6.0` lockfile (`ERR_PNPM_BROKEN_LOCKFILE`), which is the
  case for not tracking `latest` -- a new major can stop reading what the
  developer's pnpm wrote, on a tag. The other thing a major changes surfaced in
  the same matrix: 11 and 12 hold a lockfile to a default minimum release age
  that 9 and 10 never check, so a lockfile pnpm 9 resolved onto a package
  published that morning failed 12's frozen install until the age was waived.
  That is a policy about time rather than about format -- a lockfile 11 or 12
  resolved has already passed it -- and is left as pnpm's message. `PNPM_MAJOR`
  in `src/scaffold/index.ts` is the number, and `should install a pnpm this
  repository uses` in `new.test.ts` fails when it parts from the root manifest's
  `packageManager`, so moving this repository to a new pnpm major moves the
  question with it. The install runs with npm 11's install scripts blocked (npm
  warns), which is fine by pnpm's own design: its `install.js` swaps the
  placeholder bins for the native binary, and the placeholders reach pnpm
  through Node when it does not run.

  What was run, and what was not. The steps from "Install pnpm" through
  "Package" were run locally on a `PATH` with Node 26, npm and Bun and no pnpm
  or corepack, over a scaffolded app whose `@ttylabs` packages were this
  worktree's packs (the published 0.0.1 predates `sigil package` and
  `@ttylabs/sigil/testing`, so the Test and Package steps fail against it for
  every manager alike): pnpm 12.18.0 installed, the frozen install, the tests
  and all five binaries passed. The workflow itself has **not** been run on a
  GitHub runner. The step order is asserted -- an install appended after the
  first use would satisfy a `toContain` -- and so is one blank line between
  steps, which the empty step slot used to double for npm and pnpm.

- **The Node version threshold is one constant, and the tests that guard on it
  read it rather than spelling it.** `NODE_BUILD_SEA` is exported and
  `canBuildSea()` is what both the check and the test predicate ask. Three
  copies of `25.5` existed at one point -- the constant, a hand-rolled predicate
  in `package-command.test.ts`, and a regex with the version baked in -- plus a
  fourth in the `--runtime is required` message, written as the genuinely odd
  `${'25.5'}`. Raising the constant would have left the tests guarding on the
  old number and asserting against the new one.

  **What that cost, before a review round found it: six of CI's nine jobs.**
  `assertCompilable('node', ...)` asks `assertBuildSea()` _first_, so on Node 22
  and 24 every Node assertion answers `Node 25.5 or newer is needed` rather than
  the message under test -- and four assertions across the two new test files
  had no `hasBuildSea` guard, in files that already defined one for exactly this.
  The branch was measured on Node 26.10.0 and the tests encoded that Node's
  answers as though they were everyone's, which is this repository's own rule
  about platform-specific fixtures in **version** form. Verified by raising the
  constant to simulate an old Node: four failures became none, with three
  properly skipped.

- **An app whose own source uses top-level await cannot be packaged for Node,
  and the refusal comes from rolldown.** `form: 'cjs'` refuses TLA in **every**
  module, not only in the generated entry the `wrap` option is about. So an app
  with `const x = await something()` at module scope in a lazy command builds
  fine with `sigil build`, packages fine with Bun, and fails
  `--runtime node` with `Top-level await is currently not supported with the
  'cjs' output format` naming generated output. Loud and correct rather than
  silent, so it is a documentation point rather than a defect -- but the entry
  above frames the entry wrap as _the_ TLA story and it is only half of it.

- **An app with an `external` cannot be packaged, and it is a refusal because
  Node happily produced a binary that could not work.** Found by dogfooding --
  `sigil package .` in `packages/cli`, which declares `@ttylabs/sigil`,
  `oxc-parser` and `rolldown` external, two of them native bindings nothing could
  inline then (SIG-1246 carries one in a binary now, and the entry below says
  what it does not). `external` means "this package must be installed where the app runs"
  and a single binary means "nothing has to be installed": contradictory claims
  about one app, so the contradiction is the message.

  The two runtimes failed differently, and the worse one is why this is a gate
  rather than a warning. Bun refuses to compile and says
  `Could not resolve: "@ttylabs/sigil". Maybe you need to "bun install"?`, which
  points at the wrong fix. **Node wrote a 138 MB binary and reported success**,
  and the first thing typed at it answered
  `ERR_UNKNOWN_BUILTIN_MODULE: No such built-in module: @ttylabs/sigil` -- a
  SEA's injected `require` resolves builtins and nothing else, so an external is
  not merely missing, it is unreachable. That is the same
  build-reported-success-and-the-executable-dies class as `--external` itself,
  the JSX gate and the unresolved-import gate; three gates already exist for it
  and this is the fourth.

  There is no flag to override it, because the binary it would produce cannot
  work. An app with a native dependency is a `sigil build` plus its
  `node_modules`, which is what externals are for -- and it is why **this
  toolchain cannot package itself**, exactly as the entry under "rolldown is a
  devDependency of the app" already says about building itself.

- **A native addon is carried in the binary, and written to the user's cache on
  first use (SIG-1246).** The entry above refuses an app with an `external`
  because a binary's `require` resolves builtins and nothing else, and said a
  package carrying a native binding "cannot be inlined at all". That is still
  true of the **file** -- no bundler inlines a `.node` -- and is no longer true
  of the **package**: `sigil package` now carries the file beside the code. The
  bundle's `sigil:addons` plugin (`src/build/addons.ts`) turns each `.node` a
  literal `require()` or `import` reaches into a module that hands its bytes to
  `loadAddon()` in `@ttylabs/sigil/internal/addon` and exports the loaded
  addon as `module.exports`, so the package's own `require('./x.node')` is
  answered by it unchanged. `examples/xxhash` is the proof: `@node-rs/xxhash`,
  a napi-rs package, packaged and run from an empty directory.

  Both runtimes go through the one helper, and that is a decision with a
  measurement behind it. Under **Node** the bytes are a single-executable asset
  (`assets` in the SEA config, read with `node:sea`'s `getRawAsset()`; measured
  on 26.14.0: a file written from it and `process.dlopen()`ed loads, on macOS
  once it is ad-hoc signed like the binary). Under **Bun** the file is imported
  `with { type: 'file' }`, which `bun build --compile` embeds under
  `/$bunfs/`, and read with `readFileSync()`. Plain `require('./x.node')` under
  `bun build --compile` also works and was **not** used: measured on 1.4.4 it
  extracts to `$TMPDIR` (else `/tmp`) as `.bun-<uid>-<hash>.node`, mode `0600`,
  reuses it, rewrites a truncated one -- and loads a corrupted file of the
  right size without looking, since its check is the size. A cache the user
  cannot see, in a directory that is not theirs, with a check that does not
  check is the opposite of what the ticket asked for, and a second mechanism
  for the other runtime is how the two would come to disagree. Written down
  because the next reader will find `require()` working and wonder.

  **What `loadAddon()` does at run time.** The file is
  `<cache>/sigil/addons/<name>-<hash16>.node`, where `<cache>` is
  `paths.cache()` -- so `XDG_CACHE_HOME`, `~/Library/Caches` and
  `%LOCALAPPDATA%` as for everything else -- and the name carries the first 16
  hex digits of the SHA-256, so two versions of one addon never meet. Every
  start asks whether the file is there **and is the right size and the right
  SHA-256**, and loads it only if it is; hashing a few megabytes on each start
  is the price of "a corrupt or truncated file is detected and rewritten, not
  loaded", which a size check cannot give (the same-size test fails without
  it). Otherwise it is written to a temporary name beside it (`wx`, mode
  `0700`) and `rename`d over, so a reader never sees half a file and two
  starts racing on an empty cache both end with one file. If the rename is
  refused -- Windows, when another process has the target mapped -- and the
  file now verifies, that is accepted: a concurrent writer put the same bytes
  there. The embedded copy is checked against the hash it was built with before
  it is written, so a binary that was patched says so rather than writing the
  patch. **There is no fallback to a temp directory**: a machine with no cache
  directory gets a `CLIError` naming the addon, because a fresh temp directory
  per run is the thing the ticket ruled out and a shared one is a place another
  user can plant a file.

  **The check and the load are two steps, and that is an accepted limit
  (SIG-1417).** `extractAddon()` hashes a file already in the cache, or writes
  the embedded bytes there, and `loadAddon()` then hands the path to
  `process.dlopen()`, which takes a path and nothing else, so whoever can
  write to the cache directory can swap the file in between. That is ordinarily
  the user running the binary, who needs no race. It crosses a boundary only
  when one user runs the binary over another's cache, such as root with that
  user's `HOME`, and then root trusts that user: in the review that found it, a
  swapped library loaded in 39 of 60 starts. Chris's call is to accept and
  document it, with no change to how an addon is extracted or loaded. The way
  out the ticket offered was to extract to a private directory for that run
  when root meets a cache root does not own, which departs from the rule above
  against a temporary directory and fails where `/tmp` is mounted `noexec`.
  What a user does about it is in `packages/sigil/docs/native-addons.md`: an
  `XDG_CACHE_HOME` only root can write to. **Do not "fix" this** with a second
  check after the load, which runs after the library's own code has, or with an
  owner test that refuses the directory, which changes how an addon is loaded
  and would stop a plain `sudo` wherever `sudo` keeps `HOME`.

  **What is decided and not measured everywhere.** The bytes are copied
  verbatim, never re-signed: an addon that ships signed keeps its signature, an
  unsigned one on Apple silicon is the package's problem exactly as it is with
  `node_modules` (and the binary around it is signed by `signed()`, as before).
  Windows: the rename-over-a-loaded-file case is handled as above. A verified
  file is never replaced, so no test makes Windows refuse a rename over a mapped
  file, and that branch is reasoned rather than observed. What CI did observe, on
  `windows-latest`, `ubuntu-latest` and `macos-latest` with Node 26 and Bun 1.4.4
  (the second push of SIG-1246): `examples/xxhash` packaged for each runtime
  hashes from an empty directory, reuses its cached file, rewrites a truncated
  one and a same-size corrupt one, and six simultaneous starts on an empty cache
  all succeed with one file left. The cache is **not**
  cleaned: a hash-named file is small and an old one is harmless, and deleting
  a file another binary of the same app may be loading is the worse bug.

  **Cross-targets.** A bundle holds the addons installed on the machine that
  built it, and a package manager installs this platform's alone, so a target
  that is not the host's has no addon of its own unless somebody installed it.
  `assertAddonsFit()` refuses that, naming the target, the package whose loader
  asks and the addons the bundle has, and **nothing is downloaded** -- for the
  reason a runtime is verified before it is embedded. **One case is warned about
  instead: a package that is the only `optionalDependencies` entry of every
  module's package importing it.** `fsevents` under chokidar 3 is macOS-only, loaded in
  a `try`, and has no Linux build to install, so `--target linux-x64` from a Mac
  refused and told the user to install what does not exist. The signal is the
  manifests', and it was chosen over two others. It is not the shape of the
  loader: da7b533e4 warned for any loader that names one addon, and a plain
  node-gyp package that loads its addon with one literal, unguarded
  `require('../build/Release/x.node')` (`keytar`) has that shape too -- on the
  target its first `require` fails to `dlopen` with nothing around it, so the
  binary dies at start and the warning's "the package's own fallback is what
  runs" had no fallback to name. It is not a `require` inside a `try`: that
  needs the loader's syntax tree, which this plugin never builds, and a `try`
  around a require says the _author_ expected it to fail, not that the _app_
  copes -- `optionalDependencies` is the package manager's own statement that
  the package may be absent, which is the thing that has to be true. The
  plugin records, for each addon, the modules outside the loader's package that
  import it (`dependents`: the importers of the loader's modules, climbed past
  any module of the same package), and `isOptional()` reads each one's
  manifest. Every dependent has to list the package, and list it **alone**: a package that picks by platform names its platform packages there, several, and one with a
  JavaScript wrapper of its own would otherwise be the loader with the picker as
  its dependent -- the target's package missing and the warning saying it may be.
  Only static and dynamic imports are read, so a package reached some other way
  is refused. The warning says the addon cannot load on the target and not that it
  is not carried: under Bun the file is embedded regardless, and a package that
  reaches it with no platform check of its own would write it to the cache before
  the `dlopen` fails. No dependent known is
  refused, and so is a manifest that does not read: what cannot be told is the
  refusal it was. Pinned by `should refuse a loader that reaches one addon with
  one unguarded require, as `keytar` does` (real `sigil package`, no binary
  written), `should warn, and not refuse, an addon for another platform in a
  package its importer lists as optional` (a chokidar-shaped `watcher` over
  the loader) and the unit cases beside them, each sabotaged both ways -- an
  `isOptional()` that is always true fails the refusals, always false fails
  the warnings. The refusal's advice to install the other platform's addon is
  written for a napi-rs loader; for one that has no other platform to install,
  packaging on a machine of the target's kind is the other half of it, and the
  message says both. It reads the file's
  header (ELF, thin and universal Mach-O, PE) per **loader module**, so one
  package's addon is no answer for another's, and a file whose header says
  nothing is not counted for or against. A Linux file's C library is read too,
  as the next paragraph records. Under Bun every addon the bundle holds is
  embedded, including those for other platforms, since the loader that picks
  between them runs on the target. Node builds only for the machine it runs on,
  so it never has the question.

  **A musl addon is not a glibc one, and the file says which (SIG-1250).** The
  check above compared a platform and an architecture, so a musl addon packaged
  for a glibc target was carried and failed the first time it loaded -- on
  Alpine packaging for a glibc target, or the reverse. `binaryKind()` now reads
  the C library an ELF file was linked against, and `assertAddonsFit()` holds an
  addon that says one to the target's. **The signal is the dynamic section's
  `DT_NEEDED` list, with `PT_INTERP` beside it**, both read from the program
  headers (what the loader reads, and what a stripped file keeps; section
  headers are not). A shared object has no interpreter, so the needed list is
  what an addon has: musl names `libc.musl-<arch>.so.1`, or the bare `libc.so`
  that a build cross-linked against musl records, and glibc names `libc.so.6`
  and the sonames only glibc has (`ld-linux*`, `libm.so.6`, `libdl.so.2`,
  `libpthread.so.0`, `librt.so.1`). `libgcc_s.so.1` and `libstdc++.so.6` are on
  both and count for neither. Measured on the 78 ELF `.node` files this reader calls Linux in the pnpm
  store of the machine this was written on (oxfmt, oxlint, rolldown, lightningcss,
  sharp, next-swc, keyring, tailwind oxide and a napi-rs example, over x64, arm64,
  arm, riscv64, s390x and ppc64): all 42 glibc-built files read glibc and all 24
  musl-built ones read musl, none read wrong, and the 3 OpenHarmony files (a
  musl-based libc) read musl. A **bare `libc.so` is also what Android's Bionic
  records**, beside `libdl.so` and `libm.so`, so a file that names any of
  `libdl.so`, `libm.so`, `liblog.so` or `libandroid.so` is read as saying nothing
  rather than as musl: that is 7 Android files, which the first version called
  musl, and the 2 FreeBSD ones name no libc this reads. `.note`s were not read: the needed list was enough on every file.

  **No libc signal is no refusal.** A file that names no libc at all -- statically
  linked, a dependency on the compiler runtime alone, no dynamic section -- one
  that names both, and one whose headers do not parse (an offset past the end, a
  dynamic section with no string table, a truncated file) are `libc: undefined`,
  "cannot tell", and are not held against any target, as a file whose header says
  nothing about the platform is not. `elfLibc()` never throws and bounds every
  read. It is the same rule as the rest of the file: a false refusal stops a
  correct build, and a missed one costs the failure it always cost.

  **What the target is, since a `Target` has no libc.** `targetLibc()` decides it:
  the **host's own** target is the host's libc, because it embeds the `node` or
  `bun` that is running (musl on Alpine), and every **other** Linux target is a
  Bun cross-compile that embeds npm's default `@oven/bun-linux-<arch>`, which is
  glibc (see "Baseline and musl" under the runtime entry). The host is asked of
  `process.report`, whose `glibcVersionRuntime` is a string under glibc and absent
  under musl, and failing that of the node executable's own interpreter; a host
  that neither settles is `undefined` and refuses nothing. **Bun's
  `linux-x64-musl` and `linux-arm64-musl` are not targets here**: `parseTarget()`
  still refuses them -- `<platform>-<arch>` has no third part, so there is no
  `--target linux-x64-musl` -- and its message now says what to do instead. A musl
  binary is what `sigil package` makes **on a musl machine**; asking for one from
  a glibc machine would mean embedding a runtime sigil does not verify today, and
  adding that is its own decision, which is not taken here. The refusal names the
  addon and its libc (`x.node (linux-x64-musl)`) and says which half is wrong, so
  it is not the "another platform" one, and a package that is an
  `optionalDependencies` entry is still a warning, now saying "another C library".
  Pinned by `should refuse a musl addon for a glibc target`, its reverse, `should
  not count an addon that says no libc against either target`, the ELF cases in
  `the C library an ELF file was linked against` (written byte by byte by a helper
  in the test, in the four layouts ELF has; no binary is committed) and a real
  `sigil package` of a musl addon for a Linux target other than the host. Each
  sabotaged both ways: `fits()` ignoring the libc fails the refusals, and counting
  "no signal" as a mismatch fails the accepts.

  **What stays refused, what is only warned about, and why.**
  `assertAddonsCarried()` runs after the bundle and before the compile, with
  `assertInlinable()`. An addon for no target, in a package that is not an
  optional dependency, is refused (above). A `.node` file sitting in a package the bundle took code
  from that **nothing in the graph reaches** is a **warning**, naming the file
  and saying the binary does not carry it, so what runs is the package's
  fallback if it has one. It was a refusal in the first version, on the
  inference that such a package computes its addon's path and dies on first
  use -- and that inference is wrong for the packages that ship a JavaScript
  fallback: `ws` loads `bufferutil` in a `try`, and `bufferutil` loads its
  prebuild through `node-gyp-build` in another and falls back to `./fallback`.
  That app packaged and ran before this ticket, using the fallback, and the
  refusal made it unpackageable -- with `--external` refused too, there was
  nothing to do. A false refusal that stops a correct build is the worse
  error, as the checker-through-a-call entry says. There is **no escape hatch
  and no refusal left** for it, deliberately: whether the loss matters is the
  package's, and a binary that needs the addon fails with the package's own
  error. Only the inlined packages' own directories are read, and not what is
  installed below them. It is an inference from a file's presence, so it is held
  to what it can know: a file whose bytes are an addon the bundle carries is
  not stray (node-gyp leaves a second copy under `build/Release/obj.target/`),
  and a package with **any** addon of its own carried (not one installed below
  it, which is a package of its own) is not scanned, because it has shown it
  loads by a literal path and another `.node` in it is another platform's
  build or a fixture. The warning goes through `writeNote()`, so `--quiet`
  silences it. `--external` itself is still refused for a binary
  (`assertSelfContained()`), and its message says an addon is carried when the
  bundle reaches it, so the way to package such an app is to leave the
  `--external` out. Pinned by `should warn about an addon the bundle does not
  reach, and package a package that has a fallback` -- a ws-and-bufferutil-shaped
  fixture, packaged and **run** on Node and on Bun to print the fallback's
  output -- and by the fsevents-shaped and keytar-shaped cases beside it,
  each sabotaged.

  **The plugin's own import is the only `./addons/` it leaves alone.** Under Bun
  the generated module imports the emitted file as `./addons/<name>-<hash>.node`
  and the plugin marks that external so `bun build --compile` sees and embeds it.
  The first version filtered on the specifier `./addons/` alone, which took an
  **app's own** `src/addons/` directory for it: packaged with no native addon
  anywhere, a Node binary was written, reported and died at start
  (`ERR_UNKNOWN_BUILTIN_MODULE`), and a Bun compile refused. It now matches
  only from a module the plugin loaded, for that module's own file, and is not
  registered under Node at all. Found by review; `should not take an addons
  directory of the app for the addon plugin's own` runs the Node binary, since
  packaging succeeded.

  **The unresolved-import gate is untouched.** napi-rs's loader `require()`s a
  `.node` per platform inside a `try` for every platform, so on any one machine
  most of them do not resolve, and the ticket asked that this not turn the gate
  off. It did not need to: rolldown reports no `UNRESOLVED_IMPORT` for a
  `require()` inside a `try` (measured, and pinned through the real example),
  while one outside it still is, which `should keep refusing an import nothing
  resolves in an app that carries an addon` holds. A `.node` that a loader
  reaches **without** a `try` and cannot find is `UNLOADABLE_DEPENDENCY`, a
  different code.

  **`sigil build` does not carry addons.** Its output is a directory of
  modules, with no asset to put a file in, and a `.node` there still fails as
  `UNLOADABLE_DEPENDENCY`; the error now says to use `--external` or
  `sigil package`. Whether `build` should copy addons beside `dist/` is
  its own ticket.

  **`@ttylabs/pty` keeps `"sigil": { "external": ["node"] }`, and that is the
  answer to SIG-1246's question.** It reaches node-pty through a run-time
  `createRequire()` of a package, which the bundler never follows, so there is
  no `.node` the graph reaches and nothing here can carry; and under Bun the
  package does not load node-pty at all, on purpose. Carrying node-pty would
  need the loader to be a literal `require()`, which would also put node-pty in
  every Bun binary. Unchanged, and the refusal stands.

  Pinned by `packages/sigil/test/addon.test.ts` (the helper: reuse, truncated,
  same-size corrupt, empty, concurrent writer, the cache directory, the
  mismatched embedded copy) and `packages/cli/test/package-addon.test.ts`: the
  header reader, the fit check, the stray scan (which SIG-1258 replaced), the refusals through a real
  `sigil package`, and `examples/xxhash` packaged for each runtime the machine
  has and run from an empty directory with every cache variable pointed at a
  directory of the test's own -- reuse by inode and mtime, a truncated file, a
  same-size corrupt file, six simultaneous starts. Sabotaged: size-only check
  fails the same-size tests, without `assertAddonsFit()` the three refusals
  fail, the stray scan and its refusal were replaced by SIG-1258's.

- **`sigil package` carries every addon its dependencies hold for the target, and
  the binary answers a load of one from itself (SIG-1258).** SIG-1246 carried
  the `.node` files the bundle _reached_ by a literal `require()` or `import`, so
  a package that picks its file at run time carried nothing. What is carried now
  is a fact about the **installed dependency tree** and not about the graph:
  `dependencyTree()` (`src/build/native-packages.ts`) walks the app's
  `dependencies` and `optionalDependencies` -- an optional one is a regular one
  here, since the target's platform package is always one -- and **never
  `devDependencies`**, reading every manifest off disk with pnpm's layout found
  by climbing `node_modules` from each package's real directory. The packages the
  bundle inlined are extra roots, because a fixture or a phantom dependency is
  in the bundle without being in a manifest. `addonsFor()` keeps the `.node`
  files of the packages whose `os`, `cpu` and `libc` fit the target (a field
  that is absent matches everything, `!x` denies, `windows` is `win32`, and
  `libc` is asked only of a target that has one -- the SIG-1250 logic), then
  drops a file whose own header says another platform, architecture or C
  library, because a package that ships every platform in one directory
  (`prebuilds/`) fits all of them by its manifest and not by its files.
  `embedsFor()` holds a file the bundle reached to the same two tests before
  putting it back, so a loader's literal `require()` of every platform's file
  does not carry every platform's file into each binary (`headerFits()` is the
  one definition of the header half).
  `sigil package` does not read `build.addons`, which is `sigil build`'s.

  **A platform package that is not installed is refused from `package.json`,
  not by the bundler.** rolldown reports no unresolved `require()` inside a
  `try`, and napi-rs's loader has one for every platform, so a cross-target
  build used to succeed and fail on first use. `assertPlatformPackages()` looks
  at every package in the bundle that lists platform packages among its
  `optionalDependencies` -- an installed one says so with `os` or `cpu`, an
  uninstalled one only by its name (`-<platform>-<arch>[-<libc>]`, `PLATFORM_NAMED`).
  With two or more of them and none installed that fits the target it is
  refused, **whether some are installed for other platforms or none is** (an
  install that skipped optional dependencies, which review found was the
  common way to meet this and was passing). The message names the package, the
  installed ones, the probable missing one and the pnpm `supportedArchitectures`
  / npm `--os --cpu --libc` advice with the target's values filled in. **One
  platform package is a note, not a refusal**: `fsevents` has no Linux build to
  install, whatever plain optional dependencies sit beside it (review: a
  `pure-js-extra` beside `fsevents` was counted and refused).
  `uncarriedPackages()` is the other half: a package that fits the target by
  its manifest and holds `.node` files, none of them for the target by their
  headers (a `node-gyp` build made on the packaging machine, `prebuilds/`
  with no entry for it), is a warning naming the files, because
  `addonsFor()` dropping them said nothing.

  **How an embedded path is keyed.** The build machine's `node_modules` is
  gone at run time and a computed path is relative to the _binary_ (the
  executable's directory under Node, `/$bunfs/root` under Bun), so a path cannot
  be matched whole. Each addon is recorded as its **package name and its
  package-relative path** (`@node-rs/xxhash-darwin-arm64`,
  `xxhash.darwin-arm64.node`), and `findAddon()` in `@ttylabs/sigil/internal/addon`
  matches a request by the **longest path that is a suffix of it, on a segment
  boundary**, and a request that names its package -- a specifier, or a path
  through the `node_modules` of an embedded package -- is answered by that
  package's addon and never a rival's (a path through a `node_modules` that no
  embedded package is named for is no evidence: a binary installed with npm runs
  from one); a bare package name answers with that package's `main` addon. Two
  addons with the same path in different packages and different bytes are a
  `CLIError` naming both, not a pick; identical bytes are not ambiguous. The
  embedded copy is the **fallback when normal resolution fails** and never
  shadows a file on disk, so an unbundled run and a package that is really
  installed load as they always did. The addon is then written to the cache and
  verified by `loadAddon()`, unchanged.

  **The hook, and what each runtime needed.** Measured before it was written
  (the spike is recorded on the ticket). `process.dlopen()` is **not a seam**:
  patching it is not seen by `Module._extensions['.node']`, on either runtime.
  - **Node (single executable).** The main script's `require` is the embedder's,
    which resolves builtins and throws `ERR_UNKNOWN_BUILTIN_MODULE` for
    anything else before any `Module` machinery runs, so a hook on `Module`
    alone never sees the call. The bundle's `banner` wraps that `require`
    (`ADDON_REQUIRE_PRELUDE`): on that error it asks a function stored at
    `Symbol.for('@ttylabs/sigil.require')`. The function is a
    `createRequire(process.execPath)` plus `Module.registerHooks({ resolve })`,
    which is synchronous, in-thread, and works in a single executable, and
    covers every `createRequire()` and `import()` a package makes. The `resolve`
    hook returns `{ url, shortCircuit: true }` **without a `format`**: with
    `format: 'commonjs'` the loader reads the real file as source and the load
    is a `SyntaxError`.
  - **Bun.** `Bun.plugin({ onResolve })` is honored for a `.node` path and **not**
    for a bare package name that does not resolve, so the `main`-addon case
    failed. Patching `Module._resolveFilename` works in a compiled binary for
    `require`, a relative path, `createRequire()` and a bare name, and is what
    is used: it tries the original first and asks the registry only if that
    throws.

  **Each target embeds its own addons.** The bundle is shared by every target and
  the files are not. Under Node each compile gets its own `assets`: the files
  as `addons/<name>-<hash16>.node` and a `sigil-addons.json` manifest (package,
  path, hash, size, asset name). Under Bun there is a per-target prelude module
  that imports each file `with { type: 'file' }` -- by an absolute path, which
  also fixes a bug SIG-1246 left: an addon reached from a **lazily loaded chunk**
  imported `./addons/x.node` relative to the module in `chunks/` and failed the
  Bun compile -- and sets `globalThis[Symbol.for('@ttylabs/sigil.addons')]`,
  and a per-target entry that imports the prelude and then the bundle (two
  modules, because imports hoist). The `sigil:addons` plugin's generated module
  for a literal `.node` is now `requireAddon(package, path, version)` -- the version
  because two installed copies of one package are one name and one path, and
  without it one copy's JavaScript could load the other's binary; a call that
  still cannot tell two copies apart is refused, as `gypBuild()` refuses -- and carries no bytes
  and nothing runtime-specific. The plugin records that same version on the addon, and the binary's
  list takes it from there rather than from the dependency tree: an addon the bundle reached outside
  the tree, such as one in the app's own directory, has no package in the tree to read a version off,
  and recording `0.0.0` for it made the binary carry the file and then refuse to load it; the literal-`require()` rewrite of SIG-1246
  **stays**, because rolldown still needs a module for each literal `.node`
  (`UNLOADABLE_DEPENDENCY` otherwise), but it asks the same registry. The hook is
  installed in **every** `sigil package` binary, by making the bundle's entry import it
  (`isEntry` from rolldown, not a comparison of paths: the entry's real path and the
  app as it was named differ under a symlink such as macOS's `/tmp`, which left the hook
  out of a binary that was reported as built): which targets carry an addon is
  known only after bundling, and a binary with none pays for nothing it calls.

  **`node-gyp-build` and `bindings` are replaced in the bundle, because no hook
  can answer them.** `node-gyp-build` does `readdirSync(<__dirname>/prebuilds)`
  and `readdirSync(dirname(execPath)/prebuilds)` to _choose_ a file, and
  `bindings` reads a stack trace and walks up looking for a `package.json`
  and a `node_modules`: both fail before any `require()` happens ("No native
  build was found", measured on Node and Bun), so there is no module load to
  redirect. The first shape of this ticket warned and left the package to its
  fallback; the decision is to **put sigil's own module in place of each**. The
  plugin's `resolveId` answers an import of `node-gyp-build` or `bindings` --
  after resolving it, so a file of the app's called `bindings` is left alone, and
  checking that the package it found is that one -- with
  `sigil:loader/<which>/<its version>/<the importing package>`, a module whose body is
  `gypBuild("<package>", "<version>")` or `bindingsFor("<package>", "<version>")` from
  `@ttylabs/sigil/internal/addon` and which exports the result as
  `module.exports`. **The key is who imported, which the build knows, and not
  where**: measured inside a packaged binary, every module's `__dirname` is the
  executable's directory under Node and `/$bunfs/root` under Bun, and every
  stack frame is the bundle, so neither the argument `node-gyp-build` is handed
  nor `bindings`' call stack says which package asked. One module per importing
  package, and per version of it, is what makes two packages that both use `node-gyp-build` each get their
  own addon -- and two installed versions of one package each get theirs, as `requireAddon()` is asked
  by version, rather than both being refused at their first load as copies nobody can tell apart -- and a package with nothing for this platform get the error rather
  than a neighbour's file. The cost of that key is that the `dir` argument is
  read only to tell two directories of prebuilds in one package apart (the
  one it ends with, else the shallowest), and **a miss in that one directory is a
  miss**: a package with only an Electron prebuild at its root and a Node one
  under `test/fixtures/` gets the error, as the original gives it, and `bindings`
  takes the shallowest module root that holds the name in a place it tries. An
  app's own import of either loader has no tree package to answer for it and
  fails with the original's error.

  The module exports the loader as both `module.exports` and `default`: a
  `require()` reads the first, and an `import`, a namespace import and `import()`
  of a CommonJS package read the second (review found that with only the first an
  ES module package's `import load from 'node-gyp-build'` failed the build with
  `MISSING_EXPORT`). Two installed versions of one package share a name and so a
  key, so a package that carries **more than one version** (the manifest entry
  and the Bun registry now hold `version`), or one path twice with different
  contents, is refused naming the package, as `findAddon()` refuses two
  packages, rather than running one version's JavaScript over the other's
  binary. The alternative, keying by name and version, would make both work and
  was not done.

  **The selection is `node-gyp-build`'s own, ported, over what the binary
  carries, in one directory.** `build/Release` and then `build/Debug` first unless
  `PREBUILDS_ONLY`, then `prebuilds/<platform>-<arch>` -- a single-architecture
  directory before a universal one (`darwin-x64+arm64`) -- and in it the file whose
  tags fit: `parseTags()`, `matchTags()` and `compareTags()` are the original's
  (runtime, `napi`, `abiNNN`, `uvN`, `armvN`, `glibc`/`musl`), so `node.napi.node` is
  for any ABI, an `abi` of this runtime beats it, and a different one is not
  chosen. Embedding already dropped what is not for the target, so this is the
  choice among what was carried. `bindings` is looked up by name in the places it
  tries, in its order (`build`, `build/Debug`, `build/Release`, `out/...`,
  `compiled/<version>/<platform>/<arch>`, `lib/binding/node-v<abi>-...`), and
  `{ path: true }` answers the extracted file. When nothing fits each throws what
  the original throws, `No native build was found for platform=... ` and `Could
  not locate the bindings file. Tried:` with `err.tries`, and adds the package
  name and what the binary carries: **no silent fallback**. Not carried over:
  `<NAME>_PREBUILD` and the `prebuilds` beside the executable, which name a
  directory on disk; `bindings.getRoot`, `getFileName` and the `try` and
  `module_root` options; `node-gyp-build`'s test helpers; `npm_config_arch` and
  `npm_config_platform`, which name another machine than the one running;
  Electron and NW.js, which a binary is neither of; and `bindings`'
  `NODE_BINDINGS_ARROW` and per-call `compiled`, `version`, `platform` and
  `arch`. A root the binary carries nothing from is invisible, so "a miss in that
  directory is a miss" holds when the root carries something; two roots of equal
  depth that both hold a name `bindings` tries are answered by whichever comes
  first. A package that
  imports the loader some other way -- `node-gyp-build-optional-packages`,
  `prebuild-install`, `@mapbox/node-pre-gyp` -- is not replaced, and `sigil
  package` still **warns** about those (`PROBING`) when the binary carries an
  addon under a directory they read that the bundle does not reach. The old
  stray-addon scan is gone: it asked the same question less precisely.

  **Neither package is used here, as a dependency or as a copy (Chris,
  2026-12-17).** `node-gyp-build` is not code this repository takes on, and
  `bindings` is eight years old and trivial; finding and loading an addon is
  ours to write, and `gypBuild()` and `bindingsFor()` are that code. The tests
  held verbatim copies of both under `test/fixtures/vendored/` for one review
  round, and those are gone: the packaging test installs a stand-in under each
  name whose module throws if it ever runs, so a binary that loads its addons is
  one whose bundle answered the import itself -- which is the claim, and a
  stronger one than the real loaders running would have made. Each package over
  them is over the one real addon `examples/xxhash` installed.

  **Whether this makes `build.addons` unnecessary for `sigil package`: it
  already was, and still is not what this replaces.** `sigil package` never read
  it. For `sigil build` the same discovery would apply, but a hook has no binary
  to answer from -- it would copy the files beside `dist/` and redirect the
  paths, which is `build.addons` done by discovery. Not done, and
  `build.addons` is not removed. SIG-1261 later gave a built app that hook, over
  the files `build.addons` copies and over what an inlined package declares; the
  discovery of which addons to carry is still the app's to say.

  Pinned by `packages/cli/test/native-packages.test.ts` (the fit, the walk, the
  per-target files, the refusal and its advice), `packages/cli/test/addon-hook.test.ts`
  (the hook in a child process on Node and Bun, with a real addon),
  `packages/sigil/test/addon.test.ts` also holds `gypBuild()` and `bindingsFor()` (the
  selection, one case per rule of the original), `package-addon.test.ts` packages
  the packages that import them, over stand-ins that throw, on both runtimes,
  `packages/sigil/test/addon.test.ts` (`findAddon()`: suffix, segment boundary,
  longest, ambiguity) and `packages/cli/test/package-addon.test.ts` (a real
  `sigil package` per runtime: a literal path, a computed path through
  `require()` and through `createRequire()`, a `main` addon by name, and a
  package for another OS that is **not** carried).

- **An app reached through a link is still the app, because the root is asked as the file
  system names it (SIG-1260).** `inlinedDirectories()` and `inlinedPackages()` compare the
  root against module paths, and a module is known by its **real** path -- rolldown resolves
  through links, and `BundleResult.modules` is `landsAt()` of each id. The root was only
  `resolve()`d, so an app named through a link (`/var` for `/private/var` on macOS, which is
  where `os.tmpdir()` is) was none of its own modules: `isAppsOwn()` said no for every one, the
  owner of each was the app's own manifest, and `resolve(owner.directory) !== app` could not
  exclude it. The app was then a package the bundle inlined -- listed in the build summary under
  its own name, and, in `sigil package`, a start of the dependency tree, so every `.node` file
  under it was carried whatever it loaded and a foreign one was reported as a package's. SIG-1258's
  end-to-end test did not see it for the same reason and packaged `realpathSync(build())` to get
  around it. Both functions now read the root through
  `landsAt()`, the build's one answer to where a path lands (`physicalPath()` underneath, which
  follows a junction and spells a Windows directory by its long name), and so does
  `inlinedPackages()` for each rolldown id and for the entry -- so the spelling `isAppsOwn()` is
  handed is made in one place, rather than a `realpath` at each caller. `inlinedDirectories()`
  leaves `modules` alone, which is physical by its contract. The root is not normalized where the
  build takes it, because `app.root` is the spelling the app was named by and every message that
  prints a path is entitled to it. Pinned by `an app reached through a link` in
  `test/build/bundle.test.ts`, which makes its own junction (so it fails on a machine whose
  temporary directory is no link) and compares each function through the link with its real path,
  and by `should not take an app named through a symlink for a package it inlined` in
  `package-addon.test.ts`, where a `.node` file nothing loads, in the app and not for this
  machine, is not reported as a package's. A fixture's expected path is spelled by `landsAt()` as
  well, since `realpathSync` leaves a Windows short name (`RUNNER~1`) that `landsAt()` expands.
  Sabotaged by putting `resolve()` back: all three fail. `package-addon.test.ts`'s own
  `buildable` end-to-end test passes either way, which is why it is not the guard.

- **`sigil build` carries the addons an app lists in `build.addons`, and leaves
  every other package that reaches one as an import (SIG-1249).** A build
  writes a directory of modules and has no binary to put a `.node` file in, so
  until now a package that loaded one failed as `UNLOADABLE_DEPENDENCY` and the
  error said to use `--external` or `sigil package`. The answer is the app's to
  give and **nothing is guessed from its source**: `"build": { "addons":
  ["@node-rs/xxhash"] }` in `sigil.json` names the packages whose addons the
  build carries, and a package that reaches an addon and is not named is left
  as an import, as if `--external` named it, with a note. The key is under
  `build` beside `external`, which it is the other half of, and it has **no
  flag**: which addons an app ships is a fact about the app, as `safelist` is,
  and `--external` having one is not a reason for this to -- a flag would need a
  way to say "none" that a file already has by leaving the name out. A name in
  both `addons` and `external` is refused by `readSigilConfig()`, so `sigil
  check` says it too, because `external` wins in the bundle and the entry in
  `addons` would claim to carry something and carry nothing.

  **The name is the package the app depends on, and it matches every addon that
  package's code reaches.** `@node-rs/xxhash`, not the
  `@node-rs/xxhash-darwin-arm64` it picks at run time, which is a different
  package on every machine and not one an app lists. At `buildEnd` -- where
  rolldown's graph is complete and nothing has been rendered -- the plugin
  walks each `.node` module's importers upward, static and dynamic, and the
  addon is carried when **any module on the way up belongs to a listed
  package**, the file's own included. So listing the loader, the package in
  front of the loader, or the platform package all carry it; the first is what
  the note suggests, and what a manifest names.

  **Layout: `<out>/addons/<name>-<hash16>.node`, loaded in place.** `addonKey()`
  is the one definition of that name, shared with the Bun binary's embedded
  file, and the hash is there so that two packages' `index.node` and two
  versions of one never meet -- **not** to be checked. The cache-and-hash scheme
  of `loadAddon()` does not apply to a directory, and that is the answer to the
  ticket's question: `loadAddon()` exists because the bytes in a binary are not
  a file `dlopen()` can load, so it writes one to the user's cache and checks it
  on every start against a truncated or replaced copy. A build's addon **is** a
  file, in the app's own directory, installed with the chunks beside it and
  trusted exactly as they are -- nobody hashes `chunks/*.mjs` on every start --
  so the module that stands in for the `.node` file is Node's own
  `createRequire(import.meta.url)(fileURLToPath(<file>))`, which is what
  `require('./x.node')` was before it was bundled. Nothing is written to a
  cache, the module that stands in for a file the graph reached does not call
  `@ttylabs/sigil/internal/addon` (a hook for a file the graph does not reach does,
  which is SIG-1261's entry below), and Bun loads it the same way (measured on `examples/xxhash`
  built and run under both, from a directory with no `node_modules`). The file's
  location is `import.meta.ROLLUP_FILE_URL_<ref>`, rolldown's own, because a
  command is a chunk in `chunks/` and the entry is not and which one a module
  lands in is not known when it is loaded. The file is emitted as an asset, so it
  is written, cleaned and listed in the size table with everything else the
  build wrote.

  **Which package is left as an import: the one the app's own code imports.**
  Not the loader and not the platform package: `require('@node-rs/xxhash')` has
  to resolve from `dist/` at run time, and it does only for a package the app
  installs, which is the one its own `import` names -- under pnpm the platform
  package is a sibling of the loader's real directory and resolves from nowhere
  else. The plugin takes the modules that reach the addon, drops the app's own
  (a module whose nearest manifest **that names a package**, or the app root,
  is the app root -- which covers the generated entry under
  `node_modules/.sigil/`, and is not fooled by a `{ "type": "module" }` under
  `src/`, which review found made the app's own entry a "package" to leave
  out), and keeps those imported by one of the app's own. What `external`
  gets is **the name the app wrote in the import**, recorded by a `resolveId`
  that watches the app's own bare imports, and not the manifest's `name`:
  `external` matches specifiers, and `"hash": "npm:real-hash"` installs
  `real-hash` as `hash`, where leaving `real-hash` out matched nothing and
  the second pass found the addon again. A listed name matches the package's
  own name or the one the app imports it by, so `hash` and `real-hash` both
  carry. The note names the package left out and the **loader** to list, which is
  the package of the module that imports the `.node` file. An addon the app's own
  code imports, or a package it imports **by a path** (`../vendor/thing`), which
  has no specifier `external` could match, has no package to leave out and is
  refused. The same goes for a package reached through a `package.json`
  `imports` entry or a tsconfig alias, and for source outside the app root that
  imports one (review measured all three): the sentence names the loader to list in
  `build.addons`, which **does** carry the addon in each of them, and then
  `sigil package`. A tsconfig `paths` alias to a vendored package is the one
  that is not refused: it builds, leaves the alias as an import nothing resolves at
  run time, and the missing-`dependencies` warning is what says so. A second pass that
  still reaches an addon is a `CLIError` saying so, never the retry's own
  signal; no input is known to reach it, and it is not exercised.

  **Two passes, and the first writes nothing.** Which packages those are is a
  fact about the graph, and the graph is built by bundling, so `bundleApp()` is
  `bundleOnce()` twice at most: the first stops at `buildEnd` with an
  `ExternalizeAddons` -- before anything is rendered, minified, cleaned or
  written -- and the second runs with `external` extended by what it named, and
  reaches none of the addons. It goes through `refused`/`refusedWith`, because
  rolldown wraps what a hook throws. Measured on `examples/xxhash`: 0.7 to 1.0
  seconds for the build either way, on a loaded machine, so the retry is within
  the noise. The second pass of an extension's shared form is given
  `result.external` for the same reason, so it does not find it again. A
  build with nothing unlisted runs once.

  **What it tells whom.** Two notes, which are prose about what the build did
  (`addonNotes()`, silenced by `--quiet`, uncounted): the package left as an
  import, the addon and what it is for, and the line to add; and that an addon
  was carried and is the machine's own. Two warnings, counted and located
  (`addonDiagnostics()`): a package left as an import that is not in the app's
  `dependencies`, `optionalDependencies` or `peerDependencies` -- `AppManifest.installed`,
  which leaves out `devDependencies` because npm does not install those for
  whoever installs the app -- and a name in `build.addons` that no addon was
  reached from. **`sigil check` does not say the first**, and that is the answer
  to "if the toolchain can tell": it cannot. Which package reaches an addon is
  a fact about the module graph, check never builds one, and the only
  alternative is scanning `node_modules` for `.node` files, which is the guess
  the decision rules out and which misses the napi-rs shape, whose addon is in a
  platform package nobody imports by name. `check` does validate the key and the
  overlap, through the one reader.

  **A copied addon is the build machine's own platform, architecture and
  libc.** `sigil build` is not tied to a target, so there is nothing to
  hold the addon against and `assertAddonsFit()` is not asked: the output
  runs on the machine that built it and the note says so, naming
  `darwin-arm64` or `linux-x64-musl`. A build that has to run on several
  platforms leaves the package out of `addons` -- the import is what lets a
  package manager install each machine's own addon -- or is packaged per
  target with `sigil package`.

  **`sigil package` is unchanged, and does not read the list.** It carries
  every addon its dependencies hold for the one target it builds (SIG-1246, SIG-1258), and
  `build.addons` neither limits nor widens that. What a binary carries and how it loads it
  is SIG-1258's entry above. The old hint on `UNLOADABLE_DEPENDENCY` is
  gone from `bundleError()`: the plugin now loads every `.node` file in both
  modes, so the error it explained cannot arise.

  Pinned by `test/build-addons.test.ts`, which runs a real `sigil build` over a
  copy of the `buildable` fixture for each rule and the real `@node-rs/xxhash`
  for the claim that matters -- a listed build, copied away from every
  `node_modules`, hashes `hello` from `addons/`, and an unlisted one runs where
  it is installed and fails naming the package where it is not. Each rule was
  sabotaged and failed its own test (review added the alias, the nameless manifest, the
  listed alias and the unreadable-header note, each failing alone): matching nothing against `build.addons`
  fails six, never leaving a package out fails five, leaving out the package
  that loads the file and not the one the app imports fails the three-package
  case alone, an empty emitted file fails the copy and the run, and removing the
  missing-dependency warning, the unused-name warning, the overlap check and the
  refusal of the app's own addon each fail their one case.

- **A built app installs the loader hook when an inlined package finds something
  at run time that the bundle cannot show (SIG-1261).** `sigil build` inlines a
  package that loads its addon by a name it builds at run time -- one that
  does `createRequire(import.meta.url).resolve('<name>-<platform>-<arch><libc>')` -- and says nothing, because no `.node` file is in the graph for SIG-1249's
  plugin to see. The package then runs from `dist/chunks/`, and under pnpm the
  platform package is a sibling of that package's **real** directory in `.pnpm/`
  and is nowhere the output is, so the first use failed, with the package's own
  error that it could not find its binding. The answer is the hook SIG-1258 wrote for a
  binary, installed in the built app, answering only what failed to resolve.
  `hookResolution()` in `@ttylabs/sigil/internal/addon` is now the one place the
  runtime's loader is patched (a patched `Module._resolveFilename()` on both runtimes, plus
  `Module.registerHooks()` on Node for `import`), and `installAddonHook()` (a binary's)
  and `installBuildHook()` (a built app's) each hand it what to answer with.
  `findAddon()` is shared too, over any list that names a package and a path.

  **Two places it answers from, in this order, and nothing is guessed.**
  (1) **A package listed in `build.addons`.** `carriedAddons()`
  (`native-packages.ts`) finds the listed package, by its own name or by the
  directory the app installed it under, and takes its **installed tree** with
  `dependencyTree()` and the host's own platform with `addonsFor()` -- so the
  platform package the loader names and nothing imports is carried, which the
  graph never reaches. Each `.node` goes to `addons/<name>-<hash16>.node`
  through `addonKey()`, **once** whether the graph reached it too or not, and
  the hook answers a request for it by `findAddon()` (a path by its suffix, a
  package whose `main` is one by its name) with the copy -- nothing extracted to
  a cache and nothing hashed on every start, for SIG-1249's reason: the file is the
  app's own. A listed name whose own installed tree carries an addon for the host is not
  "unused", whatever the graph reached from it; one that carries nothing still is,
  whatever another listed name carries. (2) **Any other inlined package.** `runtimeNeeds()`
  reads the manifests of the packages the bundle took code from and records each
  name they declare in `dependencies` or `optionalDependencies` that the bundle
  did not inline and the build does not leave as an import (`external`) -- the
  names an inlined package can look for that nothing in the bundle answers. A
  name that is not installed here is **in**: the platform package for another
  machine is the one that is installed where the app is run. When that name fails
  to resolve, the hook retries from the installed directory of the package that
  declares it. That package is found by name from the directory the output is in,
  as node does, and its **real** path is what the retry starts from, which under
  pnpm is the store where the declared packages are siblings. One the app does not
  depend on directly is found through whatever declares it (`via`, the chain up to
  something the app does depend on). It needs the package installed where the app
  runs, which an app that lists it in `dependencies` already has, and it is not
  specific to addons: any inlined package that resolves its own dependency late is
  answered. Not guessed from source and not from scanning for `.node` files.

  **Zero cost for an app that needs neither.** The decision is a fact about the
  graph, and the hook module is part of the graph, so it is asked the way
  SIG-1249 asks which package to leave out: a pass that has not been told stops at
  `buildEnd` -- before anything is rendered or written -- with an `InstallHook`
  carrying the plan, and `bundleApp()` runs again with the hook in it. An app
  whose inlined packages declare nothing the bundle left out, and that lists
  nothing, is bundled once and has no hook module, no import of the helper and no
  `registerHooks()` call -- asserted by looking for what the module writes, which
  nothing else in a bundle spells. Passes are at most three (leave out, hook,
  write), and `bundleApp()` is one loop: each question is asked of one pass only.
  Measured on a copy of the user's `my-cli`: **0.29 s with the second pass and
  0.28 s without**, five runs each, which is noise. The shared form of an
  extension, which imports its runtime from the host, gets none.

  **What measuring found, because each of these would have been the first design.**
  The seam is a patched `Module._resolveFilename()` on **both** runtimes, plus
  `registerHooks()` on Node for `import`. `registerHooks()` alone was the first
  design and **CI measured it wrong on Node 22**: there `require.resolve()`
  calls `Module._resolveFilename` directly and never reaches the hooks (only a
  real `require()` does, and `require.resolve()` was routed through them in
  24.16), and `createRequire(import.meta.url).resolve()` is exactly the lookup
  such a package makes -- the three Node cases of `build-hook.test.ts` failed with
  `Cannot find module 'resolver-<platform>'` on Node 22 and passed on 24 and 26.
  The patch is the same function the Bun branch always used, so there is one.
  Under Node a `require()` is also **not** re-rooted by
  `next(specifier, { parentURL })`: the CommonJS loader resolves against the module
  that called, whatever the context says (measured, 26.15), so `import` retries
  through `next` and a `require` through `createRequire(from).resolve()`, which
  re-enters both seams -- and a failure of that inner resolution is the answer,
  never a reason to ask again (`retrying`, one flag for both). A patched
  `_resolveFilename()` given a parent made for the declaring package's
  `package.json` is re-rooted, which is how the patch retries. And **Bun run
  without `--no-install` hides the whole bug**: with no `node_modules` on the way
  up it fetches the platform package from the registry and answers the very lookup
  under test, so a hook that was never installed still passed -- and wrote
  the user's own `~/.bun/install/cache` on the first measurement, before the test
  said so. Every Bun run in `build-hook.test.ts` is `bun --no-install`, with
  `BUN_INSTALL_CACHE_DIR` and the XDG cache in a directory of the test's own.

  **Not covered, and said so.** A lookup that goes through the file system rather
  than the loader: a package's `readdirSync(build/Release)` beside
  its own file, is relative to the moved file and no hook sees it (a loader that tries it
  first and then resolves a package by name is still answered at that second step). **Under Bun
  only a CommonJS lookup is answered, not a dynamic `import`**: Node's
  `registerHooks()` is asked about both, and Bun asks the patched
  `_resolveFilename()` for `require()` and `createRequire()` alone -- reproduced
  with an inlined ES module package that imports a name built at run time, which
  found its package under Node and failed under `bun --no-install`.
  `Bun.plugin()`'s `onResolve` is not asked for a failed one, as recorded above,
  so there is nothing to hook; the Node half is pinned by `build-hook.test.ts`
  and the Bun half is a limit of Bun's, not a choice. A package installed under an
  alias is found by the name its manifest gives, not the directory it is in. An
  app's `@ttylabs/sigil` older than this one fails the build with rolldown's
  `MISSING_EXPORT` for `installBuildHook`, as one older than SIG-1246 does for
  `requireAddon`: `@ttylabs/cli` pins the version it was built with. Node 22 is
  not installed here, so it was measured by CI's `node: [22, 24, 26]` matrix, which
  is how the first design was found wrong; with `registerHooks()` switched off on
  26 the three `require` cases still pass, which is what 22 sees, and only the
  `import()` case fails.

  Pinned by `test/build-hook.test.ts`: a real `sigil build` over an app laid out
  as pnpm lays one out (the store, a link from the app for what it depends on and
  one beside each package for what **it** does), a package that resolves
  `resolver-${process.platform}-${process.arch}` at run time, and the one real
  `.node` file `examples/xxhash` installs. For each of Node and Bun: an unlisted
  package finds its platform package, one the app does not depend on directly finds
  it through the package that does, and a listed one runs copied away from every
  `node_modules`; and the zero-cost cases, with the positive control beside them.
  Sabotaged: `installBuildHook()` that does nothing fails all six runs, three per
  runtime, with `Cannot find package 'resolver-<platform>-<arch>'` -- the bug.

- **How a package's native addon is handled has one guide, `packages/sigil/docs/native-addons.md`,
  and a test that holds every message it quotes to the code that prints it (SIG-1264).** The
  account used to be in this file's entries and the README's addon sections, and the website
  showed `--external` and nothing else on the `sigil build` and `sigil package` pages. It lives in
  `packages/sigil/docs/` and not in `packages/cli`, for three reasons that are all about where a
  reader and a reader's tooling already are: that directory is the only one the website reads
  guides from (`GUIDE_SLUGS`, the link check, "Edit on GitHub"), `@ttylabs/sigil` ships it and
  every app has that package installed beside this one, and `@ttylabs/cli` ships `dist` and
  `skills` only -- a skill links only to files its own tarball holds, so the `sigil-cli` skill
  names it by its installed path, `node_modules/@ttylabs/sigil/docs/native-addons.md`, which
  `skills.test.ts` checks against `@ttylabs/sigil`'s `files`, and this package's README links to
  it by repository address, as `getting-started.md` is linked. Moving it here would have meant a
  second guides directory in four readers to put a file where the skill could link to it.

  **It is not replayed by `guides.test.ts`, and that is on purpose.** That test grows the app
  `sigil new` writes and runs each `$` line; a guide whose subject is a package with a `.node` file
  in it has no scaffold to grow. `test/native-addons-guide.test.ts` does the part that can be
  done: every block under "What each message means" is **produced** -- the two notes `sigil build`
  writes by building the real `@node-rs/xxhash` (the platform its machine has is rewritten to the
  page's `darwin-arm64`), the refusals and warnings of `sigil package` by the functions that raise
  them over packages the test writes -- and the page has to hold each, with `...` for what it
  leaves out. The two notes quoted in full under `sigil build`, outside that section, are held to
  the same builds (a review found them unheld). A block with no producer fails, and so does a
  producer with no block. Four messages
  are private to their command or asked of the machine (the stray-addon warning, no cache
  directory, and the two messages of the `node-gyp-build` and `bindings` replacements), and are held to words the page and the source both say, which is weaker and is named
  so in the test rather than counted as the same check. Every flag in a `sh` block is one
  `build` or `package` declares, and every `sigil.json` block is read by `readSigilConfig()`.
  Sabotaged by changing three messages in `_inspect.ts`, `native-packages.ts` and `addons.ts`: each
  failed its own block, and the page's reading of the code is what failed, not a snapshot.

  **The reference pages point at it from the command's own declaration**, since
  `website/src/reference/*.md` are generated: `build` and `package` each have an `examples` entry
  whose label carries `NATIVE_ADDONS_GUIDE` (`_inspect.ts`), the guide's page on the site,
  because the same text is the `--help` screen, where only a full address is a link. It is the
  site's address and not the file's in the repository because the help wraps at the terminal's
  width: the repository's was 82 characters, and `COLUMNS=80 sigil package --help` split it
  mid-word, so what was printed was no longer a link and a click opened a 404 (found by review).
  `should print the guide address whole on an 80-column help screen` runs both help screens at
  that width, and fails when the address is longer than a line. The website's `referenceLink()`
  sends `SITE_URL/docs/...` to the route without leaving the site, and leaves every other
  address alone.

  **What measuring for the guide found, and the guide says rather than hides.** Listing a package
  that finds its addon by `node-gyp-build` or `bindings` in `build.addons` carries its `.node` file
  and does not make the package find it: `sigil build` has no replacement for either loader, so
  `readdirSync(<chunk's directory>/prebuilds/...)` is `ENOENT` at run time (a stand-in `gypy`
  package, built and run from a directory with no `node_modules`), and the build printed the
  "Carried a native addon" note beside it. The guide says to leave such a package an `--external`.
  Whether the build should warn about an inlined package that reads a directory is not decided
  here. And the README said `--external` was needed for a package carrying a native binding, which
  stopped being true when SIG-1249 made the build leave one as an import by itself; it says what is
  true now.

- **A lone binary is not named after the machine it was built for.** One target
  is the ordinary case and `myapp` is what its users type; several at once is a
  release, where every one would otherwise be written to the same path and the
  last would be the only survivor -- reported as several binaries, which is the
  quiet version of that bug. `outputName()` is one function for both halves of
  the name, the `.exe` included, and it is **exported** for a reason that is not
  about `sigil package` at all: the scaffolded release workflow spells five of
  these names as literal text, so nothing in a build connects it to the
  convention. `the release workflow` in `new.test.ts` asserts the literals
  against this function, which it can only do if the function is reachable.
  Both sabotages are caught -- a target the command would not parse, and a
  dropped `.exe`.

- **`--out` and the clean rule are `build`'s own, shared rather than copied.**
  `resolveOut()`, `binName()` and `clean()` moved into `_inspect.ts` when
  `package` needed them, and the move paid for itself immediately: `package`
  shipped a private copy of `clean()` for an afternoon that refused an `--out`
  **outside** the app, because `relative()` starting with `..` reads as "outside"
  and was treated as "above". For a typed `--out` only the second is dangerous,
  and a sibling directory is an ordinary place to build into. `build`'s rules
  are now the only rules, including the one for a directory `sigil.json` named,
  which may not be outside the app (SIG-1399).

- **The binaries go to `release/` and the bundle does not go with them, because
  sharing `dist/` meant the two commands destroyed each other's output.**
  `sigil package` defaulted to `dist/`, which is where `sigil build` writes, and
  `clean()` empties whichever directory it is given -- so measured, in both
  orders: `build` then `package` wiped the bundle and its 23 chunks, and
  `package` then `build` deleted an **89 MB binary**. `pnpm build && pnpm
  package` lost something whichever way round it ran. `dist` is also what
  `files` in a manifest usually publishes, so a binary sitting there is one
  `npm publish` away from being shipped.

  `release` rather than `out`: it says what the contents are, cannot be read as
  a source or build directory, and avoids `--out out`. `package.out` does
  **not** fall back to `build.out` any more, which is what put them together in
  the first place -- a binary and a bundle are different artifacts with
  different lifetimes.

  The bundle is staged under `node_modules/.sigil/` instead, which is where
  `writeEntry()` already puts the generated entry -- a convention this repo has
  rather than a temp-directory dance invented here. The first version keyed that
  directory by the app and the binary's name, and that collided immediately:
  two test files packaging one fixture shared one scratch directory, and each
  passed alone while one failed in the suite. It is keyed by the resolved
  **output** now, which is `entryLocation()`'s own rule one file along and for
  exactly the same reason. Verified with two concurrent packages of one app to
  two outputs: two staging directories, two correct binaries, different
  runtimes.

  Nothing else creates the output directory any more, which is worth saying
  because it used to appear for free: the bundle was written into it. The first
  thing to touch it now is a compiler writing an `--outfile`, which does not
  make parents.

- **The entry's extension is named once.** The write took it from `form` while
  the `chmod` spelled `.mjs` on its own, so a CommonJS bundle was written
  perfectly and then failed with an `ENOENT` naming a file the build had never
  been asked to produce.

- **A sourcemap is not written for a packaged build.** It is embedded in nothing
  and read by nobody once the bundle is inside a binary, so it is weight on the
  way to being discarded. Not a flag: there is no reader to offer it to.

- **The update check cannot work in a packaged binary, and that is SIG-156
  rather than something this command works around.** Inside a single executable
  `process.execPath` is the **app's own binary**, not the runtime, so the
  worker's `spawn(process.execPath, ...)` would re-execute the app with a flag
  it does not declare. Two further defects in the same mechanism were found
  while measuring this and are in that ticket: the worker is read off
  `import.meta.url`, so it is already `ENOENT` in any `sigil build` output, and
  the `['--input-type', 'module']` spelling is one only node accepts -- bun
  reads `module` as a script path. `['-']` works on both. None of it is caused
  by packaging and none of it is fixed here.

- **A Bun binary reads nothing from the directory it is run in, and a Bun that could not be told
  so is refused (SIG-1387).** `bun build --compile` writes an executable that loads a `.env`
  and a `bunfig.toml` from its **working directory** on start -- `preload` in that file runs
  code, so a packaged app run inside somebody's cloned repository ran that repository's script
  before its own first line, and an option declared with `env:` took its value from a file the
  user never pointed it at. A Node single executable does neither, so the two runtimes also
  disagreed about one app. It is not new in Bun 1.5: 1.4.4 does it too. `compileBun()` passes
  `--no-compile-autoload-dotenv --no-compile-autoload-bunfig` and the same for `tsconfig` and
  `package-json`, and `COMPILE_WITH` passes `autoloadDotenv`, `autoloadBunfig`,
  `autoloadTsconfig` and `autoloadPackageJson` as `false` in `Bun.build()`'s `compile` object,
  the form that embeds a verified runtime (`BUN_NO_AUTOLOAD_FLAGS` is the one list for the first).

  **The floor is 1.3.4, and it is a refusal and not a warning, because every one of these is
  accepted and ignored by an older Bun.** Measured on darwin-arm64, each release from 1.3.0 to
  1.3.6 as both bundler and runtime (which is how `sigil package` resolves them), through both
  forms, with a `.env`, a `bunfig.toml` whose `preload` prints, a `tsconfig.json` with `paths` and
  a `package.json` with `imports` in the directory the binary ran in: 1.3.0, 1.3.1 and 1.3.2 ignore
  the dotenv and bunfig flags and read both; 1.3.3 is the first that honours them, in the
  `executablePath` embed as well; but 1.3.3 has no flag for the other two and **reads
  both files, resolving a `paths` alias and an `imports` specifier from the working directory**.
  1.3.4 is the first with all four, and the first where `tsconfig.json` and `package.json` are
  off by default. 1.2.23 accepts the flags and honours none. So `BUN_AUTOLOAD_OFF_FROM` is
  `1.3.4`, and `bunVersion()` refuses below it with a message that says why. It replaced
  `BUN_COMPILES_FROM` (1.2.21), which it subsumes: the Bun that does not write a binary through
  `Bun.build()` is a Bun older than this one.

  **The version is asked for every Bun run, not only one with a cross target.** It was read
  only to fetch a runtime for another platform, so a host-only run never asked and would have
  compiled with whatever `bun` was first on `PATH`. `resolveEmbeds()` reads it once, as it did,
  and a run with no cross target accepts a **canary** past the floor, which it used to refuse
  for having no published digest to check -- a digest nothing is fetched against. A canary of
  1.3.4 itself is older than the release, so the prerelease has to be past the floor and not at
  it. `compileWithBun()` itself does **not** ask, because its callers hand it stand-in
  executables and it is not where `--revision` was ever read; a caller that skips `sigil
  package` is on its own for the floor, and the flags are passed regardless.

  **The floor is enforced where the version is read, and nowhere earlier -- a limit, not an
  oversight.** `parseSpec()` still accepts `bun@1.2.0` (a deliberate test says a Bun version is
  unrelated to Node's floor) and the picker still lists cached and registry Bun below 1.3.4, so
  `--runtime bun@1.3.0` is fetched and **then** refused by `resolveEmbeds()`, and an old `bun`
  on `PATH` is a refusal rather than a fetch past it, as it is for Node. Filtering both would
  mean a Bun floor in `parseSpec()` and the picker; it is a follow-up and not this fix. In
  canary mode the part after the `-` is not validated, so `bunVersion()` escapes the version in
  its message, the same way its other refusals escape what the executable said.

  **All four are passed although two are off by default from 1.3.4**, because what this command
  tells somebody about a binary should not rest on a default a later release can change. Bun
  1.5's `--aot` flips the first two off by itself and is not what makes them off here.
  `tsconfig.json` and `package.json` are not observable on a current Bun with the flags dropped
  (the default already refuses them), so `test/compile-autoload.test.ts` pins those two by the
  invocation, and the two that a real binary can show -- the `.env` and the `preload` -- by
  running one in a directory holding both, through both forms. Sabotaged flag by flag and name
  by name: dropping any of the eight fails a named test, the real-binary pair for the first two.

### An ahead-of-time build is opt-in, host-only, and refused where it cannot work (SIG-1389)

`"package": { "aot": true }` in `sigil.json`, or `--aot` on `sigil package`, compiles with Bun
1.5.0's `bun compile` (`bun build --compile --aot`), which writes machine code instead of a
bundle the JIT runs. It is **experimental in Bun** and off by default here. Measured on
2026-12-22 on darwin-arm64, over a four-command app from `sigil new --layout multi`, medians of
40 interleaved runs: 67 MB, `hello` in 8.2 ms, `--help` in 9.2 ms and 20.9 MB peak, against
139 MB, 20.3 ms, 27.5 ms and 22.6 MB for the JIT, and 144 MB, 10.1 ms, 14.9 ms for the JIT with
`--bytecode` (SIG-1388). `examples/hello` built with it draws, counts a key and quits on a real
pty, and `examples/xxhash` hashes through its native addon: the addon is an embedded file the
loader writes out and loads, which is what could not have been assumed and what
`package-addon.test.ts` now runs under `--aot` as well, so **no refusal for an app that embeds
addons was needed**.

- **Refused before anything is fetched or built, with the reason.** `assertAot()` (pure,
  `compile.ts`) refuses `--runtime node` and any target that is not the host, for the **whole
  set**: `bun compile --target=bun-linux-x64` on a Mac fails with `bun compile can't
  cross-compile. It only builds for the platform it runs on`, and refusing target by target would
  build the host's binary and then say no to the rest. `assertAotVersion()` (`runtimes.ts`)
  refuses a Bun under `BUN_AOT_FROM` (1.5.0) and is asked twice: of a **pinned** version before
  `resolveExec()` downloads it, and of the bundler's version once `bundlerVersion()` has read it
  (the one read SIG-1388 made for the run, so a `bun` on `PATH` is judged by what it is). A
  prerelease is held to a version past the floor, as `canBytecode()` holds one. `sigil check`
  asks `assertAot()` and `assertAotVersion()` of the file (`checkConfig()`), reading a file with
  no runtime as Bun's, without the targets (see below).
- **The version is the only guard against an old Bun, because an old Bun does not refuse.**
  Measured: 1.4.5 accepts `--aot`, ignores it and writes an ordinary 89 MB JIT binary, exit 0 --
  the same shape as `--compile-executable-path` on 1.3.0 and the reason `BUN_AUTOLOAD_OFF_FROM`
  exists. `compileWithBun()` cannot ask: `runtimes.ts` imports `compile.ts`, so it would be a
  cycle, and `CompileOptions.aot` says the version is the caller's, as `bytecode` does. The test
  that runs a real `--aot` build asserts the binary is **smaller** than the same app's JIT build
  rather than that it ran, since a binary that ignored the flag runs.
- **`--aot-allow-code-from-disk` is always passed** (`AOT_ARGS`). Without it a dynamic `import()`
  of a file that is not in the executable fails at run time with `it isn't in this
  executable`, and `importModule()` (which mounts extensions) and `require-module.ts`'s
  `createRequire(process.execPath)` both draw four build warnings (`TS100064`, `TS100096`) that
  the flag removes. It cost +1.7% size and about 0.4 ms of startup. It is not an option because
  there is no app of ours it is safe to leave off for.
- **No `--bytecode`, no `--obfuscate`, no `--trim`.** Bytecode is a JIT cache and `compileBun()`
  drops it when `aot` is set (one rule there, so a direct caller is covered, and `package.ts` does
  not say it twice); the build note that a binary was compiled without bytecode is not said for an
  AOT build, which has none to miss. `--obfuscate` empties every function name and so every stack
  trace, and `--trim` saved 5 MB of 67. The autoload opt-outs (SIG-1387) are on this path as on
  every other, and `.env` and `bunfig.toml` are already off under `--aot`.
- **`aot` takes no runtime to embed.** `bun compile` embeds the compiling bun's own runtime, and
  `compileWithBun()` refuses an `embed` beside it. `sigil package` never gives one for the host,
  which is the only target left. It always uses the CLI form and never `Bun.build()`.
- **Signing is unchanged.** The output is ad-hoc signed (`adhoc`, verified with `codesign
  --verify`), `signsOn()` re-signs every darwin binary as before, and `--sign` applies.
- **`--aot` turns it on and only the file turns it off**, as `--no-shake` does in the other
  direction: `--aot` beats `"aot": false`, and nothing on the command line beats `"aot": true`.
  `--no-aot` is an unknown option, and `--aot=false` is read as the flag being absent, silently,
  because a declared flag always has a value and its absence cannot be told from that. It is in the
  guide's table of flags that beat a key.
- **`sigil check` asks the half of the refusals that does not depend on the machine.** The file
  with `"aot": true` beside `--runtime node`, or a pinned Bun under 1.5.0, is refused by `check`
  with the sentence `package` uses. Its targets are **not** asked: they are held to the host, so
  `check` would pass `"target": ["darwin-arm64"]` on a Mac and refuse it on a Linux CI job, and
  no other diagnostic `check` gives depends on where it ran. `package` asks them
  (`assertAotTargets()`) before it asks which runtime, so a set that cannot be built is refused
  before a picker or a listing.
- **A canary is held to a version past the floor, not refused.** An AOT build is host-only, and
  `bundlerVersion()` accepts a prerelease for a host-only run, so `1.5.1-canary.1` is let
  through and `1.5.0-canary.1` (older than the release) is not. `compileWithNode()` refuses
  `aot` too, rather than writing the JIT's binary under exit 0 for a direct caller.
- **CI runs it.** `bun-version` in `test.yml` (both places) and `publish.yml` is 1.5.0, from
  1.4.4, so the AOT tests run there; `package-aot.test.ts` fails on CI rather than skipping when
  there is no Bun of 1.5.0 or newer (`aot-bun.ts`), the rule `bunPty()` follows -- and on Windows
  too, which `bunPty()` exempts, because AOT is not a pty test: it is a build. No Windows AOT build had
  been measured when this was written (only darwin-arm64), so the Windows jobs are the first
  measurement; if one fails for Bun and not for sigil, exempt Windows here rather than retrying.
- **What was not decided here.** A cross-platform AOT release is Bun's to allow: when
  `bun compile` can target another platform, `assertAotTargets()` (asked by `package` before the runtime picker, by `assertAot()`, and by
  `compileWithBun()`) is the line to
  relax, with a test of the arguments for a non-host target, which this Mac cannot run.

### A markdown command reference, and a surface snapshot

`oclif readme` writes a whole command reference into an app's README on publish
and Salesforce generates a doc site from it; sigil generated a help _screen_ and
nothing that outlived the process. The sharper half is
`@oclif/plugin-command-snapshot`, which commits the command surface as JSON so
that a pull request renaming a flag **fails** rather than silently breaking
everybody's scripts. `src/reference/surface.ts` in the runtime is the walk,
`packages/cli/src/reference/` is the two printers, and `sigil reference` is the
command.

- **A missing file is `isMissing()`'s answer (SIG-358).** `write.ts` asked
  `code === 'ENOENT'` inline in three places under a comment naming
  `isMissing()` from `@ttylabs/sigil/config`; it imports that now. The rule is
  the same -- `ENOENT` alone, not `ENOTDIR` and not `EISDIR` -- and the one
  difference between the spellings is unreachable: the inline copies read
  `err?.code` and `isMissing()` reads `.code`, so only a thrown `null` or
  `undefined` would tell them apart, and `readFileSync`, `statSync` and
  `readdirSync` throw neither.

#### Where the surface comes from, which the ticket did not ask and which decides everything else

The ticket read as "the extraction is done" -- the build already walks the tree
and `commandCatalog()` already reads the registries -- and those are two
different sources. Measured on this repository's own tree: `ResolvedCommand`
carries `name`, `desc`, `hidden`, `kind` and `module` and **no options and no
arguments**, because nothing lifts an option out of source. So a reference
printed from the build's static walk would be a usage line and a subcommand
list and nothing else.

Which is the question `completionSpec()` already answered, in the same words:
generating from the **live initialized registries** has neither problem, and the
module loading is the cost to pay for it. So this is that answer again, and the
rest of the design falls out of it -- what remained was who imports the app.

#### `commandSurface(schema)` is a published subpath, and the toolchain never sees `Internal`

`@ttylabs/sigil/reference` exports one function: a `Schema` in, plain data out.
Three reasons, and the first is the one that is not a preference.

**`Internal` is a module-private `Symbol()`**, so two copies of the runtime
cannot read each other's internals. A design that handed an _initialized
command_ across the package boundary would break the moment an app pinned a
different `@ttylabs/sigil` -- silently, as an empty reference, which is the worst
class there is. What crosses here is a plain object: an entry exports a schema
(or a function returning one), `command()` is the identity function, so a
command module's declaration is plain data too. Nothing with a symbol on it is
ever handed over.

**The walk needs `loadCommand()`, which is not published and must not be.**
`initCommand` and `loadCommand` on the root barrel would pull the parse chunk
onto the root entry, which `should not load the parser to import the package`
refuses and a 20 kB ceiling would catch. A subpath puts them in a chunk nothing
else reaches. Measured at the time: the root entry was **7,518 B over 6
modules, unchanged** to the byte, and `reference.mjs` **31,215 B over 9
modules** -- reached only by something that imports it, which is the toolchain.
The second figure moved three times while this was being written -- twice by the
review rounds' own fixes and once by round 4's, after this paragraph had
recorded it -- so re-run the measurement rather than reading it here: the module
count is the shape worth knowing, the 20 kB ceiling in `dist.test.ts` is what
holds the root entry, and the subpath's own figure is held by nothing but this
sentence.

**And printing is toolchain work**, which is the rule the utility generator
records: reading `PROPERTIES` and parsing every declaration on the way out is
the toolchain's, and a few hundred rules of CSS is a string constant. Here the
walk is the runtime's because only the runtime can read a registry, and both
printers are `@ttylabs/cli`'s -- so no app pays a byte for a format it will
never print.

What the split leaves is one skew: the toolchain's runtime _interprets_ the
app's declaration, so an app whose runtime is newer and declares something this
one refuses fails here and works there. Loudly, naming the declaration, which is
the same exposure `readAppCommands()` already has. The shape if it ever matters
is `typecheck.ts`'s -- resolve the capability from the app -- and there is no
caller for that.

#### It is a third reader of the registries, and the differential is what keeps it one answer

`commandCatalog()`, `completionSpec()` and this one read the same registries for
three different questions, and none is derivable from either other. A catalog
answers _what can be selected and run_, so a namespace is noise and only
**required** options are listed. Completion answers _what can be typed_, so
`required` and `multiple` are irrelevant and the arguments' values are unioned
rather than kept per position. A reference answers _what does this program
accept_, which needs every option, each positional in its own place, and the
`required`/`multiple` neither of the others records.

So `should reach every command the completion spec reaches` is the differential,
which is the shape `should offer every command the catalog lists` already has.
What is _not_ re-derived is anything either already decides: `tokensFor()` and
the choice-token rule are **imported** from the completion spec, because "which
tokens reach this command" and "what can be typed for this choice" have one
right answer each. `declaredValues()` is that rule lifted out of `valuesFor()`
-- its first branch, with the two words a bare `bool` or `yesno` takes left
behind, because those belong to a menu and a reference records what the
declaration said.

`segmentFor()` is imported too, and is what a command's path is written with: its
name, unless the name holds a control character, and then a spelling that
reaches it. Until SIG-231 the surface took the name whatever it held, so
`` `two${ESC}lines, go` `` got a page called `two<ESC>lines.md`, with the raw
byte in the file name, titled `mycli twolines`, a command nothing can run. It is
`go.md` now, and the completion script keys the command by `go` for the same
reason. See "the path is keyed by a spelling that can be typed" in
`packages/sigil/src/completion`.

#### Four decisions, and the fourth is the list

**One file or many: both, and the destination decides which.** Many is the
answer for a directory and one is the answer for a pipe, because a pipe has
nowhere to put many -- which is `completion`'s own shape, a script to stdout and
an install that writes files, rather than a refusal to choose. `--out` writes a
page per command plus an index, because that is what a docs site routes on and
the only shape that stays navigable past a dozen commands; with nowhere to put
anything, one document goes to stdout, which is what you pipe and what a README
injection would take. One printer with two layouts: `listed()` decides what a
reference _contains_ and `page()` decides what a page _says_, and the only thing
the two layouts answer differently is how a command is pointed at -- a parameter
rather than a second printer.

A document links **nowhere**, deliberately. An anchor is the obvious answer and
is renderer-specific: how a heading becomes a fragment is GitHub's own rule, and
a subtly wrong link goes nowhere, which is worse than a name that was never a
link.

**On by default: nothing is written unless asked, and `sigil.json` says where
rather than whether.** `sigil reference` with no destination prints and writes
nothing at all, so the worry the ticket named -- a build that writes files
nobody asked for -- never arises. `reference.out` and `reference.snapshot` are
top level rather than under `build`, for the reason `locale` is: `build` is
where the bundler knobs live. Both are relative to the **app** rather than to
the working directory, which is `components`' rule and matters more here: a
reference is a committed artifact, so an absolute path would be one machine's
answer written into a file every machine reads.

**`sigil build` does not write it, and that is the one place this diverges from
the ticket's own checklist.** Four reasons, the first decisive. The build
**parses** the app's entry rather than importing it, and that is not a rule
about surprise -- it is a rule about what a build is, recorded as the reason an
app which opens a connection at module scope does not do it during a build. An
opt-in key makes the surprise go away and does not make the build a different
kind of thing, which is what it would be; taking that inside a documentation
ticket is the shape this file refuses repeatedly. Then: a build writes into
`--out` and nothing else, where a reference lands in the source tree and would
make `git status` dirty after every build with no `clean()` to answer for it. It
would make a reference a built-app-only feature, where generating from the
registries is what makes it work in dev. And it couples a doc generation to a
bundle it has nothing to do with.

**The check fails whatever invoked it, and what this repository puts in front of
it is a test.** `sigil reference --check` compares and exits non-zero, so a CI
step is one line. Failing a _test_ is what this repository does with its own
committed artifacts -- `registry.test.ts` and the turbo hash assertions both
live there -- and `the committed command surface` is that, driven from **source**
rather than from `dist/`: a stale `dist/` is silent, so a test that spawned the
bundle would assert against a binary predating the edit under review, which is
the one failure a drift check cannot have.

#### What counts as a surface change, and what does not

Recorded in the snapshot: every argv path; every token that reaches it, which is
a command's name and its aliases; each option's long and short spellings;
whether an option takes a value, is required and is repeatable, and its data
type; each option's `choices`, spelled the way argv has to type them; the
environment variables an option reads; each positional's name, position,
requiredness, variadicity, type and `choices`; **the environment variables an
argument reads**, which were recorded nowhere until a review round measured
`ENTRY=x mycli` filling a positional; whether a command or an option is
`hidden`; which command is the `default` one a bare invocation runs; and whether
a path has a handler at all or is a namespace that only lists.

Every list in it is sorted **except the environment variables**, and that
exception is the distinction `ordered()` is for: `long`, `short` and `choices`
are sets, because a spelling reaches the option and a choice is accepted
whichever order the declaration wrote them in, so sorting them is what keeps the
snapshot from moving when nothing argv accepts has. `env` is an **ordered** list,
because `envValue()` answers with the first variable that is set -- so the order
is the precedence, and sorting it hid a real change.

The last two were absent and a review round found them. Both read as behaviour
and are not: a `default` command is dispatched when argv named none, so moving
the mark changes what `mycli` on its own means, and a namespace gaining a `run`
is a path that did nothing and now does something.

Not recorded: `desc`, on a command, an option or an argument; `examples`; an
option's help `group` and its value `hint`; an option's `default`; the
destination a value lands on in `argv`; and the version, the date and any path.

The line is **what argv accepts, not what the screen says**, which is the line
the ticket asked for. A reworded description must not fail a check, or nobody
can leave the check on. `default` is out for two reasons rather than one: it is
what the app _does_ rather than what argv _accepts_, and a computed one has no
stable serialization, so a `default: () => ...` would either move the snapshot on
every run or have to be called during a doc generation. What that gives up is
stated rather than implied: **nothing in the snapshot records whether an option
has a default**, so adding or removing one is invisible to the check. The first
version of this said `required` already records it, which is false -- `required`
says whether the option has to appear, and an optional option may have a default
or not. Found by review. `env` is **in**, which is the one addition the ticket did not
name: `PORT=3000 myapp` working is a contract a script relies on, and removing a
variable breaks it exactly as removing a spelling does.

**`hidden` is in it, and that is the one worth thinking about.** A hidden
command is not listed and is still **reachable**, so hiding one breaks nobody's
script today -- which argues for leaving it out -- and leaves a thing nothing
documents, which argues for the opposite. What settles it is that the check is
not "is this breaking?" but "**did the surface move without you saying so?**",
which is `registry.test.ts`'s own temperament: it fails on a _stale_ entry
rather than on a _wrong_ one. So the snapshot records `hidden` and the diff
shows it, and whether hiding is a breaking change is a question a reviewer
answers rather than one this tool guesses.

Which is also why there is no classifier. Direction is what decides breakage --
an alias **removed** breaks and one added does not, an option becoming
**required** breaks and becoming optional does not, a positional **losing** its
`...` breaks and gaining one does not -- and a tool that judged it would be a
second reader of what a surface is, wrong about half the cases. The check says
the surface moved; the diff says which way; the list above says which way is
which.

#### Four places the two readers deliberately disagree

The markdown and the snapshot read one surface, and each drops what the other
needs. Which is the design rather than a wart, and it is why the walk is
faithful: `commandSurface()` records `hidden`, every spelling and every
description, and each printer decides.

**A hidden command gets no page and is in the snapshot.** The sharpest of the
three, and the reason the surface records `hidden` rather than filtering on it.
A hidden command takes its subtree with it, for the reason the catalog records:
a listing that named a hidden command's children would have named the branch
anyway.

**A negated flag's positive spelling is printed nowhere and recorded.**
`--no-clean` also accepts `--clean`, and help deliberately leaves that off the
row because printing both reads as two options that mean opposite things while
the description describes one of them. A reference is a listing, so it follows.
The snapshot keeps both, because both resolve: dropping `--clean` from what argv
accepts would be a surface change, and hiding a row is not.

**A property alias is printed nowhere and recorded.** The same shape as the
negated flag's positive spelling, one level up. The `alias` property is the
spelling that answers without being advertised, and help leaves it off both the
row and the `Alias:` block -- "The help label is the name string's" in
`packages/sigil/src/help` -- so the markdown's `## Aliases` follows, since a
reference is a listing. The snapshot keeps it, because it still reaches the
command: removing one breaks every script that typed it, and that is the change
the check exists to catch. Until SIG-229 the markdown listed every token, which
was help's own drift carried one surface further.

Unlike the negated twin, the line is not one a printer can draw from what the
surface already said: a token does not say whether a name string or the
property declared it. So `SurfaceCommand` carries `listed` beside `tokens` --
the part of `tokens` the help label publishes, answered by
`listedTokens()` from the completion spec, which asks `labelNames()`, which is
what help reads -- and the filter is the printer's choice of list rather than a
model that forgot the property alias. The snapshot reads `tokens` and nothing
else, which `should list a name-string alias and leave an alias property out`
asserts from both sides.

**Order is faithful in the surface and normalized in the snapshot.** Which
spelling a declaration wrote first is a fact about the declaration, so the walk
keeps declaration order and the markdown reads in it, while the snapshot sorts
the commands by path, the options by their spellings, and each option's own
spellings and environment variables -- so that changing the order a _reference_
reads in is not a change to the surface. The **arguments** are never sorted,
anywhere, because their order is their position and sorting them would hide the
one change a reader most needs to see.

#### The spellings are filtered through the registry, which the obvious reading gets wrong

`initOption()` puts a negated flag's positive spelling in its own `long` --
`--no-cheese` also lists `--cheese` -- and `OptionRegistry.add()` then gives
that spelling to the **valued** twin where there is one, with a `??=`. So a
declaration's own list over-reports, and a reference built from it would document
`--cheese` as reaching the off switch. The short half is the same rule with a
different cause and needs its own test: `#chars[alias] = key` is written with no
`??=`, so two options declaring `-c` means the **second** takes it. Measured both
ways. `registry.find(spelling) === opt` is the exact answer, which is
`tokensFor()`'s own trick one level down.

#### The front matter's values are JSON, and that is both at once

JSON is a subset of YAML, so a front matter whose values are JSON parses as YAML
for a site that wants one **and** is readable with `JSON.parse` by a site that
would rather not take a dependency to read three keys. What it buys is the thing
a hand-rolled `key: value` reader gets wrong: a description holding a colon, a
quote or a `#` is escaped by construction rather than by a rule somebody has to
remember. `title`, `path` as an array, and `description` where there is one.

**Which `oxfmt` would have destroyed, and that is why the artifacts are
excluded from it.** Measured: the formatter rewrites `title: "sigil new"` to
`title: 'sigil new'`, which is valid YAML and is **not** valid JSON -- so
`JSON.parse` refuses it and the contract the website reads these by is gone. It
also aligns the table pipes and collapses the snapshot's arrays, which are
cosmetic by comparison. A generated artifact has one writer; `ignorePatterns`
gains `packages/cli/command-surface.json` and `website/src/reference/**`, which
is the call `test/parser/fixtures/**` already got.

#### A bar is escaped in every cell, and the placeholder is why

A table row is split on its bars **before** anything inside it is parsed, so a
code span is no shelter -- and the value placeholder spells a `choices` list
with `|`, so `--lint [oxlint|eslint|biome|none]` added three columns to its own
row and shifted every cell after it. Found by reading a generated page rather
than by a test, which is why `should give every table row the columns its header
has` exists and why it counts only the bars that are **not** escaped: a counter
that split on every bar would agree with the bug. It counts the **rows** too,
because the column check alone cannot see the other way a cell breaks a table --
a review round's finding, below.

The escaping is `table()`'s, which is the one function that knows a cell sits
between columns. It was `cell()`'s and `code()`'s, and that put it in the wrong
place twice over: a code span built for a _heading_ went through `code()`, so a
program name holding a bar rendered a visible backslash. One reader of "a bar is
a column separator", in the function about columns -- and the header is
deliberately not escaped, since every header this module passes is one of its own
literals and a sabotage of that escape failed nothing.

Which is also why there is no `Values` column. The placeholder already carries
the choices, so a column for them would be the same fact twice -- and in every
table that has none it would be an empty column.

#### A description is text, and `text()` is what keeps it text

`sigil package --target` is described as "A <platform>-<arch> to build for", and
the committed page carried that raw. A markdown renderer reads `<platform>` as an
HTML tag it does not know and drops it, so the website said "A -<arch> to build
for" and Pagefind indexed the same sentence with the word gone. The page was
accurate to the bytes and wrong to every reader, which is why the test for it
parses the page and compares **text**, not bytes: a string comparison passes any
escape at all, including one that shows a backslash.

The parser is `unified` with `remark-parse` and `remark-gfm`, the pair the
website's `react-markdown` runs, and `mdast-util-to-string` reads the text back;
all five, with `@types/mdast`, are **exact-pinned devDependencies of this
package**, at the website's versions and the one version of `mdast-util-to-string`
remark already locks, so the lockfile only links.
Importing `parseMarkdown()` and `textOf()` from `website/src/lib/markdown-doc.ts`
was tried first and does not work: `sigil build` type-checks with this package's
`tsconfig.json`, whose `include` has `./test`, so a test importing a file in
`website/` fails the **build** on `rootDir` (TS6059) and then on that file's own
compiler options. `textOf()` in the test is one line over `toString()` with
`includeHtml: false`, which is what a renderer does with a tag it does not allow
and so the thing a `<word>` lost.

The audit was every place the printer interpolates a string a declaration owns,
and it came to two kinds. A **code span** (`code()`: headings, option and
argument spellings, types, aliases, link text, the default-command sentence) and
a **fence** (`fenced()`: the usage line and example text) are already safe, and
**must not** be escaped: an escape inside one is shown, so `&lt;` there would be
the literal characters. A bar in a code span in a cell is `table()`'s, above.
**Prose** is the other kind and there are four sites: a table cell
(`cell()`: an argument's, an option's with its default and "may be repeated"
notes, a subcommand's description) and a paragraph (`paragraph()`: a command's
description and an example's label). Both now run `text()`. The front matter is
JSON data and takes nothing.

**Escaped with a backslash, not an entity.** `paragraph()` already escaped block
openers with one, a backslash before ASCII punctuation is CommonMark's own and
GitHub, `react-markdown` and a pipe all honour it, and an entity is a second
mechanism that anything reading the page as text has to undo. The set is
``\ ` * _ ~ [ < > &``: `<` and `&` are the tag and the entity, `\` is what the
rest are escaped with (a description holding `C:\*.js` would otherwise have its
backslash eat the `*`), and `*`, `_`, `~`, a backtick and `[` are emphasis,
strikethrough, a code span and a link. `>` opens nothing mid-line and is in it
for symmetry, so `<x>` is escaped at both ends; the price is a computed default's
source reading `() =\> {`, which renders right and is the one place it shows.

**Descriptions are plain text, which is why this does not stop at the HTML.**
Help prints a `desc` as it stands and nothing in the docs says it is markdown, so
a `*.js` in one is a glob, and escaping the emphasis it would otherwise open is
not over-escaping prose that meant to be markup. Had a description ever been
documented as markdown this entry would be the wrong one, and the thing to change
is `text()` alone: it is the only place the decision is made.

**Deliberately not escaped.** `|` is `table()`'s, because only it knows a cell
sits between columns. The characters that open a _block_ (`#`, `-`, `+`, `=`, a
digit and a dot, `|`) mean something only at the start of a line and stay
`paragraph()`'s; the openers made of inline-markup characters (`>`, a fence, `<`,
`_` and `*` rules) used to be in its set and are `text()`'s now, so the regex
there lists only what `text()` leaves.

**A bare URL is written so that its being recognised does not matter.** GFM's
autolink-literal extension keeps an escape inside a URL in the link and its
label: `https://example.com/a_b?x=1&y=2` came out as a link to `a\_b?x=1\&y=2`
(measured in `remark-gfm` and on GitHub), where it was a correct link before
anything was escaped. The first fix left URL-shaped runs unescaped, and that
was a second parser approximating GFM's: `http://_x_` and `www._x_` have no
valid domain, so were not linked and were emphasis, and `https://e.com/a*b*`
stopped at the `*` and escaped the rest inside a link. `literal()` is the
replacement, and `LITERAL` only has to find roughly the right run. The run is
trimmed as GFM trims it (trailing `?!.,:;*_~'"` and an unbalanced `)`, which are
prose and escaped), then: nothing in it to escape is left as typed; a scheme
run with something to escape is a CommonMark autolink, `<https://e.com/a*b>`,
whose content is verbatim and is the destination and the label in every
renderer; a `www.` run with something to escape is escaped with the dot
escaped too, since `<www.x>` is not an autolink and `<http://www.x>` labels the
link with the scheme -- the escaped dot stops the parser's own literal matching,
so the text is as typed whether or not the renderer then links it (`remark-gfm`
does, with a clean label; GitHub does not). A **bar** counts as something to
escape: `table()` writes it `\|` and `remark-gfm` keeps that backslash inside an
autolink, bare or bracketed (GitHub drops it), so a scheme run holding one takes
the `www.` form with the colon escaped (`https\://e.com/p\|q`), which reads clean in
both, and is not a link on GitHub. An email address needs no
carve-out: its `_` is escaped and both read it back as the same link. `:emoji:`
is the same shape and is left. The first version of this entry said a bare URL
"leaves the words intact", which was the claim that shipped the defect.

"Left as typed" needs **nothing escaped straight after it** as well, which a
review of the PR found. GFM takes a backslash that follows a literal into the
link, so a trimmed trailing `*` written `\*` (`https://example.com/*`) and the
`\>` closing `<https://example.com/docs>` each left a link ending in `\`. Either
one now takes the bracketed form, which ends where it says it does. And
`LITERAL` errs **wide**, which is the direction that costs nothing: a run it
finds that GFM would not link is written as typed or bracketed and reads right
either way, while a run GFM links that it misses is escaped as prose and the
backslash lands in the link. Its lookbehind was `\w`, which holds the
underscore GFM lets a literal follow, so `_https://x.com/a_` linked to
`https://x.com/a\`; it is "not a letter or a digit" now.

Every character of the set has a test that fails without it, by removing each in
turn: the round trip catches `\`, a backtick, `*`, `_`, `~`, `[` and `&`, and
`<` and `>` are each caught by the block-opener and default tests -- they are
redundant _as a pair_ in the round trip, since a `<b>` with either end escaped
is not a tag.

**One known limit, in a code span.** A code span cannot hold a backslash
directly followed by a bar inside a table cell: `\|` is GFM's only way to write a
bar there, and `\\|` splits the cell in remark (measured), so the span reads
`a\\|b` for `a\|b`. Nothing here names such a thing, nothing in GFM can write it,
and it is recorded rather than worked around.

#### Nothing is ever deleted, which is the one place this parts from `--out`

A build owns its output directory: it created it, and `clean()` empties it. A
reference is written into a directory a docs site owns as well, where a
hand-written page sits beside the generated ones -- so a stale page is
**reported** and left, and a `--check` fails over it. Reporting costs the author
one `rm`; deleting costs them a file they wrote, and the guard that would make
deleting safe does not exist: `sigil build`'s own refusal is of the app root and
above and of a directory holding what the build reads, and a docs destination
typed one directory wrong is neither.

Which forced a message per kind rather than one sentence with the kind
interpolated: `sigil reference` writes a missing or an out-of-date file and does
**not** remove a stale one, so telling a reader to run it over a left-over page
is an instruction that does nothing. That is the one shape of wrong message this
file keeps finding.

#### `--check` compares content rather than bytes, which is the CRLF trap answered

`.gitattributes` says `text=auto` and lists no `*.md`, so git checks a markdown
file out with CRLF on Windows while a reference is always written with LF. A byte
comparison would fail `--check` on all three Windows jobs over a tree with
nothing wrong with it, which is the fifth time this repository has been bitten by
that. So both sides are normalized -- which is the more honest question anyway,
since what a check is about is whether the _surface_ moved and a line ending is
not part of it.

Normalized at both readers rather than forced with `eol=lf` in
`.gitattributes`, which would fix this repository and not an app's -- and which
is a **global** turbo input, so editing it invalidates every task's hash for a
gain that is a quiet `git status` on one platform.

#### What it records is what the app declared

`help`, `completion`, `schema`, `--help` and `--version` are added by `parse()`, so a
surface built by initializing the schema simply does not have them. That is the
answer rather than a filter: an app's snapshot should move when the app moves and
not when the framework does, and what the framework adds is the framework's to
document. It is also what makes the walk callable with no argv, which a generator
has none of.

Options are recorded **where they were declared** and not flattened down the
chain, although an ancestor's resolve at every command below it: recording the
chain would put a root option in every command's entry and make one declaration
N diffs. The inheritance is a fact about the parser rather than about any one
command, so the markdown says it once as prose on each page that has an ancestor
with options.

#### A format character is escaped where a reader meets it, and a token is filtered where argv does (SIG-643)

`surface.ts` and `markdown.ts` each carried a pattern of their own, both
`\p{Cc}`, so a U+202E went into a committed page in the program's name and in an
example's text and into the snapshot in an `env` name -- and a choice that
`declaredValues()` dropped left an option with **no** choices, which the page
printed as its hint: any value accepted, where the parser enforces the list. That
was SIG-632's cost, recorded there and filed here. Both patterns are gone;
everything asks `withoutUnsafe()` or `escapeControls()` from
`util/escape-controls.ts`, so the class is defined once.

**Two rules, one per kind of text, and they are the two the completion entry
already draws.** A **token** argv matches -- a command name, an alias -- is
filtered by reachability, because `tokensFor()` and `segmentFor()` answer for
both printers and a path is a file name: `go\u{202E}x.md` would hold a backslash
Windows refuses. A **value a reader is meant to see** -- a choice, an `env` name,
a `hint`, an example's text -- is **escaped**, as `\u{202E}` or `\x1B`, which is
what an error message echoing the same value prints. Dropping it was the
misstatement: a reader of a page cannot see what was removed, and a list with
every entry removed reads as no list. `choiceTokens()` is the unfiltered half of
`declaredValues()` -- one stringification of a choice, two questions asked of it
-- and the surface escapes what it returns, so `SurfaceOption.choices` is "as a
reader can read them" rather than "as a shell can type them", which differs only
for a choice the completion menu would not offer.

The program's name is **refused** under the full class, not escaped: what reaches
a page is the name rather than a cleaned copy, and the message does not echo it.
A newline or a tab inside a choice, a `hint` or an `env` name is in the class and
is escaped (`\x0A`, `\x09`) rather than flattened: a hint that used to read as one
spaced line now shows the escape, and a choice holding one -- dropped before --
is listed. An example's text keeps its own newlines and tabs, and reads `\r\n` as
one line break. After escaping, two choices that print the same (`a` + U+202E and
the literal text `a\u{202E}`) are one entry in the page and the snapshot, so
removing one of the pair is invisible to `--check`; that is the lossy price below.
An empty choice is kept and the page spells it `""`, since `<>` reads as a list
with nothing in it. Escaping is lossy in one direction only -- a choice that
already holds the four characters `\u{202E}` is shown the same as one that holds
the character, which is the price `escapeControls()` records for not doubling
every backslash.

A **description** and a name in a code span are still stripped by
`descriptionLine()`, which is SIG-610's call for text that is shown rather than
matched, and is unchanged. What moved in the snapshot is only an `env` name or a
choice holding a character of the class: `a\u{202E}b` instead of nothing for a
choice, and the escaped form for an `env` that used to be written raw. No
committed reference or snapshot in this repository holds one, so none was
regenerated. Covered by `packages/sigil/test/reference-format-chars.test.ts` and
`packages/cli/test/reference-format-chars.test.ts`; the command-name cases there
are guards that pass without this change, since SIG-632 already filtered the
name.

#### The website consumes it, which is what proves the shape is usable

`website/src/reference/` holds the generated pages, committed, and
`website/src/app/reference/` renders them: the directory is read, the front
matter is parsed with `JSON.parse` per value, the nav is built from `title` and
`path`, and the body goes through `react-markdown` with `remark-gfm`. GFM is not
optional there -- every argument and option list is a table, so without it they
render as paragraphs of pipes.

Committed rather than generated during `next build`, which is the call
`src/i18n/keys.ts` and `src/style/utilities.ts` already make: a generated file in
the tree is one a reviewer can read in the diff, a drift test is what keeps it
honest, and generating at build time would make the website's build depend on
importing the toolchain's own app. `website/turbo.json` already hashes `src/**`,
so the pages are an input without anything being added.

What it proved is worth more than that it renders. Two deps (`react-markdown`,
`remark-gfm`), **eight routes prerendered -- `/`, `/_not-found`, `/reference` and
one per command** -- and `build.html` holding **two real `<table>` elements over
twelve `<tr>`** between them. The first two figures were a route count and a row
count and both were wrong, which a review round caught by counting the source
rather than the build: a prerender includes `_not-found` and the `[slug]` pages
are one per command rather than per file, and a markdown table's `| --- |`
separator is not a row in the HTML. Re-count from `.next/server/app` rather than
reading them here.

`should be a page the website can read` asserts the contract from the package
that has tests, because a front matter the site cannot read is the failure mode a
renderer alone would not catch.

#### The input schemas: a third artifact, for a machine that calls the app (SIG-717)

`sigil reference --json-schema` prints every runnable command's input as a JSON
Schema object, which is what MCP and every agent framework's tool definitions
describe a tool with. The mapping is `inputSchemas()` in
`packages/sigil/src/reference/json-schema.ts`, and it is in the **runtime** rather
than here, which is the one exception to "printing is toolchain work": the readers
coming are an MCP server (SIG-721), which depends on `@ttylabs/sigil` and not on
the toolchain, and the app skill `sigil build` writes (SIG-720). Two readers in
two packages is one definition in the package both depend on.

- **The typed form, judged by `checkValue()`.** A tool call arrives typed, so
  `int` is `integer` and `bool` is `boolean`; `checkValue()` also takes a string
  for every type, which is not advertised. Bounded to the safe integers, since
  past them `checkValue()` refuses.
- **Sound, not complete, and the gaps are listed in the module comment**: a day
  that does not exist matches `DATE_PATTERN` and is refused after it, undeclared
  options are `additionalProperties: false` although the parser takes them, and
  hidden commands and options are left out unless asked for. The soundness test
  in `packages/sigil/test/reference-json-schema.test.ts` sweeps every type with
  awkward values against a validator of the emitted keywords and asserts that the
  only refusals are those three dates. It found two defects on its first run,
  both fixed: `json` accepted any string, but a string sent to `json` is parsed as
  JSON text, so it is `not: { type: 'string' }`; and a date-only default came out
  as its local-midnight instant, which differs by time zone, so a string default
  of a `date` is stated as written.
- **`DATE_PATTERN` is the parser's own pattern.** `dateRE` used `/i` for `T` and
  `Z` alone, and a JSON Schema `pattern` takes no flags, so those two are classes
  now and the parser builds its regex from the exported source. One pattern, two
  readers.
- **A property is named by `argv` destination, and one destination is one
  property.** That is what lets a negated twin pair the way the parser pairs it:
  `--cheese <type>` with `--no-cheese` is `anyOf` the type or `false`, and
  `--no-color` alone is `color`, defaulting to `true`. The surface gained `dest`,
  `choiceValues`, `selectsFormat` and an argument's `default` for it. None of them
  is in the snapshot or the markdown, which pick their fields by name, so no
  committed snapshot moved.
- **A command with a `default` subcommand has no entry (SIG-1439).** Naming it runs
  the subcommand, hidden or not, so its own `run` and inputs cannot be reached and an
  entry would promise a call that does something else; a root `run` beside a
  `default` command is the same, and a chain of defaults lists only its last link.
  Leaving it out is the whole rule: the child is listed under its own path, and
  describing the child under the parent's path would give one command two names.
  `@ttylabs/mcp` takes it from here (SIG-1405) and has no filter of its own.
  `schema <parent>` counts what naming the parent runs as named, down the chain, so a
  hidden default child is printed there rather than an empty list; no note is printed,
  since the path in the entry says which command it is. The rule is read off the
  `default` entries of the surface, which parses nothing, so a child added by a
  `parse` hook, or one the walk leaves out (a name nothing can type, or a command object
  a second parent already recorded), leaves its parent listed. `mcp` refuses
  such a call in its child; the printed document cannot know. A default whose module
  declares a feature that is off is not one of these: the parse gives it up too
  (SIG-1441), so naming the parent runs the parent, and its entry is right. `inputSchema()` still
  describes whatever one command it is handed. `sigil reference --skill` lists the
  commands this document lists, so its "Running it" column cannot describe a parent
  whose default child is what runs.
- **The chain is flattened here, where the snapshot deliberately does not.** A
  caller cannot know that a root `--config` reaches `db migrate`, so each
  command's schema holds every ancestor's options, nearest winning, and none of an
  ancestor's positionals.
- **An `enum` holds a choice only if it reaches the command as itself.** Each
  choice is put through `checkValue()` and kept only if it comes back
  `Object.is` the same, so `'443'` on an `int` is dropped. The parser reads it as
  `443` and refuses it against the string, so it was never a choice anyone could
  give.
- **The text form escapes the whole `escapeControls()` class**, through
  `escapeUnsafeJson()`, because `JSON.stringify()` escapes C0 and leaves `DEL`,
  C1 and U+202E raw. Structural newlines are spared. The first version escaped
  those too and wrote a document that did not parse.
- **No `sigil.json` key.** Nothing has asked to commit one yet, and a key is easier
  to add than to take back, so `--check` needs `--out`.
- **A command's annotations ride in the document as MCP's own hints (SIG-718).**
  `readOnly`, `destructive` and `idempotent` on a command reach the surface as
  declared, `undefined` kept apart from `false`, and an entry's `annotations` as
  `readOnlyHint`, `destructiveHint` and `idempotentHint` -- MCP's names, because
  this is the document a tool definition is built from, and only the declared
  ones, because MCP defaults an absent hint itself (`destructiveHint` to `true`)
  and a written `false` would be a claim nobody made. They are **module-owned
  rather than baked**: the surface loads every module, so a module's declaration
  reaches a built app's `schema` with no build step, and one on a placeholder is
  the SIG-320 warning with "declare it in the command's module instead". The
  markdown page prints a sentence per `true` only. The snapshot leaves them out,
  as it leaves `desc` out, since they are not what argv accepts. Not shown in
  help: a lazily loaded command is listed by name until its module loads, so a
  marker would appear on some commands and not others for a reason the reader
  cannot see. Not read from `commands.json` either: that file exists to describe
  a route before its module loads, and nothing that reads an annotation reads it
  before a load. `readOnly` beside `destructive` is refused, and on the merge, so
  a placeholder's one and its module's other are refused together.
  `annotations-build.test.ts` builds a fixture that declares them and asserts the
  built app and the source print the same document.
- **`sigil reference --skill` writes the app's own agent skill (SIG-720)**, in
  `src/reference/skill.ts`. Here rather than in `sigil build` for the reason the
  reference is its own command: a command's options live only in its module, and
  a skill listing commands without their input would be worse than none. Two
  files: a short `SKILL.md` -- the commands with what running each does, then
  `<app> schema` for exact input, `--json` where a command offers it, and the exit
  codes and every usage `code`, the last checked against `UsageErrorCode` in both
  directions at compile time -- and `reference.md`, which is
  `referenceDocument()` and not a second printer. It lands in `skills/<name>` by
  default, the name folded to the format's lowercase-and-hyphens, with no
  `sigil.json` key: that path is where the format looks. A `files` list in the
  app's manifest that leaves the skill out is **warned about, never edited**,
  since `files` is the author's statement of what ships. The schema bullet is
  dropped where `<app> schema` is not the framework's -- `schema: false`, or an
  app command of that name -- and the JSON bullet where no command offers a
  format. The fixture's skill is committed and `--check` is the snapshot, the way
  this package's own reference is, and its front matter is held by
  `expectSkillFrontMatter()` in `test/skill-format.ts`, the one the shipped skills
  are held by. The `description` is a JSON string, the reference's rule above:
  it always holds `: `, which an unquoted YAML value cannot, so the first version
  was front matter every real parser refused, and the tests passed because
  `frontMatter()` split lines with a regex. It reads the block with `yaml` now, a
  devDependency, so a skill an agent's loader would refuse fails the test.
- **A built app prints the same document with `mycli schema`**, a command `parse()`
  adds to the root as it adds `completion`, decided by Chris over
  `--help --format json`. `registerSchemaCommand()` in
  `packages/sigil/src/parser/schema-command.ts` follows `registerCompletion()`
  in every respect: an app's own `schema` command or alias wins, `schema: false`
  turns it off, it is `builtIn` and `needsNoValues`, and the mapping sits behind a
  dynamic import. It is **listed in help**, as `completion` is, because help is
  what an agent reads first. A named command is resolved through help's own
  `resolveCommandPath()`, exported for it, so `schema db:migrate` and
  `help db:migrate` cannot disagree, and `inputSchemas()`'s `under` option narrows
  the document to it. Adding a third parser-owned command moved every list that
  enumerates them, and the tests that wanted only the app's own commands gained
  `schema: false` beside their `completion: false`, which is the existing shape.

- **The page says an ancestor's option cannot be given after a passthrough command's name, and the
  JSON Schema keeps it (SIG-1031).** `passthrough: true` hands every token after the name over
  untouched (SIG-991), so an option of a command above it cannot be given **there**; help dropped
  its inherited block for that reason (SIG-1003), and the markdown page went on printing
  `mycli tool [options]` and "every option `mycli` declares resolves here too". It does neither
  now: the usage line has no `[options]` (for the inherited ones; an own option would still count,
  though `initCommand()` refuses one), the page says "Everything after `mycli tool` is passed to it
  untouched", and where an ancestor declares options, "Every option `mycli` declares cannot be given after the
  command name" -- "cannot be given after" and not "only before", because the environment, a
  `default` and `input` still fill the destination (found by review); a required host option is
  still validated, which is why the page says something rather than nothing.

  **`inputSchemas()` is deliberately not changed, and the ticket was wrong to ask for it.** "After
  the name" is a fact about argv position, and a schema is keyed by destination and delivered by an
  MCP call as `main()`'s `input`, not as tokens. Measured: `main({ argv: ['tool'], input: { token: 'x' } })`
  reaches a passthrough command with `argv.token` set, and `input: {}` throws `Missing required
  options: --token` when the root declares `--token <t>`. Dropping the inherited options from the
  schema made it refuse the one argument that makes the call work, which breaks its own promise that
  whatever it accepts the parser accepts. `@ttylabs/mcp` therefore needed no change. Found by review.

  `SurfaceCommand.passthrough` is a boolean on every command, like `default` and `runnable`.
  **The snapshot writes `passthrough: true` only where it is true**, unlike those two: a key on
  every command would fail every committed snapshot of every app once, on upgrade, for a fact none
  of them has, while flipping the flag still adds or removes a key and fails `--check`. The
  toolchain's own `command-surface.json` has no passthrough command and did not change. A
  `default` passthrough command **is** told apart, by one sentence (SIG-1052): it was never named, so a
  bare `mycli ns --url u` does reach the host's option, and a page that said the host's options "cannot
  be given" there was false. The page keeps listing none, as help does, and adds "The options of the
  commands above it still apply when it runs without being named." -- from `defaultPassthroughNote()`
  in `@ttylabs/sigil/help`, the function help calls, so the words are one definition. The page
  prints it through `inEnglish()` for the reason the rest of the page is English: it is a file somebody
  commits, and the process's locale is not a thing it should vary by. Not a second options list, which
  would be the one thing the ticket's "smallest true page" refused; and said unconditionally, because the
  host always has `--help` to read there and the surface lists no built-in as an inherited option, so
  asking "are there any" would be a question help and the page answer differently. A named-only command is unchanged. Whether to print it is asked by each side on its own: see
  the limit in `packages/sigil/src/help/AGENTS.md`. Covered by
  `should say a default passthrough command's host options still apply when it is not named` in
  `reference.test.ts`, and for help by `helping` in `test/parser/passthrough.test.ts`; and by `should not say an inherited option resolves under a command that claims the rest
  of argv` and the snapshot test in `reference.test.ts`, `should keep an ancestor's options under a
  command that claims the rest of argv` in `reference-json-schema.test.ts`, and the surface test;
  sabotaged by dropping each half of the page rule and the snapshot key.

> Moved: _What the sabotage pass found, and the litter it left twice_, _What review round 1 found, and the two it was right about by the wrong reason_, _What review round 2 found, pointed at round 1's fixes and round 1's skipped list_, _What review round 3 found, pointed at round 2's fixes and round 2's skipped list_, _What review round 4 found, and the pattern across four of them_, _What CI found that four review rounds and five sabotage passes did not_, _What the PR review round found: the one string never cleaned_ — see [docs/history/a-markdown-command-reference-and-a-surface-snapshot.md](../../docs/history/a-markdown-command-reference-and-a-surface-snapshot.md).

#### The built-in commands are not in it, and the website names them (SIG-1392)

`completion`, `schema` and `help` are listed by `sigil --help` and are in no
page, snapshot or schema a reference writes. That is `commandSurface()`'s rule:
it initializes the schema rather than parsing it, so it holds what the app
declared and none of the parser's additions, `--help` and `--version` among them.
It stays. The surface is also what `mycli schema`, `sigil reference --json-schema`,
the MCP tools and the generated skill read, so adding them there would offer an
agent `completion` as a tool and fail every app's `--check` on an upgrade.
Adding them to the markdown alone would still fail that check over every app's
committed pages, for text no app wrote, and would need a second mode of the walk.
An app's own `completion`, `schema` or `help` is a declaration and is documented
like any other.

What the toolchain's own reference was missing is said by the website instead:
`website/src/lib/reference.ts` appends a "Built-in commands" table, with a link
to each one's documentation, to the index page's markdown -- so the page, its
`.md` copy and the corpora all carry it. It is written by hand, and
`website/test/reference.test.ts` holds its names to what `sigil --help` lists
less what the generator gave a page.

### What the build tells an app's update check to look at

`src/build/update-check.ts`, `updateCheck` in `sigil.json`, and the refusal in
`sigil package`. The runtime half, and why the worker could not reach a built
app at all, is under "What the update check can and cannot survive" in
[`packages/sigil/src/updates`](../sigil/src/updates/AGENTS.md); the
measurements are in
[docs/history/the-update-check-cannot-survive-a-build-a-bun-or-a-binary.md](../../docs/history/the-update-check-cannot-survive-a-build-a-bun-or-a-binary.md).

- **Two facts go across, and the second is the one that is not about the
  app.** **What** to check comes from `sigil.json`. **Whether there is a
  runtime to spawn** comes from which command is running: `sigil build`
  produces an app that still needs node or bun installed, and
  `sigil package` produces one that _is_ its runtime, where `process.execPath`
  is the app's own binary. The build knows which it is making, so the answer
  is baked rather than sniffed -- and the runtime keeps probes underneath it
  anyway, for a binary something else compiled, because getting that wrong is
  not a check that fails but an app that re-executes itself.

- **It reaches the runtime as a `define`, which is the one place this parts
  company with the version and the default locale.** Those are baked into the
  schema literal `generateBin()` writes, because that is what `main()` is
  handed. `check()` is a library function an app calls wherever it likes and
  has no schema in its hand, so `transform.define` is the mechanism --
  verified against rolldown 1.2.15 reaching a module inside `node_modules`,
  which is what it has to do, since the app imports `@ttylabs/sigil/updates`
  rather than containing it. Note that `define` is under `transform` in
  rolldown 1.2.15 and is not a top-level input option; passing it at the top
  level warns `Invalid key` and silently does nothing.

- **The checkers are built with the runtime's own builders.**
  `checkerFor()` calls `npmChecker()` and `githubChecker()` rather than
  writing object literals, so a URL the build bakes and a URL an app builds in
  its own source are the same URL. Same rule `readRoutes()` records for the
  two route walks, in a smaller place.

- **A field that does not belong to the declared kind is refused by name.**
  The schema types the values and `choices` narrows `type`; what a flat,
  dotted vocabulary cannot say is which fields go with which kind. A `repo`
  under `"type": "npm"` is almost always somebody who changed the kind and
  left the old field behind, and taking it silently bakes a check that looks
  at something the author stopped meaning. `type` is required for the same
  reason read backwards: the one thing a half-written declaration must not
  quietly become is the npm check, which is what an app gets for declaring
  nothing at all.

  `updateCheck.prefix` is the one name in the file not run through
  `readName()`, because `""` is a real answer there -- it is how a repository
  whose tags are already versions says so. It belongs to `custom` as well as
  `github` since SIG-555, where `""` is refused by `customChecker()` instead
  (the default there is no prefix, so an empty one says nothing a missing one
  does not) and the refusal names `updateCheck.prefix`. `headers` is deliberately
  **not** a key of the file: a value is often a credential and `sigil.json` is
  committed, so an endpoint that needs one is `customChecker({ headers })` in
  the app's own source. A `headers` written there anyway is an unknown key and
  is ignored like any other, which a test pins by asserting it never reaches
  the baked checker.

  What a **value** may be is not this reader's to say twice: `repo`, `registry`
  and a `custom` `url` and `path` are asked of the runtime's own builders in
  `checkerFor()` and refused there, so `check`, `build` and `package` agree. A
  refusal is re-worded to name the file's key -- `updateCheck.registry`, not
  `npmChecker()`'s `registryURL` -- by `asDeclared()`; the record is under "A
  `custom` check's `url`" in `packages/sigil/src/updates` (SIG-546, SIG-547).

- **`sigil package` refuses a binary whose check could never report
  anything, and it is deliberately not a pre-flight.** `assertCleanable()` is
  refused before a runtime is fetched because it needs only paths `inspect()`
  already has and a few stats of them -- it can be asked at any time, so it is
  asked first. This cannot: whether the
  check is in the app is a question about the **module graph**, and there is
  no graph until the bundle is built. So it is asked at the first moment there
  is an answer, which is still before `compileAll()` -- the download is a
  cache fill and the compile is the expensive, signing, binary-writing half.

  Guessing earlier was the alternative and is refused: a scan of the app's
  source for the specifier reports a mention in a comment as a use and misses
  one re-exported through a barrel, and a **false** refusal stops a build that
  is correct. This file already records what a warning that fires on correct
  code teaches people to do, and an error is the louder version of it.

- **It watches the specifier, not a resolved path.** `@ttylabs/sigil/updates`
  resolves to a different string in a monorepo, in an install and under a
  link, while the specifier is what an app writes -- and a re-export through a
  barrel still writes it somewhere in the graph. A `resolveId` hook that
  answers `null` and only records is the cheapest honest way to ask a question
  about a module graph.

  The **negative** is the assertion that matters and is tested as such: a
  detector that always answers yes refuses every packaged app. `buildable` is
  bundled beside the `updates` fixture for exactly that.

- **The error names the way out, because it cannot see the app that is
  already right.** A `checker` passed to `check()` in the app's own source
  beats whatever is baked in, and nothing in a module graph says which
  argument a call was given. So `"updateCheck": { "type": "none" }` is both
  "this app checks nothing" and "I have handled it in code", and the message
  says so rather than leaving the author to find out that the only way past a
  refusal is to declare something they do not want.

- **One fixture, several `sigil.json` declarations.** `test/fixtures/updates`
  is copied into `test/fixtures/.variants/<name>` with a config written beside
  it, rather than a fixture per declaration -- and inside the repository
  rather than in a temp directory, because the app imports `@ttylabs/sigil` by
  name and node resolves that by walking up from the file. A re-export was
  tried first and could not work: the build **reads** an app's entry rather than
  importing it, so `export { default } from '../../updates/src/index.js'` had
  no object literal for `outermostDeclaring()` to find and the build refused
  it with `no "commands" found in this module`. It is read now, since the schema
  is followed to the file that writes it (SIG-566, below), and the copy is kept
  because the fixture's own `package.json` and `src/` are what a variant varies.

- **Every one of those tests is offline, and the first version of one was
  not.** The app is pointed at a port nothing is listening on, so the failure
  says which half ran: `ECONNREFUSED` comes from the worker and proves it was
  found, where `ENOENT` is the defect. The baked-checker test names a
  **second** port for the same reason -- it proves which address the check
  reached for, and the declaration beating the app's own `registryURL`, with
  nothing leaving the machine. It first named a real GitHub repository and
  went to the network to find out it did not exist, which is a test that
  fails on a plane.

- **A schema can switch the check on without importing it, so the refusal reads
  the schema as well as the graph.** `updateCheck: true` never writes
  `@ttylabs/sigil/updates`, so the bundler's watch on that specifier cannot see
  it, and a binary that asked and declared nothing is exactly the failure
  `assertUpdateCheckDeclared()` exists for. `schemaWantsUpdateCheck()` reads the
  entry's schema literal -- read rather than run, for the reason every pass here
  reads -- and `sigil package` refuses on either signal, naming which one in the
  message.

  It errs towards **not** refusing, because a false refusal stops a correct build
  and a missed one costs a notice that never appears. A key it cannot read
  (computed, an accessor, a method), a value that is literally `false`, and a
  value that names its own checker all read as nothing to say: that last one
  beats whatever `sigil.json` declares, so the app has already said where to
  look. A schema the entry imports is read where it is written, by the
  same function the command tree is (SIG-566, below).

  **Naming a checker has three spellings, and the bare one is the reason the
  import half of the refusal had to learn about the schema.** `{ checker }`,
  a literal with a `type` and a `url`, and a call to `githubChecker()` or
  `npmChecker()` given as the whole value. The call is matched as a **binding**
  of `@ttylabs/sigil/updates` rather than as a spelling, and it is asked
  _before_ `objectLiteral()`, which looks through a call with one object
  argument: asked the other way round, `githubChecker({ repo })` reads as the
  options `{ repo }` and a correct build is refused. Any other call that is
  not a one-argument pass-through of such a literal, or a checker held in a
  variable, reads as asking without saying where -- the
  refusal's message says how to declare it, and a false refusal there is a
  `sigil.json` entry rather than a lost build.

  The import half had to change with it. Writing the builder is what puts
  `@ttylabs/sigil/updates` in the graph, so an app that named its checker in the
  schema was refused for the import that named it -- and a refusal that fires on
  the way of saying it is the false refusal this entry exists to avoid.
  `sigil package` therefore lets `readSchemaUpdateCheck() === 'names'` satisfy
  the import signal too. What stays refused is the app that imports a builder and
  never gives it to `updateCheck`, which is pinned.

  **A checker named through a call is warned about rather than refused, and the
  warning is narrower than the refusal would be (SIG-593).** `wrap({ checker })`
  and `wrap?.({ checker })` read as `'names'` and so lifted the import signal,
  though the call may hand back something else or, with a nullish `wrap`,
  nothing. An app that then calls `check()` itself with no checker ships a binary
  whose check does nothing -- reproduced with `sigil package --runtime bun`: it
  succeeded, said nothing, and the binary printed `{"current":"1.0.0"}` with no
  `latest`. `readSchemaUpdateCheck()` now answers `'wrapped'` for a literal that
  only a call hands over (`options !== expression`, so a builder call or a
  literal written out stays `'names'`), and `wrappedCheckWarning()` is what
  `sigil package` writes when the schema is `'wrapped'` and `sigil.json` declares
  no `updateCheck` -- about the wrapper in every case, and about `check()` too
  when the app imports it (SIG-666, SIG-676, below). Declaring one is the
  fix and the silence: it bakes the checker the hand-called `check()` reads.

  Warning was chosen over keeping the import signal, which would refuse, because
  the shape the signal was lifted for -- importing the builder to write
  `updateCheck: wrap({ checker: githubChecker(...) })` -- is correct far more
  often than it is empty, and this file's rule is that a false refusal stops a
  correct build where a missed one costs a notice that never appears. A note on
  stderr costs a correct app one line and a `sigil.json` entry. It is `package`
  only: `sigil build` leaves a runtime to fall back on, and `check()`'s own
  default there is npm. The warning cannot say whether `check()` is called, only
  whether it is imported, which is the limit. It goes through `writeNote()`, so `--quiet` silences it: a
  release script that asked for no prose gets the hollow check with no word,
  which is the ticket's own symptom in the one place binaries are made. Left,
  because routing one note around `--quiet` is a decision about `--quiet` and not
  about this.

  **A confirmed `'names'` has the same hole, and the build now says so when the
  app reaches `check()` itself (SIG-609).** `updateCheck: githubChecker({ repo })`
  plus a hand-called `check()` with no checker packaged without a word and answered
  `{"current": ...}` just the same, because the schema's checker is for the
  automatic check and `check()` reads only its own `checker` option or the baked
  one. The import signal could not tell the two apart: the bundler's watch sees the
  specifier and not what was imported from it. `bundleApp()` now also answers
  `importsCheck`, asked in the same `resolveId` hook of the importing module itself
  by `importsCheckFunction()`: a named or namespace import of `check` (through
  `importBindings()`, so an alias counts and a type-only import does not), and a
  re-export of `check`, of everything or of the namespace -- so a barrel is read,
  as it is for the specifier. `handCalledCheckWarning()` is what `sigil package`
  writes when `importsCheck` and the schema is `'names'` and `sigil.json` declares
  no `updateCheck`; declaring one is the fix and the silence.

  **It is a warning and does not bake the schema's checker, and both halves of that
  are deliberate.** Baking would mean reading `githubChecker({ repo })` back out of
  the source and evaluating it: a literal is easy and a name, a call or a template
  is not, so it would work for the demo and silently not for the app one
  refactor away -- and `sigil.json` already bakes, by the same builders, what the
  author declares. A refusal is out for the reason the whole entry gives: an app
  that passes its own `checker` to `check()` is correct and the build cannot see the
  argument, so it costs that app one note and a `sigil.json` entry (`"none"` says it
  has handled it). What keeps the note off the documented path is that it needs
  `check` itself: `updateCheck: githubChecker(...)` imports a builder and nothing
  else, and `should not see an app that imports only a builder, which is the documented path`
  is the negative that matters, since a detector that always answers yes warns every app that names its
  checker. What it misses is silent and safe: a dynamic `import()` and a `require()`
  have no name to read, and a module that does not parse is not one this can say
  anything about. It reads the import and **not** through `importBindings()`: that
  drops a name the module binds again anywhere, and `check` is generic enough that
  `.filter((check) => ...)` beside the import would have turned the warning off. A namespace import counts
  without asking which member is used. `--quiet` silences both, which is `writeNote()`'s rule.

  **`'wrapped'` is asked of `importsCheck` for what it says about `check()`, and
  of nothing for what it says about the wrapper (SIG-666, SIG-676).** SIG-609 left
  the SIG-593 warning on the specifier, and the specifier is what
  `updateCheck: wrap({ checker: githubChecker(...) })` puts in the graph by itself:
  a wrapped schema that imports only the builder never calls `check()` by hand and
  was warned about a hollow `check()` it does not have. SIG-666 narrowed the
  warning to `importsCheck`, and that left one case silent: a wrap that returns
  something truthy without the checker, in an app that imports no `check`, is the
  `'asks'` shape at run time -- `beginUpdateCheck()` finds no checker and the
  **automatic** check does nothing -- and the old specifier note had been the only
  thing that said so, in words about `check()`. SIG-666 recorded that as known and
  accepted; SIG-676 reversed it, because the build can say it at the price of one
  line.

  `wrappedCheckWarning()` is therefore asked of every wrapped schema that declares
  nothing in `sigil.json`, whatever the app imports, and its words follow what the
  app reaches: always that the call's result is not visible and that the automatic
  check does nothing if it hands back no checker, and a second sentence about
  `check()` only when `importsCheck`. A reader who never wrote a `check()` is not
  told about one, which was the defect SIG-666 fixed and is pinned (`should warn
  about the wrapper, and not about check()`). The cost is the one SIG-666 set out
  to remove, in a different form: a wrapper that **does** pass the checker through,
  in an app that imports only the builder, is warned too, because the build cannot
  tell it from one that drops it. That is one note and a `sigil.json` entry, where
  the silent case was an app that shipped with no update notice and no word.

  **It is a warning and not the `'asks'` refusal, which is the reason `'wrapped'`
  exists.** Treating `'wrapped'` plus an empty `sigil.json` as `'asks'` would refuse
  every app whose wrapper hands the checker back, which is the correct and usual
  one -- the false refusal this entry's rule exists to avoid. `'asks'` is a schema
  with no checker anywhere in it, and a refusal can say so because it is true; a
  wrapped one is an unknown, and the most this can honestly do is say it is one.
  Still not baked: a schema checker written as a plain literal is left alone, for
  the reason above, so a wrapped app is told to declare `updateCheck` in
  `sigil.json` rather than having the build read the checker out of the call.

  **The decision is `updateCheckVerdict()`, which takes the bundle result itself.**
  `sigil package` used to pick `result.importsCheck` or `result.usesUpdateCheck`
  inline, and the only test that could see it pick wrongly was a packaged binary,
  which needs bun -- so a revert to the specifier would have passed everywhere bun
  is not installed. One function now answers both halves, whether to demand a
  declaration and which notes to write, from the bundle's two flags and the schema,
  and `what sigil package decides about the update check` asks it with every
  combination and no runtime. Measured by sabotage as of SIG-676: swapping both warnings
  onto `usesUpdateCheck` failed two cases, one each, and narrowing the wrapper
  warning back to `importsCheck` failed three, two of them in that block. What it does not pin is `package.ts` calling it at all, which the
  bun-gated cases still cover: `should warn about the wrapper, and not about
  check(), for a wrapped schema that imports only a builder` packages one.

- **A checker the schema writes out is asked of `checkedChecker()` at build time,
  so the author is told where they are already looking (SIG-564).**
  `checkSchemaUpdateCheck()` in `src/build/update-check.ts` is a diagnostic pass
  in `inspect()`, so `sigil check`, `build` and `package` all report it, as an
  **error**: the app would never show an update notice, which is the same verdict
  `sigil.json`'s `custom` check already gets from `customChecker()`. The rules are
  `@ttylabs/sigil/updates`'s own `checkedChecker()` -- exported for this -- called
  on a value read off the source, and its message is the refusal's, so there is
  no second copy to drift. Where the runtime says it is under "A refusal for a
  schema's `updateCheck`" in `packages/sigil/src/updates/AGENTS.md`.

  What it reads is the two spellings `updateCheckOptions()` tells apart, as
  object **literals**: `updateCheck: { checker: { ... } }` and the bare
  `updateCheck: { type, url, path }`. A field is judged only where the source
  writes it down: a `url` string, a `path` that is a list or a string, `headers`
  as an object whose values are strings or whose type is written as one a header
  may not have. A name, a call, a template with a substitution, and a spread or
  computed key that may carry the field are read as **valid**, which is this
  file's own rule for the schema -- a false refusal stops a correct build and a
  missed one is what there was before. A call to a builder is not read at all:
  it refuses where it is called, which is the app failing to start. So a checker
  held in a variable, built by a function, or whose `url` comes from the
  environment is still silent at run time, and `DEBUG=sigil:updates` is how it
  is found. A bare literal is read as a checker by
  `isWrittenChecker()`, which is the runtime's `isChecker()` asked of the
  source: a `type` and a `url` that are strings and a `path` that is a list, a
  name read as the type it needs and a field written as another type making it
  **options** -- so `{ type, url, path: 'version' }` refuses nothing, because the
  runtime does not read it as a checker either (round 1 found the first draft
  refusing it with a message about a notice that would have shown, by npm).

  Two limits are the price of reading rather than running, and neither is new.
  A schema the entry imports is read where it is written (SIG-566, below) and one
  reached any other way is not seen, and the schema object is
  found the way `readSchemaUpdateCheck()` finds it (its `updateCheck` key is then
  read last-wins, which that function's is not): the outermost object literal holding an
  `updateCheck` key. A fixture object in the entry that happens to carry one is
  judged too, and as an error, with no way to silence it short of renaming the key
  -- the heuristic was chosen for a pass that errs towards silence and this one
  does not, which is why the refusal is a literal's `url`, `path` and `headers` and
  nothing wider.

- **The manifest's package name goes across whether or not anything was
  declared.** `bakedUpdateCheck()` used to write only `{ compiled }` for an app
  that declared nothing. An automatic check has the program's name in hand and
  not the package's, and the two differ for any scoped package -- `@ttylabs/cli`
  publishes `sigil` -- so the name is baked unconditionally and the runtime
  prefers it to `schema.name`.

- **A build's `--out` is relative to the app, not to the working directory.**
  Found by the pty check for this, and worth writing down because it looks like a
  bug and is the documented rule: `sigil build ./app --out ./built` writes under
  `./app/built`, and a relative path that happens to exist from where you stand
  builds somewhere you were not looking. The tests use absolute paths, which is
  why nothing noticed.

### A stub a test runs is written by a child process

SIG-482. `writeExecutable()` is in `packages/sigil/test/executable.ts` -- it moved
there from this package's `test/` in SIG-1046, so that `@ttylabs/sigil`'s own tests
can use it and there is one definition; this package imports it by relative path,
as it does `bun-pty.ts`, and names it in `turbo.json`'s `build.inputs` -- and every
executable a test in this package writes for something to run -- a fake `bun`, a fake
`node`, a package manager on a stub `PATH` -- is written with it. Seen once as
`spawnSync /tmp/sigil-target-.../bun-1fe089fb... ETXTBSY` from
`runtimes-target.test.ts`, on one of nine CI jobs.

- **The cause is a fork in another thread, not the test that wrote the stub.**
  This package runs its tests in vitest's `threads` pool, so every test file
  is a thread of one process, and `fork()` copies every descriptor the process
  holds -- including the one another thread has open inside `writeFileSync()`.
  The copy is close-on-exec, so it goes away when that child calls `execve()`.
  Until then the stub has a writer, and Linux refuses to execute a file that
  has one. A stub written and spawned at once can land in that window. macOS
  and Windows do not refuse, which is why only the Linux jobs ever saw it.
- **Renaming a temporary file into place does not help, though it is the usual
  advice.** The inherited descriptor holds the inode, and a rename keeps the
  inode. Nor can the forks be coordinated: they are in code under test and in
  other test files. Retrying on `ETXTBSY` would have to go where the exec is,
  which is `bunVersion()` and `compileWithBun()` -- shipped code, retrying for
  the sake of a test runner. So the bytes go through `/bin/sh -c 'cat > "$1"'`
  and the mode is set with `chmod`, which opens nothing. This process never
  holds a writer, and the child that did has exited before the call returns.
  Every POSIX platform takes that path, so a local run on a Mac exercises what
  CI's Linux jobs run. Windows writes in place.
- **The shipped code does not have the race.** A runtime download is unpacked
  by `tar`, a child, then renamed and `chmod`-ed; `bun build --compile` and
  `node --build-sea` write the binary in their own processes. `sigil build`
  writes the bin in-process, through rolldown and `escapeChunks()`, but
  nothing in the toolchain executes it, and the tests run it through `node`,
  which reads it rather than executing it. The toolchain is one thread, too,
  and libuv's spawn returns only once its child has exec'd, so no fork of its
  own is ever in flight while it executes something.
- **Only a file something runs needs it.** `which.test.ts` and
  `editor.test.ts` in `@ttylabs/sigil` write executables that are only
  looked up and never run, and the fake editor runs through `node`. That is why
  the helper is a test's and not a published one: nothing outside the tests
  needs it. (It was this package's until SIG-1046, when `@ttylabs/sigil`'s installer
  tests needed it and had a copy.)
- **There is no regression test of the race itself, because it cannot be
  provoked on demand.** A temporary probe on CI's three Linux jobs wrote 32 MB
  stubs, a size that holds the write open long enough to be hit, and spawned
  each at once while three other threads forked as fast as they could. Written
  in place, 9 of 216 failed with `ETXTBSY`; written to a temporary name and
  renamed in, 7 of 222; written with `writeExecutable()`, 0 of 147. The hits
  were uneven -- 14 of the 16 came from one job -- which is the reason it is not
  a test. Stubs of 4 MB or less, which covers every size the tests write, never
  failed in 778 tries written either way. The probe also held a descriptor open
  across a rename and spawned the new name, which was `ETXTBSY` on all three
  jobs and ran once the descriptor was closed. `executable.test.ts` pins what
  can be pinned: the bytes, the mode, a replaced file, and the error.
- **What stops the next stub being written in place is a scan, as
  `copy-fixture.test.ts` scans for `cpSync`.** `writing an executable` in
  `executable.test.ts` reads every test file in every package, the examples and
  the website's tests, and fails on an octal `mode:` or `chmod` with an execute
  bit anywhere but through the helper. The exceptions -- directories, a mocked
  `mkdirSync`, and files that are looked up or access-checked and never run --
  are named with a count, so a new mode in one of those files is a decision
  somebody makes. Two limits are written down beside it rather than closed: a
  mode in a variable, or set some other way such as a shell `chmod +x`, is out
  of its reach, and so is a second call to a helper whose one mode is already
  counted -- `which.test.ts`'s `exe()` and `editor.test.ts`'s `bin()`.
- **A copy of an executable is the same race, and it has its own helper (SIG-1089).**
  `copyFileSync()` opens the target for writing in this process exactly as
  `writeFileSync()` does, so `node` copied under a package manager's name and run
  at once failed with `spawn ETXTBSY` on node 24 ubuntu, twice, on dependabot PRs
  that touched nothing in `packages/sigil`. SIG-1078 had fixed it inline for the real
  bun copy by running `cp` in a child, and the native-manager copy was written
  afterwards without it. `copyExecutable(from, to, mode)` in the same file is that
  rule once: `cp` in a child on POSIX (`cp` rather than `cat`, since what is copied
  may be a hundred-megabyte runtime that `cp` clones), `chmod` afterwards for an exact
  mode, and an in-place copy on Windows. Both sites in `dependencies.test.ts` use it.
  What it is tested through is the cause rather than the symptom, since only Linux
  refuses the exec: `executable.test.ts` wraps `node:fs` to note every path this
  process opened for writing, shows the wrapper sees a plain `writeFileSync()`, and
  asserts the copy was never among them. **The scan above does not see a copy**, which
  has no mode literal. The tests that copy a file in process and never run it were
  swept by hand and left alone: `compile-embed.test.ts` (bun is only read by
  `bun build`), `runtimes-target.test.ts` (a text file read back as bytes),
  `config-write.test.ts`, `diff-lines-patch.test.ts`, `update-check.test.ts` and
  `installed-sigil.ts` (data and sources). A new copy of something that will be
  executed is a decision somebody makes, and `copyExecutable()` is the answer.
- **A write `sh` refused is reported as the path it refused, even when the
  write also hit `EPIPE` (SIG-531).** A `sh` that cannot open the file exits
  without reading its stdin, so a stub still being written fails to go in with
  `EPIPE`, and `spawnSync()` reports that as `error` beside the `status` and
  `stderr` that say why. The helper threw `error` first, so whether a test heard
  `Could not write <path>` or `spawnSync /bin/sh EPIPE` depended on how far the
  write got before `sh` exited -- a race CI's Linux jobs lost often enough to
  fail `main`'s own run in two jobs and one PR's job twice in a row. macOS and
  Windows did not lose it then. An `EPIPE` beside a non-zero exit is now passed
  over in favor of the exit; any other `error` is still thrown, which is what
  later rethrew `ENOTCONN` (SIG-1201, below). Measured before fixing: `status`
  is 1 and `stderr` names the file whether or not `EPIPE` is set, and a 4 MiB
  stub met `EPIPE` on every run of that measurement, where 10 B and 64 KiB never
  did. So the second test writes 4 MiB, which pins the race rather than leaving
  it to timing. Which errno comes back is the next entry.
- **`ENOTCONN` is the same refusal as `EPIPE` (SIG-1201).** The child's stdio is
  a socket pair: libuv's `uv__process_init_stdio()` answers `UV_CREATE_PIPE`
  with `uv_socketpair(SOCK_STREAM)`, on every Unix. Read from `src/unix/process.c`
  at libuv 1.51.0 and 1.52.1. Node 22.23.5 reports 1.51.0, and Node 24.18.0 and
  26.14.0 report 1.52.1, each from a running binary. 22.19.0, the oldest
  `engines` allows, is the same 1.51.0, read from
  `deps/uv/include/uv/version.h` at the tag and not reported by a running
  binary. A write to that socket after its peer has gone came back `ENOTCONN`
  on a macOS runner. Node's `spawnSync` ignores `ENOTCONN` only from
  `shutdown()` -- the comment in `src/spawn_sync.cc` names OS X, and the same
  four versions were read -- and reports it from a write, so the helper rethrew
  `spawnSync /bin/sh ENOTCONN` and the test that wants the file's name failed.
  Run 49151749789, attempt 1, the node 24 macOS job. An `ENOTCONN` beside a
  non-zero exit is passed over the way an `EPIPE` is. Any other code is still
  thrown, and so is `ENOTCONN` when `sh` exited zero. It could not be had on
  demand here (darwin 27.2, Node 22.23.5, 24.18.0 and 26.14.0, 200 writes of
  4 MiB and writes whose peer closed after a short sleep, all `EPIPE` with
  status 1 and `stderr` naming the file), so the test that pins the errno
  hands `spawnSync` that result.

### A tarball's markdown links only to what the tarball holds (SIG-1111)

- **A link that leaves its package is the repository's own address on `main`,
  and a link that stays is relative.** The shipped markdown is each package's
  `README.md` and everything else `pnpm pack` lists, `packages/sigil/docs/` and the
  skills among it. `docs/full-screen-apps.md` linked `../src/components/panel.ts`
  and a dozen more, `../../../examples/hello` and the rest of `examples/`, and
  `getting-started.md` linked the toolchain as `../../cli/README.md`. Every one
  resolves in a checkout and in no install: `src/` is not in `files`, a sibling
  package is another tarball, and `examples/` and `demos/` are published nowhere. npm
  rewrites a README's relative links and nothing rewrites `docs/`, which is what an
  agent reads out of `node_modules` -- a link that goes nowhere there is a
  misleading one. Resolving every relative link in every packed `.md` found 39
  distinct file-and-target pairs in five packages (`@ttylabs/sigil` 33, `@ttylabs/cli` 2,
  `@ttylabs/screenshot` 2, `@ttylabs/config-yaml` 1, `@ttylabs/pty` 1), and 50 uses
  of them. They are
  `https://github.com/cb1kenobi/sigil/blob/main/<path>` for a file and
  `.../tree/main/<path>` for a directory, with a fragment kept. Only the **target**
  of each link was edited, never the prose around it, and what is not shipped --
  `AGENTS.md`, `docs/history/` -- is untouched.
- **`main`, not a release tag, and that is the known limit.** A link pinned to the
  installed version would need the version at pack time and there is no tag scheme
  to name one by, so a shipped link describes the file as it is on the default
  branch and not as it was in the release being read. It is the same reasoning that
  keeps the skills off the website, which describes whichever version it is on, and
  it is the smaller of the two evils: the alternative is a link that resolves
  nowhere. Pinning is the follow-up, and the `https://github.com/cb1kenobi/sigil/`
  prefix is one string to find.
- **Three things read these links, and each answers a different question.**
  `packages/cli/test/shipped-links.test.ts` asks `pnpm pack --dry-run --json` for
  each published package, in the manner of `what every package publishes`, and fails
  a relative link that does not land in the file list -- a directory lands if
  anything is under it, and a fragment is not read, because the other test reads
  those. `packages/sigil/test/markdown-links.test.ts` follows the repository's own
  address back into the tree: the file or directory has to exist, in the form GitHub
  serves it (`blob` for a file, `tree` for a directory, which is otherwise a
  redirect), and a fragment has to be a heading. Any other `https:` link is still
  skipped, as it always was. And the website's `guideLink()` reads the address as
  the path it names and answers as it did for the relative spelling, so
  `../src/components/panel.ts` and its absolute form both reach `/docs/components/panel`
  there: without that the move would have taken the component pages away from the
  site's guides, which is what its tests caught.
- **One reader of a link, shared.** `markdown-reader.ts` in `packages/sigil/test/`
  is what `markdown-links.test.ts` already held, moved so that both tests agree on
  what a link is -- outside a fence, a code span and a comment, inline or a
  reference definition. It imports nothing and is a build and type-check input of
  this package in `turbo.json`, like `executable.ts`. `pack-list.ts` beside the new
  test is `packList()`, and it is the one definition: it was first **copied** out of
  `cli.test.ts`, since another change held that file, and SIG-1122 deleted the copy there
  in favor of the import. The file has to be its own, because `cli.test.ts` runs its
  suites on import. `markdown-reader.ts` is a build input beside the other files outside the package
  that the build's `tsc` compiles, and `cli.test.ts` finds all of them by asking the
  compiler (`tsc --listFilesOnly`, one reader shared with the type-check guard,
  SIG-1146) rather than by a hand-kept table or the import specifiers: the specifier
  reader skipped `.mjs`, so `../sigil/scripts/terminal-probe.d.mts` -- the declaration a
  `.mjs` import brings in -- was guarded only by the table. What the table still names
  is what `tsc` does not list: `package.json`, `sigil.json` and `tsconfig.json`.

### The runtime-cache tests share one fixture

SIG-1186. `archive()`, `origin()`, `land()`, `failing()` and the `readFileSync` seam were copied
from `runtimes-integrity.test.ts` into the files around it, on purpose, so the branches that wrote
them would not edit one module. A path or a digest spelled in one copy was already a second
spelling.

- **The helpers live in `test/runtimes-fixture.ts`, and every `runtimes-*.test.ts` that uses one
  imports it.** `runtimes-cache.test.ts` does not. It caches a version listing and fetches no
  archive, and the `9.9.9` in that listing sits beside a literal `major: 9`, so it is not
  `VERSION`. `vi.mock` stays in the test file. It is hoisted over the imports and module-wide,
  and each file wraps a different set of `node:fs` calls -- a read, a rename, a removal -- so
  one mock would be a mock of the union, firing hooks a file never set. What is shared is `hookedRead()`, which a
  file's own mock calls when a read returns, and `afterRead.current`, which the test sets. The
  factory calls `hookedRead` from the wrapper rather than while the factory runs: the factory runs
  as the fixture is imported, because the fixture imports `node:fs`, and the test file's import
  binding is not initialized yet. An imported `let` cannot be assigned, which is why the hook is
  a property.
- **One origin serves one runtime or two.** `digest` is what `SHASUMS256.txt` lists and, when
  `integrity` is omitted, what the npm document publishes. `integrity` is set only by a stub that
  serves Node and a Bun package at once, because those are a sha256 and a sha512 of different
  bytes, and `other` is the Bun archive a URL that is not on nodejs.org serves. Omitting both is
  the single-runtime stub the integrity tests were written against.
- **`archive('bun')` names the executable the way the cache does, and a test that names the file
  itself uses `packageBin()`.** A Windows archive of `bun` holds `bun.exe`.
  `runtimes-target.test.ts` passes `bun` or `bun.exe` itself, and the sweep's Bun package is
  `package/bin/bun` on every platform, which is a different file from `archive('bun')` on Windows.
- **The executable name is read once, when the fixture loads.** `runtimeName()` used to be a
  `const` at the top of `runtimes-integrity.test.ts`, so a test that spoofs `process.platform`
  for one rename (the busy rename) still asserted the name the archive was built with. Reading
  `process.platform` on every call made that assertion look for `node.exe` on a machine that is
  not Windows, and the retry counted no renames.

Pinned by `should keep the runtime archive, the origin and the read seam in one module` and
`should refuse a local declaration of every fixture export, including a var` in
`test/runtimes-fixture.test.ts`. The declaration pattern and the use pattern are built from the
names that module exports, so a helper added there cannot be left off one of them. A local helper
is refused whether it is a `function`, a `const`, a `let` or a `var`: every exported helper, and
a local `VERSION` or `LINUX` as well. A use of those two does not demand the import. The version
listing spells `'9.9.9'` and never names them. A read seam written `afterRead?.()` is refused
with it. A file that names none of the helpers is not required to import the fixture, and a
digest field (`sha256:`) is not a name.

#### The suite never reaches the developer's runtime cache (SIG-1298)

`package-prompt-tty.test.ts` spawns `sigil package` with `{ ...process.env }` and answers the runtime
prompt with Enter, so it builds a real Bun binary. The child reads the cache from `@ttylabs/sigil/paths`:
`XDG_CACHE_HOME`, or on a machine that does not set it the platform's own directory -- `~/Library/Caches`
on macOS. So a local `pnpm test` used the developer's real runtime cache: during the 2026-12-18 batch it
moved the mtime of `.sigil-used` in a cached Bun, which is the last-use marker the dormant-entry sweep
reads, and a Bun the machine did not have would have been fetched into it. CI never saw it, because a
runner has no cache worth protecting. The rule that no test, probe or reviewer writes there was already
written down; this was the suite breaking it.

- **Every test file gets a cache of its own, set in `test/setup.ts` before the file loads.**
  `process.env.XDG_CACHE_HOME` is a fresh path under `os.tmpdir()`, unconditionally -- a developer who has
  the variable set has it pointing at the real cache -- and `setup.ts` removes it in its own `afterAll`.
  It is a path and not a `tempDir()`: that makes the directory at once, and vitest runs no hook of a file
  whose tests are all skipped, so each of the files skipped where Bun is missing left an empty
  `sigil-xdg-cache-*` behind, which `pnpm test:leaks` reported and CI failed on. Whatever writes there
  makes it, and a file that runs nothing never does.
  It is the setup file and not each spawn because the spawns are the thing that was forgotten: nearly
  every test here passes `...process.env` to its child, and fixing call sites one by one would leave the
  next one to be written without it. A test that wants a cache of its own still stubs the variable
  (`package-command.test.ts`, `package-addon.test.ts`), and `vi.unstubAllEnvs()` hands back this one,
  not the developer's.
- **A spawn that could resolve a runtime is refused at the spawn (SIG-1301).** `setup.ts` wraps
  `node:child_process` with `guardSpawns()` (`test/cache-guard.ts`): `spawn`, `spawnSync`, `execFile`,
  `execFileSync` and `fork` ask `unsafeCache()` about the environment the child is **given** -- `options.env`,
  or this process's own when there is none, which is what a child inherits -- and throw before it exists,
  naming `XDG_CACHE_HOME`. SIG-1298's guard checked the test's environment once per test, which left two
  gaps open: a child whose environment was built from nothing (`env: { PATH }`), and a test that stubs the
  variable somewhere real, spawns, and puts it back, which no check made between tests can see. Both
  are one gap -- the wrong moment, on the wrong environment -- and the spawn is the place that sees both.
  What is checked is a call whose program is `process.execPath`, or is named `node` or `bun` (with an
  `.exe`, `.cmd` or `.bat`), and every `fork`, because those are what run the toolchain's `package` and
  `build`, the only things that read `<cache>/sigil/runtimes`. A built app has its runtime inside it,
  and `git`, `tar`, `sh`, `codesign` and `npm` do not know what a runtime is, so refusing them would be
  noise that gets the check switched off. Read from what the tests and `src/` spawn today: node by
  `process.execPath` nearly everywhere and `bun` by name in a few, and the rest are neither. Not
  checked: a call with `shell` set, whose program is a line of shell and not a file, and `exec` and
  `execSync`, which always go through one -- `pnpm exec sigil package` is a hole nothing here spawns, and so is a launcher in front of node
  (`env`, `npx`, `bunx`, `npm run`) or a `sigil` bin spawned by its path, which are not named `node` or
  `bun`. Those are decided in SIG-1303, in the entry below. The
  promisified `execFile` rejects rather than throwing, as the real one does.
  The first time the check ran it refused one thing in the whole suite: `demos.test.ts` runs a pinned
  demo in an environment built from nothing, and a demo has no use for a cache, so that call passes
  `XDG_CACHE_HOME` on top of `pinnedEnvironment()`. It is the call site and not the function's `KEPT` list,
  because the website's capture scripts use that function outside any setup file and would be handed a
  developer's real cache variable.
  It is `vi.mock('node:child_process')` in the setup file and not a spawn helper, because a mock in a
  setup file reaches every test file **and** the toolchain's `src/` that a test imports (measured: both
  saw the wrapper), so no call site opts in and the sixty files that spawn are not edited. What it does
  not reach is code vite does not process: `dist/` and `node_modules` import the real module, so a
  spawn made by `@ttylabs/sigil/testing`'s helpers is not seen, and neither is a module taken with
  `createRequire()` or `process.getBuiltinModule()`. Those start the app under test, which
  resolves no runtime. `execFile` is wrapped on its `util.promisify.custom` too, since that is a function
  of its own that calls the original and would be a way past. The wrapper hands back the same module as
  `default`, so a default import is guarded.
- **What the spawn check does not look at stays uncovered, each shape for its own reason (SIG-1303).**
  No test spawns node or Bun through any of them, so none was written for a case that exists, and a rule
  that has to guess what a call runs would refuse something it should not and be switched off.
  - `exec`, `execSync` and a call with `shell` set take a line of shell, and the line is the only
    thing to read. Scanning it for the word `node`, `bun` or `sigil` is a guess: `--runtime node`
    and a path with `node` in it match, `$NODE`, a script, an alias and a quoted `pnpm exec` do not.
    The suite's two shell-form spawns, both Windows-only, are `pnpm pack` (`pack-list.ts`) and the
    package manager's `dev` script in `new-tui.test.ts`, which a scan would have to read to decide.
    `guardSpawns()`'s test "should leave alone a call that goes through a shell" pins that a shell
    line is left alone, so adding the scan is a decision that test has to be changed for.
  - A launcher (`env`, `npx`, `bunx`, `pnpm exec`, `npm run`) is a program that is not `node`, and
    which program it starts is an argument of its own that has no fixed position -- `env` takes
    assignments first, `pnpm` takes flags first. `pnpm` and `npm` are also spawned for installs and
    packs all over the suite and resolve no runtime, so refusing the launcher is exactly the noise the
    check was written not to make.
  - A `sigil` bin by its path is a node script, and a compiled app is a binary with a runtime inside
    it: a name check cannot tell the toolchain's bin from a built app that is called `sigil`, which
    `sigil package` of a test app may well produce.
  - A module taken with `createRequire()` or `process.getBuiltinModule()` is not one `vi.mock` is
    asked about, so no wrapper could see it. A lint rule against those two on `node:child_process`
    would be the way, and nothing in `test/` writes either today.
  - The variable's **name** is read in any case on Windows and exactly everywhere else: a Windows
    environment's names are case-insensitive, so a child given `{ xdg_cache_home }` sees the variable,
    and refusing it was a false refusal with the wrong message. Everywhere else `xdg_cache_home` is a
    variable nothing reads, so accepting it would pass a child that resolves the real cache, and that is
    why the rule is not "always". An environment that spells it twice gets node's own answer, which is
    the first name in sorted order that matches ignoring case. `unsafeCache()` takes the platform as a
    third parameter, read per call, so a test says `'win32'` without replacing `process.platform`;
    `cache-isolation.test.ts` pins both halves and the double spelling, and each was sabotaged (always
    exact, never exact, and the first name in insertion order).
- **`beforeEach` in `setup.ts` is kept, for what a spawn cannot see.** It asks `unsafeCache()` about
  `process.env` and throws when `XDG_CACHE_HOME` is unset, relative or outside `os.tmpdir()`. Code in this
  process that reads the variable itself -- an in-process `sigil package` -- never spawns, so the spawn check
  does not apply to it, and a test that left the variable somewhere real is still caught before the next one
  runs. That is a narrower job than it had: it is no longer what stops a child, and the last test of a
  file is still not covered by it. The temporary directory is read once, as `TEMP`, when
  `cache-guard.ts` loads, because `package-addon.test.ts` points `TMPDIR` at a directory of its own for a
  while. Both are lexical: a `realpath` of the temporary directory is reported as outside it.
  `cache-isolation.test.ts` pins the two things the ticket names against the real module -- an
  environment of `{ PATH }` and a cache stubbed somewhere real and put back are each refused, and the
  child never ran, proved by a marker file it would have written -- and `guardSpawns()` itself over a
  `child_process` that records calls: where the options sit in each signature, `promisify`, `fork`, the
  names, `shell` and `default`. Sabotaged by taking `guardSpawns()` out of the mock (the three tests
  against the real module fail), by reading `process.env` instead of `options.env` (five fail) and by
  dropping the `promisify.custom` wrapper (one fails).
- **The prompt test fetches nothing, and that took one seeded file.** An empty temporary cache made the
  picker's first row the newest release the registries listed -- Bun 1.5.0 that day -- so the test downloaded
  138 MB from the network into the cache it was now given, on every run, and what it built depended on
  what had been published. `seedListings()` writes a fresh, empty `bun-versions.json` and
  `node-versions.json` into that cache, which is the file `remember()` writes and `latest()` reuses for a
  day: the same seam the product has, so the picker offers what is installed and the test builds with the
  Bun it already has. The two other options the ticket names were refused. Pinning with `--runtime bun`
  would stop the test exercising the prompt, which is its subject. Seeding the temporary cache from the
  installed binary (a copy or a symlink under `bun/<version>`) needs the record `sigil-verified.json` to
  pass `distrust()`, which is the check that a cached runtime is the bytes a registry published -- a
  forged one in a test is a second implementation of what that check is for, and a copy of the real one
  reads the developer's cache. The test asserts that `<cache>/sigil/runtimes/bun` was never created.
- **Measured.** The whole `packages/cli` suite was run with `HOME` pointing into a scratch directory and
  no `XDG_CACHE_HOME`, which is where the platform default lands, before and after: before, it wrote
  `runtimes/bun/1.5.0` and both listings, from this one file; after, nothing at all under `Library/Caches/sigil`.
  A full `pnpm test` with the developer's own `HOME` was **not** run, because a run that could
  write to the real cache is what this change exists to prevent: the scratch `HOME` stands for it,
  since the platform default is `$HOME/Library/Caches`, and the real cache was only read, with a
  `find ~/Library/Caches/sigil -newer` against a marker made before the work.
- **Not changed.** Nothing under `packages/cli/src/`: the variable a child reads is the one the paths
  module already honors. The shared listing is the product's cache and the picker's behavior with it is
  unchanged. Other packages' suites run no `sigil package`.

### `sigil check` returns its report as data (SIG-1267)

`check` is the command an agent runs most often after an edit, and it declared `readOnly` and
`idempotent` but no `format`, so the file, the line and the code only came out as prose. It is
`format: true` now, which is the one-line way sigil gives a command `--json` and `--format`
(`docs/agent-friendly.md` tells every app author to do the same), and `run()` returns the report.
Without a format selected it returns nothing and writes what it always wrote, byte for byte.

- **The shape is `{ ok, diagnostics, types }`.** A record is `{ severity, code, message, file, line,
  column }`, in the order the text report prints them. `ok` is `!isFatal(diagnostics)`, the same
  function `build` stops on. `types` is `{ checked, skipped }`, which is the `Not type-checked: ...`
  note the text form writes beside the verdict: without it an `ok: true` would not say that nothing
  was type-checked. `checkReport()` in `src/commands/_inspect.ts` builds it, from the same
  diagnostics and the same `relativeTo()` that `reportDiagnostics()` uses, so the two forms cannot
  disagree about where a problem is.
- **Every field is present on every record, `null` where it is not known.** `line` and `column` are
  absent from a diagnostic about a directory, and a serializer refuses `undefined` anyway
  (`lossyAs()`: a key that comes and goes is the silent loss it exists to stop). A consumer tests
  `=== null` and never `in`.
- **`code` is lifted from the front of the message and the message is left whole.** A `Diagnostic`
  has no `code` field, and the two kinds that have one write it first: `[SIGIL_...]` for a coded
  sigil error and `TS2322:` for the compiler (`typecheck.ts` keeps it in the message "because it is
  what they will search for"). Adding a field to `Diagnostic` would touch every producer; reading a
  prefix touches none, and a code that is not at the front -- `... cannot load: [SIGIL_X] ...`,
  which `oneLine()` embeds in a sentence -- is `null` rather than guessed at. The message keeps its
  code so the JSON and the text read alike. The guide's line is not in it, which is already so for a
  diagnostic: `docs/errors.md` is found by the code.
- **The exit code is the text form's, and it is set rather than thrown.** `1` when anything is
  fatal, `0` otherwise. A thrown `CLIError` leaves through the serializer's error form on stderr
  and takes the body with it, which is the one thing an agent asked for; so a fatal report is
  returned and `process.exitCode = 1` is written beside it, the way `spawn.ts` writes a child's.
  The cost is that `main()` resolves `{ ok: true, value: report }` for a run whose process will
  exit 1, which is what a command writing `process.exitCode` itself has always done: a caller reads
  `value.ok`. Sabotaged: without the line the error case fails.
- **A selected format means the body is the report, once.** The summary line is already quiet (a
  format implies `-q`), and the diagnostics are not drawn either, so stderr is empty and stdout is
  one document. The other answer, prose on stderr beside the JSON, doubles every diagnostic in an
  agent's context when it captures both streams, and the framework's own note is that drawing to
  stderr "needs no branch" -- which is the case for a command that draws, not a reason for this one
  to. This is the one place `run()` asks whether a format was selected, which the format
  documentation allows: stdout belongs to the serializer once one was.
- **`--tree` and a format are refused together.** Both write to stdout. Putting the tree in the body
  would add a second shape to learn for something nothing has asked for; interleaving a table with
  JSON is a document nobody can parse. It is refused before the app is read.
- **What is not about a file is still an error, not a body.** A directory that is not an app, an
  entry that is not there and a `--bin` the build would refuse (`assertBuildable()`) throw as they
  always did, so with a format selected they are the framework's serialized error on stderr
  (`{ "error": { "message": ... } }`) with exit 1, and stdout is empty. There is no app to report on
  in the first two, and the third is a verdict about the pairing of two flags and not about a file:
  squeezing it into a diagnostic would invent a `file` for it. Order is the text form's: a fatal
  diagnostic ends the run before the `--bin` pairing is asked.
- **Not done here:** `sigil reference --check` has the same prose-only shape and `--json` already
  means something else there (the surface snapshot), so it is not the same one-line change.
  `build` and `package` were the other follow-up, and are the next entry.

#### `sigil build` and `sigil package` return theirs too (SIG-1286)

An agent could read `check`'s result as data and not `build`'s or `package`'s, which print the
diagnostics, the files written and the binary's path as text. Both are `format: true` now, with the
shape `check` settled on, so the three agree: the report is what `run()` returns and the serializer
is the framework's; without a format the output is exactly what it was; with one, stdout is the
serializer's and the text report is **not also drawn**; and a fatal result is returned with
`process.exitCode = 1` written beside it, never thrown, for the reason the entry above gives.

- **One report per command, built on `checkReport()` and not beside it.** A build's report is
  `check`'s `{ ok, diagnostics, types }` with what the build added: `out`, `bin`, `extension`,
  `shared`, `files`, `inlined`, `styles` and `notes`. A package's is the same base with `out`,
  `runtime`, `binaries`, `styles` and `notes`. `buildReport()` and `packageReport()` live in their
  own commands, since what they add is each command's own; `checkReport(found, more)` grew the one
  parameter, because both commands learn diagnostics after the read -- the `sigil` key's warning,
  an addon's, a template the bundle refused -- and the report lists them after the read's own, which
  is the order the text form writes them in.
- **Every field is present on every report.** A report of a run that built nothing has `bin`, `out`
  and the rest as `null` or empty, never absent, for the reason `check`'s records have every field:
  a key that comes and goes is the silent loss `lossyAs()` exists to stop.
- **Paths are relative to the app, with forward slashes, bytes for sizes.** A diagnostic names its
  file that way and the report reads as one thing; a size is a number a script can compare, and the
  table's `kB` and `MB` are the text form's. An `--out` outside the app is a path that climbs
  (`../../out/app.mjs`), which is what the summary line already says. `files` is the chunk table,
  sourcemaps left out as the table leaves them out; `signed` is the Signed column's word
  (`ad-hoc` or the identity), `null` where signing is not a thing.
- **`ok` is whether the output was written, which is the exit code's fact.** A warning found after
  the read -- an addon entry that carries nothing -- is in `diagnostics` and does not change it, as
  in the text form, where only the read's own errors and a refused bundle stop a build. Set from
  whether the run got as far as writing and not read off the diagnostics, so the two cannot come
  apart if a later producer ever emits an error; today they are equivalent, and nothing pins which
  of the two a report was built from.
- **A refused bundle is a report; a refused request is an error.** A template the bundle cannot
  compile is a finding about a file, so it is a diagnostic with `ok: false` and exit 1, as a type
  error is. Everything the text form throws that is about the request -- not an app, an `--out` that
  would empty the source, `--runtime` missing where nobody can be asked, a target Bun cannot build,
  a runtime that cannot be fetched -- is still thrown, so under a format it is the serialized error
  on stderr with stdout empty, which `check` does for `--bin`. A package with no runtime named is
  refused under a format at a terminal as anywhere else, which the next entry records (it was asked
  here at first, and SIG-1294 reversed that).
- **What the text form draws on stderr is a note, and a note is kept.** `createNotes()` in
  `_inspect.ts` is where a build or a package `say()`s one: it draws it, which `writeNote()` does
  not do under a format because a format implies quiet, and keeps its words for `notes`. Drawing and
  keeping are one call so the two readers cannot drift, and the download line is the case that
  needs it: it has to be drawn _before_ the download, so it cannot be gathered afterwards.
  `warnEmptyShake()`, `warnUnparsed()`, `warnInlinedExternal()` and `noteAddons()` became
  producers (`emptyShakeNotes()` and the others) that return notes and write nothing; the commands
  say them. `plainText()` in `report.ts` is the one definition of what a note's words are, shared
  with the summary's plain form.
- **A refusal that is thrown takes what was found before it.** Warnings and notes the text form
  wrote to stderr before a request was refused (a read warning, `Using bun from sigil.json`, a
  download line) are not in the serialized error, which is only the refusal's message. That is
  `check`'s `--bin` precedent, and the alternative -- a report beside an error -- is two documents.
  `notes` carries what stderr would have said **of a run that produced a report**.
- **Diagnostics are not drawn under a format, which `writeDiagnostics()` does not check.** Unlike a
  note it is not quiet-aware -- a diagnostic is the answer, so it survives `-q` -- so each command
  asks `format !== undefined` once and counts with `tally()` where it would have written. That is
  the one place `run()` asks, as `check`'s does.
- **Not in the report, deliberately:** the command count and the template count the summary line
  says, and the sourcemaps. They are prose about work done, and `--tree` is where an app's command
  list lives. `reference --check` stays as the entry above leaves it.

Measured with `sigil build` and `sigil package --runtime bun` over `test/fixtures/buildable`: stdout
is one document and stderr is empty, the exit code is the text form's, and the cross-target run's
only note is the download line. Sabotaged: drawing the read's diagnostics under a format, dropping
`process.exitCode`, dropping what a refused bundle returns, dropping `notes` and passing `checkReport()`
no `more` each fail a test in `build-command.test.ts` or `package-command.test.ts`.

#### A format means nobody is asked (SIG-1294)

`sigil package --json` with no runtime from a flag or `sigil.json` asked which runtime to embed
when stdin was a terminal, over the one document the format promises. The rule is now one sentence:
**a command that takes a format never prompts**, at a terminal or without one. `--json` with no
runtime refuses exactly as a run with no terminal does -- `--runtime is required where there is
nobody to ask`, thrown, so under a format it is the serialized error on stderr, stdout empty, exit 1.
A person at a terminal who wants the question leaves the format off, and the message says so
(`run this at a terminal without --json or --format and it will ask`).

- **A format is a request for data, and a prompt is not data.** A script or an agent that selects one
  is the caller least able to answer, and a picker drawn on a terminal it holds through a pty is
  output nobody asked for. The alternative -- ask, since somebody might be there -- is the "refusal
  for someone who can answer" that SIG-1286 argued for, and it made `--json` mean two things
  depending on a fact about the stream. One behavior everywhere is what makes the flag safe to put
  in a script written at a terminal.
- **Where it is asked.** `chooseRuntime()` in `commands/package.ts` takes the `data` flag `run()`
  already computes (`format !== undefined`, the one question `build.ts` records that `run()` asks)
  and throws `required(true)` before `askRuntime()` is reached, so the registries are not asked
  for their release lists either. `askRuntime()` and its `canReadKeys()` check are unchanged,
  because the text form still asks at a terminal.
- **The other commands that prompt take no format, so the rule has nothing to do there.** Of the
  toolchain's commands, `check`, `build` and `package` are the only ones with `format: true`. `sigil new`
  (`select`, `textPrompt` and `confirm` for each unanswered option, `--yes` takes the defaults) and
  `sigil add` (`confirm`, `--yes` writes) prompt and have no `--json`; `sigil completion` asks
  before editing a startup file and has none either. They are out of scope, and a format added to one
  of them later takes this rule with it. `check` and `build` never prompted.
- **Not changed here, and changed by SIG-1300:** the note `Using bun from sigil.json. ... remove
  "package.runtime" to be asked` was left as the text form's sentence, and it reached a report's
  `notes` still promising a question. See the entry below.

Covered by `package-prompt-tty.test.ts`, which spawns on a faked terminal and without one and types
Enter either way, so a prompt that fired would be answered and the run would build. Sabotaged by
skipping the `data` check: both cases fail, the terminal one on the picker.

#### The note that `sigil.json` chose the runtime promises no question under a format (SIG-1300)

`sigil package` says `Using bun from sigil.json.` when the file, and not a flag, decided the runtime,
and ended it with `Pass --runtime to override, or remove "package.runtime" to be asked.` Since SIG-1286
that note is also in a `--json` report's `notes`, and since SIG-1294 a run with a format is never
asked -- so a caller was told to remove the key to be asked, and the run it was in would then refuse.

- **Under a format the sentence stops at `Pass --runtime to override.`** The second half is dropped
  rather than reworded to "needs `--runtime`, or asks only without `--json`": the note says who
  decided and how to decide otherwise, and what removing the key does is already the refusal's own
  message, which names `--runtime` and the terminal. The text form's sentence is unchanged.
- **One definition.** `runtimeNote()` in `commands/package.ts` builds both, from the `data` flag
  `run()` already computes and `chooseRuntime()` and `required()` already take. Two spellings of one
  note is how the two forms would come apart on the next edit.

Covered by the `the note that sigil.json chose the runtime` block at the end of
`package-command.test.ts`, which pins the text form's full sentence and both format spellings
(`--json`, `--format json`) with the clause absent, through the stubbed runtime server. Sabotaged by
ignoring `data` (the format test fails, and so does the older `--json` note test) and by dropping the
clause from the text form (the text test fails).

### `sigil mcp`: an agent runs a full-screen app and reads its screen (SIG-1268)

An agent that writes a screen could not see one: the loop was a test, a render to a
string and a guess. `sigil mcp` is an MCP server over stdio whose tools start a program
under a pty, press keys, wait, resize and read the screen back as text. The code is
`src/commands/mcp.ts` (the command, and nothing else) and `src/drive/`: `session.ts` is one
program and its emulator, `sessions.ts` the table of them and the promise that none outlives
the server, `screen.ts` the screen as text, `tools.ts` the tools and `server.ts` the
signal handling around `serveTools()`.

- **It is the toolchain's and not an app's.** The toolchain is a devDependency and may
  depend on anything, so the runtime gains nothing, and `claude mcp add sigil -- npx sigil mcp`
  is the whole setup. The alternative the ticket named, an export of `@ttylabs/mcp`, would
  have made every app that wants an agent to see its screen add a package and a command; the
  program being driven is not the app's to serve. It is **not** `mcpCommand()`, and the
  difference is the reason it exists: that runs each call in a fresh child, so nothing survives
  from one call to the next, and a screen needs a program that keeps running between "press
  down" and "what is on screen now".
- **The protocol is one definition, published.** `@ttylabs/mcp/protocol` is `serveTools()`:
  the JSON-RPC lines, negotiation, `tools/list` and `tools/call`, cancellation, progress and
  elicitation, which were inside `mcpCommand()`'s `serve()` and are now what `serve()` is
  served through. A tool is a name, a schema and `call(args, { signal, progress, elicit })`;
  the child-per-call server hands it tools whose call spawns, and this one hands it tools whose
  call drives a session. `signal` replaced the child list the old loop held, so a cancelled call
  and a closed stdin both abort what a call holds -- a child process there, a wait here --
  and `mcp.test.ts`'s 27 cases, written against the old loop, pass unchanged.
- **`@ttylabs/pty` is a dependency, loaded on the first `app_start`.** Not optional, because
  `npx sigil mcp` has to work and an optional peer is a second install step an agent cannot see
  the reason for; it has no install script and its prebuilt addon is an optional dependency
  per platform, so the cost is one small binary. Not at import, so `initialize` and
  `tools/list` answer on a machine whose addon is missing and `app_start` says what to do
  (the load error is `@ttylabs/pty`'s own). Under Node it is `@lydell/node-pty` and the
  toolchain runs under Node; under Bun the package uses Bun's terminal, which is not a case
  here. It is in `sigil.json`'s `external` with `@ttylabs/mcp`: the first because its manifest
  says it cannot be inlined under Node, the second so an app's `mcpCommand()` and this share
  one copy of the protocol. `should leave its native dependencies as imports` and `should
  declare every dependency it has taken, and no more` in `test/cli.test.ts` hold both.
- **The tools are the ticket's six and one more, and the screen comes back from the ones that change it.**
  `app_start`, `app_keys`, `app_screen`, `app_wait`, `app_resize` and `app_stop` as proposed, and
  `app_type`, which the ticket did not list: text is not a key spec (`hello` is not a key
  name), and `parseKeys('h e l l o')` is a way to type a word nobody would write. A
  second syntax was refused and so was no way to type. `app_keys`, `app_type` and `app_resize`
  answer with the screen once the output has been quiet for `settle_ms` (100 ms, at most
  2 s, 0 for none) rather than leaving the agent to ask next, because the
  reading it would otherwise take is the stale one: a frame is drawn on the app's own clock,
  about thirty a second, and not once per key.
- **Keys are `parseKeys()` and `encodeKey()`, and nothing else.** The spec `src/input`
  parses for a binding is what `app_keys` takes, and each key is encoded with the emulator's
  own `modes`, so a program in application cursor mode or the Kitty keyboard protocol gets
  what it asked for -- the function `TerminalView` uses. The pattern is given an empty
  `sequence`, which `encodeKey()` reads for `enter` and `backspace`, where an empty one is
  Return and DEL (the keys a person types), and as the fallback for a key it has no name for;
  about sixty specs `parseKeys()` accepts were probed and none encoded to nothing. A bad spec is an `isError` result carrying
  `KeySpecError`'s message, which lists the names.
- **The screen is plain cells first.** The rows as drawn with trailing blanks cut, the blank
  rows below the last drawn one dropped (the cursor's row kept), and one footer line: size,
  cursor (row then column, from 0, with history counted in), title, running or how it ended.
  The facts also go in `structuredContent`, **without the rows**, because a client that
  forwards both would say the screen twice. `format: "styled"` adds the runs of cells that are
  not in the terminal's own colours, as `row 5 col 2-57: fg=ansi:7 bg=ansi:4`, bold and the
  other attributes by name, `ansi:N` for a palette colour and `#rrggbb` for a 24-bit one. A
  blank cell with a background counts, since a highlighted row is how most full-screen apps
  show a focus and text cannot say it. `examples/hello`'s border is `ansi:8`, so a styled
  screen of it is long; that is the screen and not the format.
- **A wait is a text, a quiet, or the end, and a timeout is a result.** `app_wait` ends on
  whichever comes first and says which (`text`, `idle`, `exit`, `timeout`), and a timeout is
  not `isError`: the agent asked for a condition and the answer is that it did not hold, with
  the screen. With nothing to wait for it waits 300 ms of quiet, counted only once the program
  has written something or a key has been pressed: a bare wait straight after `app_start` on a
  program that has not drawn yet used to answer a blank screen as "quiet". A key spec that
  was refused sent nothing and a resize is the emulator's change and not the program's, so
  neither counts as a start (the emulator reports both as `change`; `resize()` puts the flag
  back). Nor does output that leaves every cell blank: ConPTY writes a clear, a cursor home
  and a title before the program has written a byte, so on Windows the wait took that for the
  program and answered a blank screen as quiet, which every Windows job failed on. A start is
  a cell that is not blank, and `preamble.mjs` writes the preamble out so it is tested on
  every platform. `text: ""` is refused, since every screen contains it. A program that
  animates never goes quiet, which the tool says, and a wait for text that is on the screen at
  its deadline answers `text` and not `timeout`, since the 50 ms settle below can never be
  met by a program that redraws every 20 ms. **A wait for text settles for 50 ms before it answers**,
  found by the first end-to-end run: the text of a frame was on the screen while the rest of
  it was still arriving, and `0 presses` was asserted against half a box. Each write of a key
  also moves the quiet clock, so `settle_ms` is measured from the press and not from the
  last time the screen changed, which may be ten seconds ago.
- **No wait answers inside a frame the program marked, and an unmarked one may be half
  drawn (SIG-1445).** A frame is one write to the program and several reads to the server --
  `examples/hello`'s first is 2,832 bytes and arrived on macOS in reads of at most 1,024 --
  so on a loaded machine a wait's quiet could fall between two of them. `Session.wait()` now
  holds while the emulator's `modes.syncOutput` (DECSET 2026) is set, for a text and for a
  quiet alike, and so does the settle after a key, text or a resize, which is a wait. A frame
  is held for a second at most (`SYNC_HOLD_MS`, what `TerminalView` gives one), counted from
  its own beginning -- `syncFrames`, since one write can end a frame and begin the next -- and
  not at all once the program has ended. A deadline that falls inside a frame waits for its
  end, a second more at most, so `timeout_ms` can be overrun by that; a cancelled wait is not
  held. A program whose writes always end partway into the next frame is never seen between
  two: its quiet is never met, so a wait for one (the settle after a key included) ends a
  second past its deadline, as `timeout`. The per-frame count is kept, since counting from the
  last whole screen would answer a new frame that had only just begun. `app_screen` and `settle_ms: 0` do not wait, and
  say what is there. **For a program that marks nothing this changes nothing**, sigil's own
  renderer included: a longer quiet would only move the odds and slow every call, so none was
  raised, and the description tells the agent to wait for text that belongs in what is
  missing. Whether the renderer should write the mode is a change to what every app sends to
  every terminal and is not decided here. `test/drive-frame.test.ts` splits frames over a
  fake pty and a fake clock, and `drive-frame-pty.test.ts` over a real one; the latter is
  skipped on Windows, where ConPTY redraws a program's output and whether it keeps the
  markers in place has not been measured.
- **A pty has one output stream, so there is no stderr to return.** The ticket asked
  `app_stop` for the exit code and stderr; a program on a terminal writes both to the same
  place and the kernel keeps no record of which. `app_stop` returns how it ended and **two
  screens**: the one read before the hangup, and the one after if the program left anything
  behind. A full-screen app leaves the alternate screen as it ends, so what it was showing is
  gone from the emulator by the time `exited` has resolved -- measured, the first version
  returned a blank "last screen" for `hello`.
- **A program whose output may be incomplete says so (SIG-1321).** An empty screen after an exit
  was the one answer an agent could not act on: it is what a program that printed nothing leaves,
  and what a program leaves whose output the kernel threw away on macOS (SIG-1309), so an agent
  driving a short program was told the screen was the truth. `@ttylabs/pty`'s exit carries
  `outputMayBeIncomplete: true` when node-pty gave up waiting for the terminal to close (see
  "The exit says when the output may be incomplete" in `packages/pty/AGENTS.md`, which also says
  when it is set for a run that lost nothing). `Session` keeps it on `exit`, and so the
  structured result's `exit` has it, and `footer()` adds `INCOMPLETE_OUTPUT` beside how the
  program ended, which is every screen-returning tool: `app_wait` answers it with `exit`, and
  `app_stop` with `; output may be incomplete: ...` on the line that says how it ended. The
  wording says what happened, where (macOS), and what to do -- run it again, or keep it running
  a moment after it prints, `sh -c 'program; s=$?; sleep 1; exit $s'`, which the pty measurement shows ends by
  the terminal closing, and which saves and re-raises the program's status, since a bare
  `program; sleep 1` exits with `sleep`'s `0` and makes a failure read as a success -- because "may be incomplete" alone leaves an agent to guess. No tool's
  arguments changed, and nothing is added where the flag is absent: Bun and Windows cannot say, and
  an exit with no note is not a promise. `test/drive-incomplete.test.ts` replaces the pty with a
  fake whose exit the test sets, so the wording holds on every platform; the flag itself is the
  pty package's test. Sabotaged: `Session` dropping the flag fails the two tool tests, and
  `footer()` ignoring it fails all three.
- **What it may start is anything, and the description says so.** `app_start` takes a
  `command`, `args`, `cwd`, `env`, `cols` and `rows`, runs it with the user's power in any
  directory they can reach, and is annotated `openWorldHint`. There is no shell: `command` is
  one program (`sh -c` is how to run a line), which is what `@ttylabs/pty` refuses a batch
  file for on Windows. Not sandboxed, and not claimed to be: the client's approval of each tool
  call is the control, as it is for a shell tool. Sixteen sessions at most (`MAX_SESSIONS`),
  a slot being held from the start of `app_start` so a burst cannot pass it; an ended
  session keeps its slot until `app_stop`, because its screen is the thing the agent
  has not read yet.
- **Every program is ended when the server is, in four layers.** Stdin closing ends
  `serveTools()`, whose `finally` calls `closeAll()`: a hangup to each, a kill for what is
  still there 1.5 s later. `SIGTERM`, `SIGINT` and `SIGHUP` do the same and exit 128 plus the
  signal's number, and once one has begun a **start is refused** (`Sessions.#closing`, checked
  again after the program has started, which is then killed): the signal's sender and the
  client are two actors, and a call in transit at Ctrl-C used to land a session that
  `closeAll()` had taken its list without, which a program that ignores the hangup then
  outlived the server as. The `exit` event kills what is left, synchronously, for a crash or a
  `process.exit()`. And a server killed outright runs nothing, so what stands is the terminal
  closing under the program, which the kernel hangs up. `Session.kill()` is a `SIGKILL` to the
  process group (`-pid`: the child leads its session and so its group) and then to the child.
  That is the half that reaches what the program started -- `npm start` is a node under a
  shell -- and it is POSIX's: Windows has no groups, and what reaches the children there is
  the console, and libuv's job for a node program's own (see "What a Windows session leaves"
  below, which is measured). A program that ended on the hangup may have left a child that
  ignores it, so the group is signalled after an exit as well (`#sweep()`), and only for a minute after the exit:
  a group id is its leader's pid and cannot be given to another while the group has members,
  but an empty group's can, so a session that ended an hour ago and was never stopped is not
  asked. Inside that minute a reused pid is theoretically possible and is not guarded
  against. A **second** signal while the first is waiting out the grace kills everything at
  once and exits with the same status: a handler registered with `once` would let Node's
  default end the server at the second one with nothing killed, since no `exit` event
  follows a death by signal.
  Measured on macOS with `fixtures/drive/hold.mjs`, which holds a child of its own: a
  `SIGKILL`ed server ended a program that does not ignore the hangup and **left that
  program's own child running**, and left a program that ignores it. That is the limit of
  "killed on exit" and is recorded rather than worked around (on Linux CI the same child was gone, so the test does not assert either way), since nothing runs in a process
  that has been `SIGKILL`ed. The tests are in `test/drive.test.ts` under `a server that ends`;
  sabotaged by taking the group kill out (the `ignore` case and the three signals fail on the
  held child), the signal handlers out (the three signals fail), `kill()` out entirely
  (the `ignore` case and the signals fail), `#sweep()` out (the two `mixed` cases fail:
  the program goes on the hangup and its child, which ignores it, stays) and the handlers back
  to `once` (the second-signal case fails, with the server dying of the signal). The `mixed`
  fixture says its pids only once the child has installed its handlers, because a hangup that
  arrives while node is still starting is the default's, and the first version of those cases
  passed with the sweep taken out for exactly that reason.
- **A `SIGKILL`ed server is tested for the program and promised for no more.** The test
  kills the held child itself after asserting the program is gone.
- **A cancelled `app_start` is stopped.** The reply to a cancelled call is dropped, so a
  session it landed would hold a slot and run a program nobody was told the id of; the tool
  stops it when it finds the signal aborted. Not covered by a test: the window is the length
  of one `spawn`. The `#sweep()` in `Session.kill()` is not covered either -- it is reached
  only by `killNow()` on a program that has ended and left a child, which is a crash after
  `stop()` would have swept it -- and is kept as the same rule at the other exit.
- **`app_start` waits for the pid where Windows has not named it yet, and the wait is the
  pty's (SIG-1296).** node-pty on Windows learns a child's pid once the child has started,
  after `spawn()` has returned, so `app_start` answered `pid 0` there -- measured by
  SIG-1289 -- and an agent that signals 0 signals its own process group, which is how one
  of that ticket's probes ended its own test runner. SIG-1268 waited in `Session.start()`,
  polling every 10 ms; that was a decision about a pty made in the toolchain, so it moved
  into `@ttylabs/pty` (see "`pid` is never `0`, and `started` is the wait for it" in `packages/pty/AGENTS.md`) and
  `Session.start()` awaits `pty.started`. `Session.pid` is `number | undefined` now, and
  the answer says `pid: null` when the pty could not name one -- the child ended first, or
  five seconds passed -- rather than naming 0, and `app_list` says the same of each session
  (`pid not known` in its text). SIG-1288 wrote `app_list` before this landed and its branch built on its
  own, which left `main` with a `SessionInfo.pid` of `number` over a `Session.pid` that may
  be `undefined`: a type error nothing but the merged tree could see. `should answer the pid of the program it
  started` asks it on every platform, against the pid the program prints itself, and
  `drive-pid.test.ts` is that `start()` takes the pty's promise, with a pty whose comes late.
- **A tool that sends something checks every argument before it sends.** `app_keys`,
  `app_type` and `app_resize` used to write to the pty first and only then read `settle_ms`,
  `format` and `scrollback`, so `{ keys: 'enter', settle_ms: 5000 }` pressed Enter and then
  answered an error. A client need not enforce the schema, and an agent reads an error as
  nothing having happened, so its retry pressed Enter twice. `screenOptions()` and
  `settleMs()` read them first now. The flags `paste`, `exit` and `force` are checked too, by
  `flag()`: read as `=== true`, a `"true"` was a silent false, and `paste` then typed the text
  key by key with every line break an Enter. `should send nothing to the program when a call is
  refused` is the guard; moving `app_keys`' write back above them fails it with `got:kedone`.
- **The fixtures end themselves.** `hold.mjs` and `held.mjs` exit after two minutes, so a
  test that fails to kill them leaves nothing running on a developer's machine -- the
  sabotage runs above left ten.
- **Not done.** Progress and elicitation (SIG-722) -- nothing a session does is
  a question. Windows was measured afterwards (SIG-1289, below).
  A `sigil mcp --cwd` or an allow-list of commands: the ticket's proposal was whatever the
  client names, documented as having exactly that power. SIG-1288 added both, as flags that
  are off by default; see "What `app_start` may run" below.

#### What `app_start` may run, and `app_list` (SIG-1288)

`app_start` still runs whatever the client names, because that is what the host asked for
when it added the server: a developer's own agent in their own checkout, with the power of
a shell tool. The ticket asked whether the default should become the app's own bin plus
`node`, and it did not -- a default that cannot run `sh`, `npm` or a test runner makes the
tool useless for the first thing an agent tries, and an agent that is refused would be sent
to the shell tool, which has no limits at all. The limits are the host's to opt into, in the
server's own arguments, where an MCP host's config already holds them. `src/drive/limits.ts`
is the whole of it; `Sessions.start()` applies it, so no path to a spawn skips it.

- **`--cwd <dir>` holds the working directory, and a symlink or `..` does not escape it.**
  The directory is `realpath()`ed once as the server starts (and the server refuses to start
  on one that is not a directory, an empty `--cwd=` included). Every start resolves `cwd` against it -- so a relative `cwd` is
  relative to the root and the default is the root, not wherever the host started the server --
  takes the real path of that (SIG-1293) and refuses what is not inside. What is
  started is the real path that was checked, not the spelling, so a link changed between the
  check and the spawn is not followed; the window left is the directory itself being swapped,
  which a program that already runs as the user can do anyway. `..foo` is a name and `..` is
  not, and a path on another drive is not inside.
- **`--allow <command>` is repeatable and matches paths, not names, and an entry is read
  once.** The client's command and each entry are resolved the way a shell would, with
  `whichSync()` against the **server's** `PATH` (a path-like command against the session's
  directory), and the two resolved paths are compared as the disk spells them (SIG-1293, below).
  The entries are resolved **as the server starts** and the absolute paths are what is kept
  and what a refusal lists: looked up again at every start, an entry means whatever file wins
  the lookup then, and a `PATH` with an empty or relative entry -- or Windows, which searches
  the working directory first -- let a file written into the server's directory become
  `--allow node` (found by the review, and tested with a planted `node`). Since SIG-1407
  neither lookup looks in the working directory or in an empty or relative `PATH` entry,
  for an entry or for a command. An entry that
  resolves to nothing stops the server, as a `--cwd` that is not there does, since it would
  otherwise refuse every start and say nothing; the cost is that a program built after the
  server started needs the server restarted. So `--allow node` allows `node` and
  `/usr/local/bin/node` where `PATH` says they are one file, and what is started is the
  path that was compared rather than the name, so the `PATH` a client puts in `env` does
  not choose which program that is. A relative entry resolves against the server's directory
  and a relative command against the session's, so with `--cwd` the two can name one file
  with different spellings; the refusal lists the resolved paths, and the absolute one
  always matches. A **link is another name** and is refused, the one place the two flags differ in
  how they read a link: following it would let an entry for busybox's `ls` start its `sh`,
  and the cost of refusing is that a link has to be allowed by its own path. A command that
  is not there says so (`Cannot find`) and one that is not on the list names the list. Under
  `--allow` the session's command is the resolved absolute path, so `app_list` shows that.
- **Neither is a sandbox, and the docs say so in those words.** `--allow node` lets the
  program run `node -e ...`, its `args` and `env` are the client's (`NODE_OPTIONS` included,
  and the `PATH` an allowed `#!/usr/bin/env node` script looks `node` up in), and a program
  started in the directory can `cd` out of it. They say where an app may run and
  which one, which is what a project-scoped agent wants. Making them contain anything would
  mean a mechanism per platform, and an allow-list of `node` is the case that cannot be
  contained at all.
- **No `sigil.json` key.** The server's arguments are one place to say it and an MCP host's
  config already holds them; a key would be a second place, in a file the app owns and the
  host does not read.
- **The refusal names what is allowed**, and so do the server's instructions and `app_start`'s
  description, which are built from the limits: the agent cannot find out before a call fails
  otherwise. With no limits they say what they said, and the instructions now also name
  `app_list`.
- **`app_list` takes nothing and lists every session until `app_stop` removes it**, running
  or ended, in the order they started: the id, the command and its arguments, the working
  directory, the size, the pid and how it ended, one line each, with a word that holds a space, a line break or nothing quoted
  so an argument or a directory name cannot write a line of its own (DEL, the C1 controls and U+2028/U+2029 are escaped as well, which JSON leaves alone). Ended ones stay because that is how
  `sessions.ts` has always kept them and `app_wait` on one still answers; there is no
  expiry, so an agent that does not stop what ended keeps a slot of the sixteen, and this is
  how it finds them. The environment is not listed, since it can hold secrets. The working
  directory and arguments are kept by `Sessions` rather than `Session`, which keeps neither.
- **Tested end to end** in `test/drive-limits.test.ts` over a real server, with a root, a
  sibling outside it and a junction (a directory link Windows makes without a privilege)
  leading out. Sabotaged seven ways, each failing the test named for it: `inside()` always
  true (the directory and the combined test), `realpath()` taken out (the link, and the
  sessions that report one), the command started as written rather than as resolved (the
  `PATH` test), links followed in `--allow` (the link test), an entry looked up again at every
  start (the planted-`node` test and the missing-command one), `shown()` taken out (the listing
  test) and the directory check taken out (the `--cwd` start test). The link test returns early on
  Windows where the runner may not make a file link (`EPERM`).
- **The cap counts every session held, and says "held" (SIG-1291).** An ended session keeps
  its slot until `app_stop` forgets it, and `app_list` shows it, so the count was right and the
  message's word was wrong: it now reads "There are already 16 sessions held, running or ended;
  stop one with app_stop first". Counting only the running ones was the other answer and is
  refused, because it would let an agent that never stops what ended grow `Sessions` without
  bound. (`canonical()`'s `toLowerCase()` was recorded here and is gone: SIG-1293, below.)
- **`format` is read first, by one function that names what the tool takes (SIG-1291).**
  `formatOf()` in `tools.ts` is the one definition: each handler calls it (through
  `screenOptions()`, or directly on `app_screen`) before it presses, types, resizes or
  waits, and its error lists exactly the formats that tool accepts -- `"text" or "styled"`
  everywhere but `app_screen`, `"text", "styled" or "png"` there. A refusal after the action
  reads to the agent as nothing having happened and the retry presses twice, and
  `app_keys { format: "png" }` is how an agent meets it, since `app_screen` accepts `png` and
  the others do not. The handlers already read it first when SIG-1291 began; what changed is
  the single definition and `app_screen`'s message, and `test/drive.test.ts` now pins the
  order by proving the line is unchanged after a refused `app_keys` (sabotage: move
  `screenOptions()` after `session.press()`, which fails it and the older "send nothing" test). `--allow` entries are
  de-duplicated by resolved path, first seen kept, so a repeated entry is not listed twice in
  the refusal or the instructions; a file under two spellings that resolve to different strings (a case variant on a
  case-insensitive disk) stays two, which is harmless -- `allowed()` takes the first match -- and
  needs no case rule here.
  `app_stop`'s `force` says "SIGKILL on POSIX", since Windows has no signal.

#### `--allow` and `--cwd` compare names the way the disk spells them (SIG-1293)

`canonical()` made a Windows path comparable with `toLowerCase()`, and `inside()` used
`relative()`, which on win32 lowercases both sides the same way. Neither is NTFS's rule: the
Kelvin sign (U+212A) lowercases to `k` and NTFS keeps the two names apart (measured, below),
so a look-alike directory beside the root was inside it, and a look-alike file was the allowed
program, in the one place that is an access check. There is no case rule left in
`src/drive/limits.ts`, and that is the decision: the question "are these one name" is the
file system's, and `realpathSync.native()` is how to ask it.

- **Both flags read a path through `onDisk()`, which is `realpathSync.native()`.** Node's own
  `realpath()` is a walk that hands back each name as it was typed; the native one asks the OS,
  and what it returns is **the name as stored**: every link resolved, an 8.3 name
  (`RUNNER~1`) made long, and every component in the case it is stored in. Two spellings of
  one file are then one string, with no table of ours to be wrong about. It is the same call
  on every platform, so macOS (APFS folds case and folds `ß` to `SS`, measured) is held to
  the same rule as Windows and a test written for one runs on all three. `resolveRoot()` and
  `limit()` use it for `--cwd`; the real path is still what is started.
- **`inside()` is an exact prefix that stops at a separator.** Both paths are on-disk
  spellings, so a case-sensitive compare is the right one -- `relative()` was the thing that
  lowercased. `rootbeer` is not inside `root`, `root` itself is, and a drive root already
  ends in a separator. There is no `..` to read, since a real path has none.
- **`--allow` compares `onDisk()` spellings, and not a file's identity -- which is not what
  the ticket preferred.** `statSync(path, { bigint: true })`'s `dev` and `ino` do work on
  Windows (the file index; one file under three spellings of its case was one `dev`/`ino`,
  and a different file differed), and the first design used them. They were refused for files
  because **a hard link has the same `ino` as its target** (measured: `nlink` 2 and one
  `ino`), and the rule this flag already had is that a link is another name, so a
  name that is not on the list is refused. (Since the review, what is started is always the
  entry, so the refusal no longer decides _which program_ runs -- busybox's `ls` entry cannot
  be made to start its `sh` either way -- but it is still the answer to "was this name on
  the list", which a host reads from the refusal.) Identity would have called the two names
  one program; the on-disk path calls them two, which is also what the string compare did
  before. A hard link to an allowed program is refused, on every platform, and
  `should refuse a hard link to a program that is on the list` is the guard.
- **A symlink is named by where it is, and never by its identity.** `onDisk()` sees
  through a link, which would make a link its target and undo the rule above, so `nameOf()`
  takes `lstat()` first: a symbolic link (a Windows junction reads as one) is named by the
  directory it is in as the disk spells it and by its own name **as written**. An earlier
  draft named it by `dev:ino` and **the review broke it**: a hard link to a symlink is
  another name for the same inode (`ln -P`; on Linux `link(2)` never follows a symlink, and
  `CreateHardLink` links the reparse point), so `evil/sh` was the allowed `bin/tool`, and
  because the target is relative it ran whatever sat beside `evil/sh`. The cost of naming a
  link by its spelling is that a link written in another case than the entry is refused,
  which is the safe direction and rare -- a Windows file link needs a privilege. The entry
  keeps the spelling `whichSync()` gave it at startup, `PATHEXT`'s upper case included, so
  `--allow tool` for a link stored as `tool.exe` matches the bare name and refuses the
  absolute path typed in the stored case; name the link in the case it is stored in. `ino` is not
  used at all now, so the guard against a file system that reports 0 went with it.
  `should refuse a hard link to a symlink that is on the list` is the guard (POSIX only:
  Windows has no `ln -P`).
- **What is started is the matching entry, and not the client's spelling.** A spelling can go
  through a directory link the client made (`j/tool` for a `j` that points at the entry's
  directory), which `onDisk()` sees through, so it matches -- and starting it would start
  whatever `j` points at when the spawn happens. The entry is the path the host named and
  resolved at startup, so it is the one thing that is not the client's to change, and it is
  also what `app_list` shows. Before this change an accepted string was the entry itself,
  so that was true by construction; the on-disk compare made it a thing to hold on purpose.
  `should start the entry, and not a spelling through a directory link the client made`.
- **Measured on GitHub's Windows runners** (run 50414746615, node 22 job 155550483893, a
  probe that was removed again): `tmpdir()` is `C:\Users\RUNNER~1\AppData\Local\Temp`,
  `realpathSync.native()` of it is `...\runneradmin\...` and `realpathSync()` of it is the
  8.3 spelling again. `realpathSync.native('...\ÇAFÉ\TOOL.TXT')` is `...\Çafé\Tool.txt`, the
  stored case, where `realpathSync()` returned the spelling it was given. `k` and U+212A,
  `ß` and `SS`, and `İ` and `i` were each **distinct** directories on NTFS, so
  `toLowerCase()` was wrong in the permissive direction for the first. A hard link had the
  same `dev` and `ino` as its target and `nlink` 2. A junction and a file symlink both
  read as symbolic links under `lstat()`, with an `ino` of their own, and `native()` of
  each is its target. On macOS (APFS, measured locally) the Kelvin sign and `ß` are **one**
  name with `k` and `SS`, and `native()` returns the stored case there too.
- **The tests ask the file system rather than the platform.** A non-ASCII name in another
  case (`Çafé` and `ÇAFÉ`) is accepted where the file system says it is one name and refused
  (`Cannot find`, `does not exist`) where it says it is two; the Kelvin look-alike is
  accepted where `mkdir` says `EEXIST` and refused as `outside` or as not on the list where
  it made a second one. So the one test asserts an acceptance on APFS and a refusal on NTFS
  and ext4, and nothing is skipped. The Windows run is what proves the refusal half, and
  it was run: with `toLowerCase()` and `relative()` put back, on a throwaway branch (run
  50417641737, job 155559817988) exactly the two Kelvin tests failed (`promise resolved ...
  instead of rejecting`), where macOS cannot fail them; the real change passed all three
  Windows jobs (run 50418729869, node 22 job 155563542556, node 24 job 155563542869). Locally the `realpathSync()` sabotage (node's own walk) fails all four case tests
  and the identity-for-files one fails the hard link test, identity for links the
  hard-link-to-a-symlink one, and starting what the client typed the entry ones.
  `limit()` is called directly: nothing there starts a program.
- **Known and left.** `realpathSync.native()` is `GetFinalPathNameByHandle` on Windows, which
  is known to fail on a few volumes (a RAM disk, some `subst` and network drives) where node's
  own `realpath()` works: `--cwd` there refuses to start as "not a directory that exists",
  and `--allow` falls back to the exact string, which is refusal. An app execution alias
  (`python.exe` under `WindowsApps`) is the same. The prefix and the string compare are exact, so a file system whose
  `realpath` does not return the stored case (a case-insensitive Linux directory with
  `casefold`, or a network share) would compare two spellings of one name as two -- refused,
  which is the safe direction. Between the check and the spawn a path can still be swapped,
  as the SIG-1288 entry says.

#### What `--allow` does about `env` and interpreters: say so, once, and refuse nothing (SIG-1292)

SIG-1288 left two holes open on purpose and the ticket asked whether to close them: the
environment is the client's (`NODE_OPTIONS=--require x.js`, `LD_PRELOAD`,
`DYLD_INSERT_LIBRARIES` run code the client names before an allowed program's first line, and
the `PATH` a `#!/usr/bin/env node` script is started with chooses its `node`), and an
allowed interpreter runs whatever it is handed (`node -e`, `sh -c`, `npx <package>`). Decided:
**neither is restricted, and the flag says so where the person who typed it will read it.**

- **No refused list of variables.** The list that would be short enough to keep is the one
  with a hole in it: `NODE_OPTIONS`, `LD_PRELOAD` and `DYLD_INSERT_LIBRARIES` leave
  `LD_LIBRARY_PATH`, `DYLD_LIBRARY_PATH`, `BASH_ENV`, `ENV`, `PYTHONSTARTUP`, `PYTHONPATH`,
  `RUBYOPT`, `PERL5OPT`, `JAVA_TOOL_OPTIONS`, `GIT_SSH_COMMAND`, `NODE_PATH`, every loader a
  program the host has not heard of reads, and an app's own `*_CONFIG` that names a plugin.
  Each missing entry is a silent hole, and a host that read "`--allow` refuses these" would
  stop looking: a list turns "not a sandbox" into "a sandbox with gaps", which is the claim
  this flag has never made and the worse one to hold. An allow-list of variables (`--env`)
  is a second flag, a second thing to learn and to keep current, for a guarantee it still
  could not give while `PATH` and the program's own arguments are the client's. The
  decision SIG-1288 took stands.
- **A warning for an interpreter, on stderr, as the server starts.** `interpreterWarning()`
  in `src/drive/limits.ts` names each `--allow` entry whose program is `node`, `nodejs`,
  `bun`, `deno`, `env`, the shells (`ash`, Alpine's own, among them, since a link to busybox is read by its own name), the package runners (`npm`, `npx`, `pnpm`, `pnpx`, `yarn`,
  `bunx`, `corepack`, `tsx`, `ts-node`), `ruby`, `perl`, `php`, `py` and `python` in its spellings,
  by the name the file is called and by the name a link resolves to (`--allow` asks for a
  link by its own path, so `runner -> node` is read as `node`, except a link to `busybox`, which acts
  as the name it was started under, so on Alpine `--allow ls` is `ls` and not a false warning about
  busybox; a wrapper script is not read; the folder and a `.exe`, `.cmd`, `.bat` or
  `.com` are dropped, case ignored, on every platform: one rule rather than one per
  platform), and `mcp.ts` writes it once. **That list is a courtesy and not a rule**: a name
  missing from it is not a claim that the program is closed -- a test runner runs the files it
  is pointed at -- and nothing reads its absence as meaning anything, which is what makes
  it safe to keep short and wrong at the edges where a refused list is not. It goes to
  stderr and never into a tool answer or the server's instructions: the agent is not who typed
  `--allow node`, and an MCP host usually keeps a server's stderr in a log rather than in front of
  the model, which is the right audience. `pythonic` and `node-gyp` are not interpreters and are
  not named.
- **Said more prominently where the flag is read.** `--allow`'s own description now ends
  "It limits which program starts, not what the program does", and so do the `sigil mcp`
  section of the README, the skill and `agent-friendly.md`, each of which already said
  "not a sandbox". The website reference was regenerated for the description (`command-surface.json`
  holds no descriptions and did not change). The server's instructions and `app_start`'s description are not changed: they are
  for the agent, which gains nothing from being told what its own arguments can do.
- **Tested** in `test/drive-limits.test.ts`: the names that warn however spelled (a case and
  an extension, a folder, a duplicate), the names that start like one and are not, and over a
  real server that the warning is a line on stderr and that a program that is not one gets
  none. `drive-client.ts` collects the server's stderr as `client.stderr` for that, where it
  had inherited it, so a server that crashes under a test no longer printed its stack to the log
  (SIG-1299). `endClients()`, which every drive test runs in `afterEach`, now writes each server's
  stderr to the test's output **when that test failed** -- read from the context vitest hands the
  hook, which is not a new mechanism -- and nothing when it passed. A server's exit code is not the
  trigger, because tests exit servers non-zero on purpose (a refused `--cwd`, a `--allow` that names
  no program, SIGTERM's 143) and each would print its refusal on a green run; a server that crashes
  is one a test then fails over, which is the trigger. Sabotaged with an uncaught throw from the
  `app_list` handler: the stack is in the failing test's output and the passing test beside it
  prints nothing. The warning's own tests were sabotaged two ways: `PYTHON` as `/^python/` fails the not-one-of-them test
  and the extension strip taken out fails the spelling test.

#### `app_screen` takes `format: "png"`, drawn by `@ttylabs/screenshot` (SIG-1287)

An agent that has to judge layout, colour or alignment is better served by an image
than by runs of cells. `app_screen` answers one with `format: "png"`: an image content
part (`image/png`, base64) and the one status line of the text form, with no rows, and the
same `structuredContent`. The code is `src/drive/screenshot.ts`.

- **A format and not a tool.** The tool list stays at seven, the description grows by one
  sentence, and an agent already knows where the screen comes from. `app_keys`, `app_type`,
  `app_wait` and `app_resize` keep `text` and `styled` and refuse `png` (their schema does not
  list it, and one passed anyway is refused before the call sends anything, as every argument of theirs is): an image after every key is a cost nobody asked for, and the way to see the result
  of one is `app_screen` after it.
- **The adapter is a view, and it lives here.** `EmulatorGrid` is a `CellGrid` over an emulator
  because a `Line`'s `fg`, `bg` and `attrs` already are the canvas's colour numbering and
  `ATTR` bits, so `cellStyle()` builds a `Style` from them and a link from the emulator's table;
  `styleAt()` is `0` because the screenshot asks `cellStyle()` first. It is not in
  `@ttylabs/screenshot`: nothing else there takes an emulator, so it has one user and one
  home, and the package would take on a `@ttylabs/sigil/vt` import for it. When a second user
  wants it, that is where it moves.
- **A dependency, loaded on the first PNG.** `@ttylabs/screenshot` is in `dependencies` (pinned
  `workspace:*` like the others) and in `sigil.json`'s `external`, for the reason `@ttylabs/pty`
  is a dependency: `npx sigil mcp` has to work, and an optional peer is a second install step an
  agent cannot see the reason for. It costs about two megabytes of fonts in every install of the
  toolchain, which the ticket weighed and which is the price of the one tool that needs them.
  External rather than inlined because it reads its fonts from a directory beside its `dist/`,
  which an inlined copy would lose. It is `import()`ed inside `screenPng()`, so `initialize`,
  `tools/list` and every text call never read it.
- **The terminal's own size, the package's defaults.** No size, font or colour knobs: the image is
  `cols` by `rows` cells at the default font size, in the dark default colours with `env: {}` so the
  server's environment decides nothing and the same screen is the same picture everywhere. The
  cursor is not drawn, which is the screenshot package's rule. The screen is refused above 20,000
  cells (`MAX_SCREENSHOT_CELLS`, 200 by 100 and about 1,700 pixels a side; the cap is the
  tool's and not the package's, which allows far more): a 1000 by 1000 session would be a
  picture of 8,000 by 18,000 pixels, more than a client shows. A PNG at the cap took about 85 ms
  to draw. `scrollback` other than 0 with `png` is an error, since the image is the screen alone.
- **Tested** in `test/drive-screenshot.test.ts`: the emulator is fed bytes and the PNG is decoded
  with `@ttylabs/sigil/png`, for its size (a whole number of pixels per cell, and twice as wide
  for twice the columns), its blank-versus-drawn pixels, a palette background and a 24-bit one,
  the size cap, the adapter's wide cells and link, and one end to end over the protocol.
  Sabotaged by drawing every cell in the default style (the colour test fails), every cell as a
  space (the drawn, wide-cell and end to end tests fail), the cap out (the cap test fails), the
  attributes left out of `cellStyle()` (the inverse and adapter tests fail) and the scrollback check
  out (the end to end test fails). Inverse is the one that matters: many apps show a focus with it.

#### What a Windows session leaves running, measured (SIG-1289)

The promise that a program and whatever it started end with the session or the server was
measured on POSIX and only assumed on Windows, where there are no process groups to kill and no
signals to send a server, and the cases that would have checked it were skipped. They are
measured now, on GitHub's `windows-latest`, by `left()` and the shell cases in
`test/drive.test.ts`: a program starts a child of its own and the test asks
`process.kill(pid, 0)` of it once the session or server has ended (`ESRCH` is gone, on Windows
too), and kills what is still there. The first measurement printed each answer as a
`MEASURED` line; those are gone, and the figures stay here (how to read them again is at the end
of this entry). Runs 50391849105 (commit `a8b95669d`) and 50394558240 (`4cc7e94cd`) measured the first six rows with node 22, 24 and 26,
and run 50400579618 (`bc832854e`; node 24 job 155502048201, node 26 job 155502048221) the two
shell rows and the detached child:

| how it ended                                                  | the program | what it started |
| ------------------------------------------------------------- | ----------- | --------------- |
| `app_stop`, a program that takes the hangup                   | gone        | gone            |
| `app_stop`, a program that ignores it                         | gone        | gone            |
| `app_stop`, a program that ends and a child that does not     | gone        | gone            |
| stdin closed, a program that ends and a child that does not   | gone        | gone            |
| stdin closed, a program that ignores the hangup               | gone        | gone            |
| the server terminated outright (`TerminateProcess`)           | gone        | gone            |
| `app_stop`, `cmd.exe` holding a child that ignores the hangup | not asked   | gone            |
| stdin closed, the same                                        | not asked   | gone            |
| `app_stop`, a child started with `detached: true`             | gone        | **alive**       |

So **nothing was left, bar a child that detached, and no mechanism was added**: no `taskkill /T
/F`, no job object of our own, no native code. Every process was gone within the ten seconds
`gone()` allows. What ends them is what `@ttylabs/pty` already does, recorded in
`packages/pty/AGENTS.md`: a child under ConPTY shares the pseudoconsole's console with
everything it starts that stays on it, and `kill()` there -- the only half of `Session.kill()`
that reaches Windows, since `#signalGroup()` is a no-op -- closes that console, which ends the
processes on it. There are **two** things that end a child on Windows, and the first six rows
cannot tell them apart: the console, and **libuv's own job object**, which puts every child that
`child_process.spawn()` starts without `detached` in a kill-on-close job, so that a node
program's children die with it. The fixture is a node program, so those rows hold the child
either way. The two shell rows are what isolates the console: `cmd.exe` is not libuv, its child
is in no job, and it is gone all the same. Which of `kill()` and the console closing does the
work is still not separated -- the terminated-outright row has no `kill()` in it and leaves
nothing, which is the only thing said -- and a program that ignores the hangup is ended on
Windows by whichever comes first of the 1.5 s grace's `kill()`, node-pty's console-list kill
and Windows' own timeout for a console close (Node raises `SIGHUP` there). It is better than
POSIX in one respect: a **killed** server leaves nothing, where on macOS it leaves the program's
child (above).

What is **not** reached is a child that left both, and that is the limit on every platform: a
child started with `detached: true` is a session of its own on POSIX and, on Windows, has no
console and is outside libuv's job. It **survives `app_stop` on both** -- macOS locally, and
`alive true` on the run above (and on run 50394558240, node 22 job 155484222631 and node 26
job 155484222905). Which of the two it is outside on Windows is not separated either. It is not worked around: a program that deliberately leaves what started
it is outside what "ended with the session" can mean, and a job object of ours would be native
code. `should leave a child that a program detached` asserts the limit on every platform, so the
day something reaches it, that test says this entry is out of date.

The tests that stay POSIX-only say why. `by a signal` is skipped on Windows because
`child.kill('SIGTERM')` there is `TerminateProcess`: no handler of the server's runs, so nothing
about its signal handling could be asserted, and the killed-outright row is what stands in for it.
A stopped program's own exit is asserted on both: `SIGHUP` where there are signals and
`0xC000013A` (`STATUS_CONTROL_C_EXIT`, what a closing console ends a program with) where there
are not.

**`app_start` answered `pid: 0` on Windows, which this measurement found.** `Session.pid` was
read from node-pty when the answer was built, and node-pty on Windows learns it only once the
child has started (the shell case's pid at `app_start` was `0`). Nothing in the server uses it
on Windows -- `#signalGroup()` is the one reader and it is POSIX's -- but a test that signalled it
would have signalled `0`: the first version of the shell case did, and ended its own test runner
with no message. So the shell cases ask for the child's pid, which the child prints, and never
for the program's. #1240 fixed the answer: `Session.start()` now waits for the pid (see
"`app_start` waits for the pid where Windows has not named it yet" above), and `should answer the pid of the program it started` is what fails if it is `0`
again.

**The `MEASURED` lines are deleted (SIG-1297), and the assertions beside them are what stays.**
Five unconditional `console.log`s were how the table above was read off CI, and once its figures
were here they were noise in every local and CI run that said nothing a failure would not. What
fails if a platform one day leaves something behind is `left()`'s `toStrictEqual`, the shell
case's `survived`, the killed-outright case's `survived` on Windows and the detached case's own
assertion; a green run prints nothing. To measure
again -- a new Windows image, a new node -- put a `console.log` of what `left()`, `gone()` or
`alive()` answered back where it was, push, and read the Windows job's log with `gh api
--allow-escape-sequences repos/cb1kenobi/sigil/actions/jobs/<id>/logs`; it does not need to be
kept. Sabotaged
on macOS by taking the group kill out of `#signalGroup()`: the four cases with a child that
ignores the hangup fail (and the three signals and the second-signal case with them), where
`plain, stopped` passes, since its child ends on the hangup by itself. Not covered: a Windows
program that is neither node nor `cmd.exe` (Python, Go) holding a child. It was **not
measured, on purpose**: the two parents that were are the two the answer turns on, because
the `cmd.exe` row is a parent that is not libuv, whose child is in no kill-on-close job, and
it is gone all the same -- so a Python or a Go parent is that row's reasoning over again, with
the console (which they share with what they start) doing the same work. A fixture for one
would need that runtime on the runner and would measure the same mechanism. If a native parent
is ever seen leaving a child on Windows, that is a new row and this paragraph is wrong. Also
not covered: `cmd.exe` quoting for a path with a space, which the shell
case avoids by passing none.

### `sigil api`: an export of the installed runtime, looked up (SIG-1274)

"Which subpath exports `createResource`, and what does it take?" is the question an agent asks
most, with a hundred and thirty subpaths to ask it of, and the website answers it for whichever
version the site is on. `sigil api <name> [--json] [--comments] [--dir <dir>]` answers it for the
`@ttylabs/sigil` the app has: the specifiers that import the name, its signature out of the
entry's `.d.mts`, its JSDoc, and the sections of the README and `docs/` that show it as code.
`src/commands/api.ts` is the command and nothing else; `src/api/lookup.ts` is the lookup and
`src/api/surface.ts` is what reads the package.

- **The reader is one definition, and it moved here from the test.** `test/api-surface.ts` was
  the only thing that knew how to follow a name through the declaration chunks to the statement
  that declares it (the emitter writes `export { A, B }` with no `type` on either, so a value is
  told from a type only there), and how the README's headings, imports and fences say which
  subpath a name is documented for. The ticket asked for exactly those two facts about an
  installed package, so they are `src/api/surface.ts` now and the test imports them, binding the
  workspace's `packages/sigil` where they take a directory. What stayed in the test is what only a
  test asks -- `runtimeNames()`, which imports the built entry, `registryImports()`, and
  `isDecided()`/`isTypeDecided()`, which say whether a name is documented, imported by a copied
  component or allowed with a reason. A function that reads a package takes its directory and
  nothing there reads the workspace's. `should read the runtime with the reader the surface test
  uses, and not a copy of it` holds the identity, and the 52 cases of `api-surface.test.ts` and
  `api-surface-types.test.ts` pass unchanged over the moved code, which is the sabotage that
  matters: they are what says the move changed no answer.
- **The documentation half records where a name was found, and does not decide anything new.**
  `attribute()` takes an optional map and records the section each `add()` came from, which is
  why `documentedSections()` can only report a name under the subpaths `documentedBySubpath()`
  already reports it under; `should read the runtime with the reader...` asks it of every pair.
  A section is the heading's own blocks and not its subsections, with the fence's info string
  kept (`Block` gained `info`) so a code block comes back as the fence it was. Sections are
  ordered by how often the name appears in them, a heading that writes it as code (`` `name` `` or `` `name()` ``) or is nothing else counting a hundred, with page
  order breaking a tie. A heading that merely contains the word does not count: "A text area" is not about `text()`. That is a ranking and not a claim: the attribution under it is the test's
  heuristic, which reads a README by headings and imports, and a section it did not attribute is
  one the answer does not list.
- **Which package answers, and the answer says.** `resolveSigil()` resolves `@ttylabs/sigil` from
  `--dir` or the working directory with `createRequire()`, so it finds what the app's own imports
  find, `NODE_PATH` included -- and then from the toolchain's own `import.meta.url`, since the
  package is the toolchain's peer. `package.source` is `project` or `toolchain` and
  `package.version` is what that copy's manifest says. The answer for the wrong version is the one
  failure the reader cannot see, which is the whole reason the version is in the report whatever
  the format. A test that wants the fallback clears `NODE_PATH`: under `pnpm` it names the
  workspace's `node_modules` and finds the runtime from any directory.
- **Values and types, grouped by binding.** The lookup asks every entry's declarations for the
  name and groups the entries by where the name is _declared_ (`declaredOrigins()`), so `Button`
  on `./components` and `./components/button` is one declaration with two subpaths, and `Layer`,
  which `./canvas` and `./style` declare separately, is two answers. A name that is a value and a
  type of one spelling is a value, as the test reads it. `./internal/*` answers nothing: it is
  for the toolchain and outside semver, and an agent that imported what it found there would break
  on the next release. Every public name had a signature when `lookup()` was run over all 1,582 of them, and 167 had no JSDoc: a field that is not known is `null`, as `sigil check`'s report writes it, because the serializer refuses `undefined` and the first version of `--json` failed for exactly those 167 (found by review; `should write null for what a declaration has none of` is the regression test). Thirty exports are declared in the chunk under another name -- the bundler's `run` is exported as `runPrompt` -- and a signature written with the local name under the exported one reads as the function to call, so `declaredAs` says so and the text form repeats it. A one-line JSDoc is trimmed of the space the comment margin leaves.
- **The signature is the declaration without its comments, unless asked.** An options interface
  documents every member, and the JSDoc of a type with forty of them is a page. The doc of the
  declaration itself is its own field, and `--comments` keeps the members' inside the signature.
  Cut by the parser's comment offsets rather than by a pattern over the text, back to front, so a
  `/**` in a string literal type is left alone.
- **A name that is not exported is a failure with an answer.** The text form throws a `CLIError`
  (exit 1) and a format returns `{ ok: false, error, suggestion }` with `process.exitCode` set,
  as `check` does for a failed check: a thrown error leaves through the serializer's error form
  and takes the body with it. The suggestion is `nearMiss()` from `@ttylabs/sigil/suggest` over
  every public export, so a transposition or a case slip is named, and a name with nothing near
  gets none rather than a wrong one. The name is echoed through `escapeControls()` because it is argv and a stderr is a terminal.
- **`--dir` is a request for that directory, and the working directory is not.** From the working directory a miss falls back to the toolchain's copy and the answer says so; a `--dir` that resolves nothing is an error, since it reads as a typo and the fallback would answer for a package nobody named. A package installed without its README or `docs/` answers from its declarations with no sections. A declaration file that cannot be read is a crash and not a `CLIError`: it is the package or the reader that is wrong, and that is what a crash is for.
- **One function answers, and the command and the tool are two doors onto it (SIG-1353).**
  `src/api/answer.ts` takes a question (a name or a subpath, where to resolve from, whether to keep
  member comments) and returns data -- `{ ok, name, package, declarations }`, `{ ok, subpath, import,
  exports, package }` or a miss `{ ok: false, error, suggestion }` -- and renders the text form. `sigil
  api` presents it in a format; the `api_lookup` tool of `sigil mcp` returns the text and the same
  document as `structuredContent`, and a miss as an `isError` result. The tool has `name` and
  `comments` and no `dir`: it resolves from the server's `--cwd` or the directory it started in, and
  from the toolchain's copy where there is none, so a tool a client may call with any string cannot be
  pointed at an arbitrary directory. It imports `answer.ts` when first called, because that pulls in
  `oxc-parser`, a native binary a server that only drives programs has no reason to load.
  `should answer for the copy the server was started in, as the command does` in `api-tool.test.ts`
  holds the two to one answer.
- **An argument that is `.`, starts with `./`, or is `@ttylabs/sigil[/…]` is a subpath, and an export name never is one.** `sigil api
  ./components`, `@ttylabs/sigil/components`, `.` and `@ttylabs/sigil` list what that entry exports:
  each name, whether it is a `value` or a `type`, and the first sentence of its JSDoc, sorted by name.
  The listing is built from the same `declaredExports()`, `declaredOrigins()` and `written()` the name
  lookup uses, so a listing and a lookup cannot disagree about what a name is. A bare `components` is
  not a subpath, since it is a legal export name and answering it as one would make `sigil api State`
  depend on whether a subpath of that spelling exists; `./internal/*` answers nothing, for the reason a
  name there does not. A subpath that is not one exits 1 with the nearest, as a name does. `--comments`
  does nothing to a listing.
- **A signature drops the bundler's suffix where that cannot make two types read as one.** The
  `Element$1` in a signature is the declaration bundler's: the runtime chunk imports `Element` from
  the element chunk as `Element$1` because the chunk's own `namespace JSX` declares an `Element`, and
  `HostProps$1` is a second type the bundler kept apart from `HostProps`. `withoutBundlerSuffixes()`
  in `lookup.ts` drops a suffix only for a name the chunk itself declares or imports (so the
  `"US$5"` of a literal type is left alone), and only where the bare name is not also declared or
  imported at the top level of that chunk, is not written in the signature itself, and the signature
  the chunk holds one suffix of it (not only this signature: `Foo$1` and `Foo$2` in two signatures are
  still two types), and never the name the signature is the declaration of, so it agrees with
  `declaredAs`. A stripped name is read as what the source called it, which is a global if the source
  spelled a global (`Element`); that is the limit of the rule and not checked. Of the seven signatures the ticket named, `jsx`, `Children`, `JsxFactory` and
  `RefProps` read `Element` now; `HostProps`, `cellStyle` (`Style$1`) and `JSX` (`type Element =
  Element$1`, which would read as an alias of itself) keep theirs, and that is the rule working and not
  a gap. Display only: the declaration file is not rewritten, `declaredAs` is untouched, and the
  decision is read from the text without comments so `--comments` does not change what is dropped.
- **`documentedSections()` is read once per process, per package directory and version.** About 65 ms,
  and `sigil mcp` answers every `api_lookup` from one process. The cache is in `lookup.ts` and not in
  `surface.ts`, whose reader stays pure for the test that holds the runtime to it; the key is the
  directory and the manifest's `version`. A package edited in place is read as it was when the process
  first asked, which is the staleness a long-lived server accepts; a restart rereads it. A package
  replaced in place at a new `version` is the one case that is not accepted: `freshen()` drops the
  parsed declarations along with the documentation, since the declaration files change in the same
  upgrade and an answer that named the new version over the old signature is the failure this reader
  exists not to show. The fence item
  of SIG-1353 (`~~~` and four-backtick fences) was already done on `main` by #1313:
  `Block` carries `char` and `length` and `sectionText()` writes them back.
- **What it costs.** About 0.37 s on a warm cache for one name: every entry's declarations are
  read to say who exports it, and the documentation is read to say where it is shown. `oxc-parser`
  is a native binary, so the command is a placeholder with a `desc` and a `load`, as `check` is,
  and `sigil --version` pays nothing for it.

### The compile cache is the build's launcher, off by default (SIG-1347)

`"compileCache": true` in `sigil.json` makes `sigil build` write a launcher as the
executable, one that turns on Node's on-disk compile cache. It is `src/build/launcher.ts`, and what it writes
calls `module.enableCompileCache?.()`, with a directory it has checked on POSIX, then `await import()`s
the bundle, which is written beside it as `<name>.app.mjs`. The setting is read by `src/config.ts`,
passed by `sigil build` only, and acted on by `bundleOnce()`.

- **It is the build's and not a `Settings` flag.** `enableCompileCache()` caches the
  modules compiled **after** the call, and a built app's bundle is compiled when Node
  loads it, before `main()` has run a line. So nothing the bundle does can cache the
  bundle; a module that runs first can. The launcher is that module, and the executable
  has to be it because the manifest's `bin` names the executable and moving the bundle's
  name is the cheaper edit than moving the manifest's.
- **The key is top level, beside `crashes` and `locale`.** It says how the built app starts
  rather than how it is bundled. `build.compileCache` was the alternative and is a rename
  away; nothing else reads either.
- **Off, the output is the bytes it always was.** Not "the same behaviour": the same
  files. `bundleOnce()` names the bundle `bundleFile`, which is `entryFile` unless a
  launcher is wanted, and the launcher is written after every gate that can refuse the
  build, so a refused build leaves none. `compile-cache-launcher.test.ts` builds an app
  with the key absent and with `false` into one directory and compares them, and the same
  app was compared to a `main` build by hand (identical, map included).
- **The location is Node's default, and on POSIX it is checked before it is named (SIG-1400).**
  Node checks no owner and no mode on `os.tmpdir()/node-compile-cache`, and validates an entry with
  unkeyed CRC32s. The uid is only part of a subdirectory's name. So on a shared `/tmp` another user
  could create the directory first and plant bytecode that runs as whoever runs the app, root
  included. This entry used to say the call names no directory, a reason that did not consider a
  second local user. With `NODE_COMPILE_CACHE` unset, the launcher now creates the directory with
  mode 0700 if it is absent and passes it to `enableCompileCache()`, so what was checked is what is
  used, only if all of these hold. Otherwise the app runs without a cache, and says nothing.
  - `os.tmpdir()` belongs to this user or to root, and nobody else can write it unless it is
    sticky. Whoever owns it, or can write it without the sticky bit, can rename ours away.
  - The directory is a real directory (`lstat`, so not a link), this user owns it, and neither group
    nor others can write it.
  - Every entry in it whose name ends in `-<uid>`, which is what Node will use, is a real directory
    this user owns. Node's name for it holds a hash of V8's that nothing exports, and
    `enableCompileCache()` returns the parent and cannot be undone, so every such entry is read
    rather than the one. Its mode counts only where group or others can get into the parent: a umask
    of 002, the default on several Linux systems, makes Node create it 0775, and refusing that inside
    a 0700 parent would give those users a cache that is written once and never read.
- **What the check costs and does not cover.** A median of 0.3 to 0.4 ms for the check itself and
  about 0.2 to 0.3 ms on a whole start (Node 24.18.0 and 26.15.1, 300 interleaved rounds, load 14 to
  31 on 18 cores). The two builtins are taken with `process.getBuiltinModule()`, so the launcher has
  no import it did not have. A second user on the machine gets no cache. Nor does a user with a
  umask of 002 whose directory npm, pnpm or an app built before this created first: Node makes it
  0775, the launcher refuses it, and it stays so until the temporary directory is swept. Tightening
  its mode would trust what is already in it, and a directory name of sigil's own would give up
  Node's default location. Not covered: a directory above `os.tmpdir()` or a
  link `TMPDIR` goes through that somebody else can change, ACLs, files left in a subdirectory that
  was writable by others and has since been tightened, and a directory named by
  `NODE_COMPILE_CACHE`, which is the person's own choice and is left to Node. An app built before
  this keeps its old launcher until it is built again. Windows names no directory, as before: its
  temporary directory is in the user's profile. Another user was never made to test it: the tests
  set modes on their own directories and fake the owner inside the launched process.
- **The default location is kept.** `NODE_COMPILE_CACHE` and `NODE_DISABLE_COMPILE_CACHE` keep
  working, and npm 11 and pnpm 12 use the same directory. An explicit path is passed only when the
  first is unset, since it would override it. Under `sudo -E` with the user's `TMPDIR`, root now
  uses no cache rather than leaving root-owned files in it. An XDG cache directory was the other
  candidate, refused on three counts: Node never prunes its cache (this machine holds the trees of
  three Node versions side by side), so an XDG location would want a sweeper that understands Node's
  layout; the launcher would have to resolve the directory before the cache is on, which loads
  `paths.ts` uncached; and the temporary directory is at least one some systems sweep. No cleanup
  code is written, deliberately.
- **A `FAILED` status is not looked at.** An unwritable directory is an app that starts
  as it did, and `?.` is for a Node without the function (`engines` says 22.19, which has
  it). The call does not throw.
- **`sigil package` ignores it.** A binary has its own runtime and a Node single
  executable embeds one script and cannot `import()` a second, so the packaged bundle is
  built as it always was. It is not an error to have it set in a package's `sigil.json`,
  because the file is one for both commands -- but it is a **warning** (SIG-1354), one, naming the
  key and the reason, written and counted with the rest and carried in `--json`'s `diagnostics`.
  `compileCacheIgnored()` in `launcher.ts` is the one sentence both commands print. A refusal was
  the alternative and is the wrong shape for a shared file: it would make `sigil package` fail
  for an app whose `sigil build` is the thing that wants the key. Only `--runtime node` is
  tested for real (`package-command.test.ts`): the output holds the binary and nothing else, the
  binary runs, and no `<name>.app.mjs` is in it. `bundleApp()` gets `form: 'cjs'` from
  `package` and never `compileCache`, so `launched` is false by two routes.
- **`sigil check` says it only where the file shows the app is packaged (SIG-1364).** `check`
  cannot know which command comes next, so a warning on every `"compileCache": true` would be
  wrong for the app whose `sigil build` is the thing that wants the key. What the file can
  show is a `package` section naming a `runtime`, a `target` or an `out`, which only `sigil
  package` reads, and `unusedCompileCache()` in `_inspect.ts` says the `package` sentence for
  that and nothing else. The `--bin` sentence is never said by `check`: `--bin` is a flag and
  is in no file. (`check --bin` does name it, and is not asked: the contract is "the file shows
  it", which is one rule; the flag is a follow-up if it is wanted.) It is a **warning**, because
  a report has two severities and a warning is the lower, and a note would be a third. It is
  called from `checkConfig()`, so it is part of what `check` reports and counts in the summary
  and in `--json`'s `diagnostics`, and it is `compileCacheIgnored()`'s own diagnostic rather
  than a second spelling. An app that builds with the launcher and also packages gets the warning
  on every `check`, as it does on every `sigil package`; that is the cost of saying it where
  the evidence is. An empty `package` section, or a list-less `target`, is not evidence.
  It is said beside the output-directory error, which is raised after the file was read, and not
  beside a refusal of the file itself (an unreadable file, a runtime or target that is not one, an
  update check that cannot be baked, a feature the schema does not declare): those leave the
  `catch` with that one error, and the warning is back once it is fixed. Reading `package.out`
  and `compileCache` as evidence does not make `check` a reader of them in `sigil-json.md`'s
  "Read by" lines, as `sigil package` reading `compileCache` only to warn does not.
  `check.test.ts` asserts it is said for each of the three keys and not for no section, an empty
  section, an empty target list, the cache off, or no cache setting.
- **It pays, and the launcher does not eat it.** Measured on the startup suite's built
  sigil app, warm cache, interleaved, 200 rounds each, load 2 on 18 cores: `--version`
  30.57 ms off, 29.50 ms with the launcher (0.965), 29.24 ms with the same app and
  `NODE_COMPILE_CACHE` set from outside (0.957); `--help` 41.33, 38.43 (0.930) and 38.44.
  So the launcher's extra module costs nothing measurable beside setting the variable from
  outside, which is the best the cache can do. The first run after a
  build writes the cache and costs about 3 to 7 ms more (`--help`, 41 to 45-48 ms, three runs).
- **Every test and probe that runs a built app with it on points `TMPDIR`, `TEMP` and `TMP`
  at a `tempDir()`**, and takes `NODE_DISABLE_COMPILE_CACHE` away where it means to test the
  cache (the suite sets it to `1`, SIG-422); `cacheEnv()` in `compile-cache-launcher.test.ts` is
  that, with the reason. The leaks job is what notices one that does not.
- **An executable of the app's own (`--bin`) is never a launcher.** Its entry would be imported
  by another module, so `import.meta.main` is false and `import.meta.url` is not
  `process.argv[1]`: an entry that guards on either runs nothing and exits 0. The setting is
  ignored for it, with the same warning as `sigil package`'s (SIG-1354). The executable is in the build's
  file list (`BundleResult.chunks`, `--json` `files`) as the launcher, beside the bundle.
- **`--no-clean` leaves what an earlier build wrote.** Turning the setting off over an earlier
  launched build leaves `<name>.app.mjs` behind, harmless. A refused `--no-clean` build over a
  launched one used to unwind the bundle it had just written and leave the **old launcher**
  importing a file that was gone (`ERR_MODULE_NOT_FOUND` on the first run; reproduced with an
  unresolved import, SIG-1354). The launcher is written after every gate, so no gate could remove
  it. `bundleOnce()` now removes the executable's path just before it writes a launched build,
  so a build that does not finish leaves no executable at all -- which is what a refusal already
  left when the executable was the bundle itself and the write overwrote it. (A symlink at the
  executable's path is replaced by the launcher, where an unlaunched build writes through it; the
  removal is of the link, and nothing it pointed at is touched.) One `rmSync()`
  covers every later refusal and a write that fails partway, where adding the launcher to each
  `undo()` would not cover the second. `compile-cache-launcher.test.ts` is the regression.
- **What the app's own code sees with the launcher on is documented and not handled.** Measured
  on Node 26.15.1: code the bundle puts in its entry module sees `import.meta.main` `false` and
  `import.meta.filename`/`url` of `<name>.app.mjs`, where it saw `true` and `<name>.mjs`;
  `process.argv[1]` is the file that was run either way, through a symlink too; a lazily loaded
  command module sees `false` and its chunk with the launcher on or off. Handling it would mean
  the launcher faking the entry (`process.argv[1]` is already right, and `import.meta.main` is not
  something a module can be told), which is a worse promise than a sentence on the page. The
  generated entry and `main()` read neither, so a sigil app is unaffected; the table is in
  `sigil-json.md`'s `compileCache` section.
- **Cache growth is as recorded above.** Node never prunes its cache and nothing here does; the
  ticket that asked to revisit it (SIG-1354) was told to leave it.

### The task guides are demos, and a guide quotes them (SIG-1273)

Eight short guides sit beside the long ones in `packages/sigil/docs/` -- a list with a detail
pane, a form that validates and saves, loading data, a command that prompts and shows progress,
settings in a config file, a confirm before a destructive command, testing a screen and an update
check -- and each one's code is a demo under `demos/guides/`, so a guide cannot go stale the way the
skill's async section did while `createResource()` was already published. Three checks keep the
two one thing, none of them in `guides.test.ts`: that file replays a scaffolded app, `$` line by
`$` line, and a task guide is not one. `demos/guides/` is the one directory organized by the guide
a demo serves rather than by the subsystem it is about, because the guide is what the demo is for and
the set is checked as a set.

- `demos.test.ts` runs every demo. `01` to `03` are `runApp()` screens, so each is on the list of
  demos that refuse without a terminal with the runner's own line and exit `1`; `04` to `06` walk a
  tour with the failure the guide is about in it, so each names that one stderr line.
- `task-guides.test.ts` reads each guide's blocks as excerpts. A non-`console` block is headed
  `// demos/guides/<file>` and has to appear in that file line for line, indentation aside, the rule
  `EXCERPTED` in `guides.test.ts` already holds `full-screen-apps.md` to. A `console` block is a
  transcript of `$ node demos/guides/...` lines and is replayed, stdout then stderr, as `guides.test.ts`
  reads one. A demo with no guide, or a guide with no demo, fails.
- The same file drives the demos. The three screens are mounted on a test terminal -- which is what
  `@ttylabs/sigil/testing` is for, and the only way the guide's own claim ("this is what runs") is
  true of a screen -- and the commands are run as processes, because each starts its own tour when it
  is imported. That is also why a screen exports `App` and starts itself only when node was told to
  run the file: `import.meta.main`. Node added it in 24.2.0 and 22.18.0, so `engines` (`>=22.19.0`)
  does **not** cover it: on 23.x and 24.0 to 24.1 it is `undefined` and a screen demo draws nothing
  and exits `0`. CI runs the newest 22, 24 and 26 and cannot see that, so `test-a-screen.md` says
  which versions the check needs, and points at the `sigil new` split, which works on all of them.
  `engines` was left alone: tightening it to `^22.19.0 || >=24.2.0` would refuse an install over a
  demo. The `process.argv[1]` against `import.meta.url` it replaced did nothing through a symlink,
  which is any `/tmp` path on macOS, and printed nothing at all.

Two choices worth keeping. A **text field takes the letter `q`**, so the form's test leaves with
Ctrl-C and `130` where the list and the table leave with `q` and `0`; it is the test that said so,
by hanging on a `q` the field swallowed. And the update check's demo shows the declaration, the
quiet piped run and the message, and not a notice: a notice needs a release to find, and a test
that fetches is the failure `packages/sigil/src/updates/AGENTS.md` records not making. What it
checks instead is the thing that makes the check safe to leave on, that a piped run fetches nothing
and writes no cache file.

They are flat files in `docs/` and in `GUIDE_SLUGS`, not a `docs/recipes/` directory: the website
builds `llms.txt` and the sidebar from `GUIDE_SLUGS`, and a file outside it is a page nobody links.
Which group of the sidebar a guide is in is `START_SLUGS` and `REFERENCE_SLUGS` in
`website/src/lib/nav.ts` -- **Start here**, **Guides** and **Reference** (SIG-1358) -- and a guide in
neither is a Guide, so a new one needs no edit there to appear.

**They get no replay of their own (SIG-1358).** `guides.test.ts` replays a scaffolded app, and a
task guide is not one: each guide's code is already a demo that `demos.test.ts` runs, and
`task-guides.test.ts` holds every excerpt to the demo line for line, so a second run of the same
code would test the replay and not the guide. The update check's notice is the one claim a demo
cannot show, because a piped run fetches nothing, so `updates-auto.test.ts` seeds the cache of the
guide's own declaration (a `githubChecker()` and the brew `message`) and asserts the line `main()`
writes is the line `update-check.md` prints. It sits in `packages/sigil/test/` because the helper
that names the cache file, `cacheFileName()`, is internal and the test imports it from `src/`; it
is not exported for the sake of one test.

**A test that reads the focus through an effect moves it once between frames (SIG-1362).** The form guide's test
once sent `shiftTab, 'Al', tab, 'x'` in one `press()` and read the screen at the end, and
failed once on macOS under load with the email's error showing where the test expected none.
The cause was not the input layer: `shiftTab` is one chunk and one write, so no `ESC` was ever
split from its `[Z`. It was the form. `touchOnLeave()` is an effect on the router's focus, and the
app's frame loop runs it, so four keys that go email, name, email in the time between two frames
are seen as the focus never having moved, and the email is never "left". A frame timer that fires
between two of those keys runs the effect with the focus on the name, touches the email, and the
next frame draws its message. Measured by pressing `shiftTab` and waiting 100ms of real time
before the rest of the keys, which fails the old test every time. So the answer for a test is not
a retry and not a longer wait but a `frame()` after every key that moves the focus: Tab out of the
empty name, Shift-Tab back (which does leave the email, so it says so), then each run of typing. "Typing in a field is not leaving it" is its own test, over a form whose email is still
untouched, because the flow above cannot keep an untouched email once it has been left.
`ESCAPE_TIMEOUT` was not touched. Since SIG-1371 the effect is gone: `touchOnLeave()` hears every move from `onMove()` on the ring's `current`, so a leave and a return within one frame now touch the field, and a test of that no longer needs a frame between the keys. The frames stay, because they are what the test reads the screen through.

### The `sigil.json` guide is the one copy of the settings reference, and a test holds it to the reader (SIG-1359)

Every key `readSigilConfig()` accepts is documented on one page, `packages/sigil/docs/sigil-json.md`,
which the website renders at `/docs/sigil-json` (`GUIDE_SLUGS`). Before it the only account was the
cli README's `## Configuration`, which the site links on GitHub and does not render, and the generated
reference lists flags only -- so a setting that is not a flag was on no page of the site, `compileCache`
(SIG-1347) among them.

- **Where it lives is `packages/sigil/docs/`, for the reasons the native addons guide gives
  (SIG-1264).** That directory is the only one the website reads guides from, `@ttylabs/sigil`
  ships it, and a skill links only to files its own tarball holds, so the `sigil-cli` skill names
  the page by its installed path, `node_modules/@ttylabs/sigil/docs/sigil-json.md`. The README's
  `## Configuration` was about 220 lines and is now a paragraph, a small example and a link: a
  README that kept the per-key prose would be the second copy this was written to avoid. The one
  thing in it that was not a key's account, "What the shake reads", moved to the page as a section of
  its own, and the places that pointed at the README for it (`config.ts`, `shake.ts`, the shake entry
  of this file) point at the page.
- **A key added later is kept from being missed by `test/sigil-json-guide.test.ts`.** The reader's
  keys are `CONFIG_SCHEMA`'s, which it validates against, `FREEFORM` (the one key whose value is a
  free-form object, `features`, SIG-1367), and `FIELDS`', which picks a section's keys
  out of the file; `FIELDS` is exported for the test and typed explicitly (isolated declarations
  refuse an inferred export), and the test holds the two to each other first, because a key in one
  and not the other is accepted by half of the reader. Then the page has to have one `###` section
  headed by each key as written in the file and no other, each section's `Type:` has to be the
  schema's (`boolean`, `string`, `string[]`, or the choices), and each says a `Default:` and a
  `Read by:` naming the commands the test's own table says read it (written out from the command code,
  so a page that names another reader fails against it). Every `jsonc` block has to be a file the
  reader accepts with every leaf a known key -- the reader drops an unknown one silently, which is
  what the page warns about -- and with a runtime, targets and update check the commands accept.
  Every dotted name in a code span has to be a key, and every `--flag` in one a flag the commands
  declare. It is read, not run: what a key _does_ is pinned by the tests of the command that reads
  it, and the page's prose about it is held by review. Sabotaged eight ways, each failing the
  assertion that names it: a key added to the schema and `FIELDS` and not the page, one added to
  the schema only, `compileCache`'s heading removed, `build.shake`'s type changed to `string`, a
  misspelled key in a sentence, a misspelled key and a runtime of `deno` in an example, and a wrong
  reader on a section.
- **`sigil build` and `sigil package` point at it from their own examples**, through
  `SIGIL_JSON_GUIDE` in `_inspect.ts`, which is `NATIVE_ADDONS_GUIDE`'s shape and for its reason: the
  site address is whole at 80 columns where the repository's is not, and the generated reference
  turns it into a link on the site. The test runs both help screens at 80 columns. Getting started
  links the page from "Build it" and "Where next", and `packages/sigil/README.md` lists it.
- **What the page deliberately leaves to another.** The account of a native addon is
  `native-addons.md`, and the page names `build.addons` and `build.external` and links it. It does
  not list every flag of a command, which the reference does, only the flags that beat a key and the
  two places where a flag cannot (`--out` against its own default, and the off-only pair
  `--no-shake` and `--no-sourcemap`).
