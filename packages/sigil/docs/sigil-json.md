# `sigil.json`: the toolchain's settings

`sigil.json` is where an app tells the sigil toolchain how it is built, packaged and documented, so that every `sigil build` and every CI step agrees without repeating a flag. Every key is optional, and a flag on the command line beats the file. This page is the reference for all of them: what each one does, its type and default, and which command reads it.

The page is held to the code that reads the file. `packages/cli/test/sigil-json-guide.test.ts` fails when a key the reader accepts has no section here, when a section names a key it does not accept, when a type here is not the one the reader declares, or when a `jsonc` example here is a file the reader refuses.

## The file

`sigil.json` sits beside your `package.json`, and `sigil new` writes one. `sigil.jsonc` is read too, for a project that prefers to say so in the name. Having both is an error that names them, because with both there, one would be picked by an order nobody wrote down and the other would do nothing.

Either name is read as JSONC, so comments and trailing commas are fine in `sigil.json` and nothing has to be renamed to annotate it.

```jsonc
{
  // where `sigil add` puts a component
  "components": "src/components",
  "locale": "de",
  "build": {
    "external": ["some-native-package"],
    "sourcemap": false,
  },
  "package": {
    "runtime": "bun",
    "target": ["darwin-arm64", "linux-x64", "windows-x64"],
  },
  "updateCheck": {
    "type": "github",
    "repo": "acme/mycli",
  },
}
```

A few rules hold for every key:

- **Keys are grouped.** `build`, `package`, `reference` and `updateCheck` are sections, each an object holding the keys listed under it below. `compileCache`, `components`, `crashes`, `features` and `locale` are top level, because each is a fact about the app rather than a bundler setting.
- **A key the toolchain does not know is ignored, not reported.** That holds at the top level and inside a section, so a misspelled key silently does nothing. Check the spelling against this page.
- **Values are checked when they are read.** A string where a boolean was declared is coerced the way an option's value is, so `"sourcemap": "off"` is `false` and `"sourcemap": "nope"` is an error naming the setting. A list is an array of non-empty strings. A name or a path may not be `""`, except `updateCheck.prefix`, where an empty string is an answer.
- **A flag beats the file, and the file beats the default.** See [Flags and the file](#flags-and-the-file) for the places where that is subtler than it sounds.
- **Every command reads the file through one reader**, so `sigil check` refuses a file that `sigil build` or `sigil package` would refuse for its shape or its values, naming the file and the key, before anything is built. What only a command can know stays with it: `sigil package` refuses an app that declares `build.external`, which `sigil check` does not.
- **It is read, never run.** The file is data. Nothing in it is computed, so an app that needs a value worked out passes it on the command line.

## The top-level keys

### `compileCache`

Type: `boolean`. Default: off. Read by: `sigil build`.

Turns on Node's on-disk compile cache for the **built** app, so that the second and later starts load the compiled form of each module instead of compiling it again. On the startup suite's built app, with a warm cache, that measured about 1 ms off `mycli --version` and about 3 ms off `mycli --help` of a sixty-command app. It is off by default because the first run after a build writes the cache and costs a few milliseconds more, and because it keeps files outside the app.

It is a setting of the build and not something `main()` reads, because the cache holds only the modules compiled **after** `module.enableCompileCache()` is called, and by the time `main()` runs the app's bundle has been compiled. So with it on, `sigil build` writes the executable as a small launcher that makes the call and then imports the bundle, and the bundle is written beside it as `<name>.app.mjs` (and `<name>.app.mjs.map`). The manifest's `bin` still names the launcher, `<name>.mjs`. With it off, the build's output is the bytes it always was.

The cache is where Node puts it by default: `node-compile-cache` under the system's temporary directory, with a subdirectory for each Node version and user. Node runs what it finds there and checks no owner, so everywhere but Windows the launcher uses the directory only if it is a real directory (not a link) that you own and nobody else can write, under a temporary directory that is yours or root's and that others can write only if it is sticky, as `/tmp` is. It creates the directory for you alone if it is absent. Where a check fails the app starts without a cache and says nothing: the second user of a shared `/tmp` gets none, and so does a user whose directory is group-writable, which is what npm, pnpm or any other call of Node's makes it under a umask of 002, the default on several Linux systems. On Windows the temporary directory is the user's own and Node decides. A directory named by `NODE_COMPILE_CACHE` is used as it is. Two environment variables keep working and belong to the person running the app:

- `NODE_COMPILE_CACHE=<directory>` puts the cache somewhere else.
- `NODE_DISABLE_COMPILE_CACHE=1` turns it off, whatever the build wrote.

Nothing is removed from the cache, because Node never prunes it and the temporary directory is at least one an operating system sweeps. A cache that cannot be written leaves an app that starts exactly as it did without one.

Where it does not apply: `sigil package` ignores it, since a compiled binary has its own runtime and a Node single executable embeds one script and cannot import a second. A build with `--bin`, which bundles an executable of your own, ignores it too, because an entry that another module imports is not the entry any more, and one that checks `import.meta.main` would run nothing. Neither refuses, because `sigil.json` is one file for both commands: each prints one warning naming the key and the reason, which counts in the summary and is in the `diagnostics` of `--json`. `sigil package` reads the key only to say that. `sigil check` cannot know which command comes next, so it says the `sigil package` warning only when the file shows the app is packaged: `"compileCache": true` beside a `package` section that names a `runtime`, a `target` or an `out`. It never says the `--bin` one, because `--bin` is a flag and is not in the file.

What your own code sees with the launcher on, measured on Node 26.15.1 with the same app built both ways:

|                                                                                                     | launcher off                           | launcher on                                             |
| --------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------- |
| `process.argv[1]`                                                                                   | the executable, as it was run          | the executable, as it was run (the launcher), unchanged |
| `import.meta.main`, in code the bundle puts in its entry module                                     | `true`                                 | `false`                                                 |
| `import.meta.filename` and `import.meta.url`, in the same code                                      | `<name>.mjs`                           | `<name>.app.mjs`                                        |
| `import.meta.main`, `import.meta.filename` and `import.meta.url`, in a lazily loaded command module | `false`, and its own file in `chunks/` | the same, since a chunk was never the entry             |

So `process.argv[1]` still names the file the user ran, through a symlink too, and is the one to read when your code needs to know how it was started. Code that compares `import.meta.url` or `import.meta.filename` with `process.argv[1]`, or guards on `import.meta.main`, in a module the bundle puts in its entry, behaves differently with the launcher on. The build does not rewrite those, and the app's schema and commands do not need them: `main()` reads neither.

### `components`

Type: `string`. Default: `src/components` when the app has a `src/` directory, otherwise `components`. Read by: `sigil add`.

Where `sigil add` copies an ejected component, relative to the app and inside it. An absolute path is an error, since the file is committed and every machine reads it. A path that leaves the app, such as `../shared`, is an error too, because the value comes with a cloned repository and `sigil add --yes` writes there unasked; `src/../ui` is inside and is allowed. `sigil add` and `sigil check` also follow links, so a directory in the app that links out of it is refused. Only the directory itself is followed: a link below it, or a file in it that is a link, is written through, a dangling one without `--force`. To write outside the app, such as into a sibling package of a workspace, pass `--dir`. `sigil add` prints which directory it chose and whether `sigil.json` said so. `--dir` beats it for one run: a relative one is taken from the app's root, and an absolute one as given.

### `crashes`

Type: `"message"` or `"stack"`. Default: `"message"`, in the built app. Read by: `sigil build` and `sigil package`.

What a crash prints in the built app. A crash is an error the program did not mean to report: anything that is not a `CLIError`, a usage error or a system error, such as a `TypeError` out of a command's `run()`. A run from source prints the error with its stack, styled. A built app prints one generic line and no stack, which is the answer for nearly everyone, and `sigil build` bakes `"message"` in. This key is the override: `"stack"` gives a built app the stack a source run prints, for a tool whose users are developers.

It is baked into the generated entry and not read at run time. A `crashes` that the app's own schema declares in `settings` wins over it. An app that bundles an entry of its own, with `--bin`, is not generated for, so says it in its schema.

### `features`

Type: `object` of booleans. Default: none. Read by: `sigil build`, `sigil package` and `sigil check`.

Features the build **settles**: `"newDeploy": false` turns the feature off for every run of what this build makes, and `true` turns it on. A feature is the `features` block of your schema and a `feature: 'name'` on a command, an option or an argument; see [Feature flags](features.md). Left to the runtime, a feature is decided by the list variable, the config and your own function, and the person running the app can switch it on. A settled one cannot be switched: it is fixed for the life of that build, which is a different promise from a runtime gate and not a faster version of one.

```jsonc
{
  "features": {
    // off in every run of this build, whatever the environment or the config says
    "legacyAuth": false,
    // on, and an ordinary command: the gate is gone
    "newDeploy": true,
  },
}
```

A name the file lists is settled, and a name it leaves out stays a runtime feature. The value of each is `true` or `false` and nothing else: a string is refused here where other keys coerce one, because this is the setting a build cannot take back. It is data and never computed, which is what settling at build time means, so a feature decided by a function or a remote call is a runtime feature. A name has to be an identifier. `--features newDeploy,-legacyAuth` settles for one build, in the syntax of the list variable, and is merged over this key name by name, the flag winning.

What a settled feature does in the build:

- **Settled off:** a command it gates, by `feature` on its placeholder or in its directory's `commands.json`, is left out of the built app with its subcommands, so no `import()` is written for it and the module behind a routed one is not in the bundle. A command, an argument or an option the app declares with `feature` is rewritten where it is written: a command or an argument is deleted, an inline `run` included, and an option is kept only as a spelling that is refused, so typing it is still an unknown option rather than a value passed through. The feature's entry in `features` is deleted, and a read of it -- `getFeature('x')`, `useFeature('x').get()` -- is a constant, so a branch it guards is dead code the bundler removes. A `useFeature('x')` kept as a signal, rather than `.get()`ted where it is called, is a constant signal: it still answers `false`, and the bundler cannot drop what it guards.
- **Settled on:** the gate is dropped, and the command is an ordinary one. A read of it is the constant `true`.
- **In the built runtime**, `getFeature()` answers the settled value whatever the list variable, the config and `decideFeatures` say, those are not asked, and `setFeature()` refuses the name with `SIGIL_FEATURE_SETTLED`. A feature nobody settled keeps the runtime's rules, and an app run from source is never settled. A name settled **off** is not in the built app at all, so `getFeature()` of it reads `false` as any undeclared name does and `setFeature()` of it throws `SIGIL_FEATURE_UNKNOWN`.

#### What the promise is

A feature settled off leaves **no recognisable reference to it** in what `sigil build` and `sigil package` write -- not the name, not the declaration it gated, not the module behind a command it gated, and, where the code that needs it is behind a read of the feature, not that code -- in the bundle, the source maps (which are written without `sourcesContent` whenever anything is settled off) or the binary. It holds for the modules of your own app: code in `node_modules` and a bundled extension is not rewritten.

To make that true the build reads your code, and where it cannot read what a settled-off feature touches it **fails the build** and names the file, the line and the column, rather than leaving the name behind. It fails on: a `feature` that is not a string written out (a variable, a call, a getter), or one a later spread may replace; a `features` block that is not an object literal, that has a spread or a computed name the build cannot read, or that the schema writes more than once; a gated declaration the build cannot delete (it is held in a variable, passed to a function, an entry of a map that is not written as `commands: { ... }` or `options: { ... }`, or is a command module's own `export default` -- put the gate on the placeholder or in `commands.json` instead); `getFeature`, `useFeature` or `setFeature` used as a value or re-exported, or the whole package re-exported with `export *`; a `feature` written twice in one declaration; an `add()` or `push()` on a registry not named `commands`, `args` or `options` (`opts.add()` -- call it on the registry by that name); a declaration the build would have to take out of several arguments of one `add()` or `push()`, or out of one whose result is used (`.then()`, a `const`) rather than standing as a statement, awaited or not, or as the body of a `.forEach()` callback; more than one schema that declares `features`; the `@ttylabs/sigil` namespace used as a value or read through a computed key; `require()` or `import()` of `@ttylabs/sigil` in a module that reads a feature; and a call named like one of them that is not the one imported from `@ttylabs/sigil` and is given a feature that is settled off.

Import what a feature gates **inside** the branch that reads it:

```ts
if (getFeature('legacyAuth')) {
  const { legacyAuth } = await import('./legacy-auth.js');
  await legacyAuth();
}
```

Settled off, the condition is the constant `false`, the `import()` is in a branch that never runs, and the bundler does not write the module.

#### What the promise does not cover

Each of these is a limit of reading code without running it, and none of them is an error:

- An option a settled-off feature gates keeps its spellings -- its `format`, `name`, `alias` and `negate`, and any spread it carries -- so the build can still refuse them. An option spelled like the feature that gates it ships that spelling, so do not name an option after a feature whose name must not ship.
- A wrapper: `const isOn = (name) => getFeature(name)` is a read of a variable, and the runtime answers it, `false` for a name settled off. So is `getFeature(variable)` anywhere.
- Data and strings: the name written in a JSON file, a config file, a message or any string is yours, and stays.
- A gated implementation imported **statically** from a module that is not gated. The bundler keeps what is statically reachable, whatever branch uses it; use the `import()` form above.
- What an inline `run` leaves behind when it is deleted: the helpers only it called stay if anything else reaches them.
- The body of `decideFeatures`, and anything in `node_modules` or a bundled extension.
- A `feature` carried into a declaration by a spread from another module, in a module that never writes the word `feature` itself.
- A declaration in a module the build does not rewrite, such as a dependency's, that is gated by the feature: its name stays in that module, and the gate is closed when the app runs.
- An object of your own that is not a declaration but has a `feature` key naming a settled feature: it is read as one.

An app that is built to be mounted as an extension is the exception to all of it: a host applies no feature gate inside a mounted extension, and the shared form leaves the runtime to the host, so nothing the build baked into it can answer there. Settling edits that app's command tree and nothing else, so do not rely on it for an extension.

A name that is not in the schema's `features` is an error from `sigil build`, `sigil package` and `sigil check`, because a typo would otherwise ship the feature you meant to remove. So is a `features` block the build cannot read as an object literal, while there is a name to check against it. `sigil package` settles exactly as `sigil build` does, since it bundles the app itself, so a binary made from this file does not carry a command a settled-off feature gates, whichever runtime it embeds, and the same `--features` flag works there.

### `locale`

Type: `string`. Default: left out. Read by: `sigil build` and `sigil package`.

The locale the built app falls back on, written into the schema the build generates as `defaultLocale`. It is the **bottom** of the locale chain: the `locale` the app passes to `main()`, `SIGIL_LOCALE`, `LC_ALL`, `LC_MESSAGES` and `LANG` all beat it, and it beats English. So it says what the app ships in, and does not override the person running it.

It reaches the **built** app only, because the runtime does not read a config file at startup. An app whose unbundled runs should match writes `defaultLocale` in its schema too, and a `defaultLocale` the schema states wins over this key in the built app as well: the build fills in only what the schema left out. The value is not checked as a locale tag, since the runtime normalizes it and a tag no catalog is keyed by reads as English.

## `build`

What `sigil build` bundles and writes. `sigil package` reads the keys marked below, because a binary is the bundle plus a step.

### `build.addons`

Type: `string[]`. Default: none. Read by: `sigil build`.

Packages whose **native addons** the build carries. A package that loads a `.node` file is left as an import unless it is listed here, and a listed package is inlined like any other, with each `.node` file it reaches copied to `addons/` beside the entry and loaded from there. The names are the packages the app depends on (`@node-rs/xxhash`), not the platform package one of them picks at run time.

The addon carried is the one for the machine that built it, so what is written runs on that operating system, architecture and C library only. The [native addons guide](native-addons.md#carry-the-addon-with-buildaddons) is the full account. `sigil package` carries every addon it reaches for each target whatever this list says, so an app can list its addons for `sigil build` and package it too.

A name that is also in `build.external` is an error, from `sigil check` too: a package is carried or left as an import, not both.

### `build.external`

Type: `string[]`. Default: none. Read by: `sigil build` and `sigil package`.

Packages to import rather than inline. Nothing inlines a `.node` file, so a package carrying a **native binding** has to be imported, or its JavaScript would be bundled and then look for a binary that is no longer beside it. `sigil build` already does that for a package whose addon the bundle can see, and says so in a note. List one here to say it up front, or for a package that finds its addon by listing a directory, which `build.addons` cannot help. Anything listed has to be installed where the app runs, and the build says so when it finishes.

`--external` on the command line replaces the list rather than adding to it. `sigil package` refuses an app that declares any external package, because a binary has nothing installed beside it to import from.

### `build.name`

Type: `string`. Default: the `bin` the manifest publishes when it publishes exactly one, otherwise the package name without its scope (`cli` when the manifest has no name). Read by: `sigil build` and `sigil package`.

What the built executable is called. It is only needed when `package.json` publishes more than one `bin`, which the build cannot choose between. `--name` beats it.

### `build.out`

Type: `string`. Default: `dist`. Read by: `sigil build`, `sigil package` and `sigil check`.

Where the bundle goes, relative to the app. `sigil build` empties it before writing, so `sigil check` asks whether the directory is one a build may empty, and refuses one that it must not. A directory named here must be inside the app to be emptied, judged by where it really is, so `"../dist"`, an absolute path elsewhere, or a path through a link that leads out of the app is refused. A `dist` that is itself a link is fine, since only the link is removed. To build outside the app, pass `--out`, which may name any directory that does not hold the app or its source. `sigil package` does not write there, since its binaries go to `package.out`, though it reads this key to keep the style shake from reading an earlier build's output as source.

### `build.safelist`

Type: `string[]`. Default: none. Read by: `sigil build` and `sigil package`.

Utility classes to keep whatever the source says. The shake reads your source for the classes it names, and a class assembled out of values that never appear as literals is invisible to it and its rule is dropped. This is how to keep one anyway. See [What the shake reads](#what-the-shake-reads) for which spellings are seen.

### `build.shake`

Type: `boolean`. Default: on. Read by: `sigil build` and `sigil package`.

Whether the utility stylesheet is cut down to the classes your source can name. It only affects an app that calls `utilitySheet()`, and the build says what it came to, such as `25 of 383 utility rules`. Off keeps every rule, and also drops the utility _variants_ (`focus:border-green`, `md:flex-row`), which are generated only for classes the shake finds. `--no-shake` turns it off for one build.

### `build.sourcemap`

Type: `boolean`. Default: on. Read by: `sigil build`.

Whether the build writes `.map` files beside the bundle, which are several times the size of the code. `sigil package` never writes them. `--no-sourcemap` turns them off for one build.

## `package`

What `sigil package` embeds, and what it builds for. It is a section of its own because its one key with no default, the runtime, is a statement about what the app ships on rather than how it is bundled.

### `package.aot`

Type: `boolean`. Default: off. Read by: `sigil package` and `sigil check`.

**Experimental.** Compile the app to machine code ahead of time, with Bun's `bun compile` (`bun build --compile --aot`), instead of embedding it for the JIT. Measured on one four-command app, the binary is about half the size and starts in about half the time (67 MB and 8 ms, against 139 MB and 20 ms on the JIT) and is still signed on macOS, which `--sign` still applies to. `--aot` turns it on for one run, and only this key can say it is off.

It is refused, and says why, where it cannot work: with `--runtime node`, with a Bun older than 1.5.0 (an older one accepts `--aot`, ignores it and writes an ordinary JIT binary), and for **any** target that is not the machine doing the build, which is refused for the whole set before anything is built because `bun compile` cannot cross-compile. A release for several platforms builds each on its own machine, or leaves this off. Bun's flag for loading code from disk at run time is always passed, so an extension can still be mounted, which costs under 2% of the size; native addons load as they do on the JIT. A canary of Bun is taken only when it is newer than 1.5.0.

### `package.out`

Type: `string`. Default: `release`. Read by: `sigil package`.

Where the binaries go, relative to the app. It deliberately does **not** fall back to `build.out`: a binary and a bundle are different artifacts, and putting them in one directory meant each command deleted the other's output. Like `build.out`, it must be inside the app to be emptied, and `--out`, which beats it, may name a directory elsewhere.

### `package.runtime`

Type: `string`. Default: none. Read by: `sigil package` and `sigil check`.

Which runtime the binary embeds: `bun` or `node`, either with an optional version (`bun@1.3.14`, `node@26.12.1`). This is the one key with no default, because which runtime an app ships on is a fact about the app. Left out, `sigil package` asks at a terminal, and everywhere else, including whenever `--json` or `--format` is given, it stops and tells you to choose. When the file chose, `sigil package` says so, so a run that did not prompt is explained. `--runtime` beats it.

### `package.target`

Type: `string[]`. Default: the machine the build runs on. Read by: `sigil package` and `sigil check`.

The `<platform>-<arch>` targets to build for, such as `darwin-arm64`, `linux-x64` and `windows-x64`. A target that is not one is refused with the list of every target. Only Bun can build for more than one, because a Node single executable is made by injecting a blob into the host's own `node`. `--target` beats it, and is repeatable.

## `reference`

Where `sigil reference` writes. The section says **where**, not whether: with nowhere to put anything, `sigil reference` prints one document to stdout. Naming a destination here says it once instead of in every invocation and every CI step. It is a section of the file, and not part of `build`, because `sigil build` does not write a reference: an option lives only inside the module that declares it, so a reference means importing the app, which the build refuses to do.

Both keys are relative to the app. A reference is a committed artifact, so an absolute path would be one machine's answer written into a file every machine reads. An absolute `--out` on the command line is taken as given.

### `reference.out`

Type: `string`. Default: none. Read by: `sigil reference`.

The directory the markdown pages go to. Used when no `--out` is given and the format is markdown.

### `reference.snapshot`

Type: `string`. Default: none. Read by: `sigil reference`.

The file the JSON snapshot of the command surface goes to. Used when no `--out` is given and the format is `--json`.

## `updateCheck`

Where `@ttylabs/sigil/updates` looks, baked into what `sigil build` and `sigil package` emit. The runtime cannot read this file, so the build carries it.

Left out, an app that still needs a runtime installed asks npm about its own package, and a single-file executable checks nothing. That asymmetry is the point: npm is the right answer for something somebody installed and a guess for a binary somebody downloaded. So `sigil package` refuses to build a binary from an app that switches the check on, in its schema or by importing the module, and has declared nothing here, unless the schema's `updateCheck` names a checker of its own, which beats this. The build reads that from the schema's source, so it has to be written there: a checker built elsewhere and passed in by name is not seen.

This section says where to look. Whether to look at all is `updateCheck: true` on the app's schema, and a binary needs both.

Each kind of check takes its own keys, and a key under the wrong kind is refused by name. A `repo` under `"type": "npm"` is almost always a kind that changed and a field left behind, and baking it would be a check that looks at something the author stopped meaning.

| `type`   | Keys it takes                    |
| -------- | -------------------------------- |
| `npm`    | `package`, `distTag`, `registry` |
| `github` | `repo`, `prefix`                 |
| `custom` | `url`, `path`, `prefix`          |
| `none`   | none                             |

### `updateCheck.type`

Type: `"custom"`, `"github"`, `"none"` or `"npm"`. Default: none, and it is required whenever the section holds any of its keys. Read by: `sigil build`, `sigil package` and `sigil check`.

Which kind of check this is. There is no default between the four, and a section with keys and no kind is refused rather than quietly becoming the npm check, which is what an app gets for declaring nothing at all. `none` is a declaration rather than an absence: it is how an app says it checks nothing, or that it passes a `checker` to `check()` in its own source, which beats whatever is baked in.

### `updateCheck.package`

Type: `string`. Default: the app's manifest name. Read by: `sigil build`, `sigil package` and `sigil check`. Kind: `npm`.

The package to ask the registry about. An npm check with no name here and no name in the manifest is an error.

### `updateCheck.distTag`

Type: `string`. Default: `latest`. Read by: `sigil build`, `sigil package` and `sigil check`. Kind: `npm`.

The dist tag whose version is the newest.

### `updateCheck.registry`

Type: `string`. Default: npm's. Read by: `sigil build`, `sigil package` and `sigil check`. Kind: `npm`.

The registry to ask: an absolute `https://` URL with a host, and no credentials, query or fragment.

### `updateCheck.repo`

Type: `string`. Default: none, and required for a `github` check. Read by: `sigil build`, `sigil package` and `sigil check`. Kind: `github`.

The repository as `owner/name`, in the characters GitHub allows. A release's tag is read as the version.

### `updateCheck.url`

Type: `string`. Default: none, and required for a `custom` check. Read by: `sigil build`, `sigil package` and `sigil check`. Kind: `custom`.

The `https://` URL to GET, with a host and no credentials or fragment. It may carry a query. There is no `headers` key: a header value is often a credential and this file is committed, so an endpoint that needs one is `customChecker({ headers })` in the app's own source, passed as `checker`.

### `updateCheck.path`

Type: `string[]`. Default: none, and required for a `custom` check. Read by: `sigil build`, `sigil package` and `sigil check`. Kind: `custom`.

Where the version sits in the JSON the endpoint returns, as a list of keys.

### `updateCheck.prefix`

Type: `string`. Default: `v` for a `github` check, and nothing stripped for a `custom` one. Read by: `sigil build`, `sigil package` and `sigil check`. Kind: `github` or `custom`.

A prefix to strip off the tag or version, as `v` is off `v1.2.3`. For `github`, `""` is how a check says the tag is already the version. A `custom` check refuses an empty one.

## Flags and the file

A flag says what one invocation wants and the file says what the app is always built with, so the flag wins. Two details are worth knowing, because both come from a flag having a default.

| Flag                           | Beats                                 | How                                                                                                                                                                                                   |
| ------------------------------ | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--out` (`build`)              | `build.out`                           | Only when it is not `dist`: the flag's own default is `dist`, so `--out dist` cannot beat a different file.                                                                                           |
| `--out` (`package`)            | `package.out`                         | The same, with `release`.                                                                                                                                                                             |
| `--features`                   | `features`                            | Name by name: the flag settles the names it lists and the file keeps the rest. Several flags are one list.                                                                                            |
| `--name`                       | `build.name`                          | Always.                                                                                                                                                                                               |
| `--external`                   | `build.external`                      | It replaces the list; it does not add to it.                                                                                                                                                          |
| `--no-shake`, `--no-sourcemap` | `build.shake`, `build.sourcemap`      | In the off direction only. A flag that is declared always has a value, so asking for either one on explicitly is indistinguishable from the default and cannot turn back on what the file turned off. |
| `--aot` (`package`)            | `package.aot`                         | In the on direction only: a flag that is declared always has a value, so only the file can say it is off.                                                                                             |
| `--runtime`, `--target`        | `package.runtime`, `package.target`   | Always.                                                                                                                                                                                               |
| `--out` (`reference`)          | `reference.out`, `reference.snapshot` | Always. An absolute one is taken as given.                                                                                                                                                            |
| `--dir` (`add`)                | `components`                          | Always.                                                                                                                                                                                               |

Some keys have no flag: `compileCache`, `crashes`, `locale` and `updateCheck`, which are facts about the app that a single invocation has no business changing, and `build.addons` and `build.safelist`, which are lists about the app's own source and dependencies and are kept in the file where they can be reviewed.

## What the shake reads

The shake reads every string literal and template quasi in your own source, so `class="p-2"` and ``class={`text-${colour}`}`` are both seen: the first names one class, the second keeps every `text-*` rule. A string your source builds is read where it is written out. Besides a literal and a template, it reads a `+` chain, a `+=`, a `?:` with a literal in a branch (`(dark ? 'text-' : 'bg-') + colour` keeps every `text-*` and `bg-*` rule, and `'p-' + (wide ? '2' : '4') + x` keeps `p-2*` and `p-4*` rather than every `p-*`), a `||` or `??` whose left side is a literal (`('text-' || x) + colour`), and one whose right side is (`(x || 'text-') + colour` keeps `text-*` as well as whatever `x` is, which is not known).

It does **not** read these, and they need `build.safelist` or `--no-shake`:

- a `?:` with no literal in any branch: `(dark ? prefix : theme) + colour`
- `&&`: `(dark && 'text-') + colour`
- `.concat()`: `'text-'.concat(colour)`
- `.join()`: `['text', colour].join('-')`
- a call to your own helper: `cx('text-', colour)`
- a class held in a variable and joined later, or read from JSON, a file or the environment

A utility _variant_ is shipped when your source names it, and is counted after the base rules (`25 of 383 utility rules, plus 2 variant rules`). Two limits come with that. An app run from source, or built with `--no-shake`, has the base set only, so a variant matches nothing there. And a variant and its utility in two separate literals joined where the shake cannot see it (`['md', 'flex-row'].join(':')`) leave no evidence for `md:flex-row`, so name it in `build.safelist`.

If the shake drops _everything_, the build says so rather than leaving you to notice. A file whose brackets nest more than 512 deep is not parsed at all, because the parser cannot be trusted with it. It is read as though every word in it could be a class, which keeps more rules than it names, and both `sigil build` and `sigil package` say so, with one note per file. Flatten the file or move its data out of the source tree; `--no-shake` keeps every rule.

## Where next

- [Getting started](getting-started.md#build-it) builds an app and shows what `sigil build` wrote.
- [Native addons](native-addons.md) is the full account of `build.addons` and `build.external` for a package that loads a `.node` file.
- The command reference for `sigil build`, `sigil package`, `sigil reference` and `sigil add` lists every flag.
