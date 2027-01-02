# `examples/` — deliberate decisions

These are the decisions about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing
anything in this area. The root `AGENTS.md` holds the rules that apply
everywhere and still applies in full.

## Deliberate decisions — do not "fix" these

### A gallery of full-screen apps, in both template syntaxes (SIG-275)

`demos/` shows one idea per file and wires every interactive one by hand, and
until this directory existed no file in the repository used JSX or the `ui` tag
outside a test fixture. `examples/` is where whole apps are written the way an
app author writes them: the TUI counterpart of shadcn's blocks. Both template
frontends are first-class, which was Chris's call: JSX compiled by a build, and
the `ui` tag run by plain `node`.

- **One workspace member per example.** Each has its own manifest declaring
  `@ttylabs/sigil` as `workspace:*`, so it resolves the package by name through
  the `exports` map the way an app outside the repository does -- which is
  `demos/`'s reason for being a member, and it keeps the **root** manifest free
  of workspace dependencies, which is what keeps turbo's global hash empty (root
  `AGENTS.md`, "`inputs` is half of a task hash"). Per example rather than one
  `examples/` member because an example is a unit somebody copies: its manifest
  is the app's manifest, a JSX example needs a build of its own and a `ui`-tag
  one needs none, and a shared member would make every example's build one
  build. `examples/*` in `pnpm-workspace.yaml` is the whole of the wiring.

- **The contract, which `packages/cli/test/examples.test.ts` reads.** An example
  is `examples/<name>/` with:

  | Path                    | What it is                                                                                                                                                                                                                                     |
  | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `package.json`          | `"name": "@ttylabs/example-<name>"`, `"private": true`, `"type": "module"`, `@ttylabs/sigil` as `workspace:*`                                                                                                                                  |
  | `src/root*.{tsx,ts,js}` | One per syntax: `root.tsx` for JSX, `root.ui.ts` (or `root.ts`/`root.js` in a `ui`-only example) for the tag. Each exports `App(): Element`, taking no props, and `stylesheet: string`                                                         |
  | `src/ui.{ts,js}`        | The entry Node runs unbuilt, when there is a `ui`-tag root; with `src/index.ts`, an entry is `process.exitCode = await runApp(App, { sheets: [stylesheet] }).exited`, with whatever other option the app needs (`settings` turns the mouse on) |
  | `bin`, `scripts.build`  | A JSX example only: `"build": "sigil build"` and exactly one `bin`, which is what it builds to                                                                                                                                                 |
  | `test/`                 | Tests of the example's own, which vitest picks up as a project named after the package                                                                                                                                                         |

  `App` reaches the app it runs under through `useApp()`: `input` for the router
  and `exit()` to end it. Every example quits with `0` on `q` and with `130` on
  Ctrl-C, and both are `runApp()`'s own: `quitKey` is a fallback, so a text field
  that takes `q` keeps it (SIG-308). `hello` still binds `q` itself, which is
  redundant now and runs first; an example that needs `q` for something else
  passes `quitKey: false` where it calls `runApp()`. Piped,
  with no terminal on both ends, an entry is refused the way `runApp()` refuses:
  exit `1`, nothing on stdout, one line on stderr. There is no `src/start.*`,
  and the contract test fails if one comes back. `examples/system-monitor`
  (SIG-291) follows this contract too, as every example does.

- **An example where `q` is a letter says so in two places, and the contract has no
  third (SIG-755).** The contract above says every example quits on `q`, and an
  example whose line editor has the focus from the first frame has no `q` to press.
  It is held to the contract in two halves, each in a different file, and both are
  needed:

  - **`appOptions`**, an export of the module its two roots share (`chat.ts`,
    `shell.ts`), is what the example hands `runApp()` besides its sheet:
    `quitKey: false`, and `keyboard: true` where the line wants Shift-Enter. It is
    spread by `src/index.ts`, by `src/ui.ts` and by `mount()` in the example's own
    `test/app.test.ts`, so the two entries and the tests that run the app cannot
    disagree about it, and a new option is one edit. What it deliberately leaves out
    is whatever an entry reads from argv: `mouse` is `--mouse`'s, passed beside it.
    It is typed as the literal it is (`{ quitKey: false }`), so a test or an entry
    that spreads it keeps `false` rather than `boolean`.
  - **`QUIT`**, a table in `packages/cli/test/examples.test.ts`, keyed by example name
    and holding the keys that end it, for the contract's own tests. The default is
    `['q']`, and a row replaces it: `chat` is `/exit` and Enter, `cloud-shell` is
    `exit` and Enter. A row is a **command the line runs**, not a key it binds, because
    the contract's other half -- `useApp().exit()` ending the app with `0` -- is what
    the row proves. Ctrl-C needs no row since it is `runApp()`'s in every example,
    and Ctrl-D is not in the contract: `runApp()`'s default `quit` leaves it to the
    editor (SIG-749), so the example's own `entry.test.ts` covers it. The harness
    mounts the root without `appOptions`, which it cannot know, so the table is what
    stands in for them; an example added with a line editor and no row fails its own
    quit test by typing `q` into the line.

  The two are written separately on purpose and have one cause: `appOptions` is what
  the app does, `QUIT` is how a generic harness is told. An example that needs the one
  needs the other.

- **The root module is `root`, never `app`, `main`, `cli` or `index`.** All four
  are names `sigil build` looks for an entry under (`ENTRY_NAMES` in
  `packages/cli/src/build/discover.ts`), and a second entry candidate beside the
  real one is the ambiguity `sigil new` already refuses to scaffold: delete
  `src/index.ts` and the build would quietly start bundling a component as an
  app. `src/ui.ts` is not a candidate either, for the same reason.

- **What the twins share lives in a module neither of them is.** `root.ui.ts`
  runs unbuilt, so a `.tsx` anywhere in its import graph is a module Node cannot
  load -- the first version imported `ITEMS` from `root.tsx` and failed exactly
  that way. `src/common.ts` holds the data and the stylesheet. `src/ui.ts`
  spells the schema out a second time for the same reason: `src/index.ts`
  imports `root.tsx`. The twins are the same elements, signals and handlers in
  the same order, not the same lines, and neither file says otherwise.

- **The JSX build is `sigil build`, per example.** It dogfoods the toolchain on
  the shape of app the toolchain is for, and it type-checks: an example that
  builds has passed its own `tsc`. Two devDependencies are load-bearing.
  `@ttylabs/cli` provides the bin, and pnpm writes that shim even when the
  target does not exist yet -- measured by moving `packages/cli/dist` away and
  reinstalling -- so a fresh clone, which installs before it builds, works.
  `typescript` is what the build's type gate resolves **from the app**; without
  it the gate is skipped with a notice rather than failed, so an example that
  dropped it would build unchecked. Both pinned, which `pinned dependencies` in
  `packages/cli/test/cli.test.ts` now asserts for every example manifest it
  finds.

- **The root build task's `inputs` already describe an example, and one that
  type-checks `test/` has to say so.** `turbo run build --dry-run=json` reports
  `package.json`, `tsconfig.json` and every file under `src/` for
  `@ttylabs/example-hello#build`, depending on `@ttylabs/cli#build` and
  `@ttylabs/sigil#build`, with `hashOfInternalDependencies` still empty. A cache
  hit restores `dist/` whole: deleted and rebuilt, it came back as 34 chunks and
  a working bin. What the root list does not cover is a `test/` directory that
  the example's `tsconfig.json` includes, because `sigil build` type-checks with
  that file -- `packages/cli/turbo.json`'s case exactly. Such an example needs a
  `turbo.json` of its own repeating the root inputs plus `test/**`, and
  `should hash everything an example's type check reads into its build` fails
  until it has one, and `should let no package override drop a root build
  input` asks every example build as well as the published ones. `hello` is
  that case: it includes `src` and `test`, as an app `sigil new` scaffolds
  does, so `examples/hello/turbo.json` exists and a test edit rebuilds it.
  The directories are not the files. That test asks that each `include`
  directory has something hashed under it, and a file the compiler pulls in
  from outside those directories is invisible to it -- the `.d.mts` a `.mjs`
  import brought into `@ttylabs/cli`, which a walk of the specifiers never
  saw (SIG-1146). `sigil build` type-checks with that same `tsc` over
  `tsconfig.json`, so `should hash every file that a sigil build compiles`
  asks `compiledBy()` of every example build and of every other task whose
  command runs `sigil build`. Flags stay in the check, because `typeCheck()`
  reads the app root's `tsconfig.json` whatever `--out` or `--no-sourcemap`
  was. Every part of the chain has to be that command. A flagless `pnpm exec`,
  `pnpm`, `npx`, `bunx` or `yarn` may stand in front of it, and a `[dir]`
  argument builds somewhere else. Anything else -- a `cd`, `env`, `pnpm -C`,
  `command`, a script that runs one -- is a directory this test does not
  reconstruct, and the test fails naming the task and the command (SIG-1176).
  An example whose build script the reader does not take for `sigil build`
  fails the same way, so one build cannot leave the set while the others still
  satisfy the length check. `@ttylabs/cli`'s build is `node src/sigil.ts build`
  and stays on the test that names that task.

- **`--version` answers the same from both entries, and only the unbuilt one
  says it.** `sigil build` bakes the manifest's version into the bin and
  fills it in where the schema declares no string (`generateBin()`), so
  `src/index.ts` declares none; `src/ui.ts` has no build to do that, so it reads
  `../package.json` itself, as a function the way the toolchain's own
  `version()` does. Without it, `node src/ui.ts --version` was an undeclared
  option and opened the app while the bin printed `0.0.0`. `should print the
  package version for --version` spawns every entry from its own directory,
  where there is no manifest, so a read against the working directory fails
  rather than passing because the test stood in the right place. A literal
  `'0.0.0'` would still pass while the manifest says the same: catching it
  needs a copy of the example at another version, outside the workspace, where
  `@ttylabs/sigil` does not resolve.

- **Every example with a build joins `pnpm test`'s build filter by name.** The
  smoke test spawns the built `bin`, so a build the filter skipped is a bundle of
  whatever the source used to be. By exact name, for the reason the packages
  are: a glob that matches nothing exits 0. `should name every example that has a
  build` reads `examples/` and fails for one left out. An example with no
  `build` script is a `ui`-tag one and is not named, since naming it would build
  nothing.

- **Whether a bundle is current is not asked by modification time, because that
  answer is wrong.** The first version compared `dist/hello.mjs` against the
  newest file under `src/`. Measured: touch `src/root.tsx` without changing it,
  run `pnpm build`, and turbo reports a correct cache hit and leaves `dist/`
  alone -- so the bundle is ten seconds older than a source file it is exactly
  right for, and the check would fail after every `git checkout` and back. A
  stale bundle is prevented where it is made instead: `pnpm test` builds first,
  the filter test keeps every example in that build, and `src/**` is in the
  hash. `pnpm --filter @ttylabs/cli test` builds nothing, so a missing bundle
  fails naming the two commands that make it, root `pnpm build` or
  `pnpm --filter @ttylabs/example-<name> build` -- `pnpm build` from
  `packages/cli` is the toolchain's build and leaves the bundle missing. That
  package's script was not given a build of its own: it runs inside root
  `pnpm test` too, after the build the root filter already did.

- **The smoke test runs in-process for behaviour and spawned for the entries,
  and the entries are driven with keys.** `runOnTerminal({ stdin: true })`
  (SIG-309) makes a child's stdin a terminal as its stdout already was, so a
  spawned entry can be typed at; before it, `runOnTerminal()` faked `isTTY` on a
  child's output and never wrote to its stdin, and `createInput()` refuses a stdin
  that is not a terminal, so the harness could only mount a root in-process. That
  half is still the one that walks the whole app: each root is mounted over
  `createTestTerminal()`, walked with Tab, quit with `q` and with Ctrl-C, and has to
  leave the alternate screen, show the cursor and put raw mode back -- raw mode
  being the one thing a spawned child cannot report, which is why it stays here.
  Where an example has more than one root, all of them have to draw the same first
  screen -- the claim the two syntaxes rest on, one IR behind both, checked on a
  real app. Each root is run with `runApp(App, { detect: false, sheets, terminal })`
  -- the runner the entries use, so the harness mounts nothing its own way --
  and the codes asserted are the ones `exited` resolves. The entries are what
  the in-process half cannot see, so the built `bin` and `src/ui.*` are each
  spawned twice. Piped, they have to show `runApp()`'s refusal exactly: exit `1`,
  nothing on stdout, the refusal's own line on stderr (matched by its wording, so
  an entry dying of something else with a `1` is not mistaken for it), and no
  stack. And with a terminal on stdin and stdout, `waitFor()` the first frame,
  press `q`, and the process has to exit `0` with nothing on stderr, no stack, and
  the alternate screen and the cursor given back -- the real `main()`, the
  schema, and the capability queries going out unanswered, none of which the
  in-process half runs. An entry that exits `0` piped has stopped refusing, and
  fails. The built one is
  the only check that `sigil build` produced a bundle that loads. The spawn helper and `STACK` moved out of
  `demos.test.ts` into `packages/cli/test/spawned.ts`, one definition for both.
  It lives in `packages/cli` for `demos.test.ts`'s reason: it needs `dist/`.

- **A `--mouse` flag is tested at the entry, by what the entry writes to the
  terminal (SIG-522).** Every example's own tests mount `App` under `runApp()`
  and pass `mouse` by hand, so the one line that reads `argv.mouse` into
  `runApp()` was run by nothing: deleting it left the suite green over an app with
  no mouse, and so did making it `true`. `test/entry.test.ts` in the git client and
  the log browser spawns the built `bin` and `src/ui.ts` -- two schemas that spell
  the flag separately -- over a terminal on stdin, presses `q` after the first
  frame, and reads the bytes: with `--mouse`, `?1002h` and `?1006h` are written and
  `?1002l` and `?1006l` come after them; without it, neither enable is. Bytes
  rather than a spy on `runApp()`, because a spy passes for an entry that handed
  the option to something else. Sabotaged for both, in both entries: the line
  removed fails the `--mouse` test and the line made `true` fails the other, one
  failure per entry each time and none from the neighbouring tests. The `bin` test needs
  the example built, and says which command makes it. An example that adds the
  flag adds the file.

  SIG-594 made that sentence a check and finished the set. `should test the mouse
  from the entry, when the entry turns it on` in `packages/cli/test/examples.test.ts`
  reads `src/index.ts` and `src/ui.*`, comments stripped, and fails for an example
  whose entry says `mouse` at all -- the `--mouse` flag, or a `mouse` option handed
  to `runApp()` in any spelling -- and has no `test/entry.test.ts` reading
  `screen.mouse` and, where there is a `src/ui.*`,
  that file too, since it spells the flag separately from the bin. The second half
  of the trigger is there because the dashboard, the settings screen and the
  visualizer have no flag and the same unrun line. Every example that turns the
  mouse on has one now: the editor (the flag), and the three above (always on, so
  the test asserts the mode as well as the fact: `true` is `?1002h` and not
  `?1003h`, `{ motion: true }` is `?1003h`, and each is handed back). The same
  files check that the positional reaches its provider, which was the other half of
  the entry nothing ran: `dir` for the editor, the visualizer, the git client and
  the file manager (whose file has that and nothing else, it having no mouse),
  `[file]` for the log browser, each run from a directory that is not the one it is
  given, so the screen can only show the argument. Sabotaged per line: each `mouse`
  option removed, made constant and changed in mode, and each positional dropped,
  fails exactly the test written for it.

  The positional is guarded the same way (SIG-617). `should test each positional
  argument from the entry, when the entry declares one`, beside the mouse guard
  and reading the same `entrySources()` -- `src/index.ts` and `src/ui.*`, comments
  stripped -- walks each `args: [...]` literal for what it declares (an object's
  `name`, or a format string, with `<>`, `[]` and `...` taken off, so `'[file]'` is
  `file`) and fails for an example that declares one without a
  `test/entry.test.ts` holding an `it` **titled with that word**, such as `should
  open the dir it was given rather than the working directory`, and an `argv` it
  passes, and the `ui` twin spawned too. The `argv` and the `ui` twin are sanity
  checks, which the entry test's own mouse tests satisfy as well; the title is what
  carries the guard, and comments in the test file are stripped before it looks,
  so a test commented out is a test removed. The title is how a test says which
  argument it is for, and it is the guard's limit as well: it finds a test that
  claims the argument and cannot find one that claims it and does not pass it, so
  a title and a body that disagree are a review's to catch, not the suite's. The
  reader is source text and so cannot see an `args` that is imported or spread; the
  guard's own tests pin it over each spelling it reads, and over the five examples
  that really declare one, so a reader that stopped matching fails rather than
  letting every example through. Every example that declares a positional had its
  test already from SIG-594; the guard's first run found none missing, and removing
  or retitling any of them fails it, as does adding an `args` to an example with no
  entry test, which was measured on the log browser and on the settings screen.

  What is copied into each entry test is the spawn, first frame and `q`, and that
  is a decision and not an oversight: an example is a unit somebody copies, with
  its tests beside it, as SIG-522 left it. It is not that nowhere else would work:
  `packages/cli/test/examples.test.ts` already spawns every entry over a terminal,
  and a table beside its `KEYED` would cover both entries of every example with no
  copy -- at the cost of the tests leaving the example, and of a new example owing
  a row there instead of a file. A loose file in `examples/` is not an answer:
  the root vitest config makes one project per example directory, rooted in that
  directory, so a file beside the directories is neither a project nor a test
  the suite runs. What _was_ copied, and is not now, is reading which mouse
  modes the run turned on: SIG-616 published that as `Screen.mouse` in
  `@ttylabs/sigil/testing`, which the tests read the way `alternate` is read -- on
  after the first frame, off after `q` -- instead of searching the child's bytes
  for `ENABLE_MOUSE_*` with `indexOf`, each file carrying its own. The bytes said
  the sequence was written; the screen says what state it left, which is the claim
  ("handed back") the byte search could only approximate by ordering. The copies
  of the harness have drifted a little (the size of the terminal, `it` against
  `it.concurrent`); nothing depends on either.

- **Vite does follow an example's `tsconfig.json`; vitest's module cache is what
  made it look as though it did not (SIG-312).** The first version of this entry
  said vite ignored the tsconfig: with `jsxImportSource` set to `react`, to a
  package that does not exist, and with the file deleted, `root.tsx` still
  compiled against sigil and every test passed. That was measured and it was
  true, and the cause it was put down to was wrong. Vite 8.2.2 hands the file to
  rolldown's `transformSync` along with a tsconfig resolution cache, which finds
  the nearest `tsconfig.json` above **each file** and reads its `jsx` and
  `jsxImportSource`; `vitest@5.1.0` adds nothing of its own, and neither the root
  config, the package's config, a plugin nor `projects` sets an import source.
  Measured with vite alone, `createServer().transformRequest()` over
  `examples/hello/src/root.tsx` fails with `Failed to resolve import
  "react/jsx-dev-runtime"` once the tsconfig says `react`, and a scratch
  directory with `jsxImportSource: "from-tsconfig"` compiles to
  `from-tsconfig/jsx-dev-runtime`.

  What hid it is `fsModuleCache`, on by default since vitest 5 and stored in
  `node_modules/.vitest-cache`. A transform is cached under a key made of the
  module's id, **its content**, and the config (plugins, resolve, the config
  files' own text); the tsconfig is in none of those, so editing the tsconfig
  alone leaves `root.tsx` byte for byte what it was and the cached output, built
  against whatever the tsconfig said when the cache was written, is served. Same
  tree, `--fsModuleCachePath` pointed at a fresh directory each time: the original
  tsconfig passes; `react` fails with `Cannot find package 'react/jsx-dev-runtime'`;
  `no-such-pkg` fails the same way; **no tsconfig at all** fails too, because
  without one the default import source is `react`. Pointed at a **warm** cache,
  `react` passes against the original's output, and the reverse holds: restoring
  the tsconfig over a cache written while it said `react` keeps failing, which is
  the same hole read from the other side. A cold cache, as on a fresh clone or
  CI, therefore checks the line, and a warm one checks it only when `root.tsx`
  itself changed.

  The decision is that the harness keeps what vite does and does **not** override
  the import source, and the line is guarded by a read that no cache can answer
  for. Pinning `oxc.jsx.importSource` in a vitest config would make the
  in-process twin agree with the build by construction, and would make a wrong
  tsconfig invisible to it for good, which is the opposite of the ticket. The
  build overrides the line on purpose (`packages/cli/AGENTS.md`, "JSX compiles
  against `@ttylabs/sigil`"), so what it checks is not the line but the type
  gate: set to `react`, `sigil build` fails with `TS2875`, and `pnpm test` builds
  first. That gate does not catch every wrong source, though: a package that
  resolves but whose JSX runtime has no types passes `tsc` silently, because
  `tsconfig.base.json` set `noImplicitAny: false` when this was measured, which turned off TS7016 and
  TS7026 (SIG-1121 turned it on, and that was not re-measured against the stub), and the build overrides the import source so it builds too (reviewed
  with a stub `untyped-jsx` package). Only the tsconfig read below caught that
  case then; with the flag on `tsc` probably reports it too, which has not been measured, and
  the read stays either way. So three things guard it, each from a different side: that gate, a cold
  vitest cache, and `should name sigil as its JSX import source` in
  `examples.test.ts`, which reads each JSX example's `tsconfig.json` (following a
  relative `extends`) and asks for `jsxImportSource` of `@ttylabs/sigil` and a
  `jsx` of `react-jsx` or `react-jsxdev`. That read is the one with no cache in
  front of it. Sabotaged: `react`, no tsconfig, and `jsx: "preserve"` each fail
  it. `guides.test.ts` also fails for `examples/hello` when the line changes,
  because the guide quotes `compilerOptions` whole, but only for that example.

  Not done, and the option that is left: a `defineCacheKeyGenerator` in a plugin
  (the `configureVitest` hook) that adds the nearest tsconfig's text to the key
  of a `.tsx`, which would make the in-process mount itself honest on a warm
  cache. It is not taken here because the hole is vitest's rather than this
  harness's -- every tsconfig setting is invisible to the cache the same way, for
  every project in the workspace -- and a key that follows an `extends` chain
  halfway is worse than a documented gap. When a transform seems to ignore a
  tsconfig, `rm -rf node_modules/.vitest-cache` first (or `vitest --clearCache`).

- **`runApp()` runs every example, and `start()` is gone.** Until SIG-276
  landed, each example carried a hand-wired `start()` shaped like the runner,
  so that moving onto it would be one line per caller. It was: the entries and
  the harness now call `runApp()`, the root components lost their props for
  `useApp()`, and `src/start.ts` was deleted. Two things changed on the way. The
  piped answer is the runner's refusal -- exit `1` and a line on stderr --
  rather than `start()`'s line on stdout and `0`, which was Chris's decision on
  SIG-276: a refusal a script can detect is worth more than a `0` that says
  nothing happened. And an entry sets `process.exitCode` itself, because
  `runApp()` resolves a code and leaves the process's alone.

- **The harness and the guide wait for frames with `frame(app)`, and the polling
  is gone (SIG-309).** A frame is drawn on the renderer's clock rather than once
  per key, and `settled()` -- poll the screen until it stops changing for two frame
  periods -- was the harness's answer while nothing said when the next had
  landed. It cost about 70ms a mount, had three tests of its own for the stalls it
  had to survive (a poll that ran before a frame already due, a window restarted
  after a stall), and was a guess about a clock the renderer owns. `frame(app)`
  from `@ttylabs/sigil/testing` paints one now, so there is nothing to wait for
  and nothing to guard; the helper, its tests and the reasoning are under
  "Typing into a spawned program" in `packages/sigil/src/testing/AGENTS.md`, and
  `QUIET_MS`, `FRAME_MS`, `until()` and the three `settled()` tests went with it.
  `mount()` still calls it once, so a first screen that includes what an
  `onMount` wrote is the one the twins are compared on; that call is not load
  bearing for either example today (removing it fails nothing, since both set
  only a focus, which is a background colour and invisible at level 0), and it is
  there for the first example whose mount draws something.

- **The guide quotes the example rather than being replayed.**
  `packages/sigil/docs/full-screen-apps.md` sits beside `getting-started.md`,
  where an app author finds guides and where the package README links them. It
  cannot be replayed the way that one is -- its app is JSX, which Node will not
  run from source, and its transcripts open a screen that waits for keys -- so
  every code block is headed `// <path>` and has to appear in
  `examples/hello/<path>`, which `guides.test.ts` asserts: `ts` and `tsx` line
  for line, because oxfmt re-indents a fragment inside a fence, and `json` by
  value: a non-empty object that may leave out a top-level key but never part
  of one, so `compilerOptions` is quoted whole and `extends` and `include`,
  which place the example in this repository, are left out. The first rule was
  a plain subset, which let `{}` or a dropped `jsxImportSource` pass. An unheaded
  block fails, because the guide says every file it shows is an excerpt; only
  `console` is exempt. `json` rather than `jsonc` because oxfmt gives a `jsonc`
  fence trailing commas `JSON.parse()` refuses. The testing snippet used to be
  a loose fragment nothing ran, so it is `examples/hello/test/hello.test.ts`
  now, quoted whole, and the suite runs it as the example's own project. The
  example's tests are what make the quoted code code that runs. That test pressed
  after a 50ms wait for the first frame and read after another, on the claim that
  the first row takes the focus in `onMount`, after the first frame, so keys
  pressed before it reach no row. **Re-measured under SIG-309, and that half does
  not hold:** `onMount` runs synchronously at the end of `render()`, `hello`'s
  focus exists before any frame, and a key pressed straight after `runApp()`
  counts. What does lag is the screen, by one frame tick -- so the test now has
  one `frame(app)`, after the keys, and none before. The first one it used to
  have was removed rather than kept as a ritual, and the sabotage that puts it
  back fails nothing, which is the evidence it was never load bearing.

- **An example is an inline project of the root vitest config, and it has no
  config of its own (SIG-1209).** `projects` names `packages/*` and one inline
  project per directory under `examples/`. A glob of `examples/*` used to find
  those projects, and it also matched `examples/AGENTS.md`, which vitest refused
  as a config file rather than skipping it; `!examples/*.md` was that glob's
  exclusion. There is no glob now, so a markdown file beside the directories is
  not read as a config. Each project sets `extends: false` and adds only the
  timeout-report setup file, the one `packages/sigil` defines, so a test in an
  example that times out prints the same lines a package's does. The report is
  the root run's. An example's own `test` script is `vitest run` with no
  config, so a vitest started in the example directory prints only the limit.
  That was accepted: no example gains a config it does not otherwise need, and
  CI runs the root. An inline project does not consult a config file in the
  directory, which is what `resolveDirectoryConfig` did for the glob, so the
  static test fails when an example directory holds one of the twelve
  `vitest.config.*` or `vite.config.*` names vitest 5.1.2 searches for. Its root
  is the example directory, which is what a directory project had, and its name
  is the manifest's. The decision is recorded with what vitest 5.1.2 actually merges,
  under "A test that timed out says how long it really took" in
  `packages/sigil/src/testing/AGENTS.md`.

- **Sabotage, against the first harness: fifteen, none survived, one caught by
  the build rather than the suite, and one test written before the pass.** Dropping the example from the
  build filter, a throw in the JSX body, the two twins disagreeing by one
  letter, no `dispose()`, no `input.stop()`, no `q` binding, a ranged
  devDependency, a `test/` the tsconfig includes but the hash does not, a guide
  excerpt drifting by two words, a wrong package name, the projects glob without
  its `.md` exclusion, a missing bundle, and a non-TTY path that throws: each
  fails the suite. A wrong `jsxImportSource` is caught by `sigil build`'s
  `TS2875`, for the reason above. Removing the Ctrl-C binding would have
  survived the first harness, which only quit on `q`; the Ctrl-C test was added
  for it before the pass, and the binding's removal fails it. `start()` is gone
  now, so the `dispose()` and `input.stop()` sabotages are the runner's to keep,
  and its own suite does.

- **Sabotage, after the move onto `runApp()`: ten, none survived.** An entry
  that exits `0` piped, unbuilt and built; a root that ignores `q`, in either
  syntax; a root that takes props; an entry that throws, which exits `1` but
  prints a stack; an entry that writes to stdout before refusing; an entry that
  exits `1` with some other error line; the twins disagreeing by one letter; and
  a `src/start.ts` left behind. Each fails the suite.

- **Sabotage, after review round 1: ten, none survived.** `settled()` put back
  to counting polls, and its window cut to half a frame; `src/ui.ts` without its
  version, and with one that disagrees with the manifest; the guide's test
  pressing a different key, its `tsconfig` naming `react`, and either block
  losing its heading; the example's `turbo.json` deleted, which the type-check
  hash guard catches, and missing `sigil.json`, which the override guard now
  catches for examples. A missing bundle fails with the message above.

- **Sabotage, after review round 2: eight, none survived.** `settled()` with
  neither stall guard, with a fixed sleep of the round-2 length (110ms), with
  `QUIET_MS` halved, and without
  the restart (the delayed-arming test); the guide's `tsconfig` as `{}`,
  without `jsxImportSource`, and naming `react`; and `src/ui.ts` reading
  `package.json` from the working directory.

- **The system monitor's keys are fallbacks, and that is what SIG-308 was
  built to prove (SIG-308).** The monitor put its keys on the root's `onKey` --
  reached only by bubbling from a focused element, and under a text field, which
  is the one place `q` has to be a letter -- and so it focused the process table
  on mount, again after the filter, and again after the kill dialog, so that
  _something_ was focused. Those three `focus()` calls are gone: the keys are
  `input.fallback()`, which a focused field outranks and which runs with nothing
  focused, and `q` is not the monitor's at all but `runApp()`'s `quitKey`. The
  filter hands the focus to nothing on Enter and on Escape. `Escape` stays an
  `onKey` on the root because it is the field's own key (abandon the filter), and
  it is only meaningful while the field is focused. One behaviour moved, and it is
  better: with the filter focused, Up, Down, PageUp and PageDown now reach
  the table, because the field does not take them (it does take Home and End, as
  cursor motion), where the old handler returned early for everything but Escape.

  The footer's `q quit` is the runner's -- lower case and through `__`, like every
  description the framework lists, so it is the line the monitor wrote and now
  translates -- and it is last because the runner registers it after the body. Removing the focus-first workaround also removed a side effect nobody had
  named: the footer sized itself from the root's laid-out width, which does not
  exist at the first draw, and was cut to a guess of 80 until the focus moved --
  the mount-time `focus()` was what moved it. It reads `app.terminal.width` now,
  which is there at the first draw. Still not re-asked on a resize.

- **The full-screen budget's workload lives beside the system monitor, in
  `stress/`, and is not part of the example (SIG-290).** `stress/app.js` is the
  monitor's screen built from `DataTable` and the four live charts.
  `stress/machine.js` is a seeded machine with a thousand processes that move on
  every reading. `stress/monitor.js` feeds the same machine to the monitor's own
  `App` through `SystemContext`, so the monitor and the screen above are
  measured on one input. `stress/measure.js` is the harness and
  `stress/benchmark.js` the script run by hand. `--only` names one of its four
  workloads, `charts` and `table` being the two halves of `stress` (SIG-818). `test/stress.test.js` holds the
  counts to ceilings, and it runs as the example's own project.

  **The monitor draws with the shipped components, and it costs what its stand-ins did
  (SIG-383).** It was written before `DataTable` and the live charts and drew with a
  `LiveChart` that rebuilt a chart every tick and a `ProcessTable` that was a pool of
  padded strings, and it waited for SIG-378 and SIG-379 to make the components cost
  what those did. Both landed, the stand-ins and `stand-ins.js` are deleted, and the
  monitor is a `DataTable`, a `Sparkline` per core and per network row over a
  `Series` each, a `Gauge` and a `LineChart`. Measured as of SIG-383, on node
  26.10.0 on an Apple M5 Pro (macOS), the load average 5 to 20 from other agents,
  `stress/benchmark.js --only monitor`, five runs of each with the stand-ins
  checked out beside it and interleaved:

  | the monitor, 200 by 60  | stand-ins            | components           |
  | ----------------------- | -------------------- | -------------------- |
  | frame, p50              | 2.51 to 2.68 ms      | 2.48 to 2.84 ms      |
  | frame, p99              | 3.57 to 4.88 ms      | 3.17 to 4.16 ms      |
  | bytes a frame           | 6.0 KiB, 6.3 at most | 5.9 KiB, 6.3 at most |
  | allocated a frame       | 6.5 MiB              | 7.1 MiB              |
  | GC, of the frames' time | 5 to 6%              | 3 to 4%              |
  | tree                    | 251 elements         | 549 elements         |

  The figure that decides the ticket is the frame, and it is level: the ranges
  overlap and the components' p99 is lower. The step is 0.03 to 0.06 ms for both, so
  the whole reading is in the frame. An interleaved run of six, on a quieter
  machine, was 2.51 to 2.71 ms against 2.55 to 2.72. The first runs of the day on
  a load of 39 were 5.0 against 4.6 ms and are not used. Not level, and not part of
  the ticket's definition of done: **allocation is 9% higher** (6.5 to 7.1 MiB) and the
  tree has 298 more elements. The third was the bytes written when a reading arrives
  every frame: paced at 30 a second the components wrote 131 to 141 KiB/s against 93 to
  110, and at 60, 300 to 317 against 248 to 287, and it was recorded as the table's.

  **It was not the table's, and it was not what the components write either: it was the
  charts filling (SIG-1256).** Frame after frame the two write the same, 6.0 and 5.9
  KiB with 2,419 and 2,391 cells painted, and that is a pair of readings taken with every
  chart's history full. A paced run starts with it empty, and the stand-ins drew a
  history from the left, so they wrote one column a reading until it filled while the
  components draw it from the right edge, newest last -- so every reading shifts the whole
  row, which is the difference recorded below as the port's. Read off a screen model of
  the frames, per row of the screen and over the first hundred and fifty readings, the
  table's rows (from row 20 down) changed 22 to 44 cells a frame in both trees, and the
  charts' rows (1 to 16) 2 to 37 for the stand-ins and 29 to 101 for the components. After
  nine seconds of readings the history is full, a chart that is full shifts as much in either,
  and two pairs of runs wrote 6,154 and 6,152 bytes a frame, then 6,259 and 6,205, with 1,464
  to 1,526 cells changed above row 20 against 1,473 to 1,504, and 895 to 944 from row 20
  down against 894 to 910. The monitor keeps 120 readings, which is four
  seconds at 30 a second and two at 60, and the stress workload's charts keep 200, which is
  nearly seven: so four of the five seconds of a run at 30 were the monitor's fill and two of the
  five at 60. `benchmark.js` takes `--warmup` for that, 8
  seconds by default, and `--warmup 0` is the figure the entries before this one took.

  Re-measured with it, as of SIG-1256, on node 26.15.1 on an Apple M5 Pro, the load
  average 3.7 to 30 from other agents (three of the ten runs were taken at the top of that, and
  are the ones that dropped frames), `stress/benchmark.js --only monitor`, five runs of each
  with the stand-ins checked out beside it, interleaved, over one `dist/`:

  | the monitor, 200 by 60             | stand-ins        | components       |
  | ---------------------------------- | ---------------- | ---------------- |
  | paced at 30, KiB/s written         | 162 to 178       | 170 to 176       |
  | paced at 60, KiB/s written         | 300 to 356       | 300 to 353       |
  | paced at 30, no warm-up            | 102 to 110       | 132 to 141       |
  | paced at 60, no warm-up            | 284 to 287       | 316 to 317       |
  | frame, p50 (five runs, no warm-up) | 2.58 to 2.76 ms  | 2.55 to 2.81 ms  |
  | frame, p99 (the same five)         | 3.71 to 4.55 ms  | 3.37 to 5.78 ms  |
  | bytes a frame                      | 6.0 KiB, 6.3 max | 5.9 KiB, 6.3 max |
  | allocated a frame                  | 6.5 MiB          | 7.1 MiB          |
  | tree                               | 251 elements     | 549 elements     |

  The low figures in the warmed rows (300.4, 300.0 and 332.1) are the runs that painted 49
  to 55 frames a second of 54 to 59 readings, which is a late frame carrying two readings
  and not a different screen; the rest are 352 to 356 and 349 to 353. The un-warmed rows are not noise:
  the same 110.2 KiB/s came out of three of five runs, because the machine is seeded
  and the fill is what it is. The frame rows are the five runs taken before the warm-up
  was added, on a load of 3.6 to 9, and one of the components' was 4.10 ms at the p50 and
  15.21 at the p99 with nothing changed; the five after it ran from a load of 4 to 30 and
  read 2.50 to 4.66 ms against 2.56 to 5.00 at the p50, which is the machine. A
  `DataTable` alone, `--only table`, three runs on a load of 4 to 7: 3.2 KiB a frame
  (3.5 at most), 95.5 to 96.9 KiB/s at 30 and 186.9 to 187.6 at 60, 656 elements, 5.6
  MiB allocated a frame, a p50 of 1.67 to 1.72 ms. Where those bytes go, and why they
  are the floor, is under "A live table writes the cells that changed" in
  `packages/sigil/src/components`. The monitor reads once a second, so what a person's
  terminal receives is one frame a second of the same 6 KiB either way.

  **The `tree` line no longer says what the frame did.** It read 92 changed and 112
  restyled for the stand-ins, which rewrote an element a row. It reads 0 to 3 changed
  and 0 restyled for the components, with 1,600 cells painted a frame: a `DataTable`
  and a `Sparkline` write their text in place, which the settle does not count (the
  table alone is 0 and 0 on the stress workload, and 2,000 cells). So `changed` and
  `resolved` are a count of elements marked, and a screen built from components that
  do not mark them reads as quiet. `cells` and `bytes` are what the frame drew.

  **The port is not a copy, and what differs is the components'.** Every behaviour
  `test/app.test.js` pins is the same, and these are not: the sparkline and the line
  chart draw the history from the right edge, newest last, where the stand-in drew it
  from the left; the memory gauge fills its row with the figure at the right where the
  stand-in's stopped 26 cells short; the table has a pointer (`❯`) before the current
  row and a scrollbar (drawn when every row fits, too), its header's sort arrow is a cell
  of its own (`CPU% ▼` where it was `CPU%▼`), and a click on a heading sorts, which
  `USER` and `RSS` do too and `s` never reaches, as does a digit once the table has the
  focus. The footer says `sorted by` for every one of them, written by the table's
  `onSortChange` for a click and a digit and by `s` itself, and not by an effect,
  which would run a frame late and replace a theme or a refusal said in between. A third click clears the
  sort to pid order. The table keeps its cursor through a filter that empties it, where the stand-in went back to
  the first row. A narrow screen drops `NAME` before the other columns, the table's
  rule, where the stand-in wrapped. The NAME column compares with
  `localeCompare()`, as `sortProcesses()` did, where the table's own order is by code
  unit and sends `\u00e9lan` after `zeta`. The current row is still reverse
  video with nothing focused, which is a rule in the monitor's stylesheet
  (`.sigil-list-row.is-current`) because `DataTable` draws that only while it has the
  focus and the monitor's keys are fallbacks. The cursor stays on a row position when
  the rows re-sort -- `DataTable`'s `follow` is `false` by default -- so `reselect()`,
  `scrollTop()`, `sortProcesses()` and `pushHistory()` went with the stand-ins, and
  the table is handed the filtered processes in pid order because its sort is stable
  and the pid breaks a tie. `should keep processes that tie in pid order` in
  `app.test.js` is what holds that: without the pre-sort two at 0.0% trade places
  with the order the machine reads them in.

  `stress/` sits beside `src/` so the contract above is untouched: none of it is
  a root, an entry or a `start`, and `src/` stays the app somebody copies. Why the
  budget is here rather than in `packages/sigil/scripts/`, what it measured, and
  why the suite holds counts and no time are under "A full-screen performance
  budget" in `packages/sigil/src/renderer/AGENTS.md`. That entry is about the
  renderer, and this directory only houses the workload.

- **An example asks "is this path under that one" through the published `isInside()`
  (SIG-1040).** An example is code people copy, and a copy of the answer is a copy
  of the rule SIG-1008 made one definition. `isInside(dir, target)` in
  `@ttylabs/sigil/paths` is _strictly_ inside, directory first, with no case
  folding of its own (Windows' `relative()` ignores case, macOS's does not); the file manager's and the disk usage's own question is the other way
  round and counts a directory as inside itself, so each keeps a function named
  `isWithin(child, parent)` rather than `isInside` -- the same name with the
  arguments swapped and the equal case flipped is the one thing a reader would
  take for a bug -- and its body is `resolve(a) === resolve(b) || isInside(b, a)`, so a trailing separator is still the same directory. The file
  manager folds case first, on Windows and macOS, which the published helper does
  not on POSIX and which is that example's own decision about its volumes. The
  editor's `shownPath()` used the question inline and asks `isInside()` directly,
  since a root is not inside itself and it shows that as the absolute path.
  `..x` is a name rather than the way up in all three, pinned by a test each.

- **Not done:** the focus highlight is a background colour, so at colour level 0
  (a pipe, `NO_COLOR`) nothing on screen says which row has the focus -- what a
  control shows at level 0 is SIG-278's question for every widget, and `hello`
  will follow its answer; the guide's console blocks are illustration, since a
  transcript of a full screen is not a thing to replay; and examples are not on
  the website, which is SIG-298.

### A settings screen and a login form (SIG-293)

`examples/settings`. The two blocks a web developer looks for first, and the
caller SIG-199's form controls were waiting for: a sidebar of sections, a radio
set, a slider, a switch, checkboxes and text fields, Save and Cancel over an
unsaved-changes state, and a login form in a dialog. It found three gaps, each a
ticket and each marked where the example works around it. How each answer below
was tested, and the sabotage pass, are in
[docs/history/a-settings-screen-and-a-login-form.md](../docs/history/a-settings-screen-and-a-login-form.md).

- **JSX alone, and built.** SIG-275 asked for the two syntaxes to be compared
  once and each later example to pick one; `hello` is the comparison and the
  system monitor picked the tag. A form is where JSX pays: a dozen controls whose
  props are spelled out each time, all of them checked by the build's `tsc`. So
  there is no `src/ui.ts`, the harness's same-screen check and unbuilt-entry
  checks do not run for it, and `--version` comes from the version `sigil build`
  bakes into the bin.

- **The ticket's open question: a field's error line is the form's, and the form
  is `@ttylabs/sigil/form`.** SIG-215 settled that a field does not own validation, and
  this is where it went. `createForm(initial, checks)` holds a `State` per field,
  which the control is handed and writes, and a `Computed` error per field from a
  check that is handed _every_ value -- so a check can be about two fields: the
  phone number is required only while SMS is ticked, and ticking SMS re-runs the
  phone's check. On top of those: `dirty`, `errors` in declaration order,
  `valid`, `commit()` for Save, `revert()` for Cancel, and `touch()`.

  Where it is shown is two places, and they differ on purpose. **Under the
  field**, a row reserved whether or not it says anything (`Problem` in
  `rows.tsx`, the row the prompts keep for theirs, so an error appearing moves
  nothing), blank until the field is _touched_ and from then on following every
  key, so a fix takes it away at once. **In the bar beside Save**, at once and
  whichever section the field is in: `Can't save: Phone: SMS needs a phone number`
  while the Notifications section is showing, with Profile marked `!` in the
  sidebar. A disabled Save with no reason anywhere on screen is the trap the bar
  exists for; a field's own line waiting is what keeps a half-typed address from
  being called wrong. Enter on a form that cannot be saved, and Enter in the
  login's password while it is invalid, touch every field, since a submit the
  form refused has to say why.

- **Touched is the focus leaving a field once, read off the router.** Not the
  first edit: `not an email address` after typing `a` is about a value nobody has
  finished. `touchOnLeave()` listens to `input.focus.current`'s moves (SIG-1371; it
  was an effect, which a Tab-Tab between two frames slipped past) rather
  than the field's own `onFocusChange`, because `TextField` owns that hook and
  refuses it in `props` (SIG-305's table).

- **Extracted, as `@ttylabs/sigil/form` (SIG-338).** The settings screen and the
  login dialog use different halves of `createForm()` -- one saves and reverts,
  the other only checks and submits -- which is evidence it is one shape, and the
  example imports it from the package now rather than from a `src/form.ts` of its
  own. It was not extracted at first because that is not evidence of the
  published API; what was settled, and why `Problem` and the dialog's Enter
  handling stayed here, is in `packages/sigil/src/form/AGENTS.md`. The
  `createForm` tests moved with it.

- **The sections are built once and hidden with `display: none`.** `Tabs`' rule
  for its panels: a hidden section is out of the focus ring, and keeps a field's
  contents and caret while another is showing. A `Show` per section would build
  each again on every visit.

- **Appearance is the first section, and the smoke test is why the order is
  written down.** The harness Tabs four times from the first screen and quits on
  `q`, and a text field keeps a typed `q` (SIG-308) -- so a screen that opened on
  Profile would put the fourth stop in a field and the quit into its value. It is
  also the right first section, and the reason is recorded so that a reorder
  knows what it is moving. The sidebar starts with the focus, so Down shows the
  next section: that is the `KEYED` entry the spawned run presses, waiting for
  `Pause all`.

- **The mouse is on in the entry**, because a settings screen is clicked as
  often as typed at, and `runApp()` leaves it off unless asked. The contract
  line above now says an entry may pass options.

- **The login dialog's buttons are `actions`.** Sign in carries `disabled` over the
  form's validity and an `onPress` that runs the sign-in, since the answer may be
  no and the dialog stays open for it; Cancel is an action with no value. It opens
  with `initial: 'body'`, on the user name (SIG-337). They were in the body with
  `actions: []` until then, because an action could not be disabled and a dialog
  with actions opened on a button. The form's state is made before `openModal()` --
  it is signals, and Sign in has to read it while the body is yet to be built --
  and the fields and `touchOnLeave()`, which holds a subscription, are in the `body`
  function (SIG-335), which the dialog's owner disposes with the buttons' own
  effects. Sign in is not marked `default`: the password field's `onSubmit` takes
  Enter first, and is what shows every error on an invalid one. The dialog used to
  borrow an owner as well -- it is opened from `onPress`, which has none, so its
  body was built under a branch of the Account section's owner and disposed when
  `result` settled, because the effect following the focus otherwise ran for the
  rest of the app, which was measured.

- **A derived `disabled` is a function handed to the button.** Save, Cancel, Sign
  in and the Account section's two buttons each take one --
  `disabled: () => !form.dirty.get()` -- which the control reads inside its own
  effect. It was a `follow()` helper that mirrored the condition into a `State`
  through an effect of the example's, five times over, until SIG-334 let a
  control's `disabled` be a `Computed` or a function.

- **The status line is cut with an ellipsis, never wrapped.** At 60 columns the
  SMS reason is wider than the bar, and the text wrapped: its second line drew
  over the key-help row under the height-1 bar, where the one blank the footer
  leaves between `tab` and `next` let the `m` of `number` through, as
  `tabmnext`. `white-space: nowrap` and `text-overflow: ellipsis`, and `should
  cut a long status with an ellipsis rather than wrap it into the footer`.

- **No guard against a second sign-in while one is on its way.** The fields take
  `busy` as their `disabled` and the button follows it, so nothing can submit
  twice; the guard was written and deleted for surviving its sabotage.

- **The tests pin a box-drawing terminal through the environment.** The panels'
  borders, the list's pointer and the sidebar's marks come from
  `unicodeSupported()`, and a Windows runner says ASCII, so `settings.test.ts`
  stubs `TERM` and `WT_SESSION` for every test and the screens it asserts are the
  same on every runner.

- **Sabotage: twenty-three, two survived by design.** The list, and what each
  survivor was, is in the history file.

- **Not done:** saving anywhere but memory, which is the config module's and not
  this example's subject; a confirm before `q` quits with unsaved changes; the
  theme radio applying a theme; a level-0 cue for a focused text field, which
  SIG-278 records as the caret's cost; and a `ui`-tag twin.

### The git client (SIG-292)

`examples/git-client`: lazygit's shape -- files, branches and the log down the
left, a diff on the right -- staging files and hunks, switching branches, and a
commit message in a text area. What it settled:

- **The git client is both syntaxes on a real app, and the model is the module
  neither root is (SIG-292).** `hello` showed the twins on three rows; the system
  monitor stayed `ui`-only and its README left "a JSX version" for later. The git
  client is the first whole app written twice, and what made that cheap is where
  the line between the twins falls: `root.tsx` and `root.ui.ts` build the tree --
  the panels, the three `ListView`s and their rows, the pane, the footer -- and
  everything else is `createModel()` in `src/model.ts`, which both call from
  their body: the states, every git call, the keys, the dialogs and the toasts.
  The roots hand back the parts a key or the focus reaches through
  `m.attach({ diff, lists, panels })`. The diff pane is the library's `DiffView`,
  which both name, `<DiffView />` and `<${DiffView} />`, over the blocks the
  model builds; until SIG-367 it was a component in a shared module of the
  example's own, `src/diff-pane.ts`. So the twins are each about 140 lines and the
  model is the rest, and `should draw the same screen in every syntax` compares
  two first screens that hold three panels, three lists and a diff.

- **It runs real git, through a context, against repositories its tests make.**
  `GitContext` is the system monitor's `SystemContext` shape: `App` takes no
  props, so the directory git runs in and the environment it gets come through a
  context that a test provides and the entries default to the working directory
  (or the `[dir]` argument). Nothing is faked: `test/app.test.ts` makes a
  repository under the temp directory for every test, drives the client over a
  test terminal, and asserts on `git` itself -- `diff --cached`, `log`,
  `branch --show-current`, the files on disk -- not on the screen alone. Git there
  is told nothing about the machine: `GIT_CONFIG_NOSYSTEM`, a `GIT_CONFIG_GLOBAL`
  file of the test's own that sets `init.defaultBranch`, `core.autocrlf=false` and
  `commit.gpgsign=false`, an identity in `GIT_AUTHOR_*` and `GIT_COMMITTER_*`, a
  `GIT_CEILING_DIRECTORIES` at the test's temp directory, and every other `GIT_*`
  variable dropped. That is one list for four machines: a CI runner with no
  identity, a laptop that signs every commit, a Windows runner whose system
  config turns `autocrlf` on, and a `GIT_DIR` or `GIT_INDEX_FILE` a hook left in
  the environment, which would point git at the repository the tests are run
  from. `settle()` waits for the client's own git calls to finish -- the context
  is wrapped to count them -- rather than for a time, since a Windows runner
  spawns git several times slower than a Mac.

- **A test reads a toast off the screen, so the test mounts it to stay (SIG-696).**
  An action raises its toast when its own git answers, and then `act()` runs
  `refresh()`, several more gits, before `settle()` returns -- so the toast is
  read after the refresh, and a toast lasts 4,000 ms. On a slow Windows runner
  the refresh is longer than that: PR 704's Windows node 24 job read
  `would be overwritten` off a screen with no toast on it, the branch having
  correctly stayed `main`. Reproduced before the fix by making every git in the
  test's counted wrapper wait 1,500 ms: `Staged a hunk of a.txt` and `Staged
  a.txt` failed the same way, on a screen that showed the staged state and no
  toast. What it reads is what a user sees, so the answer is not to record the
  toasts raised instead; it is to make how long one stays something the test
  controls. `ToastTimeout` in `src/model.ts` is a context the model reads and
  passes to `showToast()` as `timeout`, `undefined` by default so every entry
  keeps the four seconds, and `mount()` provides `Infinity`. Not a longer
  default and not a bigger margin, either of which only moves the machine it
  fails on. The footer assertions, which a toast at the bottom right could
  cover, all still pass with a toast left up. The two `not.toMatch` ones in the dialog's
  footer test read a row the toast covers from column 71 on; the dialog's own
  keys end before that, but they were not shown to be absent beyond it. The git client's 76 tests, which
  `pnpm vitest run examples/git-client` counted at the time, all passed.
  `should still show what an action said when the refresh after it outlasts the
  four seconds a toast has by default` is the regression test: `slow(ms)` on the
  mounted client delays every git, it asserts the press really took longer than
  a toast lasts so a fast git cannot pass it for the wrong reason, and without
  the context it fails on `Staged a.txt` in both syntaxes. It delays each git 1,250 ms, which is
  about six seconds a syntax, and needs only the refresh to be over four.

- **Its temp directories are removed by the test file, not by a sixth
  `temp.ts`.** "The suite removes every directory it makes" in
  `packages/sigil/src/testing/AGENTS.md` keeps one identical copy of `tempDir()`
  per package, wired through each package's `setupFiles`. An example has no
  `vitest.config.ts` and adding one, a `test/setup.ts` and a copy of the helper
  for one file would be three files to say what an `afterAll` says. So
  `app.test.ts` records each directory it makes and removes them in an `afterAll`
  with `maxRetries: 5` and no catch -- the same removal, failing the file the same
  way -- which is the shape that entry leaves alone ("the sites that already
  removed what they made"). A second test file that makes directories is the
  point at which the helper earns its copy.

- **`entry.test.ts` quits the client only once its last git has answered, because
  a git still running is what held the temp directory on Windows (SIG-641).** The
  client runs `rev-parse` before it draws, and a test that waited for the first
  frame pressed `q` with that git in flight: `stop.abort()` kills it and the
  entry exits, and `close` on the entry says nothing about the git, which is a
  process of its own and can outlive its parent. A process in a directory holds
  it on Windows, so the `afterAll` removal answered `EBUSY` until `maxRetries`
  ran out (CI run 45050668271, node 22 on windows-latest, passing on a re-run).
  `git.exe` there can also be a launcher for a second `git.exe`, which killing the
  first does not end. The two non-repository tests now wait for the diff pane's
  note, which the client writes after its last git, and the repository test waits
  for the untracked file, which is after `status` and `for-each-ref` (`log` is
  skipped on an unborn branch).
  What is **not** measured is the process itself: nothing could be reproduced off
  Windows -- on macOS no git outlives the entry in fifteen runs of either entry,
  with or without the wait -- so the cause is the code path plus the CI record.
  The removal therefore lists the running `git.exe` processes, with their parent
  and command line, when it fails on Windows, so a recurrence names its holder in the failure rather than
  being retried away. Nothing here changes what the client does on `q` on Windows,
  which is to kill the git it started and exit; whether the shim's child is left
  behind there is a question for a Windows machine.

- **The contract tests run it in the repository it is developed in, and it only
  reads there.** `examples.test.ts` mounts every root in-process and spawns every
  entry from `src/` and `dist/`, with no provider, so the client runs against
  whatever checkout the suite is in: it presses Tab, `2`, `q` and Ctrl-C, none of
  which writes. Every git the client runs has `GIT_OPTIONAL_LOCKS=0`, so even the
  status read does not refresh the index and take `index.lock` from a `git commit`
  the developer is running beside the suite -- the setting editors that poll git
  use for that reason, and `test/git.test.ts` holds it, since nothing a test can
  see from a repository changes without it. What the contract tests see is
  whatever the checkout holds, which is why the `KEYED` entry for it waits for
  `checkout`, a word the footer shows once `2` has focused the branches whether
  or not the directory is a repository at all.

- **A root's cold import is paid in a `beforeAll()`, not inside a test**
  (SIG-565). The first `import()` of an example's root has vite transform its
  JSX and loads `@ttylabs/sigil` from `dist/`: 0.3 to 1 s usually, 4.9 s on a
  Windows runner of a passing main run, and past the package's 10 s
  `testTimeout` four times on one branch, in whichever test came first --
  "should export App", which asserts three properties of a module and was
  failing over the time taken to get it. Each example's `describe` now imports
  its roots once in a `beforeAll()` with a 30 s budget of its own, and the tests
  read the module from `load()`. A hang is still a failure and names itself:
  `within()` rejects with `importing examples/<name>/src/<root> did not happen
  within 30000ms` (with the platform's separators) before the hook's own timeout,
  which is 5 s behind it, and every broken root of the example is named, not
  only the first. What it costs is that a root that fails to import skips the
  example's other tests too, the contract and spawned ones included: the suite
  is red and named, with less to read under it. The
  `mount()` tests never paid a second import -- a module is cached by its URL, and
  `mount()` after the export test measured 16 ms behind a 5 s import -- but they
  did pay the first one whenever they ran without it (`-t "should draw"`), and
  now they do not. `testTimeout` is not raised: the cost is moved out of what
  the timeout measures, not hidden under a larger number. Reproduced by a
  temporary vite plugin sleeping in the first transform of each root: 12 s
  failed all 13 export tests at 10 s each before, and passed them all after.

- **One git at a time.** Every call goes through one promise chain: two Spaces
  pressed quickly are two `git add`s, and two gits writing one index is one of
  them failing on `index.lock`. An action reads the repository again after it,
  through the same chain, so the refresh sees what the action wrote. Quitting
  aborts the git in flight, so the shell does not get the terminal back under a
  `git log` still writing.

- **The diff is a `createResource()` over the selection, and the one-at-a-time
  chain is still what runs it (SIG-791).** It was hand-written coalescing: a flag
  said a diff was already waiting, and the one that ran read the cursors at its
  turn, so holding `j` asked for one diff and could not drop one that had
  started. The key is the selection of the list the pane is showing, the file as
  the last status read it, and a `revision` counter that `readRepository()`
  bumps (and `refresh()` bumps when the read threw, so a failed refresh still
  reads the diff again) -- the counter because a refresh can leave every file as it was and still
  change a branch's log or a commit's patch, and `resource()` does not load the
  same key twice. It is a `rev` field of every loaded key variant and not only a
  signal the key function reads (found in review of PR #815): the resource
  compares keys with `Object.is` unless it is given `equals`, so the fresh object
  the key function returns after a bump already started a load, and removing the
  bare read fails the test below -- but the dependence was invisible, and the
  first `equals` anyone added would have silently stopped a refresh reloading
  the diff. With the counter in the key, a structural comparison still sees it
  move. `should read the log of the selected branch again when a refresh finds it
  changed outside the app` pins it, asserting on the diff pane's own line, since
  the commit list shows the same subject. The loader hands `queue()` its `AbortSignal`, and `queue()`
  skips a job whose signal has fired by its turn, so a diff somebody moved past
  is dropped from the line without running a git. A job that has _started_ is
  left to finish: its answer is dropped when it lands, by the resource, and
  killing a git in the middle of what may touch the index is a cost for no gain.
  The pane keeps the last diff until the next one lands, and a failed load is a
  toast from an effect that reads `error()`. The key is `loading` until the
  first read has landed, which is also a fix: the first frame used to say `No
  changes: the working tree is clean` over a list of changed files, the diff
  having been asked for before there were any. One thing is a frame slower than
  before, the diff after a refresh, because the load now starts in the resource's
  effect rather than straight from the promise that finished the refresh; the
  recording moved by exactly that and by the two false `clean` frames above.
  Pinned by `should never run two gits at once` (the test's wrapper counts gits in
  flight, and it fails with the chain taken out) and `should drop a diff that was
  overtaken` (every git held: the diff of the file passed over is never asked
  for, and the answer of the one that had started is not shown -- the first fails
  without the signal given to `queue()`, the second with the loader writing the
  pane itself).

- **Destructive means it loses work git cannot give back, and that is behind
  `confirmModal()` with `initial: 'no'`.** Discarding a file's unstaged changes
  (`git checkout -- <path>`), deleting an untracked file (`git clean -f`), and
  deleting a branch (`git branch -d`, which git itself refuses for one that is
  not merged). Enter and Escape are both No, so a reflexive key loses nothing; the
  tests answer No both ways and then Tab to Yes. Staging, unstaging, committing
  and switching are not destructive and do not ask: each is undone by another
  key, and a switch that would overwrite changes is refused by git, which the
  client shows rather than forcing. Discard leaves staged changes alone and says
  so when there is nothing unstaged, because throwing away what somebody staged
  deliberately is the one discard nobody means.

- **A hunk is staged as a patch of its own, read and written by the library.**
  Space writes the file's header and the one hunk back, every line as git wrote
  it, to `git apply --cached` (and `--reverse` under `Staged`), which is
  `git add -p`. The patch is read once, by `parsePatch()`, and that read is both
  what the pane draws (`diffView({ files })`) and what `hunkPatch()` writes back:
  the reader keeps each file's header and each hunk's source lines, `\r` and
  `\ No newline at end of file` included, since a hunk at the end of a file with
  no final newline is a different hunk without that line -- `should stage a file
  with no final newline a hunk at a time` is the case. The example had a second
  reader, `splitPatch()`, until SIG-370 gave the library's one the text to write
  back. What is left in `src/parse.ts` is `pathOf()`, which reads the path off
  the names `parsePatch()` returns: the `a/` and `b/` prefixes and the unquoting
  are the client's own `--src-prefix`, `--dst-prefix` and `core.quotepath`
  choices rather than the format. A patch over 4,000 lines is cut, and the hunk
  the cut went through is dropped rather than offered to Space, since its header
  still counts lines it no longer has.

- **Some of a hunk is staged through `DiffView`'s `lines`, and `hunkLinesPatch()`
  writes it (SIG-473).** Enter in the diff pane takes the cursor inside the hunk
  and Space then stages the lines picked, or the one under the cursor: the model
  hands `m.diff.lines` -- the cursor and the picks, two `State`s -- to the view
  and reads them back on Space. It is an `Error` the writer throws that a toast
  says, rather than a patch of something else. An untracked file is staged whole,
  since there is no index entry to apply a patch of lines to.

  **A range is `v` in the view, and it feeds the same picks (SIG-606).** `v`
  anchors and up and down pick every changed line to the cursor, so
  `toggleLines()` stays what it was: it reads `lines.selected` and hands the set
  to `hunkLinesPatch()`. The client owns none of it; a range across an unchanged
  line is in `should stage a range of lines picked with v, across an unchanged
  line`, run against a real git. Dragging the mouse over lines picks the same range
  (SIG-623), and the client owns none of that either: `should stage a range of lines
  dragged over with the mouse, the range v would pick` sends the press, the motion and
  the release through the real router, and `should unstage a range of lines picked with
  v, under Staged` is the other half of the same path.

  **The footer's diff entries follow where the cursor is, rather than adding to a
  row that is full.** The pane's row was already as wide as a 110-column terminal
  leaves it, and one more entry pushed `space stage hunk` under the toast. So the
  hunk's keys and the line keys are never listed together: while the cursor is on
  the hunk the footer says `] [ w`, `space stage hunk`, `enter lines` and
  `esc back`, and while it is on the lines it says `space stage lines`, `v range`,
  `x pick`, `a all`, `up/down line` and `esc done` in their place, since `]`,
  `[`, `w` and scrolling do not apply to a cursor on a line (`]` leaves the
  lines). It is one `createEffect()` over `lines.cursor !== undefined` that
  describes the one set and puts the other away, scoped to the diff panel as
  every other pane key is. Measured at 110 columns: both rows reach `q quit`;
  the pane switch is cut from both, and the hunk row also loses `r refresh` to
  the `enter lines` hint, which is the price of teaching the way in. And `should list the line keys in the footer while the cursor is on the lines,
  in place of the hunk keys` holds it.

- **The diff pane is a `DiffView` over blocks the model builds, and the model asks
  `diffStops()` what is under the cursor.** `blocksOf()` turns what the pane shows
  into the view's blocks: each section's heading and prose, each patch file as a
  `{ diff: { files } }` block, and a line of prose the cursor stops on for a whole
  file with nothing to draw -- binary, too large, a pure rename, an empty untracked
  file -- each block carrying its section. The view counts its stops with
  `diffStops()` over the same blocks and the model does too, so Space finds the
  stop the view marks by construction; before SIG-367 the example's own pane found
  hunks by the `sigil-diff-hunk` class, the model counted them another way, and the
  pane threw when the two disagreed. `]` and `[` are the view's keys and
  `describeDiffView()` describes them; `n` and `p` are the client's second
  spelling, on the panel; Space is the client's, on the panel, and acts on the
  stop's section -- the untracked file's one hunk stages the file whole, since an
  added file's hunk written from two texts has no `new file mode` for
  `git apply`.

- **The footer follows the focus by describing each pane's keys with its panel
  as the scope.** A list's own moves come from `describeListView()`; the pane's
  actions are `input.describe(key, { scope: panel })`, since they are the panel's
  `onKey` and a function cannot be read for its keys; and the app's own keys --
  `c`, `r`, `1` to `4` -- are fallbacks, so a letter typed into a dialog's field is
  a letter. The four pane keys share one description, which the footer folds into
  `1/2/3/4 pane`. While a dialog is open the footer still lists the app's keys,
  which the dialog swallows: SIG-374.

- **The lit pane is a selector: `.sigil-panel:focus-within { border-color: green
  }`.** It was a class an effect put on -- an effect over `input.focus.current`
  asked each panel whether it `contains()` the focused element and toggled
  `is-active` -- until SIG-372 gave the selector engine the state. The green is the
  one colour in the sheet the roles do not give, since a role class on the panel
  would colour its contents too, and `border-color` does not inherit, so the
  contents keep theirs. The effect is still there for the two things a sheet cannot
  do: the title gains a `▸` (`>` in ASCII), which is what is left of the light at
  colour level 0, and a list taking the focus is what the diff pane shows from then
  on.

- **A dialog's body is a function.** The commit dialog's `TextArea` is over the
  app's draft and the new-branch dialog's `TextField` is a field, and both are
  opened from a key handler, which has no owner -- so their effects would outlive
  the dialog and go on following the draft. `openModal()` takes `body: () =>
  Element` and builds it under an owner of its own that it disposes on close
  (SIG-335), which replaced the client's own `owned()` helper
  (`runWithOwner(owner, createBranch)`, disposed when `result` settled). The
  commit dialog's key listing is an `onCleanup()` inside that function for the same
  reason. The dialogs open on their field with `initial: 'body'` (SIG-337), which
  replaced focusing it straight after `openModal()`. Enter is a newline in the commit message, so the
  commit is Ctrl-S, an `onKey` on a box around the area, which the dialog's key
  walk reaches because the area leaves the chord alone. Escape keeps the draft.

- **Every format git prints for it is the machine one.** `status
  --porcelain=v1 -z`, `for-each-ref` with `%00` between fields, and `log -z` with
  a unit separator, so a path with a space or a subject with a `|` reads as
  itself, and Windows reads as macOS does: git prints `/` on every platform, and
  the one path the client builds itself, for reading an untracked file, is joined
  with `/` rather than through `node:path`, so it is one spelling of the path git
  printed. The settings that change what git prints -- `color.ui`,
  `core.quotepath`, `diff.noprefix`, `diff.mnemonicPrefix`, `diff.relative` --
  are passed with `-c` on every call, so a user's config cannot hand the parser a
  patch `git apply` will not take back.

- **The mouse is off, and `--mouse` turns it on (SIG-472).** The client never
  passed `mouse` to `runApp()`, so the click on a hunk that `DiffView` learned in
  SIG-472 was unreachable here, and so were the lists' clicks all along. It is the
  log browser's and the editor's trade rather than the dashboard's: a terminal
  that reports the mouse stops selecting text, and a diff is text somebody copies
  a line out of. lazygit has the mouse on by default, which was weighed and is not
  the deciding fact -- the examples that are mostly text to read keep the
  terminal's selection. With `--mouse` nothing in the model changes: the press
  focuses the pane through click-to-focus, the click writes the view's `current`,
  which is the model's `cursor`, so Space stages what was clicked. `should stage
  the hunk a click in the diff pane made current` is the test, run with the mouse
  on, and it fails with the view's click handler taken out -- the first hunk is
  staged instead.

- **Sabotage: seventeen, one survived and has a test now.** A patch reader that
  drops `\ No newline` (since SIG-370 the library's, and its own tests fail as
  well), a hunk written back without its file header, unstaging
  without `--reverse`, a discard confirm that starts on Yes, a discard and a
  branch delete with no confirm at all, deleting the branch checked out, a branch
  cursor that does not start on it, a hunk cursor that never moves, Ctrl-S
  unbound, an empty message committed, an untracked file not drawn, Escape doing
  nothing in the diff, the panes' keys described with no scope, an action not
  followed by a refresh, and a rename's source read as a path of its own: each
  fails the example's tests. A commit that kept its draft survived, because
  nothing opened the dialog a second time; the commit test now does.

### A log and resource browser, in the shape of k9s and lnav (SIG-295)

`examples/log-browser`. It has a live table of resources with a `:` command bar,
a filter and a describe pager, and a log that follows, filters and searches. It
is written twice, as `hello` is, and is the first JSX example bigger than one
screen of code.

- **The twins share a model, and differ only in markup.** `src/browser.ts`
  exports `useBrowser()`, which a root calls in its body. It builds every
  signal, starts the clock, and hands back the handlers and labels. The root
  builds the elements in its own syntax (`DataTable`, `ListView`, `TextField`,
  `Panel`, the log row) and hands the ones the handlers reach back through
  `attach()`. "What the twins share lives in a module neither of them is" is the
  rule above, applied to behaviour as well as data. A twin that held the
  handlers would be a second copy of the app with a different spelling of its
  tree. The view keys are an `onKey` on each view's box, scoped with
  `input.describe()`, so the footer lists what applies to the view that is up.
  The one app-wide key, `:`, is a fallback.

- **The log is a pager (SIG-387).** It was a `ListView` of lines for as long as the
  pager read its document once, had no filter and stripped colour, which is why
  SIG-295 filed SIG-387. The pager has `append()`, `tail`, `&`, `lineClass` and
  `maxLines` now (the decisions are under "A pager over a document that grows" in
  `packages/sigil/src/components/AGENTS.md`), and the log view is one, so the app's
  log code shrank by about 270 lines in `src/`, 320 with the tests: no `LogRow`, no
  `matchRuns()`, no `nextMatch()`, no `filterLines()`, no `appendLines()`, no
  `seek()`, no `following` bookkeeping beyond the one `State` it hands over. The
  describe view is a pager too, built per resource under a branch of the app's
  owner and disposed when the view goes. `useBrowser()` builds the log's pager and
  hands the roots its `element`, because what it is configured with -- `lineClass`,
  `accept`, `maxLines`, `tail` -- is behaviour both twins share, and a root only
  places it.
- **What the port gave up, stated so nobody finds it later, and what gave it back
  (SIG-806).** A `ListView` has a cursor and a pager did not. `n` and `N` used to move a
  selected line and say `line 40 of 500, 12 lines match`; they move the window and say
  `match 3 of 12`. The browser never acted on a line, which is why that was a trade
  and not a loss, and SIG-806 added the pager's opt-in `cursor` for the first app that
  would: the log passes `cursor: true`, the status line says `line 40 of 500` again, and `y`
  copies the line under it through OSC 52 with `pager.lineAt(pager.cursor)`. While the log
  follows the cursor is the newest line, so the log looks as it did except for one reversed
  row at the bottom; up pauses the follow and `j` back onto the newest line resumes it. `n`
  puts the cursor on the match's line, and `m` marks the cursor's line. Enter is left
  unbound. The decisions are under "A cursor is an option" in
  `packages/sigil/src/components/AGENTS.md`; `should keep a cursor on the newest line while
  following` and `should copy the line under the cursor on y` in `test/app.test.ts` pin
  it, for both twins. The title no longer says `N of M lines` for a
  narrowed view, since the pager's own counts are not signals and `&` is typed inside
  it: `L` and `l` narrow through `accept()`, and the status line under the log says
  `showing N of M` for `&`. The footer names the level only. Also gone: the
  `following` / `paused` label in the panel's annotation, which the pager's status
  line says itself.
- **A line's pod is read back out of its text.** The pager holds strings, so
  `accept()` is handed text, and the pod a simulated line names is the word after its
  level (`sourceOf()` in `src/logs.ts`). The pattern is **the cluster's exact format**,
  clock and padded level included: a file's `2026-11-10T09:00:00Z INFO starting` also
  has a word after its level, and it is not a pod, so a file line has no source and
  `l` over a file shows nothing, as it did. `LogLine.source` and `id` are still what the
  cluster makes and a test reads; nothing reads them in the view. The file feed returns
  text since SIG-805, because the pager draws a half line and a `LogLine` is a whole one;
  the cluster's stayed, for no reader.
- **Following is the pager's `tail`, on one `State`.** The log holds `following` as a
  `State` and hands it over as `tail`. The pager writes it as the reader scrolls and
  hears it when the app writes `true`; `F` is the pager's. That was a `ListView` `tail`
  (SIG-385), which was the cursor on the last row with its own pause on the cursor
  leaving it, and is the scroll box's offset-at-the-end now. The follow tests were
  rewritten for the window and not the cursor and still say the same three things: it
  follows, it pauses on a move up and on a wheel, it resumes on End.

- **A view or the prompt line is shown with an inline `display`, and nothing
  forces a frame.** The router hides an element the moment an inline `display:
  none` is written, and since SIG-384 it shows one the same way. Before that, focus
  moved into a box just shown was taken back by a key that arrives in the same
  read: `:pods` pasted, or typed fast, sent `pods` to the table, and the `l` in
  it opened a pod's logs, so `redraw()` called `app.view.frame()` after showing.
  It is gone, and so are the same workaround in the file manager's filter bar and
  the editor's text areas. The `display` is still a prop and not a class, because a
  class is only read once a frame has run. `should take a command typed in one
  read` is the guard, and fails with the router's old rule restored.

- **The world is an injected environment, and the cluster keeps its own
  time.** `EnvironmentContext` carries the clock, the history size, the cap,
  the seed and the file. The cluster starts at 09:00 UTC on 2026-11-10 and moves
  only when it is advanced, and every choice is a seeded LCG. Nothing reads
  `Date.now()` or `Math.random()`. That is what lets the contract test compare
  the twins' first screens under the real environment, 50,000 lines included,
  and what lets a test know which pod crashes first. A file is the other feed:
  `fileFeed()` reads it whole, then what was appended, hands over half a line
  as far as it got for the pager's `write()` to draw and complete (SIG-805), decodes as a stream, and starts again from the top when the file
  gets shorter.

- **The figures are a script's, and the test asserts only what does not
  depend on the machine.** `scripts/measure.ts` times a batch, a page, a search
  and a filter at four sizes, and the README records one run against this
  change. The suite asserts the element count with 50,000 lines (under 2,000
  against about 600 measured), which a log that built a row per line would miss
  by two orders of magnitude, and no time at all, for the reason the layout
  fuzzer's deadline is recorded. A batch grew with the lines held, about 11 of
  18 ms at 200,000, in `ListView` re-keying every row. SIG-386 made the keying
  and the map proportional to the lines that came and went. What still grows
  with the lines held is two comparisons per kept line and the array copies, about
  half a millisecond at 200,000. The README records the figures from before and
  after, both from the same session.

- **The mouse is off, and `--mouse` turns it on.** A terminal that reports the
  mouse stops selecting text, and copying a line out of a log matters more here
  than a click. That is the pager's reason, given for the same trade. The wheel
  check above is what `--mouse` makes reachable, and its test runs with the
  mouse on.

- **Sabotage: ten, none survived after four tests were added.** The forced
  frame on opening the prompt, the in-view check on an append, the refresh on a
  new search, the refilter that keeps following, `following.set(true)` on `F`,
  the shown lines trimmed when the log is at its cap, the pager closed with its
  view, the filter kept across a describe, and `key` dropped from the JSX list
  and from the JSX table. The refresh, the trim, the closed pager and the kept
  filter each survived the first pass. Each then got the test that catches it:
  a search for a line already on screen, a log at a cap of 510, no pager left
  in the tree, and a describe and back with a filter up. Three of the ten -- the
  in-view check, the refilter that keeps following and `F`'s write -- moved into
  the list with SIG-385, whose own pass covers them. Here, `tail` dropped from the
  JSX root fails the follow and the wheel tests for that root, and `F` that only
  stops fails the follow test.

- **Sabotage, SIG-387: six, none survived.** `lineClass` dropped from the pager fails the
  level-role test; `tail` dropped fails the follow, the filtered-follow and the wheel
  tests; `maxLines` dropped fails the three cap tests; the effect that calls
  `accept()` dropped fails the level and the pod tests; the title's line count not
  written after an append fails the cap and the file tests; and `append()` dropped
  fails the follow, the filter and the cap tests. The old pass above is the
  `ListView`'s and its entries that name a list are history.

- **A pod in trouble is coloured across its whole row, by the table's
  `rowClass` (SIG-388).** `resourceClass()` in `src/browser.ts` gives a
  `CrashLoopBackOff` pod `sigil-error` and a `Pending` or `ContainerCreating` one
  `sigil-warn`, and both twins pass it to `DataTable`. It replaced `statusCell()`,
  a `format` that drew the STATUS cell as a `TableCellView` carrying the role, so
  the column is plain text now and measured as text. A role rather than a colour,
  so a theme recolours it. `should keep the table live, and draw a pod in trouble
  in its role across the row` mounts at colour level 1, where a role is a colour
  the resolved style can be read back for, and asserts every word of the crashing
  row is red with no role on any cell of its own, and a running row is not.
  Dropping `rowClass` from either twin fails it for that twin.

- **The tables pass `follow`, so the cursor stays on its pod (SIG-502).** The
  README said a table "keyed by namespace and name" kept the cursor on its row
  through every reading, and it did not: `DataTable`'s `follow` defaults to
  `false`, htop's behaviour, which keeps the cursor's place on screen and makes
  whichever row is there current. A key alone decides what the cursor and the
  ticks hold, not whether the cursor rides with its row. Sorted by CPU, every
  reading reorders the pods, so the one under the cursor became another pod
  whenever its place changed, and a rollout taking a worker out from above it
  did the same unsorted. Enter or `l` then opened a pod the reader never chose.
  This is a browser of resources one drills into, as k9s is, so following is
  the right mode. What it costs is the reason the table's default is `false`:
  sorted by a live column, the highlight can move every second. Here it moves with
  the pod the reader picked, which is the thing they are about to open. `should
  keep the cursor on its pod across a reading that reorders the table` sorts by
  CPU, ticks until the pod has moved, and asserts the cursor is still on it.
  Dropping `follow` from either twin fails it for that twin.

- **Not done:** a real cluster; a click that places the cursor in the log, and an action on
  the line beyond `y` -- opening the line's pod would be the next one.

### A file manager in Miller columns, with a preview (SIG-294)

`examples/file-manager`, in the shape of yazi and ranger and borrowing nothing
of theirs but the shape: the directory above, the one the manager is in, and a
preview of the selection, moved through with the arrows or `h`/`j`/`k`/`l`.
Copy, move, rename and delete behind confirms, a filter, and dot files toggled.
The ticket asked whether to ship before highlighting and images landed; both had
(SIG-289, SIG-326), so it previews text highlighted, Markdown rendered and a PNG
in half blocks from the start.

- **Written twice, over a model neither root is.** The git client's shape and
  for its reason: `createModel()` in `src/model.ts` holds the states, the reads,
  the keys and the dialogs, and `root.tsx` and `root.ui.ts` build the three
  panels, the two `ListView`s, the filter bar and the footer, handing back what
  a key reaches through `attach()`. Each panel's `onKey` is assigned in
  `attach()` rather than spelled in both trees, which is one fewer thing for the
  twins to disagree on. The preview is a component in a shared module,
  `src/preview-pane.ts`, named by both.

- **The real file system, through a context, inside directories the tests make.**
  `FilesContext` is `GitContext` again: the directory the manager opens in and
  every call it makes to the disk, which `src/ui.ts` and `src/index.ts` provide
  with `[dir]` or the working directory. `test/fixture.ts` wraps each call to
  count it, so `settle()` waits for what the manager asked of the disk rather
  than for a time. Every copy, move, rename and delete a test runs is inside a
  directory `tempDir()` made, and the assertions read the disk. The contract tests
  run it in the repository with no provider, and it only reads there: Tab, `.`,
  `q` and Ctrl-C change nothing on disk. The `KEYED` entry presses `.` and waits
  for `Hidden files: shown`, which the status line says whatever the directory
  holds.

- **Three test files make directories, so the helper is the example's own
  module.** The git client's entry put the point at which the helper earns its
  place at a second file. `test/fixture.ts` exports `tempDir()` and
  `removeTempDirs()`, and each file registers the `afterAll` itself, since an
  example has no `vitest.config.ts` and so no `setupFiles` to hang it on.
  `tempDir()` resolves the directory's links, because macOS's temp directory is
  behind `/var`, a link, and a path the manager reads back is compared with one
  the test built.

- **Nothing is written over, and only a delete starts its confirm on No.** A
  copy whose name is taken gets the next free one, `a copy.txt` and then
  `a copy 2.txt`, which is what makes copying a file beside itself work. A move
  onto a taken name is refused: a rename of one of them first is the user's
  call, not the manager's. Neither puts a directory inside itself. A move asks
  again whether its name is free after the confirm, because `rename()` replaces
  a file on POSIX and on Windows without a word, and the confirm was time for one
  to appear; `should not write over a file that appeared while the confirm was
  open` writes one there. So copy and move lose nothing and start on Yes, and a
  delete -- which does not go to the trash -- starts on No, the git client's rule
  for what loses work. The checks are plain functions in `src/files.ts`
  (`planPaste()`, `planRename()`, `nameProblem()`, `isWithin()`), asked before a
  confirm is shown, and tested without an app.

- **`t` moves to the trash, and `d` still deletes for good (SIG-481).** The
  ticket left open whether trash becomes the default; this keeps today's `d`
  exactly as it was, permanent and starting on No, and adds `t` beside it,
  through `@ttylabs/sigil/trash`. A trash loses nothing another program cannot
  give back, so by the rule above its confirm starts on Yes. The disk usage
  example does the same, with the same key and the same two confirms. Making `d`
  the trash and moving permanent delete to a modifier is the desktop's own
  arrangement and the likely end state; it is not taken here because it changes
  what a key that already deletes does, and that is Chris's call rather than a
  side effect of a helper landing. A trash that is refused leaves the entry and
  the cursor where they were, and the toast gives the entry's name and the
  `cause` of `trash()`'s error, since its message carries the whole path. The
  tests never reach the real trash: `test/fixture.ts` gives the mounted file
  system a `trash` that renames into a directory the test made, and the library's
  own tests cover the platforms.

- **`u` takes the last `t` back, once (SIG-489).** The ticket left it to be
  decided whether the file examples offer an undo; they do, because a trash that
  says it "can be taken back from there" and then sends the reader to another
  program for it is half a promise. It is `restoreFromTrash({ original, path })`
  over what `trash()` resolved with, which needs no listing and so works on macOS
  too, where the trash cannot be listed. One step: the last item `t` moved, not a
  history -- a stack of undos would need a redo and an answer for an undo of a
  copy or a rename, and the trash is the only operation here the platform keeps
  a way back from. Nothing else clears it: a rename or a delete of another entry
  does not touch the trashed item, so `u` still means what it did. A trash that
  answered `''` (Windows, not saying where) leaves nothing to undo rather than
  guessing, and the toast does not offer `u`. A refused restore -- something has
  the name again -- is a warning, as a refused rename is, and `u` stays armed, so
  moving the newcomer aside and pressing it again works. `u` is in the footer only
  while it would do something, by an effect that describes it while the item is
  held, since a key that only says "nothing to take back" is noise there. The
  fixture's `restore` refuses a taken name with the library's own error shape, so
  the model's reading of `cause.code` is what is tested. The item is read inside
  the `act()` task, not when `u` is pressed (review round 1): the task waits
  behind whatever is in the chain, and a trash confirmed just before `u` -- a
  second of PowerShell on Windows -- is the one to take back, while a second `u`
  finds nothing. Read at the key, `u` restored the trash before and dropped the
  one after it, and a double `u` restored one item twice, failing on `ENOENT`.
  `should take back the trash confirmed just before u, and find nothing for a
  second u` holds the second trash open while it presses `u` twice. The disk
  usage example has no such window: its delete guard is set before the trash is
  awaited, so a `u` pressed while one is on its way does nothing.

- **A rename takes a name, never a path.** A `/` is refused everywhere and a `\`
  on Windows, where it separates too, so a rename can never move a file. A name
  that differs only in case is still a rename: on a file system that ignores case
  the new name is "taken" by the file itself, which `same()` asks by device and
  inode.

- **Hidden means a dot file, on every platform.** Windows also has a hidden
  attribute and Node does not read it, so a file Explorer hides is shown unless
  its name starts with a dot. The parent column always shows the directory the
  manager is in, dot directory or not, since that is where it is.

- **Every control character in a name or a file is drawn as `�`.** Not for the
  terminal's sake: a text element drops a control character before it is
  painted, so none reaches the terminal either way (measured, with a raw `ESC` in
  a text). Dropped, though, `bad<ESC>[31mname` is drawn as `bad[31mname`, a name
  that is not the one on disk, and a tab vanishes rather than indents.
  `printable()` from `@ttylabs/sigil/element` replaces one for one, so the
  highlighter's offsets still line up, and keeps `\n` and `\t` in a file for the
  pane to lay out; a tab is spaces to the next stop of four.

- **A preview reads the top of a regular file, and never opens anything else.**
  64 KB, cut back to the last whole line and then to 1,000 lines; a NUL in the
  first 8,000 bytes is binary (git's test); a PNG is decoded whole under 8 MB and
  up to 2^25 pixels (SIG-1423). A FIFO, a socket or a device is a note without being opened, since a read of a
  FIFO waits for a writer that may never come. The preview is a resource, so a
  read the cursor overtook is told to stop and its answer is dropped (SIG-795):
  `readPreview()` and `files.read()` take the load's `AbortSignal`, and
  `files.read()` reads in 64 KB chunks and looks at it between them, so holding
  `j` over a directory of large files stops each read where it is rather than
  reading every one to its end. A signal that fires is the one thing
  `readPreview()` rejects for -- with the signal's reason, not a note about a
  file that is fine -- where every other failure is still a note. The directory
  listing is checked before and after `list()` and not inside it, since
  `readdir` takes no signal; the PNG decode, which cannot stop part way, is
  skipped if the signal fired during the read before it. The in-memory
  `Files` the recordings use takes the signal too, and only checks it up
  front, since its read is synchronous.

- **Text is cut, not folded, and drawn by `codeView()`.** A line is cut at the
  pane's edge behind a gutter of line numbers, the way a pager shows code, and
  drawn as runs of cells that share a token -- which is `codeView()` from
  `@ttylabs/sigil/components/code-view` with `gutter: true`, `highlight:
  highlightCode` and the default `wrap: 'cut'`. It was written here first, as a
  third copy of markdown's private `codeRow()` and `diff()`'s highlighted line,
  recorded as a known duplicate while the package had no published code view
  (SIG-294); SIG-465 published it, and the three now read one definition. A pane
  too narrow for the gutter and a cell of text draws the text alone, and a tab is
  spaces to the next stop of four -- both the view's rules rather than this
  pane's, so their tests are `test/components/code-view.test.ts`'s. Markdown and
  the picture are built for the size `onResize` reports, the diff pane's way; the
  picture asks for no more than its own pixels and no more than the pane, inside
  `contain`.

- **The filter bar is shown with an inline `display`**, which the router reads as
  current at once (SIG-384; it used to force a frame). The rename dialog's field is a `body`
  function and the dialog opens on it with `initial: 'body'` (SIG-337).

- **The lit column is the sheet's: `.sigil-panel:focus-within`.** The git
  client's rule since SIG-372, and with nothing in the model: the column a key
  moved the focus into is lit, the preview once a file's `l` hands it over, and
  neither while the filter bar has it, since the bar is under no panel. `should
  light the column the focus is in, from the sheet` asks the cascade which panels
  the rule matches rather than reading the screen, because the test terminal is
  at colour level 0 and a border colour does not survive to it there.

- **`toMatchObject()` with a regular expression as a value matches any string.**
  Found by the sabotage pass: a test asserting `note: /Not a regular file/` passed
  against a preview that said something else, because vitest reads a `RegExp` as
  an object to take a subset of, and it has no enumerable properties. Every such
  value here is `expect.stringMatching()`.

- **Sabotage before review: fourteen, two survived and have tests now.** The `printable()` in a
  name, the parent column keeping the directory the manager is in, the delete
  confirm starting on Yes, the cursor remembered per directory, the taken-name
  check on a move, the next free copy name, the filter cleared on leaving a
  directory, the tab stop, a file's `l` going to its preview, the `..` test in
  `isWithin()`, and the NUL test for binary each fail a test. Opening what is not
  a regular file survived behind the vacuous `toMatchObject()` above, and the
  move's second look at the name survived until the test that writes a file
  while the confirm is open.

- **Review round 1: ten findings, all fixed, eight with a test that fails
  without the fix and two by construction.** A rename is planned inside the
  operation chain rather than before it, so a copy still running ahead of it
  cannot take the name in between -- no test, since the window is the chain's
  and there is nothing left to hold open. A CRLF is a newline before anything is
  cut at one, so a cut no longer leaves its `\r` as a `�`; a read that stopped
  inside a character is decoded with `stream`, so its first bytes are held back
  rather than drawn; a directory read overtaken by a newer one says nothing even
  when it failed; a start spelled in another case is respelled from its
  directory's listing (the last name only), so `./readme.md` selects
  `README.md`; a rename onto another name of the same hard link is refused,
  since `rename()` would succeed and change nothing; a delete's next row is
  found by name, since a change that finished during the confirm replaced every
  entry (the second one without a test); a filter typed in the same read as `/`
  is now tested, which is what pins the forced frame; a real FIFO is listed and
  previewed by a test, which would hang rather than fail if one were opened; and
  the gutter goes where the pane cannot hold it and a cell of text.

- **Review round 2, over round 1's fixes: four findings, three fixed.** A
  case-only rename onto another hard link of the same file passed the inode
  check and did nothing, so a name the directory already lists exactly as typed
  is now taken whatever file it is -- on a file system that ignores case the
  directory lists only the old spelling. Its test can only run where case is
  kept, so it is skipped on a Mac and runs on Linux. A read that ended on a `\r`
  with no newline before it drew half a CRLF as `�`, and drops it now. A refused
  rename or move is a warning, as a refused paste always was, rather than an
  error. Not fixed: case is compared with `toLowerCase()`, not Unicode case
  folding, so a pair a file system folds and JavaScript does not (`i` and `İ`)
  is a name that is taken rather than a case-only rename, and a start spelled
  that way is not respelled. That is the safe direction to be wrong in.

- **Not done:** selecting several files, making a file or a directory,
  opening one in `$EDITOR`, and watching a directory (`R` reads it again).

### A dashboard, in the shape of shadcn's dashboard-01 (SIG-297)

`examples/dashboard`. shadcn's featured block as a list of parts -- a collapsible
sidebar, a header with a search and a menu, cards with trend badges, a chart with
a range selector, a table with sorting, selection, pages and a row menu, light and
dark -- built from sigil's own components, with its own data, names and colours.

- **JSX alone, and built,** for the settings screen's reason: a screen of a dozen
  components whose props are spelled out, all of them checked by the build's
  `tsc`. So there is no `src/ui.ts`.

- **The state is `createDashboard()` in `src/model.ts`, and each region is built
  over it in a module of its own.** The log browser's shape (`useBrowser()`)
  without the twin: the model has no elements, so `test/model.test.ts` drives the
  sort, the search and the pages without a screen, and `test/app.test.ts` drives
  the same state through the keys.

- **The table is searched by the model, and sorted and paged by `DataTable`
  (SIG-458).** The model's `visible` is every project the search leaves, in the
  order they came, and the table is handed all of them with the model's
  `createPaginator()` as its `paginator`: it sorts the whole list by the `sort`
  State a heading or a digit writes, shows one page of it, and writes the pager's
  `total`. The bar under the table -- the indicator, the rows-per-page dropdown and
  the two buttons -- and `[` and `]` all read and turn that one pager. Until
  SIG-458 the table had no pages, so the model sorted the whole list itself with
  `cellOrder()` over a `SORT_VALUES` table and handed the table one page; both
  went. `should sort every page by a heading digit` checks that page two carries
  on from page one. A status sorts by how much it needs looking at, through the
  column's `value: statusRank`, not by its spelling. A new search goes back to
  page one, which is the model's one write to the pager.

- **The selection is ids, and outlives a page.** `ListView` never prunes
  `selected`, so ticks on two pages are still there on a third and the row menu
  acts on all of them. Building that found `DataTable` dropping its documented
  `selected` prop on the way to the list -- a table started with nothing ticked and
  an app's State never heard a Space -- which is fixed in
  `packages/sigil/src/components/data-table.ts`, with the regression test beside
  the table's own. A removed project leaves the selection with it.

- **System, Light and Dark, and the two named ones paint their own background.**
  `System` is no theme sheet: the framework's roles over the terminal's colours,
  light or dark as it reports. `Light` and `Dark` are the app saying which it is,
  which the renderer's detection cannot say -- it knows what the _terminal_ is -- so
  each sheet fills `.sigil-app`, sets the colour of every role (the framework's are
  palette indices chosen for the terminal's background, which a page that paints its
  own is the case they are wrong for), and fills the menu, the dialog, the
  toast and the tooltip, which are drawn on the root in the terminal's own colours
  otherwise and would punch a black hole in a white screen. Truecolor, since an
  app's own theme may use it. Each also names a `scheme` and an effect hands it to
  `view.setColorScheme()` (SIG-461), so a `@media (prefers-color-scheme)` rule
  follows the theme rather than the terminal; the effect is made inside `onMount()`
  because `app.view` is not there while the body runs, and it re-runs on every theme
  change there. (It used to wait on a `mounted` State in the body, because an effect made in
  `onMount()` ran once and stopped. That was not `onMount()`: `App.view` threw on the
  first frame and the throw killed the effect, which SIG-603 fixed.)
  What it does not reach is a component that reads the scheme from its own options;
  `qrcode()` the string is one, while `qrcodeView()` in a tree follows it (SIG-604). Swapped with `app.setTheme()` from an effect over the
  theme's State, so `t`, the account menu and a test all reach the screen one way.
  The account menu's Theme submenu is radio items, each `radio: () => d.theme.get() === i`
  (SIG-523): the menu draws the `●` and opens on the theme in use because it is a
  radio group, so the choice is stated once and no `initial` or hand-drawn mark is
  left (SIG-463 had the first, through the item's `initial`).

- **The row menu opens under the row's right end, found by asking the table.** Enter
  or a double click is the table's `onActivate`, and the menu is `openMenu()` beside
  the current row's last cell, an element rather than a point, so it right-aligns
  under the row -- or above it, where the row is too low for it -- and leaves the
  row in view, where a web table's row menu is. The row is
  `dataTableControl(table).rowElement(id)` (SIG-459), which replaced a walk for the
  `sigil-list-row` that was `is-current`, structure `ListView` documents only as
  hooks for a stylesheet. Each entry's mnemonic is distinct at its level
  (`R&edeploy` beside `&Delete...`), because a letter two items share only steps
  the highlight between them; the ticked rows' actions are a `Ticked` submenu for
  the same reason, so `p` still pauses the row the menu is about. A move and Enter
  arriving in one read -- End and Enter, or a double click -- activate before the
  frame that scrolls the table to the row has run, so that row may not be built
  yet: the menu calls `reveal(id)` before it asks, which builds the row and scrolls to it
  -- `flush()` from the signals is not enough, since the renderer runs its own
  effects. No frame is forced (SIG-462): the menu reads the row's box when the next
  layout places it. Both keys have to arrive in one read for the gap to show, which
  is how the tests send them, and removing the `reveal()` fails
  `should open the menu beside a row the same read scrolled to`.

- **A card's badge follows its figure, and is written to in place.** `Badge` takes
  its label and variant as functions over one `Computed` (SIG-460); it used to be a
  `LiveBadge()` that rebuilt `badgeView()` in an effect, which `badgeView()` had no
  other answer to. The table's status cell
  is not a badge: ten solid green blocks down one column outshouted everything on
  the screen, so it is a mark and a word in the status's role, as a
  `{ element, width }` cell.

- **The sidebar collapses by a class, and starts collapsed under 100 columns.**
  Ctrl-B, which is shadcn's chord, toggles `is-collapsed` on the panel, and the
  sheet narrows it to 7 -- the panel's padding, the list's pointer and a glyph --
  and hides the labels, the usage gauge and the border's words. The list, its
  cursor and the page are untouched. The width is read once, from
  `app.terminal.width`, and not re-asked on a resize, the system monitor's
  footer's limit.

- **A short terminal gives up the chart before the table.** Media queries on the
  height drop the sparklines at 27 rows, the chart at 21 and the line beside each
  badge at 17; the table's own priorities drop the owner and then the region on a
  narrow one. The legend is in the chart's head, beside the range, rather than
  under the plot, where it would cost a row.

- **The data is generated and the calendar ends on a fixed day.** A seeded
  generator and 16 November 2026, so the tests assert on figures and a
  screenshot does not go stale. Nothing reads `Date.now()` or `Math.random()`.

- **Focus order, and the smoke test.** The sidebar has the focus on mount, so the
  arrows move between pages, and Tab goes to the search, the account menu, the
  range and the table. The harness Tabs four times from there and presses `q`, so
  the search must stay the first stop and not the last: a `q` is a letter there.
  At the harness's 16 rows the chart is not drawn, so its range is no stop and the
  fourth Tab is the rows-per-page dropdown, which takes a letter only where it
  starts an option, and its options are numbers. The spawned run
  presses Down and waits for `Analytics`, which at 60 columns is only in the
  header, since the sidebar starts collapsed there.

- **The chart is shaded under both lines and follows the pointer (SIG-464).**
  shadcn's chart is an area chart with a hover tooltip, and `LineChart` gained
  both for it: `fill: true`, and a `crosshair` whose `text` reads the day under the
  rule out of the shown range, so the readout is the date and both figures. The
  crosshair needs motion, so `src/index.ts` asks for `mouse: { motion: true }` and
  the smoke test's `mount()` does what it does; `buildTraffic()` takes the router
  for it. `should follow the pointer with a rule and that day's figures` aims at the
  last day by the axis it draws, not by a fixed cell.

- **The chart takes the focus, and Left and Right read a day (SIG-516).** The
  crosshair was the pointer's alone. The chart is a Tab stop after the range row --
  the search, the menu, the range, the chart, then the table, so `toTable()` in the
  smoke test is five Tabs -- and while it has the focus the rule stands on the last
  day, the arrows step it, and the footer says `←/→ move` through
  `describeLineChart()`, which `root.tsx` describes beside the range row's keys.
  `buildTraffic()` hands the chart back for it. At the 16 rows of the spawned run
  the chart is not drawn, so it is no stop and the Tab counts there are unchanged.

- **Not done:** the pages other than the overview, which say they are not drawn;
  re-collapsing the sidebar on a resize; and a `ui`-tag twin.

### A text editor with a Markdown preview (SIG-296)

`examples/editor`. A file tree, tabs over a text area with line numbers and
highlighting, the Markdown drawn beside its source as it is typed, save, a dirty
mark, a dialog before closing or quitting over unsaved work, and a command
palette. It is the hardest test the text area has had, and what it found is
below with the measurements.

- **JSX alone, and built.** The settings example's reason: one screen of props
  spelled out each time, all of them checked by the build's `tsc`. There is no
  `src/ui.ts`, so the harness's same-screen and unbuilt-entry checks do not run
  for it. The model is still a module of its own, `src/editor.ts`, with the root
  handing back what a key reaches through `attach()`, because a text area is
  built per file when it is opened -- which no template says.

- **SIG-289 is done, so the ticket's open question is moot.** The area is handed
  `highlightCode()` and the file's extension as its `lang`, for every file:
  `highlightCode()` marks nothing in a language it does not read, and the
  conditional that withheld it from such a file was deleted for surviving its
  sabotage, since a `State` value is joined on every key either way.

- **One text area per open file, hidden rather than rebuilt.** `Tabs`' rule for
  its panels, applied by hand: each keeps its caret, selection and scroll while
  another file shows. Each is built under a branch of the component's owner,
  because it is built from a key handler, and disposed when its tab closes -- a
  text area is not a dialog's body, so `openModal()`'s `body` function (SIG-335) is
  not the answer here. Showing one is a prop write the router reads at once (SIG-384),
  so there is no frame between a show and the next key.

- **A file opens at its first line, and the status line says where the caret
  is, through the area's `caret` (SIG-466).** A text area puts the caret at the
  end of what it is given -- `TextField`'s rule, right for a field -- so a
  50,000-line file opened on its last line, and the first version typed Ctrl-Home
  into the area through the router to get out of it. Each document now holds a
  `caret` state that starts at the top, the area is handed it, and the footer
  reads it as `Ln 12, Col 5`, one-based, for the tab showing -- each tab keeps
  its own, since each document has its own area. The column is the area's offset
  into the line, so a character of two code units counts two. Without the
  `caret` prop nineteen tests fail.

- **"Go to line" is Ctrl-G, and it is a write to the document's `caret`
  (SIG-519).** A palette command and a chord ask for a line number in a dialog
  (`src/go-to-line.ts`) and write `{ line, col: 0 }` to the document's `caret`.
  The area does the rest -- clamps it, collapses the selection onto it, scrolls it
  into view -- and the footer reads the same state, so nothing else is told. Ctrl-G
  because it is VS Code's and Sublime's, and because nothing in the editor had it:
  the text area reads no Ctrl-G, the root's `onKey` hears only `q` and Escape, and
  the app's chords were Ctrl-S, Ctrl-W, Ctrl-P and Ctrl-PageUp and PageDown. The
  field takes a whole number and nothing else; Go, the dialog's default, refuses
  until it holds one, so Enter on `x` leaves the dialog open rather than closing it
  having gone nowhere. A number past the last line goes to the last, as VS Code
  does and as the area would with a caret written past its value. The column is
  the first, not the one the caret was on: a line is gone to from its start. The
  focus goes to the area afterwards, which matters only from the tree -- from the
  area the dialog hands it back anyway -- because a line is gone to to work on it.
  `line:col` is not read: the ticket asked for a line, and it is one more parse
  for a reader to learn. The palette calls it "Go to line number" rather than "Go
  to line" because `rankBy()` breaks a tie by the shorter title, and every query
  starting `go` ties it with the "Go to <file>" entry of each open tab: the short
  title ranked first and took the row `should move over the ranking the typing made
  when an arrow is in the same read` moves Down from, which failed it. `test/go-to-line.test.ts` covers it; dropping the chord,
  the `disabled`, the clamp or the focus each fails a named test there.

- **One tab row for the life of the editor, over the labels as a function
  (SIG-467).** The first version built a new row whenever a label changed -- a
  file opened or closed, a dirty mark coming or going -- because `tabRowView()`
  read its labels once, and it put the focus back on the new row by hand. The row
  now takes `() => tabLabels(...)` and follows it. With nothing open it draws
  nothing and is out of the focus ring, which is what having no row did. `should
  keep one row of tabs, through opening, a mark and closing` holds the one
  element, and the focus on it while a mark goes.

- **"Reload the whole file tree" is `reloadAll()` (SIG-488).** It called
  `reload()` on the root, which reads the root again and leaves every folder
  opened below it on the listing it had, so a file added in an open subfolder
  did not appear until that folder was closed and opened. `reloadAll()` marks
  every folder that has been read out of date -- an open one is read at once, a
  closed one when it next opens -- and keeps what is on screen until each read
  lands, so nothing closes. The title says the whole tree, rather than the
  folder under the cursor, which `reload(value, { subtree: true })` would have
  been: a command in a palette has no cursor in view to be about. `should reload
  the whole tree, so a file added in an open subfolder appears` adds a file to an
  open folder and to one open inside it, and sees both.
- **Dirty is a comparison, not a flag, and a clean file is not written.** A
  document holds the text as read or last saved and compares, so typing a change
  back out is clean, the settings form's rule. The area keeps `\n` and nothing
  else, so a file is written back with the line ending it was read with -- the
  first in it, `\r\n`, `\r` or `\n` -- and a file with more than one kind is
  made one kind by the first save that writes it. Which is why Ctrl-S on a file
  with no changes writes nothing: review round 1 found the first version
  converting a mixed file on a habitual save while the tab said it was clean.

- **A file that is not UTF-8 is refused, the way a binary one is.**
  `readFileSync(path, 'utf8')` puts U+FFFD in place of every byte it cannot
  decode and says nothing, so a Latin-1 `café` opened as `caf�`, and the first
  save wrote `EF BF BD` over the `E9` -- the same silent conversion as the line
  endings above, with nothing left to convert back from. `read()` decodes with a
  `fatal` `TextDecoder` and says `is not UTF-8`. It keeps the BOM
  (`ignoreBOM: true`), which is what the lenient read did, so a file that has
  one is written back with it. The NUL check reads the bytes first, so a binary
  file is still called binary. A lenient decode fails `should refuse a file that
  is not UTF-8, rather than save U+FFFD over it`, and a stripped BOM fails `should
  write a byte order mark back with the file it was read with`.

- **`q` is an `onKey` on the root, not a fallback.** Quitting over unsaved work
  asks first, and a fallback could not: every fallback on a key runs, so
  `runApp()`'s own `q` would quit beside it without asking. The root's `onKey`
  hears `q` from the tree, the tabs, the preview and the panes' edges, and stops
  it there; a text area and the palette's field type it. The quit dialog starts
  on Cancel and the close dialog on Save, since Save loses nothing and Cancel is
  Escape. With nothing focused, which the editor never leaves it, the runner's
  `q` would still quit unasked.

- **App-wide chords are sequences, and Ctrl-W is one of them.** `bind('ctrl+s')`
  and its siblings come before the focused element, so they work from inside the
  area, and after a dialog's own function binding, so they are quiet while one
  is open. That takes Ctrl-W from the area, which reads it as delete-word; an
  editor's Ctrl-W closes a tab, and Alt-Backspace still deletes a word.

- **The palette reads its cursor in the key handler, never through an effect.**
  The first version moved the cursor to the best match in an effect over the
  ranking, and an Enter that arrived before the next frame -- typing and Enter in
  one burst, which a test's `press()` is and a fast typist is too -- ran the row
  the cursor had been on: `Save`, for a query of `reload`. Effects run with the
  frame. So the field's `onChange` writes the cursor, Up and Down move it over the
  ranking rather than through the list's selection, whose rows are its last
  frame's, and Enter refuses a row the query has since dropped. `should run the
  best match when Enter comes before the next frame` is the regression.
  `commandPalette()` is not used because it is a prompt over a CLI's command
  tree; `rankBy()` and `highlightRuns()` are the half an app's own actions need.
  `openPalette()` hands back the command chosen and the caller runs it, after it
  has put down the flag that keeps a second dialog from opening under the first:
  run inside, Close and Quit -- which ask with dialogs of their own, and so refuse
  while one is open -- did nothing from the palette (review round 1).

- **A preview costs what is in view, and no longer what is in the document
  (SIG-468).** It was `markdownView()`, which builds the whole document, and a
  frame lays the whole tree out again once any text in it changes -- which a key
  in the area beside it always does -- so a preview cost its element count on
  every key whether or not it was rebuilt. SIG-296 measured 145 ms a key beside
  this file at 51 kB, 9,000 elements, and answered with three limits: drawn live to
  16 kB (`LIVE_LIMIT`), after 200 ms without a key to 256 kB (`PAUSE`), and "Too
  long to preview" past that (`MAX_PREVIEW`). Windowing by block was measured and
  refused there, because most of a decisions file is one list and a list is one
  block; `MarkdownViewer` windows by block **and by list item**, builds the pieces
  in view, and holds the rest as spacers ("A Markdown viewer" in
  `packages/sigil/src/components`). `LIVE_LIMIT` and `PAUSE` are gone, and
  `MAX_PREVIEW` was 2 MB, and is 4 MB since SIG-839, below.

  Measured on arm64 macOS on a quiet machine, a key into the text area with the
  preview showing, the median of forty, four runs each in a process of its own at
  160 by 45 (the `key` figure of the editor's `README.md`):

  | File   | Before, drawn live | Before, after a pause      | After           |
  | ------ | ------------------ | -------------------------- | --------------- |
  | 2 kB   | --                 | 5.5 to 5.6 ms              | 5.2 to 5.5 ms   |
  | 51 kB  | 104.6 to 108.2 ms  | 17.6 to 18.0 ms            | 8.2 to 8.6 ms   |
  | 136 kB | 301 to 307 ms      | 87 to 90 ms, or 295 to 299 | 10.7 to 11.5 ms |
  | 255 kB | --                 | 579 to 588 ms              | 14.3 to 14.9 ms |
  | 919 kB | --                 | too long, 9.1 to 9.3 ms    | 38.3 to 39.3 ms |
  | 1.3 MB | --                 | too long                   | 50.3 to 51.7 ms |

  "Before, after a pause" at 136 kB is two answers because it is two regimes: a
  key took 90 ms and the 200 ms timer never fired between keys, or something
  stalled once, the timer fired, the rebuild took 215 ms, and the next key found
  the timer due again -- so half the runs sat in each, and the median of forty
  is whichever the run fell into. Opening the 51 kB file went from 161 to 169 ms
  to 33 to 34, and the 255 kB file from 646 to 661 to 42 to 43. The 3.9 MB file
  (the decisions file three times over) was 197 to 293 ms a key on a loaded
  machine, and is what 2 MB is extrapolated from: a key is about 100 ms there.
  What was left per key was `parseMarkdown()` over the whole source, linear and
  20 to 38 ms a megabyte, which is why there was still a limit and why it is a
  megabyte count and not an element count.

  **`MAX_PREVIEW` is 4 MB since the parse became incremental (SIG-839).** The
  viewer keeps a `markdownParser()` and a key reads the paragraph, list item or
  table it was typed in, so what is left per key is linear in the document and is
  not the parse -- chiefly `markdownParts()`, which describes every block to the
  viewer. Measured on the same build with the two parsers taking turns, the least
  of three runs of forty keys in a process each, on a machine with a load average
  of 30 to 100 (so the wall clock moved two to five times from one run to the next,
  and the CPU time beside it, which moved much less, is what to read): a key was
  64 ms at 1.3 MB, 87 at 2 MB and 214 at 4 MB, and is 31, 39 and 81 -- the table
  under "An incremental Markdown parse" in `packages/sigil/src/components` has
  the rest. A key at 4 MB is what a key at 2 MB was, which is what the old limit
  was set from, so the limit is where the same key cost is now rather than a
  guess at it; 8 MB was 144 ms to 414 ms in the one pass it was measured in and is
  not claimed. Opening is the whole parse and is not what this changed: 260 to 550 ms
  at 4 MB. `scripts/rows.ts` has rows for 2, 4 and 8 MB, which are the repository's
  Markdown over again past its 1.9 MB.

- **The preview scrolls to the top for a new document and keeps its place for the
  same one.** The viewer anchors on the piece at the top across a change of
  source, so typing above the view does not move what is being read; switching
  tabs is the preview's own `scrollTo(0, 0)`, written by an effect over the
  subject. A preview put away -- `source` is `undefined` -- has drawn nothing, so
  the same document shown again starts from the top, as a document opened does.
  `should draw a key in a long document at once, with only what is in view built`
  is the regression: a 20,000-item list, one block and over 256 kB, whose
  heading is edited and shows in the preview in the frame the key was typed in,
  with a count of the viewer's pieces on screen under the height of the screen.
  The test it replaced waited for a pause under fake timers, and the pause is gone
  with it. Of SIG-296's sabotages below, "the preview always and never waiting" was
  about `LIVE_LIMIT` and `PAUSE` and has nothing left to be about; "no preview
  limit" is `MAX_PREVIEW`'s and its test is unchanged.

- **A highlighted 50,000-line file is 2.3 ms a key, and the same file as text is
  2.6 (SIG-843).** It was 29.5 and 2.3 when SIG-296 measured it, and the difference
  was `highlightCode()` over the whole value on every key, which is SIG-382's
  incremental highlight and is built now. Measured again over 1.9 MB of this
  repository's TypeScript: 7.8 ms a key highlighted and 8.2 as text, **neither of
  them the highlight** -- `selectedCharacters()`, the footer's count of what is
  selected, joined and split the whole value on every key to answer 0, 5.5 ms of it
  (removing it, and a profile of the key loop: `pastedBlock()` and the split), and had since SIG-518
  gave the footer a selection to read. It returns 0 before it reads the text now,
  as the comment at its call site already said it did, and `should not read the text
  while the selection has one place` in `test/selection.test.ts` is the regression:
  a text that throws when read. What makes it worth the entry is that the README's
  own table could not have shown it -- the two rows beside each other were both
  slow, and the one that was meant to explain the other read as equal. A figure
  that stops moving between two rows is as much a reason to profile as one that
  moves. `scripts/measure.ts` is the harness, one process per row per run, and
  `README.md` has the machine and the spread; it is run by vitest because node
  cannot read the JSX, and is not in `pnpm test`.

- **Its temp directories are removed by the test file**, the git client's
  arrangement and its reason: one file makes directories, and an `afterAll`
  says what a `tempDir()` copy would.

- **Review round 1 found five things, and each has a test that fails without
  its fix:** Close and Quit doing nothing from the palette; `▸ src/` asserted
  where Windows lists `src\`; the line endings above; a long document's preview
  turned off and on again waiting for a pause, because the preview still
  remembered drawing it -- a preview put away has drawn nothing now; and a
  close test of three tabs, where the tab to the right of the middle one is also
  the last, so "always the last" passed it -- it has four. A paste test that a
  paste typed as keys would also have passed now pastes a tab, which a paste
  keeps and a typed Tab indents.

- **Sabotage: nineteen, none survived once a test was added for the one that
  did.** The Ctrl-Home, the line endings, dirty never true, the tab mark, closing
  without asking, the quit dialog starting on Quit, `q` no longer the root's, the
  palette's `onChange` and arrows, the preview always and never waiting, no
  preview limit, no highlighter, no `onCopy`, opening a file twice, the binary
  check, and Ctrl-PageDown not wrapping each fail a named test. Closing a tab
  always showing the first one survived, and `should show the tab to the right of
  one closed, or the one to its left for the last` is what catches it now.
  Highlighting every file rather than only the ones the lexer reads survived and
  the conditional was deleted, above.

- **The editor's timing is the test's, because a timer the app arms is a timer a
  loaded machine fires late (SIG-690).** The pause this is about, and the test,
  went with SIG-468; what is recorded is why the next timer an example arms is
  held by its test rather than raced. `should wait for a pause before drawing
  the preview of a long document again` failed in three builders' full runs on
  2026-11-24 and 25, while other worktrees ran their suites, and passed alone. It
  asserted that the preview was **not** redrawn after a key and then waited for it
  to be, and the first half read a real 200 ms: `press()` returns after two
  `setImmediate` turns, and on a starved process that is more than `PAUSE`, so the
  preview's own `setTimeout` had already drawn it -- `expected ... not to contain
  'LXong'`, which is the assertion saying the pause had passed, not that anything
  was wrong. Reproduced by running the test alone, 12 to 24 copies at a time,
  against 12 to 30 busy loops: 19 failures of 144 runs, every one that assertion.
  The fix holds the clock rather than racing it: `vi.useFakeTimers()` over
  `setTimeout` and `clearTimeout` only, since a frame is waited for with
  `setImmediate` and faking that would stall `frame()`, then `PAUSE - 1` is
  advanced and the preview is still the old one, and one more makes it the new --
  which is a stronger statement than "not at once, and by three seconds", because
  it pins the interval itself. The same runs afterwards: 0 failures of 144, and
  planting a redraw on every key, or a timer of `PAUSE + 1`, each fails it.

  The helper's lone Escape was the same shape: `press()` slept
  `ESCAPE_TIMEOUT + 30` of real time for the router's own timer, which orders two
  timers 30 ms apart and loses on a loaded runner. It faked the timer functions for
  the length of the key and advanced exactly `ESCAPE_TIMEOUT`, which had a limit
  of its own -- a timer the app armed during that window and which was due after
  it was discarded when the real ones were put back -- and SIG-695 replaced it
  with `pressEscape()` from `@ttylabs/sigil/testing`, which asks the router
  whether it still holds a key and fakes nothing, so the limit went with the
  workaround. The preview test still paints through the renderer's frame timer,
  advancing a tenth of a second rather than calling `frame()`, so that drawing the
  preview not asking for a frame fails it. The other examples' tests, which spelled
  the Escape the old way, use the same helper now.

- **The two "refuse a file" tests waited for `└`, which `└── Loading…` also draws
  (SIG-1348).** `should refuse a binary file, and say so` and `should refuse a file
  that is not UTF-8` each hit vitest's 5000 ms on the self-hosted macOS runner
  (`yojimbo`, node 26) on 2026-12-20, and each passed on a re-run. Read from the
  `test-durations-*` artifacts of the 40 runs then kept, both are 25 to 40 ms at the
  median on every OS and **no passing run of either is slower than 132 ms**, so it was
  one test failing for the whole of its limit and not a slow tail; the rest of the
  file in the failing jobs ran at its usual speed. The refusal path is not slow --
  `read()` is synchronous and `open()` catches what it throws -- and 400 refusals in
  one process and 25 runs of the file under six busy loops reproduced nothing, which
  is also what a race on the clock rather than on the CPU predicts.

  It was a race in `mount()`. It waited for `/[├└]/` as the sign the tree had read
  the directory, and the tree reads it with an asynchronous `readdir` and draws
  `└── Loading…` under the open root until the read lands -- which also matches. A
  `readdir` slower than the two frames `mount()` takes (a threadpool round trip on a
  runner running three jobs) returned it with the loading row on the screen, and the two
  tests pressed `Down` and `Enter` without looking: `Down` had no row to move to,
  `Enter` landed on the root and closed it, and nothing ever pressed `Enter` on the
  file, so `Cannot open` never came and the wait ran to the limit. Every other test
  opens a file through `open()`, which presses `Down` until the cursor row names it and
  so heals the race. `mount()` now waits for a row **and** for the loading one to be
  gone. `should wait for the directory to be read, and not for the row that says it
  is being` delays `readdir` by 300 ms and fails with the old wait, which was
  sabotaged to check it. Found by the round-1 reviewer, who delayed `readdir` and watched
  the root close.

  The other half is that the failure said nothing. `until()` waited 5000 ms from its own
  start, the limit of the test it was in, so a screen that never came was a bare
  `Test timed out in 5000ms` (the `[timed-out test]` line cannot see a body that is only
  waiting on a promise). The deadline is `startedAt + 4000` now, counted from the start
  of the test and not of the call, so a chain of waits cannot add up past the limit, and
  the message says the screen. `go-to-line.test.ts` had the same loop and the same limit
  and got the same change; its `mount()` waits for the file's name, which is not exposed to
  the race. `selection.test.ts` has a third `until()` that asserts at the end and fails with
  the screen already.

  **The audit of the other examples' tree tests found no second race, and
  `selection.test.ts` took the deadline (SIG-1358).** The file manager and the disk usage
  visualizer do not wait for a glyph at all. Their `mount()` and `press()` end in a
  `settle()` that counts every call to the file system (`Files`, `Disk`) in flight and waits
  for three quiet frames in a row, so what they wait for is the read and not the row that
  announces it: a `readdir` slower than two frames keeps `running` above zero, and the
  `Loading...` row is on the screen only while it is. The `├` and `└` in `disk-usage`'s
  assertions are read **after** a `settle()`, never waited for. The three `settled: false`
  mounts in `disk-usage/test/app.test.ts` hold the scan on purpose and wait for what the held or
  replacement scan writes (`Rescanned N files`, or the counts on the map), which is the thing each
  of them is about. Only the file manager has a `Loading...` row (a preview note); the visualizer
  says `Scanning...`. What the audit did find were loops that give up by count and not by clock:
  `selection.test.ts`'s `until()`, two hundred frames however long a frame took, and its own
  `for` after the Right arrow, and the two `for` loops left in `go-to-line.test.ts` beside its
  `until()`. All of them are one wait now, which counts to `startedAt + 4000` from the start of
  the test as the editor's does, and says the screen when it gives up. The count-bounded loops
  in `file-manager/test/app.test.ts` (`waited += 5`) wait on a flag the test's own wrapper
  sets and not on the screen, and fail with `expect(reached)`; they are left.

- **Not done:** undo, which the area does not have; a new file, a rename and a
  delete from the tree; a search; and reading a file changed on disk again.

### A disk space visualizer, a size-sorted tree beside a treemap (SIG-474)

`examples/disk-usage`, in the shape of DiskSpace and borrowing nothing of it but
the shape: everything under a directory as a tree down the left with its total,
largest first, and a treemap of the same tree on the right, one rectangle per
file, nested by directory. One selection between the two, `r` to scan again, and
`d` to delete after a confirm. Where the file manager is about the files, this is
about where the space went.

- **JSX alone, and built.** The screen is two panels, a line and a footer, so a
  second syntax would compare a dozen lines of markup; what the example is about
  is the scan and the map, which are plain TypeScript either way. And the tree
  list view's `row` is typed against its items, which is the half of JSX that pays
  here. So there is no `src/ui.ts`, and `--version` is the one `sigil build` bakes.

- **The disk through a context, and every delete inside a directory a test
  made.** `DiskContext` is the file manager's `FilesContext` again, with three
  calls -- `list`, `stat` (an `lstat`) and `remove` -- and the root. `test/fixture.ts`
  wraps each to count it, so `settle()` waits for the disk rather than a time, and
  records every `remove`, so a test asserts the one path that went. Two test files
  make directories, which is the point the git client's entry gave for the helper
  to earn its module. The contract tests run it in the repository with no provider,
  and it only reads there: Tab, `r`, `q` and Ctrl-C. The `KEYED` entry presses `r`
  and waits for `Rescanned`, which a scan somebody asked for always says -- even
  one that threw away a first scan still running, as it is in the spawned run,
  where the key comes on the first frame.

- **The layout is squarified, in half-block pixels.** Bruls, Huizing and van
  Wijk's algorithm keeps rectangles near square, and on a grid of cells a thin
  sliver is a rectangle that cannot be drawn at all. A `Pixels` pixel is a cell
  wide and half a cell tall, which a cell twice as tall as it is wide makes about
  square, so the layout is done in those and square means square on screen. Edges
  are rounded rather than sizes, so two neighbours round their shared edge the same
  way and meet with no gap and no overlap; `squarify()` and `layoutTreemap()` are
  plain functions, and the library's `test/components/treemap.test.ts` asks them at
  sizes from 3 by 3 up.

- **The depth limit is the cell, not a number.** An item that would get fewer than
  nine pixels (`MIN_AREA`: three by three, two by two of colour inside its edge) is
  gathered with the rest of its directory's small items into one tile, labelled
  `37 more` or `+37`. A directory is divided only where it is at least three pixels
  a side and its largest item has room of its own; otherwise it is one tile under
  its own name. So a deep tree on a big screen is drawn deep, and a selection with
  no tile of its own outlines the tile it went into (`treemapMark()`).

- **Colour is the kind of file, never depth.** Seven kinds -- code, text and
  documents, images, audio and video, archives, binaries, other -- because at 16
  colours there are six hues and a grey, one each, and the selection is bright white,
  which none is. While the map has the focus the selection is green (SIG-497), which
  the archives are too; the band inside the outline and the gap outside it keep it a
  ring, and it matches the panel's green \`:focus-within\` border. At 256 each is an RGB quantized by the library's quantizer; at
  truecolor it is shaded as a cushion (van Wijk and van de Wetering), which is what
  makes nesting show inside a colour. Not at 256: tried there, the cube cut each
  cushion into a few flat bands and moved its hue as it darkened -- a yellow tile
  went olive and then green at its edge, a blue one purple -- so one file read as
  several, of several kinds. Flat colours hold up at 256. Depth was not given the
  colour because it is already drawn, by the nesting and the edges, and the
  question a disk map answers is "what is it", which only a colour says.

- **Two neighbours never merge, at any colour level, because the edge is not a
  colour.** Each tile keeps its last column and row in the terminal's own
  background, and a directory directly under the one mapped keeps one more, so the
  first division reads at a glance. A colour-based edge -- a darker shade, a
  cushion's crease -- is gone at 16 colours, where two code files are the same
  blue. A tile of many files is a checker of two shades rather than solid, which is
  the one difference that survives level 0, where the map is blocks and spaces and
  a selected tile is drawn hollow.

- **Level 0 is `Pixels`' shapes.** At level 0 there is no colour to write, so
  `paintTreemap()` hands `Pixels.blit()` the level and it draws which pixels are on --
  `█`, `▀` or `▄` in the terminal's own colours -- rather than their colours. The
  map decides what is on itself: at level 0 it sets a pixel it wants lit to any
  colour and one it wants dark, a checker's second square and the inside of a
  selected tile among them, to `DEFAULT_COLOR`. This was the map's own blit until
  SIG-476 moved it into `Pixels`; the map still sets a lit pixel to a colour, so
  leaving the level out draws the same blocks with escape sequences in them, which
  `should paint no colour at level 0` fails on. A colour the map picks is quantized
  where it is picked, as the image component does, because degradation happens at
  resolve time and a `raw` paints after it.

- **The map repaints for what its paint reads (SIG-477).** The map and the swatch
  beside each file are `raw`, the image component's trapdoor. The map is built with
  `trackedRaw()`, so the root, the selection and the message it reads while it
  paints are what it is repainted for; it used to be `raw()` beside an effect that
  read the three again and called `invalidatePaint()`. The swatch reads no signal
  and is `raw()`. The layout is cached by the tree's identity
  and the size, so a move of the selection repaints over the same layout. Labels
  are written after the pixels, on a tile's first whole row, and moved off or cut
  short of the outline, which would otherwise lose its corner to a name -- and of
  the band inside it too, which is what stands the outline off the tile beside
  it. A name started on the band had the terminal's own background, so each
  letter kept whatever the half block under it had put in its background: the
  tile's colour in some cells and not in others, moving with the terminal's
  size. That rule moved into the library with the rest of the map (below), where
  `should keep a name off the band inside a mark, and give every letter a colour`
  in `packages/sigil/test/components/treemap.test.ts` fails without it.

- **Every name is black, on its kind's flat colour, at every level -- Chris's
  call.** The ink was black or white for whichever read on the pixel under the
  name's first cell, and that pixel is a cushion's: its kind's colour shaded
  from 0.42 to 1.25 times. Every kind's colour sits near the middle of the
  range, archives' green right on the cut-off, so within one kind some names
  were black and some white. Black on the flat colour reads at 4.8:1 or better
  on all seven kinds (WCAG contrast, measured), white on it at 3.8:1 at best,
  and the sixteen colours already wrote every name in black, so one ink holds
  at every level. The flat colour is the name's background whatever the shading
  under it, since one ink can only read on every name if every name is on one
  colour. In the library the colours are the app's, so it keeps the general form
  of that choice: the ink is picked once per tile, on its flat colour, as
  whichever of black and white has the higher contrast. That is black on all
  seven of this example's kinds, so the map draws what was chosen, and a dark
  colour an app picks still gets white. See "A name's ink is chosen once per
  tile" in `packages/sigil/src/components/AGENTS.md`.

- **The map is the library's `Treemap` (SIG-480).** The layout, the gathering,
  the mark, the paint and the click moved into `@ttylabs/sigil/components/treemap`
  with every decision above, and `src/treemap.ts` went with them. What stayed in
  `map-view.ts` is what is about files: a `DiskNode` read by its `bytes`,
  `children` and `path`; a label with a `/` on a directory drawn whole; the seven
  kinds' colours, handed over as the RGB above 16 colours and the hue of the
  sixteen at 16 (the map works out the darker shade and the bright twin, which are
  the pairs this example used to list); `parent` as `dirname()`, so a file deep in a
  directory drawn whole still outlines that tile; and `moreColor`, which colours a
  tile of gathered items by summing each directory's `mix` rather than counting it
  as its main kind -- the library adds up whole items, and on this repository's own
  scan that turned one tile from code-blue to image-magenta. Measured on that scan
  (28,375 files) at 150 by 45 and 300 by 80, the frame is what it was within the
  noise, and the cells are identical at every level; the bytes are too, but at
  256 colours, where a name is now drawn in black or white as at truecolor rather
  than in the terminal's own foreground. The figures are in the library's entry.

- **The scan is asynchronous, bounded, and shown as it goes.** 48 readers share one
  queue of directories, and a directory's names are all read before another is
  listed. It was a promise for every name behind a limiter of 48, whose queue then
  held every name found and not yet read, and `shift()` on that array costs its
  length: over an in-memory disk 217k names took 8.5 s and 867k took 105 s, where
  the queue of directories takes 0.2 s and 0.8 s, measured as of this change. So the
  queue is an index into an array nothing is taken off. The scan writes its
  counts into one object and the screen copies them on a 100 ms timer, rather than
  a signal write per file. A scan from `r` keeps the last one on screen until it
  ends; one thrown away -- by another `r`, or by quitting -- changes nothing.

- **What a size is.** A file's length (`st_size`), not the blocks it holds, so one
  tree says one total on all three platforms and the tests can assert it exactly;
  a sparse or compressed file is shown at its length, which is the cost. A
  directory is what is in it, its own entry counting nothing, for the same reason:
  `4096` on Linux, a few hundred on macOS, `0` on Windows. Sizes are in powers of
  1000 with one decimal, `8.2 kB`, as the ticket spelt them and as a disk is sold.

- **Links: never followed, and a hard link counted once.** A symbolic link is
  listed and counts nothing -- its own few bytes differ by platform and Windows
  says `0` -- so a link to `/` costs one `lstat`. The root is the exception: it was
  named, so `createDisk()` resolves it once. A file with more than one name is
  counted at the name that sorts first by code unit, decided after the walk rather
  than by which name a concurrent walk reached first, so two scans of one tree
  agree; the others count `0` and the line under the panes says where it was
  counted. Deleting the counted name moves the bytes to the next one
  (`removePath()`), since deleting one name of a file frees nothing while another
  remains. Identity is `dev:ino` read as bigints, because an NTFS file id can pass
  2^53 and two files would compare equal.

- **A directory on another device is listed and not entered,** as `du -x` reads
  one. Scanning `/` on Linux would otherwise wander into `/proc`, whose `kcore`
  claims 128 TB, and into network mounts. A test cannot make a mount point, so it
  wraps `stat` to report another device for one directory.

- **A directory with two paths is entered once, and not deleted at the other.** On
  macOS `/`, `/Users` and `/System/Volumes/Data/Users` all report one device, so the
  rule above let a scan of `/` read the data volume twice and count it twice. The
  two paths do share an inode, so a directory already entered by `dev:ino` is listed
  with `also`, where it was counted, and no contents. The queue is in the order
  found, so the path nearest the root is the one entered. Such a directory says
  `0 B` and is the real one, so `d` and `t` refuse it and any directory above it
  (`countedElsewhere()`) rather than ask about deleting nothing.

- **A tree too big for the heap is a scan that failed, not a process that died.** A
  scan of a whole Mac ran for 33 minutes and then V8 aborted at its heap limit. An
  abort runs no JavaScript, so nothing put the terminal back: the shell was left on
  the alternate screen with every move of the mouse typed into it. Two things
  answer it. A node is small: the scan fills in the nodes it returns instead of
  building a second tree from a first, and a file with one name is a `FileNode`,
  which holds its name, its bytes and its directory's path, one string shared by
  everything there, and works the rest out when it is read. That is about 165 bytes a
  name where it was 400 and a peak of several times that, so 7.5 million names fit
  in 1.3 GB. And every 4,096 names the heap is looked at, and past 85% of its limit
  -- less the 96 MB V8 counts in it for new objects, or a small heap still aborts --
  the scan throws, which the map shows as it does any scan that failed. The
  totals are added up in slices of 12 ms, so the screen takes keys meanwhile.

- **Delete is permanent and starts on No.** The file manager's rule, for the
  reason it gives: a confirm that loses work starts on the answer that loses
  nothing. (It also said there was no trash that worked the same on three
  platforms without a dependency; SIG-481 wrote one, and `t` below is it.) The message says what is going and how much. The root is not
  deleted from here, and nothing is while a scan runs, since the tree on screen is
  about to be replaced; nor does `r` scan, or `d` ask again, until the disk has
  answered a delete, since a scan under an `rm` reads half of what it removes. A delete takes the sizes down at once, over the tree as it
  is now -- a new tree sharing every subtree it did not touch, so the list keeps
  its rows -- and a delete that fails part of the way scans again, since what is
  left is not something to guess at.

- **`t` moves to the trash, beside `d` (SIG-481).** The file manager's entry
  says why `d` is unchanged and `t` starts on Yes; this one keeps the same keys
  and confirms. Three things differ from a delete. The line says the bytes are
  freed when the trash is emptied rather than that they were freed. A trash that
  `trash()` reports inside the directory scanned -- a home directory on Linux,
  whose trash is `~/.local/share/Trash` -- is scanned again rather than taken
  down, since the bytes only moved within the tree. And a refused trash does not
  scan again: `trash()` moves the item whole or leaves it, so there is nothing to
  read. The guards are the delete's -- not the root, not during a scan, and
  nothing else while it is on its way -- by being one function, `removeSelected()`.

- **`u` takes the last `t` back, as the file manager's does (SIG-489).** The
  file manager's entry says why. What differs is what comes after: the bytes
  are back in the tree, so it scans again rather than working out where they
  go, and the item is selected once the new scan is in the tree. That selection
  is made in the effect that reloads the tree for a scan, right after
  `reloadAll()`, rather than by a `pick()` once the rescan has resolved:
  measured, that one left the cursor on the item's old neighbour, the row the
  take-down had moved it to, because the new scan's rows are only in the tree
  once that effect has run. `should take the last trash back on u, scan again,
  and select what came back` fails both ways -- with that `pick()` instead, and
  with no selection at all. The delete's guard is held while the restore runs, so
  `r`, `d` and `t` wait for it.

- **The tree's children are a function, and every scan write reloads them.**
  `TreeListView` keeps what a branch's function returned, by value, until it is
  told otherwise -- right for a directory read off the disk, wrong for a tree a
  delete or a rescan replaces, whose branches keep their values and change their
  children. So an effect over the scan calls `reloadAll()` (SIG-479): every open
  branch reads again over the new tree and a closed one when it opens, and the
  cursor, the open set and the scroll stay put. It was a getter until SIG-479 gave
  the tree a way to be told, which routed around the cache rather than using it.
  Each node's choice is still made once, so a read again hands back the same
  objects for a subtree the delete did not touch and the list keeps their rows; and
  a branch is read only when it opens, so a tree of 180,000 names costs what is
  open.

- **Enter is the tree's `onActivate`, described as `map it`.** It was the panel's
  for a while, because `describeListView()` could only say `enter open`, and a
  footer saying `open` beside `map it` is two meanings for one key -- which cost a
  double click on a row, since that is `onActivate` too. SIG-478 gave the
  describers the word: `describeTreeListView(input, tree, { activate: 'map it' })`.
  So a double click on a row maps it, as Enter does, and a click on the map
  selects. The test sends both clicks in one read, as a fast double click arrives.

- **The mouse is on.** A treemap is pointed at, and nothing on screen is text
  worth selecting, which is what a terminal reporting the mouse gives up. With
  motion since SIG-492, so that the line under the panes says what the pointer is
  over on the map -- name, size and share, or `40 more in work` for a tile of
  gathered files -- and the selection again once it leaves. A line rather than a
  tooltip, recorded under "A treemap" in `packages/sigil/src/components`.

- **The map takes the focus, and the arrows on it (SIG-491).** The library's map
  is focusable and moves between tiles by arrow, so the selection's keys --
  Backspace, `d` and `t` -- moved from the tree's panel to the box around both
  panels, where they reach it from either, and are described with that box as the
  scope. A pick on the map, by a click or an arrow, opens the tree down to it and
  no longer moves the focus to the tree: it did so because the map had no keys,
  and now it would take the focus off the map after every arrow. Enter on the map
  is its `onActivate`, `map it`, the tree's word for the tree's Enter -- and so,
  since SIG-498, is a double click on a tile, as on a row.

- **`printable()` is the library's, as the file manager's is.** It was the file
  manager's, written again: a one-line rule, but a rule, and the root file says a
  helper has one definition, while an example is a unit somebody copies, so
  neither could import the other's. SIG-475 published it from
  `@ttylabs/sigil/element`, beside the text element whose set of control
  characters it shares, and both examples import it. SIG-484 widened it to mark the
  bidi controls and zero-width spaces too, so two names that differ only by one are
  told apart; both examples already drew every name through it and needed no change.

- **Sabotage: ten, two survived, and one of those has a test now.** A delete
  confirm starting on Yes, a device check that enters every directory, an edge
  coloured like the tile, a hard link whose bytes stay with a deleted name, a map
  that does not follow the selection out, a delete allowed during a scan, a
  selected tile drawn solid at level 0, and a failed delete not scanning again each
  fail a test. The hard links counted at whichever name the walk reached first
  survived, because a directory lists in byte order on the machines the suite runs
  on; the test now lists it reversed. The effect that called `invalidatePaint()`
  survived: a frame paints the whole tree once anything changed, and nothing in the
  app changes the map without changing a line of text beside it, so removing it
  changed no screen. SIG-477 replaced it with `trackedRaw()`, and
  `test/map-view.test.ts` mounts the map with nothing beside it, so building it with
  `raw()` again fails both of that file's tests.

- **Review round 1: eight findings, six fixed, each with a test that fails
  without its fix.** `r` and a second `d` were let through once the confirm
  closed and before `rm` returned, so a scan could read a directory half removed
  and put it back; the delete now holds both until the disk answers. A thrown-away
  scan's progress timer ran until its walk next looked at the signal, writing its
  counts over the scan that replaced it; it stops on the abort, and a read it had
  queued is never made. An item with room on paper could be laid as a sliver under
  half a pixel and round to nothing, and selecting it outlined the whole
  directory; `markFor()` now outlines a rest only for an item in it, and nothing
  for one not drawn. A rescan that failed over a tree said only `Scan failed`; it
  says why. A root that could not be listed was called empty. And the symlink test
  returned early where links cannot be made, passing on Windows while asserting
  nothing; it is skipped there now. Also added: the limiter's bound, a file whose
  `lstat` fails, and deleting the hard-link name that did not count. Not fixed: a
  file length past 2^53 bytes, 9 PB, is rounded by `Number()`; no file is that long.

- **Review round 2, over round 1's fixes: three findings, all fixed.** The
  thrown-away-scan test waited on the wall clock and could flake on a slow runner;
  it now waits for the first scan to be inside its read and for the replacement to
  say `Rescanned`. Worse, it had passed its sabotage for the wrong reason: a scan
  held in one subdirectory still rejects as soon as any other branch reads the
  signal, so its timer stopped anyway. Held at its very first read, the timer
  outlives the scan, and removing the fix fails it. A directory mapped with Enter
  that could not be read was still called empty: the map now reads the note off
  the directory it shows. And the queued-read test aborted before anything was
  queued, so a check outside the limiter passed it; it aborts while one read is in
  flight and two wait.

- **The scan is a resource, and the rescan that was written by hand is gone**
  (SIG-792). `rescan()` aborted the scan it replaced, kept a `running` controller
  and tested `aborted || disposed` after every `await`; that is
  `createResource()`, so the key is `request`, a `State` that `rescan(again)`
  sets to a new object each time -- a counter would do, but an object holds `again`
  as well, which is what the status says once the scan ends, and `Object.is` is
  what makes `r` start a scan when nothing else changed. The load is the walk with
  its progress timer, which still stops on the signal; what lands is applied by an
  effect on `latest()` and what fails by one on `error()`, so a scan that fails
  leaves the tree it had, and says why on the map or in a toast as before. The
  scan stays a `State` and is not the resource's own value, because a delete
  writes it too. Progress is cleared by an effect on `pending()` rather than
  by the load, so a load that was overtaken cannot clear the counts of the one that
  replaced it.

  Two things the review of the port found, both pinned. The resource starts its
  load a frame after the key changes, so what a scan asked for is written by
  `rescan()` itself (`ask()`: counts, no failure, `Rescanning...`) -- `d` and
  `t` ask whether a scan is running by `progress`, and with it written by the load
  a delete could be confirmed, and run, under a scan that had been asked for and
  not yet begun. And `error()` notifies by `Object.is`, so a disk that fails twice
  with one error object would be heard once: the load throws a new `Error` of its
  own each time. A test that an overtaken scan is dropped holds the first scan
  after its listing, adds a file, replaces it and lets the first go; that scan then
  ends by finding its signal fired, which is an error, so what the test pins is that
  the screen says nothing of it -- the walk always looks at the signal, so a scan
  that answers after being overtaken cannot be made from outside, and the
  resource's own tests are where that case is.

- **Not done:** renaming and opening files, which the ticket put out of scope; a
  filter by name or kind; the blocks a file holds, as against its length;
  and watching the disk, which `r` stands in for.

### An interactive shell, in the shape of gcloud interactive (SIG-714)

`examples/cloud-shell`. A transcript of what was typed and what it printed, a prompt
under it with a completion menu that opens upward from the word, and a help pane
under the line that follows it. The commands are a simulated cloud, three levels
deep -- `compute instances create <name> --zone <zone> --machine-type [type]`,
`storage buckets list`, `iam service-accounts list`, `config set <property> <value>`
-- and the point of the example is that **none of the editing, the completing, the
reading of the line or the running of it is the example's**. `Repl()` is the line,
`commandLine()` (SIG-747) reads the schema and runs it, `helpView()` draws the full
help, and `src/shell.ts` is the glue between them and a layout. This is the claim
SIG-712 makes -- the inline-first `Repl` is one implementation that a full-screen
layout places as well -- and it held without a change to `Repl`.

- **Written twice, like `hello`.** The screen is a header, a scroll box, a `Repl` and
  a pane, and the markup is small enough that the two syntaxes can be read against
  each other, which is what the twins are for. `src/shell.ts` holds everything the
  twins share but the markup, `useShell()` as `useBrowser()` is the log browser's,
  and `src/cloud.ts` is the world and the schema over it, which has no screen.

- **The help pane is `Repl`'s `footer`, and it is five rows of a bordered box.** The
  ticket's choice was a scroll box, or the usage, the description and the entry for
  what the cursor is on with the rest behind a key. The second, because a scroll box
  in the pane takes the focus from the line or fights the transcript for the keys:
  the line has to keep every key it has, and the transcript already scrolls with
  PageUp and PageDown as fallbacks. So the pane is a **fixed height**: the usage
  with the part under the cursor marked, the command's description, the option or
  argument under the cursor with its description and whether it is required or what
  it defaults to, its `choices` once the cursor is on its value, and the keys. The
  height is fixed so the line does not move as the help changes under it, which is
  also why the popup is `above`: a popup below would push the pane down every time
  it opened. The full help is `helpView({ contexts })` in a `Modal` over a scroll
  box, on **F1**, for the deepest command the line names; Escape gives the line back.
  The footer is the right place and not a second element: it is called in an effect
  with the line and the cursor, so it follows both, and it reads a `State` that the
  loaded tree sets, so it is drawn again when the tree arrives.

- **What `commandLine().at()` hands back is data, and the pane is drawn from it.**
  `paneOf()` turns a `CommandLinePlace` into rows -- usage parts, the slot, the
  choices -- and each root draws them, so there is one reading of the place and
  two spellings of the markup. A choice is marked where it begins with the word
  being typed, which are the ones Tab would complete.

- **`q` is a letter and leaving is `exit` or Ctrl-D.** The line has the focus from the
  first frame, so `runApp()`'s `quitKey` is passed `false`, which the contract's own
  text says an example that needs the letter does. It is defence and not behaviour:
  `quitKey` is a fallback and the line or a dialog always holds the focus, so under the
  defaults a `q` never quits either (probed by review), and nothing can pin it. Ctrl-D on an empty line is the editor's and ends the app with `0`,
  through `Repl`'s `onExit('eof')`: `runApp()`'s default `quit` is Ctrl-C alone, so the
  example passes no `quit` (SIG-749 removed the one it used to hand over). `appOptions`
  in `shell.ts`, spread by both entries, is `quitKey: false` and nothing else. `exit` is
  `commandLine()`'s `session.exit`. `examples.test.ts` has a `QUIT` table for the
  contract's `q` and this example is in it with `exit` and Enter, the contract's way
  out, which is a command and not a key; `test/entry.test.ts` spawns both entries and
  ends them on Ctrl-D, which is the one place the real entry's path to exit `0` is run.

- **The history is under the app's state directory, and the contract test points that
  somewhere that is removed.** `replHistoryFile('cloud-shell')` is `$XDG_STATE_HOME/cloud-shell/history`,
  shared with any other session. `paths.state()` reads the variable once, on first use,
  so `examples.test.ts` sets `XDG_STATE_HOME` to a temporary directory in a `beforeAll`
  before any example is mounted, and a spawned entry inherits it: submitting `exit` is a
  line, and a line is written. `test/app.test.ts` gives each mount its own file through the
  environment context, the log browser's pattern.

- **The transcript follows its newest output with `ScrollBox`'s `tail` (SIG-750).** It
  used to hear its own content grow: the column of entries had an `onResize`, which a
  frame calls after the layout that made it taller, and scrolled the viewport to
  `scrollRange(viewport).y`, and PageDown clamped for itself, because `scrollTo()`
  took any number and an offset past the end drew nothing. Both halves are the scroll
  box's now -- `tail` in both roots, and a clamp at layout -- so the shell carries no
  range arithmetic, and PageUp pauses the follow while PageDown back to the bottom
  resumes it. PageUp and PageDown are fallbacks, so they reach the box the line is not
  using.

- **The command tree is the app's, and it leaves out what a shell has no use for.** The
  parser adds `completion` and `schema`, a script for the user's own shell and the
  commands' input as JSON Schema; `completion: false` and `schema: false` take them out.
  `exit` (and `quit`), `history` and `help` stay, which are the session's and the
  parser's. `reset` is hidden, with a `!` in its name, so it runs and no list offers it,
  which is the hidden command the ticket asked for and is checked in the popup and in
  `help`. Every command is inline: a shell over a routed directory would read its tree a
  level at a time as the line names it, which `commandLine()` does and an example of a
  few commands does not need.

- **The twins do not read the spaces in a literal alike, so a string that has to match
  is one constant.** JSX folds a run of spaces in a text child into one -- the formatter
  does it to the source, so `F1 full help   PageUp` was already one space in
  `root.tsx` by the time anybody ran it -- and the `ui` tag keeps them. The two drew
  different panes, which `should draw the same screen in every syntax` caught in the
  full run and not in a filtered one. `START_HINT` and `KEYS_HINT` are in `shell.ts`
  and both roots interpolate them.

  That is the rule now rather than a one-off (SIG-754): spaces that matter in JSX go
  in an expression, `{'a   b'}`, and the `ui` tag keeps its own rule. A shared
  constant is still the way to make two twins agree on a string, and an expression
  is the way to make one JSX file keep it. The reason, with the reproduction, is
  under "Whitespace follows JSX's rule" in `packages/sigil/src/template/AGENTS.md`.

- **Help and errors are what `main()` wrote, with the colour taken off.** The run's
  `stdout` and `stderr` are the entry's own sinks (SIG-745), so a command's `writeOut()`,
  help and a rendered error land in the transcript and none of it reaches the terminal
  under the app. A `text` element draws an escape sequence's characters and not its
  effect, and help is written in colour wherever the process's own terminal has it, so
  `plain()` strips it. An error is in the `sigil-error` role and the line it belongs to
  carries its exit code.

- **Ctrl-C while a command runs is still 130, and the shell ends its line with that
  code (SIG-752, SIG-759).** `commandLine().run()` saves `process.exitCode`, clears it, and
  puts it back when the command ends. The entry sets the code when the app ends, which is
  while a command that takes a moment is still running, so the restore was the later write
  and the process left with `0` after an interrupt. The shell used to write the app's code
  again once the line was done, then disposed its line and left the rest to `run()`; it now
  hands the app's code to `line.end()` as `app.exited` settles, and a line still running
  writes that code when it finishes -- including one that **fails** after the interrupt,
  which `main()`'s error handler would otherwise leave as 1. `compute instances migrate`
  is that command: it waits its latency and then fails for the one zone that is out of
  capacity, as a real cloud does, and it is the only command whose failure arrives late.
  Pinned by `test/entry.test.ts`, which interrupts `compute instances stop` and `migrate`
  in both entries; an idle interrupt could not see either. The rule and what it cannot see
  are under "A host ends a session with `end(code)`" in
  `packages/sigil/src/components/AGENTS.md`.

- **A history file that cannot be read is an entry in the transcript.** `createHistory()`
  reports it while it is being built, so what the handler reads is declared before it
  (it was a `let` after, and the handler's own error killed the app at start). With no
  line typed yet there is no entry to write into, so the message is one of its own.

- **Which of SIG-743's four it needed: none.** Held multiline rows are never edited
  here, a forward search through the history is not asked for, a `disabled` condition
  has nothing to disable -- the line holds its own keys while a command runs, and a modal
  holds them while it is up -- and no command writes to `process.stdout` itself, since
  `writeOut()` goes through the sink. The things it did find are not `Repl`'s: the
  default `quit` above, `ScrollBox`'s missing tail, `run()` resolving no value, and
  `choices` being a list read once, so a command name argument (an instance) cannot be
  completed from a world that changes -- which SIG-753 answered with `complete`, below.

- **Instance names are completed from the world, by a `complete` source (SIG-753).**
  `describe`, `start`, `stop`, `migrate` and `delete` take an instance, and the
  argument's `complete` reads `world.instances` each time the cursor is on it, so a
  name made by `create` is offered at once and one removed by `delete` is not -- which
  the `choices` the ticket started from could not do, being read once. It suggests and
  does not require: `describe nope` is still the command's own "was not found", since
  an instance is looked up when the command runs. `create` takes a name that does
  not exist yet and has none. The source is one function in `cloudSchema()` closed
  over the world, and neither root nor `shell.ts` knows about it. It returns
  `{ value, description }` with the zone and the status as the description (SIG-782), so
  the popup shows `us-central1-a RUNNING` beside `web-1` and zsh's menu does the same; bash
  has nowhere to show one. The decisions are
  under "A completion source" in `packages/sigil/src/completion/AGENTS.md`.

- **The wheel scrolls the transcript under `--mouse`, for the chat's reason (SIG-755).**
  `--mouse` is on both entries and is `runApp()`'s `mouse`, off by default: a terminal that
  reports the mouse stops selecting text, and a shell's transcript is text somebody
  copies a command's output out of. `ScrollBox` read the wheel already, and a notch up
  pauses `tail` as PageUp does, so the example's change is the flag and its test --
  `should scroll the transcript with the wheel under --mouse, and pause following`, and
  `entry.test.ts`'s two per entry for the line that hands the flag over. See the chat's entry
  for the decision, which is one.

  **A drag selects and copies under it too (SIG-856)**, by the same call as the chat's, `enableSelection(app.view, app.input, { copyOnRelease: true,
  keys: false })`: the copy-on-release handler was first written in each example and is the
  framework's now, as `copyOnRelease`, so nothing is copied between the two. The decisions are the chat's, and the default is still off and still
  Chris's to settle once he has tried OSC 52 in his terminals. Two differ. **The help pane
  under the line is `selectable={false}` as well as the header**: it is the shell's hint rather
  than output, and a drag from the transcript down to the line would otherwise copy the usage
  and the keys with it. And what is selected is the transcript's own text, which is where
  `acme-assets` in the test comes from: `should copy what a drag selects over OSC 52, and go on
  scrolling with the wheel`, `should copy a rectangle with alt held, and nothing for a click`
  and `should leave the header and the help pane out of what a drag copies`, with the entry
  test per entry. A drag over the F1 help dialog copies too (SIG-876), which `Modal` used to refuse: its backdrop now lets the router hear a drag that began in the panel. `should copy what a drag selects over the help behind F1` is the test. The pane's `selectable={false}` is about its text: its
  border is a box's and is copied with a drag that crosses it, which the framework does on
  purpose. A release only copies when an unshifted press began it, so a stray release does not
  put an older selection on the clipboard again.

- **The F1 help is as wide as the terminal, up to a limit, and follows it (SIG-755,
  SIG-879).** It was a dialog of 74 cells with the help drawn for 68, whatever the screen
  was. A `Modal` is never wider than the screen, so on a terminal of 60 columns the panel
  shrank and the help inside it did not: its lines ran to the dialog's edge and were cut
  there rather than wrapped. `helpWidths()` takes the terminal's width at the moment of F1
  and returns the dialog's width and the help's, which is six less -- the border and the
  padding on both sides, and the scrollbar's column, plus one cell of gutter of our own so that the help does not
  touch the scrollbar (measured: five would draw, and look worse) -- and
  `helpView()` wraps what it says to that. The limit is `HELP_MAX_WIDTH`, 100, because a
  line of help is something to read and a terminal of 200 columns is not a reason to make
  one 200 cells long; on a 160-column terminal the dialog is 100 and centered. It was read
  once and not followed, and SIG-879 followed it by closing the dialog and opening the next at
  the new size with the offset carried across by hand, because the `Modal` took numbers.
  **SIG-892 gave it a size that is a signal, and the close-and-reopen is gone:** the shell
  keeps the terminal's size in two `State`s, `columns` and `rows`, written by one
  `terminal.onResize()` subscription that lives as long as the shell does, and the dialog is
  opened once with `width: () => widths.get().dialog` and
  `maxHeight: () => helpHeight(rows.get()) + HELP_CHROME_ROWS`. The terminal's size is not a
  signal, so a function that read `app.terminal.width` would have been asked once; the two
  `State`s are what the functions follow. The help itself is wrapped to a width, so it is
  drawn again inside the scroll box by an effect over the body width, in the body function so
  that the dialog owns it -- the scroll box, its viewport, the focus and the offset are not
  touched, and a height-only resize does not rebuild the help at all, because the width is a
  `Computed` that has not moved. `should be the same dialog after a resize` holds the
  backdrop element it opened with across a shrink and a narrowing. Below about 30 columns
  `helpView()` cuts a line rather than wrapping it, which is its behaviour at a width that
  small and not this example's.
  **The height is the same rule (SIG-877, SIG-878, SIG-879).** It was a scroll box of 12 rows
  whatever the screen was, so the dialog did not fit a terminal of 16 rows and left most of a
  tall one unused. `helpHeight()` takes `app.terminal.height` and returns the rows
  the dialog leaves once its own five are taken -- the two borders, the title, the blank row
  above the buttons and the buttons, measured off the drawn dialog -- between
  `HELP_MIN_HEIGHT` (4) and `HELP_MAX_HEIGHT` (30), so the dialog fills a terminal of 9 to 35
  rows and stops at 35 on a taller one, because help is read and not scanned. **That is a
  ceiling and not the height (SIG-878):** the scroll box is as tall as the help is, up to it,
  so a short help is a short dialog and not a screen of blank rows over the transcript -- at
  24 rows `compute` used to cover the whole screen and is 15 now. The ceiling is
  the `Modal`'s own `maxHeight` (the cap plus the five rows) over a `ScrollBox` with
  `min-height: 0`, which the layout shrinks inside the panel: the box is as tall as its help up
  to the cap, and the panel is as tall as the box. Before SIG-892 the cap was a `max-height` on the
  `ScrollBox` itself, which is the same height by another road. It was
  asked of `renderHelp()` instead, which draws the same tree as text at the same width, for
  as long as a column measured a child's automatic minimum as its content even when the
  child declared `min-height: 0` and a `max-height` (measured: a panel of 22 rows around a
  scroll box capped at 8) -- the engine's, which SIG-891 corrected, so the count of the
  help's rows and the second drawing of the tree it needed are gone. Followed on a
  resize like the width. Below 9 rows the cap is
  held at `HELP_MIN_HEIGHT`, and what the dialog does on a screen shorter than that is not measured. Tests are under `the help behind F1` in
  `test/app.test.ts`: the dialog's width read off its border at 44, 60 and 80 columns, text
  that is cut at 44 with the old fixed width, the limit at 160, the height read off the
  same border at 16, 20, 22, 34 and 74 rows, a short help (`compute`) as tall as itself at 24
  and at 74, and the resizes of SIG-879: shrinking keeps the Close button on the screen,
  growing stops at the help, the width follows, the scroll position is kept, and a dialog
  that was closed does not come back.

- **Not done:** the transcript is not selectable as text beyond the terminal's own (which is
  what `--mouse` costs); and the output formats are `--json` alone, since `yaml` and `csv`
  are the app's to register.

### A TypeScript REPL, inline in a gallery of full-screen apps (SIG-716)

`examples/ts-repl`. The Node REPL with TypeScript: the line highlighted as it is typed,
`.` completing the properties of what is before it, the footer saying what the name under
the caret is, a line held while a bracket or a template literal is open, history, and
Ctrl-C, Ctrl-D, Ctrl-R and Ctrl-S. Like `cloud-shell` the example is glue -- the editing
is `repl()`'s and what a line means is `src/session.ts` -- and unlike it, and unlike every
other entry in this file, **it draws inline**: the prompt, popup and footer are the only
live region, and what a line prints goes into the scrollback above them.

- **It is the gallery's first inline example, and not a demo.** The ticket's choice was
  here or `demos/`. A demo is one idea in one file with nothing to test, and this is
  eight modules and a suite whose point is that `repl()` carries a whole program
  -- which is the claim the gallery exists to make. What it costs is the contract: every
  rule above is about an app that takes the screen, and the example has no root
  component, no alternate screen and nothing to refuse piped (piped it **reads lines**,
  which is `repl()`'s, and is the feature). So `examples.test.ts` has an `INLINE` list,
  explicit like its `QUIT` table, and an example on it is held to a smaller contract
  instead of being skipped: the manifest, no `build` and no `bin` (it is run as it is, by
  `node src/index.ts`), no root module, and an `entry.test.ts` that spawns the entry and
  asserts nothing reached stderr. Its entry is `src/index.ts` and not `src/ui.ts`,
  because there is no `ui`-tag twin for that name to be the other half of. It has no
  `turbo.json`: with no build there is no type check to hash.

- **Completion and the footer run nothing of the program's, and that is a rule about what
  is reachable rather than a check on what ran.** `node`'s REPL gets it from an inspector
  session evaluating with `throwOnSideEffect`; this takes the other option the ticket
  allowed, and walks a **chain of names** -- `a.b.c` -- and stops at anything it would
  have to run. A name is read off a property descriptor and only a data property is
  followed, so a getter is listed with the hint `getter` and the footer says `getter, not
  read`; a proxy is never asked anything, since `getPrototypeOf` and `ownKeys` are traps;
  and the first name is read off the context's global by its descriptor too, with a
  lexical binding (`const`, `let`) evaluated by name, which reads a variable and throws
  in its temporal dead zone -- that is "not found". **The first name is walked down the
  global's own prototype chain by descriptor too**, with a proxy ending it, and evaluated by
  name only when nothing on the chain has it, because a name that is not an own property still
  resolves through its prototypes and a getter or a proxy there would run (found by review
  round 1, with `Object.prototype` and `Object.setPrototypeOf(globalThis, proxy)`). The
  global is captured once when the context is made, since `globalThis` is a name a program
  can rebind; a lazy host global is read only while its descriptor's getter is still the
  function the REPL installed, which the program may have replaced; and a constructor's name
  is read through its descriptor, since a class can declare `static get name()`. The sandbox
  has **no prototype**, since the name lookup that reads a lexical binding resolves through
  the sandbox's own chain and that was the host's `Object.prototype`, which any value that came
  from the host (`console`, `process`, a required module) reaches. **A `const`, `let` or `class`
  is read by name before the descriptor walk**, because it shadows a global property of the same
  name (`const crypto = ...`) and reading it runs nothing; only names from a line that ran are
  kept, so one that failed halfway is not taken for a binding. `debugger` is not evaluated.
  What is out of scope: a program that reaches the _host_ global (`process.exit.constructor(
  'return globalThis')()`) and redefines `process` or `navigator` there, which is host
  tampering and not a thing a completion should be written against. A call or an index before
  the dot (`foo().`, `a[0].`) is not a chain of names and completes to nothing.
  **A primitive literal is the one thing before a dot that is not a name and is still
  answered (SIG-813)**: `'abc'.`, `"abc".`, a template with no substitution, `(42).`, `42..`,
  `1.5.`, `10n.`, `true.` and any of them in parentheses. The rule above is "stop at anything
  that would have to run", and a literal is not a call: what it is, is known from how it is
  written, so `literalEndingAt()` in `src/scan.ts` reads only its kind off the lexer's own
  spans and hands back `''`, `0`, `0n` or `false` as a stand-in -- nothing the person typed is
  evaluated.
  The names are then read off the wrapper's prototype by the same descriptor walk as any
  other value, with a getter listed and not read, and **the wrapper is made by the context's
  own `Object`**, captured when the context is made as the global is: the host's would answer
  for the host's `String.prototype` and miss `String.prototype.shout = ...`, which `node` offers.
  What it does not answer, and is stated rather than found: `42.` (the dot is the number's own),
  a call with a literal for an argument (`f(42).`, `f?.(42).`, `f<T>(42).`, `f!(42).`) or after a call, a tagged template, a
  template with a substitution (its value is a string, but the line is code and not a literal),
  a regular expression (an object, with `lastIndex` and a flag set that the stand-in cannot
  say), a sum in parentheses, and `null` and `undefined`, which have no properties. The footer
  names the literal as it was typed (`'abc'.length`, `number`).
  The inspector route was not taken because it runs code under a flag the engine owns,
  needs the context's id out of a debugger protocol, and answers the question for
  expressions this is not trying to answer: `foo().` completing from what `foo` returns
  is a type checker's job, and the ticket says this is not one. **A function's `toString`
  is not asked either**: a class is told by `Function.prototype.toString.call()`, the
  built-in, since the program may have written its own. Pinned by
  `test/session.test.ts`, each with a counter the program bumps from the thing that must
  not run.

- **The footer is runtime facts, and says what they are.** `describe()` in
  `src/runtime.ts`: a function is `function max, 2 parameters` (its declared
  `length`, which is the arity a type would give for a plain signature and is not one), a
  class is `class Foo`, an object is the class that made it or `object, 2 keys`, a
  `Map` and a `Set` carry their size, an array its length, a string its length, and a
  number is `number` whatever it was annotated as. Nothing in it is a type: no generics,
  no unions, no optional parameters, and a `const p: Point = ...` is `object, 2 keys`.
  That is the claim the ticket asked for -- "this is not a type checker, and the footer
  says so by what it shows" -- and the README says it again. With nothing under the caret
  the footer is a line of what to press and not nothing, because an inline region that
  grows and shrinks a row as the caret crosses a name is a prompt that jumps.

- **Types are stripped by `stripTypeScriptTypes()` and it warns, once, and the warning
  reaches the screen.** Checked: it is `ExperimentalWarning: stripTypeScriptTypes is an
  experimental feature` on stderr on first use, on Node 24 and in every version this
  repository supports, and in a terminal that is a line written between two prompts. The
  dynamic `import()` a script is given (`vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER`,
  needed so that `await import('node:os')` works in a context) warns the same way on its
  first use. `src/quiet.ts` wraps `process.emitWarning` once and drops **exactly those two
  messages**; anything else it is handed goes where it was going. The warning is for
  whoever builds on the feature, which the person at this prompt did not, and the README
  and the banner say the features are experimental and that types are stripped, not
  checked. `test/entry.test.ts` runs a session that uses both over a terminal and asserts
  stderr is empty, which fails with the wrapper removed. What the stripper erases is
  replaced with spaces, so a column is where it was.

- **An `enum`, a namespace with a body and a parameter property are said, not thrown.**
  Node cannot erase them -- see "A command module may be TypeScript, and nothing compiles
  it" in the root file -- and its message is `TypeScript enum is not supported in
  strip-only mode`, a sentence about a mode this REPL never named. `strip()` turns
  `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` into a `TypeScriptError` that says types are
  stripped and nothing is compiled, lists the three, and says a const object does for an
  enum; it is printed as it is, and any other error is `Uncaught <name>: <message>`.
  A line that is not TypeScript at all stays the `SyntaxError` the parser gave it, and
  carries the stripper's own error as its `cause`, which is the only place the position of
  that error is (SIG-814, "A line is held" below).

- **Top-level `await` is a rewrite of the declarations above it, and has limits that are
  written down rather than guessed at.** A script cannot `await` and an async function
  keeps its declarations, so a line that does not compile as a script is tried as
  `(async () => (<line>))()` -- an expression, whose value is the line's -- and then as
  `(async () => { <line, lifted> })()`. The declarators are written from the code and not
  from the lexer's blanked copy, which erased every string, template and regular expression
  in them (round 2) -- less the comments at either end of each (`codeIn()`, which reads
  `Scan.comments`, since the blanked copy cannot tell a comment from a string): a name with
  no value is written three times, `x = typeof x === 'undefined' ? undefined : x`, and a
  `//` after it ended the line at the first, leaving a bare read that threw where `node`
  does not, and a `//` after a pattern closed over the `)` it is wrapped in (found in
  review of PR #802). `lift()` writes the `const`, `let`, `var`,
  `function` and `class` at the **top level** (found with the lexer's own bracket depth,
  `src/scan.ts`), and a `var` below it that no function scopes, as assignments, and an assignment to an undeclared name in sloppy mode
  makes a global, which is what `node`'s REPL does with a parser. So such a binding is a
  global and not a `const`: it can be assigned to and declared again, where a plain
  `const` declared twice is `Identifier has already been declared`, as in `node`. A
  declaration with no initializer is `undefined`. The alternative was a parser, which is a dependency, and `@ttylabs/sigil`
  carries none. **SIG-810 closed the four gaps this entry used to list**, each with the
  lexer and the engine and no parser:
  - **A line's value is its last statement, where that is an expression.** The body of an
    async function throws it away, so `const x = await p; x + 1` printed `undefined` where
    `node` prints `2`. `lift()` tries each place a statement could start, latest first (after a
    `;`, after a line break the next line does not continue, after a function or class), composes
    the lifted code before it with `return (` the rest `)` after it, and asks the engine whether
    that compiles: the engine is what says which start is a real one, so `list\n  .map(f)`
    (a line break the next line continues, which a start list that took every line break
    would split into `list` and a method with no object) is one expression and `a +\nb` is
    too. A line that **ends in a declaration** has no value, as in `node` (`const x = await p`
    is `undefined`), and so does one that ends in a statement that is not an expression
    (`if`, `for`). Not every ambiguity is the engine's to settle: `x\n(y)` and `x\n-1` are
    one statement to a parser and two to a start list, and the start list refuses a next line
    that begins with a character that continues one (`CONTINUES`) rather than asking. It also
    refuses a start straight after a head that has no body yet (`takesStatement()`: `if (x)`,
    `for (...)`, `while (x)`, `else`, `do`), which the engine would accept -- `for (u of us)\nreturn
    (hits.push(u))` compiles, and runs the loop once (found by review round 1) -- so it is the
    one place a compile does not say whether a start is real. The start is read off the code
    and not the skeleton, which has blanked a string, a template and a regular expression the
    last statement may begin with, and a comment after the last `;` is not part of it
    (`Scan.comments`). **The value is boxed**, `{ value: expr }`, as `run()` boxes
    everything: a promise that is the last expression is a value to print, as in `node`, and
    not something to wait for. **A rewritten pattern starts with a `;`**, because it begins
    with a bracket and the line above, with no `;` of its own, would take it for a call or an
    index (`pp = await p\n[a, b] = pp`); not after a head that wants a body, where it would
    be the body.
  - **What is left, and is different from `node`:** a last statement that follows a block's
    `}` on the same or the next line (`for (...) {} x`) has no value, since a block's end is
    not a start; a trailing `{ x }` is an object and not a block; a function declared in a
    block is not a global; and a `var` in a block that is a `case` clause's own (`case 1: {
    var x }`) is left to the wrapper, the brace after a `:` being read as not-a-block. A `do { } while (x)` with
    no `;` after it hides the next line's value (`takesStatement()` cannot tell its `while (x)`
    from a head), and so does a statement after a label that follows a head. Each is
    the safe direction to be wrong in. A `var` that is never reached is not declared.
  - **A `function` at the top level is hoisted.** Its assignment goes to the front of the
    body, since a declaration is there before the line runs: `r = await f(); function f() {}`
    printed a `TypeError`. A `;` is left where the function was, because cutting it out
    joined the statements on either side: `xs = await p` above and `[1, 2].forEach(f)` below
    became one index expression and threw, where `node` runs two (found in review of PR #802).
    A class is not moved, because it is not there before the line runs in `node` either.
  - **A `var` in a block, a branch, a loop, a `switch` or the head of a `for`, with no
    function around it, is lifted as a top-level one is.** Which brace is a block is read off
    what stands before it (`opensBlock()` in `src/scan.ts`): `if (x) {`, `else {`, `try {` and a
    statement start are blocks, and `=> {`, `foo(x) {`, a class body and an object are **not**,
    so a `var` that is not certainly the program's is left to the function it is in -- the safe
    direction to be wrong in. A `for (var x of xs)` loses only its keyword, since the loop
    assigns it. A nested `var` with no initializer keeps what it had rather than being set to
    `undefined`, because a loop reaches it again; a top-level one is still `undefined`, which
    is the older rule. A `var` that is **never reached** is not declared, where `node` hoists it
    as `undefined`: the assignment is where the global is made.
  - **A pattern that nests is rewritten, to any depth.** It was refused with a message,
    and the refusal was never needed: an assignment pattern takes a nested pattern exactly as
    a declaration does, so `{ a: { b } } = x` is already the rewrite. What `patternNames()`
    now reads, to any depth, is a name, a default, a rest, a computed key and a hole, and what
    it does not read (a member expression as a target, which is an assignment and not a
    declaration) leaves the line as it was for the engine to name.
    **A line with `await (` or `await [` is tried as async first**, because those compile as a
    script -- a call of a function called `await` -- and fail at run time, unless it declares a
    function or a class, which as an expression would declare nothing (`async function f() {
    await (x) }` goes to the script, where `await` inside it is the function's); every other
    line is a script first and async only when it does not compile. The cost: a `const h =
    async () => { await (x) }` on a line of its own is lifted and so is a global and not a
    `const`. A declarator
    with nothing to assign is `undefined` one at a time (`let a, b = await p`). **A line's value is boxed**:
    `run()` resolves with `{ value }`, because a promise returned from an async function is
    adopted, so `new Promise(() => {})` at the prompt waited for ever and then ended the
    process with Node's unsettled-await exit 13, and `Promise.resolve(3)` printed `3` where
    `node` prints `Promise { 3 }`. Only an `await` in the line waits, and Ctrl-C ends the wait
    (SIG-811, below).

- **A line is held on brackets, a template literal and a block comment, and nothing else.**
  `isContinued()` is `scan()`'s `open > 0` or `unfinished`: the lexer that colours the line
  blanks every string, comment and regular expression, so a bracket inside one is not a
  bracket, a template's `${` and the `}` that closes it are the brackets they are, and a
  template or comment that runs to the end is open. It does not parse. `x +` at the end of a
  line is submitted and is a syntax error, where `node` holds it, and that is the line
  `repl()`'s own multiline rule draws ("there is no bracket or quote matching, because what
  a finished line is belongs to the language") -- stopping at the cases that cannot be a
  complete statement is what a callback this size can say without a grammar.
  **For an open bracket the stripper has the last word**: a lexer cannot tell a division from a
  regular expression after a `)`, so `if (ok) /\(/.test(s)` counts a bracket open that is in
  a regex, and a line the stripper parses is finished whatever was counted, which is
  `isContinued()`'s second look. Without it that line could not be submitted at all. **A
  line it does not parse is held only where the error is at the end of the text (SIG-814).**
  That is every real open bracket -- `foo(1,`, `x = {\n  b:`, `function f() {` -- and not
  `if (ok) /\(/.test(s) foo bar`, whose error is at `foo`, which no row can mend: it used
  to be held for ever, the user never seeing the error. The ticket suggested "any error
  but unexpected end of input", and that is not available: the engine says `missing )
  after argument list` for `foo(1`, which is open, and says the same for `foo(1 2`, which is
  not, and in the async wrapper a real open bracket is `Unexpected token '}'`. The stripper's
  messages are no better (`Expression expected` is at the end for `foo(1,` and mid-line for
  `foo(,)`), so what is read is **its position**: the error's stack is the line it is on and,
  under it, a row of `^` at the character it did not accept -- and **no such row where the
  text ran out**, since there is no character to point at. `strip()` keeps that error as the
  `cause` of the `SyntaxError` it throws, and `ranOut()` reads it -- the caret row is looked for
  in every row before the error's own header, since an error after the first row is printed
  with the row above it first. A text that starts with a `{` is read both ways, as a block and
  as an object (`(` and the text), and is held if it ran out as either: the stripper reads
  `{ a: 1, b: {` as a block and reports its error at a character, and `compile()` reads it as
  the object it is -- `run()` too, through `stripLine()`, which strips a brace-leading line again
  in parentheses when the stripper will not take it, since an object with two properties is
  not a block and `{ a: 1, b: 2 }` was a syntax error at the prompt before. It is whole as
  either reading or not at all, so a complete object with a regular expression after a paren in
  it is run and not held. A line like `{ a: 1 } (` is held, where it was run: a hopeless line
  is held until its bracket closes, which Ctrl-C clears. It is the format of an
  experimental feature, and a Node that prints it differently reads as "ran out", which is
  the old behavior: the line is held. Pinned by the cases above in `test/session.test.ts`,
  with `foo(1` and `foo(await x,` among those that must still hold.

- **The REPL's own commands are `.help`, `.clear`, `.load`, `.save` and `.exit`, and a dot
  followed by a digit is a number.** `node` has eight; the other two (`.editor`, `.break`)
  need a second editing mode this does not have, and `.break` is Ctrl-C on a held line. `.5 + 1` is an
  expression, as it is in `node`, so only `.` and a letter is a command and an unknown one
  is `Invalid REPL keyword`. Ctrl-C and Ctrl-D are `repl()`'s, which are `node`'s.

- **Results go to stdout and errors to stderr, and `node` puts both on its output
  stream.** A pipe wants them apart (`echo ... | ts-repl > out`), and in a terminal both
  are the same screen. `console.log` and `console.error` are the real ones while a line
  runs, because `repl()` gives the region up and puts the console back before
  `onSubmit` -- so `console.log("hi")` in a line prints above the next prompt.

- **What `Repl` gained for this, and what it did not (SIG-743).** `highlight` and `lang`,
  because the ticket asks for the line highlighted as typed and no `Repl` could be; and
  Ctrl-S, the partner of the Ctrl-R a history of this size is searched with. Both are under
  "A REPL" in `packages/sigil/src/components/AGENTS.md`. **Not needed, and left on the
  ticket:** editing inside held rows (`node` cannot either, and a recalled entry comes
  back as rows, which is what a function body is), a `disabled` condition (the line holds
  its keys while a command runs), and catching a bare `process.stdout.write()` (a line that
  writes one does it with the console already given back, so it lands where it should). The
  popup above the line was done by SIG-746 and is not wanted here: the footer is one row.

- **A line that is waiting is abandoned on Ctrl-C, and the key is a signal (SIG-811).**
  `repl()` gives the terminal back before `onSubmit` runs, and a terminal that is not in raw
  mode turns Ctrl-C into `SIGINT` itself, with nothing reading stdin: so nothing in `repl()`
  can hear it and nothing needed to change there. `startRepl()` listens for `SIGINT` for the
  life of one line (`interruptible()` in `src/repl.ts`) and races it against what the line came
  to. Measured on a real pty, with Bun, before the change: a promise that never settled ended
  the process with Node's exit 13 a moment after the line began, because a signal handler is
  unref'd and nothing else is left. So **the wait holds the process alive with a timer**, only
  where somebody is typing: a pipe has stdin to keep it alive, and a script piped in whose
  `await` never settles should end, as it did, and not hang. The work is **abandoned, not
  stopped** -- a promise cannot be -- so it is handled where it was dropped: what it rejects
  with later is nobody's, and an unhandled rejection from it would end the process. The line
  says `Interrupted: the line is abandoned...` on stderr, which is the second sentence's
  honesty about the first. **The listener is installed only where somebody is typing**: over a pipe the default
  `SIGINT` ends the process, as it did, and not one line of a script. A synchronous loop
  is not this path: `breakOnSigint` in `session.run()` stops one, and what it throws is an
  error like any other, except that a `.load` stops at it (`ERR_SCRIPT_EXECUTION_INTERRUPTED`).
  **Its limit is a known regression and is left**: `breakOnSigint` covers only a script's
  first synchronous part, so `await 1; for (;;) {}` is a loop after the first `await`, which
  runs on the event loop it blocks -- a listener there never runs, and it has replaced the
  default that used to end the process, so Ctrl-C does nothing (Ctrl-\, `SIGQUIT`, or
  `kill` ends it). Taking the listener away would give back a process that dies on a line
  that is merely waiting, which is the bug; a watchdog thread to tell the two apart is more
  machinery than an example is worth. Found by review round 1. The source of the signal is a seam
  (`interrupts`, defaulting to `SIGINT`) because a unit test has no kernel to send one;
  `test/entry.test.ts` sends a real one to a spawned entry, and `test/interrupt.test.ts`
  presses Ctrl-C on a **real pty** through `test/pty.mjs`, run under Bun, which is the only
  thing that can open one from a script. It is skipped on Windows, where Bun has
  no pty and a child signalled with `SIGINT` is ended, and where there is no `bun`; the claim
  that Ctrl-C is `SIGINT` on a Windows console is Node's and is not checked here.

  **The pty script types only into a prompt that is reading keys, and a timeout in it is its
  own and names where it stopped (SIG-1044).** The case failed twice on Linux CI, once on
  Node 26 and once on Node 22, with `SyntaxError: Unexpected end of JSON input` at the
  `JSON.parse` and a run time of 60,071 ms: `spawnSync`'s own kill, so stdout and stderr were
  both empty and the script had said nothing. Every wait in it but one had a 20 s deadline
  that writes to stderr, so the one that can hang with no word is `await child.exited` after
  Ctrl-D (three of those and the pause could also add up to more than 60 s, but that takes
  every one of them near its limit). What keeps the process there is where Ctrl-D was typed:
  as soon as `42` was on the screen, and `repl()` gives the terminal back between lines, so the moments after the line
  printed `42` and before the next prompt's router set raw mode are a cooked terminal. On
  Linux a Ctrl-D the line discipline takes in canonical mode is an end-of-file mark and not
  the byte `0x04`, which is read back as NUL once raw mode is set, so `repl()` never hears
  it and nothing ends the session. macOS keeps the byte, which is why the case never failed
  there. **That reading is inferred and not reproduced**: there is no Linux on the machine
  this was written on, and a 300 ms gap put after the answer, to widen the cooked window,
  passed the old script on macOS all the same. The CI log and the mechanism agree and
  nothing else does.

  So the script no longer guesses when to type. A prompt is `ESC [ ? 2004 h`, the bracketed
  paste a router turns on **after** `setRawMode(true)` (`createInput()` in
  `packages/sigil/src/input/index.ts`); the REPL writes it once per prompt and `?2004l` as
  each line leaves. The script waits for the next one before each line of input and before
  Ctrl-D, which is ordering and not a time: raw mode is set before that sequence is written,
  so a key written after it is one the REPL reads. Ctrl-C is the one key typed into a
  cooked terminal on purpose, and it waits for the `?2004l` of the line it interrupts, so it
  is never read as type-ahead for a prompt that will not come. `Interrupted` and the answer
  are looked for in what was drawn **between** two prompts, with the escape sequences taken
  out by `strip()` from `@ttylabs/sigil/ansi`, and the answer has to be a line of its own,
  so neither a colour parameter of `42` nor `-42` nor an error that says 42 is it.
  What is still a time is the 1,500 ms pause the process is alive across, which is the claim
  -- the old defect was a process that ended a moment after the line began. A Ctrl-C landing
  before the line's `SIGINT` listener exists, a sliver of one tick after `?2004l`, would end
  the entry by signal; a signalled child has a `signalCode` and no `exitCode`, so the script
  asks for both, and it fails loudly rather than passing. Each wait is 10 s, four of them and
  the pause stay under `interrupt.test.ts`'s 60 s, and `child.exited` has a deadline of its
  own, so a stuck run ends with the screen it was stuck on and not with a kill; the test
  asserts `ran.error` first for the same reason, and the script ends its child with
  `SIGKILL` since a `SIGTERM` can be sat in. `SIGIL_ACCESSIBLE` is taken out of the child's
  environment: set, the entry reads lines and no prompt, so no marker, ever. Sabotaged: the
  answer delayed by 300 ms passes the new script; Ctrl-D replaced by another key fails after
  10 s with `still running after Ctrl-D` and the screen; `-7` for `7` fails on the answer.

- **`.save` writes what the session was given and `.load` runs it through the same path
  (SIG-812).** `.save <file>` writes every line run in this session -- as typed, types and
  all, a held line as the several rows it was, failed lines too, none that was abandoned, and no dot command -- each
  followed by a line break, and replaces the file. That is `node`'s, except that **`.clear`
  forgets the lines with the bindings**: `node` keeps them, and a file that replays lines from
  before a reset reproduces a state nobody is in. The history file is not it: that is every
  session's and every typed line. `.load <file>` reads the file, splits it into lines and
  joins them with `isContinued()` as Enter would, so a function body over several rows is one
  entry, and runs each through `run()`, the function typed input goes through -- so
  top-level `await` and stripping and the printing are the same, an entry is recorded for
  `.save`, and Ctrl-C abandons the load at the line it was waiting on -- or running, when it is
  a synchronous loop -- and runs none of the rest. A line that throws is printed and the load goes on, which is `node`'s, though a script
  whose later lines depend on an earlier failure will print more errors. A name is resolved
  from the working directory, a directory or a missing file is said rather than thrown, and
  there is no file name completion. A `.` line in a loaded file is TypeScript like any other
  (`.help` is a syntax error) since the file is the program's and not the REPL's.

  **A load listens for `SIGINT` for the whole of it, because a signal between two of its
  lines ended the REPL (SIG-1248).** `should stop a synchronous loop in a loaded file`
  failed twice on CI, on Linux and on macOS, with `the program exited before the screen
  showed /^42$/m` and a screen that read `> .load loop.ts` and `undefined`. That
  `undefined` is the file's first line: `.load` runs a line at a time, and the test's file
  wrote its marker on line one and looped on line two, so the marker said the load had
  begun and not that the loop was running. A line listens for `SIGINT` only while it runs
  (`interruptible()`, and `breakOnSigint` for a script), and between two lines the
  terminal is cooked with nothing listening, so a signal sent in that gap has no handler and
  ends the process by signal -- Ctrl-C ending the REPL and not the load. Reproduced under
  load on macOS before changing anything: 5 failures in 210 runs of the test with 18 busy
  loops running, always with that screen. Made deterministic with a long second line (a
  200,000-element array literal) and a signal sent as soon as the marker exists, which lands in
  the REPL's own bookkeeping before that line runs: the entry exits, every time, and with the change it
  does not. So both halves were true, and it is not only the test: `.load` of a long file
  ended the REPL on a Ctrl-C that landed between any two of its lines.

  What changed is two things. **The test's file marks the loop from the line that loops**
  (`writeFileSync(...); for (;;) {}` is one line), so a signal sent on the marker meets
  `breakOnSigint` and not the gap. And **`load()` subscribes through `interrupts` for the
  whole load**, remembers what it hears between lines, and before each line says
  `Interrupted by SIGINT: the rest of the file is not loaded.` and stops. It yields a
  turn of the event loop (`setImmediate`) before each line, because a signal is heard on a
  turn and a file of lines that print at once is microtasks end to end: without it a signal
  sent mid-load was heard when the load had finished, and every later line ran. While a
  synchronous script runs, `breakOnSigint` disables the listener and stops the script
  itself, as before.

  **What is left, measured after review, and it is most of what a real Ctrl-C meets in a file
  of short lines.** Once any `SIGINT` listener is attached, `vm` takes every listener off for
  the length of a `breakOnSigint` script and puts them back, and taking the last one off closes
  the libuv signal handle, so **a signal that libuv has caught and not yet dispatched is
  thrown away** (fifteen lines of `process.kill` and `new vm.Script('1+1')` show it). Before
  this change a line's script ran with no listener, so that path was never taken; now every
  line of a load takes it, and `session.run()` strips and compiles before it runs the script,
  which is most of a short line's time. So a signal that lands in that stretch is dropped:
  with a real signal, twenty runs over a file of 20,000 short lines, the REPL was killed 16
  times on `main` and 6 times with this change, the signal was ignored and the whole file
  loaded 5 times, and `breakOnSigint` stopped the load 9; the between-lines message was
  heard none of the twenty. A file of 3,000 lines that each `await` a timer did better: no
  deaths, 9 stops by the new message, 11 ignored. Node's own, on top: a signal that reaches
  a watched script too late to terminate it is swallowed with no error and no listener call,
  and one that lands as a line's watchdog starts or stops can end the process by signal even
  with a listener attached. **So the change turns most deaths into a stop or an ignored
  Ctrl-C and does not make Ctrl-C on a `.load` reliable**, and the README does not say that
  it is. The deterministic probe above is an instance of where the change works and not a
  proof of the general claim: its signal landed in the gap before the line ran, which is
  where a listener helps. Narrowing the rest wants `session.run()` split into a compile step
  and a run step so that the check sits directly before the script; a rough version, a yield
  and check inside `session.run()` before `runInContext`, was no better on the short-line
  file and is not made. Pinned by `test/repl.test.ts`, with a fake source of interrupts that
  fires when a line has just ended (and one that delivers on a turn, which is what fails
  without the `setImmediate`): exact where a real signal cannot be. A real one was tried as a
  test, as two long lines and as twenty thousand short ones, and failed between one run in
  thirteen and one in seven under load whichever way it was aimed. That test is not kept.

- **Not done:** type checking of any kind, so no error until the line runs; `.editor` and
  `.break`; completion inside a call (`foo(`'s parameter names); and a Node `--experimental`
  flag for anything.

### A chat interface, with message bubbles over a Repl prompt (SIG-715)

`examples/chat`. A conversation of bubbles, yours on the right and the assistant's on
the left, over a prompt with history, a multiline line and slash commands that
complete from a popup. The assistant is simulated: canned Markdown streamed a few
characters at a time, so a bubble grows while it is on screen. What it exercises that no
other example does is **a scroll box that follows content that grows**, bubbles whose
width follows their text and are laid out again on a resize, a reply drawn as Markdown
every time a piece lands, and a completion provider that only engages on a leading `/`.
The editing, the history, the popup and the footer are `Repl`'s and none of them is the
example's, which is the claim SIG-712 makes and `cloud-shell` already made once.

- **Written twice, like `hello`.** The markup is small -- a header, a scroll box of
  messages, the prompt -- and a reply's body is `src/body.ts`, a component both roots
  name, for the reason the editor's preview is one. `src/chat.ts` holds everything the
  twins share but the markup, `useChat()` as `useShell()` is the cloud shell's, and
  `src/assistant.ts` is the model, which has no screen.
- **The prompt is `createRepl()` and not `Repl()`, and it is the same component.** `Repl()`
  is `createRepl(props).element` and hands back the element alone. The controller was
  needed for `typeAhead()`, which the new line below once used and no longer does (SIG-855);
  what is left of the reason is that `useChat()` builds the prompt and a root places
  `chat.repl.element`, so the twins do not carry `Repl`'s props in their markup, which
  `cloud-shell` does. `Repl()` would do now, and swapping it is a follow-up and not a
  behaviour. Not a change to `Repl`: `createRepl` is exported from the same subpath.
- **Alt-Enter is the new line, and Shift-Enter is not, because nothing can hear it.** (True
  when this was written; SIG-854 reads it and SIG-859 binds it, in the entry below.)
  The ticket's premise was that `src/input/capabilities.ts` knows which terminals
  report Shift-Enter. It does not: no module under `src/input/` reads the Kitty
  keyboard protocol or `modifyOtherKeys`, which "Input and focus" records as out of
  scope. Measured with a REPL focused under `runApp()`: Shift-Enter in the legacy
  encoding is the byte Enter is; `CSI 13;2u` and `CSI 27;2;13~`, which a terminal that
  has the protocol sends, are read as nothing at all; a bare line feed is Enter, so
  there is no Ctrl-J either; and `ESC CR`, which is Alt-Enter, arrives as `alt+enter`.
  So Alt-Enter is the one that works in the terminals that send an escape for Option or
  Alt (Terminal.app and iTerm2 only with that switched on), and the README says a terminal
  that can map a key to bytes can map Shift-Enter to those two. If the decoder ever reads
  Shift-Enter it is a change to the one `newline` string.
- **Shift-Enter is a new line where the terminal grants it, and the footer says which key
  (SIG-859).** `appOptions` carries `keyboard: true`, so the entries and the tests ask the
  terminal for the Kitty keyboard protocol (SIG-854), and `newline` is
  `['shift+enter', 'alt+enter']`: both always bound, because a binding for a key the
  terminal cannot send costs nothing and one list needs no second code path. What differs
  is only what the footer `KEYS_HINT` says. It starts as `Alt-Enter new line`, which is
  true everywhere, and becomes `SHIFT_KEYS_HINT` when `app.input.keyboard` turns `true`
  -- the answer arrives after the first frame, so the footer reads a signal rather than a
  value taken at start. It names one key in each case and not both, because a footer that
  said `Shift-Enter or Alt-Enter` would say what is true in no terminal. `KEYS_HINT` is
  still the string the suite waits for, since the test terminal answers nothing until a test
  presses the reply, which is what makes the first-frame case and the granted case two
  tests. **Not covered:** xterm and anything that speaks `modifyOtherKeys` only, which is
  decoded and not requested (SIG-854), so those are Alt-Enter terminals here; and Terminal.app,
  which has neither and with Option not acting as Meta has no new line key at all.
- **A new line is `Repl`'s `newline` key, bound to Alt-Enter (SIG-855).** It was an Enter
  that was told it was not the last: `Repl` had no way to put a line break in the line, so
  the fallback set a flag, handed the controller an Enter with `typeAhead()`, and
  `isContinued()` answered once with the flag -- about thirty lines that every app wanting
  a multiline prompt would have copied, and `newline: 'alt+enter'` is one. The behaviour
  is the same where it matters: the line holds what was typed above the next row, and the
  whole text is one history entry and one send. **What changed is a command.** The old
  fallback checked the line first and did nothing on a `/`, since an Enter told "continue"
  on `/hel` held it and made `p` and Enter a different message; the key cannot ask that,
  and `newline` takes no predicate (see "A `newline` key" under "A REPL" in
  `packages/sigil/src/components/AGENTS.md`). So a command written over several rows is
  one line to `run()`, whose `split(/\s+/)` reads the break as a space -- `/model`,
  Alt-Enter, `sigil-mini` and Enter switches the model, which `should read a command
  written over several rows as words` asserts. A **pasted** line break is `Repl`'s own and
  is a space. It was not Shift-Enter, for the reason above; SIG-859 made `newline` a list
  that holds both (the entry above).
- **`onSubmit` returns nothing, and that is why the line stays live while a reply
  arrives.** Returning the promise holds the line: `Repl` queues every key it would
  take while a submit is pending and **Escape is one of them** -- measured, with a
  pending submit Escape never reaches the app's fallback and PageUp does -- so a stop
  key could not stop anything. With nothing returned the line keeps typing, Up recalls
  and the popup opens, and a send while a reply is arriving goes in a queue
  (`queue` in `useChat()`): the bubble is in the transcript at once, under the reply that
  is still arriving, and `answer()` is the one loop, answering one message at a time. The
  footer says `Replying.` while it runs. Escape stops the reply that is arriving, marks
  it `(stopped)` and goes on to the next; `/clear` empties the queue too, since a
  conversation that is gone has nothing left to answer.
- **A bubble is a side and a border, with nothing behind the words.** A cell grid has
  no rounded corner with a tail, so who spoke is said by the **side**, which survives
  colour level 0, a monochrome theme and a screen reader reading rows, and by the
  **border**, cyan for you and magenta for the assistant. The label above each bubble
  (`you`, the model's name) is the third, for a reader who cannot tell sides apart, and
  each is in its border's colour, which Chris asked for: it ties the name to the bubble.
  The assistant's was grey at first, and Chris asked for magenta so that the screen has
  some colour in it. The first version also tinted your bubble, grey in a dark terminal
  and white in a light one, and Chris asked for it to go: a slab of colour under the
  words read as a selection rather than as a bubble. `should draw each name and its
  border in its colour, with nothing behind the words` asserts SGR 36 on your name and
  35 on the model's, each still in force at the border under it, and no background SGR
  at all, in either scheme.
- **Nothing moves sideways while a reply arrives, and two things had to hold for it.**
  Chris saw his own bubble slide to the right while a reply streamed in. The scroll
  box's content is a **row**, so `.messages`, a column inside it, was as wide as its
  widest child rather than as wide as the transcript, and `align-items: flex-end` put
  your bubble at the right edge of that column -- which every word on the reply's first
  line pushed further right, until the line wrapped. It never showed at 80 columns,
  where the opening note is wider than any bubble; at 160 your bubble moved 35
  columns. `.messages { flex-grow: 1 }` is the first half. The second is the reply's own
  bubble, which grew wider with each word for the same reason and is now given its
  final width, `bubbleRoom()`, as the body's `width` from the first piece, so a reply
  grows down. `should hold your bubble against the right edge while a reply streams, on
  a screen wider than the reply` records every position either bubble takes at 160
  columns and expects one each; removing either half fails it.
- **A reply is built for a width and built again when the width changes.**
  `markdownView()` folds a code block and narrows a table when it is built, and has no
  view of the layout that learns its width, so `AssistantBody` rebuilds in an effect on
  the text, the status and `columns`, and `columns` is the transcript's content width
  learned from the scroll box's `onResize` -- the editor's preview and the file manager's
  pane, again. The body is given that width as well, so a paragraph wraps where the
  Markdown was built for, and the sheet has to agree: `max-width: 80%` in the sheet and `BUBBLE_SHARE` in
  `src/body.ts` are one fraction written twice, and `bubbleRoom()` takes one more
  column off for the layout's rounding, which is what keeps a code row from being cut at
  the bubble's edge. Rebuilding is the whole message on every piece: a reply here is a
  thousand characters, and what it costs on a long one is SIG-468's (a windowed Markdown
  view), which this does not wait for and does not solve.
- **A word longer than the screen made every right-aligned bubble disappear, and
  `.messages { min-width: 0 }` is what stops it.** Found by `/save` into a directory
  that does not exist: the error message held the whole path, a text's minimum width is
  its longest word, and a column is as wide as that unless it says it may be narrower,
  so the transcript was wider than the viewport and every bubble on the right edge --
  yours -- was laid out past it. A pasted URL does the same thing. `should keep a word
  longer than the screen inside its bubble, and every bubble on screen` is the
  regression, and the note is kept short as well (`/save` says the code, `ENOENT`, and
  not the message).
- **The transcript follows its end with `tail` as a `State`, and sending is a reason
  to follow.** `ScrollBox`'s own: scrolling up stops it, reaching the bottom resumes,
  and the `State` it is written to is what the header's `scrolled up` is read from, so
  the app has no range arithmetic. PageUp and PageDown are fallbacks, as the cloud
  shell's are, because the line has the focus. A submit -- a message or a
  command -- writes `true` to it: you sent it to see what comes back, and a reply that
  arrived under a transcript still scrolled to last week would be one nobody saw. A
  reply that **starts** later does not: it is added to a transcript the reader may have
  scrolled away from while an earlier reply was arriving, and following then took them back
  to the end (found by review round 1, with a second message queued behind the first).
- **The commands complete on a leading `/` and nowhere else.** `completeCommand()` is
  a provider that answers `undefined` for a line that does not start with a slash, so a
  message of prose never opens a popup under the word being typed, and it answers
  the first word, or the word after `/model`. A command that takes something is
  inserted with the space after it (an item whose value ends in one, `Repl`'s rule), so
  `/mo` and Tab is `/model ` with the models offered. The footer is the usage of the
  command the line names, or the commands it could still be, or the keys. A message
  that has to begin with a slash starts with a space: the leading character is what is
  asked, before anything is trimmed, and there is no escape syntax to remember. A message
  is then trimmed at both ends, so the space is not sent. It used to be trimmed at the
  end only, and Chris saw what that meant: a bubble drew leading spaces and dropped
  trailing ones, so the same message looked different depending on which end the
  spaces were at. The indentation of a later line is kept, since a message of several
  lines may be code.
- **History is `Repl`'s and is what was typed.** `createHistory({ file })` over
  `replHistoryFile('chat')`, so Up recalls your last message and the assistant's replies
  are not in it, and a command is, as in any shell. A multiline message is one entry and
  comes back as its rows. `examples.test.ts` points the state directory at a
  directory that is removed, and the unit tests keep the history in memory but for the
  one that reads a file back.
- **`q` is a letter and leaving is `/exit` or Ctrl-D.** `appOptions` is `quitKey: false`,
  as the cloud shell's is, and `examples.test.ts` has a `QUIT` row for the contract's `q`:
  `/exit` and Enter, which goes through the completion popup that the slash opens.
  `test/entry.test.ts` spawns both entries and ends them on Ctrl-D and on Ctrl-C while a
  reply is arriving, and checks `/save` against the working directory.
- **Simulated only, with the stream behind one function.** `streamReply()` in
  `src/assistant.ts`: the conversation in, pieces out, a stop on its `signal`. There is
  no `--provider` seam and no second file: a real model is a different example, with a
  key to keep and a network to fail, and the way to see what it would take is that the
  function is the whole of it. The pieces are cut by code point, in sizes that vary, at a
  pace the environment sets (`REAL.pace`, 25 ms; the tests' is 0 or a few). The models
  differ in pace and in whether they say the first paragraph or all of it, which is what
  `/model` changes.
- **The wheel scrolls the transcript under `--mouse`, and the mouse is off without it
  (SIG-856).** `ScrollBox` already read the wheel -- `wireWheel()`, with its acceleration,
  and a notch up is a scroll up, which `tail` pauses on like any other -- so the fix is
  not in the box and not in the chat: the transcript heard nothing because `runApp()` was
  never asked to report the mouse. Nothing in the example moved. It is the log browser's
  trade and its flag: a terminal that reports the mouse stops selecting text, and a
  conversation is text somebody copies a reply out of, so `--mouse` turns it on and the
  default leaves the terminal's own selection. The decision was weighed the other way, since
  a chat is scrolled by wheel by habit, and the deciding fact is that **the wheel is the
  only thing it buys**: the transcript has no click that does anything, so a reader who
  wants the wheel pays the selection for it knowingly and a reader who does not keeps the
  rest. The keys are the same either way (PageUp pauses, PageDown follows) and the
  header's `scrolled up` is read from the same `State` for both. `mouse` is not in
  `appOptions`, because it is argv's and not the app's. Two tests: `should stop following
  when the wheel scrolls up over the transcript, and follow again at the end` and `should
  stay where the wheel left it while a reply arrives` in `test/app.test.ts`, run with
  `mouse: true`, and `test/entry.test.ts`'s two per entry, which read `Screen.mouse` off
  the bytes (`?1002h` and `?1006h` with the flag, neither without) -- the line that hands
  `argv.mouse` over is run by nothing else, as `--mouse` is for the other examples that
  have it (SIG-522).

  **And a drag selects and copies under it, which changes what the trade costs but not the
  default (SIG-856).** The terminal's own selection is gone while the mouse is reported, and
  the app can give selection back: `enableSelection()`, over `app.view` and `app.input`,
  which `runApp()` already hands out, so no framework change. The trade is no longer "copy
  or the wheel" but "the wheel, and a copy that depends on the terminal": the copy is OSC 52,
  which is off by default in some terminals -- iTerm2 needs "Applications in terminal may
  access clipboard", tmux needs `set -g set-clipboard on` -- and there is no reply, so the app
  cannot say whether it arrived. **`--mouse` is still off by default and that is still a
  pending call for Chris**, to be made after trying it in the terminals he uses: if OSC 52 is
  on in them, the chat has no reason left to leave the mouse off.
  Each entry calls `enableSelection(app.view, app.input, { copyOnRelease: true, keys: false })`
  when `argv.mouse` is set and `app.input` exists (a refusal to start has none), after `runApp()`
  returns -- the renderer does not exist while the component's body runs, which is why it is
  not inside it. **Copy is on release, not on a key**,
  because every key is taken: Ctrl-C quits, Ctrl-Shift-C reaches the app as the same byte
  without the Kitty protocol, and the line editor owns the printable ones and most of the chords, so a key the demo picks (Ctrl-Y)
  would be an arbitrary one here; a terminal's own "copy on select" is also release, so there is
  nothing to learn. `copyOnRelease` copies only for the release that ends a drag the driver began, so a click
  and a stray or shift-led release write nothing; the decision is under "Selection and the
  clipboard" in `packages/sigil/src/input/AGENTS.md`.
  **`keys: false`**, because `enableSelection()` would otherwise bind Shift-arrow and the
  line editor has the focus. **`selectable={false}` is on the header and on the key hint
  under the line** and nothing else of the chat's own, because a drag from the transcript
  across them would copy `chat sigil-mini scrolled up: PageDown follows` and `Enter send, Alt-Enter new line, ...`, which is clearly wrong. The hint is one `text` element
  whose text the `footer` callback sets and returns, rather than the string `Repl` would have
  made one from: a string is drawn as a text with `class: 'sigil-repl-footer-text sigil-muted'`,
  and an element is the only way to add `selectable: false`, so the classes are repeated here and
  the footer looks as it did. Returning the same element each time is what `Repl` treats as no
  change. The scrollbar is a `raw`, which is not selectable by default. **A wheel notch does not clear the highlight**:
  the scroll box stops the event before the router's handlers hear it, so the highlight stays
  over cells the text has scrolled out from under, until the next click. The copy was made on
  release, so what is on the clipboard is right and only the picture is stale; clearing it
  would take a framework hook, which is outside the ticket. "Without `--mouse` nothing is
  selected" has no test, because it cannot fail: with no reports there is no drag to hear, so
  `enableSelection()` called unconditionally changes nothing -- measured by making the call
  unconditional and watching the test stay green -- and what stops it is `--mouse`'s own two
  tests. Tests: `should copy what a drag selects over OSC 52, and go on scrolling with the
  wheel`, `should copy a rectangle with alt held, and nothing for a click` and `should leave
  the header out of what a drag copies` in `test/app.test.ts`; and `entry.test.ts`'s
  `should copy what a drag selects over OSC 52 with --mouse` per entry, which drags over a
  typed word in the real process and reads `Screen.clipboard` off the bytes. Sabotaged: the
  `enableSelection()` call dropped fails the first two in each syntax, the `selectable` props
  fail the third, and the `enableSelection()` line dropped from an entry fails its test.

- **The transcript builds only the messages in view, because measured, 45% of the pieces at
  three hundred replies took longer than a frame (SIG-857).** The ticket asked whether a long conversation
  needs windowing by bubble, a `MarkdownViewer` per reply, or nothing, and said to measure
  first, since SIG-771's incremental layout was thought to be the real cost. It had
  landed, and it was not enough. `examples/chat/scripts/benchmark.js` runs the chat itself (`root.ui.ts`, over
  `runApp()` and a terminal that only counts, 100 by 40) with N earlier replies behind
  it, then streams replies in and times each piece that lands: the piece let through, and the
  frame that shows it, over 300 pieces unless `--pieces` says more. N is typed through the line editor and answered by the real
  `streamReply()`, the canned Markdown cycled (code, shell, JSON, a table, a list, a quote), so
  every bubble is built as a live one is. The harness is the system monitor's `measureFrames()`,
  which gained a `ready` hook and `countingTerminal()` its `stdin` for this, and nothing else
  of it changed. A piece arrives when the loop says: the assistant's `pace` is a number
  (7777 ms) no other timer asks for, and a timer of exactly that is the benchmark's -- fired
  at once while the conversation is built, so 1,000 replies take seconds, and held until
  `step()` lets it through while measuring. Taken on node 26.14.0 on an Apple M5 Pro, three runs
  each, at a load average of 4 to 16 from other agents' work, so ranges and not points:

  | earlier replies | elements before | piece p50 before |   p95 before |   max before | elements after |    p50 after |    p95 after |    max after |
  | --------------- | --------------: | ---------------: | -----------: | -----------: | -------------: | -----------: | -----------: | -----------: |
  | 0               |             364 |     0.66 to 0.68 | 1.28 to 1.41 | 2.70 to 3.59 |            365 |         0.67 | 1.31 to 1.34 | 2.50 to 3.25 |
  | 30              |           3,241 |             0.60 | 5.25 to 5.81 | 12.7 to 13.9 |            375 |         0.54 | 1.51 to 1.59 | 2.48 to 2.59 |
  | 300             |          28,376 |     26.5 to 32.5 |     61 to 76 |   123 to 148 |            374 | 0.67 to 0.69 | 1.39 to 1.45 | 2.29 to 2.43 |
  | 1,000           |          93,676 |       100 to 151 |   232 to 300 |   484 to 547 |            374 | 0.67 to 0.70 | 1.48 to 1.63 | 2.64 to 4.28 |

  **The cost is two populations, and a median says which one it landed in.** The "before"
  p50 above is over the script's default 300 pieces, which fall mostly inside one expensive
  reply; over 900 pieces the p50 at 300 replies is 3.0 ms and **45% of the pieces are over
  16.7 ms** (the script prints that share), with a p95 of 76 ms, and at 1,000 replies it is the
  same 45% with a p95 of 278 ms. Measured in chunks of fifty pieces with the windowing off, the
  medians alternate between about 1.5 ms and 40 to 60 ms over the same 28,000-element tree, so
  the layout is incremental for some pieces and not for the others. SIG-1253 isolated which: a
  rebuilt reply of more than 64 new elements was more changes than the bound allowed and laid the
  whole tree out, and an edit that climbed above a message placed every node beneath the
  scrolled transcript again; both are fixed in the engine and recorded under "Incremental
  layout" in `packages/sigil/src/layout/AGENTS.md`. Letting a piece through is 0.02 ms and 47 to 55 elements change a piece in
  both populations, so the frame is all of it. A frame at 60 a second is 16.7 ms and the real
  assistant's `pace` is 25 ms between pieces, so half the pieces taking a frame or more, with a
  p95 of several frames, is a reply that stutters while the prompt is typed into the same loop.
  After the change the same run is 0% over a frame at 300 and at 1,000 replies, with a p50 of
  0.54 to 0.55 and a p95 of 1.5. The full-screen entry in
  `packages/sigil/src/renderer/AGENTS.md` holds the system monitor to 3 ms a frame, and the
  decision here is **window by bubble**: `src/transcript.ts`.
  `MarkdownViewer` per reply was never the answer -- a reply is one or two pieces, which is
  SIG-468's own note -- and "nothing" is what the table above measured.

- **A message is built when it is within a page of the view, and its height is the
  layout's.** `Messages()` is a column of two spacers round a `For` of the messages built,
  which both roots place and neither writes (a `row` function is what differs between the
  twins). `ScrollBox`'s `rows` would have been the thing to reuse and holds a **fixed** height
  on purpose (its own entry says an estimate is a scrollbar that lies), and a bubble is not
  one height. `MarkdownViewer` has the shape needed, prefix sums and a window of unequal
  pieces, and is written for the pieces of a Markdown document; a general windowed column is a
  component of its own and is not what this ticket is. So the chat has its own, small, in the
  example: a message's rows are measured by the layout's `onLayout` on the column the first
  time it is built and kept by `id`, and until then they are `estimateRows()`, the source's
  lines at the bubble's width plus the chrome (exact for plain text, a few rows out for a
  table or a code block). The window is the messages that meet `offset - view` to `offset +
  2 * view`, which is a page of them each way, so a page or a wheel notch lands on messages that
  are built. The spacers and the `For` are written from one `State` in effects of the same
  flush, so the two are never of two windows. A reply whose message is outside the window is
  not built, and its stream costs no Markdown: it is appended to a `State` nothing is watching.
- **A message above the view that turns out another height moves the offset by the
  difference, and a width that changed puts the view back on its message once the layout is
  of the new window.** The browser's scroll anchoring, for the reason `MarkdownViewer`'s is:
  scrolling up builds a message that was a guess, and without the move everything the
  reader was looking at slides by the error. Not while following, where the scroll box owns the
  end. A new width forgets every height, because each was for another width, and writes the
  anchor -- the message at the top and how far into it -- to be applied by the first
  `onLayout` whose spacers are the window's own heights. Written at once it is clamped: the
  offset is a number in the new heights and the layout still has the old content, whose end is
  nearer, and an offset at the end is following again -- found by a test that scrolled up one
  page of a long conversation and narrowed the window, which came back to the end.
  Pinned by `should build only the messages near the view, and not the whole conversation`
  and `should read back to the first message, and build the ones it reaches` (windowing off
  fails both), `should not move what the reader sees when a message above it is built and
  measured` (scrolling up three rows at a time through code and table replies with every
  height unknown; the shift taken out fails it at step 23) and `should stay on the message
  the reader was on when a long conversation is made narrower` (the anchor applied at once
  fails it), and `test/transcript.test.ts` for the arithmetic.
- **The long conversation tests are not typed, except one (SIG-1451).** Their group ran close
  to the 20 s limit on macOS CI, and the time was in building the conversation: about 180 ms a
  message on an Apple M5 Pro, the same for the fortieth as for the first, so it was the tests and
  not the app or the renderer. Under 40% of it was `view.frame()`; the rest was a settle after
  every key and a 15 ms wait between looks at a screen that had to be the same three times.
  `exchange()` in `test/app.test.ts` sends the line and its Enter in one read, and a `vi.mock` of
  `src/assistant.ts` hands over the same pieces with no wait between them, so the example's source
  has nothing in it for a test. `exchange()` also asserts that the line was sent, that the reply
  is finished, and that each of three more frames draws the same screen. The last stands in for
  the old wait, which timed out when the window never settled; it uses no clock, so it would not
  see a change that a timer made later.
  `should finish a reply that is out of the window` still types its fourteen messages a key at
  a time over the real assistant, so that path stays covered.
- **Not done:** a general windowed column component for `@ttylabs/sigil`, which this would
  be the first caller of; a reply that is rendered as it is cut rather than rebuilt (which is
  also what would make a piece cheaper inside the window, where it is now 0.6 ms); and a
  `newline` key on `Repl`.

### Recordings of the examples, for the website gallery (SIG-298)

Every example is interactive, so a page cannot run one, and what a page can do is
play what one did. `website/public/recordings/<name>.cast` is a scripted session of
each, as asciicast v2, played at `/examples` by `asciinema-player`. The scripts are
`packages/cli/test/recordings/<name>.ts`, one per example, and the recorder is
`recorder.ts` beside them; `packages/cli/test/recordings.test.ts` runs each script
again and fails on a recording that is not what it records now, which is what a change
to an example, a component or a theme does to every screen it draws. `pnpm record` writes
them again -- it is that test with vitest's `-u`, and it needs a build, as the suite does.
The repository README's picture is made from six of them (dashboard, git client, editor, file
manager, chat, system monitor), so re-recording one of those is followed by `pnpm readme`; its
test fails when it is not (SIG-872, `packages/screenshot/AGENTS.md`).
Chris settled the format, the player, and that the tooling is the testing terminal alone,
with no VHS; the rest is recorded here.

- **A recording is what the app wrote, not a picture of it.** `Screen` keeps characters and
  not colour, so a frame read back from it would be monochrome. The recorder takes every byte
  the app writes to its terminal -- the alternate screen, the cursor, the colour, the diffs --
  and `asciinema-player` replays them as a terminal would. `Screen` is what a script asks
  "is this on screen" of: `rec.expect()` throws, with the screen, when a script has stopped
  doing what it says, so a changed example fails the test loudly and does not record a
  screen nobody meant to show.

- **The clock is virtual, and that is what makes the file the same bytes every run.** The
  timer functions, `Date` and `performance` are vitest's fake ones, started at a fixed
  instant, and only the recorder moves them: a key costs 140 ms, a typed character 65 ms,
  and a pause is as long as the script says. The app's own frame timer, its toasts, its
  animations and its live data run on that clock, so they draw as they would on a real one,
  at the same times every run. A recording carries no `timestamp`, `env` or `command` in
  its header, each of which is optional and names the machine or the day. `setImmediate`
  stays real because it is what the testing terminal waits on. Stressed by running the file
  twelve times at once, which is how a nondeterministic frame shows itself.

- **Something slower than a tick is waited on in real time with the virtual clock held.**
  An app that runs `git` finishes a call at a time the machine picks, and a frame drawn
  between two of its answers is a different recording on a slower machine. `waitsFor()`
  runs before every slice of virtual time, and it waits until nothing is outstanding for
  four turns running -- a landed answer queues the next question within a turn, so one quiet
  turn is the gap between the two. No frame is drawn while it waits, so the frame that
  shows the answer is drawn once, on the clock. The git client is the first example that
  needed it; `cloud-shell` loads its command tree with a dynamic `import()`, which is a
  real wait on the first run and not on the second, so its script is `warm`: run once and
  thrown away, then recorded.

  **The editor's file tree is the second, and it is asked of the process rather than of the app
  (SIG-1056).** `directoryRoot()` reads each directory with `node:fs/promises`, so a listing lands
  on the thread pool in real time while the virtual clock runs on regardless: the script's
  1500 ms hold is a few milliseconds of real ones, and on a loaded machine `down, down, enter`
  was pressed on a tree that had not heard back -- `expected Deploying on screen at 2020 ms`,
  seen on macOS and on Ubuntu with Node 26, and opening `src/` later is a second read with the
  same wait. Reproduced by keeping the thread pool busy before the app
  starts (four `pbkdf2()` calls): 20 of 20 runs at once failed that way. The tree cannot be
  asked, and the example is not edited to be testable, so `rec.waitsForDisk()` is a `waitsFor()`
  over `process.getActiveResourcesInfo()`, which names an `FSReq*` while the pool has the request
  and until its completion callback has run -- the same hold, with the clock stopped, before every slice
  (and not after the last one, so a read started by the final slice of a `hold()` is waited for
  before the slice after it; a script that read the disk in its last milliseconds would need a hold).
  With the pool still busy the same 20 pass, and the recording is byte for byte what it was. `recordings.test.ts`
  holds it: it keeps the pool busy and compares the editor's recording to the committed one, where nothing else
  fails on an idle machine if the wait goes missing -- or if a Node release renames what
  `getActiveResourcesInfo()` lists, which is experimental.
  The editor is the only recording that reads a directory this way: the file manager and the
  visualizer are over `MemoryFs`, and the git client waits on its own calls.

- **Nothing in a recording belongs to the machine.** The test reads every file for the repository's
  path, the temp directory, the home directory, the host name and the user's name, and for any
  `sigil-recording` temp prefix. The file manager and the disk usage visualizer print a whole path
  -- one in its header, the other as the root it scans -- and a real directory has the
  machine's. So they run over `MemoryFs`, a file system in memory with POSIX paths, through the
  `FilesContext` and `DiskContext` each already has for its own tests: the made-up home
  directory is `/home/dev`, the visualizer's gigabytes are numbers and not files, and the
  trash is `/trash`. The editor and the git client read real files, in a directory under a fresh
  temp one called `larkspur`, and neither prints more of it than that name. The git client's
  repository is made with a fixed identity, a fixed date on every commit, and `GIT_TEST_DATE_NOW`
  at the recording's instant -- git's own hook for its test suite -- because a hash is the content,
  the parent, the author and the time, and `%cr` asks git's clock, which would otherwise
  say "6 weeks ago" until the day it said "7".

- **The process's environment is pinned as well as the terminal's.** `createTestTerminal({ env })` is
  only what the terminal detects from, and the components read more: `unicodeSupported()` takes the
  process's own environment and platform, so on Windows with no `TERM` six recordings came out in
  ASCII (the first CI run), and `COLORFGBG` on a light terminal chose the light scheme. `record()`
  drops every variable but the few a child process needs to be found and to make a temp
  directory, and sets `TERM=xterm-256color`, which a terminal that draws Unicode has and which
  makes Windows answer yes. Probed with `TERM=dumb`, `COLORFGBG=0;15` and `process.platform`
  forced to `win32`, each of which failed before. The git client's own environment is the same
  rule: `HOME`, `USERPROFILE` and `XDG_CONFIG_HOME` are the temp directory's, because git reads
  `$XDG_CONFIG_HOME/git/ignore` whatever `GIT_CONFIG_GLOBAL` says.

- **Three comparisons are not made on Windows.** The file manager, the visualizer and the editor
  print a path or a relative name that the example joins with the platform's separator, so the same
  session is a different file there. They are `skipIf`'d on `win32`, where the example's own suite
  is what runs. The other nine are compared everywhere.

- **The REPL is recorded inline, and offers only what follows a dot.** `ts-repl` is not
  full-screen, so it has no `runApp()` for `start()` to call: `startInline()` hands the
  script the terminal, the script starts `startRepl()` on it with its output written to
  that terminal, and `end()` aborts it once the recording has stopped. It is the one
  recording that does not end on the alternate screen, which its script says with
  `inline`. Two things the real entry does are left out because they are the machine's:
  the banner names the Node version, and a bare name completes from the context's
  globals, which differ between runtimes -- Node 26 offers `QuotaExceededError` after a
  `q` where 24 offers nothing, so the same keys were a different file on the CI job that
  ran 26. The script passes `banner: false` and a completer over the same session that
  answers only after a `.`, where what is offered is the program's own: a property of
  `p` and of `Math`. Checked by recording on Node 24 and comparing on 22 and 26.

- **The chat asks for one long reply, because every piece of one is a frame.** A reply
  is drawn again each time a few characters land, so what it costs the file is its
  length: the first script asked three questions at 100 by 30 and came to 129 kB, over
  the 100 kB the size test allows. The recording is one long reply (the code, which is
  the one that shows highlighting), a `/model` switch through the popup, and a greeting
  from `sigil-mini`, which answers with its first paragraph: 57 kB at 90 by 26. The
  simulated assistant waits on `setTimeout`, so the virtual clock paces it and the real
  `pace` of 25 ms is kept. Checked on Node 22, 24 and 26.

- **What a script cannot be asked, the app says when it has finished (SIG-847).** `cloud-shell`
  loads its command tree with a dynamic `import()` whose answer lands in real time, and a recording
  only has one first screen if it has landed before the first slice of virtual time. It used to be
  given a fixed `bootMs` of 250 real milliseconds, a bound and not a guarantee, and one run in about
  150 differed under load. The app calls `useApp().ready()` once its tree has loaded -- or has
  failed to, which is in the transcript by then -- and the script's `waitsForReady` makes `start()` await
  `app.whenReady` in real time **with the virtual clock held**, the rule `waitsFor()` follows, so
  no frame is drawn while the answer is on its way. `bootMs` is gone: `cloud-shell` was its only
  user. A script that says it waits for an app that ends first, or never calls `ready()` within 20
  real seconds, fails with the screen rather than recording nothing or waiting for ever, which is
  also what a `waitsFor()` that never settles does. The call is the app's own, so it is also the
  hook for a test that has no screen to ask: `await app.whenReady`. Recorded in
  `packages/sigil/src/renderer/AGENTS.md`; `an app that calls ready()` in
  `packages/cli/test/recordings.test.ts` holds the recorder's half.

- **Nothing in a recording depends on what the toolchain computes at record time (SIG-844, SIG-845).**
  Two things did, and both are fixed rather than listed. The file manager's preview says
  `64x32 PNG, 255 B`, which was the length of what `encodePng()` made with `node:zlib` -- so a
  Node release that compresses the same pixels differently was a recording out of date with
  nothing changed. The picture is the PNG's own bytes now, a base64 string in
  `file-manager.ts` and not a committed binary, which `sources.test.ts` would need an entry for;
  they are what `encodePng()` made, so the recording did not move. And the git client's fixture
  runs `git init --object-format=sha1`: git means to make SHA-256 the default, which would change
  every hash in the log. `--object-format` is git 2.29, and every runner image CI uses is past it.
  What does still move is the example's own output through a component or a theme, which is
  what the test is for, with `pnpm record` as the answer.

- **The poster is a marker the script writes, not a second written down on the website
  (SIG-846).** `rec.poster()` puts an asciicast `m` event labelled `poster` at the current
  virtual time, once per script (a second call throws), so when a script is re-recorded with
  different timing the poster moves with the screen it was called after. `readRecording()` in
  `website/src/lib/gallery-data.ts` reads it and the page hands it to the player, to the
  millisecond -- one on, because the player draws a poster from the events strictly before its
  time and an app's output can land in the marker's own slice. The poster is not moved by the
  player's `idleTimeLimit` of 3 s, so a pause longer than that before a poster would show an
  earlier screen than the marker names; `gallery.test.ts` holds every script to it. A recording
  with no marker fails `readRecording()`, so the page fails to build
  and `gallery.test.ts` fails, which is how a new script that forgets one is caught. The calls
  were placed at the end of the step whose screen was the one `floor(poster)` used to show
  (identical, for ten of the twelve; `system-monitor` and `log-browser` had no step ending
  on that screen and took the nearest hold). A marker is not output, so `stop()` still ends the
  recording on an empty `o` event, and the player shows a marker as a tick on its seek bar, labelled `poster`, except
  `hello`'s, which is at the very end.
  The label is spelled in two places, `POSTER` in `cast.ts` and `POSTER_LABEL` in
  `gallery-data.ts`, because the website cannot import from a package's tests; `gallery.test.ts`
  reads the committed files for the one and the other.

- **Size.** A recording is a short session at a size a page holds, under 100 kB, and the
  test fails past it. Truecolor is the default and `colorLevel` is a script's to lower: the
  visualizer's cushion shading repaints the whole treemap on every move, which was 273 kB at
  truecolor and 40 kB at sixteen colours -- the sixteen the map is designed to degrade to.

- **`.cast` is `eol=lf` in `.gitattributes`.** A recording is compared byte for byte, and a
  Windows checkout would otherwise hand the test a file whose line endings are not the
  string it made. Control characters are JSON escapes, so the file holds no raw `ESC`; every
  character `sources.test.ts` refuses -- the format characters, every space but the ordinary
  one, the default-ignorable code points -- is written as an escape too, by `cast.ts`.

- **A player's box is the height the player draws at, which is the terminal padded plus a
  control bar, and it is released to the player once the player is in (SIG-1259).**
  `RecordingPlayer` drew taller than its box, by as much as 44 px, and the demo pages hid it
  with a `pb-12` wrapper. The cause is two figures the box did not hold. `asciinema-player`
  with `fit: 'width'` scales the terminal to the width it is given and puts a 32 px control
  bar under it, shown or not (`CONTROL_BAR_HEIGHT` in its source), and the terminal is
  padded by `1.25ch` each side and `14/24` of a line each end, so its shape is
  `(columns + 2.5) * 0.6` over `(rows + 7/6) * 1.1` and not `columns * 0.6` over
  `rows * 1.1`. The box held the second shape and nothing for the bar, so the overflow was
  the bar less whatever slack the wrong shape happened to leave -- from none to 44 px by
  recording and width, measured in Chrome over the gallery's twelve and four of the demo
  pages at 375, 768, 1280 and 1920 px. Whether it showed also depended on the parent: in the gallery's
  flex column the box grew to its content, on a demo page it did not. `recordingBox()` in
  `website/src/lib/recording-box.ts` is the shape and the bar, the host is held at them
  until the player is created (`content-box`, so the 32 px is added to the ratio's height
  and not taken out of it), and then the reservation is dropped so that the box is whatever
  the player is: a reservation that is wrong about a font that did not load can no longer
  overflow, only shift. The player is also given `cols` and `rows`, because until the
  recording has been fetched it draws at its default 80 by 24, and a box released the moment
  `create()` returned jumped to that shape and back on every recording that is not 80 by 24
  (a `ResizeObserver` height history at 500 ms of latency: 309.7, 491.5, 309.7 px for
  `element/03-focus`). With them every box kept one height from the reservation to the
  loaded player, in 66 loads over the gallery and all thirteen demo pages (375 and 768 px, and part of 1280), and none drew past
  its box. `website/test/recording-box.test.ts` reads the bar, `--pad-x` and `--pad-y` out of
  the installed package, so an upgrade that moves one fails there. What a test cannot say is
  what a browser lays out, which is why the numbers above are from one.

### Which of an example's errors are messages and which are crashes (SIG-820)

The rule is the one under "Three kinds of failure" in `packages/sigil/src/parser/AGENTS.md`:
a message **addressed to the person running the app** is a `CLIError`, and the program being wrong
is a plain `Error`. An example is what somebody copies, so it follows the rule rather than
throwing `Error` for everything and leaving the class to the one place it matters.

- **`CLIError`, imported from `@ttylabs/sigil`** (it was `@ttylabs/sigil/error-handler` until SIG-1232). The log browser's `environment()`
  (`Cannot read <file>: ENOENT`) is the one that **reaches the error handler**: it runs in the
  entry's `run()` before `runApp()`, so as a plain `Error` a source run printed a stack and a built
  app printed `Something went wrong` with the file name nowhere in it. The editor's workspace
  (`is a binary file`, `is not UTF-8`, `past the 8 MiB limit`), the file manager's trash and
  take-back failures, and the git client's `git was not found on the PATH` and git's own stderr
  are `CLIError`s too, and each of those **is caught** (`open()`'s `status`, `act()`'s toast,
  the git client's `run()` and `readRepository()`) -- so the class changes nothing a person sees
  today. It is there because the message is for them and because a copy of the code that lets one
  escape then prints right. The file manager's `Refused` stays a plain `Error` subclass: it is
  only ever thrown inside `act()` and is how a warning is told from an error there.
- **A plain `Error`, on purpose.** There used to be a `The <app> needs keys: run it with
  runApp() on a terminal` guard in every example, over `useApp().input`, and SIG-1270 took them
  out: `runApp()` refuses to start before the component is called, with a `CLIError` of its own,
  and `useApp()` is typed to say so, so a body has a router and the guard was dead code that the
  type no longer asked for. What is left that throws a plain `Error` is the two `measure` scripts,
  which read `app.input` off the handle `runApp()` _returns_ and so still check it. The dashboard's `DataTable() returned an element it has no control for` is an
  invariant. The two `measure` scripts (`log-browser/scripts/measure.ts`,
  `system-monitor/stress/measure.js`) are run by hand by the person changing the app.
- **Pinned by `a file that cannot be read` in `log-browser/test/entry.test.ts`**, which spawns
  both entries -- the built `bin` and `src/ui.ts` -- with a file that is not there and reads stderr:
  the message, no stack, no generic line, exit `1`. Both fail when the class is wrong: the built one
  for the missing message and the generic line, the source one for the stack under it.

### A command-line example, with a native addon inside its binary (SIG-1246)

`examples/xxhash` is the first example that is not a full-screen app: a command
that hashes files and standard input with `@node-rs/xxhash`, a napi-rs package
that is JavaScript around a prebuilt `.node` file. It exists to prove that
`sigil package` can make a working binary of an app that depends on one, and
the proof is what the example is for, so it is not a TUI and is kept out of
everything that assumes one.

- **A manifest says so: `"sigil": { "screen": false }`.** The contract above
  (an `App`, a `stylesheet`, a `ui` entry, a `test/` of frames) and everything
  built on it -- `examples.test.ts`'s per-example loop, the recordings for the
  website gallery, the gallery page -- describe a full-screen app, and an
  example with no screen has none of it. `hasNoScreen()` in
  `packages/cli/test/recordings/examples.ts` reads the field, and the three
  consumers (`examples.test.ts`, `recordings.test.ts`, `website/test/gallery.test.ts`)
  skip such an example from the screen checks. It is **a field the example
  declares** and not a list in a test, so the next command-line example joins
  by saying what it is, and `examples.test.ts` checks it against a contract of
  its own: private, ESM, the workspace's `@ttylabs/sigil`, `src/index.ts`
  exporting the schema, one `bin` named for the example, a `dev` script that
  runs it from source, and `package:node` and `package:bun` scripts.
- **It has no `build` script, and that is deliberate.** Its subject is the binary, so
  the scripts that run it are `package:node` and `package:bun`. `sigil build` can make this app
  now (SIG-1249): left alone it leaves `@node-rs/xxhash` as an import and says so, and with
  `"build": { "addons": ["@node-rs/xxhash"] }` it carries the addon beside the entry -- which is
  how `build-addons.test.ts` and the native addons guide run it. The first version of this entry
  said `sigil build` could not (`UNLOADABLE_DEPENDENCY`), which stopped being true there. Having
  no `build` is also what keeps it out of the two `--filter` lists in the root manifest, which
  name exactly the packages and examples that have one, so nothing in the root changed to add
  it.
- **Its dependency is pinned exactly** (`@node-rs/xxhash` `1.7.8`), like every
  dependency in the workspace, and for a stronger reason than most: it is the
  addon installed on the machine that packages the app that ships in the
  binary. `1.7.8` and not a later major because it is the napi-rs loader shape
  the ticket named -- a `require()` of `./xxhash.<platform>.node`, then of
  `@node-rs/xxhash-<platform>`, each in a `try` -- which is the case the
  unresolved-import gate has to be left on for.
- **The tests run the app, and `packages/cli/test/package-addon.test.ts` runs
  the binary.** `test/app.test.ts` calls the schema through `main()` with a
  file of `hello` and checks the three digests, so the example is correct
  before it is packaged; the binary's tests are in the toolchain's package
  because they need `sigil package` and a compiler, and say what they prove
  there.

### The demos on the Examples pages, run for real (SIG-272)

**Everything a demo's page says of it is read off the file or produced by running it, and nothing
is written by hand.** `/examples` has the apps above and, below them, a section per directory of
`demos/` with a card per demo, each linking to `/examples/<folder>/<name>`: the source, what the
demo printed, how to run it, a GitHub link. Chris settled the shape (Linear, 2026-12-16) -- a
section per folder, a page per demo, an interactive demo played from a recording -- and the rest
is recorded here.

- **The words come from the demo's own header comment.** `parseHeader()` in
  `website/src/lib/demos.ts` takes the first `/** */` block of the file: its first paragraph is
  the sentence on the card and the lede of the page, the lines in it that are a `node`, `pnpm` or `claude`
  command (after any `NAME=value` words, quoted or not) are what the page lists to type, and the rest is the prose under "What it shows". A
  demo with no header, or a header whose first paragraph is empty, fails the page's build and
  `website/test/demos.test.ts`, so the fix for a thin page is a better header in the demo and
  never a description in the website. `FOLDERS` there is the one list kept by hand -- a
  section's title and a line about it, in the order it belongs -- and the same test fails for a
  directory of demos that is not in it or an entry that has no directory.
- **The output is the demos test's own run, with the colour on.** `packages/cli/test/demos.ts`
  holds what `demos.test.ts` and the capture share: the list of demos, the pinned environment
  (`pinnedEnvironment()`) and `relocated()`, which makes the checkout `<root>` or
  `/home/you/sigil` and a temporary directory `/tmp` with its random suffix as `XXXXXX`, so the
  same demo is the same bytes on every machine. `website/scripts/lib/demo-capture.ts` runs each
  through `spawned.ts` and keeps the **screen** the bytes leave rather than the bytes, which is
  what a canvas that repaints in place needs. It is written to
  `website/src/transcripts/demos/<folder>/<name>.json` by `node scripts/capture-transcripts.ts`
  with the guides' and the components', and `test/demo-captures.test.ts` runs every demo again
  and fails on a difference, as it does for those. A figure a demo prints about the machine -- `59-text-area`'s milliseconds, `03-links`' byte
  count, which holds the checkout's own address -- is written the way it would read on every
  machine (`FIGURES` in `demo-capture.ts`: `0.50ms`, and the count at `/home/you/sigil`), so a
  capture is the same file wherever it is made and the test masks nothing: a difference is a change
  and not a slower machine. The page therefore shows those figures as a convention and not as a
  measurement. The pinned environment also fixes `TZ=UTC` and `TMPDIR=/tmp`, which `demos.test.ts`
  shares. A demo whose output is a race is fixed **in the demo**: `67-treemap` drew its tooltip
  after a timer and the frame before it, and lengthening the wait only moved which machine lost, so
  a scripted run now shows the tooltip with no delay and waits for its text. What a timer there
  still is (`18-path`'s 40 ms) is covered by `captureDemosAlone()`, which makes the committed
  capture one demo at a time, again until two runs agree, and by the test running a differing demo
  up to three more times. Both are for the same machine state, not a proof about all of them.
- **A demo that needs a terminal is played, not shown.** Piped, one of those prints a line that
  says so -- 13 do -- and a page showing that line as the output would say the opposite of the
  demo. `needsTerminal()` recognizes the line, and `scripts/lib/demo-sessions.ts` holds a script
  for each: the keys and mouse reports to type, and what to wait for. `demo-session.ts` runs the
  real demo on `runOnTerminal()`, types the script, and writes `public/demo-sessions/<folder>/<name>.cast`
  as a film of whole settled screens, one per key, and a frame is not taken until the key has had its effect (the
  recorder waits up to three seconds for output to grow, then for a quiet of 120 ms), and
  `test/demo-sessions.test.ts` records each again up to three times before calling it stale. It is not under `public/recordings/`, which
  `test/gallery.test.ts` holds to the example apps' casts. The recording's poster is also
  written into the demo's capture, because that is what the card draws. A demo that merely
  _reports_ that its streams are not a terminal (`terminal/01-capabilities.js`) is not one,
  and `needsTerminal()` says so by asking for the refusal's own wording. `test/demo-sessions.test.ts`
  holds the scripts to exactly the demos that need one, the files to the scripts, and every file to
  a fresh recording; `style/03-animation.js` counts its own frames, so that session names the
  text its comparison masks (`volatile`).
- **The build reads `../demos/**` and says so.** The website's `build` `inputs` in `turbo.json`
  lists it beside the guides' directory, for the reason that entry gives: a task that reads a
  file outside its package has to name it or a cache hit restores a site made of the old one.
- **What is deliberately not here:** the demos are not in the site's search or `llms.txt`, and a
  demo's page has no per-version history. Both can be added where the guides' are, and neither
  was asked for.
