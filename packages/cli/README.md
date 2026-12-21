# @ttylabs/cli

The sigil toolchain. It resolves an app's command tree, checks it, and packages
it into an executable that depends on nothing.

This package may depend on whatever it needs — a bundler, a parser — because it
is a devDependency of your app rather than part of what your app ships. The
runtime it compiles against, [`@ttylabs/sigil`](https://github.com/cb1kenobi/sigil/tree/main/packages/sigil), stays at zero
dependencies, and so does what this produces.

There is no `sigil dev`. This is a resolver and a compiler, not a server.

## Install

```sh
npx @ttylabs/cli new my-cli    # start an app
npm i -D @ttylabs/cli          # add the toolchain to an existing one
```

Both give you the `sigil` command. `sigil new` takes the directory to create as its
argument and asks about the rest; [Getting started](https://github.com/cb1kenobi/sigil/blob/main/packages/sigil/docs/getting-started.md) walks through what it writes.

## Commands

| Command                    | What it does                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sigil new`                | Scaffolds an app                                                                                                                                       |
| `sigil check`              | Reads an app and reports what is wrong, without building it                                                                                            |
| `sigil build`              | Bundles it into one executable plus a chunk per command                                                                                                |
| `sigil package`            | Builds it and compiles the result into a single binary with a runtime embedded, for users who have no Node                                             |
| `sigil add`                | Copies a component's source into your app, so you own it                                                                                               |
| `sigil completion [shell]` | Prints a completion script for bash or zsh, or installs one for the shell you are in — this one is the framework's, and every app it builds has it too |
| `sigil reference`          | Writes a markdown command reference, or a stable JSON snapshot of the command surface                                                                  |
| `sigil api <name>`         | Looks an export of the installed `@ttylabs/sigil` up: its subpath, its signature, its JSDoc and the docs that show it                                  |
| `sigil mcp`                | Serves an MCP server that runs a full-screen app for an agent: start it, press keys, read the screen                                                   |

`build` runs `check`'s pass rather than replacing it, so an app that builds is
one that checks out, and `package` runs `build`. One pass, three commands that
cannot disagree about what a valid app is.

## Look an export up: `sigil api`

```sh
sigil api createResource
sigil api ResourceOptions --json
```

"Which subpath exports `createResource`, and what does it take?" for the version the app has
installed rather than the one the website is on. `sigil api <name>` resolves `@ttylabs/sigil` from
the working directory (or `--dir`) the way the app's own imports do, falling back to the
toolchain's copy, and says which version and whose copy answered. It reads that package's
`exports` map, each entry's `.d.mts`, its README and its `docs/`, and prints the specifiers an app
imports the name from (more than one where subpaths re-export one binding), the signature, the JSDoc and the sections that
show the name as code. Interfaces and type aliases answer as well as functions and constants.
`--comments` keeps the JSDoc of an interface's members inside its signature, which is dropped by default so a large options type stays readable.

`--json` (or `--format json`) writes one document: `{ ok, name, package, declarations }`, each
declaration `{ kind, imports, subpaths, signature, doc, declaredAs, sections }` (`doc` and `declaredAs` are `null` where there is none) and each section `{ page, trail, text }`.
A name that is not exported exits `1` with the nearest export from `@ttylabs/sigil/suggest`
("Did you mean `createResource`?"); in a format that is `{ ok: false, error, suggestion }` and the same
exit code. `./internal/*` is for this toolchain and outside semver, so it answers nothing.

## An agent that can see the screen: `sigil mcp`

```sh
claude mcp add sigil -- npx sigil mcp
```

An MCP server over stdio whose tools start a program under a pseudo-terminal, press
keys, wait for text or for the output to go quiet, resize, and read the screen back
as text -- `app_start`, `app_keys`, `app_type`, `app_screen`, `app_wait`,
`app_resize`, `app_stop` and `app_list`. The sessions live between calls, which is what
`mcpCommand()` in `@ttylabs/mcp` (a fresh process per call) cannot give. Keys are
spelled as a key binding is, the screen comes with the cursor and title and, on
request, the colours and styles or a PNG, and every program is killed when the server ends.
It starts whatever program the client names, with the power of the user running it,
unless the server is started with `--cwd <dir>` (programs run there or inside it) or
`--allow <command>` (repeatable; only those commands). Neither is a sandbox: `--allow` limits
which program starts, not what it does, so `--allow node` still runs `node -e` and a client's
`env` (`NODE_OPTIONS`) still loads code. The server says so on stderr when an entry is a
common interpreter; silence is not a promise that the program is closed.
[Let an agent see a full-screen app](https://github.com/cb1kenobi/sigil/blob/main/packages/sigil/docs/agent-friendly.md#let-an-agent-see-a-full-screen-app-sigil-mcp)
has the tools in full.

It is built on `@ttylabs/pty` for the terminal, which is a dependency of this
package and is loaded on the first `app_start`, on `@ttylabs/screenshot` for the PNG,
loaded on the first one, and on `@ttylabs/mcp/protocol` for
the protocol.

## A full-screen app in the scaffold

`sigil new` can include one. It is asked after whether the app has one command
or several, because a full-screen app is something a command does rather than a
way of arranging them:

| Flag                   | What it does                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `--tui`                | Launches it from the app itself: the schema's `run` opens it                                                                     |
| `--no-tui`             | Says there is none, so a script that passes every other flag is not asked. Refused beside `--tui`, `--tui-command` or `--syntax` |
| `--tui-command <name>` | Launches it from a command of that name, and implies a commands directory. Refused with `--layout single` or `--tui`             |
| `--syntax jsx\|ui`     | The template syntax: `jsx`, or `ui` for the Sigil UI template. JSX is the default and `--yes` takes it                           |

The component is `src/ui/app.tsx` (or `.jsx`, `.ts`, `.js`), never a file under
`commands/`, and whatever launches it imports it inside `run`, so no other
command loads the renderer. A JSX app is built to run: its `dev` script is
`sigil build --quiet && node dist/<name>.mjs`, and it has no `dev.ts`. The Sigil UI template (the `ui` tag) keeps
`node dev.ts`, with nothing to build. `test/tui.test.ts` runs the app over a
fake terminal.

Not done: a bundle-only dev build that skips the type check, and
`jsx: "react-jsxdev"` in the scaffold's tsconfig, which would ship file names in
the release bundle.

## An app another one mounts

A sigil app can be mounted into another one as a command, and `sigil build` is
what makes one mountable. The app says so in its `package.json`:

```json
{ "sigil": { "extension": "./dist/extension.mjs" } }
```

`sigil build` then writes that file beside the executable. It is the generated
entry split in two: `extension.mjs` holds the app's schema with its command tree
baked in and exports a function returning it, and the executable imports that and
calls `main()`. Importing `extension.mjs` runs nothing, which is the point -- a
host recognises an extension by reading the key, never by importing the app. Both
are built together, so the commands and the runtime are one set of chunks.

- **It is written only when the key is there.** An app without it builds exactly
  what it always did.
- **The build checks the key and never rewrites it.** `sigil check` and
  `sigil build` warn when it names a file the build does not write -- the build's
  output directory, `dist` unless `sigil.json` or `--out` says otherwise, plus
  `extension.mjs` -- or is not a path at all.
- **A mountable app needs a `description` in `package.json`.** A host lists an
  extension in its help without importing it, so its line comes from the host's own
  declaration or from that field; `sigil check` and `sigil build` warn when it is
  missing or blank. `sigil new` writes the same text there as in the schema's `desc`.
- **ES modules only.** `sigil package` ignores the key: extensions stay outside
  packaged binaries.
- **An executable of your own cannot be mounted.** `--bin` bundles a file that
  calls `main()` itself, so there is no schema to export, and combining it with
  the key is refused. So is `--name extension`, which would write the executable
  over the extension.

`sigil new` writes the key into every app it scaffolds, so any sigil app is
mountable in-process by default, and deleting the key is the opt-out. An app with no
key can still be mounted, but as a Node program that is spawned: the child cannot
know the path it was mounted at, so its help says `Usage: my-ext` and not
`Usage: my-cli my-ext`. The scaffold's entry already exports the schema without
running it, so there is nothing else to change. Because the build writes
`extension.mjs` beside the executable, `sigil new extension` is refused: the
executable, named after the app, would be written over it.

## Packaging a binary

`sigil build` leaves you an app that still needs a runtime installed.
`sigil package` embeds one, so what you ship is a file somebody downloads and
runs.

Binaries go to `release/`, not `dist/` — a build and a package are different
artifacts, and sharing one directory meant each command deleted the other's
output.

```sh
sigil package --runtime bun                     # this machine
sigil package --runtime bun \
  --target darwin-arm64 --target linux-x64 \
  --target windows-x64                          # a release, from one machine
sigil package --runtime node                    # this machine, on Node
```

The version lists come from `nodejs.org/dist/index.json` and
`registry.npmjs.org/bun`, cached for a day under your XDG cache directory.
Nothing is fetched when you name a runtime that is already installed.

**You do not need the runtime installed.** `--runtime bun` on a machine with no
Bun fetches one; `--runtime node` on a Node too old to package itself fetches a
newer one. Either way it lands in your XDG cache and a second run reuses it.

A fetched runtime is checked before it is used: the archive must hash to the digest
its own origin publishes (`SHASUMS256.txt` for Node, npm's `dist.integrity` for Bun)
or nothing is extracted, and a cached runtime is re-hashed against a record written
when it was verified, and fetched again if it no longer matches. Limits: it cannot
catch a compromise of nodejs.org or the npm registry themselves, since they publish
both the file and its digest; the record is unsigned and sits in the cache, so an
entry rewritten together with its record passes. A Bun **cross-target** (`--target`
other than this machine) is checked the same way: sigil fetches that platform's
runtime from npm, verifies it, and hands it to `bun` to embed, so `bun` never
downloads one itself. The first build needs the network once per target and per Bun
version, and a cached runtime is re-checked on every use. A cache
entry from before this check has no record and is fetched once more.

**The runtime cache.** Fetched runtimes live in `sigil/runtimes/` under your XDG cache
directory (`~/.cache` on Linux, `~/Library/Caches` on macOS, `%LOCALAPPDATA%` on Windows):
`node/<version>`, `bun/<version>` and `bun-targets/<triple>/<version>`, 60 to 150
megabytes each. Each build that uses one notes it, and a runtime no build has used for
**30 days** is removed the next time `sigil package` downloads a runtime, whichever one: a download looks at `node/`, `bun/` and every
`bun-targets/<triple>`. So an app that moves from one Bun release to the next, from Node to Bun
or back, or stops building for a target, does not keep the older ones for good. It is
removed one entry at a time and never stops a build; the cost is a re-download if you ask for
that version again. Deleting the `sigil/runtimes` directory by hand is always safe, and costs
the same.

**Pinning a version.** `--runtime` takes a version too:

```sh
sigil package --runtime bun@1.3.14      # fetched if absent
sigil package --runtime node@26.12.1
```

Which also answers "I need Node 24": a Bun version implies a node-compat level,
measured on the binaries — **bun@1.2 is node 22.6, bun@1.3 is node 24.3, bun@1.4
is node 26.3** — and Bun needs no injection step. Node itself can only package
versions **25.5 and newer**: below that a `node` can write a SEA blob and has no
way to inject it, so `node@24` is refused with that reason rather than failing
later.

**You have to pick the runtime.** There is no default, because which one a
binary embeds decides what your app runs on, and that is not something to infer
from whatever happens to be installed where the build ran. Run `sigil package` at a terminal
without saying and it asks — one list of both runtimes with their versions,
flagging which are already here; in CI, or through a pipe, it stops and tells you
to choose. Say it once in `sigil.json` and every invocation and CI
step agrees:

```jsonc
{ "package": { "runtime": "bun" } }
```

|                  | `--runtime bun`                                | `--runtime node`                                     |
| ---------------- | ---------------------------------------------- | ---------------------------------------------------- |
| Your app runs on | Bun                                            | Node, which is what `engines` already says           |
| Startup          | ~16ms                                          | ~23ms                                                |
| Binary size      | 85–110 MB                                      | ~139 MB                                              |
| Cross-compiles   | Yes, five of six targets from any host         | No — each target builds on its own machine           |
| macOS signing    | Ad-hoc automatically; `--sign` for an identity | Ad-hoc automatically; `--sign` for an identity       |
| Needs            | nothing — fetched if absent                    | nothing — a host older than 25.5 fetches a newer one |

Startup is the number worth knowing and it is almost all runtime, not app: Node
takes ~19ms to start before your code runs and Bun takes ~4ms. Packaging never
costs startup either way — both binaries answer slightly faster than the
unpackaged app, because there are no module files to find.

Top-level `await` anywhere in your own modules rules out `--runtime node`: a
Node binary embeds one CommonJS script, and CommonJS cannot express a top-level
`await`. The build says so rather than producing something broken. Bun is
unaffected.

Targets are `<platform>-<arch>`: `darwin-arm64`, `darwin-x64`, `linux-arm64`,
`linux-x64`, `windows-x64`, `windows-arm64`. Bun has no runtime for
`windows-arm64`; Node builds only the machine it is running on. A single target
is named after your app, and several at once get the target in the file name, so
a release is `mycli-linux-x64` and `mycli-windows-x64.exe`.

An app that declares `external` packages **cannot** be packaged, and
`sigil package` refuses rather than producing a binary that would die on first
use. An external says that package must be installed where the app runs, and a
binary says nothing has to be, so such an app ships as `sigil build` output plus
its `node_modules`. This is why the `sigil` CLI itself cannot be packaged: it
declares two native bindings external.

A native addon does not need an external. The
[native addons guide](https://github.com/cb1kenobi/sigil/blob/main/packages/sigil/docs/native-addons.md)
says how each kind of package loads one, which command to use, and what every note and error
means; this is the short form. `sigil package` does not read
`build.addons`, which is for `sigil build`: it carries **every** `.node` file in
the packages the app depends on (`dependencies` and `optionalDependencies`,
never `devDependencies`) that fits the target's `os`, `cpu` and `libc`, and nothing
else. A `require()` of one in the binary is answered from the binary, whether the
path is a literal, napi-rs's platform switch, or computed at run time. Each is
written to your cache directory the first time the binary runs, checked against
its SHA-256 on every start, and loaded from there. Pin the package's version
exactly, because it is the addon installed on the machine that packages that
ships. A target whose platform package is not installed is refused, naming the
package and how to install it (pnpm's `supportedArchitectures`, npm's
`--os`, `--cpu` and `--libc`), and nothing is downloaded. On Linux that
includes the C library: a musl addon is not carried for a glibc binary and the
reverse, because it would fail the first time it loads. A binary is glibc for
every Linux target but the machine's own and musl on a musl machine such as
Alpine, where `--target` has no `-musl` spelling to ask for. A package that is
the only `optionalDependencies` entry of every package importing it (`fsevents`
under `chokidar`) is a warning, since it has no build for the target to install.
`node-gyp-build` and `bindings`, which look for their file on disk before they require it,
are replaced in the bundle by a module that answers from the binary, for each package that
imports one, by `node-gyp-build`'s own rules. What is **not** covered is a package that does
the same through `node-gyp-build-optional-packages`, `prebuild-install` or
`@mapbox/node-pre-gyp`: a binary has no directory to look in, so `sigil package` warns, and
the package's own fallback is what runs.
`examples/xxhash` is a complete one.

A dependency can say for itself that it cannot be inlined under one runtime, with
`"sigil": { "external": ["node"] }` in its own `package.json`. `@ttylabs/pty`
does: under Node it loads node-pty from where it is installed, and under Bun it
needs nothing. `sigil package --runtime node` refuses an app that inlines such a
package, before it compiles, and `--runtime bun` packages it as usual.

### Signing, and what is not done for you

On macOS a binary has to be signed to run **at all** — an unsigned one is killed
before it starts, not merely warned about — so `sigil package` ad-hoc signs
what it produces. That is enough for a binary you built to run on the machine
you built it on, and on your CI.

It is **not** enough for a binary somebody downloads. Getting past Gatekeeper
needs an Apple Developer ID and notarization: pass the identity with
`--sign "Developer ID Application: ..."` and run `notarytool` over the result
yourself. Windows is the same shape — Authenticode needs a certificate and
`signtool`, and there is no ad-hoc equivalent, so nothing is signed there by
default.

`sigil new` scaffolds `.github/workflows/release.yml`, which builds every target
on a version tag and attaches them to a GitHub release. It is one job because
Bun cross-compiles; the comment at the top says what to change for Node.
Its actions are pinned to commit SHAs and `.github/dependabot.yml` keeps them
current; the install skips lifecycle scripts, and the release token reaches only
the step that creates the release.

## The command reference, and the surface snapshot

```sh
sigil reference                                  # one document, to stdout
sigil reference --out docs/reference             # a page per command
sigil reference --json --out command-surface.json
sigil reference --check                          # exit non-zero if the pages moved
sigil reference --json --check                   # and the snapshot, which is a second run
sigil reference --json-schema                    # each command's input, as JSON Schema
sigil reference --skill                          # the app's own agent skill, in skills/<name>
```

`--skill` writes an agent skill for the app: a
`SKILL.md` an agent loads by its description -- the app's commands, what running
each one does (from `readOnly`, `destructive` and `idempotent`), how to read their
input with `<app> schema`, how to get JSON out, and what a failure's exit code and
`code` mean -- and beside it `reference.md`, which is the markdown reference above.
It goes in `skills/<name>` unless `--out` says otherwise, and `--check` compares it.
Commit it and ship it: if your `package.json` has a `files` list that leaves the
skill out, the command warns rather than editing the manifest. Leave it out of
your formatter, as you would the reference pages: a formatter that realigns its
tables makes `--check` report a skill nobody changed.

`--json-schema` is the third artifact, and it is for a machine that **calls** the
app rather than one that diffs it: every runnable command's input as a JSON
Schema object, keyed by the `argv` destination, which is the shape MCP and the
tool definitions of every agent framework take. It is one document, to stdout or
to the file `--out` names, and `--check` compares it like the snapshot; it has no
`sigil.json` key yet. What it says and what it deliberately leaves out is under
[`sigil/reference`](https://github.com/cb1kenobi/sigil/tree/main/packages/sigil#sigilreference).

Two artifacts over one payload. The **markdown** is for reading: usage,
arguments, options, aliases, examples and the subcommand list, with YAML front
matter a docs site can route on. It says everything `--help` says about a
declaration and in the same words -- a default, that an option may be repeated,
which command a bare invocation runs -- because the one artifact that is for
reading should not say less than the screen. A description is printed as the text
it is, so a `<platform>` or a `*.js` in one reaches the page as those words rather
than as a tag or as emphasis. The **JSON** is for diffing. A CLI's command
surface is its public API, and nothing in a build notices when it moves — so a
pull request that renames a flag breaks everybody's scripts and reads as a
one-line change. Commit the snapshot, put `sigil reference --json --check` in
CI, and that pull request fails instead.

What counts as a surface change, and what does not:

| In the snapshot                                                                 | Not in it                                      |
| ------------------------------------------------------------------------------- | ---------------------------------------------- |
| every argv path, and every token that reaches it — a command's name and aliases | `desc`, on a command, an option or an argument |
| each option's long and short spellings                                          | `examples`                                     |
| whether an option takes a value, is required, is repeatable, and its data type  | an option's help `group` and its value `hint`  |
| each option's `choices`, spelled the way argv has to type them                  | an option's `default`                          |
| the environment variables an option reads, in declaration order                 | the destination a value lands on in `argv`     |
| each positional's name, position, requiredness, variadicity, type and `choices` | the version, the date, and any path            |
| whether a command or an option is `hidden`                                      | whether an option has a `default` at all       |
| the environment variables an argument reads, in declaration order               |                                                |
| which command is the `default` one a bare invocation runs                       |                                                |
| whether a path has a handler at all, or is a namespace that only lists          |                                                |

Every list in it is sorted except the environment variables: a spelling reaches
an option and a choice is accepted whichever order the declaration wrote them
in, so those are sets and sorting them keeps the snapshot still when nothing
moved. `env` is an ordered list, because the first variable that is **set** is
the one that wins.

The line is **what argv accepts, not what the screen says**. A reworded
description must not fail a check, or nobody can leave the check on. A `default`
is out because it is what the app _does_ rather than what argv _accepts_, and
because a computed one has no stable serialization — a `default: () => …` would
either move the snapshot on every run or have to be called during a doc
generation. What that gives up is stated rather than implied: **nothing in the
snapshot records whether an option has a default**, so adding or removing one is
invisible to the check. `required` is a different question — it says whether the
option has to appear, and an optional option may have a default or not.

Two things _are_ in it that read as behaviour and are not. Which command is the
`default` one decides what a bare invocation does, so moving that mark changes
what `mycli` with no arguments means. And whether a path has a handler at all
separates a command from a namespace that only lists its children — a namespace
gaining a `run` is a path that did nothing and now does something.

`hidden` is in it, and that is the one worth knowing. A hidden command is not
listed and is still **reachable**, so hiding one breaks nobody's script today
and leaves a thing nothing documents. The snapshot records it so the diff shows
it; whether hiding is a breaking change is then a question a reviewer answers
rather than one this tool guesses. Which direction breaks is the same kind of
question: an alias **removed** breaks and one added does not, an option becoming
**required** breaks and becoming optional does not, a positional **losing** its
`...` breaks and gaining one does not. The check says the surface moved; the
diff says which way.

One invocation checks one destination, which is why a CI step is the pair rather
than one line: `--json` is what says which artifact is meant, so the markdown and
the snapshot are two runs exactly as refreshing them is. `package.json`'s own
script is that pair.

`sigil reference` **imports** your app, which is the one thing `sigil build`
refuses to do. It has to: an option and an argument live only inside the module
that declares them — nothing lifts them out of source — so a reference cannot be
a static read. That is also why this is not part of the build: a build must not
run the app, and an opt-in flag would not change what a build _is_. Nothing is
deleted either, ever. A page left over from a command you renamed is reported
and left for you to remove.

## Configuration

`sigil.json`, beside your `package.json`. Every field is optional, and a
command-line flag beats the file. Comments and trailing commas are allowed in
it -- the file is read as JSONC whatever it is called, so you never have to
rename it to annotate it. `sigil.jsonc` is read too, for a project that prefers
to say so in the name; both at once is an error.

```jsonc
{
  "compileCache": false,
  "components": "src/components",
  "locale": "de",
  "reference": {
    "out": "docs/reference",
    "snapshot": "command-surface.json",
  },
  "build": {
    "addons": ["@node-rs/xxhash"],
    "external": ["some-native-package"],
    "name": "mycli",
    "out": "dist",
    "safelist": ["text-red"],
    "shake": true,
    "sourcemap": true,
  },
  "package": {
    "out": "release",
    "runtime": "bun",
    "target": ["darwin-arm64", "linux-x64", "windows-x64"],
  },
  "updateCheck": {
    "type": "github",
    "repo": "acme/mycli",
  },
}
```

`external` names packages to import rather than inline. Nothing inlines a
`.node`, so a package carrying a **native binding** has to be imported, or its
JavaScript would be bundled and then look for a binary that is no longer beside
it. `sigil build` already does that for a package whose addon the bundle can see,
and says so in a note; list one here to say it up front, or for a package that
finds its addon by listing a directory, which `addons` cannot help (see the
[native addons guide](https://github.com/cb1kenobi/sigil/blob/main/packages/sigil/docs/native-addons.md)).
Anything listed has to be installed where the app runs, and the build says so
when it finishes. The build also warns when it inlines a package whose own
manifest says `"sigil": { "external": ["node"] }`, such as `@ttylabs/pty`, and
names the `--external` that fixes it.

`addons` names packages whose **native addons** the build carries. The
[native addons guide](https://github.com/cb1kenobi/sigil/blob/main/packages/sigil/docs/native-addons.md)
is the full account of it, and of `sigil package`; this is the reference. It is
the only way `sigil build` carries one: `sigil build` writes a directory of modules, and a package
that loads a `.node` file -- the napi-rs shape, as in `@node-rs/xxhash` -- is
left as an import, as if `--external` named it, unless it is listed here. A listed
package is inlined as any other is, and each `.node` file it reaches is copied to
`addons/` beside the entry, named by a hash of its bytes
(`addons/xxhash.darwin-arm64-<hash>.node`), and loaded from there by Node's own
`require()`: nothing is written to a cache and nothing is checked on the way,
because the file is the app's own, installed with the rest of the build. List the
package your app depends on (`@node-rs/xxhash`), not the platform package it picks
at run time. Nothing is guessed from your source, so a package you did not list is
never carried, and a package left as an import is named in a note when the build
ends -- with the line to add -- and has to be in `dependencies`, which the build
warns about when it is not.

A listed package carries more than the files its code reaches: the `.node` files of
its **installed dependency tree** are copied too, which is how a platform package
that a loader picks by a name built at run time -- a `<name>-darwin-arm64` beside
`<name>-linux-x64` and the rest, imported by nothing -- gets carried. The built app installs a hook on Node's module
loader (Bun's, under Bun) that answers a lookup that failed with the copy, so the
package finds its addon where nobody told it to look, and the app runs copied away
from every `node_modules`.

A package that finds its addon at run time and is **not** listed is inlined all the
same, and then looks for it from `dist/`, where under pnpm a package's own
dependencies are not. The build reads the manifests of the packages it inlined, and
for each name they declare in `dependencies` or `optionalDependencies` that the
bundle did not inline it installs the same hook: when that name fails to resolve,
it is looked for again from the installed directory of the package that declares it.
That needs the package installed where the app runs, which an app that lists it in
`dependencies` already has. It is not specific to addons, and an app whose inlined
packages declare nothing the bundle left out installs no hook and pays for none. It
cannot answer a lookup by file system -- `readdirSync()` of a directory beside the
file that moved -- since no loader sees one. Under Bun a lookup made with
`import()` is not answered either, since Bun gives a hook only what `require()`
and `createRequire()` ask; Node answers both. And the shared form of an extension
(`extension.shared.mjs`) imports its runtime from the host and gets no hook.

**What is carried is the addon of the machine that built it**: its operating
system, its architecture and, on Linux, its C library. A build that carries an
addon runs there and nowhere else, and says so. A build that has to run on several
platforms leaves the package out of `addons`, so that it is imported and the
package manager installs the addon for each machine, or is packaged with
`sigil package`. `sigil package` carries every addon it reaches, for the one
target it builds, whatever this list says, so an app can list its addons for
`sigil build` and package it too.

`name` is only needed when your `package.json` publishes more than one `bin`;
otherwise the executable is named after the one it publishes.

`package.runtime` is the one field with no default — at a terminal
`sigil package` asks, and otherwise it stops and tells you to choose.
`package.out` defaults to `release` and deliberately does **not** follow
`build.out`: a binary and a bundle are different artifacts, and putting them in
one directory meant each command deleted the other's output.
`package.target` defaults to the machine the build runs on.

`compileCache` turns on Node's on-disk compile cache for the **built** app, and is off by default
(SIG-1347). Node keeps the compiled form of each module it loads and reuses it on the next
start, which measured about 1 ms off `--version` and about 3 ms off a root `--help` of a sixty-command
app. It has to be the build's doing and not a setting `main()` reads: the cache holds only the
modules compiled **after** `module.enableCompileCache()` is called, and by the time `main()` runs the
bundle has been compiled. So with it on, `<name>.mjs` is a three-statement launcher that makes
the call and then imports the bundle, which is written beside it as `<name>.app.mjs` (and
`<name>.app.mjs.map`); the manifest's `bin` still names the launcher. Off, the build's output is the
bytes it always was.

The call names no directory, so the cache is Node's own: a per-user directory under the system's
temporary one, and `NODE_COMPILE_CACHE` and `NODE_DISABLE_COMPILE_CACHE` keep working. Nothing is
removed from it -- Node never prunes the cache, and a temporary directory is at least one an
operating system sweeps. The first run after a build writes it and costs a few milliseconds more.
A cache that cannot be written leaves an app that starts as it did. `sigil package` ignores the
setting, as does a build with `--bin`, whose own entry stays the executable: a compiled binary has its own runtime, and a Node single executable embeds one script
and cannot import a second.

`locale` is the locale your app falls back on, written into the schema the build
generates. It sits at the **bottom** of the locale chain — `SIGIL_LOCALE`,
`LC_ALL`, `LC_MESSAGES` and `LANG` all beat it — so it says what the app ships in
rather than overriding the user. It is here rather than under `build` because it
is a fact about the app rather than a bundler knob, and the build is simply the
only thing that can carry it: the runtime does not read a config file at
startup. It reaches the **built** app only, so an app whose unbundled runs
should match writes `defaultLocale` in its schema too.

`reference` says **where** the command reference goes, not whether to write one:
`sigil reference` with nowhere to put anything prints one document to stdout, so
naming a destination here is how you say it once instead of in every invocation
and every CI step. Both are relative to the app — a reference is a committed
artifact, so an absolute path would be one machine's answer written into a file
every machine reads.

`updateCheck` says where `@ttylabs/sigil/updates` looks, baked into what the
build emits. An app that still needs a runtime installed asks npm about its own
package without being told to; a **binary** has no such default, because npm is
the right answer for something somebody installed and a guess for something
somebody downloaded. So `sigil package` refuses to build a binary out of an app
that imports the update check and has not said what it should look at.

`updateCheck` here says where to look. Whether to look at all is
`updateCheck: true` on the app's schema, and a binary needs both: this tells it
where, that switches it on. `sigil package` refuses an app that switches the
check on, in its schema or by importing the module, and has declared nothing
here — unless the schema's `updateCheck` names a checker of its own, either as
`{ checker }` or bare (`updateCheck: githubChecker({ repo })`), which beats this.
The build reads that from the schema's source, so it has to be written there: a
checker built elsewhere and passed in by name is not seen.

`type` is required and is one of `npm` (with `package`, `distTag`, `registry`),
`github` (with `repo`, as `owner/name` in the characters GitHub allows, and an optional tag `prefix`, which defaults to `v` and is
stripped), `custom` (with a `url` and the `path` of keys the version sits under
in the JSON it returns, and an optional non-empty `prefix` to strip off that
version, as `v` is off `v1.2.3`), or `none`. A `custom` `url` is an absolute `https://`
URL with a host and no credentials or fragment, and may carry a query; a
`registry` is the same without the query. Each is refused by `check`, `build`
and `package`, naming the key. `none` is a declaration rather than an
absence: it is how an app says it checks nothing, and also how one that passes
its own `checker` to `check()` says it has handled it, since a checker passed in
code beats whatever is declared here. There is no `headers` key: a header value
is often a credential and this file is committed, so an endpoint that needs one
is `customChecker({ headers })` in the app's own source, passed as `checker`.

`shake` decides whether the utility stylesheet is cut down to the classes your
source can actually name. It is on by default, it only affects an app that
calls `utilitySheet()`, and the build says what it came to — `25 of 383 utility
rules`. The analysis reads every string literal and template quasi in your own
source, so `class="p-2"` and ``class={`text-${colour}`}`` are both seen: the
first names one class, the second keeps every `text-*` rule. What it cannot see
is a class assembled out of values that are never literals in your source — one
read from a config file, or joined out of an array that came from elsewhere —
and `safelist` is how to keep those — if it dropped _everything_, the build
says so rather than leaving you to notice. `--no-shake` turns it off for one
build.

The shake is also what ships a utility _variant_. A class like
`focus:border-green` or `md:flex-row` is generated for the build when your
source names it, and counted after the base rules — `25 of 383 utility rules,
plus 2 variant rules` — so a variant costs one rule and not the thousands the
whole set would. Two limits come with that. An app run from source, or built with
`--no-shake`, has the base set only, so a variant matches nothing there. And a
variant and its utility in two separate literals joined where the shake cannot
see it (`['md', 'flex-row'].join(':')`) leave no evidence for `md:flex-row`, so
name it in `safelist`.

**What the shake reads, and what it leaves to `safelist`.** A string your source
builds is read where it is written out. Besides a literal and a template, the
shake reads a `+` chain, a `+=`, a `?:` with a literal in a branch
(`(dark ? 'text-' : 'bg-') + colour` keeps every `text-*` and `bg-*` rule,
`'p-' + (wide ? '2' : '4') + x` keeps `p-2*` and `p-4*` rather than every `p-*`,
and `(dark ? 'text-' : theme) + colour` keeps `text-*` as well as whatever
`theme` is, which is not known),
a `||` or `??` whose left side is a literal (`('text-' || x) + colour`), and one
whose right side is (`(x || 'text-') + colour` keeps `text-*` as well as whatever
`x` is, which is not known).
It does **not** read, and these need `safelist` or `--no-shake`:

- a `?:` with no literal in any branch: `(dark ? prefix : theme) + colour`
- `&&`: `(dark && 'text-') + colour`
- `.concat()`: `'text-'.concat(colour)`
- `.join()`: `['text', colour].join('-')`
- a call to your own helper: `cx('text-', colour)`
- a class held in a variable and joined later, or read from JSON, a file or the
  environment

A file whose brackets nest more than 512 deep is not parsed at all, because the
parser cannot be trusted with it. It is read as though every word in it could be
a class, which keeps more rules than it names, and both `sigil build` and
`sigil package` say so: one note per file, with what that file keeps by itself.
Flatten the file or move its data out of the source tree; `--no-shake` keeps
every rule.

## Building this package

```sh
pnpm build        # node src/sigil.ts build
```

The toolchain is built by the toolchain — that is what
[SIG-78](https://linear.app/cb1kenobi/issue/SIG-78) is for, and it is the
acceptance test for the whole project. A framework whose own toolchain is not
written in it has not been tested by anyone who had to live with it.

Stage 0 is `node src/sigil.ts`, which runs from source with no build step.
That is deliberate: it is what keeps a broken build able to build its own fix,
and it is the loop to use while working on the toolchain.

`sigil build` reads an app rather than running it — the entry is parsed, never
imported, so an app that opens a connection at module scope does not do it
during a build.

It also says what went **into** the bundle. The zero-dependency promise is
about what sigil adds; everything your app imports is inlined, so the build
lists each package and what its code came to. Those bytes are measured before
minification, which is the only per-package figure a bundler has, so they do
not add up to the chunk sizes above them — they are there to answer "is
something enormous in here, and what".
