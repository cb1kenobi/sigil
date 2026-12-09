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
  replaced it. Install scripts are still never run. Git sources (SIG-996) are
  their own follow-up. A **link** is not checked: it is used where it is, and a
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
  `^`, `~`, `x`, `*`, `>= > <= < =`, whitespace for "and", `||` and a hyphen
  range, with npm's pre-release rule (only where the range wrote one on the same
  `major.minor.patch`) and the update check's `isNewer()` for ordering. Anything
  else is "no version matches", not a guess. The registry is `registry.npmjs.org`:
  `npm_config_registry` and scoped registries are not read in v1.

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
  fetch another pnpm. `yarn` is the classic CLI's spelling, which Berry rejects; its error is
  shown as it came. The flags were each run against npm 11, pnpm 12 and bun 1.4
  and nothing else.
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
- **Install scripts are never run, and the extension is told.** After the install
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
  linker store (`.bun`) is not walked: the default layout is. **The scan is of what the manager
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
  process that is slower is stopped (through a shell, on Windows, `taskkill /T`, since
  the child is `cmd.exe` and the manager its child; not verified there), with what it
  had printed, **and waited for** before the install says so,
  because the scratch directory is removed next and must not be written to (it is
  given up on 10 s after the stop if a grandchild holds its pipes, and then that
  grandchild is left running: a process group would end it, and is not done; the
  message still says "was stopped"). One that cannot
  be started says why. The mount is also asked once, unlocked, before the manager runs, so
  a name held by another extension is refused before the minutes, and again under the lock.
  On Windows a `.cmd` is started through a shell, with the path quoted and the
  arguments the fixed ones above, because node will not start one without.
- **A dependency name that is a path is refused before anything is run**, as
  `assertComplete()` did: the names are keys of `dependencies` and become
  directories under `node_modules`.
- **Not done, and not an oversight:** progress while the manager runs (the install
  is silent until it ends); `optionalDependencies` and `bundledDependencies`
  are the manager's and are not checked by the no-op test, which asks about
  `dependencies` alone; pinning the manager's version; running an install script
  the user opts into (`--allow-scripts`).
- **Decisions to confirm:** the return type above; peers are not installed;
  project configuration files in the package are deleted; the order of managers.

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
