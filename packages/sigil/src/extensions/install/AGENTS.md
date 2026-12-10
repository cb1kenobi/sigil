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
  is. Dependencies (SIG-997) are a follow-up; git sources (SIG-996) are below. A **link**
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
  `^`, `~`, `x`, `*`, a leading `v`, `>= > <= < =`, whitespace for "and", `||` and a hyphen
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
  whose `dependencies` are not in it is refused by the existing check until
  SIG-997's dependency step replaces it, which is where a clone gets it without
  calling it. Not decided here: whether `sigil build` should be told to commit
  `dist/`.
- **Tested with `fetch` stubbed and `git` for real.** `timedFetch()` is https
  only, so a local HTTP server would have been a test of the stub rather than of
  the fetch; the GitHub half stubs `fetch` as the npm tests do. The `git` half runs
  the real thing against a repository made in the test's own directory and reached
  as `git+file:///...`, gated on `git` being on the `PATH`, and the symbolic link
  is written into the index with `update-index` so a platform that cannot make one
  can still test refusing one. The environment, the `GIT_DIR` strip and the ssh
  default are asserted on `gitEnvironment()` directly.
