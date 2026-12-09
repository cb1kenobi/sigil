# `packages/sigil/src/extensions/install` — deliberate decisions

These are the decisions about this directory. Claude Code loads this file when
it works with files here; other agents should read it before changing anything
in this area. The root [`AGENTS.md`](../../../../../AGENTS.md) holds the rules
that apply everywhere and still applies in full.

This is the **install** half of SIG-146 (SIG-993). The mount half -- reading
what an installer wrote, and running it -- is `src/extensions/` beside this
directory, which has its own file.

## Deliberate decisions — do not "fix" these

### An extension installer: sources, a store, and a tar reader of our own

`installExtension(source, { dir })` puts an extension under `dir` and writes its
record; `linkExtension()` and `uninstallExtension()` are the other two. The
record is `<dir>/<mount>/extension.json`, in the format `@ttylabs/sigil/extensions`
declares as `ExtensionRecord` and reads with `installedExtensions()`. Nothing is added to an app automatically.

- **Its own subpath, and the mount path never imports it.**
  `@ttylabs/sigil/extensions/install` is a subpath of its own so that mounting
  an extension -- `@ttylabs/sigil/extensions` -- loads no fetch, no tar reader
  and no zlib. The three functions in `index.ts` are `async` already, so each is
  a one-line wrapper that `import()`s `install.ts` when called: the cost of
  loading the installer is paid by the first install and never by a program that
  only mounts the commands. `extensionsCommand()`'s `run`s do the same, which is
  the ticket's own sentence. What loads at import is the commands and the
  download kernel, about 8 KB; `test/extensions/install/dist.test.ts` reads
  `dist/` for the property -- it holds no tar reader, no zlib and no store in the
  static graph, and the installer is one `import()` away -- and
  `test/dist.test.ts` holds the size. A static `import './install.js'` in
  `index.ts` is the one-line change that breaks it, and was sabotaged to prove
  the tests say so. (A bare side-effect import is **not** that change: the
  package is `sideEffects: false` and the bundler drops it, which is a reason to
  sabotage with a real use.)

- **A source is read in an order that is the whole rule.** `source.ts`:
  1. A drive letter or a UNC path, **before any URL is parsed** --
     `new URL('C:\\x')` is a good URL whose scheme is `c:`. Then anything
     starting with `.`, `/`, `\` or `~`, and a `file:` URL, which goes through
     `fileURLToPath()` and nothing else: slicing the scheme off turns
     `file:///C:/x` into `/C:/x`. A plain path and a `file://` URL are both
     accepted for everything local, because both were asked for.
  2. An `https://` URL. `http://` is refused, because what verifies a download
     is read over the same channel as the download.
  3. A name ending in `.tgz` that has no scheme -- a file.
  4. Anything with a scheme left (`git+https://`, `github:u/r`, `ssh://`) is
     refused as a git source, which is a follow-up (SIG-996).
  5. Otherwise an npm name, with an optional `@version`, tag or range.

  Bare `foo` is therefore always an npm name and never a relative directory:
  `./foo` is how a directory is named, which is npm's own rule. The Windows
  spellings are tested on every platform -- `parseSource()` takes a `windows`
  option for the `file:` reading -- since which spelling it is has nothing to do
  with the machine the test runs on.

- **A directory is linked, a file is extracted.** A linked extension is recorded
  with its absolute path and used in place: no copy and no symbolic link, so an
  edit in the directory is live and `uninstallExtension()` removes the record and
  **never the directory**. Any other local file is read as a tarball, gzipped or
  not by its first two bytes, whatever its name. A local **file that is not an
  archive** is refused by the tar reader's own "not a tar archive", which is the
  one message for it rather than a second check of the name.

- **A tar reader of our own, because of what the system's would do.** `tar.ts`
  reads ustar and pax over `node:zlib`, on the precedent of `src/png/`. The first
  reason is _which_ `tar`: Git's GNU tar is first on `PATH` on a Windows machine
  with Git, and it reads `C:\...` as a remote host. The second is what any `tar`
  does with an archive nobody vouched for, which is everything an `https://` URL
  without an integrity is: it writes a symbolic link and then writes through it.
  The reader refuses, before a byte is written: a symbolic link, a hard link, a
  device or a pipe, an entry type it does not know, an absolute path, a `..`
  segment, a backslash (a separator on one platform and a letter on another), a
  `:` in any segment (a drive, or an NTFS stream), a control character, and the
  names Windows will not write as spelled (`con`, `nul`, `com1`... and a name
  ending in a dot or a space). The last two are refused **on every platform**:
  an extension installed on a Mac and copied to a PC is the same extension.
  `isInside()` is asked again of every path written, which is the claim about
  where a write lands rather than about what a path can say.

  What it reads: the ustar name and prefix, the pax `path` and `size` for the
  entry that follows, and GNU's long-name record. A pax **global** header is
  skipped, since one that renames every entry is no archive anyone built on
  purpose. A file's mode keeps only whether anybody may execute it (`0o755` or
  `0o644`), so a setuid bit is not something an extension is given. It is bounded
  too: 512 MiB inflated (`maxOutputLength`, so a gzip bomb is refused without
  being inflated), 50,000 entries, and 128 MiB over the wire.

- **The wrapping directory is stripped by rule, not by name.** npm's tarballs
  hold `package/...` and a GitHub one holds `<repo>-<sha>/...`. It is taken off
  when **every** entry sits under one directory and nothing sits at the root, so
  a package with a `package.json` at its root, and a single top-level directory
  of its own, keeps it.

- **Layout: `<dir>/<mount>/<version>/`, and no shared index.** One record per
  extension, so two installs of different extensions never race on a file. An
  upgrade extracts into a scratch directory under `<dir>` (`.partial-*`),
  checks it, moves it to `<mount>/<version>/`, **then** rewrites the record
  atomically (`writeAtomic()`), **then** removes whatever else is in the mount's
  directory. So at every instant the record names a directory that is whole, and
  a process that dies between any two steps leaves an extension that works and, at
  worst, a directory nothing names. `test/extensions/install/order.test.ts`
  observes the store at the instant the record is written.

  A reinstall of the version that is current is extracted beside it as
  `<version>.1`, `.2` and so on, because `path` is relative and arbitrary: the
  record only moves once the new copy is whole, and the old one is swept after.
  What cannot be removed (Windows, an executable still running) is left and swept
  by the next install **under that name**, on the precedent of `runtimes.ts`'s
  `sweep()`; a `.partial-*` directory an hour old is swept by any install, since
  Ctrl-C ends node without running a `finally`. Two installs of the **same**
  mount at once are not locked: the last record wins and the other's directory is
  swept by the next install. Recorded rather than fixed, because a lock file is
  the shared state the layout exists to avoid.

- **A name taken by the same package is an upgrade; by another is refused.**
  "A name already taken is refused, unless `--force`" is read as being about a
  _different_ extension, since an upgrade has to be possible without it and "taken
  by" is what the record's `name` says. A directory with no record, or a record
  that is unusable, is not taken: the installer wrote it and may replace it.
  (A decision to confirm.)

- **The mount is the package name with its scope removed, and a plainer word
  than a route may be.** It is a directory on every platform as well as a command
  name, so the rule is the intersection: letters, numbers and `. _ ~ -`,
  starting with a letter or a number, not ending in a dot, and not a Windows
  device name. `--name` is the way to a different one, and the message says so.
  `assertMount()` is asked of every name before it joins a path, `uninstall`'s
  and `list`'s included, so `..` and `a/b` cannot name anything.

- **The version is `package.json`'s, or a hash of the bytes.** A package with
  none -- a tarball somebody packed by hand -- is `sha256-<12 hex>` of the
  tarball, so the same bytes are the same name. A version that is there and
  cannot be a directory name (`../x`) is **refused and not repaired**. A link
  records `unknown` when the package has no version, because the field is always
  a string.

- **v1 installs only what needs no install step.** A package whose
  `dependencies` are not already inside it (`node_modules/<name>/package.json`)
  is refused with a message saying why; a built extension has none, since
  `sigil build` bundles them in. Install scripts are never run, because nothing
  is. Git sources (SIG-996) and dependencies (SIG-997) are follow-ups. A **link**
  is not checked: it is used where it is, and a workspace package's dependencies
  legitimately live in a parent's `node_modules`.

- **The kind is the mount's answer, asked rather than decided again.**
  `package.ts`'s `kindOf()` calls `inspectExtension()` from
  `@ttylabs/sigil/extensions`, which is what the host mounts by: the record says
  the kind, and an installer recording one kind while the host mounted another
  would be telling `list` something false. It was a copy of the mount's rule while
  the two were separate branches, and the copy is gone, with `unscoped()` taken
  from `routes.ts` the same way. What the installer adds is the one check a mount
  does not make: the module or the `bin` has to be **inside** the package, since a
  stored package that runs a file outside itself is not one complete directory. A
  file the manifest names that is not there is refused by the mount's own check,
  at install rather than when argv names the extension. The messages are the
  mount's, so an install and a mount refuse one package in the same words.

- **The record's types are the mount's.** `ExtensionRecord`, `ExtensionSource` and
  `ExtensionKind` are declared once, in `src/extensions/`, and exported from
  `@ttylabs/sigil/extensions`; this subpath exports only what is its own,
  `InstalledExtension` and `InstallOptions`, so one type has one import path.

- **What is verified.** An npm install is **always** verified, against
  `dist.integrity`, and a version with no integrity (an old package with only a
  `sha1`) is refused rather than checked against something forgeable. An https
  URL is verified when `--integrity` is given and is otherwise installed with a
  warning -- printed by the **command**, to stderr, and visible to a library
  caller as `record.source.integrity` being absent, which is also what `list`
  shows as `(unverified)`. `--integrity` on a file is checked the same way. On an
  npm package it must agree with the registry, and on a directory it is refused,
  since a directory has nothing to verify. The digest is checked **before** the
  archive is parsed. `sha1` is never read.

- **npm: a packument, and a subset of semver written down.** The abbreviated
  packument (`Accept: application/vnd.npm.install-v1+json`) comes from
  `packumentURL()` beside `distTagsURL()` in `updates/registry.ts`, which encodes
  a scoped name's `/` the same way. A spec is tried as empty (the `latest` tag),
  an exact version the package has, a dist-tag, then a range. `range.ts` reads
  `^`, `~`, `x`, `*`, `>= > <= < =`, whitespace for "and", `||` and a hyphen
  range, with npm's pre-release rule (only where the range wrote one on the same
  `major.minor.patch`) and the update check's `isNewer()` for ordering. Anything
  else is "no version matches", not a guess. Which registry is asked is
  "Which npm registry an install asks" below.

- **What a review round found, and what is deliberate in it.** An archive's
  `._*` members -- the AppleDouble files bsdtar writes beside anything with an
  extended attribute -- are left out rather than refused: a root-level `._pkg`
  stopped the wrapper being found and `._.` is a name Windows refuses, so an
  archive anybody packed on a Mac was one the reader could not install. An
  archive that is empty, or that ends without its zero block (cut at a block
  boundary, or in a header), is refused rather than read as fewer files.
  `--integrity` on an npm install is compared with the registry's only when both
  name one algorithm; a digest by another is asked of the downloaded bytes,
  which the registry's is checked against as well. `uninstallExtension()` fails
  when the **record** cannot be removed -- until it is gone the extension is
  installed -- and is best effort only for the files after it. A refusal about
  an archive names "the package" and never the scratch directory it was
  unpacked in. A `file:` URL is absolute (`file:///x`); `file:./x` is refused
  rather than read as `/x`. A version is held to the mount's reserved-name rule
  as well as to its characters, and a link inside its own mount is refused
  because the store cleans that directory. The reserved names are one pattern in
  `names.ts`, which neither `tar.ts` nor `store.ts` can import from the other:
  the mounted command's static graph holds one and not the other. Not done, and
  not an oversight: `list` pads by `.length` because `width/` would put a
  Unicode table in the mount path's graph; the recorded URL is stored as given,
  userinfo included.

### The download kernel, shared with `sigil package`

`download.ts` is what `packages/cli/src/build/runtimes.ts` and the installer both
do the same way, moved here so that it is one definition across packages: a
timed `fetch` with a redirect policy, and subresource integrity.

- **`timedFetch(url, { redirect, timeout, headers })` is https only.** A URL that
  is not is refused before the network is asked, by the one function both callers
  go through. `redirect: 'error'` is `fetch`'s own, which is what `sigil package`
  uses for origins that serve their files directly -- unlike an installer, which
  must follow, because a GitHub release URL always redirects. `follow` checks the
  **final** `response.url` and refuses one that left https: a hop that had
  already been requested is not undone, which is acceptable for a `GET` with no
  credentials, and a manual redirect loop would be a mechanism for it.

- **Body reading stayed in each caller, with one exception.** `runtimes.ts` reads
  `arrayBuffer()` and `text()` and its tests stub `fetch` with objects that have
  neither `headers` nor a `body`; moving that read would have meant changing what
  they stub. `readBody()` is the installer's, a streaming read with a limit, and
  tolerates a response with no headers.

- **`parseIntegrity()` takes the strongest algorithm present and refuses a
  wrong-length digest.** `sha512`, `sha384`, `sha256`; the option suffix after a
  `?` is ignored; `sha1` and anything else is not read. `runtimes.ts` passes
  `['sha512']`, which is all it has ever accepted from npm, so switching it to
  the shared reader changed nothing it accepts.

### `extensionsCommand()`: install, link, list and uninstall

`extensionsCommand({ dir })` is one command with four under it, which an app
mounts explicitly. `dir` is the same directory `installedExtensions()` is asked
about; where it is, is the app's.

- **`list` reports what is wrong with a record, and what the mount skipped.**
  The record-level problems are the installer's to see: a record that is not
  JSON, one whose format is not 1, one whose files or linked directory are gone.
  A mount-level skip -- a name an app's own command has, one that is reserved, a
  path that cannot be read -- is the mount's, and `list` reads it with
  `skippedExtensions(state)`, so it is the run's own tree that is reported. A
  skip under a mount the store holds is that row's problem, unless the record
  already has one; a skip with no record -- an extension the app declared itself
  -- is a row of its own, kind `unknown`, with the declared path as its source,
  because `list` is the one place a person asks why an extension is not there.
  The mount path is `import()`ed by `list`'s `run`, so the commands still load
  nothing of it at import.

- **`list` is `format: true`.** The human table is drawn only when no format was
  selected, which is the rule `state.format` exists for, and the rows are
  returned either way: `--json` is `{ "extensions": [...] }`. Everything a record
  holds is escaped before it is printed, since it is text from the network or a
  manifest.

- **Output goes through `writeOut()`, and the unverified warning to stderr.** So
  `main()`'s stream guard and its short-write loop cover them, and a pipe gets
  clean data.

- **`options: {}` on `uninstall` is not decoration.** A command declared with
  `command()` and no `options` infers its `argv` wide, so `argv.mount` is
  `unknown`; spelling the empty options out is what narrows it.

### Which npm registry an install asks: the environment and an option, and nothing that authenticates (SIG-1005)

`registry.ts`'s `registryFor(name, registry?, env?)` is the one place that decides,
and `resolvePackage()` is handed the answer rather than reading anything itself.

- **The order is the option, the scope, the general variable, npm's.** The
  `registry` an install was given (`InstallOptions.registry`); then
  `npm_config_@scope:registry` for a scoped package; then `npm_config_registry`
  (or `NPM_CONFIG_REGISTRY`); then `https://registry.npmjs.org`. The option is
  first and applies to **every** npm package, scoped or not, because a caller who
  said exactly where has said where. That differs from npm, where a scoped
  setting outranks `--registry` whatever layer it came from; an app's own code
  being overruled by a variable in somebody's shell is the worse surprise of the
  two. (A decision to confirm.) (`--registry` on `install` is that
  option, see "A `--registry` flag" below.)
- **The variable is read the way npm reads it.** The prefix is matched in either
  case, an empty value is **unset** (which is npm's rule and this file's rule for
  every environment variable), and the name after the prefix is lower-cased with
  an underscore past the first character read as a dash -- so
  `npm_config_@my_scope:registry` is the setting `@my-scope:registry`. Only the
  variable goes through that, as in npm; the package's scope is looked up as
  written, so that variable applies to `@my-scope/x` and **not** to `@my_scope/x`
  (which cannot be set from the environment at all, which is npm's limit too).
  A scope is never a prefix of another (`@acme` and `@acme-corp`). When `npm_config_registry` and
  `NPM_CONFIG_REGISTRY` are both set the lower-case one wins, which is the one
  npm itself writes. (npm's own reader keeps whichever `Object.entries` yields
  last; a rule that does not depend on insertion order was preferred, and both
  spellings being set is a mistake either way.) What launches the app decides what it has, and
  it was measured rather than assumed: `npm run` (npm 11) exports the general
  `registry` from a `.npmrc` as `npm_config_registry` but **never a scoped one**
  (`@npmcli/config` drops any key that starts with `@`), and `pnpm run` (pnpm 12)
  exports no registry at all. So the scoped variable is one somebody sets on
  purpose. `@` and `:` are not legal in a POSIX shell variable name, so it is
  written `env 'npm_config_@acme:registry=https://...' mycli ...` there (a plain
  `VAR=x cmd` and `export` both fail), or set by the parent process that spawns
  the app; the `registry` option is the way that needs no shell. That is a real
  limit and the reason `--registry` exists (SIG-1018).
- **A value is https, with no credentials, no query and no fragment, and is
  never printed.** `http://` is refused for the reason `parseSource()` gives an
  `http://` URL: the registry says what a tarball hashes to, so one read in the
  clear verifies nothing. Userinfo is refused by SIG-1004's rule -- credentials
  do not belong in a URL -- and the message names **where the value came from**
  (`npm_config_registry`, `the registry option (--registry)`) and never what it was, because
  what is wrong with it may be a password and an error is printed, logged and
  pasted. A path is kept (`https://host/artifactory/api/npm/npm`) and trailing
  slashes are dropped, since `pnpm` exports the default with one. A bad value is
  refused when an npm package is installed and **not** for a path or a URL, which
  no registry is asked about, so a stale variable cannot break `install ./x`.
- **A scope's variable for another scope is not this install's to read.** Only
  the setting that applies is looked at, so a broken `npm_config_@other:registry`
  does not refuse an install of `@acme/x`.
- **`.npmrc` files and auth tokens are not read. Not done, and not an oversight.**
  A token is a credential, and where one ends up -- the request header, the
  record, a message, a redirect to another host -- is the question SIG-1004 asks
  of a URL; it wants an answer of its own rather than one made up here. So a
  registry that answers `401` or `403` is told, in the message, that credentials
  are not read and that a downloaded file can be installed instead, which is
  the thing that works. Follow-ups: `.npmrc` (user, project and global, and the
  `${VAR}` expansion in it), `//host/:_authToken`, and whether the record should
  remember the registry an upgrade has to go back to -- it does not today: a
  record keeps the spec and the integrity, and an install reads the environment
  afresh.
- **The tarball URL is whatever the packument says.** npm's own
  `replace-registry-host` rewrites a `registry.npmjs.org` tarball URL to the
  configured registry's host, for a mirror that returns the upstream addresses
  unchanged; that is not done, so such a mirror's tarballs are fetched from npm
  directly. The integrity is the registry's either way. A follow-up.
- **An accepted registry is printed.** The refused value is never echoed, but an
  accepted one is named in the messages that need it (a 404, a 401, "could not
  reach"). Userinfo is refused, so what is left to leak is a token written into
  the **path**, which is uncommon and which the same rule cannot catch.
- **`new URL()`'s normalisation is accepted.** `https:host.test`, `https://0x7f.1`
  and `..` segments are read as the URL parser reads them; https and a host are
  enforced on the parsed result, which is the claim that matters.
- **Tests start from no `npm_config_*` at all** (`withoutNpmConfig()` in the
  helpers): a variable set in a shell, or exported by `npm`, would otherwise be
  asked by a test that asserts the address of the default registry. The message for a registry that is not npm
  names it (`The registry https://acme.test/npm has no package called x.`); the
  default's wording is unchanged.

### A `--registry` flag on `extensions install` is the API option, and nothing more (SIG-1018)

`--registry [url]` on `install` passes straight to `installExtension({ registry })`.
Nothing about it is the flag's own: the ranking, the validation and the refusal text
are `registryFor()`'s, so the command has no second rule to keep in step.

- **It outranks the scoped variable, as the option does.** npm lets a scoped setting
  beat `--registry`; SIG-1005 put the option first and a flag is the option said at
  a prompt. Somebody who typed where to look has said where, and a variable left in
  their shell by something else is the worse surprise. (A decision to confirm.)
- **It applies to the package being installed and to nothing else**, which is a
  property of the installer rather than of the flag: one package per run, and no
  dependencies are fetched (SIG-997, which would run a package manager for a
  package's own dependencies, has not merged). Whether the flag should reach that
  child -- as `--registry` on its command line or `npm_config_registry` in its
  environment -- is the question that PR owes an answer to, and is a follow-up here.
- **A path or a URL is never asked of a registry, so the flag is accepted and
  ignored for one**, the rule a bad `npm_config_registry` already follows: it is
  not read where nothing would use it. Refusing it there would make `--registry` a
  flag whose validity depends on a source the user may not have classified.
- **A value the flag was given is validated by the same function as the option**,
  and the message names `the registry option (--registry)` -- one label for both,
  since a code caller and a person at a prompt reach the same line, and a label per
  caller would need the installer to be told who is asking. It never echoes the
  value. `--registry=` is a value (`''`) and is refused as not a URL, where an
  empty **variable** is read as unset: a flag somebody typed is not a variable left
  blank. A bare `--registry` is `Missing value for option --registry`, as for every
  option that takes one.
- **Completion and help need nothing**: both are generated from the command's
  options. The surface snapshot (`packages/cli/command-surface.json`) describes the
  toolchain and holds no `extensions` command, so there is nothing to refresh.
