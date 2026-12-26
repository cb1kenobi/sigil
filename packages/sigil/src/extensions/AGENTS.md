# `packages/sigil/src/extensions` — deliberate decisions

These are the decisions about this directory. Claude Code loads this file when
it works with files here; other agents should read it before changing anything
in this area. The root [AGENTS.md](../../../../AGENTS.md) holds the rules that
apply everywhere and still applies in full.

## Deliberate decisions — do not "fix" these

### Mounting another program as a command (SIG-992)

`Schema.extensions` and `Command.extensions` are an object of programs to mount,
each one a subcommand under its key. This directory is the mount path --
`installedExtensions()`, the manifest reader and the spawn -- and is what
`@ttylabs/sigil/extensions` publishes. It fetches nothing and unpacks nothing;
installing is `extensions/install`, whose decisions are in its own file.

- **What an extension is, is decided from what is on disk, and nothing is
  imported to find out.** An app run from source calls `main()` at the top of its
  entry, so importing it to ask would run it. In order: a directory whose
  `package.json` has `"sigil": { "extension": "<module>" }` is kind `sigil`;
  otherwise the manifest's `bin` is the program -- a string, the entry named for
  the package with its scope off, or the only one, and **two with neither is an
  error** since picking the first would pick by key order -- or the path is a
  bare file. A `.js`, `.mjs`, `.cjs`, `.ts`, `.mts` or `.cts` is kind `node`, and
  a declaration file is not one (`moduleName()`'s rule, so a route and an
  extension agree about what a module is). Anything else is kind `executable`.
  A `.cmd` or `.bat` is refused, whatever the platform: Windows cannot start one
  without a shell, and a shell reads the arguments again, which is the one thing
  a verbatim pass-through must not allow. A dependency on `@ttylabs/sigil` is not
  the signal, because a built sigil app has no dependencies.
- **A bare word is a package name, and never looked up on `PATH`.**
  `process.execPath` is a path and `node` is a word, and the second is not searched
  for on `PATH`: where a program is is the app's to say, and a mount that depended
  on whichever `node` came first would be a different mount on every machine. What a
  word is looked for in is `node_modules` -- see "A package name is a package name"
  below.
- **The key is the name, always -- and that is the opposite of `commands` on
  purpose.** `extensions` is a map and only a map: `Record<string,
  ExtensionDeclaration>`, as cli-kit's was. A list has no meaning of its own here
  -- it would need a name from somewhere, and a second spelling of one thing is
  what this repository refuses -- so a list, or any other non-object, is refused
  with `SIGIL_DECLARATION_TYPE`, the message naming the shape that is. In
  `commands`, a key over a path to a package registers **the package's own name**
  (the entry "A package names itself" in the root `AGENTS.md`): there the package
  is part of the app and its name is the app's own. A mount is somebody else's
  program, and its name in the host's command set is the host's to choose: a
  package that renames itself, or a new version that does, must not move a command
  of an app that did not change. So the key wins over the package's name, over a
  loaded schema's `name` (the **program's** name, which `asCommand()` writes the
  mount's name over), and over a file's. The declaration has no `name`: one is
  refused rather than ignored, because ignoring it is a rename that silently does
  nothing. The key is validated like a route's name -- taken literally, with no
  name-string syntax, so `'deploy, d'` is refused rather than read as an alias --
  and is `SIGIL_COMMAND_NAME_INVALID`, the app's own mistake and thrown. An
  `installedExtensions()` directory a mount could not be called is skipped and
  logged, since it is whatever happens to be installed. `alias` and `hidden` are
  stripped from a loaded schema for the same reason: the mount's identity is the
  host's declaration's, and a schema that says `default: true` would otherwise
  make itself the host's default command.
- **`desc` is the declaration's, else the schema's, else the manifest's.**
  Before anything loads, help lists the manifest's `description` (or the
  declaration's `desc`), which is why help costs no import. After the load the
  module's own `desc` wins, which is the rule a hand-declared placeholder has
  always followed -- **except** that a `desc` the host's entry gave is the host
  describing its own mount and beats the schema's, which `asCommand()` does by
  writing it into what the loader returns.
- **Mounting reads a manifest and imports nothing.** A sigil extension becomes a
  `load` placeholder, imported through `importModule()` when argv names it -- so
  a test, or a host that said how modules are imported, is obeyed, and the URL is
  `pathToFileURL()`'s, which is what a Windows drive letter needs. The module's
  `default` (else `schema`) may be an object, a function (async or not) or a
  promise of one, which is everything the generated entry of a built app accepts.
  A Node program or an executable becomes a `passthrough` command (SIG-991) whose
  `run()` spawns it, through a dynamic import of `spawn.ts` so that
  `node:child_process` is not on the main entry's graph.
- **Where `extensions` is read is `initCommand()`, beside `commands`.** So
  `parse()`, the completion command line and `commandSurface()` all honor it
  without knowing about it, and a mounted extension's own `extensions` mount
  under it. They are registered after the app's own commands, in the order the
  object lists its keys. There is **no public `extension()`**: `extensions` is the one
  way to mount, and a declaration placed in `commands` by hand would be a second
  spelling of the same thing without the collision rule, the skip record or the
  cycle guard. `mountExtension()` is the internal function the mount uses.
- **What is thrown and what is skipped.** A declaration that is not one -- a list
  for the map, a value that is not a path, an object with no `path` or with a
  `name`, a key no route could be called -- is the app's own mistake and is
  thrown (`SIGIL_DECLARATION_TYPE`, `SIGIL_COMMAND_NAME_INVALID`). A path that
  cannot be mounted is _recorded_ -- see "A broken or colliding extension never
  breaks the app".
- **The base directory is a seam in `loadCommand()`, and it is the schema's own
  `baseDir`.** A `load` placeholder has no `entryFile`, so a relative `commands`
  in what it loaded resolved from the working directory -- which for an installed
  CLI is wherever the user stood. A loaded declaration that is a schema carries
  `baseDir` the way a schema does ("the directory this schema's relative paths
  resolve against"), and `fetchModule()` reads it for a `load` and **only** for a
  `load`: a module read from a `path` has a file to be relative to and keeps it.
  The extension's loader fills it in as `schema.baseDir ?? dirname(<module>)`,
  because the file it imported is one only the loader knows.
- **A runtime cycle is refused where it is mounted, not where it is walked.** A
  link or a hand-written `extensions` can make `a` mount `b` mount `a`, and every
  walk -- help, completion, a surface -- would follow it for ever: each load builds
  new placeholders, so the walks' existing `seen` sets, which are keyed on the
  placeholder, never see one twice. The extensions a mount is inside are carried
  as real paths on the declaration its loader returns (`MOUNT_CHAIN`), and
  `mountExtension()` refuses one already in it. One check at the one place a mount
  is made bounds every walk at once, and a symlink to a directory is the same
  entry as the directory because the chain is `realpath()`s. A subcommand of a
  mounted schema is a declaration of its own and carries nothing, so the chain
  travels in an `AsyncLocalStorage` (`mountChains`): `initCommand()` runs the build
  of a declaration that carries one inside it, a command keeps the chain it was
  built under as `Internal.mountChain`, and `loadCommand()` runs the whole of a load
  under it again -- the routes of a directory included, which are read there -- which
  is what makes a `sub: { extensions: { nest: '.' } }` in the extension, or a
  `commands/sub.mjs` that mounts its parent, a refusal and not a walk that never
  ends.
- **A command from an extension is marked, `cmd[Internal].extension`.** Set from a
  `MOUNTED` symbol on the declaration `mountExtension()` returns, which `initCommand()`
  reads into the command -- scoped formats, the surface skip and a failing load that is
  a message all follow the marker. Copied to the loaded command by `loadCommand()` (as
  `label` is, since the module cannot say what mounted it), and read by three things: the
  surface skip, the scoped `formats`, and a help screen or `extensions list` that
  wants to say what a command is.
- **`extensions` beside a `path` is mounted once, by the placeholder.** The
  placeholder's `extensions` is not carried across the merge (like `path` and `load`):
  its paths are relative to the file that declared it, and the mounts are already in
  its registry, and so is its record of what it skipped, which is carried too. Carried
  instead is the registry's mounted commands, put _before_ a
  module's own `commands` so a module's command that shares a spelling keeps it.
- **A packaged binary mounts a sigil extension it found when it ran, through the
  same loader as an unpackaged app (SIG-998).** The refusal this entry used to record --
  `load` asked `compiledHost()` and threw an `ExtensionError` that a packaged binary
  "cannot import a file outside itself" -- is gone, because `importModule()` now can: in a
  Node single executable its default is `createRequire(process.execPath)(file)`, and a Bun
  binary keeps `import()` (see "`importModule`" in the parser's AGENTS.md). Nothing in this
  directory asks which runtime it is in any more for a `sigil` extension; a `node`
  extension still does, for its interpreter. The one thing a Node single executable cannot
  load is a module with a **top-level `await`** -- `require()` refuses it with
  `ERR_REQUIRE_ASYNC_MODULE` -- and `importModule()` turns that into a `CLIError` naming
  the file, which `loadSchema()` wraps like any other failed import: `The "x" extension
  could not be loaded from <file>: Cannot load <file>: it, or a module it imports, has a
  top-level `await`, and a packaged binary cannot load a module that has one`. It is a
  limit on the **extension's** module (and the chunks it reaches statically), which is why
  `sigil build` writes `extension.mjs` with none (SIG-994), and it says nothing about the
  host's own, which a packaged Node binary bundles into one file. `sigil build` still
  bundles a literal-path one (SIG-1012) and that bypasses `importModule()`; a computed or
  installed one is a file beside the binary, and both ways work. Proved in a **built**
  single executable and a built Bun binary by `packaged with node` and `packaged with bun`
  in `packages/cli/test/extension-bundled.test.ts`; the Node half runs where
  `canBuildSea()` holds (the Node 26 jobs) and is skipped on 22 and 24, which cannot inject
  a blob. Sabotaged by making `importModule()` call `import()` again: both Node cases fail
  with `No such built-in module: file:///...`, the `ERR_UNKNOWN_BUILTIN_MODULE` the ticket
  measured.
- **An installed record's `desc` is the declaration's.** `installedExtensions()`
  hands back the text its installer cached from the manifest as `desc`, which is the
  host describing its own mount and so beats the schema's. The manifest is the
  fallback only for a declaration that gave none.

### A package name is a package name, found through `node_modules` (SIG-999)

A declaration used to be a path whatever it said, so `extensions: { auth: '@acme/cli-auth' }`
looked for `<baseDir>/@acme/cli-auth` and an app that ships first-party extensions as
dependencies had no way to name them. `locate()` in `manifest.ts` is where a declared value
becomes a directory or a file, for `readExtension()` and `inspectExtension()` alike.

- **The classifier is the installer's, and it is called and not copied.** `locate()` asks
  `parseSource()` from `install/source.ts`, so `extensions install <x>` and a hand-written
  `extensions` read one value one way, and a change to that rule -- SIG-1006 is changing it --
  moves both. `source.ts` imports `paths.ts`, `cli-error`, `escape-controls` and
  `node:url` and nothing of the installer: it is the one file of `install/` the mount path imports eagerly (`share.ts` reaches
  `install/range.ts` too, behind a dynamic `import()` that only an extension with a shared form
  and a peer range runs), and `install/index.ts`'s one-line `import()` wrappers are still what keep the tar
  reader, zlib and the store off it. A `path` result is resolved against `baseDir` (the working
  directory when there is none) exactly as before; `~` is now expanded and a `file:` URL is
  read, which `resolve()` of either was never going to do.
- **What the classifier refuses becomes an `ExtensionError`, with its own words.** `locate()`
  asks `parseSource(declared, { context: 'declaration' })` (SIG-1024), whose refusals are the reason
  alone: the same classifier said `Cannot install ...` in `extensions list`, the wrong sentence
  to read there, and it is the context and not a copy that fixes it. So a value that is neither a path nor a name (`extensions/shout.mjs`: a
  slash in an unscoped name) is "neither a path nor a package name", saying a path is written
  `./name`, the `CLIError` kept as the cause; a URL is refused, since a mount reads what is on
  disk and installing is the installer's; and a name with a version (`pkg@1.0.0`) is refused,
  since the version mounted is the one in `node_modules` and a second spelling of it would be
  one that silently does nothing. All three are skipped and recorded like a path that is not
  there, because they are the app's declaration of something it does not control.
- **Found by looking, not by `require.resolve()`.** The walk is `node_modules/<name>` in
  `baseDir` and every directory above it, skipping one that is itself a `node_modules`, taking
  the first that is a directory. `NODE_PATH` and Yarn Plug'n'Play are read as well, see
  the entry below. `require.resolve('<name>/package.json')` -- the ticket's
  suggestion -- throws `ERR_PACKAGE_PATH_NOT_EXPORTED` for a package whose `exports` leaves
  that out, and a mount needs the directory and not an export. That was
  first written with neither `NODE_PATH` nor Yarn Plug'n'Play read, which SIG-1023 reversed.
- **The answer is the real path.** A package manager that links (pnpm) puts the package in
  `node_modules` as a link into its store, and the package's own dependencies are beside the
  _store_ directory. The loader's default `baseDir` is `dirname(<module>)`, and a bare name
  inside the extension is looked for from there, so the link's spelling would look in the
  host's `node_modules` and find the wrong copy or none. `realpathSync()` is the same answer
  `require.resolve()` gives. It also makes the mount-cycle guard see one package under two
  names as one.
- **The walk starts from the real path of `baseDir`, and an entry that is there and cannot be
  read stops it.** `require()` realpaths the directory it walks from, so a `baseDir` that is
  a symlink must not find the `node_modules` beside the link in preference to the one beside
  its target. And only `ENOENT` and `ENOTDIR` mean "not here": an `EACCES` or an `ELOOP` on
  `node_modules/<name>` is an `ExtensionError` naming it, where climbing on would have mounted
  a different package from a parent directory and said nothing. The `node_modules` skip is
  case-insensitive on Windows, where every name is. The classifier's own reason is carried in
  the "neither a path nor a package name" message, since `extensions list` shows the
  message and not the `cause`: it is what says `http://` and a git source are not read, and
  that `file:./x` is not a path.
- **A record path relative to a drive or to a root is refused (SIG-1025).** `C:pkg` is
  read by `resolve()` from the working directory _of drive C_ and `\pkg` from the current
  drive's root, and the installer's `recordDir()` puts the first under `join()` and the second
  where `isAbsolute()` says it is -- so a record holding one named a different directory to
  each reader, and by where the app was started. No installer writes one; it is refused rather
  than argued safe because the check is one line over a path nobody has a reason to write and
  the answer to "why is it safe" was two readers disagreeing. `isRootRelative()` in
  `installed.ts` is the one definition, asked by `installedExtensions()` (the record is skipped
  and logged) and by `readRecordValue()` in the installer (`extensions list` says it is
  unusable). Windows only: `C:pkg` and `\pkg` are file names anywhere else, so nothing is
  refused there. Tested on every platform by naming the platform, as `asWindows()` does.
- **Whitespace at the end of a declared path is part of it, and a bare `path` field holding a package
  name is documented rather than renamed (SIG-1024).** `'./x '` and an absolute path ending in a space are
  read as written, since `parseSource()` is asked as a declaration: the first version of this
  entry listed refusing them as a limit inherited from the install's rule, and the install's rule
  is about a paste, which a declaration is not. Whitespace at an end of anything else, and a
  control character at an end of anything at all, is still refused. `{ path: '@acme/x' }` stays
  `path`: an alias such as `package` would be a second spelling of one thing, every reader of a
  declaration -- `normalizeDeclaration()`, `sigil build`'s static reader, the schema -- would take
  both, and the cost of the odd name is a sentence in the type's docs and in `docs/extensions.md`,
  which say it. Declined, and cheap to take back: an alias can be added beside `path` later without breaking it.
- **One limit, inherited from the classifier and left.** A name is matched by the file system as it is spelled, so `CLI-AUTH`
  finds `cli-auth` on macOS and Windows and not on Linux, as `require()` does; the real path
  is what `realpathSync()` says and keeps the declared case, so the cycle guard does not see
  those two spellings as one package. That was not worth a second classifier.
- **`installedExtensions(dir)` resolves a relative `dir`.** It joined, and `join()` drops a
  leading `./`, so `installedExtensions('./store')` handed back `store/x/1.0.0`: a path
  before, and a refused one now. It is `resolve()`, so every record is absolute as the guide
  says. `~` expansion in a declaration is the classifier's, and is pinned by
  `test/extensions/home.test.ts` (SIG-1025), which gives `paths.ts` a home of its own the way
  `paths.test.ts` does: `os.homedir()` is mocked before a fresh `manifest.ts` is imported, since
  `home()` keeps its first answer.
- **A bare word that used to be a relative path is now refused, and that is the change.**
  `'greeter'` beside a `greeter/` directory mounted it and now looks in `node_modules`;
  `'extensions/greeter'` is refused with the message above. Nothing in the repository wrote
  either (they were written `./` or absolute), the old spelling was the one npm itself
  refuses to read as a path, and the way out is the same two characters in both cases.
- **Not done, and left for what asks.** A `sigil build` that bundles a literal sigil
  extension is SIG-1012. A warning from `check` and `build` for a relative path is SIG-1015's,
  and for a package name with no `baseDir` SIG-1415's (below).

### `NODE_PATH` and Yarn Plug'n'Play are read, because `require()` reads them (SIG-1023)

SIG-999 left both out, and an app installed with Yarn PnP -- which has no `node_modules` --
could not name a dependency as an extension. `findPackage()` in `manifest.ts` now asks, in
`require()`'s order: Yarn, the `node_modules` walk, `NODE_PATH`. `sigil add` finds
a registry package by it too (SIG-1528), through `internal/toolchain`, and passes
`what` so that the message for an unreadable directory says "registry".

- **Yarn is asked through `pnpapi`, and nothing of Yarn is depended on.** The gate is
  `process.versions.pnp`, which Yarn's runtime sets and nothing else does, so a run without
  Yarn never builds a require function and never loads anything. Under it,
  `createRequire(join(from, 'noop.js'))('pnpapi').resolveToUnqualified(name, from + sep)` is
  the call that returns a package's directory **without** needing it to export a file --
  the same reason the walk was not `require.resolve()` -- and the issuer is the real
  directory with a trailing separator, since Yarn reads an issuer without one as a file. The
  answer is statted and realpathed like any other candidate; a path inside a zip is the
  patched `fs`'s to answer, which Yarn installs when its runtime is loaded.
- **Yarn's refusal is a "not found" that says what Yarn said, and is not final.** Yarn throws
  for a name the app does not declare, which is how PnP stops a package reaching one it did
  not ask for, and that message is what the person needs: its **first line** (the rest names the
  issuer and the fix, over several paragraphs) is kept in the "is not in any node_modules"
  error as `(Yarn Plug'n'Play: ...)`, escaped. Only a throw from `resolveToUnqualified()` is
  Yarn's word: `pnpapi` itself failing to load is a base directory its `.pnp.cjs` does not
  cover, measured under Yarn 4, and says nothing; and what Yarn _names_ is read by the walk's
  rule (`directoryAt()`), so an unreadable entry is an error and a file -- Yarn answers a main
  file for an issuer outside its tree -- is not a package. It does not stop the
  walk: a project whose `.pnp.cjs` does not cover `baseDir`, or a PnP run that also has a
  `node_modules`, loses nothing it had, which is the one place this is looser than
  `require()` -- chosen over refusing a package that is plainly there.
- **`NODE_PATH` is split on the platform's `delimiter` and read at the call.** An empty entry
  is skipped, a relative one is the working directory's (`resolve()`), and it comes after every
  `node_modules`. `$HOME/.node_modules`, `$HOME/.node_libraries` and `$PREFIX/lib/node`, the
  other three places `require()` reads, are deprecated and not read. Read at the call and not
  once at startup, as Node does, so a test or an app can set it. pnpm's bin shims export a
  `NODE_PATH` of the store's `node_modules`, so a sigil CLI started through one can find a
  hoisted package that `node dist/main.mjs` does not: that is `require()`'s answer too. Only the package's
  _directory_ comes from `NODE_PATH`: the ES module loader does not read it, so an
  extension's own imports are still looked for from its real path, as before.
- **Tested without Yarn.** A `pnpapi` package is written under the base directory's
  `node_modules` for the test and `process.versions.pnp` is set around the call, so the code
  under test runs unchanged and asks for the module as it would of Yarn; nothing is stubbed in
  `src/`. That proves the contract as written here and not Yarn's own behaviour, which no
  test in this repository runs.

### Two copies of the runtime

An extension is built against a copy of `@ttylabs/sigil` of its own, so a host
and its extension have two. A command declaration is a plain object, so the
host's own `initCommand()` builds the extension's tree and the host's `Internal`
never crosses over. What does is the process: one terminal, one `--quiet`, one
`process.exitCode`.

- **Quiet is a slot, not a variable.** `style/output.ts` kept `let requested` and
  `let wrote` per copy, so the host's `--quiet` reached a spinner the host drew and
  not one the extension did -- a flag that parses and does nothing. Both now live in
  one object under `Symbol.for('@ttylabs/sigil.quiet')` on `globalThis`, the way
  `CLIError`'s brand and the run-output slot are shared, and the first copy to load
  makes it. Two fields in one object rather than the value alone, so a copy built
  before a field was added reads what it knows. Both copies write and both read:
  tested by loading a second copy under `vi.resetModules()`, which is how
  `error-handler.test.ts` proves the brand.
- **A registry refuses what another copy built, with a code.** `Internal` is
  `Symbol('sigil.internal')` -- described, because a description is the only thing
  two copies of a symbol share -- and `foreignInternal()` asks whether an object
  holds a symbol of that description that is not ours. A hook of an extension that
  calls _its own_ copy's `initCommand()` or `initOption()` and adds the result to
  the host's registry hands over an object whose state is under a key this copy
  cannot read: a command died on `Cannot read properties of undefined (reading
  'aliases')`, and an option was taken for a declaration and rebuilt without a word,
  both of which say nothing of why. `SIGIL_FOREIGN_INTERNAL` says it and says what
  to do: **an extension adds an option by declaration**, `options.add(decl)`, and
  leaves building to the app that mounted it. A command is added the same way since
  SIG-1106, `commands.add(decl)`, which builds it with this copy's `initCommand()`;
  one that is known up front is still better declared on the schema's `commands`,
  and the message names both. "Lacks the host's `Internal`" would be wrong as the test: a plain declaration
  lacks it too, and is what the registries are _for_. Asked in `CommandRegistry`'s
  `add()` and `replace()`, `OptionRegistry.add()` and `ArgumentList.push()` (SIG-1106,
  which gave an argument a door of its own to ask at).
  **A parse is refused the same way, by the two readers that walk one (SIG-1116).**
  A prompt that names an `option` and the command catalog read `cmd[Internal]` off the
  state they are handed, and a state another copy built (a host's, handed to an
  extension's prompt; mcp's nested `main()` on an app whose runtime is not its own)
  carries that copy's key. `assertOwnParse()` in `util/foreign-internal.ts`, asked
  of the first context before either reads, throws `SIGIL_FOREIGN_INTERNAL` -- the
  code's meaning, an object another copy built reached this one, already covers it --
  and does not read the other key: its fields are not a contract between versions.
  The one helper is published from `@ttylabs/sigil/error-handler` because the prompt
  is an ejectable component and may only import what the package exports.
  `Internal` stays per copy, and nothing is shared through `Symbol.for`. See
  `packages/mcp/AGENTS.md` for the reproduction.
- **The extension's strings are translated by the extension's own catalog**, which
  its copy of the runtime reads and the host's does not -- see "An extension's own
  strings are translated by its own catalog" below. This used to be "English in v1".
- **Everything else the copies share already did.** A `CLIError` is read off a
  `Symbol.for()` brand, so one an extension throws is a report and not a crash in the
  host; `main()`'s output guard and the run-output slot are `Symbol.for()` keys.

### Schema-only properties

A schema mounted as a command is a root program's declaration being used as
somebody's subcommand, and some of what it says is the root's alone. **Nothing is
refused**: a working app must not become unmountable for carrying a `version`.

- **Carried:** `run`, `args`, `options`, `commands`, `extensions`, `desc`, the
  annotations (`readOnly`, `destructive`, `idempotent`), the command hooks
  (`afterRun`, `beforeError`, `subcommandLoaded`, and `help`, `init` and `parse`),
  `baseDir`, and `formats` -- scoped, below.
- **Dropped, and documented:** `settings`, `version`, `updateCheck`,
  `topicSeparator`, `defaultLocale`, `locales` (dropped from the **command**; the extension's
  own runtime has already read it, below), and the `quiet`, `completion` and
  `schema` booleans; `help` **when it is a boolean** (a command's own `help` is a
  renderer or a string, and is kept); `beforeParse` and `afterParse`, which fire
  from the schema of the run and so are the host's alone. `alias`, `hidden` and
  `default` go too, for the reason the name entry gives.
  `features` is not read either, and a `feature` gate inside an extension is neither applied nor
  refused (see "Features" in `src/parser/AGENTS.md`).
- **Dropped rather than left on the command.** `Command` has an index signature, so
  a `version` left in place would be harmless to the types -- and several of these
  are read off _any_ command a reader holds: `help` is a renderer there, `default`
  marks the default among siblings. Taking them off is what makes "ignored" true of
  every reader and not only the ones that were checked. Each has a test.
- **`formats` is scoped to the subtree, not registered for the process.**
  `outputFormats(schema, chain)` is the one function that answers which formats
  exist: the host's, then the **nearest mounted extension's on the context chain**
  laid over them. `detectFormat()`, `assertDeclared()` (which asks it from the
  declaring command's own chain, so an extension's command may name a format its
  extension brought), `main()` and the error renderer all call it with
  `state.contexts`. A process-wide registry would be one two extensions could not
  both have a `yaml` in, and would offer an extension's serializer to the host's own
  commands. The extension's `yaml` wins its name **under the extension only**.

### An extension's own strings are translated by its own catalog (SIG-1009)

A mounted extension's `__` is its own copy's, so it read a catalog nothing ever loaded
there, and the host's catalog keys the host's sentences. Its strings stayed English
whatever `SIGIL_LOCALE` said, and the `locales` on its schema were dropped by
`asCommand()` with the rest of the root's.

- **The host's locale crosses as an argument, and nothing else does.** `formats` crosses
  as data the host builds from and quiet as a `Symbol.for()` slot, and neither would do:
  a catalog is state in the _extension's_ copy, which only that copy's own code can set,
  and a second global both copies agree on is the thing this section refuses. The one
  place the host already calls into the extension is the function its module exports, so
  `loadSchema()` calls it with `mountContext()` -- `{ copy, locale }` -- and the function
  does `loadMountedCatalog(context, locales)`, in its own copy. `sigil build` writes that
  call into the module it generates, once the schema is composed, which is where
  `main()` loads a catalog. A hand-written extension that exports a function makes it
  itself; one that exports an **object** has no call to hang it on and its `locales` are
  ignored, so it stays English. The argument is plain data and is ignored by a function
  that does not read it, so an extension built before this existed, and a host from
  before it, each cost nothing: English, as before.
- **`locale` is the tag the host was asked for**, not the one its own catalog was found
  under. `LANG=de_AT` served by the host's `de` is still `de-AT`, so an extension that
  ships `de-AT` is reached by the same chain the host's own is. It is kept by
  `loadCatalog()` and `setLocale()` as a _question_ (`asked` in `i18n/engine.ts`), answered
  only when an extension is mounted, so a host that mounts nothing resolves nothing it did
  not before -- `loadCatalog()` still skips resolving a locale for an app with no
  `locales`, and a host with none of its own still has one to hand on. `saveLocale()` keeps
  it with the rest, for a nested `main()`. A locale set by `setLocale()` **after** the
  extension loaded does not reach it: the extension's catalog is chosen once, when argv
  named it, as the host's own is chosen once for a parse error.
- **Each side translates only its own.** Each copy reads only its own state, so the
  host's catalog never translates the extension's sentences and the extension's never
  translates the host's: a sentence the extension's catalog lacks is English in the
  extension even where the host's has it. That is the property, and the case that proves
  it is a sentence both say, translated two ways.
- **A runtime the two share loads nothing.** `MountContext.copy` is a symbol each copy
  makes for itself, and `loadMountedCatalog()` does nothing where the host's equals its
  own: that is one module state, and loading the extension's catalog would take the host's
  out of effect for the whole process. An extension that shares the host's runtime is
  translated by what the host's catalog holds. A case this repository has now (SIG-1013's
  shared form, loaded at run time by SIG-1049), and the guard exists so that it cannot
  silently turn the host's strings English. It is proved end to end rather than by the
  unit test alone (SIG-1048): `extension-locales.test.ts` builds an extension with a German
  catalog and a shared form, deletes its `node_modules` so that only the host can answer its
  `@ttylabs/sigil`, and spawns a host run from source. The extension comes out in the
  **host's** German (`Servus`, not the extension's `Hallo`), and its own plural, which the
  host's catalog lacks, stays English; `globalThis.__runtime === runtime` in the host says the
  two are one module object. The same files under an unsatisfied range say `Hallo` and the
  namespaces differ. What it costs is stated rather than hidden: an extension that shares
  its host's runtime ships a catalog nothing loads, and says in English every sentence
  the host's catalog does not hold. **The build says so (SIG-1060), and nothing loads it.**
  Loading the extension's catalog under its own keys would be a second way into the one
  runtime copy the two share -- a namespace per extension in a module that has one state,
  the mechanism this section refuses for two unbuilt extensions of one copy -- so
  `sigil build` and `sigil check` warn instead, from `catalogNeverLoaded()`, which `checkShared()` calls, in
  `packages/cli/src/build/extension.ts`: a schema that declares `locales` beside a
  `sigil.shared` key is told that a host which shares its runtime never loads this catalog,
  and to put the translations in the host's or drop `sigil.shared`. It is said whether or
  not a host would share (the range is the host's to satisfy, and which host mounts the
  extension is not known at build time), and not said beside "no host would ever use
  it", where the peer range is missing. A schema that spells `locales` at all warns, a
  computed one or an empty `{}` included, since `readAppCatalogs()` reports only that it
  was declared: a build cannot tell an empty catalog from one it cannot read.
- **A call with no context loads nothing, and an extension with no `locales` loads English.**
  The first is the extension run as the program it also is, whose own `main()` loads its
  catalog. The second puts English in effect in its own copy, which is **not** the host's
  (that case returned above), so it clears only what an earlier extension that shares the
  copy -- two unbuilt extensions resolving one `@ttylabs/sigil` -- left there. Without it the
  second said the first's German. A shared runtime is also where "never translates"
  above stops being true: a hand-written extension run from source beside a host that
  resolves the same package has one module state, and is translated by the host's catalog.
- **All three ways of mounting go through the one call.** From disk in a host run from
  source, from disk in a built host, and bundled into a host (SIG-1012): `loadSchema()`
  calls whatever the module exports, whichever way the module was reached.
  `packages/cli/test/extension-locales.test.ts` builds an extension with a German catalog,
  mounts it each of the three ways and spawns the host with `SIGIL_LOCALE` set, also for a
  host that ships no catalog of its own; `test/extensions/locale.test.ts` holds the
  module's half, with a second copy under `vi.resetModules()`.
- **Not covered, and decided so rather than left (SIG-1048).** Three of the four need a way
  into the extension's copy of the runtime that the one call does not give, and a second way
  in is the mechanism the first bullet refuses; the fourth is the extension's to do.
  - An extension whose `run()` calls its own copy's `main()` has nothing in flight there to
    put the host's locale back, so what it loads is the environment's, plus that schema's
    `defaultLocale`. That is the host's locale only where the host got it from the same
    environment: not where it came from `main({ locale })`, `setLocale()` or the host's own
    `defaultLocale`. A **hand-written** extension that exports a function could keep the
    `context.locale` it was called with and pass it to its `main()` as `locale`. So can a
    **built** one whose schema is a function (SIG-1060): the module `sigil build` generates
    calls it as `declared(context)`, as `loadSchema()` calls a module from source, so the
    app's own code reads the host's locale from its argument. A schema that is an object
    has no code to read it, and the app's own bin still calls the function with no argument,
    since nothing has mounted it there. What it cannot do is reach a `main()` call it did
    not write, and that stays a limit.
  - A nested `main()` of the **host**: `saveLocale()` puts the host's copy back and cannot
    reach the extension's, which stays on what the nested call loaded until the next load.
    Putting it back means the host holding a handle on every mounted copy and calling into
    each one, which is a registry of extension copies and a second call into code the host
    already called once.
  - Two unbuilt extensions that resolve one copy of the runtime that is not the host's share
    its one catalog slot, so the later load wins for both until the next. Built extensions each
    carry a copy and are neither; a slot per extension is state per extension in a module
    that has one.
  - An extension that exports a plain object, or was built before SIG-1009, has no call to
    hang the load on, so its strings stay English. A shim in the host that loaded a catalog
    for it would have to find the extension's copy of the runtime, which is the thing the
    argument exists to avoid; `sigil build` writes the call into every extension it builds.
- **`asked` is the environment as `loadCatalog()` saw it**, four values copied, and not the live
  object: a hook that changes `SIGIL_LOCALE` after the host's catalog was chosen must not hand
  an extension a different locale from the one the host is speaking.
- **Help, errors and plurals follow with no more mechanism.** Help asks a `desc` thunk
  when it is rendered, an error is translated where it is built, and a plural reads the
  same copy's `Intl.PluralRules`.

### A broken or colliding extension never breaks the app

An extension is whatever happens to be installed, so it is the part of the tree
the app does not control. The rule is that it can only ever be _absent_.

- **The app's own commands win a name, and so does the first extension.** Every
  spelling is asked -- the name and each alias -- because a later registration wins
  a shared one and the app's commands, and the extension before it, must not lose
  theirs. Extensions register in the order the object lists its keys -- the order they were
  written, except that an integer-like key is always listed first, which is the language's
  rule and not ours -- and that is not the order a directory happens to be read in.
- **`help`, `completion` and `schema` are refused as names.** The parser adds them
  to every root _after_ the tree is built and an app that declares one keeps it, so
  an extension called `completion` would have been the app's `completion`. They are
  refused at every level rather than only the root, because `initCommand()` does not
  know which it is building and a rule that depends on that is one nobody can state.
- **Skipped where the tree is built, and recorded.** Unreadable, colliding,
  reserved, or mounting something it is inside: `initCommand()` leaves it out, logs
  it under `DEBUG=sigil:extensions`, and keeps `{ name, path, reason }` -- the name is
  the key it was declared under -- on the
  command it was declared by, `cmd[Internal].skippedExtensions`. **`skippedExtensions(state)`**
  from `@ttylabs/sigil/extensions` is the reader -- the outermost command's first --
  and it is what `extensions list` asks, so the person who installed one is told
  why it is not there. The namespace is `sigil:extensions`, and one is also logged
  by `installedExtensions()` for a record it could not read.
- **One that fails when argv names it throws a `CLIError` naming it.** The loader
  turns every failure -- an import that throws, a function that throws, a module with
  no schema -- into an `ExtensionError` (a `CLIError`, code `extension-unusable`,
  the cause kept), and `fetchModule()` lets a `CLIError` through **for an extension
  only** (its `load` branch; the `path` branch passes one error besides, a module with a
  top-level `await` in a packaged binary, SIG-1037): wrapped in the usual `SIGIL_COMMAND_MODULE_UNUSABLE` it would be a crash
  with a stack, and this runs because a person typed the name. A failed load is not
  recorded as done, so the next run tries again. Help never imports it, so a broken
  extension is listed and the host's `--help` works.
- **That includes the host refusing the schema the loader handed over (SIG-1001).** The
  loader's `try` covers the import and the function; the build of what it returned is
  `loadCommand()`'s own `initCommand()`, so an extension whose `extensions` is a list, or
  whose options share a spelling, reached the person as a crash with a stack. It is
  wrapped there, for a command that carries `Internal.extension` only, in an
  `ExtensionError` -- `The "<name>" extension has a schema the host cannot build: <the
  host's message>` -- with the original as `cause`. Wrapped in `loadCommand()` rather than
  in the loader because the loader must not build the command twice.
  **A `CLIError` and a Node system error pass through unchanged (SIG-1017)**. The `CLIError`
  is read off the brand: `initCommand()` ends by running the schema's `init` hook, which is
  the extension's own code, and a report it throws on purpose -- with its own exit code -- is
  not a refusal of the schema, so rewriting it would print a false one. A system error (a
  string `code` and a string `syscall`, as `isSystemError()` asks) is a report the error
  handler already prints properly, with the path in its own message, and an unreadable
  `commands.json` in the extension's routed directory is the person's to fix: wrapping it
  would say the _schema_ is the problem and the `code` a script keys on would go with it. The
  loader's own stage still wraps a system error from the extension's import, as it wraps
  every failure there: that is a module that would not load, and this is a schema the host
  read. **Anything else a hook throws -- a `TypeError` from a crashing `init` -- stays
  wrapped**, with the cause kept for `DEBUG`: the person running the host cannot act on an
  extension's stack, and the message names which extension broke, where an unwrapped crash
  prints a stack from source (or one generic line once built) that names neither.
  The host's message inside the wrap is **one line**: a coded diagnostic is read
  with `splitDiagnostic()` and printed as `[CODE] sentence (see <guide>)`, anything else is
  escaped whole. Escaping each line and joining them again was the first answer and let a
  message holding a newline start a line of its own that reads as an `Error:` the framework
  raised; escaping the lot printed the diagnostic's own break as `\x0A`.
  Scoped to the build of the mounted command itself, which includes the inline subcommands
  it declares; a subcommand that is a `path` or a `load` is built when _it_ loads and is
  an ordinary command's error, as it is for any app. Like the import failures it is not
  recorded as done, so the next run tries again. Pinned through `main()` with the default
  error handler -- one line on stderr, no stack frame, exit 1, which is what a person sees --
  by `test/extensions/schema-errors.test.ts` (SIG-1016), and sabotaged by taking the wrap out
  (four cases fail) and by taking the system-error exemption out (two).
- **A reference does not record what is installed.** `commandSurface()` skips a
  mounted command by default, before importing it, so a committed reference or a
  `--check` snapshot is the same on every machine; `{ extensions: true }` takes
  them in. The `schema` command asks without it, so the JSON Schema an agent reads
  is the app's own tools.
- **The completion script lists a sigil extension and imports nothing of it (SIG-1002).**
  `completionSpec()` used to walk the tree with `loadCommand()` and so imported every mounted
  sigil extension when the script was printed -- baking in what was installed on that
  machine's declarations, and throwing for a broken one where the rule is that an extension can only be
  absent. The walk now asks `cmd[Internal].extension?.kind === 'sigil'` and, for one, reads
  the **placeholder**: its name and description are the declaration's and the manifest's,
  which is all help has before argv names it, and nothing it declares is read, so the script
  has an entry for `host deploy` and none for `host deploy up`, **even when an earlier parse in the
  process loaded it** -- the marker is copied to the loaded command and the registry then holds
  that, so the branch is a leaf either way. The name and description are still written into the
  script, so it is printed again after one is installed or removed. A `node` or `executable`
  extension has no module and is walked as any command is. A hidden mount is left out as
  any hidden command is. What is _inside_ an extension is the app's to answer at the tab
  (SIG-1026): the script asks it for every level under a sigil extension, and a node or an
  executable extension offers nothing below its name -- see "Completing inside a mounted
  extension" in `src/completion/AGENTS.md`. The live REPL path (`command-line.ts`) is unchanged: it imports
  a module only when the line being typed names it. Pinned by
  `test/extensions/completion.test.ts`, sabotaged by taking the branch out (four cases fail).

  **The limit, which is a contract and not a mechanism.** The branch reads the registry's
  entry, so it is the declaration's and the manifest's only for a tree argv has not loaded the
  extension in -- which is every tree the `completion` command prints from, since argv names
  `completion`. A state whose parse did name the extension holds the loaded command, and a
  programmatic `completionSpec()` over it is still a leaf with no subcommands and no options
  of its own, but its `desc` is the **schema's** where the host gave none (the load keeps the
  module's own over the manifest's). And a `subcommandLoaded` hook that returns a spread copy
  loses the marker -- `Internal` is not enumerable -- so that tree is walked as an ordinary
  command, from what the load already imported and not a second import. Both found by review
  and reproduced; left, because closing them means the walk remembering what a declaration said
  after the registry has replaced it, which is a mechanism for a caller that does not exist.

### Spawning: the terminal, the arguments and the exit are the child's

`spawn.ts` runs a `node` or `executable` extension. The kinds are `passthrough`
commands, so the parser has read none of what follows the name and the child is
handed `state.passthrough`.

- **`stdio: 'inherit'`, and no shell.** The child sees a TTY, reads the keyboard
  and writes binary unchanged; cli-kit piped its output through `toString()`, which
  cost the child its TTY and broke binary output. The arguments are an array handed
  to `spawn()`, so `$HOME` and `*` arrive as typed, and `--help` is the child's to
  answer.
- **Ctrl-C is the child's, the other two are forwarded.** The terminal sends SIGINT
  to the whole foreground group, so both ends get it: the parent holds a **no-op**
  listener while the child runs -- with none the default action ends it, which is
  the one thing it must not do -- and SIGTERM and SIGHUP, which go to the parent
  alone, are forwarded. All three come off whichever way the child ends, and a `SIGTERM` or
  `SIGHUP` heard of only after it did ends the parent (SIG-1449, in
  `../terminal/AGENTS.md`).
- **The exit is the child's.** A code becomes `process.exitCode`, so `main()`
  finishes -- hooks, the update notice -- and the process ends the way any command's
  does. A child a signal killed is mirrored: `process.exitCode` is set to `128 + n`
  first, then the parent re-raises the signal on itself, so a shell watching it sees
  what it would have from the child. The fallback is for where the re-raise cannot
  kill: a listener somebody else holds. On Windows there is no re-raise at all, since
  `process.kill()` ends the process whatever listeners it has and `main()` would
  never finish -- the exit code is the whole answer there. Proved from a spawned process in
  `packages/cli/test/extensions.test.ts`, because inside the suite it would be the
  test runner that died. The Windows half (SIG-1010) cannot be a child killing itself,
  which is not how a child comes to end by a signal there, and nothing can send the host
  one either, so `fixtures/native-host.mjs` emits `SIGTERM` on itself and its own
  listener forwards it, when `SIGIL_TEST_SELF_SIGNAL` asks it to (SIG-1028: it was a
  second fixture with the same schema, and is a switch on the first now). It asserts the
  exit code is `128 + n`, there is no signal, and the line after `main()` was written -- a
  re-raise would have lost that line. It runs on every
  platform, saying `win32` to `process.platform` where it is not, so the branch is
  covered by the POSIX jobs too and is the real thing on the Windows ones.
- **The interpreter is `process.execPath`, unless this is a packaged binary.**
  Inside one `process.execPath` is the app itself, so starting it would run the app
  again -- `compiledHost()` is the question, shared with the update check rather
  than copied, and the answer there is `which('node')`. No `node` is an
  `ExtensionError` that says so.
- **An extensionless `bin` is an `executable`, and that is Windows' problem.** A
  `bin` of `./bin/cli` with a `#!/usr/bin/env node` line is the commonest shape on
  npm and spawns directly on POSIX; Windows cannot start it. It fails when run,
  with the system's own message. Reading the shebang to call it `node` was left
  out: it is a guess about a file, and the way out is a `.js` or `.mjs` bin.
- **A spawn that fails is a `CLIError` naming the extension.** `ENOENT` and
  `EACCES` arrive as an `error` event, and the message carries the system's own.

### Naming an extension that is not there (SIG-1014)

A skipped extension is left out of the tree, so argv that names it reached `processArgs()`
as a token with no command and no argument to take it: `Unexpected argument "missing"`,
a `UsageError`, exit `2`. The name was in the person's own configuration and they typed it
right, and the reason the mount recorded was in `cmd[Internal].skippedExtensions` and said
nowhere.

- **Asked where `Unexpected argument` is thrown, of the contexts the name could have
  matched in.** `unusableExtension()` in `error.ts`, called by `processArgs()` just
  before the `UsageError`, and by `resolveCommandPath()` for `help <name>` -- one function,
  so `missing --help` and `help missing` cannot come to say different things. Commands
  resolve against the innermost context, so one a subcommand declared is not a word at the
  root, and `sub missing` is the message while `missing` is still `Unexpected argument`.
  **Except above a default command nobody typed**: it is dispatched without a token, so the
  name would have matched in its parent and the parent's skips are asked too
  (`namingContexts()`: the chain up to the first context argv named, or the root). The
  default command's own argument is **not** a reason to take the word: `missing` becoming
  the argument of `build` is the command silently doing the wrong thing, which is the case
  the check exists for. A positional of the context that declared the skip still takes the
  token -- the root's `[who]` with a skipped `missing` is `who: 'missing'` -- since there
  is no reading in which that context both has the extension and was asked for a value.
  `skippedExtensions(state)` is deliberately **not** the question: it reads the whole chain,
  which is what `extensions list` wants and the wrong scope for "what would have matched
  here". `allowUnexpectedArguments` still asks for no error.
- **A declared alias is the extension.** The skip record carries `alias` (only when the
  declaration gave one; `normalizeDeclaration()` has already refused one that is not a list
  of strings), so `host m` for `{ alias: ['m'] }` is named as `host missing` is.
- **What it does not cover, and the guide says so once.** A later token that is one of the
  app's commands moves the context there (`missing build` runs `build` with `missing` as its
  word), the `missing:x` topic form is not looked up, and an argument takes a word first.
  Those are the ordinary rules of where a word goes, and a check that overrode them would be
  guessing at intent.
- **Measured (SIG-1014):** the root entry is 30,573 B over 23 modules before and after. The
  parse chunk is 91,396 B before and 91,642 B after (+246 B, the same 34 modules and the same
  node builtins): `manifest.ts` was already on its graph through `init-command.ts`, so the
  import adds a function and nothing else. No lighter home was needed.
- **An `ExtensionError`, exit `1`, code `extension-unusable` -- not a `UsageError`.**
  The line "Three kinds of failure" draws is whose input is wrong. Here argv is not: the
  token is a name the app declared, spelled as declared, and what failed is the program
  behind it, which is the installation's to repair. A `UsageError` would also tell a
  script reading `code` that the invocation was malformed and exit `2`, which a retry
  with different arguments cannot fix. It is the class every other failure of an
  extension that argv named already is (`could not be loaded`, `could not be started`), so
  one name has one answer whichever way the extension was found to be unusable. It is
  **not** offered a "Did you mean": the name is right.
- **The message is `The "<name>" extension cannot be used: <reason>`**, the reason being
  the mount's, so `extensions list` and this say one thing. Both halves go through
  `escapeControls()`: the name is a key the app wrote but the reason carries a path, and a
  path is whatever the file system holds. English and not `__`, with every other message
  in this directory: it is the host's sentence about the host's own mount, and the
  host's catalog does not key it.
- **Pinned by** `test/extensions/missing.test.ts`, which also holds the two in-process
  cases that were unasserted: a program removed between the mount and the spawn (`ENOENT`
  is an `ExtensionError` naming it) and a module removed between the mount and the load.
  Sabotaged by taking the call out of `processArgs()` (six cases fail), by asking only the
  innermost context (the two default-command cases), by taking the alias match or the `help`
  call out (one case each) and by taking the two `escapeControls()` calls out of
  `unusableExtension()` (the case that hands it a record with control characters in both
  halves -- nothing the mount records reaches it raw, because the mount escapes what it
  writes, so only a record from elsewhere can).

### A native binary is tested through a host, in a process of its own (SIG-1014)

`process.execPath` is a real native executable on every platform and `echo` is not one on
Windows, so a test of "a native binary, spawned" mounts the interpreter that is running it.
`packages/cli/test/extensions.test.ts` does it through `fixtures/native-host.mjs` and
asserts the kind (`inspectExtension()`), every argument arriving as typed -- `--help`, a
host flag, `$HOME`, `*`, a space, an empty string and a `--` among them, after node's own
`--` that ends **its** options -- the stdout, and the exit code. The child inherits the
terminal, so its stdout is only readable from outside the host's process.

### The guide is replayed, and a JSON file is named on its fence

`docs/extensions.md` is in `GUIDES` (`packages/cli/test/guides.ts`), so every `my-cli`
command it shows is run against the files it shows. Its extensions are written by the
page: a `js` block with a `// <path>` heading, and a **`json` block with
`title="<path>"`**, since JSON has no comment to carry one and the site already reads
that meta as the file's name. A title that is not nothing but a path -- `title="package.json,
the relevant part"` -- is an excerpt and is not written, which is how the page shows the
one key of the app's manifest it is about without replacing the manifest. It shows no
`$ npm test` and says so in `NO_TESTS`, where every other guide must.

### A relative `extensions` path is resolved when the app runs (SIG-1014)

`commands` is read by `sigil build` and baked, so `commands: './commands'` beside
`baseDir: import.meta.dirname` works built. `extensions` was not read by the build at all
(it read the `sigil` key of an app's own manifest and nothing of what the app mounts, and SIG-1015's
warning below is the first thing that does) and nothing is copied into `dist/`, where `import.meta.dirname` is `dist/chunks/`. So a relative
path that works from source is `was not found at .../dist/chunks/...` built, and nothing in
the replay of a guide can see it, because the replay runs from source. The guide works its
paths out with `resolve()` against the working directory and was built and run for real to
say so.

**SIG-1015 made the warning.** `sigil check`, `sigil build` and `sigil package` read the schema's
`extensions` statically, in `packages/cli/src/build/schema-extensions.ts`, and warn about an
entry -- a string, or the `path` of an object -- that is **unambiguously relative**: it starts
with `./` or `../` (or `.\` and `..\`), or is exactly `.` or `..`. That is the one place the
rule is written (`isRelativeExtensionPath()`), and it is deliberately narrower than what the
loader resolves relative today.

- **A bare word is not a relative path.** `'extensions/shout.mjs'` is refused when the app runs,
  and nothing is said about it here. A bare word that **is** a package name is warned about when
  there is no `baseDir` (SIG-1415, below).
- **Never on a computed value.** A call, a name, a template with a substitution, a member -- and
  an entry that a later spread may have replaced, which is what `{ shout: './x',
  ...installedExtensions(dir) }` is -- are reported as computed and not warned about: writing one
  is saying you meant it. The same goes for a schema that is not a literal, one wrapped in a call,
  and a `const` schema named anywhere but its declaration and the default export
  (`schema.extensions = ...` is a different answer).
- **A warning, not an error**, because a tool that is run beside its extensions is right to use a
  relative path, and nothing here knows how the app is deployed. It is a warning for every command
  that inspects the app, `package` included -- a packaged binary resolves it against the working
  directory just as badly.
- **The reader is its own module**, and is what a build that bundles a literal extension asks (SIG-1012):
  `readSchemaExtensions(app)` and `extensionsIn(parsed, { export })` return, per entry, the `key`, whether it is
  `literal`, its `value` (the string, or `{ path }`) and its position, and whether the map is
  `complete` -- `false` when a spread or a computed key may add entries it cannot list. `undefined`
  means no `extensions` or no readable schema; `{ complete: false, entries: [] }` means there is
  one and it is not a literal map. `fieldOf()` is the one definition of what a literal says about a
  key, shared with the update-check reader. A command's own map is read too, by
  `readCommandExtensions()` (SIG-1033, below).
- **The message names the alternatives**: `installedExtensions(dir)`, an absolute path, a path the
  app computes, and -- for a sigil extension -- `baseDir: import.meta.dirname`, which gets it
  bundled (SIG-1012, below). A Node program or an executable is never bundled and says so. An extension that is one of the
  app's npm dependencies is `dirname(fileURLToPath(import.meta.resolve('@acme/greeter/package.json')))`,
  which is the same path from source and built (the build leaves `import.meta.resolve()` alone); the
  guide shows it, and `extension-warning.test.ts` builds it and runs both.
- **What it does not follow, and is silent about.** The warning does not say every relative
  path fails: a `baseDir: process.cwd()` is a tool that works built, and only
  `import.meta.dirname` and an absolute string are read as a base (below). A sealed `const` that is spread and whose
  nested map is written through a shallow copy (`const b = { ...base }; b.extensions.a = x`) is
  read as written. A numeric key is the string it is spelled as (`1.0` is `'1'`), so `{ '1': a, 1: b }` is one
  entry and the last spelling wins. `__proto__: value` is not a key and leaves the map
  `complete: false`, which is conservative: nothing reads an inherited key today, and a reader
  that trusts `complete` is told there may be more. **Which export is the schema is the walk's to say**
  (SIG-1034): the generated entry takes `default ?? schema`, `findSchema()` follows that through
  re-exports and a `main({ schema })` import and answers the file **and the name of its export that
  was followed**, and the reader reads that export and no other -- so `export { schema as default }
  from` reads the file's `schema` and not its default, and a `schema` export is read in any file the walk
  leads to and never beside a default that wins. `schemaModule()` is still `findSchema().file`, and
  unchanged for the passes that ask only where the schema is: two exports of one file handed to
  `main()` are still that file, marked `ambiguous`, and the reader reads none of them. A numeric key is its string in a spread too (`...(on ? { 1: x } : {})`):
  `carries()` and `lacksKey()` ask `spelledKey()`, which is `propertyKey()` and a number, and
  `propertyKey()` is unchanged for everything else that asks it. What is still not read is a schema
  written in the entry's own `main()` call and exported by nothing, or a local `const` of one --
  a build refuses that entry, and `check` reads it as it always did, by reading nothing.
  `['__proto__']` is read as the prototype setter, which errs silent.
- **The npm-dependency form is the app's line to get right.** `import.meta.resolve()` in the
  schema throws at module load when the dependency is missing or does not export
  `./package.json`, which takes the whole app down, and a packaged binary has no `node_modules`
  to resolve from (a CommonJS bundle rewrites `import.meta` to `{}`). The guide says both, and
  the warning's own message does not recommend it.
- **Pinned by** `packages/cli/test/build/schema-extensions.test.ts` (the reader and the warning) and
  `extension-warning.test.ts` (through `check` and `build`, with a build whose output really cannot
  find the extension). Sabotaged by narrowing the pattern to `./` (five cases), taking the call out
  of `inspect()` (two), dropping the "named anywhere else" guard (one), reading a spread-replaced
  entry as literal (one), and calling a bare word relative (eleven).

### A package name with no `baseDir` is warned about (SIG-1415)

With `extensions: { auth: 'acme-auth' }` and no `baseDir`, the name is looked for in
`node_modules` from the directory the app is **run** in, so an app run inside a cloned repository
runs that repository's `acme-auth`. `sigil check`, `sigil build` and `sigil package` said
nothing about it, on the ground that the advice for a relative path did not apply. It does:
`baseDir: import.meta.dirname` fixes it.

- **A warning, and nothing changes at run time.** A tool that mounts the packages of the project it
  is run in is right to do this, so the lookup is not refused.
- **It is `checkRelativeExtensions()`, with a second kind of entry**, once per declaration, on the
  schema and on a command module's map. Which values are names is the runtime's
  `extensionPackageName()`.
- **Only where no `baseDir` is seen to be set**: none written, or `undefined` or another falsy
  literal (`SchemaExtensions.noBaseDir`). A computed one, one a spread may set, `'.'` and
  `process.cwd()` are somebody's choice and are silent. So is a schema or a map the reader cannot
  read at all.
- **A command module is asked for the `baseDir` of its default export**, for its inline commands
  too, which are given the module's directory or that and never their own. From source a module
  loaded from a file looks beside itself and its `baseDir` is not read; **built, it is a chunk
  with no file, and looks from the directory the app is run in** unless the export sets one
  (measured with a package in a `node_modules` of the run directory, which ran).
- **A bundled entry is not warned about**, since the module is inside the app. Only a command
  module's can be bundled with no `baseDir`. A Node program or an executable in one is never
  bundled and is warned about, and so is one the build cannot read, in the one diagnostic it
  already gets, which says both. A schema's package name is never bundled without a `baseDir`.
- **Not covered.** A command written inline in the schema's `commands` is not read (SIG-1033, below):
  a built app drops its `extensions` and `sigil build` says so, and from source a package name
  there is still looked for from the working directory, with no warning from this. A `load` that is
  not a literal `import()` is not read. Nor is what an extension itself mounts, when the host is
  built: its own `sigil check` is what warns it, and bundled into a host it has no module
  directory to look from.
- **Pinned by** the SIG-1415 cases in `packages/cli`'s `test/build/schema-extensions.test.ts`,
  `test/build/bundled-extensions.test.ts` and `test/extension-warning.test.ts`.

### A sigil extension with a literal path is bundled into the app (SIG-1012)

A path that is written down is known when the app is built, so `sigil build` reads the
manifest there and puts the module in the bundle. The runtime changes in one place and the
build in three, and none of the decisions is the obvious one.

- **What is bundled: a literal, of the kind `sigil`, whose directory can be named.** A
  string or an object with a string `path` (SIG-1015's reader, `readSchemaExtensions()`,
  is the only one), whose path is **fully qualified** -- absolute on this platform, and on Windows a drive or a
  UNC share, because `/x` there names the current drive of whoever runs the app -- or
  **unambiguously** relative -- `./`, `../`, `.` -- beside a `baseDir` the source states. A
  drive-less rooted path is resolved like a relative one, against `baseDir` or not at all, and
  with no `baseDir` it is left a run-time mount **without a warning**: SIG-1015 pins that an
  absolute path is never warned about, and a Windows-only exception to it was tried and
  failed that suite on Windows. A bare package name is bundled too, with a `baseDir` the
  source states (the next entry, SIG-1042). A computed entry,
  and one a later spread may have replaced, is not literal and is not bundled. A `node` or
  `executable` entry is run from disk and is never bundled, whatever its path.
- **A package name is found when the build runs, by the runtime's own rule, and a base the
  source states is what it is looked for from (SIG-1042).** `'@acme/cli-auth'` is what SIG-999
  looks for in `node_modules` from `baseDir` and up, and the build does that and decides nothing
  of its own about it. Whether a value is a package name is `extensionPackageName()`, exported
  from `@ttylabs/sigil/extensions` beside `inspectExtension()` and written over the same
  `parseSource()` that `locate()` asks, so `extensions install` and a mount and the build read
  one value one way; `package-names.test.ts` holds the two to each other by asking `locate()`'s
  message for each of a list of values and comparing it with the answer. Where it is, and
  whether it is a sigil extension, is `inspectExtension(name, baseDir)`: the lookup is not copied
  into `resolution()`, which now answers `{ value, from? }` -- an absolute path, or the name and
  the directory to look from -- instead of a path. The rest are as for a relative path. **No
  `baseDir` the source states is a mount left to the app:** the runtime looks
  from the working directory, which is the person's and not the build's. That is warned about
  (SIG-1415, above), since it is also a way for another person's package to run. A package that is not installed here, or whose manifest cannot be read,
  is the "not bundled, because it cannot be read here" warning a path gets, since an author who
  wrote a `baseDir` has said where the build should look; one that is a Node program is run
  from disk, silently. Every other spelling that is not a path the build can know -- `~/x`, a
  `file:` URL, a `.tgz`, a URL, a git source, `name@1.0.0` -- is left as it was, and
  `NODE_PATH` and Plug'n'Play are no more read at build time than at run time. A command's map
  (SIG-1033) finds one from the directory of its module, or from the `baseDir` a `load`-imported
  module sets. It is bundled as its built `extension.mjs`, like a path, so the app that ships an
  extension as a dependency runs in a packaged binary with no `node_modules`. Sabotaged by
  taking the `baseDir` test, then the classifier, out of `resolution()` (the no-base case and
  the eight spellings the runtime does not read as a package) and by returning `undefined`
  for a package (eleven cases, the end-to-end ones included).
- **A relative path is resolved against the schema's `baseDir` when the build can read it,
  and the build does not guess otherwise.** `baseDir: import.meta.dirname` is the directory
  the schema's module is in, which is where the path pointed from source; an absolute
  string literal is itself. With none, or one a call, a name or a spread supplies, a
  relative path means the working directory of whoever runs the app, and the directory the
  build happened to run in is a different answer: the entry is left a mount made when the
  app runs, and SIG-1015's warning says so, naming `baseDir: import.meta.dirname` as the
  fix. `commands` resolves against the schema's directory whether or not `baseDir` says so,
  and warns when it does not; `extensions` does not, because a path wrongly bundled is a
  different extension and a path wrongly left is a mount that fails loudly. The reader
  grew `SchemaExtensions.baseDir` for this, the one addition to it.
- **One warning per entry, and the more specific one.** `planExtensions()` answers which
  keys it bundled and which it said something about, and `checkRelativeExtensions()` is
  handed those as `settled` and skips them: a relative path that is bundled is not a
  warning (it means what it meant from source), one the build tried to read and could not
  is "not bundled, because it cannot be read here" and not "relative", and a relative
  Node program is still the relative warning. The message that remains no longer says to
  bundle it "once SIG-1012 lands".
- **The declaration carries what the build read, under a `Symbol.for()` key.**
  `BUNDLED` (`@ttylabs/sigil.bundledExtension`) is written beside the schema's own
  declaration by the `compose()` of the generated entry -- `{ desc, id, load }`
  -- and `mountExtension()` builds `info` from it instead of reading the disk. **No path of the
  machine that built it is in the bundle**: the `id` is a digest of the module's path, which is
  all a cycle guard needs, and the specifier the bundler follows is the only path written.
  An app is published and its bundle read by others, and a home directory in it is a leak. A
  **source map** is outside that rule: it names the extension's files relative to the app's,
  as for any module outside the app. A bundled extension that mounts a spelling of its own
  directory is therefore refused one level deeper than an unbundled one, which `realpath()`
  catches at once; bounded, and the tree it lists differs by one level. The digest is of the module's **real** path, because once the directory is gone the
  runtime's cycle guard cannot `realpath()` and two spellings of one directory (`/tmp/x`,
  `/private/tmp/x`) would otherwise read as two extensions. The key is a
  `Symbol.for()` because the generated entry is not written against this module and the
  key is the whole of the contract, as the run-output slot is. `load` is
  `() => import('<relative specifier>')`, which rolldown follows and makes a lazy chunk,
  so help lists the extension from the baked `desc` and imports nothing. It bypasses
  `importModule()`, which is for a file the app names at run time; the module is part of
  the bundle.
- **It is written over the schema's own value, only where that still says what was
  read.** The baked table is keyed by the key and holds the path **as written**
  (`declared`); `bundle()` matches it against what the schema holds when the app runs and
  leaves an entry that differs a mount made at run time. The declaration is copied, never
  edited, and its `alias`, `hidden` and `desc` are the host's and win over the manifest's
  (the host's declaration owns the mount's identity). A `schema.extensions` that is not a
  plain object is not touched, and the runtime refuses it in its own words; one that is a
  `Map` or a `Date` is not copied into a plain one either, which `{ ...x }` would do.
  So the way to opt an absolute literal out of bundling is to make it computed, and one that
  is not on disk when the app is built is a warning rather than a silent mount.
- **What is bundled is the extension's built module.** `extension.mjs` is self-contained and
  carries its own runtime, so the app holds two copies, which is what "Two copies of the
  runtime" is for, and is larger by one. A source module is bundled as it stands, and
  `import.meta.dirname` in it is the chunk's: build it first. Sharing one runtime where
  versions are compatible is SIG-1013, below. The module's `baseDir` is the schema's own, and
  `undefined` when it sets none: the directory it was built in is not one the app can name,
  which only matters to a module with a relative `commands` and no baked tree.
- **Not bundled: `--bin`, which does not generate the entry.** An app that brings its own
  executable calls `main()` itself with the schema it exports, so there is no `compose()`
  to write the table in. `sigil build --bin` therefore does not settle its entries, and
  warns as it did before. `sigil check --bin <file>` is the same view (SIG-1043): it passes
  `ownBin` to the same `inspect()` and asks the same `assertBuildable()`, which moved to
  `commands/_inspect.ts` for the purpose, so a check says what the build will with the flag.
  Without it, a check reports an app as it would be built without one. The file is not read
  by a check; only whether there is one.
- **Pinned by** `test/extension-bundled.test.ts` in `packages/cli`, which builds an
  extension and a host, **deletes the extension's directory**, and runs the built app, and
  with Bun installed, or Node 25.5 or later, packages the host for this machine with each
  and runs the binary naming the extension; and by `test/build/bundled-extensions.test.ts` and the "a bundled sigil app"
  cases in `test/extensions/mount.test.ts`. Sabotaged by taking `...bundle(schema.extensions)`
  out of `compose()` (the generated-entry case and all four end-to-end cases), the
  `bundled.load` branch out of the mount (three cases), the `baseDir` requirement out of
  `resolution()` (the no-`baseDir` case), `settled` out of the relative check (two cases) and
  the `declared` match out of `bundle()` (the changed-entry case), the plain-object test out of
  `bundle()` (the `Map` case), `real()` out of the id (the two-spellings case), the
  `bundled:<id>` guard out of `mountExtension()` (the nested-bundle case), `ownBin` out of
  `inspect()` (the `--bin` case, which plans nothing under it), and `isFullyQualified()` back to
  `isAbsolute()` in `resolution()`, which takes the platform for that reason, and so does
  `baseDirIn()` now (SIG-1043: `extensionsIn()` and `commandExtensionsIn()` take `windows`, and
  `test/build/schema-extensions-basedir.test.ts` asks both answers on every OS).
- **A module the bundler imports from another drive or a UNC share is a `file:` URL (SIG-1043).**
  `moduleSpecifier()` wrote `D:/ext/index.js` when `relative()` came back absolute, which nobody
  had checked a bundler reads (and is a URL with the scheme `d:` to Node's loader, which does not
  read it: the generated entry is only the bundler's input, so the bundler is the one reader). It writes
  `file:///D:/ext/index.js`, or `file://host/share/ext/index.js`, through `pathToFileURL()` with
  `windows` set from the path functions it was given, which are a parameter so that the Windows
  answers are tested on every OS with `path.win32` (the cases are in
  `test/build/bundled-extensions.test.ts`). Unverified, and said so: rolldown resolving a `file:`
  specifier was measured on POSIX only (it does, to the same chunk as the path), and no Windows
  job builds an app whose extension is on another drive. A POSIX path never reaches the branch,
  since `relative()` is always relative there.

### A command's own `extensions` is read, and bundled, like the schema's (SIG-1033)

`Command.extensions` is the same declaration on a command, and the build read only the schema's:
a relative path in a command module got no warning and a literal sigil extension in one was not
bundled. A built command module is a chunk with no directory, so it fails where the schema's did.

- **What is read: a command module's default export, and the inline commands in it.** The
  module's own `extensions`, and those of the object literals in its `commands` literal, as deep as
  they go -- each is a map of its own, and `SchemaExtensions.command` is the names down to it (`[]`
  for the module's). The module is read the way the `desc` lift reads it, so a one-argument call
  over an object literal -- `command({ ... })` -- is the literal, where the schema's is not: that is
  how a command module is written, and a wrapper that changed `extensions` leaves the entry a mount
  through the `declared` guard below rather than bundling the wrong thing. A `commands` that is a path, a list or
  a literal a later spread may have replaced is not read. `readCommandExtensions(commands)` walks
  the resolved tree for its modules, once each, and a module that does not read is skipped, as the
  tree pass reported it first.
- **A command written inline in the _schema's_ `commands` is a placeholder, and is not read.**
  Its `extensions` is one of the properties a built app does not carry (SIG-320), and
  `discover.ts` already says so for it -- naming `extensions` among the rest. It now adds the
  advice it gives `options` and `run`: declare it in the command's module, which is read.
  Baking a placeholder's properties is SIG-320's, and this does not start it.
- **A module loaded from a file resolves a relative path against the directory it is in, and
  `baseDir` on it is not read; one a `load` imports does not.** That is what the runtime does:
  `initCommand()` gets `dirname(entryFile)` for a file, and an inline command inside it is given
  the same -- so a relative sigil extension in one is bundled with no `baseDir`, unlike the
  schema's. A module reached **only** through a placeholder's `load` has no file: the loader
  reads the `baseDir` the declaration sets, else the working directory. `ResolvedCommand.loaded`
  says which, `readCommandExtensions()` reads such a module with `loaded` and the base the
  schema's reader gives (`import.meta.dirname` or an absolute string), and the warning is
  `loadedAdvice()`'s. A module reached both ways is read as the file, which is the one answer a
  second reading of it would contradict.
- **It is written over the module's export, by wrapping the tree's `load`.** The generated
  tree's `load: () => import(...)` becomes `import(...).then((mod) => bundleCommand(mod,
  bundledIn[n]))` for a module with something bundled, and is untouched for the rest.
  `bundleCommand()` reads the `default` as `fetchModule()` does, copies it (`{ ...def }`, as the
  loader's own merge does, never writing to what the ESM loader shares with every importer) and
  writes the entries over the `extensions` it holds with the schema's own `bundle()`, so the
  `declared` match, the plain-object test and `BUNDLED` are one definition. The inline commands
  are walked by the names the reader recorded, and only where they are plain objects at run time. What is not
  an object is handed on for the loader to refuse in its own words. The entry's `compose()` is not
  involved: it writes the schema, and a command is not on it.
- **Per entry, not per key.** `settled` is a set of `settledKey()`s -- the file, the command, the
  position and the key -- where it was the keys: a schema and a command may both have a `hi`, and one
  being bundled must not silence the warning about the other. `planExtensions(app, commands)` and
  `checkRelativeExtensions(app, commands, settled, ownBin)` take the tree's commands and have no
  default for them, because a caller that forgot would read as an app with none. `ExtensionPlan`
  gained `commands: BundledCommand[]` (the module, and for each map in it `{ at, bundled }`) and
  `GenerateBinOptions` gained `commandExtensions`. `generateCommands()` takes them as a third
  argument and not as an option, since only the executable that defines `bundleCommand()` can
  print a tree that calls it.
- **An extension declared on a command takes the shared form too (SIG-1076).** `planExtensions()`
  chooses the form per entry with the schema's own `bundledIn()`, so a command's entry whose
  extension names a shared form and a satisfied peer range is bundled as `extension.shared.mjs`,
  and one that does not is the self-contained form, exactly as the schema's. What makes the shared
  form resolve to the host's copy is `bundle()`'s `scopes`, which takes the command sites'
  packages as well as the schema's: without them nothing redirects the shared form's
  `@ttylabs/sigil` imports to the host's copy, and the build fails with an unresolved import
  (measured, with the extension outside the host as an installed one is). Pinned by the "declared on a command's own
  extensions" cases in `test/extension-shared.test.ts`, for a command module and for an inline
  command in one.
- **The warning says the command's own thing.** A relative path in a command module is resolved
  from source against the directory its module is in, and built against the working directory --
  or the `baseDir` the command sets, which is `dist/chunks/` for `import.meta.dirname`. What it
  still reports is a Node program or an executable, which is never bundled, and every entry under
  `--bin`, which writes no entry to bundle into.
- **Pinned by** `test/build/schema-extensions.test.ts` (the reader, the spreads, and the export
  that was followed), `test/build/schema-module.test.ts` (`findSchema().export`),
  `test/build/bundled-extensions.test.ts` (the plan, the generated wrapper evaluated on its own) and
  `test/extension-bundled.test.ts`, which builds a host whose command and an inline command of its
  mount an extension, **deletes it**, and runs the built app. Sabotaged by taking `spelledKey()` out
  of `carries()` (six cases) and of `lacksKey()` (one), the followed export out of the reader (two),
  the file and the position out of `settledKey()` (one), `baseDir: dirname(parsed.file)` out of a
  command's map (six), `loaded` out of the reader (two), the `load` wrap out of the printed tree (two), the walk of the inline
  commands out of `bundleSite()` (two), the command modules out of `planExtensions()` in `bundle()`
  (one) and the tree out of `checkRelativeExtensions()` in `inspect()` (one).

### The shared form of an extension, and the runtime a host shares with it (SIG-1013)

`extension.mjs` carries its own copy of the runtime, so a host that bundles it holds two. A
second module, the **shared form**, is the same schema with `@ttylabs/sigil` and every subpath
of it left as an import, and a host that can supply a compatible runtime bundles that one.

- **A second key beside the first, and the first stays required and self-contained.**
  `"sigil": { "extension": "./dist/extension.mjs", "shared": "./dist/extension.shared.mjs" }`.
  Every host can mount `extension`, whatever its version and whether it is built, packaged or
  run from source; `shared` is used only where sharing is possible and never replaces it, so a
  mismatch costs a second runtime and is **never an error**. Refused: one file with the runtime
  external, which needs it installed beside the extension and a built host has none to give
  (SIG-997 is therefore not a dependency of this), and an `exports` condition, which is a
  second place to look when hosts read the `sigil` key. `inspectExtension()` is the one place
  the key is read: `ExtensionProgram.shared` and `.peer`.
- **A `shared` that cannot be used is left out, with no error.** It is read only for a file that
  is there and **inside the package**: a host shares its runtime with the modules under the
  package's directory and no others, so one outside it would be imported with nothing to share.
  A **link** is the other half of that: a `shared` whose real path is outside the package's real
  path (a `dist` linked from elsewhere) is left out too, because the bundler names its modules by
  real path and none would be in the plugin's scope -- an error where a mismatch must be a second
  runtime. An extension is not refused for a bad `shared`; `sigil check` and `sigil build` are what tell
  its author.
- **The range is `peerDependencies["@ttylabs/sigil"]` and nothing else.** "I need the host to
  provide this" is what a peer dependency says, and a `dependencies` entry would ask for a copy
  beside the extension, which the shared form exists to avoid. No range, or one `isRange()` does
  not read, and the host never shares. The check is `satisfies()` in `install/range.ts`, one
  line over `maxSatisfying()` so that the two cannot disagree about a range (a pre-release is
  allowed only where the range wrote one), exported from `@ttylabs/sigil/extensions/install`
  with `isRange()` -- the subpath the installer's own semver already lives on.
  `sigil new` writes `^<version>` of the version it scaffolds with, so a 0.x minor bump is a
  mismatch by default (at 0.0.x, every patch release), and keeps `dependencies` exact beside it.
- **The host's version is the one its bundle inlines, found the way the bundler finds it.**
  `runtimeVersion()` walks up from the app for the nearest `node_modules/@ttylabs/sigil` and
  reads its manifest. `require.resolve()` was the first answer and is wrong: it also reads
  `NODE_PATH`, which pnpm sets to its store, so it could name a copy the bundler never looks at.
  A version it cannot read is a mismatch. **A mismatch is not reported**, because it is meant to
  be an ordinary outcome and a warning on it would be noise on every host built against another
  minor.
  **The limit:** the walk starts at the app root, and the plugin resolves from the generated entry
  under `node_modules/.sigil/`, while the host's own sources resolve from the file that imports
  the runtime. A `node_modules/@ttylabs/sigil` strictly under the source tree, at a version other
  than the one at or above the app root, is a copy the host's `src` inlines and this never reads, so
  the range would be checked against, and the extension pointed at, the other one. Not handled, and
  not an installable layout (a package manager puts the one copy at the root or above); the cost
  is two runtimes in one bundle, which a mismatch was always allowed to cost.
- **`sigil build` writes the shared form in a second pass, not a third entry.** `external` is
  the whole bundle's, so one graph cannot hold the runtime inlined for the executable and left
  out for the module. `bundleApp({ shared: true })` is the same function over the same app with
  the runtime added to `external`, one entry, `extension.shared.mjs`; it is given no
  `beforeWrite` -- where the output directory is emptied, which the first pass did -- and no
  update check. Chunks are content-hashed, so the two passes' chunks coexist in `chunks/`, and one with no
  runtime in it is the same bytes under the same name in both (the size table lists it once). A
  pass that fails after the write unwinds what it wrote, which can include such a chunk the first
  pass needs; it is not expected, since the second runs the same plugins over the same source
  and the gates the first passed. Written whenever `sigil.shared` is a path and `sigil.extension` is there;
  a key naming another file is a warning and the file is still `extension.shared.mjs`.
- **A host that bundles an extension resolves the shared form's runtime imports to its own copy,
  scoped to the extension's directory.** `sigil:shared-runtime` in `bundle.ts` answers
  `@ttylabs/sigil` and `@ttylabs/sigil/*` for an importer under that directory by resolving the
  specifier **from the generated entry**, which is where the app's own copy is found; everything
  else resolves as it always did, and an extension that did not qualify is not in the scope and
  keeps its own copy. The directory is asked as written **and as the file system resolves it**,
  because the bundler names a module by its real path and a linked extension would otherwise
  fall outside it (measured: the link case fails without it).
  The importer is asked as the bundler spelled it **and** as the file system does as well: all
  three Windows jobs failed the link case on the first push, with the importer in `real/` and
  the directory's real path not containing it, which is the spelling of one path (a junction
  keeps the target as written, `RUNNER~1` for the runner's temp directory, where the kernel says
  the long form). That is the reading the fix rests on, and only a Windows run can confirm it. Its tests put the extension
  **outside** the host: beside it, `@ttylabs/sigil` is found by walking up to the host's own
  `node_modules` and the plugin is vacuous -- only the link case failed with it removed.
  `BundledExtension.module` is the form imported, `.scope` is set only when it is the shared
  one, and `.id` is still the digest of the **self-contained** module, so a directory has one id
  whichever form is bundled and the cycle guard cannot tell them apart.
- **An extension a command declares is bundled in the shared form too, and scoped the same way.**
  `bundle()` adds the packages of `plan.commands`' sites to `scopes` beside `plan.bundled`'s
  (SIG-1033 met this entry in `planExtensions()` and `bundle()`; SIG-1076 pinned it). Taking the
  command sites out of `scopes` fails the one-runtime cases for a command and an inline command,
  the mixed case and the link case, and leaves every schema case passing.
  Both link cases, the schema's and the command's, run the built app with the extension's
  directory gone, because one copy is also what a host holds when nothing was bundled
  (SIG-1081): a build that bundles nothing for a linked extension passes the count and fails
  on the run, with the extension reported as not found.
- **One runtime, measured.** A string only the runtime holds (`FORCE_COLOR`) is counted in the
  host's output: two with the self-contained form, one with the shared form, two again with a
  range that is not satisfied, and two with one extension that shares and one that cannot.
- **The run-time half (SIG-1049): `module.registerHooks()`, scoped to the extension.** A host
  that mounts a sigil extension **from disk** loads its `sigil.shared` form, in place of
  `extension`, when all of these hold, and otherwise loads `extension` exactly as before.
  `importFromDisk()` in `extension.ts` asks and `share.ts` answers, behind a dynamic `import()`
  so an app whose extensions ship no shared form never loads it:
  - the extension names `sigil.shared` (a file inside the package) and a
    `peerDependencies["@ttylabs/sigil"]`, which `inspectExtension()` read;
  - **the host's runtime is a package on disk**: `hostRuntime()` takes the nearest
    `package.json` above `share.ts` itself and requires it to be `@ttylabs/sigil`'s, and its
    `version` is the host's version. A host built by `sigil build` has the runtime bundled
    and tree-shaken into its own chunks, so the nearest manifest is the app's and there is
    **nothing to resolve to**: it is `undefined` and the extension is loaded as before, never
    guessed at as some other copy on disk. What shares is a host run from source or one that
    depends on the package unbundled;
  - `satisfies(host version, peer)`, the build's own check. **`workspace:*`, `catalog:` and any
    range `isRange()` does not read refuse to share**, not parsed and not guessed, and the
    fallback is logged under `DEBUG=sigil:extensions` and not reported otherwise (a mismatch is
    an ordinary outcome, as it is for the build);
  - `module.registerHooks` is a function. It is synchronous and in-thread, on every Node this
    package supports. **Bun has none** (measured: `typeof registerHooks` is `undefined` under
    1.4), so a Bun host, packaged or not, falls back to `extension`; there is no failure to
    catch there, and the `try` around the call is for a runtime that has it and refuses.
- **The hook answers one question for one set of importers.** One `resolve` hook is registered,
  once, for the process; a specifier that is `@ttylabs/sigil` or a subpath of it, asked by a
  file inside the package directory of an extension that was shared, is resolved with the
  host's own `package.json` as its parent (so by the `exports` the host's package gives it);
  every other specifier and every other importer goes to the resolution that was there. The
  scope is the directory as written and as the file system resolves it (a module is named by
  its real path, and `/var` is `/private/var` on a Mac before any link is involved); the
  loader names an importer by its real path, so it is asked as it comes. **A `node_modules` below the
  extension's directory is not the extension**: a dependency installed for it asks for the
  runtime as its own manifest says, and the build's plugin has no such exclusion, which is the
  one place the two differ and costs the build nothing it did not already do. The scope is the whole
  package directory and not the shared form's own graph, because a file cannot be told apart by
  what loaded it, so it also covers `extension.mjs`: **a shared form that fails to import takes
  its directory back out** (`unshare()`), because a hand-written or unbuilt `extension.mjs`
  that imports the runtime asks for its own copy, and giving it the host's -- the copy the shared
  form just failed against -- would break the fallback where its own copy would have worked
  (found in review; one case in `extension-shared-runtime.test.ts`).
- **A shared form that fails to _import_ falls back; one that fails to _run_ does not.** A
  copy of the runtime without a subpath the form asked for is a link error, and a shared form
  that throws as it evaluates is the same to a host: `extension` is always there, so the
  import is tried again with it and the reason is logged. Only the import is retried. What
  the schema does once loaded -- a function it exports, a promise it returns -- is the
  extension's own code, and running it twice because the first answer was unwelcome would be
  a second run of something with side effects. A bad result of that kind is the
  `ExtensionError` it always was. This is the "never breaks the app" rule applied to the form
  and not a new mechanism. The import
  is not undone: ESM caches a module's evaluation, so a chunk both forms import that throws as
  the shared form evaluates it throws the same way for the fallback, and a top-level side effect
  of the shared graph that ran before the throw has happened. Neither is reachable from a built
  extension, whose runtime-free chunks behave the same in both forms.
- **Limits.** The version read is the host's package's own, not the bundler's walk
  (`runtimeVersion()` in the build): they answer different questions -- which copy a build
  inlines, and which copy is running -- and share no code beyond reading a `version`. The nested
  `node_modules/@ttylabs/sigil` layout of the build half (above) is not a run-time concern:
  the running copy is the one the process loaded. A host whose copy lacks a subpath the shared form imports gets the unresolved-import
  error from the build, which is the extension's range failing to promise what it should have,
  and the fallback at run time. An `.npmrc`-supplied range is a peer range
  the manifest holds as the literal text, which is not a range and falls back.
- **Pinned by** `test/extension-shared-runtime.test.ts` in `packages/cli`: a **spawned** host,
  an extension written by hand in a directory with no `node_modules` above it, and the
  claim measured -- the extension's `import * as runtime from '@ttylabs/sigil'` is the host's
  own namespace object (`===`), which is one runtime and not two that look alike. Also an
  unsatisfied, a `workspace:*` and a non-range peer, no range and no `shared` key, a shared form
  with a missing subpath and one that throws, a linked extension, importers outside the
  extension (a file elsewhere, and a dependency in the extension's own `node_modules`) which
  must still fail to resolve the runtime, a Bun host, and a **built** host, which loads the
  self-contained form. `test/extensions/share.test.ts` in `packages/sigil` is the decision
  (`hostRuntime()`, `chooseShared()`). Sabotaged: the redirect (two cases), the scope check, the
  `node_modules` exclusion, the real path in the scope (three, on a Mac, because of `/var`), the
  fallback `try` (two), `satisfies()` (three), and `hostRuntime()` taking any package (the unit
  case; the built-host case cannot see it, since the import fails and falls back anyway), and
  `unshare()` (the fallback keeps its own copy of the runtime).
- **Pinned by** `test/extension-shared.test.ts` in `packages/cli` (the build, the one-runtime
  count, the fallbacks, the link and the warnings), `test/build/bundled-extensions.test.ts`
  (which form is chosen and the version read), the "shared form" cases in
  `test/extensions/manifest.test.ts` and `satisfies()` in `install/range.test.ts`. Sabotaged by
  removing the plugin (three end-to-end cases), the real path from its scope (the link and two
  more), the runtime from `external` (the form still holds a runtime, four cases), the second
  pass from the command, `satisfies()` for `true` (both fallback cases), the `isInside()` of the
  package (the outside file) and the `wantsExtension()` half of `wantsShared()`.

- **The warning for a missing peer range names npm, and does not move the range (SIG-1113).**
  `sigil new` writes `@ttylabs/sigil` in `dependencies` (exact) and in `peerDependencies`
  (`^<version>`), and an ordinary `npm install @ttylabs/sigil@<x>` prints `Removing
  peerDependencies.@ttylabs/sigil in favor of dependencies.@ttylabs/sigil` and deletes the
  range -- reproduced with a scratch cache, against `{"dependencies":{"@ttylabs/sigil":"0.0.1"},
  "peerDependencies":{"@ttylabs/sigil":"^0.0.1"}}`, npm 11.21.3. From then on every `sigil build`
  and `sigil check` warned that `sigil.shared` is `declared without a range`, and nothing said why
  it was missing. The warning now says, when `@ttylabs/sigil` is in `dependencies` and there is
  **no** `peerDependencies` entry for it: that this is what the upgrade leaves, quoting npm's line,
  and the exact line to put back, `^` of the version installed for the app (`runtimeVersion()`,
  the one definition of which copy), or `^<version>` where none can be read. A range that is
  present and unreadable, and a runtime that is only a `devDependency`, get the plain sentence,
  since npm did not take either. The range is still in both places on purpose and the scaffold
  still writes both: where a peer range lives for an app that also depends on the runtime is the
  decision above, and a warning is the cheapest thing that makes its cost legible. The scaffold's
  README and the agent block (`docs/agents.md`) say the same in a sentence. `when npm took the
  peer range` in `packages/cli/test/extension-shared.test.ts`; sabotaged by making the helper
  return nothing, which fails the first case.
