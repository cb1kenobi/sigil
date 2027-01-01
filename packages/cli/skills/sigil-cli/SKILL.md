---
name: sigil-cli
description: Explains the sigil toolchain, the `sigil` command from `@ttylabs/cli` - check, build, package, add, reference, new, completion, api and mcp - for an agent working in an app built on `@ttylabs/sigil`. Covers what each command reads, writes and refuses, how to run each one without a terminal, what `sigil.json` means, and the toolchain behavior that looks like a bug and is deliberate - the build type-checks with the app's own tsconfig, reads modules without running them, empties its output directory, and adds `--version`. Use it before importing a name from `@ttylabs/sigil` you are not sure of (`sigil api` says which subpath exports it and what it takes), before building or packaging an app, ejecting a component with `sigil add`, generating a command reference, editing `sigil.json`, or acting on an error or warning that `sigil check` or `sigil build` printed.
---

# The sigil toolchain

`@ttylabs/cli` is a devDependency of the app and provides the `sigil` command.
It reads an app, checks it, bundles it into an executable that depends on
nothing, and can compile that into a single binary. This skill is about the
toolchain. Writing the app itself (the schema, commands, options, components,
rendering, testing) is the runtime's skill, at
`node_modules/@ttylabs/sigil/skills/sigil/SKILL.md`.

The full user documentation is the package [README](../../README.md). This
file is the short version plus the things an agent tends to get wrong.

## Commands at a glance

| Command            | Reads                  | Writes                          | Prompts?                        |
| ------------------ | ---------------------- | ------------------------------- | ------------------------------- |
| `sigil check`      | the app, never runs it | nothing                         | no                              |
| `sigil build`      | the app, never runs it | `dist/`, emptied first          | no                              |
| `sigil package`    | the app, never runs it | `release/`                      | for the runtime, unless told    |
| `sigil add`        | the installed registry | `src/components/` (by default)  | to confirm, unless `--yes`      |
| `sigil reference`  | **imports** the app    | stdout, or where `--out` says   | no                              |
| `sigil new`        | nothing                | a new directory                 | for every choice, unless passed |
| `sigil completion` | nothing                | stdout when a shell is named    | when no shell is named          |
| `sigil api`        | the installed runtime  | stdout                          | no                              |
| `sigil mcp`        | nothing                | nothing: it serves MCP on stdio | no                              |

- `check`, `build`, `package` and `reference` take the app's root as an
  optional `[dir]` argument and default to the working directory. `add` takes no
  directory: it uses the nearest `package.json` at or above the working
  directory, so run it from the app.
- A directory is an app when its `package.json` depends on `@ttylabs/sigil`.
  The schema module is found by convention (`src/index`, then `src/main`,
  `src/cli` and a few more) and the one chosen is printed in the summary, as in
  `app1 (src/index.ts)`. `--entry` overrides it.
- `build` runs `check`'s pass, and `package` runs `build`'s. They cannot
  disagree about what a valid app is, so a clean `sigil check` is the fast way
  to know a build will get past its checks.
- Errors fail the command with exit code 1 and the line `Error: N errors in
  <app>`. Warnings never stop a build.
- `-q`/`--quiet` suppresses progress (the size tables and the summary line),
  not diagnostics or errors.
- `check`, `build` and `package` take `--json` (or `--format json`) and write their
  result as one JSON document on stdout, with stderr empty when the run worked, instead
  of prose you would have to scrape. The three share one shape, described under
  [`sigil check`](#sigil-check); `build` and `package` add what they wrote.
- In a scaffolded app the scripts are `build`, `check` and `package`, so
  `pnpm run build` (or the app's package manager) is `sigil build`.

## Running without a terminal

An agent has no terminal to answer a prompt. A prompt with no terminal fails
with `Cannot prompt for "..." because the input is not a terminal` and exit 1,
having written nothing; `sigil add` and `sigil package` say instead which flag
answers it (`--yes`, `--runtime`). Pass the answer instead:

```sh
npm create @ttylabs/sigil@latest -- my-cli --yes   # `sigil new`, with nothing installed
sigil new my-cli --yes --no-install --no-git   # every default; the name is required with --yes
sigil new my-cli --lang ts --layout multi --linter oxlint --pm pnpm --no-tui
sigil add spinner --yes                        # --force as well to overwrite an existing file
sigil package --runtime bun                    # or "package": { "runtime": "bun" } in sigil.json
sigil build --json                             # the result as data; `check --json` and `package --json` too
sigil completion zsh                           # a named shell prints the script
```

- `sigil new` asks for language, layout, full-screen app, template syntax,
  linter and package manager (in a [monorepo](#sigil-new) it asks where to put the
  app, and not which manager). `--yes` takes the defaults for anything not
  passed (TypeScript, a commands directory, no full-screen app, oxlint, and pnpm
  when it is installed). It refuses a directory that exists and is not
  empty.
- `sigil package` with no runtime from a flag or `sigil.json`, and nobody to
  ask, stops and explains the two choices. There is no default runtime on
  purpose. A format (`--json`, `--format`) counts as nobody to ask: it refuses at a
  terminal too, so a script or an agent never meets a prompt. Leave the format off to be asked.
- `sigil completion` with no shell named is an installer that edits a shell
  startup file after asking. Without a terminal it prints the instructions and
  exits 1. Name the shell (`bash` or `zsh`) to get the script on stdout.

## Tasks

| To                                       | Run                                                       | Read                                                                       |
| ---------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------- |
| Import a name without guessing           | `sigil api <name>`, before writing the import             | [api](#sigil-api)                                                          |
| Find out what is wrong without building  | `sigil check`, with `--tree` to see the resolved commands | [check](#sigil-check)                                                      |
| Build the app                            | `sigil build`                                             | [build](#sigil-build)                                                      |
| Make it a single binary                  | `sigil package --runtime bun`                             | [package](#sigil-package), [README](../../README.md#packaging-a-binary)    |
| Release for several platforms            | `sigil package --runtime bun --target linux-x64 ...`      | [README](../../README.md#packaging-a-binary)                               |
| Depend on a package with a `.node` addon | `sigil build` with `build.addons`, or `sigil package`     | [build](#sigil-build), `node_modules/@ttylabs/sigil/docs/native-addons.md` |
| Ship a macOS binary other people run     | `sigil package --sign "<identity>"`, then notarize        | [README](../../README.md#signing-and-what-is-not-done-for-you)             |
| Customize a built-in component           | restyle its classes first; `sigil add <name> --yes`       | [add](#sigil-add)                                                          |
| Keep docs of the command surface         | `sigil reference --out docs/reference`                    | [reference](#sigil-reference)                                              |
| Fail CI when a flag or command moves     | `sigil reference --json --check`                          | [README](../../README.md#the-command-reference-and-the-surface-snapshot)   |
| Configure the build once for every run   | edit `sigil.json`                                         | [sigil.json](#sigiljson), `node_modules/@ttylabs/sigil/docs/sigil-json.md` |
| Add a full-screen app to a new project   | `sigil new my-cli --tui` or `--tui-command <name>`        | [README](../../README.md#a-full-screen-app-in-the-scaffold)                |

## `sigil check`

Reads the app and reports what is wrong, without bundling. It runs the type
check, resolves the command tree, reads every command module's description,
checks translations and templates, looks at the `dev` runner, and reads
`sigil.json` (or `sigil.jsonc`). `--tree` prints the tree it resolved, to
stdout; diagnostics go to stderr. `--bin <file>` checks the app as
`sigil build --bin` would build it, with an executable of your own: nothing is
bundled, and `check --bin` refuses the combinations `build --bin` refuses
(a commands directory, the `sigil.extension` key). It does not read the file,
so a missing one is found by the build.

**Read the result as data with `sigil check --json`** (or `--format json`) instead of
scraping the prose. stdout is one JSON document and stderr stays empty:

```json
{
  "diagnostics": [
    {
      "code": "TS2322",
      "column": 7,
      "file": "commands/ship.ts",
      "line": 2,
      "message": "TS2322: Type 'string' is not assignable to type 'number'.",
      "severity": "error"
    }
  ],
  "ok": false,
  "types": { "checked": true, "skipped": null }
}
```

`file` is relative to the app and written with forward slashes; `line`, `column` and
`code` are `null` when the diagnostic has none (a `SIGIL_` code or a TypeScript one is
`code`; the `message` still carries it). `ok` is `false` when any diagnostic has severity
`error`, and the exit code is the same as without `--json`: `1` then, `0` otherwise, so
branch on either. `types.skipped` is the reason the type check did not run, when that is
news. Two cases are not in the body: a directory that is not an app, and a `--bin` the build
would refuse, are errors, so stdout is empty and stderr holds `{ "error": { "message": ... } }`
with exit 1. `--tree` and `--json` are refused together, since both write stdout.

`check`, `build` and `package` first compare the `@ttylabs/sigil` installed for the
app with the range `@ttylabs/cli` declares as a peer, because the code a build
writes imports helpers from that runtime. An installed version outside the range,
or none at all, stops them with a message naming both versions and the install
command. Fix it by installing the runtime that message names, or the matching
`@ttylabs/cli`.

The `sigil` bin makes the same comparison before any command runs, `--version` and
`--help` included, against the `@ttylabs/sigil` the toolchain itself resolves. Under
pnpm that is the app's own copy, so an out-of-range runtime stops every command with
the same message and the same fix.

The config is read in full, whichever command will use each section, through
the reader `build` uses: a bad value, a section that is not an object, an
`updateCheck` that cannot be baked (a `repo` that is not `owner/name`, a
`registry` or a custom `url` that is not an absolute `https://` URL), a
`package.runtime` or `package.target` that is not one, or both `sigil.json` and
`sigil.jsonc` at once is an error from `check`, in the words the command that
reads it gives.

What `check` does **not** do, so only `build` or `package` finds it:

- It does not bundle, so an import that cannot be resolved (a package that is
  not installed, say) is a `build` error and not a `check` one.
- It does not know how the build will be run. A `build.out` or `package.out`
  that would empty the app's own source (`"out": "src"`, or `"."`) or a
  directory outside the app is an error from `check`,
  judged as `build` and `package` would with no flags: so a `"out": "."` that you only ever
  build with `--no-clean` is still reported, and an `--out` given on the command
  line is not seen. A module only the bundle reads, inside `out`, is `build`'s
  to refuse, and so is `package`'s refusal of a non-empty `build.external`.

### Rules the toolchain enforces

These are the runtime's routing rules (its skill explains them); this is what
`check` and `build` do about each. Errors stop a build; warnings do not.

- **Error:** a route whose file or directory name has whitespace, a `,`, a
  `/` or a control or format character, or starts with `<`, `[`, `!` or `@`. A route is named exactly as its
  file. Rename it, and alias or hide it in a `commands.json` instead.
- **Error:** an alias that is empty, has whitespace, a `,` or a `/`, starts
  with `<`, `[`, `!` or `@`, is spelled `index`, or holds a control or format character -- in a
  `commands.json`, or in the `alias` property of a command written in the
  schema. An alias is held to the same rules as a route's name, the error says
  what to write instead (`hidden` rather than a leading `!`), and a
  `commands.json` is refused whole.
- **Error:** two routes claiming one name, such as `deploy.ts` beside a
  `deploy/` directory.
- **Warning:** `name`, `alias` or `default: true` inside a routed command
  module. The module loads only after argv matched its file name, so these do
  nothing. Put them in the `commands.json` beside the module.
- **Warning:** a `commands.json` entry that names no file or directory there.
  It is ignored.
- **Warning:** a `desc` the build cannot read as a literal (a template with a
  substitution, a variable). Help then lists that command by name alone.
- **Warning:** settings passed to `main` in the `dev` runner (`dev.ts` or
  `dev.js`). The built app generates its own call, so they do not reach it. Put
  them in `settings` on the schema.
- **Warning:** a `"sigil": { "extension": ... }` key in `package.json` that is
  not a path, or that names a file other than `extension.mjs` in the build's
  output directory (`./dist/extension.mjs` by default), or an app with that key
  and no `description` in `package.json` (a host lists a mounted extension by it
  without importing the module). Likewise a `"sigil": { "shared" }` key that is
  not a path, names a file other than `extension.shared.mjs`, or has no
  `peerDependencies["@ttylabs/sigil"]` range, or is there without `extension`.
  The build checks and never rewrites the manifest: change the key, or add the
  description.
- **Warning:** a schema that declares `locales` in an app whose manifest has a
  `"sigil": { "shared" }` key. A host that shares its runtime with the extension
  translates it by the host's own catalog and never loads this one, so a sentence
  the host's catalog lacks stays in English; which host mounts it is not known at
  build time, so it is raised whether or not one would share. Put the translations
  the extension needs in the host's catalog, or drop `sigil.shared` so that the
  extension keeps its own. It is raised only when the `shared` key is otherwise usable,
  so not beside the warning above about a missing or unreadable peer range, which
  already says no host would ever share.
- **Warning:** a `sigil.shared` key with no readable peer range. When `@ttylabs/sigil` is in
  `dependencies` and there is no peer range at all, it names the likely cause:
  `npm install @ttylabs/sigil@<version>` prints `Removing peerDependencies.@ttylabs/sigil in
  favor of dependencies.@ttylabs/sigil` and deletes the range `sigil new` wrote. The fix is
  the line it gives, `"peerDependencies": { "@ttylabs/sigil": "^<installed version>" }`.
- **Error:** a relative path in a command module's `commands`, which a built
  app has no file for. **Warning:** one the module computes, which the build
  cannot read. Declare the command with a `load`, or make it a directory.
- **Error:** a `commands` the schema writes, at any depth, that the build cannot
  read: a spread of something other than an object literal or an unchanged
  `const` (one that holds command objects is read only where it is spread once), a command's `commands` that is not an object literal or a list, or a
  command that spreads a `const` which visibly holds `commands` and is not read.
- **Error:** `passthrough` beside `args`, `options`, `commands` or `format`, whether both are in one place or
  one is in a command module and the other in the schema that names it.
- **Error:** a declared path that names a file only with an extension added or
  swapped, such as `./data.js` for `data.ts`. `check` alone also **warns** of a
  `.jsx` or `.tsx` path, which loads only once built.
- A module whose name starts with `_` (`_util.ts`) is not a command, which is
  how to keep a helper inside `src/commands/`.

### The type check

`check`, `build` and `package` run the app's own TypeScript (`tsc --noEmit`,
resolved from the app) against the app's own `tsconfig.json`. That is the same
command as the app's `type-check` script, so:

- **A type error in a test fails the build** whenever the tsconfig's `include`
  covers `test/`, as the scaffold's does. Fix the test; do not narrow the
  tsconfig to get a build through.
- With TypeScript files and no `tsconfig.json` in the app root, or no `typescript`
  installed, it prints `Not type-checked: ...` and carries on. That is a note, not a
  failure. A JavaScript app with no `tsconfig.json` and no TypeScript file, which is what
  `sigil new --lang js` writes, has nothing to type-check and prints nothing.

## `sigil build`

Bundles the app into `dist/<name>.mjs` plus a chunk per command under
`dist/chunks/` (and `dist/extension.mjs` when `package.json` has the
`sigil.extension` key, which `sigil new` writes), then prints the chunk sizes and which packages were inlined.
`<name>` is the app's `bin` name from `package.json`, or `--name`.

**Read the result as data with `sigil build --json`** (or `--format json`). It is
`check`'s document (`diagnostics`, `ok`, `types`; see [`sigil check`](#sigil-check))
with what the build wrote added, and nothing else on either stream: the tables and the
summary are not drawn, and stderr stays empty when the build worked.

```json
{
  "bin": "dist/app.mjs",
  "diagnostics": [],
  "extension": null,
  "files": [
    { "file": "dist/chunks/theme-B1TbFC4l.mjs", "loads": "dynamic", "size": 144340 },
    { "file": "dist/app.mjs", "loads": "entry", "size": 6145 }
  ],
  "inlined": [{ "bytes": 533675, "name": "@ttylabs/sigil" }],
  "notes": [],
  "ok": true,
  "out": "dist",
  "shared": null,
  "styles": null,
  "types": { "checked": true, "skipped": null }
}
```

Every path is relative to the app and written with forward slashes, and a size is in bytes.
`files` is the chunk table (sourcemaps left out, as there), `inlined` the packages the bundle
took in, `extension` and `shared` the extension modules when the app has those keys, and
`styles` what shaking the utility sheet kept, `null` when it did not shake. `notes` holds what
the text form prints besides a diagnostic (a package left as an import, a sheet that kept
nothing) as plain sentences; `diagnostics` also holds what the bundle found, such as a
`build.addons` entry that carries nothing. `ok` is `true` when the build wrote its output, and
it is the exit code's fact: a type error or a template the bundle refused is `ok: false` with
`bin`, `out` and `shared` `null` and `files` empty, and exit 1. A warning does not change
either. A refusal that is about the request rather than a file (a directory that is not an app,
an `--out` that would empty the source) is an error, not a document: stdout is empty and stderr
holds `{ "error": { "message": ... } }` with exit 1.

### Read, never run

The build parses the app's modules and never imports them, so module-level code
does not run at build time. What follows from that:

- **The build generates the executable.** It imports the schema module and
  calls `main` itself. The schema module should export the schema and not call
  `main`; the `dev` runner is not bundled at all.
- **Descriptions are lifted statically.** `desc` and `hidden` are read from
  each command module's source and baked in, so the built app's help describes
  every command without loading its module. Run from source, a routed command
  is listed without a description until its module loads, unless a
  `commands.json` describes it. A missing description in `dev` output is not a
  bug.
- **`--version` comes from the build, unless the schema states one.** The
  build bakes the `version` in `package.json` into the schema, which is what
  gives the built app its `--version`. A `version` string the schema declares
  wins over it, so source and built answer the same. A `version` _function_ is
  still replaced by the manifest's (when it has one), because it reads a path a
  bundle moves. Compute a version in a function, not an eager string: a string
  read from a file path or `npm_package_version` is kept as it is.
  Running from source has no `--version` unless the schema declares one. Do
  not add the option by hand.
- **A path from `import.meta.url` moves.** Once bundled, a module lives in
  `dist/`, so reading a file relative to its own URL reads from there.

### Output and `dist/`

- **The output directory is emptied before every build.** Anything else kept in
  `dist/` is deleted. `--no-clean` keeps it.
- It refuses to empty a directory that holds the app or any file the build
  reads, so `--out .` or `--out src` fail rather than deleting source.
- `build.out` and `package.out` in `sigil.json` must be inside the app to be
  emptied, by real path, so `"out": "../dist"` fails; only a typed `--out` may
  name a directory outside the app. `check` reports it.
- A failed build (a type error, say) leaves the previous `dist/` as it was.
- Everything the app imports is inlined. A package listed in `external` (in
  `sigil.json`, or `--external`, repeatable) stays an import and must be
  installed where the app runs; that is for packages carrying a native binding.
  A dependency whose own `package.json` says `"sigil": { "external": ["node"] }`
  (`@ttylabs/pty` does) gets a warning when it is inlined, naming the
  `--external` to add: under Node it loads something from where it is installed.
- **A package that loads a native addon (a `.node` file) is left as an import
  unless `build.addons` lists it.** The build says so in a note naming the
  package and the line to add, and warns when the package is not in
  `dependencies`. Listed, the package is inlined and its addon is copied to
  `addons/` beside the entry and loaded from there. That copy is the **build
  machine's own** operating system, architecture and C library, and the output
  runs there only; leave the package unlisted for a build that must run
  anywhere. List the package the app depends on, not the platform package it
  picks. Listing also carries the addons in that package's installed tree, so a
  platform package a loader names at run time and nothing imports is copied too.
  `sigil check` cannot say which package reaches an addon -- only a
  bundle knows -- so the notes and warnings are the build's. The guide for both
  commands, with every note, warning and error and what to do about it, is
  `node_modules/@ttylabs/sigil/docs/native-addons.md`.
- **An inlined package that looks a dependency up at run time gets a loader hook.**
  `createRequire(import.meta.url).resolve('<name>-<platform>')` from `dist/`
  fails under pnpm, so the build makes the app retry a name that fails from the
  installed directory of the inlined package that declares it in
  `dependencies` or `optionalDependencies`. The package must be installed where the
  app runs. An app whose inlined packages declare nothing the bundle left out
  has no hook. Under Bun only a CommonJS lookup is answered, not a dynamic `import`, and
  a lookup by file system is answered by neither runtime.
- **A `sigil.extension` key makes the build write `extension.mjs` too.** An app
  whose `package.json` says `"sigil": { "extension": "./dist/extension.mjs" }`
  can be mounted into another sigil app as a command. `extension.mjs` exports a
  function returning the app's schema, handing a schema that is itself a function the
  `{ copy, locale }` the host called it with (the app's own executable gives it no
  argument), and runs nothing when imported; the executable imports it and calls
  `main`, and both share one set of chunks.
  Without the key, nothing changes. `sigil package` ignores the key, since
  extensions stay outside packaged binaries. `--bin` with the key is an error:
  an executable of your own calls `main` itself, so there is no schema to
  export. So is `--name extension` or `--name extension.shared`, which would write
  the executable over one of the two files.
- **A `sigil.shared` key makes it write `extension.shared.mjs` as well.** The
  same schema with `@ttylabs/sigil` left as an import, which a host that bundles
  the app uses when its own runtime satisfies `peerDependencies["@ttylabs/sigil"]`,
  so the host holds one runtime. Any other host mounts `extension.mjs` as before.
- `--bin <file>` bundles an executable of your own instead of the generated
  one, and is refused beside a commands directory, because a bundle has no
  directories to walk.

## `sigil.json`

Beside `package.json`. Every field is optional. The full list, with each key's type, default and the
command that reads it, is the guide at `node_modules/@ttylabs/sigil/docs/sigil-json.md`, the version of it
that matches what is installed.

- It is read as JSONC whatever it is called: comments and trailing commas are
  fine in `sigil.json`. `sigil.jsonc` is also read; having both is an error.
- **A key the toolchain does not know is ignored, not reported**, at the top
  level and inside a section. A misspelled key silently does nothing; check
  spelling against that guide.
- Values are coerced the way an option's are: `"sourcemap": "off"` is `false`,
  and `"sourcemap": "nope"` is an error naming the setting.
- A flag beats the file, but for `shake` and `sourcemap` only in the off
  direction: `--no-shake` beats `"shake": true`, and nothing on the command
  line turns back on what the file turned off.
- `build.external` lists packages to import rather than inline. An app that
  declares any cannot be packaged.
- `build.addons` lists packages whose native addons `sigil build` copies beside
  the output (see "Output and `dist/`"). A name that is also in
  `build.external` is an error, from `check` too, and a name that no addon is
  reached from is a build warning. `sigil package` carries every addon its
  dependencies hold for the target and ignores the list.
- `build.sourcemap` writes the `.map` files (on by default). `build.shake`
  trims the utility stylesheet to the classes the source names (on by default),
  and `build.safelist` keeps classes the source builds dynamically -- a `?:`
  with a literal in a branch and a literal on either side of `||` or `??` are
  read, but `.concat()`, `.join()`, `&&`, a helper call and any other computed
  class need the safelist.
- `"compileCache": true` is off by default and for `sigil build` only: the executable becomes a
  launcher that turns on Node's compile cache and imports the bundle, which moves to
  `<name>.app.mjs` beside it. The cache is Node's own, in its default directory under the
  system's temporary one; everywhere but Windows it is used only if nobody else could have written
  it, and otherwise the app runs without one. `NODE_COMPILE_CACHE` and
  `NODE_DISABLE_COMPILE_CACHE` still apply.
  `sigil package` ignores it, and says so in one warning, as a `--bin` build does. With the launcher on,
  `import.meta.main` and `import.meta.filename` in code the bundle puts in its entry module read the
  bundle (`false`, `<name>.app.mjs`) and not the executable; `process.argv[1]` is still the file that was
  run. Any test or probe that runs such an app sets one of those two, or
  points `TMPDIR` (`TEMP` and `TMP` on Windows) at a directory it removes. It is
  not applied to an executable of your own (`--bin`), which stays the bundle.
- `"features": { "newDeploy": false }` **settles** a feature for the build: an object of booleans and
  nothing else (a string is refused), merged under `sigil build --features newDeploy,-legacyAuth` name by
  name with the flag winning. A settled name ignores the list variable, the config and
  `decideFeatures`, `setFeature()` refuses it, a command it gates is left out of the built app, and a
  name the schema does not declare is an error from `build`, `package` and `check`. `sigil package` settles
  the same way, with the same `--features` flag, in every runtime it embeds. A name settled off is folded out of the code (a declaration deleted, a read
  a constant) and left out of the maps' `sourcesContent`; what the build cannot read it refuses with the file
  and the place, and `node_modules/@ttylabs/sigil/docs/sigil-json.md` lists what the promise does not cover.
- `package.runtime` is the one field with no default. `package.out` defaults
  to `release` and does not follow `build.out`.
- `components` is where `sigil add` writes. `reference.out` and
  `reference.snapshot` are where `sigil reference` writes. `locale` is the
  built app's fallback locale. `updateCheck` says where the update check looks,
  and its `type` is required.

## `sigil package`

Runs the build's checks and bundle, then compiles a single binary with a
runtime embedded into `release/`. It does **not** refresh `dist/`; the bundle
it embeds is staged under `node_modules/.sigil/`. Run `sigil build` as well if
`dist/` is what ships.

**Read the result as data with `sigil package --json`** (or `--format json`), which is
`check`'s document with what was packaged added, on the same terms as
[`sigil build --json`](#sigil-build): nothing else on either stream, the exit code unchanged,
stderr empty when it worked.

```json
{
  "binaries": [
    { "file": "release/app", "signed": "ad-hoc", "size": 89216256, "target": "darwin-arm64" }
  ],
  "diagnostics": [],
  "notes": [],
  "ok": true,
  "out": "release",
  "runtime": "bun",
  "styles": null,
  "types": { "checked": true, "skipped": null }
}
```

`binaries` is the table in order of `--target`, each with its path relative to the app, its
size in bytes, and `signed` as the Signed column says (`ad-hoc`, the `--sign` identity, or
`null` where signing is not a thing). `notes` carries what the text form says on stderr:
that `sigil.json` chose the runtime, and that a runtime is being downloaded. A type error or a
template the bundle refused is `ok: false`, with `binaries` empty and `runtime` and `out`
`null`, and exit 1; every refusal below, and `--runtime` missing where nobody can be asked,
is an error on stderr with stdout empty. A format means nobody is asked, even at a terminal:
`--json` with no runtime from a flag or `sigil.json` refuses the same way, so name the runtime.

- The runtime is required: `--runtime bun` or `--runtime node`, optionally
  pinned (`bun@<version>`), or `package.runtime` in `sigil.json`. A runtime that
  is not installed is downloaded, verified and cached.
- A Bun binary reads no `.env`, `bunfig.toml` (whose `preload` runs code), `tsconfig.json` or
  `package.json` from the directory it is run in, as a Node binary does not: `sigil package` passes
  Bun's opt-outs. A Bun older than 1.3.4 would ignore them, so it is refused, and a variable
  an option reads with `env:` comes from the real environment alone.
- A Bun binary is compiled to bytecode, which halves its start. That needs Bun 1.4.1 or newer; a
  Bun from 1.3.4 up to it compiles without bytecode and says so in a note.
- Bun cross-compiles: one machine can build several `--target`s
  (`darwin-arm64`, `darwin-x64`, `linux-arm64`, `linux-x64`, `windows-x64`).
  Node builds only the machine it runs on, and refuses another target.
- `--aot`, or `"package": { "aot": true }`, is **experimental**: Bun 1.5's `bun compile`
  writes machine code instead of a bundle for the JIT (about half the size and the startup
  of the same app, measured). Off by default. It is refused, with the reason, for
  `--runtime node`, for a Bun older than 1.5.0 (an older one takes `--aot`, ignores it and
  writes a JIT binary), and for **any** target that is not this machine, for the whole set
  before anything is built: `bun compile` cannot cross-compile, so build each platform on
  its own machine. Extensions still mount and native addons still load. `--no-aot` does not
  exist; only the file can say it is off.
- It refuses, rather than produce a binary that cannot work:
  - an app with `external` packages, since a binary cannot load them;
  - `--runtime node` for an app that inlines a package whose manifest names
    `node` in `"sigil": { "external" }`, such as `@ttylabs/pty` (`--runtime bun`
    takes it);
  - a `--target` whose platform package is not installed, for a native package
    that picks one by platform (napi-rs's `<name>-<platform>-<arch>` packages):
    the message names the package and the install flags (pnpm
    `supportedArchitectures`, npm `--os`, `--cpu` and `--libc`), and nothing is
    downloaded. A binary carries every `.node` file in the app's
    `dependencies` and `optionalDependencies` (never `devDependencies`) that fits
    the target's `os`, `cpu` and `libc`, down to the C library (a musl addon for
    a glibc binary, or the reverse; `--target` has no `-musl` spelling, and a
    Linux target other than the machine's own is glibc), writes it to the user's
    cache on first run, and answers a load of it from the binary -- so leave
    the package out of `external`. A package that has
    only one platform package among its `optionalDependencies` (`fsevents` under
    chokidar) is a warning, and so is a package that holds a `.node` file and
    none for the target, and one that looks for its addon on disk before it
    requires it through `node-gyp-build-optional-packages`, `prebuild-install` or
    `@mapbox/node-pre-gyp`: a binary has no directory to look in, and the
    package's own fallback runs. `node-gyp-build` and `bindings` themselves are
    answered from the binary. Packaging for another target, with the install
    commands, is in `node_modules/@ttylabs/sigil/docs/native-addons.md`;
  - an app that imports `@ttylabs/sigil/updates` without an `updateCheck` in
    `sigil.json` (use `"type": "none"` to say it checks nothing);
  - `--runtime node` for an app with top-level `await` in its own modules.
- macOS binaries are ad-hoc signed automatically, because an unsigned one is
  killed before it runs. So a darwin target needs `codesign`, which only macOS
  has. Distribution needs `--sign` with a Developer ID and notarization, which
  you do yourself. Windows binaries are not signed.
- `sigil new` scaffolds `.github/workflows/release.yml`, which packages every
  Bun target on a version tag. It runs on macOS for that reason. Its actions are
  pinned to commit SHAs (`.github/dependabot.yml` moves them), the install skips
  lifecycle scripts, and the release token reaches only the step that uses it.

## `sigil add`

Copies a component's source from the registry in the app's installed
`@ttylabs/sigil` into the app, so the source matches the runtime the app uses.

- **It is an eject, not an install.** Every component already works from its
  subpath, such as `@ttylabs/sigil/components/spinner`, with no `add`. Restyle
  a component with an ordinary rule against the classes it draws with (the plan
  lists them), which keeps it following the framework. Eject only when the
  structure or behavior has to change.
- **What it copies stops following the framework.** Upgrading
  `@ttylabs/sigil` does not touch the copy. After ejecting, import the copy
  from the app's own source rather than the package subpath, or nothing
  changes.
- With no component named, it lists what the registry has.
- It writes to `components` in `sigil.json`, else a conventional directory,
  and prints which. `components` must stay inside the app. `--dir` overrides
  both, and may name anywhere.
- It refuses a file that a link would take outside the app, with or without
  `--force`, and writes nothing. Under a `--dir` you name, inside that
  directory is allowed too.
- It needs `--yes` without a terminal. It refuses to overwrite a file that is
  there unless `--force`; read the existing file first, since it was probably
  edited.
- It copies TypeScript even into a JavaScript app; Node runs it without a
  compile step. The copy imports its plumbing from `@ttylabs/sigil` subpaths.
- A third-party registry is an installed package, named as
  `sigil add <package>/<entry>`, and one call takes one registry. The package
  part is a package name, not a path.

## `sigil reference`

Generates a markdown command reference or a JSON snapshot of the command
surface. Unlike `build`, it **imports** the app, because options and arguments
exist only inside the modules that declare them. Details are in the README's
[command reference section](../../README.md#the-command-reference-and-the-surface-snapshot).

```sh
sigil reference --out docs/reference                # a markdown page per command
sigil reference --json --out command-surface.json   # the snapshot
sigil reference --check                             # in CI: exit 1 if the pages moved
sigil reference --json --check                      # and the snapshot, a second run
sigil reference --json-schema                       # each command's input, as JSON Schema
sigil reference --skill                             # the app's own agent skill, in skills/<name>
```

- Put both destinations in `sigil.json` (`reference.out`,
  `reference.snapshot`) and every run, including CI, needs no `--out`. With a
  snapshot path configured, `--json` writes the file rather than printing.
- `--check` with no destination is an error: there is nothing to compare.
- One run handles one artifact, so CI runs the markdown check and the
  `--json` check separately.
- The snapshot records what argv accepts (commands, aliases, option spellings,
  types, `choices`, positionals, `hidden`, `default`), not descriptions or
  default values. A failing `--check` means the CLI's public surface changed:
  refresh it only if the change is intended, and say so in the pull request.
- It never deletes anything. A page for a renamed command is reported and left
  for you to remove.

## `sigil new`

Scaffolds an app: the schema in `src/index.ts`, commands in `src/commands/`
(or one root command with `--layout single`), a `dev` runner that starts it
from source, tests, `sigil.json`, `AGENTS.md` and `CLAUDE.md`, and the release
workflow. A full-screen app in JSX has no `dev` runner: Node cannot run JSX, so
its `dev` script is `sigil build --quiet` and then the bundle.
`--lang js` scaffolds JavaScript with no tsconfig, which means no type check.
Every scaffold's manifest carries `"sigil": { "extension": "./dist/extension.mjs" }`
and a `shared` form beside it, which makes the app mountable in another sigil app;
delete the keys to opt out, and
`extension` and `extension.shared` are refused as executable names. `--no-install` and `--no-git` skip the
install and `git init`. See
[Running without a terminal](#running-without-a-terminal) for the flags that
replace each question.

In a monorepo (pnpm, npm, vlt, Bun or Yarn workspace) the app is made as a package of it: no
`git init`, `packageManager` or workflows, no linter setup when the root has one, and one install
at the root. Without a terminal, say where and allow the edit of the workspace file:

```sh
sigil new @acme/cli --dir apps/cli --bin acme --yes
```

`--yes` alone picks a directory only when the member globs leave one choice, and `--pm` is needed
only when nothing in the workspace says which manager it uses. A `!` glob that leaves the directory
out is refused. `--no-workspace` makes a standalone project.

## `sigil mcp`

An MCP server that lets an agent **run a full-screen app and see its screen**:
it starts a program under a pseudo-terminal, presses keys, and returns what is
drawn as text. It is not for `sigil`'s own commands -- an agent runs `check` and
`build` in a shell -- and it is not `mcpCommand()` from `@ttylabs/mcp`, which
serves an app's commands and runs each call in a fresh process.

```sh
claude mcp add sigil -- npx -y @ttylabs/cli mcp
```

The tools are `app_start` (a `command`, `args`, `cwd`, `env`, `cols`, `rows`; answers
a session id), `app_keys` (`keys` in the spelling a key binding is written in: `down enter ctrl+c`),
`app_type` (`text`), `app_screen`, `app_wait` (`text`, `idle_ms` or `exit`, and a
`timeout_ms`), `app_resize`, `app_stop` and `app_list` (the sessions, running and ended, for when an id is lost -- it
takes nothing). `api_lookup` (`name`, `comments`) is not about a session: it is `sigil api` below as a
tool, so an agent connected to this server can look an import up without a shell. `app_keys`, `app_type` and `app_resize` answer
with the screen once the output has gone quiet; `format: "styled"` on any of the
screen-returning ones adds the runs of cells that are bold, coloured or highlighted,
which is where a focus shows. `app_screen` alone takes `format: "png"`: an image of
the screen at the terminal's own size, with the one status line and no rows, for judging
layout, colour and alignment (a screen over 20,000 cells is refused, and it takes no
`scrollback`).

- **Build the app first, then drive what it built.** A JSX app only runs as
  `sigil build` wrote it, so `app_start` runs `node dist/<name>.mjs`; a `ui`-tag app
  runs from source with `node src/ui.ts`. There is no shell: `command` is one program,
  and `sh -c "..."` is how to run a line.
- **Wait before the first key.** A program can draw before it reads the keyboard:
  `app_wait` with its `text`, then once more with nothing, which waits for a quiet
  moment. A program that animates never goes quiet, so wait on its text.
- **A screen can be answered half drawn.** Output arrives in pieces, and a wait holds for
  the whole of a frame only where the program marks it with synchronized output (DECSET
  2026), which a sigil app does if its `@ttylabs/sigil` is later than 0.0.3. Where part of a screen is missing, `app_wait` for text
  that belongs in that part, or read it again with `app_screen`.
- **A timeout is a result, not an error.** `app_wait` says why it ended: the text
  appeared, the screen went quiet, the program ended or it timed out.
- **A program that ended with "output may be incomplete" on its footer is not one that
  printed nothing.** On macOS a program that writes and exits before the server has read its
  terminal can lose what it wrote, and the screen is then blank or short. The footer and
  `app_stop` say so, and `structuredContent.exit.outputMayBeIncomplete` is `true`; run it
  again, or keep it running for a moment after it prints, as
  `sh -c 'program; s=$?; sleep 1; exit $s'` does: it keeps the program's exit code rather
  than `sleep`'s. Without
  the note the screen is what the pty delivered, which is not a promise on Windows.
- **A session lives until `app_stop`.** There are at most 16 at once. Every one is
  killed when the client closes stdin, on `SIGTERM`, `SIGINT` and `SIGHUP`, and when
  the server exits. A pty has one output stream, so stderr is in the screen.
- **By default it runs any program the user can run**, in any directory they can reach.
  The client's own approval of each tool call is the control. Two flags on the server
  narrow that, and they are the host's to set, in the server's arguments
  (`claude mcp add sigil -- npx -y @ttylabs/cli mcp --cwd . --allow node`), not the agent's:
  `--cwd <dir>` holds every session's working directory to that directory or inside it
  (a symlink or `..` that leaves it is refused, and `cwd` is relative to it), and
  `--allow <command>`, repeatable, starts only the commands it names, as written or as
  `PATH` resolves them. A refusal says what is allowed, and so do the server's
  instructions. `--allow` entries are read as the server starts, and one that resolves to
  nothing stops it. Neither is a sandbox: `--allow` limits which program starts, not what it
  does. `--allow node` lets the program run `node -e` with the user's power, `args` and `env`
  are the client's (`NODE_OPTIONS` and `LD_PRELOAD` load code before the program's own), and
  what a program does once started is not limited. The server prints a line on stderr, once,
  when an entry is an interpreter (`node`, `sh`, `npx`, `python`); that list is a courtesy, and
  a program it does not name may be as open. They
  say where an app may run and which app, which is what a project's own agent wants.

The tools in full are in the section "Let an agent see a full-screen app" of
`node_modules/@ttylabs/sigil/docs/agent-friendly.md`.

## `sigil api`

**Run it before guessing an import.** `@ttylabs/sigil` has well over a hundred subpaths, and a
name imported from the wrong one is a type error at best and a module not found at worst. The
answer is for the version the app has installed, which the website's is not.

```sh
sigil api createResource         # the subpath, the signature, the JSDoc, the docs that show it
sigil api ResourceOptions --json # one JSON document: { ok, name, package, declarations }
sigil api State --dir ../app     # resolve @ttylabs/sigil from another directory
sigil api ./components           # a subpath: what it exports, a line each (kind and first sentence)
sigil api ./components --json    # { ok, subpath, import, exports: [{ name, kind, summary }], package }
```

- It resolves `@ttylabs/sigil` from the working directory as the app's own imports do, and
  falls back to the toolchain's copy; `package.source` is `project` or `toolchain` and
  `package.version` is the version that answered. Check it matches what the app depends on.
- Each declaration lists `imports`: the specifiers to write. A name several subpaths re-export is
  one declaration with several; two unrelated declarations of one spelling (`Layer`) are two.
- Types answer as well as values (`kind` is `type` or `value`). The signature is the declaration
  from the `.d.mts` without the JSDoc of the members; `--comments` keeps them.
- A name that is not exported exits 1 and names the nearest one -- `Did you mean "createResource"?`
  -- and in `--json` the report is `{ ok: false, error, suggestion }` with the same exit code. Retry
  with the suggestion rather than trying another import.
- An argument that is `.`, starts with `./`, or is an import specifier of the package itself is a **subpath**
  (`./components`, `@ttylabs/sigil/signals`, `.` for the root), and lists its exports. A subpath that does not exist exits 1 and
  names the nearest one, as a name does.
- A signature says `Element`, not `Element$1`: the declaration bundler suffixes a name where two of one
  spelling meet in a chunk, and the display drops the suffix only where the bare name is not
  something else at the top level of that chunk. `HostProps$1`, `Style$1` and `type Element = Element$1` keep theirs, because dropping it would
  make two types read as one.
- `./internal/*` is outside semver and answers nothing. `sigil api` reads files and writes nothing.
- The `api_lookup` tool of `sigil mcp` answers the same, with the text and the document as structured content.

## `sigil completion`

The same completion every built app has, for `sigil` itself.
`sigil completion bash` or `sigil completion zsh` prints a script; with no
shell named it offers to install one, and `--uninstall` removes it.
