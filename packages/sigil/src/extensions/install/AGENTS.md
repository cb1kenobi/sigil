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
     starting with `.`, `/` or `\`, `~`, `~/` or `~\` (`~user` is refused here, before
     the `file:` and `.tgz` rules), and a `file:` URL, which goes through
     `fileURLToPath()` and nothing else: slicing the scheme off turns
     `file:///C:/x` into `/C:/x`. A plain path and a `file://` URL are both
     accepted for everything local, because both were asked for.
  2. An `https://` URL. `http://` is refused, because what verifies a download
     is read over the same channel as the download.
  3. A name ending in `.tgz` that has no scheme -- a file.
  4. A git source (SIG-996, below): `github:u/r`, `git+https://`, `git+ssh://`,
     `git+file://`, `git://` and `git@host:path`, each with an optional `#ref`. Any
     other scheme (`ssh://`, `ftp://`) is refused, naming what is read. `npm:` is
     not a scheme in that sense and is read below (SIG-1006).
  5. A bare `owner/repo`, which is GitHub as npm reads it, after the `.tgz` rule so
     `a/b.tgz` is still a file.
  6. Otherwise an npm name, with an optional `@version`, tag or range. `~user`
     is refused first (SIG-1006, below).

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
  where a write lands rather than about what a path can say. It is the one in
  `@ttylabs/sigil/paths` that `sigil build` asks too (SIG-1008), which is
  strict -- the directory is not inside itself, so extraction no longer adds
  `target === into` -- and which reads `..foo` as a child where the installer's
  own copy took it for a climb. `link()` is the one caller that wants the mount
  directory counted as well, since it is swept as a whole, and it says so with
  a `relative()` of its own beside the call.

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
  mount at once take a lock first (SIG-1007, below).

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

- **Dependencies are installed by a package manager, and only when they are not
  already there** (SIG-997, below). It used to refuse a package whose
  `dependencies` were not inside it; that refusal is gone and `dependencies.ts`
  replaced it. Install scripts are still not run unless `--allow-scripts` is passed (SIG-1045). Git sources (SIG-996) are
  below. A **link** is not checked: it is used where it is, and a
  workspace package's dependencies legitimately live in a parent's `node_modules`.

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
  `^`, `~`, `x`, `*`, a leading `v`, `>= > <= < =`, whitespace for "and", `||` and a hyphen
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
  Unicode table in the mount path's graph. (The recorded URL used to be stored as
  given, userinfo included; see "A URL's credentials and query" below, SIG-1004.)

### A URL's credentials and query are never kept or shown (SIG-1004)

An address is where a token ends up when somebody pastes one, and an install
writes it to a record on disk and prints it in the terminal's scrollback. Two
rules, and they differ on purpose.

- **A URL with userinfo is refused.** `https://user:password@host/x.tgz` and
  `https://token@host/x.tgz` (and the empty `https://@host/`) throw a `CLIError`
  from `parseSource()`, before anything is fetched, recorded or printed, and the
  message does not echo the credential. `hasCredentials()` reads the authority the
  way a WHATWG parser finds it -- ASCII tab, LF and CR removed first, since the
  parser does, then after any run of `/` or `\`, up to the next
  `/`, `\`, `?` or `#` -- so `https:////user@host/` is refused and an `@` in a path
  or a query is not. Refused rather than stripped: stripping would fetch
  something other than what was typed, anonymously, and answer `401` about it. There is no way to give
  a download a credential yet (registry auth and `.npmrc` are a follow-up with
  the same question), and a signed address does it in the query.
  A source with a control character or a space at either end is refused, as
  `trim()` already did, and `hasCredentials()` reads past them as the parser does.
  One **inside** an https URL is refused with a message that echoes nothing: where
  one sits, a parser may read a different authority than the text shows. A local
  path with one in the middle is a path and is printed as one.
- **A query string is used and never shown.** It is sent to `fetch` as typed,
  because that is how a signed release URL works, and everywhere the address is
  **printed or kept** it is `?…`: the install line, `list` and its `--json`, every
  error (`answered 403`, `Could not reach`, too large, a refused redirect --
  including the redirect's _target_, which is where a signed address usually is),
  and every refusal of what was typed in `parseSource()` -- a stray space included --
  and the engine's own message, which quotes the address it was given. A fragment is `#…` and userinfo `…@`. That is
  `redactUrl()` in `download.ts`, which is also what `timedFetch()` uses, so
  `sigil package` gets it for the same messages.
  What cannot be told from text and is left alone: a password holding a raw `/`
  (`https://tok/en@host/x` is a host `tok` and a path), which a parser reads the same
  way, and anything with a space or control character that is **not** an https
  URL (an `http://` or a git source being refused), which is best effort. A
  `redactUrl()` over text looks for `scheme://…@` **anywhere** in it, so a quoted or
  pasted address is covered, and is generous about what userinfo is, where
  `hasCredentials()` is exact: the first only prints, the second decides.
- **The record keeps the redacted form, because nothing re-fetches it.** The
  record's comment says an upgrade starts from `source`, but there is no upgrade
  command: `installExtension()` takes what it is given, and `list` only prints.
  So `source.url` is `https://host/x.tgz?…`, which is no longer a URL that can be
  fetched. When an `upgrade` is written it has to be told the address again, or
  keep the query in a place that is not a file in the extensions directory;
  recording it again is the thing this decision exists to prevent. `list` redacts
  `source.url` when it prints as well, so a record an earlier version wrote, or
  somebody edited, does not print its token either.

### A lock per mount, held while its directory is changed (SIG-1007)

`lock.ts`'s `withMountLock(dir, mount, run)` is what two installs, an upgrade, a
link and an uninstall of **one** mount take turns through. It exists because the
layout's promise -- that the record names a directory that is whole -- held for
one install at a time and not for two: each moved its own version in, each wrote
its record, and the sweep after the first write removed the directory the second
record named. Measured by sabotage: five `installExtension()`s of one mount at
once through `Promise.all`, with the lock removed, leave a record whose directory
is gone or an install that fails outright (its record's temporary file swept by
the other's sweep).

- **What it holds is the mount's own part, and not the download.** The lock is
  taken after the tarball is verified, read and extracted into its `.partial-*`
  directory and the manifest and mount name are known, and released after
  `sweepMount()`. Fetching and extracting touch nothing shared and take minutes;
  what is under the lock is `assertFree`, the move, the record and the sweep, which
  is bounded -- so a waiter waits for a rename and a write, and not for somebody
  else's network. (The ticket said "for the duration of an install"; this is that
  read as the part of it that needs excluding. A decision to confirm.) The mount
  name is not known any earlier than the extraction, so there is nothing to lock
  before it.
- **It is a file beside the mount, and not in it.** `<dir>/.lock-<mount>`, made
  with an exclusive create and holding a token (`<pid>:<random>`). An uninstall
  removes the mount's directory, so a lock inside it would be removed by its own
  holder; the dot is what `listMounts()` and `installedExtensions()` already read
  past, and no mount can start with one. It is the one shared file the store has,
  and it is not an index: it holds no state and is gone when nobody is changing
  that mount. A different mount's lock is a different file, so installs of
  different extensions still never wait for each other.
- **Stale by age, taken over inside the wait.** A lock older than 30 s is taken for
  a dead process's and removed; a caller waits up to 45 s, so a lock that was left
  behind is always one a waiter takes over rather than gives up on. That is
  `repl-history.ts`'s ordering and its token rule, and not its mechanism: that
  one is synchronous and hard-links a staged file, and this is asynchronous, where
  a wait is a `setTimeout` and not a block. The age is the lock file's `mtime`,
  which is never renewed, so it rests on what is under the lock finishing in far
  less than 30 s; an uninstall's `rmSync()` with its retries is the longest
  part, about a second and a half per entry that stays busy. A lock this process cannot read (a mode, a second user) is taken over by age
  alone, and a takeover that cleared the way asks for the lock again at once
  rather than being judged by the deadline; a lock whose token could not be
  written is removed by the call that made it. Except for a lock that
  cannot be read, nobody deletes one without reading its token back first,
  both when taking one over and when releasing: a holder that was taken over
  leaves the new holder's lock alone. The age is the file system's `mtime` against this machine's clock, so a store on
  a network share whose server clock is more than 30 s off is read wrongly in
  either direction; the store is expected to be local, as the config stores are.
  A window of a few microseconds remains
  between that read and the unlink, in which two waiters both finding one lock
  stale could remove a lock the first of them had just made; it needs a lock that
  stood 30 s and two waiters in the same instant, and the result is two installs
  that were already serialized only by age running together, which is what the
  store was before this.
- **Windows.** `EEXIST` is "held" everywhere; `EPERM`, `EBUSY` and `EACCES` are
  too, **on Windows only**, where they are what a lock that is mid-delete or held
  by a scanner answers, and the deadline ends them. Elsewhere they mean the
  directory cannot be written -- a store installed with sudo -- and are thrown at
  once: read as "held", a permission failure waited 45 s and then blamed another
  install (found in review). Anything else is thrown, since it is not an answer
  about the lock. Release retries those three for about a second, re-reading the
  token each time, as `repl-history.ts` does; what still cannot be deleted goes
  stale. The lock file is created with the umask's mode, not `0o600`: the token
  is not a secret, and a second user of a shared store has to read it to take a
  stale lock over.
- **A timeout is a `CLIError` that names the file**, because the one way to be
  stuck is a lock a crash left that is not yet 30 s old, and the fix is to wait
  or remove it. `withMountLock()` takes its timings as a fourth argument so that
  a test is not a 45-second one.
- **An uninstall asks twice.** Whether the record is there is asked before the
  lock, which needs the directory to exist and would otherwise be made for a
  mount nothing is installed under, and again inside it, because the answer may
  have changed while it waited.

### Installing an extension's dependencies (SIG-997)

`dependencies.ts`'s `installDependencies(dir, manifest)` is the one step between
"the package is extracted and its manifest read" and "it is moved into the store",
for every source that extracts one: a tarball, a URL, an npm package. It is a
no-op when every entry of `dependencies` is already in `node_modules` -- a built
sigil extension has none, and `bundleDependencies` ships them -- and otherwise runs
a package manager. It returns the warnings for the caller to show, which is
`Promise<readonly string[]>` rather than `Promise<void>` because the install
scripts it will not run are something a caller has to be told; they arrive as
`InstalledExtension.warnings`, and `extensions install` prints each on stderr.

- **The manager is found with `which()`, in the order npm, pnpm, bun, yarn.** npm
  first because it ships with Node. None on `PATH` is a `CLIError` that names npm
  as the thing to install. A packaged binary has no npm of its own and `PATH` is
  still what answers. It is run in the **extension's own directory**, so each
  extension has its own `node_modules` and A's C 1.x never meets B's C 2.x.
- **What it is asked** is the same things in each manager's spelling:
  production dependencies, no install script (`--ignore-scripts`), no lockfile
  written back, no peer dependencies (`--legacy-peer-deps`, `auto-install-peers=false`: a
  peer is the host's to provide, and npm would install a second `@ttylabs/sigil`
  beside an extension that peers on it -- measured: `--omit=peer` does **not** do
  this, npm 11 still resolves them), and for pnpm `--ignore-workspace`, because the
  extensions directory may sit inside a workspace and the install would go to its
  root, and `--ignore-pnpmfile` and `manage-package-manager-versions=false`, and for bun
  `--omit=peer` (accepted by bun 1.4.4; that it omits peers was not measured offline), because
  a `.pnpmfile.cjs` is code pnpm runs on install whatever `--ignore-scripts` says
  (found in review, by running it) and a `packageManager` field would have pnpm
  fetch another pnpm. `yarn` is the classic CLI's spelling, which Berry rejects, so
  Yarn 2 and later is refused before it is asked to install (below). The flags were
  each run against npm 11, pnpm 12 and bun 1.4 and nothing else.
- **A `.npmrc`, `.pnpmfile.cjs` and `.mjs`, `.yarnrc`, `.yarnrc.yml`, `bunfig.toml` and
  `pnpm-workspace.yaml` the package carries is deleted before it runs.** They are the publisher's
  repository's and not the user's: a `registry` that sends the dependencies
  elsewhere, a `yarnPath` that is a script the manager will run. The user's own
  `.npmrc`, in their home directory and in the environment, is untouched. The
  manifest is the package's own and is left as it is, which is the limit: its
  `overrides`, `resolutions` and `workspaces` are read by the manager, and a
  `packageManager` is read by a corepack shim. The child's environment sets
  `NoDefaultCurrentDirectoryInExePath`, so that on Windows a shim's bare `node` is not
  looked for in the package's directory first (not verified on Windows).
- **Private registries and `.npmrc` are the manager's to read, which is a reason
  to use one.** An install that needs a token for a scoped registry works because
  `npm install` would have worked in that directory. SIG-1005's direct registry
  fetch -- of the **package itself**, before this step -- reads the environment
  only (`npm_config_registry` and scoped registries) and no `.npmrc` and no token, so
  a private package cannot be installed by name and its **dependencies** can; the
  two are different code reading different things, and unifying them is a follow-up
  with the credential question SIG-1004 raised.
- **Install scripts are never run, unless `--allow-scripts` is given (SIG-1045, below), and the extension is told.** After the install
  `node_modules` is read for a `preinstall`, `install` or `postinstall` script and
  for a `binding.gyp` (which npm would build with `node-gyp` when there is no
  `install` script, unless `"gypfile": false`), and the packages are named in one
  warning saying the extension may not load. Named, not refused, because a package
  often lists a script for a part its extension never loads (`esbuild` has one that
  only verifies its binary); and not run, which is the whole of the safety. It reads
  `node_modules` itself rather than asking the manager, so the answer is the same
  whichever one ran, and it walks nested `node_modules` and pnpm's `.pnpm` store and
  never follows a symbolic link, so a package is read once. A package with no name is
  named by its path inside the package, never the scratch directory. bun's isolated
  linker store is walked like pnpm's (SIG-1046): the packages are in
  `node_modules/.bun/<name>@<version>+<hash>/node_modules/<name>` and the top level holds
  links to them, measured with `bun install --linker isolated` on bun 1.4.4, and
  `should have its isolated store read...` runs that real layout through the scan. The
  default (hoisted) layout is the one the flags above produce; the isolated one is
  what a user's own `bunfig.toml` can ask for, since the package's is deleted. **The scan is of what the manager
  installed**: a package that already carries every dependency it names runs
  nothing, so nothing is scanned and nothing is warned about, and its configuration
  files are kept (nothing reads them). A warning names up to eight packages and
  counts the rest.
- **A link to somewhere outside the package, anywhere in `node_modules`, is
  refused.** `file:../x` is a symbolic link to a path relative to where it was
  installed, and the install is then **moved** into the store: the link would
  dangle, and `present()` would not notice, since it asks whether the package is
  there and not where. A link that stays inside -- all of pnpm's layout -- is fine,
  so what is asked is where it ends (`realpath`), and a link to nothing is the
  same answer. The names `dependencies` lists are asked first, for the clearer
  message; then the whole tree is read once, with no limit on its size, without following a link, because a
  manager links more than that (found in review): an `optionalDependencies` entry
  written `file:/x`, an `overrides` entry, and npm's own `workspaces` linking a
  directory a `../*` pattern matches. A `file:` **tarball** is copied
  and is allowed, which is what the real-npm test uses.
- **It runs in the scratch directory, before the mount's lock is taken.** The
  dependencies are installed into `.partial-*`, where nothing is shared, after the
  manifest, the kind, the mount name and the version have been checked -- so a bad
  `--name` is refused before minutes are spent -- and before `withMountLock()`,
  because the lock is for a rename and a record write (SIG-1007), and a waiter must
  not wait on somebody else's package manager.
  `should not hold the mount's lock while the package manager runs` parks the stub
  and uninstalls the same mount meanwhile, and was sabotaged by moving the call
  inside the lock. A failed install leaves nothing but the scratch directory, which
  the `finally` removes.
- **What is shown when it fails** is the end of what the manager printed (16 KiB),
  each line escaped -- it is text from a registry -- with the scratch directory's
  name taken out like every other refusal about a package, and "Nothing was
  installed". Its output is not shown when it succeeds. It has ten minutes; a
  process that is slower is stopped, with what it
  had printed, **and waited for** before the install says so,
  because the scratch directory is removed next and must not be written to. **Stopped
  means the whole tree** (SIG-1046): on POSIX the manager is spawned `detached`, which
  makes it the leader of a process group of its own, and a timeout signals the group
  (`kill(-pid)`: `SIGTERM`, then `SIGKILL` five seconds on, and a `SIGKILL` of whatever is
  left once the manager has closed), so a build a package manager started goes with it
  and the message is true. Through a shell, on Windows, it is `taskkill /T /F` of the
  `cmd.exe`, since the child is that and the manager its child. The timeout test is not
  skipped there any more and asserts that the manager **and** a child that holds its
  pipes are gone, by pid; it is the only proof, since the `taskkill` was never seen to
  work before. A group of its own costs a terminal's `^C` and a hangup, which no longer
  reach the manager by themselves, so while it runs the process listens for `SIGINT`,
  `SIGTERM`, `SIGHUP` and, off Windows, `SIGQUIT` (`^\\`, SIG-1063: the group is
  why a terminal's `^\\` no longer reaches the manager) and signals the group with the same one. If another listener
  exists the host handles the signal: every listener stays, so a later signal is passed on
  too (a host that reloads on `SIGHUP` is still forwarded the `SIGTERM` after it), and
  the host is not sent the signal again. If none does, the listeners come off and the
  signal is sent to the process itself so that the default happens. An `exit` listener ends
  the group with `SIGKILL` for `process.exit()`, and a signal never takes it off (found in
  review: a host that handled the signal and then exited left a manager that ignored it
  running). **A host that dies of the signal by default does not run `exit` listeners**, so
  a manager that ignores the one signal it was passed outlives it: a limit, not a bug the
  listener can fix. A group whose number answered `ESRCH` is not signalled again, since a
  pipe held by something that left the group keeps the install waiting after the group
  is empty, and a free number can be somebody else's.
  Two tests run a process of their own, from what was built, with a real `SIGTERM`: one
  asserts both pids are gone and that it died of the signal, the other that a host with its
  own listener exits normally and the pids are gone anyway. **Limits, not oversights:**
  a host's listener registered with `once()` **before** the install has already removed
  itself when the check is made, so it reads as "nothing else listens" and the signal is
  re-raised; a listener in a Node worker thread is not run for a signal at all, so a worker
  that installs has no `^C` forwarding; `SIGTSTP` is forwarded as a stop, below (SIG-1070); and a `SIGQUIT` that is
  forwarded is also the default's, so a host with no listener of its own ends by it, with
  the core dump that signal asks for. Windows has no `SIGQUIT`, and the list there is the
  other three. Windows, where there is no group, runs `taskkill /T /F` on the
  child of whatever manager it is (a program as well as a `.cmd`); if `taskkill` fails the message says something it started may not
  have ended, and the helper has no deadline of its own. A grandchild that left the group (its own `setsid`) is not
  reached: the install is given up on 10 s after the stop if one holds the pipes, that
  message says "was stopped, but something it started did not end" rather than only "was
  stopped", and the group's number is not signalled again after that, since it may be
  somebody else's by then. One that cannot
  be started says why. The mount is also asked once, unlocked, before the manager runs, so
  a name held by another extension is refused before the minutes, and again under the lock.
  On Windows a `.cmd` is started through a shell, with the path quoted and the
  arguments the fixed ones above, because node will not start one without.
- **Ctrl-Z stops the manager's group, with `SIGSTOP` (SIG-1070).** The terminal stops its
  foreground group and the manager is not in it, so the installer stopped and the manager ran
  on, and a later `fg` resumed an installer that had never waited. While a manager runs
  (and it has a group: off Windows) the process listens for `SIGTSTP`: it signals the group
  with `SIGSTOP`, pauses the spinner, and stops itself with `SIGSTOP`, since listening took
  the default away. It also listens for `SIGCONT` and passes it to the group, which is
  what `fg` sends. **It is `SIGSTOP` and not the `SIGTSTP` the ticket named, measured**: a
  group of its own is an _orphaned_ one -- its parent is in another session -- and the kernel
  discards a `SIGTSTP` whose default action is to stop an orphaned group. On macOS a
  detached child was `Ss` after `kill(-pid, 'SIGTSTP')` and `Ts` after `SIGSTOP`, and the test
  with `SIGTSTP` put back fails on the manager still running. A host that listens for
  `SIGTSTP` itself is left to it, as for the other signals: it may carry on, which a manager
  stopped under it would never be told to do. A signal that ends the installer (`SIGTERM`, `SIGINT`, `SIGHUP`) is followed by a `SIGCONT` to the group: a shell's `kill %1` on a stopped job sends the signal and then `SIGCONT`, the group holds the signal until it is continued, and the installer re-raising it was gone before `resume` ran (found in review). Limits left: a stop that is not a `SIGTSTP` (`kill -STOP` of the installer) is not forwarded, and a stopped
  installer that is then killed with `SIGKILL` leaves a stopped group. `should stop the package manager and what it
  started when the installer is stopped with Ctrl-Z, and continue them with it` reads all
  three states from `ps -o stat=`; it is sabotaged three ways (the `SIGTSTP` above, no
  `SIGCONT` forwarding, no listener) and each fails it.
  **What Ctrl-Z still left out, and what SIG-1078 did about it.**
  - **The timeout counts running time.** `run()` holds the clock while the installer is
    stopped -- what is left is worked out from a monotonic clock and the timer is cleared --
    and starts it again, with what was left, on `SIGCONT`. A stop longer than the whole timeout
    is not a timed-out install on `fg`. A timeout that has already gone off is not held: what it
    is waiting on is the group ending, and `SIGKILL` works on a stopped group. The 5 s and 10 s
    that follow a timeout are wall-clock and are not held either.
  - **The spinner is drawn again on `SIGCONT`.** `Progress.resume()` redraws what `pause()`
    put away, and only that: a spinner that was never drawn, or was ended, stays as it was.
  - **One set of listeners for the process, in `live.ts`.** Each install used to attach its
    own, and each took the other's `SIGTSTP` listener for a host's -- so with two installs in
    one process neither stopped anything and the process no longer stopped either, and the
    `SIGINT`, `SIGTERM`, `SIGHUP` and `SIGQUIT` listeners had the same shape (the default was
    never put back). Now `track()` registers an install in a set, the listeners are the
    module's, one per signal however many installs run, and each is handed to every install,
    so each signals its own group. A listener count above one is a host again. They are taken
    off when the last install is untracked, and a signal that ends the process clears the set
    before it re-raises, so an install that finishes in between does not put them back. Five
    tests, each sabotaged (the clock not held, the clock not started again, no redraw, and a
    second listener per extra install): the timeout and the two installs run a host of their
    own from the **source**, through `module.registerHooks` mapping `.js` specifiers to `.ts`,
    since the build does not export `installDependencies()` and the timeout cannot be given to
    `installExtension()`; the spinner is the one test that runs what was built, because the
    spinner component is TypeScript node cannot strip (it holds an `enum`).
  - **Limits of the registry, recorded.** It is per module instance: two copies of the runtime
    (see "Two copies of the runtime") that both install in one process each count the other's
    listener as a host's, which is this ticket's bug again between copies; a `Symbol.for` key
    on `globalThis` would close it and nobody has two copies installing at once. A Ctrl-Z
    **after** a timeout has fired is not held, so a stop of 10 s or more makes the 5 s and
    10 s timers due together on `fg`, and the install can be given up on with "something it
    started did not end" over a group that was just killed -- it needs a manager that
    ignores `SIGTERM` and a stop within 5 s of the timeout. The Windows path of `live.ts`
    (no `SIGQUIT`, no `SIGTSTP` or `SIGCONT`, because `grouped` is never true there) is
    read and not tested: every test of it is POSIX.
  - **A bare `kill -STOP` of the installer is a documented limit, not a fix.** `SIGSTOP` cannot
    be caught, so the installer is stopped with nothing run: its manager's group goes on, the
    spinner is not put away, and the timeout runs through the stop. Detecting it afterwards
    would mean a heartbeat that measures a gap in its own clock, which cannot tell a stop from
    a blocked event loop, and a wrong guess pauses a clock that should have run. What does
    happen is that `SIGCONT` still reaches the installer, which passes it on to a group that
    was not stopped, which is harmless. A stop that was a `SIGTSTP` is the one that is handled.
- **A manager that is a program, and a manager with no terminal (SIG-1063).** Three things
  the step above had no answer for, and what each one turned out to be.
  - **`SIGQUIT` is forwarded** like the other three, off Windows. `should end the package
    manager and what it started when the terminal sends Ctrl-backslash` is the `SIGTERM`
    test with a real `SIGQUIT`: the host dies of it and both pids are gone. Sabotaged by
    leaving it out of the list, which leaves the manager running. The host in those tests
    runs in the scratch directory, since the default for the signal is a core dump and it
    is written where the process is.
  - **A copy of `node` stands in for a native manager, and a real `bun` is run beside it
    (SIG-1071).** The stand-in is what every platform has: the Windows jobs have npm (a `.cmd`)
    and node, and no other manager that is a program, until SIG-1039 put Bun on them
    (`.github/workflows/test.yml`, pinned like the rest). What a native manager is **to the installer** is a program started by node directly, with
    no shell and no script, so `manager(name, env, true)` copies `process.execPath` to
    `<bin>/npm.exe` (`npm` off Windows) and preloads a file through `NODE_OPTIONS` that makes
    it the stub when it was started the way a manager is -- a word where a script would be --
    and plain `node` when it was started with a script, which is what the child the stub
    starts is. Two tests use it, on every platform and not only Windows: one that the install
    runs and the stub's `process.execPath` is that executable, and the timeout test over both
    kinds of manager, asserting the manager **and** the child holding its pipes are gone by pid.
    On Windows that is `taskkill /T /F` against a process node started without a shell. What it
    cannot show is how a particular real manager behaves under `taskkill` (a launcher that starts the
    real one, say): that is the stand-in's limit, and so is a first argument that is not a word
    (`--version`, which node answers itself, or an option): only `install` and `config`
    are asked of it, and a package holding a file of that name would be run instead. On POSIX it
    adds nothing the shell shim does not cover, since both are started directly in a group of
    their own: it is there so the helper is exercised wherever the suite runs.
    Sabotaged on POSIX by dropping
    `detached`, which fails both timeout cases; the Windows half is proven only by the
    Windows jobs' log.
    **The real one is `should stop a real bun that takes too long, and the git it started, and
    say so`**, on every job (`bun-version` is the workflow's, which is the pin; a job with no
    `bun` or no `git` fails it on CI rather than skipping it, as `bunPty()` does for the pty
    tests). It copies `bun` into the scratch directory, so that a path says which process is
    this test's, and puts `PATH` on that and a `git` launcher in a directory of its own (git's
    own may hold an `npm`, which is asked for first; Windows' `Git\cmd` holds only git), so no
    other manager is found. Its one dependency is `git+http://127.0.0.1:<port>/left.git`, on a
    socket that accepts and never answers: bun starts `git clone`, which starts
    `git remote-http`, so there is bun and at least that git, waiting on nothing. The tree is read
    from the process table when the server sees the request (`ps -axo` off Windows,
    `Get-CimInstance Win32_Process` through PowerShell on it, since `tasklist` has no parent),
    because after the timeout it is gone and would prove nothing; a git has to be in it, every pid
    in it must then be gone, and the message must not say something "did not end". Sabotaged on
    POSIX by dropping `detached`: bun's `git` outlives it and the test fails on that pid
    (measured). **Limits:** the timeout is 8 s off Windows and 30 s on it, sized so that the
    request has arrived and the table has been read first -- a runner too slow for that fails
    ("bun was not in the process table", "git was not under bun") rather than passing. What
    Windows shows is that the tree is gone and the message is right, **not that `/T` was
    necessary**: libuv may put a child in a job object that ends with its parent, so killing bun
    alone could end git too, and only the POSIX sabotage proves the tree kill is what does it. It
    is one manager, one version, and `git` is the one child it was shown to start.
  - **A manager has no controlling terminal, and a git dependency's ssh passphrase cannot
    be typed.** Measured on macOS (Darwin 27, node 24) under a pty from `Bun.spawn({
    terminal })`: a child in the host's session opens `/dev/tty`; a child spawned
    `detached` (which is `setsid()`) gets `ENXIO`, and so does a child of a host with no
    terminal at all. That is what `ssh` reads a passphrase through, so a `git+ssh` dependency
    of an extension whose key has a passphrase fails to authenticate where it would have
    asked, and the manager reports the git failure. **Pinned on every job with a pty (SIG-1071)**:
    `should have no controlling terminal, though the process that installs has one` runs the
    built installer under `Bun.spawn({ terminal })`, has the host open `/dev/tty` itself
    (`opened`, which is what stops the test passing in a host that has no terminal either) and has
    a stub manager open it and write the errno down: `ENXIO`. That is macOS and, in CI, Linux --
    Windows has no pty of this kind and skips it, and has no `/dev/tty` to ask about. Sabotaged
    by dropping `detached`, after a build (the host loads `dist/`): the manager answers
    `opened`. Not measured: a real `ssh` against a server. What a user does is what they already do for a non-interactive
    git: put the key in `ssh-agent` (`SSH_AUTH_SOCK` is passed on, since the manager's
    environment is the user's) or use an unencrypted deploy key. `SSH_ASKPASS` is passed on
    too and is a way to a prompt, but ssh uses it only with `SSH_ASKPASS_REQUIRE` set or a `DISPLAY`,
    which is ssh's rule and not measured here. Not fixed, because giving the manager
    the terminal means not putting it in a group of its own, which is what the timeout's
    "stopped means the whole tree" depends on; the two cannot both hold for a manager
    that wants `/dev/tty`.
- **Yarn 2 and later is refused, not supported (SIG-1046).** The flags are the classic
  CLI's -- `--production` and `--non-interactive` mean nothing to Berry, which also
  links packages by default with Plug'n'Play rather than writing `node_modules`, which
  this step and the loader both read. A Berry install would be a different set of flags
  (`--mode=skip-build`, `nodeLinker: node-modules`, a workspaces plugin for production
  only) that nothing here could run, because no yarn is installed in the repository's CI or
  on this machine, so it is a `CLIError` instead. When `yarn` is the manager found --
  which is only when npm, pnpm and bun are all absent -- it is asked `--version` first,
  in the package's directory with the project configuration already deleted, which is
  the state the install would run in and where a `packageManager` field makes a
  corepack shim answer as the version it names. A major of 2 or more is refused with
  the managers that work (npm, pnpm, bun), before anything is installed. A version that
  output it cannot read a version from (exit 0) is let through, and the install says what
  it says; a `yarn --version` that fails or times out is the install's refusal as it
  stands, "yarn could not report its version". The question has its own timeout of at
  most a minute. The version is the first line of stdout and stderr together that starts
  with one, so a wrapper that prints another number first is read as that number.
- **A dependency name that is a path is refused before anything is run**, as
  `assertComplete()` did: the names are keys of `dependencies` and become
  directories under `node_modules`.
- **Progress is a spinner on stderr, when stderr is a terminal, and the library does not
  draw it unasked (SIG-1045).** `installDependencies()` takes `progress`, a stream, and
  `InstallOptions.progress` is a boolean that means `process.stderr`; `extensions install`
  sets it, a call to `installExtension()` does not, because a library function does not
  write to the terminal of whoever called it. A stream that is not a terminal gets nothing at
  all, not the line per change the spinner writes where it has no terminal: piped output
  is for a log, and a log of "installing..." is noise next to a manager that prints
  nothing on success. It is sigil's own `createSpinner()`, over a terminal whose stdout is
  that stream, and both it and the terminal are `import()`ed only when there is a terminal,
  so a piped install loads neither the renderer nor the canvas. It never interleaves with
  the manager, because the manager's stdout and stderr are piped and tailed, not inherited:
  what it said is in the error if it failed and nowhere if it did not. **Stopped on every way
  out**: the `finally` of `installDependencies()` covers the end, a failure and a timeout;
  the signal listeners (`live.ts`, SIG-1078) and `run()`'s `exit` listener end the spinner first, before they decide whether to
  re-raise, and are attached whenever there is a spinner, group or not (on Windows a `^C`
  ends the process without asking anything to restore the cursor). `end()` is for good: a
  host that handled the signal and carried on does not get the spinner back. The terminal
  the spinner draws on is given a process that holds nothing, so that it attaches no
  listeners of its own: its restore ran on the same three signals, and which of two
  listeners saw the signal first decided whether the "does anybody else listen"
  count included it. Measured by the test that sends a real `SIGTERM` to a host whose
  stderr is a pipe with `isTTY` set: the last write is the cursor shown again. It was
  sabotaged by taking `end()` out of the signal listener, and builds `dist/` first like
  its siblings.
- **`--allow-scripts` is the opt-in, and it is two installs, because the names have to come
  first (SIG-1045).** The planner's rule is that before anything runs, one line names the
  packages whose scripts will. Nothing is known about a package until it has been fetched,
  so the first install is the one above, with the scripts off, the scan reads what declares
  one, `onScripts` is told (the command writes `running install scripts (--allow-scripts):
  a@1, b@2` to stderr, every package and not eight), `node_modules` is removed, and the
  manager runs again without `--ignore-scripts`. The cost is a second install of everything,
  and it is paid only when something declares a script: none declared is one install and no
  line, since there is nothing to run. Removed rather than reused, because a manager
  does not run the script of a package that is already there (measured with npm). The
  alternatives were each worse: `npm rebuild` ran the extension's **own** `postinstall`
  in the directory and `pnpm rebuild` needs a lockfile this install does not write, and
  there is no spelling of a rebuild for Yarn 1 or one that is the same across the four.
  What it cannot do is promise that the second resolution is the first's: with no lockfile
  a version published between the two is the one that is installed, and a script runs that
  was not named. The window is the length of an install and the scan is of the first, a
  limit rather than a fix; pinning is the user's, through an `integrity`ed tarball or a
  version in the extension's own dependencies.
- **What the flag opts into is the dependencies' scripts and not the package's own.** A
  manager that installs in a directory runs that directory's root lifecycle scripts as
  well (npm's `postinstall` and `prepare`, measured), and an ordinary package's `prepare`
  is `husky` or `tsc`, meant for its publisher's checkout and a failure in a consumer's.
  So the second install is run against a `package.json` with `scripts` taken out, written
  back **byte for byte** afterwards, in a `finally`; the stored package is the one that
  was downloaded.
- **Each manager needs its own spelling of "run them", measured.** npm and yarn: drop
  `--ignore-scripts`. **pnpm 10 and later builds nothing it was not told to, and fails the
  install** (`ERR_PNPM_IGNORED_BUILDS`), so `--config.dangerously-allow-all-builds=true`
  goes with it -- run against pnpm 12.23, and unknown to a pnpm before 10.9 (which runs
  them without it, and ignores an unknown `--config` key). **bun runs a dependency's script
  only if the root manifest names it in `trustedDependencies`**, so the second install's
  manifest carries the names the scan found, which is the same temporary edit as above.
  A package the scan could only name by its path has no name to trust and is not run under
  bun. All three were run for real, offline, against a tarball whose `postinstall` writes a
  file (`the real package managers, with the scripts opted into`), asking and not asking;
  Yarn 1 is the stub's and no yarn was run. What a script leaves is checked again: the
  containment walk and the dependency check run after the second install too.
- **What the second install can run that the line did not name (found in review of SIG-1045,
  closed by SIG-1058 and SIG-1059).** Dropped from the second manifest as well as `scripts`:
  `workspaces`, because npm links a workspace package into `node_modules` and runs its
  `postinstall` and `prepare` where the scan, which never follows a link, did not see them
  (measured). **Limit, not fixed:** the name in the line is the `name` the installed
  package declares in its own manifest, which a tarball or git dependency can choose.
  Everything after `--allow-scripts` is the user's to have read the line of. The git
  dependency's `prepare`, the scan's caps and a user's own `ignore-scripts` are the next
  three entries.
- **`--allow-scripts` is refused when the tree holds a git or URL dependency, and that is the
  simplest true answer rather than a gap (SIG-1058).** npm, pnpm and yarn run the `prepare`
  of a dependency installed from git, after installing its `devDependencies`, whose own
  scripts run too. None of that is in `node_modules` when the line is written: it happens
  inside the second install, in a checkout the manager makes. Naming it would need the
  manager's resolution, and the four managers resolve and record it differently; so
  what is named is a **refusal**. After the first install, every installed package's
  `dependencies` and `optionalDependencies`, and the extension's own with its
  `overrides`, `resolutions` and `pnpm.overrides`, are read for a spec that is a git repository
  (`git+…`, `git:`, `ssh:`, `github:`, `gitlab:`, `bitbucket:`, `gist:`, `user@host:path`, `owner/repo`)
  or an address (`http:`, `https:`: a host's archive of a repository is one, and the
  address does not say), and one found is a `CLIError` naming it, who listed it, and
  that nothing was installed -- before `onScripts` is told anything, so no line has been
  written and nothing has run. A `file:` spec is not one (a directory is refused as a link,
  and a tarball is unpacked and not prepared). The address goes through `redactGitUrl()`,
  so a credential in it is never in the message (tested with a password in the spec),
  which also takes off a `#ref`, and the refusal puts the ref back (SIG-1070): a ref is the one part of a git
  address that says which branch, tag or commit the reader is being sent to, and no place a
  credential goes. `shownSpec()` adds it beside the redacted address, read by `urlFragment()` in
  `download.ts` **after** the userinfo is taken out by the rule `redactUrl()` uses (a password may hold a
  `#`, so the first one in the raw text is not always the fragment's), and escaped with the rest of
  the line; `redactGitUrl()` itself is unchanged. A `?` in the ref is cut there and read `?…`, since a token written after the `#` is
  one wherever the person who wrote it thought it was. A spec printed as its scheme and `…` (the form with
  no `//`, below) says nothing past it, a ref included, since there is no telling which `#` is the
  fragment's; that form is decided by how the spec **starts** (a scheme and a slash) and not by a
  `://` anywhere in it, because one in the ref made a credential before it look like an authority's (found in review). **Only when a second install would happen**: with nothing
  declaring a script there is none, and a git dependency's `prepare` was never run by
  the first install, so a `--allow-scripts` over a tree whose only oddity is a git
  dependency installs once, as before. A spec is read from the manifests of the packages the
  manager installed, so one an installed package lists is found whether or not the manager
  installed it (an `optionalDependencies` entry, or one an override replaced -- it over-refuses,
  which is the safe direction); what is not seen is a git dependency's own dependencies, and
  `devDependencies` and peers are not installed to begin with. The spellings are the ones
  npm's own `npm-package-arg` reads as git or an address, compared over about seventy specs
  in review, including `sourcehut:` and a credential before a host (`user:pw@host:path`).
  A credential in a spec with no `//` in it (`github:user:token@owner/repo`) is not one
  `redactGitUrl()` reads, so such a spec is printed as its scheme and `…`. The first install has already run when it is refused, which is the cost of
  the tree not being known sooner.
- **The scan says when it stopped early (SIG-1058).** It reads up to 20,000 packages and
  12 `node_modules` below one another and used to stop at either without a word, so a
  package past the cap had its script run and was never named. It now reports **what was not
  read**, as one phrase (`only the first 20000 packages were read`, `packages more than 12
  levels deep were not read`, or both), and the phrase is on the warning when scripts are off
  (`The list is incomplete: …`; with nothing found, a warning of its own), and on the line
  when they are on (`(the list is incomplete: …, so scripts of other packages may run)`).
  `onScripts(packages, incomplete?)` carries it, so a library caller can say it too. A scan
  that found nothing and was cut short **still does the second install**: the user asked for
  scripts to run and there may be some, and the line says `none named` rather than printing
  nothing. A limit is reported only when something was left unread -- an empty
  `node_modules` at the depth limit is not one. `DependencyOptions.scanLimits` narrows
  both for a test, and nothing else sets it.
- **A user's own `ignore-scripts` is overridden for npm, pnpm and bun, and asked about for yarn
  (SIG-1059).** The second install must not be a copy of the first because of a setting the
  user made years ago. Each was run for real (npm 11.16, pnpm 12.23, bun 1.4.4) with the
  setting in every place that manager reads it, against a tarball whose `postinstall` writes a
  file (`the real package managers, with the scripts opted into` holds all of them true at
  once, and each override sabotaged fails it):
  - **npm:** `--ignore-scripts=false` beats the user's `.npmrc` and `npm_config_ignore_scripts=true`
    (SIG-1045's, measured again).
  - **pnpm 12:** reads `ignoreScripts` from `pnpm/config.yaml` under `XDG_CONFIG_HOME` and from
    `pnpm_config_ignore_scripts`, and **does not read `ignore-scripts` from `.npmrc` or
    `npm_config_ignore_scripts` at all** (a user's `.npmrc` with it ran the script). `--config.ignore-scripts=false`
    beats both of those that it does read; `--ignore-scripts=false` and `--no-ignore-scripts`
    did too, and the `--config.` spelling is the one its other flags here use. A pnpm
    before 10 reads `.npmrc` for it and the command line is the more specific thing there as well,
    but it was not run.
  - **bun:** reads `ignoreScripts` from `[install]` in a `bunfig.toml` (the user's is
    `$XDG_CONFIG_HOME/.bunfig.toml`, or `~/.bunfig.toml`), from `ignore-scripts` in the file
    `npm_config_userconfig` names, and from `npm_config_ignore_scripts` and its upper-case
    spelling in the environment. **It has no flag that turns scripts on** (`--ignore-scripts=false`
    is "does not take a value", `--no-ignore-scripts` is accepted and does nothing), an
    environment variable of `false` does **not** beat a file that says `true`, and a **project**
    `bunfig.toml` with `ignoreScripts = false` beats the user's `bunfig.toml` and `.npmrc` but
    **not** the environment. So the second install gets both: a `bunfig.toml` written beside
    the manifest after the publisher's is removed (`run()`'s `given.files`; taken away again in
    the `finally` that puts the manifest back), and the environment's every spelling of
    `npm_config_ignore_scripts`, matched without regard to case, replaced by `false`
    (`given.env`). Neither alone is enough, which is measured, and a real run with all three
    channels true is the test.
  - **yarn 1: not measured, because no Yarn 1 was available** (installing one was refused by the
    harness, and the only yarn on the machine is Berry, which is refused anyway). What is
    known of it is from its documentation and memory, which is the same as not knowing: it reads
    `ignore-scripts` from `.yarnrc`, `.npmrc` and the environment, and its command line has a
    flag to ignore scripts and, as far as is recalled, none to turn them on. So no override is
    guessed at -- a flag Yarn 1 rejects would fail every yarn install -- and what the second
    install does instead is **ask**: `yarn config get ignore-scripts`, run in the package's
    directory like the install, and `true` is the answer that says it will be ignored. Then
    the second install is **not made**, `onScripts` is not told, and the warning is that the scripts
    were not run and why, naming what declares one. An answer that is anything else, or a yarn that
    cannot be asked, is the install as before: no override was claimed, so there is nothing to
    lose, and the stub test is what proves that the asking is wired in, which says nothing
    about what a real yarn answers. **A follow-up on a machine with Yarn 1**: run the same
    experiment, and replace the asking with an override if there is one. The asking may also
    miss the usual spelling of the setting: a `.yarnrc` line `--ignore-scripts true` is a default
    for the command line, which `yarn config get ignore-scripts` may not report.
    `childEnv()` replaces rather than appends, so the first install's environment is the user's
    untouched.
- **The warning says how to turn it on:** `install scripts were not run, and ... Install it
  again with --allow-scripts to run it.` The flag's name and not the command's, since an app
  mounts `extensionsCommand()` under any name.
- **Not done, and not an oversight:** `optionalDependencies` and `bundledDependencies`
  are the manager's and are not checked by the no-op test, which asks about
  `dependencies` alone; pinning the manager's version; a progress line that says how far
  (no manager reports one in a form all four share); an interactive prompt (there is none:
  the flag is the consent and the line is what it consented to).
- **Known gaps found in review of SIG-1046 and left, as follow-ups:** an **absolute** link
  that stays inside the scratch directory passes the containment check and dangles once
  the directory is renamed (a relative one survives; Windows junctions are absolute, which
  is why it is not simply refused); an unreadable directory under `node_modules` is read as
  empty by the containment check; (the install-script scan's silent cut-off is SIG-1058's, above);
  a directory called `package.json` counts as a manifest; a
  `yarn --version` that prints more than 16 KiB loses the version.
- **Decisions to confirm:** the return type above; peers are not installed;
  project configuration files in the package are deleted; the order of managers.
  SIG-1046's: Yarn 2 and later is refused rather than mapped to flags; a process told
  to stop passes that on to the manager's group and then stops; a yarn whose version
  cannot be read is let through. SIG-1058's: `--allow-scripts` is refused for a git or URL
  dependency rather than naming its `prepare` chain; a scan that was cut short still installs
  again, and says so. SIG-1059's: Yarn 1 is asked, not overridden, and was not run.
- **The stubs the tests run are written by `writeExecutable()`, which is one
  definition (SIG-1046).** `writeStub()` here was a copy of it, because
  `packages/cli/test/executable.ts` could not be imported from a package whose tsconfig
  refuses a `.ts` specifier. It is in `packages/sigil/test/executable.ts` now, with its own
  test, and `@ttylabs/cli`'s tests import it by relative path -- the arrangement
  `bunPty()` already has, recorded under "Shell completion, printed from the tree the parser already holds" in
  `packages/sigil/src/completion/AGENTS.md`, with its reasons (`rootDir`, and a build
  input in `packages/cli/turbo.json`, which is there for this file as well).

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
  two. (A decision to confirm.) There is no `--registry` flag on the commands,
  since the ticket asked for the API; the environment is how a person says it.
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
  limit and the reason `--registry` is the first follow-up.
- **A value is https, with no credentials, no query and no fragment, and is
  never printed.** `http://` is refused for the reason `parseSource()` gives an
  `http://` URL: the registry says what a tarball hashes to, so one read in the
  clear verifies nothing. Userinfo is refused by SIG-1004's rule -- credentials
  do not belong in a URL -- and the message names **where the value came from**
  (`npm_config_registry`, `the registry option`) and never what it was, because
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
  the thing that works. Follow-ups: a `--registry` flag on the commands, `.npmrc` (user, project and global, and the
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

### What a spec may say, and the four forms that were read wrongly (SIG-1006)

`range.ts` is a written-down subset of semver and `source.ts` decides what is a
package at all. The SIG-993 review found four inputs they got wrong, and each is
now either read as npm reads it or refused with a message that says why.

- **`>*` and `<*` match nothing, and `>=*`, `<=*`, `^*`, `~*` match everything.**
  `>*` was an empty comparator list, which is "anything", so a bound that says
  "past every version" installed the newest one. npm reads both as `<0.0.0-0`;
  here they are `<0.0.0-0`, the lowest version there is, which no listed version
  satisfies -- not `<0.0.0`, which a `0.0.0-alpha` meets once another term of
  the same set writes a pre-release on `0.0.0`. The
  install then says "No version ... matches", which is the answer.
- **A `v` prefix is read, as npm reads it, and the comment saying otherwise was the
  bug.** `v1.2.3` is `1.2.3`, and so are `=v1.2.3`, `^v1.2.3` and `>=v1.2`:
  `PARTIAL` always accepted the `v` and `maxSatisfying()` always honoured it.
  Refusing it would have made it stricter than npm for no gain, and a tag called
  `v2` is still a tag, since a tag is tried before a range. `isExactVersion()`
  stays strict (`v1.2.3` is not a version a registry lists), so it goes through
  the range path and picks the same `1.2.3`.
- **`~user` is refused, with a message, rather than read as a package.** `~` and
  `~/x` are the home directory and `~user` is a shell's way to somebody else's,
  which `expand()` does not look up (see "Paths" in the root file). It was
  falling through to the npm name pattern, which allows a `~`, and would have
  asked the registry for a package called `~user`. The check is before the
  `file:` and `.tgz` rules, so `~user/ext.tgz` is refused too and is not a
  relative path with a tilde in it. A directory with that name is written `./~user`, and
  the message says to write `./` before it (it names `./~name`, not the typed text). A package genuinely called `~something` cannot be installed
  by name, `npm:` or not (the prefix is taken off first and the check is on what
  is left); none is known and the alternative is a typo that installs the wrong
  thing.
- **`npm:foo@1` is `foo@1`; `alias@npm:foo@1` is refused.** The prefix was caught by
  the scheme rule and reported as an unsupported git source. A leading `npm:` is
  now taken off, which is what npm does for an argument with no alias, and the
  record's `spec` holds the text **without** it (`foo@1`), so `list` shows what
  was resolved. A spec with a `:` in it -- an alias, `name@github:u/r` -- is refused
  where it is parsed: a version, a tag and a range have no colon, so it was a
  guaranteed "No version matches" after a network round trip. An alias is not
  supported because the mount is the package's own name; `--name` is the way to
  another, and the message says so.

### A git source: a tarball from GitHub, or an archive from `git` (SIG-996)

`github:owner/repo[#ref]`, a bare `owner/repo[#ref]`, `git+https://`, `git+ssh://`,
`git+file://`, `git://` and the scp form `git@host:owner/repo.git`, each with an
optional `#ref`. Both halves end as the bytes of a tar archive and the full commit
they are of, and go through the pipeline every other source does -- the tar reader,
the manifest checks, the store -- so nothing about a clone is special once it is
fetched. `git.ts` is the fetch, `source.ts` the reading.

- **Bare `owner/repo` is GitHub, as npm reads it, and the order is what makes that
  safe.** It is tried after the path rules and after the `.tgz` rule, and before the
  npm name: a relative `a/b.tgz` is still a file, `./a/b` still a path, and a scoped
  `@acme/ext` cannot be one because an owner cannot start with an `@`. Nothing is
  ambiguous that was not already refused -- `a/b` was "not an npm package name" --
  so no directory that used to install now installs from GitHub. What it costs is a
  typo: `extensions/thing` meant as a directory asks GitHub for it, so the 404
  says "A directory is written ./extensions/thing", and only for the bare spelling.
- **`name@github:u/r` is still refused, and its message says what to write.** The
  mount comes from the package's own name, and a source written after a name would
  be a second place to say it. The scp form is told apart from it by its user being
  `git` or its host having a dot and a letter in it, which is every real host and
  no `name@spec`. SIG-1006's message now names `github:user/repo` as the way.
- **GitHub: two requests, the second by the commit the first named.** The commits
  endpoint with `Accept: application/vnd.github.sha` turns a branch, a tag, a short
  hash or `HEAD` into one full hash, and the tarball is asked for **by that hash**,
  so the record's version is the commit of the bytes it holds and a push between
  the two cannot split them. The cheaper way is the tarball's own pax global
  header, which carries the commit (`git get-tar-commit-id` reads it) and is one
  request fewer; it rests on how GitHub builds an archive and this rests on a
  documented API, and the tar reader skips a global header on purpose. The cost is
  two of an unauthenticated 60 an hour. No token is sent: credentials are the
  follow-up SIG-1004 and SIG-1005 name, and a **private** repository goes over
  `git+https://` or `git+ssh://`, which is what the 404 and the rate-limit
  message say.
- **Everything else is `git init`, `git fetch --depth=1` and `git archive`, not
  `git clone`.** `git` is found by `which()`, and no `git` is a `CLIError` that
  says GitHub does not need it. Nothing is checked out, so nothing a repository
  holds is ever written as a file, a link or a filter's output, and the tree
  comes out as a tar that the tar reader refuses the usual things of: a symbolic
  link, a `..`, a name Windows will not write. `export-ignore` is honoured, as
  GitHub's own tarball does. A ref is passed to `fetch` as a refspec, so a branch,
  a tag and a full commit hash work and a **short hash cannot** (the server is not
  asked to expand one, and the message says so).
- **What `git` is run with.** The address and the ref follow a `--`. The ref
  is held to a branch-or-tag spelling before anything runs: components of letters,
  digits and `._+-`, none starting with `.` or `-`, no `..`, `.lock` or trailing `.`,
  and no `:`, `^`, `~`, `@{` or space -- narrower than git, so nothing that could be
  an option or a revision expression gets through, and `#semver:^1` is refused by
  name. An ssh address is refused if its host or user starts with `-` or
  contains a `%`, which `ssh` would read as an option. `-c protocol.allow=never`
  and the one transport the address named are set, so a redirect cannot move the
  fetch to another. `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`,
  `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_COMMON_DIR`,
  `GIT_NAMESPACE` and `GIT_PREFIX` are removed from the environment, since a
  program run from a git hook inherits them and `git init` would initialize that
  repository instead; `GIT_SHALLOW_FILE`, `GIT_GRAFT_FILE` and
  `GIT_CONFIG_PARAMETERS` go too. `git` runs with no shell, a 180-second deadline,
  and its stdin closed, so a helper that reads it gets the end of it. A `git.cmd`
  shim, which Windows will not run without a shell, is a `CLIError` saying so.
  `which()` searches the working directory first on Windows, as the shell does, so a
  `git.exe` in the directory the command is run from is the one run: that is
  `which`'s documented rule and is left to it.
- **It never asks.** `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never`, and
  `GIT_SSH_COMMAND` is `ssh -o BatchMode=yes` unless the caller set `GIT_SSH_COMMAND` or
  `GIT_SSH`, which are left alone: a wrapper may not take `-o`, and it is the
  caller's chosen transport. **`core.sshCommand` is the caller's choice too, and
  `GIT_SSH_COMMAND` outranks it** -- so setting the default over it replaced
  `core.sshCommand = ssh -i ~/.ssh/work_key`, the usual way to pick a key among several
  accounts, with a plain `ssh` that offered the wrong one: `Permission denied
  (publickey)` on exactly the private repository this path is for. So `fetchGit()`
  asks the scratch repository for `git config --get core.sshCommand` after `git init`
  (the one view that sees the system, global and `GIT_CONFIG_COUNT` layers the fetch
  is run under) and keeps what it says: `-o BatchMode=yes` is appended when the
  command is `ssh` or `ssh.exe` by its first word and ends in no `;`, `&`, `|`, `#`,
  line break or backslash -- the string goes through a shell, where any of those
  would read the option as another command or a comment -- and any other command is
  passed on verbatim, as a wrapper may not take `-o`. Appending beats leaving it
  alone, since an ssh that prompts is the hang this exists to stop; and beats
  rewriting it, since git appends its own arguments after the string the same
  way. What is not reached is passed on as written and may prompt, which is the
  caller's own command: a first word that is not `ssh` (`FOO=1 ssh`, `env ssh`,
  `exec ssh`), a `;`, `&`, `|` or `#` anywhere in it, quoted or not, and an
  `ssh.variant` that says the program takes no `-o`, which is not read. An ssh that was already told `-o BatchMode=no` keeps it, as the first
  value ssh reads wins. The lookup failing is "none configured". **The HTTPS side
  has no such shape**: `GIT_TERMINAL_PROMPT=0` only ends the terminal prompt,
  and a credential helper from `credential.helper` still answers; `GCM_INTERACTIVE` is
  Git Credential Manager's own switch and overrides only its `credential.interactive`,
  which is the never-ask rule rather than a choice of credentials. A credential helper or an ssh agent that is already
  set up still answers, which is what a private repository needs and the one
  thing a GitHub tarball cannot do. `GIT_ASKPASS` is not cleared: a program that
  graphically asks is the user's own configuration, and clearing it would break the
  caller who set it for this.
- **An address holds no backslash, and `git+ssh://host:owner/repo` is refused.**
  The parser that `hasCredentials()` follows ends an authority at a `\`, and git
  and curl do not, so `git+https://x\:token@host/` is a login to them and no
  credentials to that check -- reproduced against a local server that logged the
  `Authorization` header. A git address is written with `/`, so a `\` is refused
  without echoing the address. npm's documented `git+ssh://git@github.com:owner/repo.git`
  is refused with a message naming the two spellings that work, since ssh reads
  `github.com:owner` as the host. A host in brackets that starts with `-` and an
  scp path that does are refused too, though git blocks both itself. The scheme
  is written to git in lower case, which is all its transport list knows. A
  `?` in an scp path is a query: used, and shown as `?…`. `name@spec` is told from the
  scp form by the user being `git` or the host having a dot, so `git@github:u/r`
  is an scp address to a host called `github`, which is what git would read it as.
- **`git archive` runs the caller's own smudge and `eol` configuration, and nothing
  can switch that off.** A machine with `git-lfs` installed globally runs it on a
  repository that marks files `filter=lfs`. It is the caller's code and not the
  repository's, so it is documented here rather than prevented; `core.autocrlf`
  is set off for `archive` so the same commit is the same bytes on Windows, where
  it is on by default. The tree is archived under a `repo/` directory, as GitHub's
  tarball has its own, so a repository whose only top-level entry is a directory is
  read the same way by both halves. A `url.<base>.insteadOf` in the caller's config
  can rewrite an address to a transport that `protocol.allow=never` forbids, and
  the failure says so and names `insteadOf`.
- **A `git+file://` repository's own config is not run.** `uploadpack.packObjectsHook`
  is a shell command that `upload-pack` runs instead of `pack-objects`, and a local
  fetch is served by the source repository's `upload-pack`. Git reads it from
  protected configuration only (the system, the user's and the command line, not
  the repository's `.git/config`): measured with git 2.54, a hook in the source
  repository did not fire. An older git is outside what this has tested.
- **Known and left:** the size limit is checked after `git` has written the archive,
  so a very large repository is bounded by the 180-second deadline and not by
  `DOWNLOAD_MAX`; and `github:` resolves a short hash (GitHub's commits endpoint
  does) where `git` cannot.
- **The version is the full commit, and the package's own is not kept.** The
  record's `version` and its directory are the 40 (or 64) hex digits, which is
  what ticket SIG-996 asked for and what makes the same commit the same install.
  `list` shows all of it. What is typed after the `#` is the record's
  `source.ref`, so the record says both what was asked for and what it was. A
  reinstall of the same commit is `<sha>.1`, as for any version.
- **`--integrity` is refused for a git source.** A digest of an archive that `git`
  or GitHub built says nothing about the commit, and the same commit is not the
  same bytes across git versions. The pin is a full commit hash after the `#`, and
  the message says so. There is no `(unverified)` and no stderr warning for it
  either: a ref that is a branch is a moving target on purpose, and one that is a
  hash is pinned.
- **Credentials follow SIG-1004's rule, and one thing differs.** `git+https://` and
  `git://` refuse userinfo with `hasCredentials()`, and a query is used and shown as
  `?…`. An ssh address's **user** is kept, because `git@` is how every host is
  reached and `…@` over it would hide which one -- that is `redactGitUrl()` in
  `download.ts`, beside `redactUrl()` -- but a **password** in one is refused. What
  `git` prints is scrubbed too: it quotes the address, and for a `file:` URL it
  quotes the _path_, so the query is taken out of its output as text rather than
  by matching the address, which a test found leaking before this was written.
- **A repository that needs a build is refused, with a sentence that says why.**
  A clone is unbuilt source, nothing in it is run, and there is no build step: a
  package whose manifest names `./dist/extension.mjs` that the repository does not
  commit fails `kindOf()`, and the refusal ends "This is a git source, installed as it
  is committed: nothing in it is built or run, so the repository has to commit the
  files the extension runs." (`UNBUILT`, said of that failure only.) A repository
  whose `dependencies` are not in it has them installed by SIG-997's dependency
  step, as any package does, with install scripts still off. Not decided here: whether `sigil build` should be told to commit
  `dist/`.
- **Tested with `fetch` stubbed and `git` for real.** `timedFetch()` is https
  only, so a local HTTP server would have been a test of the stub rather than of
  the fetch; the GitHub half stubs `fetch` as the npm tests do. The `git` half runs
  the real thing against a repository made in the test's own directory and reached
  as `git+file:///...`, gated on `git` being on the `PATH`, and the symbolic link
  is written into the index with `update-index` so a platform that cannot make one
  can still test refusing one. The environment, the `GIT_DIR` strip and the ssh
  default are asserted on `gitEnvironment()` directly.
