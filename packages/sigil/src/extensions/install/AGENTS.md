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
  3. A name ending in `.tgz` that has no scheme and is not a scoped package name (`@scope/name`, nothing more) -- a file.
  4. A git source (SIG-996, below): `github:u/r`, `git+https://`, `git+ssh://`,
     `git+file://` and `git@host:path`, each with an optional `#ref`. `git://` and
     `git+http://` are refused (SIG-1409, below). Any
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

  **The rule is asked for two purposes, and the context decides words and one
  rule about ends, never the answer (SIG-1024).** `parseSource(text, { context })`
  is `install` for what was typed after `extensions install` and `declaration` for
  a value of a schema's `extensions`, which `locate()` in `manifest.ts` asks. A
  value is the same kind in both and the same values are refused (a test reads
  both contexts over the refusals in a list). What differs is, first, the
  words: an install says `Cannot install X: ...` and a declaration the reason
  alone, with no value in it and nothing about installing -- through `refuse()`; six sites
  that never said "install" (a `file:` URL that is relative, the one that
  `fileURLToPath()` refuses, a space or a backslash in an https URL or a git address,
  and `.` as a repository) are one text for both -- because its caller
  (`The extension "X" is neither a path nor a package name (reason)`) has named the
  value and `extensions list` is where it is read. One `refuse()` carries both
  texts at each site, so the two cannot be edited apart from the throw they
  describe. Second, whitespace at either end: an install refuses it, as a stray
  space from a paste or a quoted argument; a declaration **keeps it at the end of
  a path** that starts as one (`.`, `/`, `\`, `~/`, a drive or a UNC name; "whitespace" is
  JavaScript's `\s`, so NBSP and a line separator are kept as well as a space) (`'./x '` is the file with the space, which `resolve()` took before
  SIG-999, and a file name may end in a space everywhere but Windows) and refuses it
  anywhere else, where it is no name and no URL. `Cc` is never kept: a newline
  or a bell at either end of a path is nobody's file. The other answer, trimming
  in a declaration, was refused for the reason a trimmed value always is -- two
  spellings of one thing, one of which names a different file. Also left out of
  the declaration's refusals is the install's policy about what may be
  **recorded**: a URL or a git address with credentials is refused in both, but
  says only that, since a declaration is never recorded.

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

  **The name is the archive's, so an npm source holds it to the one asked for
  (SIG-1408).** A registry does not check the `package.json` inside an archive
  against the name it was published under (`darcyclarke-manifest-pkg@2.1.15`
  holds one that says `express`), so `install cool-ext` could replace an
  installed `deploy` as its upgrade, with `cool-ext` only in the last line.
  `inspectUnpacked()` refuses an npm archive whose `name` is not exactly the
  one asked for, scope included, nameless included, before the dependencies,
  over an installed extension or not and `--force` or not. `npm:foo` asks for
  `foo`; an alias is refused already. What it costs is that a published package
  whose name really does differ cannot be installed from npm, and that a record
  such a package left before this cannot be upgraded. A dry run of an npm record
  reads no archive, so it can still say `would upgrade` for one the upgrade
  refuses, as for a renamed package.

  A URL, a git repository, a file and a link have no second name, and refusing
  a changed address would break the recorded upgrade from `a.tgz` to
  `b.tgz`. They keep the behavior, and every install or link over a readable
  record returns it as `replaced`, read under the mount's lock, which the
  command prints with its name, version and source (redacted and escaped as
  `list` shows one). That is every source, npm included, and `--force` over a
  different package. It is a report after the fact and not a question: what was
  replaced is gone, and a caller of `installExtension()` has to read
  `replaced` itself.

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
  a URL download a credential: a registry's token is the `.npmrc` one (SIG-1019,
  and only for an npm package), and a signed address does it in the query.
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
  `sigil package` gets it for the same messages -- and it is exported from
  `@ttylabs/sigil/extensions/install` beside `timedFetch()`, so the toolchain calls
  that one rather than a copy: every address `runtimes.ts` prints (SIG-1036) goes through
  it, though none holds a secret today, because the toolchain builds those addresses
  itself and the day a mirror or a credentialed URL is configurable they must already
  follow the one rule. Its status lines (`fetchNote()`) carry no address at all; it is
  the errors that do. `packages/cli/test/runtimes-redact.test.ts` mocks `redactUrl()` to a marker, as
  serving a secret would need a seam on production code. The file name in a message is read off the redacted address too; the verification record on disk still keeps the raw `file` and `source`, which nothing prints, so a configurable mirror with a credentialed address would have to settle that before it records one.
  What cannot be told from text and is left alone: a password holding a raw `/`
  (`https://tok/en@host/x` is a host `tok` and a path), which a parser reads the same
  way, and anything with a space or control character that is **not** an https
  URL (an `http://` or a git source being refused), which is best effort. A
  `redactUrl()` over text looks for `scheme://…@` **anywhere** in it, so a quoted or
  pasted address is covered, and is generous about what userinfo is, where
  `hasCredentials()` is exact: the first only prints, the second decides.
  **No slashes is an authority too (SIG-1061).** The parser reads `https:user:pw@host`,
  `https:/user@host` and `https:\user@host` as `https://user:pw@host`, so a
  password written that way was printed in the clear by every message that echoed
  it: the pattern needed a slash after the colon. (`parseSource()` takes the URL
  branch only for `https://`, so these reach it as an unreadable source and are
  refused, not fetched.) It is checked against `new URL()` for each spelling
  rather than assumed, and the rule is the parser's. For `http`, `https`, `ws`,
  `wss` and `ftp` any run of slashes and backslashes, none included, comes
  before the userinfo and a backslash ends it. In `redactUrl()` whitespace ends it
  too, so that with no slash to anchor it a userinfo cannot run across a sentence
  (and a run of `ws: ` stays linear). Any other scheme, one letter included, has
  an authority only after exactly `//`, and there a backslash is part of the userinfo
  (`ssh://SECRET:P\W@host` is the user `SECRET` to the parser), so
  `git:u@host` and `git+https:u@host` are paths and `hasCredentials()` leaves them
  alone, while `redactUrl()` still hides one with a run of slashes of any length
  as it did before. The slashless pattern wants the scheme to start a word, so
  `follows: a@b` and `Windows: a@b` are prose, and a `ws:` inside a path is not
  a scheme; that also keeps it linear on a long run of `ws:`, which was
  quadratic without it. `file:` is not in the special list because it has no
  userinfo (`file://u@h` does not parse), but `file://u@h` is still hidden by the
  slashed pattern. `hasCredentials()` and `redactUrl()` agree on each spelling
  but one, and the tests assert both: `https:user:p w@host` is a credential to the
  parser, which percent-encodes the space, and to `hasCredentials()`, while
  `redactUrl()` stops at the space and prints it, a spelling nobody writes given
  up for readable prose. Left readable on purpose: `C:\Users\x` and
  `C:foo@bar`, where a one-letter scheme is a drive and needs two slashes to be
  read as a scheme, and `mailto:a@b.c`. Left over-redacted on purpose: an `@`
  in a query with no path before it, `https://host?mail=a@b`, prints as
  `https://…@b` -- a password may hold a `?` or a `#` and what is printed errs
  towards hiding it, at the price of that host. `https://host/p?mail=a@b` is
  `https://host/p?…` as before. **One rule for "is this an address", and a search that is linear
  (SIG-1067).** `isAddress()` asks the same heads `redactUrl()` finds userinfo
  after, so `manifest.ts`'s `shownValue()` no longer has a test of its own: it used to
  want a slash after the colon, and a declared `https:user:pw@host` was printed whole
  in an error. A bare `https:` is an address to it, a drive (`C:\x`) and a path are not, and
  a path is shown whole, `?` and `#` included, except where it reads as an address: a drive written with two separators (`C://x`, `C:\\x`, which is how a scheme of one letter is written) and a word that starts like a special scheme (`ftp:notes#1`) are cut at the `?` or `#`, which is what the rule says and a rare thing to name a file. The old pattern was quadratic
  twice over, which is not what the `ws:` fix reached: a scheme that may start at any
  offset of a word scans to the end of it from every one (`'a'.repeat(100_000)` was
  four seconds, twenty-two on `main`), and a head with no `@` after it scans to the
  next slash, so `'https:a '.repeat(n)` did a scan per word. So a head starts only
  at the start of a word -- a maximal run of scheme characters, with leading digits
  and `+.-` allowed, so that `1https://@h` is read as it always was -- and the userinfo is the last `@` before the
  next slash, found **once** for each stretch of text between slashes and shared by
  every head that reaches it (a stretch ends at a slash, at a backslash too for a special
  scheme or a run of slashes, and at whitespace as well for a special scheme, which is
  SIG-1061's rule carried over). It is a loop and not a pattern
  because a pattern has nowhere to put that sharing. The output is the old
  pattern's on every input that was tried -- a throwaway run of 1.5 million random
  strings of schemes, slashes, `@`, `?`, spaces and digits, which found no
  difference -- and a test builds every spelling of an authority the parser reads
  from its parts and asserts that none of its secret survives. `strip()` was the third: the pattern for the two ends of the text is tried from
  every start inside a long run of spaces or controls, so it is a loop now, and
  `isAddress()` would otherwise have put it in front of every declared value. The timing tests are
  a **growth ratio** and not a deadline (SIG-1077): each shape is read at a size
  and at four times it with `growthOf()`, and must cost under ten times as much,
  where a linear pass is about four and the old pattern between thirteen and
  twenty-nine. A fixed limit of a second was what a loaded runner fails. The sizes
  are 2,000 to 4,800 characters before the fourfold, so that a regression is a few
  seconds of failing run (the first version, at two and a half times that, was
  minutes against the pre-SIG-1067 pattern and ended in the runner's timeout rather
  than in the ratio, so the test also carries a timeout of its own). Sabotaged by
  taking the stretch memo out of `hideUserinfo()`, which read 16.1 and 16.6 on the
  two shapes that reach it and failed both. A limit is not immunity: on `growthOf()`'s
  wall-clock fallback, forced, under 20 busy processes on 18 cores, a linear read
  went over ten in 4 of 60 runs; CI is less oversubscribed, and the other callers
  share it.
- **The record keeps the redacted form, so a URL with a query is not fetched again.**
  `source.url` is `https://host/x.tgz?…`, which is no longer a URL that can be
  fetched. `extensions upgrade` (SIG-1035, below) skips such a record and says to
  install it again from the address; keeping the query in another place was refused,
  because recording it again is the thing this decision exists to prevent. `list` redacts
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
  stood 30 s, or whose holder is gone, and two waiters in the same instant, and the result is two installs
  that were already serialized only by age running together, which is what the
  store was before this.
- **A holder whose process is gone is taken over at once, and not when its lock is
  30 s old (SIG-1041).** The token is `<pid>:<random>`, and a waiter that finds a
  lock held asks `process.kill(pid, 0)`, which sends nothing: `ESRCH` is no such
  process, and the lock is removed the way a stale one is (the token read back first,
  and deleted only if it still holds that token). `EPERM` is a process that is there
  and belongs to somebody else, which is alive, as is any other answer. A killed
  install used to cost the next caller up to 30 s, and a caller whose `wait` is
  shorter than that a refusal naming a lock nothing held. Three things it does not
  do. It does not trust the answer when the lock is **old**: an old lock is taken over
  whoever it names, so a pid the system has reused for something else holds nothing for
  ever, and a live holder that has stood 30 s is the case the age rule already
  accepts. It does not read a token that is not a plain positive pid and a colon --
  `0` and a negative number name a process **group**, and `kill(0, 0)` succeeds -- so
  an empty token (a lock made and not yet written to), a token written by a version
  of this that had another shape, and one somebody edited are judged by age alone. And
  it is a statement about **this machine's** process table, so it holds as the
  clock rule above does, for a store that is local: a store shared by two containers
  with their own pid namespaces would read a live holder in the other one as gone. A
  store like that is not a supported one. It runs on Windows too, where `process.kill(pid, 0)`
  answers the same two ways. Proved across real processes in
  `lock-processes.test.ts`, where a child takes the lock and is killed with
  `SIGKILL` while holding it, and the next caller, with a `wait` of 5 s, runs at
  once; the unit cases are in `lock.test.ts`.
- **The lock is not renewed, and that is a limit on what runs under it.** A holder
  that is **alive** and runs longer than 30 s has its lock taken over, since nothing
  touches the file's `mtime` again. What runs under the lock today is a rename, a
  record write and a sweep, and an uninstall's `rmSync()` -- seconds at the worst. If
  anything slower is ever put under it (an upgrade must not be: download and extract
  first, as an install does), the lock needs a heartbeat that rewrites the token or
  sets the `mtime` on an interval, and that has to be settled before the code goes in.
- **Two processes of one mount are tested as two processes, and a platform branch is
  tested on every platform.** `lock-processes.test.ts` starts `node` once per
  install from the built `@ttylabs/sigil/extensions/install` and holds them at a gate
  -- a child writes a file when it is ready and the parent writes another when all of
  them have -- so they leave it together and nothing is synchronized by a sleep. Run
  against a build with the lock taken out, the record names a directory that is gone.
  `lock-platform.test.ts` forces `process.platform` and has `node:fs` answer
  `EBUSY`, `EPERM` and `EACCES` on create and on release, which is how the Windows
  half is reached from a Mac and the other half from Windows.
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
  `npm install` would have worked in that directory. (An **explicit** registry is the one
  thing passed on: see "A registry the caller named reaches the dependency install" below.)
  The direct registry fetch --
  of the **package itself**, before this step -- reads `.npmrc` files and a
  `_authToken` itself since SIG-1019 (see "`.npmrc` files are read by the installer
  itself"), so a private package can be installed by name as well; the two are
  different code reading the same files, and the manager is still the one that
  reads everything else in them (`_auth`, certificates, a proxy).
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
  reach the manager by themselves, so while it runs (and, with a spinner, for as long as
  that lives: SIG-1444) the process listens for `SIGINT`, `SIGTERM`, `SIGHUP` and, off
  Windows, `SIGQUIT` (`^\\`, SIG-1063: the group is why a terminal's `^\\` no longer reaches
  the manager) and signals the group with the same one. If another listener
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
  child of whatever manager it is (a program as well as a `.cmd`); a `taskkill` that fails and does not account for the tree says
  something it started may not have ended (see "A non-zero `taskkill` is not a tree that
  survived", below), and the helper has no deadline of its own. A grandchild that left the group (its own `setsid`) is not
  reached: the install is given up on 10 s after the stop if one holds the pipes, that
  message says "was stopped, but something it started did not end" rather than only "was
  stopped", and the group's number is not signalled again after that, since it may be
  somebody else's by then. One that cannot
  be started says why. The mount is also asked once, unlocked, before the manager runs, so
  a name held by another extension is refused before the minutes, and again under the lock.
  On Windows a `.cmd` is started through a shell, with the path quoted and the
  arguments the fixed ones above, because node will not start one without.
- **A stop is the shared one's, and the two-turn wait is not (SIG-1448).** The `SIGTSTP` and
  `SIGCONT` listeners are `src/util/suspend.ts`'s: `track()` registers every install there,
  manager or not, which closes the case of a spinner drawn between managers, and keeps an
  app's own spinner and an install from taking each other for a host. An install with a
  group is a `hard` holder, so the installer still stops itself with `SIGSTOP`; with none it
  stops by `SIGTSTP`. It lets go `atOnce`, as it took its listeners off before, and
  `SIGCONT` still reaches every group, stopped by it or not. `close()`'s two turns stay
  here and are not `removeSignalListener()`: `close()` must not resolve until a signal that
  arrived has been handled, and a listener left behind would let the install resolve and its
  caller carry on first. Where the text below says the process listens or stops itself, it
  is through that module.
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
    starts is. Three tests use it, the third on Windows only (SIG-1084): one that the install
    runs and the stub's `process.execPath` is that executable, and the timeout test over both
    kinds of manager, asserting the manager **and** the child holding its pipes are gone by pid.
    On Windows that is `taskkill /T /F` against a process node started without a shell. What it
    cannot show is how a particular real manager behaves under `taskkill` (a launcher that starts the
    real one, say): that is the stand-in's limit -- and a child it starts without `detached` is ended
    by the stand-in's own job object whether or not `/T` ran (SIG-1084), so only the detached case
    is the stand-in telling the two apart -- and so is a first argument that is not a word
    (`--version`, which node answers itself, or an option): only `install` and `config`
    are asked of it, and a package holding a file of that name would be run instead. On POSIX it
    adds nothing the shell shim does not cover, since both are started directly in a group of
    their own: it is there so the helper is exercised wherever the suite runs.
    Sabotaged on POSIX by dropping
    `detached`, which fails both timeout cases; the Windows half was sabotaged on a Windows runner
    in SIG-1084, by removing `/T`, which fails the detached cases and the shim case.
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
    a Bun program that reads it through `kernel32` on it since SIG-1166, and `Get-CimInstance
    Win32_Process` through PowerShell where there is no bun, since `tasklist` has no parent),
    because after the timeout it is gone and would prove nothing; a git has to be in it, every pid
    in it must then be gone, and the message must not say something "did not end". Sabotaged on
    POSIX by dropping `detached`: bun's `git` outlives it and the test fails on that pid
    (measured). **Limits:** the timeout is 8 s off Windows and 30 s on it, sized so that the
    request has arrived and the table has been read first -- a runner too slow for that fails
    ("bun was not in the process table", "git was not under bun") rather than passing. What
    Windows showed at first was that the tree is gone and the message is right, **not that `/T`
    was necessary**: libuv may put a child in a job object that ends with its parent, so killing
    bun alone could end git too. SIG-1084 measured it, and the answer is that `/T` is necessary
    and this test shows it: removing `/T` fails it on Windows, naming `git.exe` and
    `git-remote-http.exe` (see "What the real-manager tests did not show" below). It is one
    manager, one version, and `git` is the one child it was shown to start; the other managers
    are in the same entry.
    **The tree is walked by creation time on Windows, and a pid in use is not a process still
    running (SIG-1087).** One run failed with `a process bun started:  (6356) is still running`:
    a row with an empty path, in the tree read before the stop, with bun and git both gone.
    The log could not say what it was, so what is recorded is the mechanism that fits and
    what the next failure will say. Windows never rewrites a parent pid and gives a pid out
    again, so a process an earlier one of bun's number started still names it, and looks like a
    child for as long as it lives; and a pid read as a child may be another process's by the
    time it is asked about. The read now carries the creation time and the name
    (`$_.CreationDate.ToFileTimeUtc()`, `$_.Name`); `descendants()` takes a child only if it is
    not older than its parent, and `expectProcessGone()` reads the table again when a pid is still
    in use and counts it gone if it was created at another time. Both are by identity, never by
    "has no command line", since a process the test cannot name is exactly what it must not
    skip, and bun and git are still asserted gone. The failure message gives pid, parent,
    creation time, name and path of the row, and what the pid is now. **Not done:** the 5 s wait
    is not longer (nothing says the stop was slow; the table is read again after it, which is
    PowerShell's start-up later, so a child that dies in that window passes where it would have
    failed, and a re-read that does not contain the test's own process is a failure rather than
    proof of anything) and `conhost.exe` is not excluded by name,
    since nothing says it was one; if the next failure names one that is still alive and was
    created after bun, it is a child the stop missed or a console host to exclude by name,
    with the evidence. The creation-time rule is proven by `descendants()` over a table, on
    every platform (sabotaged by dropping the comparison); the PowerShell read is proven by
    the Windows jobs only.
  - **A non-zero `taskkill` is not a tree that survived, and a tree that did is still said
    (SIG-1100).** Two Windows runs (node 24, PRs 1037 and 1038, jobs 149773370757 and
    150180718918) failed the real-bun case with "was stopped, but something it started did not
    end" and the test failed on the message before it asked whether the pids were gone. Which of the two causes of that
    message it was is settled by the clock: the case took **30757 ms** and **30822 ms** against
    a 30 000 ms timeout, and the other cause, the 10 s `giveUp` on a pipe that is still held,
    would have put it past 40 s; so it was `taskkill` failing to start or exiting non-zero, 0.8 s
    after the stop. What the exit means is **undocumented**: Microsoft's page for `taskkill` lists
    no exit codes. What is observed is `128` for a process that was not running when
    `taskkill` came to it (Buildbot's issue 6140: `TASKKILL /F /PID n /T`, "returned non-zero exit
    status 128", with `ERROR: The process with PID a (child process of PID b) could not be
    terminated. Reason: There is no running instance of the task.` for the child that had
    already ended and about twenty `SUCCESS` lines for the rest, "the tree was killed" and the
    job failed anyway; Codex's plugin issue 423 for a lone missing pid), and an exit of `1`
    for an invalid argument. So the exit code is a guess about the first failure and says nothing of
    the others, and that the run's own cause was `128` is **inferred, not seen**: `taskkill` was
    run with `stdio: 'ignore'`, and neither failure kept its exit code or its words.
    - **What is done.** `endTree()` keeps what `taskkill` prints and its exit code. A zero exit
      is a tree that ended, as before. A non-zero exit is excused in one case only (the
      code was `128` here, and is not asked any more, see SIG-1123 below): `taskkill` named a
      process other than the manager (so it walked a tree, and the manager's own number alone is
      a manager that was already gone, which leaves its children where they are), and **every**
      number in its output is no longer running after up to 2 s.
      The manager's own line names its parent, which is the installer and not in the tree, so
      this process's number is not asked about (found in review: real output has it, and a stand-in
      that printed pid 4 hid that). The numbers are read out of the text with a pattern for digits and not for its sentences,
      because the sentences are translated and the numbers are not (a French run is a test). They
      are asked about with `process.kill(pid, 0)`, which is `processIsGone()` from `which.ts`, the
      one definition the lock's holder check and `@ttylabs/pty` share; on Windows libuv answers it from
      `GetExitCodeProcess`. A process it cannot ask about reads as running, which keeps the
      message. Anything else -- a refusal that names nobody, a non-zero exit that names nobody but the
      manager, a survivor, a `taskkill` that cannot be started -- says "did not end" as before, **and now
      says why**: the exit code, the numbers still running, and what `taskkill` printed, under
      what the manager printed. No process listing is run, in the product or anywhere, and
      nothing here runs on POSIX.
    - **The manager's `close` waits for that answer.** `child.kill()` after `taskkill` is not
      the only thing that ends the manager: `taskkill` kills it, and `close` could come before
      `taskkill`'s own, so a failure set a flag after the message had been read. `giveUp`
      is cleared once the answer is in rather than when `close` comes, so a `taskkill` that
      never answers is still given up on at 10 s, with "its output was still open ten seconds
      after it was stopped" as what is shown.
    - **Limits, recorded rather than fixed.** A process `taskkill` never named is not looked
      for, which is the trust a zero exit already had; a number that Windows has given out again
      within the 2 s reads as a survivor, which keeps the message and costs nothing else; and a
      non-zero exit from a mixed run, some processes not found and some refused, is judged by the
      liveness of the refused ones and not by the code. What `taskkill` prints is kept to
      16 KiB, and an answer longer than that is **never excused**, since its pids past the cut
      were never read and a refusal there would be a survivor reported as ended (found in
      review; `flooded` is the case, 400 lines over a gone pid and the survivor's line after
      them, and it fails with the cut ignored; its stand-in sets `process.exitCode` rather than
      calling `process.exit()`, which drops what is still queued once the pipe is full, so on
      Ubuntu's CI the survivor's line never arrived and the case failed there). The next real
      failure now carries `taskkill`'s exit and output in the error, which is what SIG-1084's
      item 1 was missing -- and that includes the ten-second give-up, which is where a real
      survivor is reported: one that still holds the manager's pipes keeps `close` from ever
      coming, so `giveUp` adds `taskkill`'s answer when it has one (found in review).
    - **Proved off Windows, and not on it.** `the stop of a tree on Windows` fakes the
      platform for the length of the stop (`process.platform` redefined as `win32`, put back after) and
      points `SystemRoot` at a `System32/taskkill.exe` that ends what the mode says, prints
      what it is told to and exits as told, over a real manager and a real child holding its pipes.
      The cases that must not say "did not end" are a gone tree (English, and French, under 128,
      255 and 1: SIG-1123); the ones that must are a survivor (under 128 and 255), a
      refused command line that names nobody, only the manager named (under 128 and 255), no
      `taskkill`, an answer cut past its survivor (`flooded`) and a `taskkill` that was itself
      killed. Sabotaged five ways (two of them, ignoring the exit code and excusing any
      exit code, are the rule since SIG-1123, and its 255 cases ask for them now), each failing only its own
      cases: the old rule (any non-zero), ignoring the exit code, not asking whether anything is
      still running, counting the manager's own number as a tree, and excusing any exit code;
      and a sixth, the `close` that does not wait for the answer, fails five, since the
      stand-in answers 400 ms after it has ended the manager. The give-up is its own case: the
      survivor is started `detached`, out of the group the stop kills, so only `giveUp` can
      report it, and leaving `taskkill`'s answer out of that message fails it and nothing else.
      What is **not** shown is what the real `taskkill` prints and exits with in the race,
      which is what the first failing Windows run will say -- and it said `255`, below.
    - **The exit code is not asked at all, only the processes are (SIG-1123).** The next Windows
      run (PR 1052, job 150613866143, node 26) failed the same real-bun case with the 128 rule in
      place and `taskkill /T /F exited 255`: eight lines, `SUCCESS` for seven processes and
      `ERROR: The process with PID 2636 (child process of PID 5396) could not be terminated.
      Reason: There is no running instance of the task.` for the eighth, which is the number
      the other lines name as the parent of two of the ones it ended, so it was a process that
      had ended while the walk went on. It is SIG-1100's case in every particular but the code,
      so the code is a way `taskkill` fails and not the evidence that the tree is there:
      `128` and `255` are both observed, nothing documents either, and a third would have
      been the next failure. What a non-zero exit is excused on is now the two conditions that
      were always the evidence -- `taskkill` named a process other than the manager, and every
      number it named is no longer running -- under any exit code. **Kept:** numbers and not
      sentences, since the sentences are translated; an answer cut at 16 KiB is never excused;
      and a `taskkill` that was killed (a `signal` and no code) is never excused either,
      since it did not finish the walk and what it had named says nothing of what it had not
      reached. **That guard is POSIX's:** libuv reports a signal on Windows only for a child this
      process called `kill()` on, which nothing does to `taskkill`, so one ended from outside
      there (antivirus, a crash) arrives as a numeric code and is judged by what it named. The
      `killed` case proves the guard with POSIX signal semantics only, and a code in the NTSTATUS
      range (`0xC0000000` and up) is not refused for it because the stand-in cannot exit with
      one on the platform the suite runs on; it is a limit, from reading libuv and not from a run. **What it costs:** an exit of `1` over a tree whose every named process is gone
      is excused too, where it was not. A refusal of the command line names no process, and
      the stand-in (`invalid`) prints `ERROR: Invalid argument/option` for it, and it is
      kept; a code that says "failed" over a walk that named processes and left none running is
      a tree that ended, which is what the message "did not end" would have got wrong. The
      cases above run under 128, 255 and 1, and were sabotaged three ways, each failing only its
      own: keying on 128 again (fails the 255 and 1 cases, and the 255 survivor too, whose "still running" line is only
      written for a walk it asked about), excusing a
      `taskkill` that was killed, and not asking whether anything is still running (fails the
      three survivor cases). **Not shown:** the real exit and output are Windows's, and the 255
      case is proved with a stand-in over the output the ticket quotes, not with a real
      `taskkill`.
    - **The real-bun case reads the process table until it holds the tree, and finds bun by
      either spelling or by parentage (SIG-1123).** The same case failed on a rerun (PR 1054,
      job 150631689950, node 22) with `bun was not in the process table` and an empty list,
      45.7 s into a test whose timeout is 30 s. It read the table **once**, when the fake server
      first saw data, and found bun by the path it was started as or its `realpathSync.native`
      form. The log cannot tell the two causes apart, and both fit: PowerShell starts slowly on a
      loaded runner and reads the table after the stop, when there is no bun to find; or the
      table spells the path another way than the two it was looked up by. So both are covered
      and neither is claimed. The read is repeated until a table holds bun with a `git` under
      it or the install is over, which is what a slow start needs; `bunIn()` falls back to the
      process this one started under bun's name (`name` is Windows's, and `ps` has none), which
      is what a spelling needs; the listing is read once before the install, which warms it and
      fails with "holds nothing of this process" if it cannot be read at all; and a failure says
      how many reads there were and of how many rows. What the test proves is unchanged: bun, and
      the git it started, were in a table before the stop and are gone after. **Limits:**
      the fallback is keyed on this process's pid, which every test file of the threads pool
      shares, so a bun another file started directly at the same moment could match it (it
      would need a `git` under it to be taken, and the failure says what was read); a read of
      the table has a deadline (`LISTING_DEADLINE`; SIG-1127 says why, and since SIG-1213 the
      figures are under "The listing's numbers" below) and is killed when it passes
      it, the failure naming the listing and the time (SIG-1126; `processes()` takes the listing
      and the deadline, so a stand-in that never answers proves it); and a first
      read that takes longer than the whole timeout still misses the tree, which a longer
      timeout and not a better read would fix, and nothing says it was that slow. The retry is
      sabotaged on macOS by making the first read empty (the old single read fails with the
      new message, the new loop passes) and the parentage by removing it; the Windows jobs
      are the only real proof of either.
    - **The real-bun case's steps share one budget, and what runs out first is named (SIG-1128).**
      Each read has a deadline of its own, `LISTING_DEADLINE` (SIG-1126's 40 s; 20 s for a while,
      which a cold first read on node 22 failed; 40 s again in SIG-1127; set again in SIG-1213),
      and the case makes several slow steps in a row --
      the first read, the install with its stop (`INSTALL_WINDOWS`, 30 s in SIG-1128), the reads that wait for bun and
      git to show up, and the wait and read that check the tree is gone -- each with a limit of its
      own and none counted against the others. A run in which each was slow and one read hung
      reached vitest's timeout (90 s then) first, and that failure says only that the test timed out, which is
      what SIG-1126 set out to stop. Now `budgetOf(BUDGET)` is made when the case begins.
      `BUDGET` is `TEST_TIMEOUT` less 15 s (the timeout was 90 s, then 120 s in SIG-1127; the
      same shape `new-linters.test.ts` gives its install and two lint runs). Every read is
      `listed(spent, step)`: it gets at most
      `LISTING_DEADLINE` and no more than is left, and one that does not answer fails as
      `<step> failed after it was given N ms: listing the process table ... timed out`. A step
      that begins with nothing left says so (`the budget ran out in <step>`, since SIG-1149) without starting. The
      install is checked rather than shortened: `spent.need('the install', timeout + 10_000)` fails
      naming it if less than its stop and the 10 s the manager's own `giveUp` may add is left (it
      checks the start, and the install is bounded by that stop and not by the budget), because an install
      given less than its stop has less time for bun and git to start and then fails as "no read
      held bun with git under it", which is the wrong thing to blame. The 15 s over is what ending
      a process and reporting it cost; a budget that ends before the test's timeout puts a named failure first
      whatever the steps took before it, and a first read that leaves the install less than its stop is refused at
      the install with that number rather than timing out at the test's timeout. `copyExecutable()` and the
      server's `listen` ran inside the budget with no limit of their own, and a hang in either
      ended as vitest's unnamed timeout, as did a read given only a few ms by a nearly spent
      budget, which said the listing timed out after those ms: both are SIG-1149's, below.
      `expectProcessesGone()` reads the table **once** for every process it checks, where it was
      once for each one still running after its 5 s poll, and each of those was a read that could
      take its whole deadline. **Measured first, on macOS, before building the budget** (three runs
      of the real case at a load of 15 to 21): a read took 42 to 79 ms, and the check read the
      table **0 times** -- every process was gone by the first look or within one 25 ms poll. So
      the multiplication is a failure-path cost (a tree of four, a survivor, four reads each up to
      the read's own deadline) and one read removes the multiplication and not the risk, which is what the budget
      is for. Windows is SIG-1127's, below. **Proved** with stand-ins that use the
      budget up: a pause and then a read that never answers fails naming the second step in the
      budget's time and not the stand-in's 10 s; a step that begins with nothing left fails
      without starting the listing, naming the step; `need()` names what the step needed and what was left; and
      three running processes are judged by one read, a read counted by a file the stand-in
      listing appends to, with no read at all when they are gone. **Sabotaged** both ways, each
      failing only its own: `listed()` giving every read `LISTING_DEADLINE` (the two budget cases
      fail, the stand-in answering empty at 10 s and so not failing at all), and a read per
      survivor (the count is three). **Not shown** then, and shown by SIG-1149 below: that the real
      case is wired to it. Still not shown: Windows's reads. The seconds a read may take, and the
      test's timeout, are `LISTING_DEADLINE` and `TEST_TIMEOUT`. The entry that sets them is where
      a later change writes the number (SIG-1213's "The listing's numbers"); a second copy of the
      seconds is what went stale here (SIG-1177).
    - **The real-bun case is one function the stand-ins run too, and its two unbounded steps have
      limits (SIG-1149).** SIG-1128 proved the budget with stand-in steps and left the real case
      to be read: putting any `listed(spent, ...)` in it back to `processes()` failed no test, since
      nothing but the real case ran it, and the real case needs bun and, for Windows, a runner.
      The case's body is `stopRealBun(steps)` now, and the test is a call to it with the real
      manager; the stand-in tests call it with `listing` (a node program that answers or hangs by
      how many times it was started, counted in a file), `install` (connects to the server so that
      bun and git are "running", waits, and says it was stopped), `copy` and `listen`. Every
      `listed()`, `given()` and `need()` in the sequence is the real case's, so a stand-in that hangs at
      the Nth read fails a test naming that step, and the real case's own wiring is what is under
      test rather than a copy of it. **Sabotaged**, each by putting a line of the real case back: the first read, the read of the
      tree and the last read each as `processes()` fail their own test (the first and the second
      also fail the green run, whose table is the stand-in's, and the first the minimum's test, for
      a read that is not out of the budget has none), the last also by not passing the listing on
      fails only its own; `copy` given an hour, `listen` not bounded and a minimum of 1 ms each fail
      only their own; `listed()` giving every read `LISTING_DEADLINE` fails both older budget tests
      and the four of the real case's reads. The real `copyExecutable()` is shown twice, with a named
      pipe that nothing writes to for three seconds (`cp` blocks opening it): by itself, ended by its
      `timeout`, and as the default `copy` of `stopRealBun()`, which fails naming the copy; each fails if
      the limit is dropped, as a copy that finishes at three seconds and not as a hang, which is
      what a pipe nobody ever wrote to would have done. A 1 ms timeout was the first test of it and is
      not one: `cp` completed within 1 ms in about a fifth of 3000 warm spawns.
      `copyExecutable()` and `listen` are out of the budget by `given()`: a step is given what is
      left, at most `COPY_DEADLINE` (10 s) or `LISTEN_DEADLINE` (5 s), and fails as `<step> failed
      after it was given N ms: ...` naming itself. `copyExecutable()` blocks this process (a
      `spawnSync` of `cp`), so no timer can end it and it is **told** its limit: its fourth argument
      is the `timeout` of that `spawnSync`, an `ETIMEDOUT` that `given()` names. **Both of the steps
      left unbounded here have limits since SIG-1165:** Windows copied in process
      (`copyFileSync`), which nothing in this process can end, so a hang there was vitest's timeout;
      given a limit it now copies in a child `node` that `spawnSync` kills at the timeout
      (`copyInChild()`, in `executable.ts`, which is the only way to bound a synchronous call: a
      worker or a process that can be ended from outside), and with none it copies in place as
      before, so `compile-real-busy.test.ts`'s copy of `node.exe` costs no extra start. And a
      `listen` that errored rather than waited (`EADDRINUSE`, `EACCES`) emitted an `error` event with
      no listener, an uncaught exception that vitest reports against the run and not against the
      step; `listenOnLoopback()` rejects on it, so `given()` names `starting the server` with the
      reason. **Proved** on POSIX, where both are reachable: the child copy against a named pipe that
      nothing writes to for three seconds (`copyFileSync()` blocks opening it, as `cp` does), by
      itself and as the copy of `stopRealBun()`; and the listen error with a port a second server
      holds, through `stopRealBun()`'s `port`. **Sabotaged** each: the child's `timeout` removed fails
      those two copy tests (a copy that ends at three seconds and not at the limit), and the
      listener removed fails the listen test as `it did not finish` plus the uncaught `EADDRINUSE`.
      **Not shown:** that Windows takes the child path, since `copyExecutable()` reads
      `process.platform` and only a Windows run reaches it; the real-bun test is what runs it
      there. The two limits are the rest of the budget: `COPY_DEADLINE` + `LISTEN_DEADLINE` +
      `LISTING_DEADLINE` + the install's stop and slack is a sum `should leave the install its time
      after a first read that took the whole deadline` holds, and it leaves 10 s of `BUDGET` over.
      That over is room and not a figure to spend. The same sum was 75 s of a 75 s budget when the
      deadline was 20 s and the test's timeout 90 s, and 95 s of 105 s when the deadline was 40 s
      and the timeout 120 s.
      A read given less than `MIN_LISTING` (1 s) is not started, and fails as `the budget ran out in
      <step>: N ms of the T ms ... were left, and it needs at least 1000 ms`: the warmest read
      measured on Windows took 0.45 s (SIG-1127), so a read given under a second says nothing about
      the listing, and a "timed out after 40 ms" blamed one that was never given the time. A read
      given more than that and less than `LISTING_DEADLINE` that still times out says so, and not
      that the budget ran out: the message gives the milliseconds it had, which is how to tell.
    - **A cold first read is why the listing's deadline went back to 40 s (SIG-1127).**
      SIG-1126's 40 s was taken from SIG-1123's 45.7 s case and nothing had timed a read on
      Windows. A first measurement said 20 s, and the first CI run that used it failed with
      `the first read of the process table failed after it was given 20000 ms` (run
      49095445702, node 22): that measurement had **started three empty PowerShells just before
      the first read**, which the real test does not, and the "up to about 7 s" it guessed for the
      case without them was wrong. Measured on `windows-latest` with temporary diagnostics (a
      `console.log` of each read's duration; the first reverted in `4eceedde7`, the second added
      in `d59f5743e` and reverted in `7242caa53`, and it ran at `d59f5743e` and at `14fa5032f`),
      with the whole suite running beside the test:

      | which read (ms)                                       | node 22             | node 24    | node 26    |
      | ----------------------------------------------------- | ------------------- | ---------- | ---------- |
      | first, after three empty PowerShells, run 49091060156 | 1710                | 3068       | 2595       |
      | first, after three empty PowerShells, run 49092930517 | 1569                | 1800       | 1228       |
      | first, nothing before it, run 49103947300             | **17179**           | 3628       | 3643       |
      | first, nothing before it, run 49105289403             | 3685                | 3639       | 3808       |
      | first, nothing before it, run 49095445702 (failed)    | **more than 20000** | passed     | passed     |
      | every later read, runs 49091060156 and 49092930517    | 445 to 642          | 445 to 474 | 574 to 610 |

      Seven cold first reads, with nothing before them, were taken. Five were 3.6 to 3.8 s, one was
      **17.2 s**, and one, in the failed run, was past 20 s and is known to be no more. Every read
      after the first was 0.45 to 0.64 s. Both slow ones were on node 22, and node 22 also had a
      3.7 s one, so it is two of three jobs on that version and not a finding about the version.
      In the run that took 17.2 s a second PowerShell started at 10 s beside the first
      **answered in the same millisecond**, so what stalled was the machine and not that process,
      and **a retry of a timed-out first read would not have helped**: it would have waited on
      the same thing. What it was is not measured. A cold first read is therefore slow and not
      hung, 3.6 s typically and 17 s or more at worst, and **40 s** is what was kept: more than
      twice the slowest measured, and the figure SIG-1123's 45.7 s case first pointed at, which a
      cold first read explains.

      **The test's timeout went from 90 s to 120 s with it**, and `BUDGET` with it (105 s), because
      `LISTING_DEADLINE + INSTALL_WINDOWS + INSTALL_SLACK` has to stay inside `BUDGET` for a read
      that ends at its deadline not to be what makes the install refuse to start, and 40 + 30 + 10
      is not inside 75. That was 80 of 105, which left 25 s for what `copyExecutable()` and the
      server cost and for ending the tree. The timeout is a bound on a failing test (a passing
      one is not slower), so a longer one costs nothing but a hung test's wait, which the named
      budget failures arrive before. `should leave the install its time after a first read that took
      the whole deadline` holds the sum and was sabotaged with a deadline of 70 s (it fails: 110000 is
      not at most 105000). The first version of this entry chose 20 s (run 49095445702 failed on it)
      and said no cheaper listing was warranted; that conclusion stands, since the slow part is the
      machine's first CIM query, which any listing that asks for a parent pid pays.
      **Not shown:** the slowest cold first read there is (the failed run stopped at 20 s). A
      `LISTING_DEADLINE` that fires would say so by name and is the evidence to raise it from.
      Whether node 22's jobs are slower because of the image they got is not known. SIG-1213
      set the deadline again; the figures are under "The listing's numbers", below.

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
    `opened`. SIG-1084 then ran it against a real `sshd` and a key with a passphrase (Linux; see "What the
    real-manager tests did not show" below): the answer holds, and the one way a prompt is still
    reachable is `SSH_ASKPASS`, which ssh reads only with `SSH_ASKPASS_REQUIRE=force` or a `DISPLAY`.
    What a user does is what they already do for a non-interactive
    git: put the key in `ssh-agent` (`SSH_AUTH_SOCK` is passed on, since the manager's
    environment is the user's) or use an unencrypted deploy key. Not fixed, because giving the manager
    the terminal means not putting it in a group of its own, which is what the timeout's
    "stopped means the whole tree" depends on; the two cannot both hold for a manager
    that wants `/dev/tty`.
- **What the real-manager tests did not show, measured on the hosted runners (SIG-1084).**
  SIG-1071 ran one real Bun and named four things it left open. Each was measured with
  temporary jobs on this ticket's branch (a workflow and probe tests, removed before the pull
  request was ready; the commits are in the history and not in the diff) that started a manager
  the way `run()` does, read the process table once git was under it, stopped it, and read the
  table again: `windows-latest` (node 24.23), `ubuntu-latest` (node 24.22) and `macos-latest`
  (arm64, node 24.23). The managers were npm 11.19 to 11.21, pnpm 12.29.0 (the npm package, whose
  `.cmd` shim runs `pnpm.exe`, and the standalone build from the release page), Yarn 1.22.22 and Bun
  1.4.4, each given one git dependency on a server that accepts a connection and never answers.
  - **1. `/T` is necessary on Windows, for every real manager measured, and a stand-in that is
    node could not say so.** Where the manager is node, the job object the question guessed at
    is what was seen at work (libuv puts a node process in a job that ends what is in it when the
    process ends; what was measured is the ending, not the job): a node "manager" killed alone (`child.kill()`) took its non-detached child with it
    -- whether that child was node or `ping`, with inherited or piped stdio -- and so did the
    host being killed. Every case the installer meets that is not that was left running: a child
    started `detached` (which is libuv's breakaway) survived the manager being killed, and the host
    exiting, and was ended only by `taskkill /T` (exit 0, all three processes named); a child
    started through `cmd.exe`, which is every `.cmd` shim, survived the manager being killed. The
    real managers, killed alone with `child.kill()`: npm, the pnpm shim and Yarn each left the
    program `cmd.exe` started and all three of git's processes (4 of 5 rows of the tree), Bun left
    `git remote-http` and its child (2 of 4) and standalone pnpm left git and its two (3 of 4). Stopped
    by the installer, **all five left nothing, on all three platforms**. Sabotaged on Windows by
    removing `/T` from `endTree()`: `should stop a real bun ...` fails naming `conhost.exe`, `git.exe`
    and `git-remote-http.exe` as still running, the `.cmd` shim case of the stop test fails with
    "something it started did not end", and the stop test over a program of its own, whose child
    is not detached, **still passes** -- which is the ticket's point and why there are now two more
    tests: `should end what a package manager that is %s started detached, which only a tree kill
    reaches`, Windows only, run over both kinds of stand-in with a child started detached; both
    fail without `/T` and pass with it. They are skipped elsewhere because a detached child
    (`setsid`) is out of the process group's reach too, which is the existing "survivor" case.
    **Limit, measured:** a launcher that starts the real manager detached and leaves is not
    reached by `/T` either (`taskkill` answers `exit 128: ERROR: The process "<pid>" not found.`
    and the child kept running), and nothing in the five trees did it.
  - **2. PowerShell's cold start was real, and SIG-1166 is the answer, so nothing is done here.**
    The measurement and the change are SIG-1166's, and the Windows read in the tests is Bun's now
    ("The listing is read with Bun on Windows", below). What it measured: nine cold first reads on three nodes were 3.3 to 10.2 s with
    PowerShell and `Get-CimInstance`, against 0.4 to 1.26 s for the later ones, and the same read
    through Bun's FFI over `kernel32` is 32 to 53 ms in the real-bun test and 0.12 to 0.34 s over 336
    samples. Starting PowerShell before the install and having it wait for a trigger was the
    ticket's alternative, and it is not needed once the read is not PowerShell: every CI job has a
    `bun`, so there is no PowerShell start inside the window. This ticket's own probes read the
    table with PowerShell, tolerated 25 s on the Windows job, and were not used to time it.
  - **3. The kill path does not vary by manager, and it is not Bun's alone.** The tree each one
    has when git is under it is the same shape: the manager (behind `cmd.exe` for npm, the pnpm
    shim and Yarn), then `git ls-remote` (`git clone` for Bun, `git ls-remote -t` over https for
    Yarn), then `git remote-http`, then `git-remote-http`. The installer's stop left no process of
    any of them, 15 s timeout off Windows and 25 s on it, on Windows, Linux and macOS. Not
    measured: any child but git (a lifecycle script's shell, node-gyp), because the first install
    passes `--ignore-scripts` and the second, with scripts, is SIG-1075's; a pnpm that is not 12.29
    or a Yarn that is not 1.22.22; npm older than 11.
  - **4. A real `ssh`, on Linux, and what it answers.** OpenSSH 10.2p1 `sshd` as the runner user on
    `127.0.0.1:2222` (`UsePAM no`, `PerSourcePenalties no`, which 10.x otherwise answers by refusing
    the second failed connection from one address), an ed25519 key with a passphrase, git 2.56.1,
    a bare repository holding one package. A git started as a manager starts it (`detached`, no
    terminal): with nothing set it fails in under half a second with `read_passphrase: can't open /dev/tty:
    No such device or address` and `Permission denied (publickey)`. `SSH_ASKPASS` alone
    is **not used**; with `DISPLAY` set, or with `SSH_ASKPASS_REQUIRE=force`, ssh runs it and the
    clone succeeds (the program is asked `Enter passphrase for key '...'`). `prefer` without a
    `DISPLAY` and `never` with one are not used either, and `-o BatchMode=yes` refuses even with
    `force`. Under a pty from `Bun.spawn({ terminal })`, git in the host's session prints the
    prompt, takes the passphrase typed to it and succeeds, and the same git under `setsid -w`
    cannot open `/dev/tty` and fails -- which is the `ENXIO` above, now seen from a real ssh. Through
    the installer, with the manager started as `run()` starts it and the user's environment passed on:
    npm, pnpm (shim and standalone), Yarn and Bun each failed in under half a second with no way to a prompt, and
    each **succeeded** with `SSH_ASKPASS` and either `DISPLAY` or `SSH_ASKPASS_REQUIRE=force` (the
    program called 1 to 8 times, depending on how many git commands the manager runs). pnpm names
    the cause itself: `Make sure ssh-agent has a key for that host loaded: ssh-add -l`.
    **A limit, not a fix**: nothing here sets `SSH_ASKPASS`, since the program that answers a
    passphrase is the user's, and `SSH_ASKPASS_REQUIRE` is theirs to set; the environment is passed on,
    which is what makes the `SSH_ASKPASS` with `DISPLAY` or `SSH_ASKPASS_REQUIRE=force` case work. **Not measured:** macOS and Windows OpenSSH, `ssh-agent`,
    a host key that is not yet known (the probe turned its check off), and a password prompt.
  - **What stays on CI as a test** is item 1's two cases. Items 3 and 4 were measured and are
    recorded here and not kept running: a test would install four managers and an `sshd` on every job
    for a result that is the managers' and OpenSSH's, and the ssh half would need a server that a
    developer's machine may not be allowed to run.
- **Yarn 2 and later is refused, not supported (SIG-1046).** The flags are the classic
  CLI's -- `--production` and `--non-interactive` mean nothing to Berry, which also
  links packages by default with Plug'n'Play rather than writing `node_modules`, which
  this step and the loader both read. A Berry install would be a different set of flags
  (`--mode=skip-build`, `nodeLinker: node-modules`, a workspaces plugin for production
  only) that nothing here could run, because no Yarn 2 or later is installed in the repository's CI or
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
  the signal listeners (`live.ts`, SIG-1078) end the spinner first, before they decide whether to
  re-raise, and they and an `exit` listener are attached whenever there is a spinner, group or not (on Windows a `^C`
  ends the process without asking anything to restore the cursor). `end()` is for good: a
  host that handled the signal and carried on does not get the spinner back. The terminal
  the spinner draws on is given a process that holds nothing, so that it attaches no
  listeners of its own: its restore ran on the same three signals, and which of two
  listeners saw the signal first decided whether the "does anybody else listen"
  count included it. Measured by the test that sends a real `SIGTERM` to a host whose
  stderr is a pipe with `isTTY` set: the last write is the cursor shown again. It was
  sabotaged by taking `end()` out of the signal listener, and builds `dist/` first like
  its siblings.
- **The listeners are on before there is anything for a signal to leave behind (SIG-1444).**
  A signal is handled by whatever was listening when it **arrived**, and a listener attached
  one statement later is too late: the default action has ended the process. `run()` attached
  its listeners after `spawn()` returned, so a `SIGTERM` there left the manager, in a group of
  its own, running; and the spinner was drawn before that, over an `await`, and stayed on the
  screen with no listener once the manager closed, through `verify()` and `scan()`, so a signal
  there left the cursor hidden. So `run()` calls `track()` before it starts the manager, and
  `startProgress()` tracks the spinner for as long as it lives, as an entry of `live.ts` with
  no manager. Its `finish` ends the spinner and does **not** untrack it: `live.ts` counts the
  listeners after `finish` to see whether a host has one, and its own has to still be there.
- **The spinner's listeners come off two turns of the loop after it ends, and not at once.**
  Most of what runs between the managers is synchronous, so a signal there is caught and not
  yet handed to a listener, and Node drops it when the last one is taken off first: the
  install carried on over a `^C` and succeeded. This narrows that and does not close it: a
  signal that arrives during the wait, after its last poll, is still dropped. `close()`
  waits for two `setImmediate`s, since one set from the loop's poll phase runs before the
  loop polls again. The price of listening at all is that such a signal is answered when the
  synchronous stretch ends rather than during it. Both are tested by a host that blocks
  itself at the point in question until the test has sent the signal, so neither depends on
  timing. The one failure in CI had the output these give and was not reproduced by chance.
  The failing test waits for the manager to be running, so of the three gaps it could only
  reach the one between `spawn()` and the listeners, which needs the installer to be
  preempted for as long as two `node` processes take to start. Ctrl-Z while no manager
  was running took its default, with the cursor hidden, until SIG-1448.
- **A host test reads what the host said once its stdio has closed, never on its exit
  (SIG-1101).** `dependencies.test.ts` runs a host in a process of its own and reads its
  stderr after it ends. `exit` is the process being gone and node documents its stdio as
  possibly still open, so a last line written just before it can arrive after: the timeout
  test failed once on Ubuntu with node 26 over an empty stderr, from a host that exits 3
  only after writing `FAILED <message>`. `watchHost()` in that file is the one place that
  listens, and it settles `ended` on `close`; both host spawners use it and a test does
  not listen for `exit` of its own. Honest limit: the lost line was **not** reproduced on
  demand. The cause is inferred, and there is a second candidate `close` does not cover: the
  fixture ends with `process.exit(3)` straight after `console.error()`, which node documents as
  able to drop a pending write (synchronous for pipes on Windows, asynchronous on POSIX), so the
  host may never have finished writing. A short line to a drained pipe goes in one go, which is
  why the read on `exit` is the likelier of the two. A host that writes its line and exits
  at once, read on `exit`, lost it in none of
  1,500 runs on macOS, 300 of them under ten busy loops and with the parent blocked while the
  child ran, and 80 concurrent runs of the two tests that read stderr after `ended` passed
  80 of 80 both before and after, so the load proof shows no difference there. What is
  pinned is the semantics: a host whose own child writes after the host is gone, which
  `exit` loses every time, and the test fails when the helper is switched back to `exit`.
  `close` waits for every holder of the pipe, which is safe here because the manager's stdio
  is piped to the installer and not inherited from the host.
- **A stop test's short deadline does not start until the tree has written its pids, and a
  cleanup signal ignores a process that has already gone (SIG-1198).** `run()` arms its timeout
  when `spawn()` returns, which is before the process is scheduled, and the stop tests use a few
  seconds so a group that ignores the signal is still distinguished from one that ends. Under
  load those seconds were gone before the stub had written a pid, and before the Windows
  stand-in had been told the platform was Windows: the deadline fired on the real platform,
  `taskkill` never ran, and the failure was `grandchild never wrote its pid`, or a stop that
  never named `taskkill /T /F exited 1`, or a message that did not yet contain `npm warn still
  going`. The same tests then bounded the wall clock at the timeout plus five seconds, which is
  when a kill escalates to `SIGKILL`, so a correct stop that was slow to be scheduled failed the
  bound while the message still said `was stopped.` The configured timeout stays what the
  message reports. What changed is when it starts: `holdDeadline()` parks that one timer until
  both pid files exist, and for the Windows stand-in until `process.platform` has been flipped,
  then runs the original delay. The line the message has to contain is written before those pid
  files, so the files existing means the line was already printed. The grandchild's pid is
  written once, by the manager at `spawn()`; the child's script does not write it again, because
  that second write truncates the file and a reader can see it empty. A cleanup that checked
  `running()` and then called `process.kill` threw `ESRCH` when the process exited in the gap,
  which failed the cursor test after its assertions had passed; `reap()` is the one cleanup and
  it swallows only that code, from `process.kill`. `host.kill` does not throw `ESRCH`. The
  cleanup test is skipped on Windows, where `reap()`'s `SIGCONT` is not a signal. Pinned by a
  manager that waits longer than its timeout before it writes a pid, which is then stopped with
  the line it printed, and by signalling a pid that has already exited. The first fails when the
  deadline is not parked; the second throws `ESRCH` when the catch is taken out. **Left alone:**
  the test that a Ctrl-Z longer than the timeout does not count against it. That installer runs
  in another process, so `holdDeadline()` cannot park its timer, and parking the delay would not
  give the time back: `hold()` subtracts `performance.now()` since the timer was created. The
  stop lasts `timeout + 500` because a stop longer than the whole budget is the subject, and the
  test then waits out whatever running time was left. A budget large enough to absorb a slow
  start makes that stop and that wait grow together, past the test's own 60 s. It is the 6 s
  timeout.

- **A test reads the stub's log only up to its last newline, and a test that fails while an
  install runs ends that install before it ends (SIG-1285).** Two tests of
  `dependencies.test.ts` failed together on one CI run, and the second failure was the first's
  doing. `everyRun()` parsed the stub's log whenever the file existed, and the stub creates it
  and then writes: `appendFileSync()` is an open and a write, so a reader between the two finds
  an empty file, `.trim().split('\n')` is `['']`, and `JSON.parse('')` is `Unexpected end of
  JSON input`, thrown out of the `waitFor()` the signal-listener test waits in. Reproduced
  outside the suite with two writers appending a line to a fresh log while a reader polled it in
  a loop: the old reader threw in 157 of 300 rounds and the new one in none. The test polls every
  25 ms, so it meets the window rarely, which is why it took a loaded runner to show it. A
  record is a line that ends in a newline and the text after the last one is a write under way,
  so it is left for the next look, which is what `pidOf()` already does for a pid (it is read
  only when it is all digits). The second failure, `taskkill was never run: expected '/pid 6663
  /T /F' to be '/pid 10900 /T /F'`, is that test's two installs outliving it. They had a 30 s
  deadline and a manager waiting on a file only the test's last line wrote, so a throw left both
  running into the tests that followed. When a later test has made `process.platform` say
  `win32` and set `SystemRoot` and `STUB_PIDS`, a leftover deadline fires, takes the Windows
  branch, and spawns the stand-in `taskkill` for **its** manager with the **current** test's
  environment, which `spawn()` reads at the moment it spawns. The stand-in writes
  `taskkill-argv` into the current test's `pids/`, with the leftover manager's pid, which is
  lower because it started earlier. Reproduced by making the signal-listener test throw after
  both installs had started and shortening their deadline to 250, 350 and 450 ms: the
  `localized, exit 255` case failed with the same message and a lower pid in the argument each
  time, and not at 150 ms, where the deadline fired before the other test got to its stop.
  Nothing in `installDependencies()` is wrong: it reads the platform when it stops, which is the
  subject of those tests. The signal-listener test and the lock test, the
  two that wait on a `release` file, write it in a `finally` and wait for the install to settle
  there, so a failed assertion ends the installs before the test does. **Left alone:** the other tests
  that stop a stub with a deadline of their own, which end it within seconds and are awaited
  before they return. Pinned by `should read no record from a log that is empty or whose last
  line is not all written`, which fails with the same `SyntaxError` when the reader is put
  back. Under load, 72 of 72 runs of the five tests (12 copies at once, six rounds) and 12 of 12
  runs of the whole file (six copies at once, two rounds) passed both before and after, so the
  load proof shows no difference and the probe and the injection above are the evidence.

- **`--allow-scripts` is the opt-in, and it is two installs, because the names have to come
  first (SIG-1045).** The planner's rule is that before anything runs, one line names the
  packages whose scripts will. Nothing is known about a package until it has been fetched,
  so the first install is the one above, with the scripts off, the scan reads what declares
  one, `onScripts` is told (the command writes `running install scripts (--allow-scripts):
  a@1, b@2` to stderr, every package and not eight), what the first install added to
  `node_modules` is removed, and the manager runs again without `--ignore-scripts`. The cost is a second install of everything,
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
- **What the package shipped in its own `node_modules` is kept for the second install (found
  by review).** A package that bundles some dependencies (`bundleDependencies`) and not others
  still goes through the install, and removing the whole directory had the second install
  fetch the bundled ones from the registry: one never published failed the install, and one
  the publisher patched was replaced by the registry's. So the entries are listed before the
  first install, at the top level and one level into a scope, and only the others are
  removed. The limit that leaves: a bundled package that declares a script is named, and a
  manager does not run the script of a package already there, so it may not run.
- **The second manifest says `"gypfile": false` (found by review).** npm runs
  `node-gyp rebuild` as the default `install` of any package with a `binding.gyp` and no
  install script, the root included; taking `scripts` out does not stop it, and the scan only
  walks `node_modules`, so the extension's own native build would run unnamed. The manifest
  that is put back is the package's own.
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
  Yarn 1 is run for real as well since SIG-1075, with the user's own `.yarnrc` and environment saying never. What a script leaves is checked again: the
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
- **A user's own `ignore-scripts` is overridden for npm, pnpm, bun and yarn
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
    which SIG-1075 measured, below.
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
  - **pnpm 7, 8 and 9 (SIG-1075, run on CI: 7.33.7, 8.15.9, 9.15.9):** read `ignore-scripts` from
    the user's and the project's `.npmrc` and from `npm_config_ignore_scripts`, and **not** from
    `pnpm_config_ignore_scripts`, which is a pnpm 12 spelling and did nothing. `--config.ignore-scripts=false`
    beat every one of those, alone and with all of them set at once, exactly as it does on pnpm 12;
    `--ignore-scripts=false` and `--no-ignore-scripts` did too. The installer's own pnpm arguments,
    `--config.dangerously-allow-all-builds=true` among them, are accepted and ignored by all three
    (exit 0, the script ran). So the override written for pnpm 12 is the right one for the older
    pnpm as well, and no code changed for it.
  - **yarn 1 (SIG-1075, run on CI: 1.22.19 and 1.22.22, identical; the tests also run it for real on
    ubuntu and macOS, where it is preinstalled):** reads `ignore-scripts` from a `.yarnrc`, in
    **three spellings** -- `ignore-scripts true`, which is a config key, and `--ignore-scripts true` and
    `--install.ignore-scripts true`, which are defaults for the command line -- in the home directory's
    and in the project's, and from `yarn_ignore_scripts` in the environment. **It does not read
    `ignore-scripts` from a `.npmrc` or `npm_config_ignore_scripts` at all** (the script ran with both
    set), which the first version of this entry said it did. It has **no flag that turns scripts on**:
    `--ignore-scripts=false` and `--ignore-scripts false` are `yarn install` of a package called
    `false` (exit 1), `--no-ignore-scripts` and `--install.ignore-scripts=false` are accepted and beat
    nothing that Yarn reads. What the first version guessed, asking `yarn config get ignore-scripts`, was
    **wrong for two of the three spellings**: it printed `true` for `ignore-scripts true` and for
    `yarn_ignore_scripts=true`, and `false` for both command-line defaults, which did stop the script.
    So asking would have installed again and run nothing, silently. It is gone, with the `noOverride()`
    warning that spoke for it.

    There **is** an override, and it takes two things. `yarn_ignore_scripts=false` in the environment
    beats a `.yarnrc` `ignore-scripts true`, the user's or the project's, and the environment's own `true`,
    and does **nothing** to the command-line spellings. `--use-yarnrc <file>` is additive -- the user's
    files are still read, so their registry, proxy and credentials survive, which `--no-default-rc` would
    drop (measured: `registry` went back to `registry.yarnpkg.com`) -- and it is read after the home
    directory's and the project's, so a line in it wins. A file naming only one spelling beats that
    spelling and no other, and a `--install.ignore-scripts true` is beaten by nothing but its own spelling
    in that file, so the file says all three: `ignore-scripts false`, `--ignore-scripts false` and
    `--install.ignore-scripts false`. With the environment and that file, the script ran against every
    one of the ten sources: each spelling alone, in the home directory and in the project, all three
    together, all three with the environment's `true` as well, `.npmrc` and `npm_config_`. Neither half
    alone is enough, measured both ways. The file is `.sigil-scripts-yarnrc`, written beside the manifest
    by `run()`'s `given.files` and taken away with the manifest's restore, like bun's `bunfig.toml`; the
    environment goes through `given.env` and is matched without regard to case. `the real package
    managers, with the scripts opted into` runs yarn too, with the home directory's `.yarnrc` in all
    three spellings and `yarn_ignore_scripts=true`, and is skipped where `yarn` is not a Yarn 1 (Berry
    is refused). With the environment's half sabotaged out it fails on CI, and the stub tests pin the
    arguments, the file's text, the environment and that the file is taken away even when the install
    fails. `childEnv()` replaces rather than appends, so the first install's environment is the user's
    untouched. The file's name is in `PROJECT_CONFIG` with `bunfig.toml`, so a package that ships one
    of that name has it removed rather than overwritten and then lost. **Which Yarn 1:** only 1.22.19
    and 1.22.22 were run. `--use-yarnrc` was added during the 1.x line, and a Yarn 1 older than that
    would reject it as an unknown option and fail the second install loudly, where the asking this
    replaced would have gone on; no older one was tried.
- **npm's second install bypasses npm's install-script policy, with `--dangerously-allow-all-scripts`
  (SIG-1262).** `--ignore-scripts=false` was the whole opt-in until npm 12, and it is not any
  more: npm 12 runs a dependency's `preinstall`, `install` or `postinstall` only for a package that
  `allow-scripts` or the manifest's `allowScripts` names, and otherwise **blocks it with a warning
  and exits 0** -- so `--allow-scripts` ran nothing and said so only at `warn`, which the install's
  `--loglevel=error` hides. Measured with npm 10.9.11, 11.21.3 and 12.2.3 unpacked side by side
  against a tarball whose `postinstall` writes a file, with the user's configuration emptied:
  - **npm 12:** `--ignore-scripts=false` alone ran nothing. Adding `--dangerously-allow-all-scripts`
    ran it, over a user's `.npmrc` that held `ignore-scripts=true`, an `allow-scripts` naming
    something else, `strict-allow-scripts=true` and `dangerously-allow-all-scripts=false` all at
    once. Without the flag the same file fails the install, `ESTRICTALLOWSCRIPTS`, which is the
    user's own policy undoing the opt-in loudly instead of quietly. A manifest `allowScripts` of
    `{ "left": false }` is bypassed too, which is what "every dependency's script" says.
  - **npm 11.16 to 11.21.3:** the settings exist from 11.16.0 (a Fable review ran 8.19.4 to 12.2.3
    and found `strict-allow-scripts` failing the install from 11.16.0 and not on 11.12.0). They do
    not enforce the policy by default (the script ran under `--ignore-scripts=false`, with a warning), but `strict-allow-scripts=true` or
    a user's `allow-scripts` list under it makes the install fail the same way, and the flag
    beats them. **Older npm** reads the flag as one it has no use for: the script ran with it and without
    it on 8.19.4, 9.9.4, 10.0.0, 10.9.x and 11.0.0 with no output, and 11.6.2 and 11.12.0 print
    `Unknown cli config "--dangerously-allow-all-scripts"` at `warn`, which the install's
    `--loglevel=error` hides. So **no version is detected** -- the flag goes to every npm, and
    what it costs an old one is a hidden warning at worst (npm 12 knows the flag, so it never
    becomes the error that warning threatens). Detecting a version would
    be a `npm --version` spawn and a rule about which one, to withhold a flag that is harmless
    where it is not needed.
  - **Naming the packages instead was measured and refused.** `--allow-scripts=<names>` is an
    error on a project install in 11.21.3 and 12 (`EALLOWSCRIPTS`: "Add the entries to the
    `allowScripts` field in package.json, or to .npmrc"). The manifest `allowScripts` field was
    written with `left` and with `left@1.2.3` and the user's strict `.npmrc` still failed the
    install, and npm then warned that the user's own `allow-scripts` was _ignored_ because the
    manifest declared its own -- so naming is a second policy to get right against a first the
    user wrote, a name is matched against a dependency's resolved identity rather than its
    self-reported one (a `file:`, a git or an aliased dependency has none to match), and the scan
    can be cut short and miss a package. The opt-in is every dependency's script, the packages were
    named to the user by `onScripts` before anything ran, and the flag says that in one word.
  - **Only on the second install, and only for npm.** The first install keeps `--ignore-scripts`,
    which npm 12 documents as overriding both `--dangerously-allow-all-scripts` and
    `strict-allow-scripts` -- measured: a user's `dangerously-allow-all-scripts=true` ran nothing on
    it, and `strict-allow-scripts=true` did not fail it. So an install made without `--allow-scripts`
    still runs no script. pnpm 12.29 and bun 1.4.4 passed `the real package managers, with the scripts
    opted into` on clean `main`, and neither has an equivalent that this needs; Yarn 1 was not on this
    machine, so it was not run; it predates npm's policy and its flags are untouched.
  - **What pins it.** `should name no package to npm 12, and allow every dependency's script over
    the user's own allow-scripts` and `should not pass npm’s bypass to pnpm` / `bun` / `yarn` pin the arguments.
    The real-npm case in `the real package managers, with the scripts opted into` writes
    `allow-scripts` and `strict-allow-scripts` into npm's user configuration beside
    `ignore-scripts=true`, and with the flag taken out it fails npm 12 (`npm ran the script when
    asked: expected false to be true` on a user config without them, `ESTRICTALLOWSCRIPTS` with
    them). CI's `Test on node 26 and ubuntu-latest` installs `npm@12.2.3` and fails the job, before
    the tests, unless `npm --version` is `12.2.3`: every job's own npm was **10.9.9** on node 22 and **11.21.3** on 24 and 26 (read from the
    `setup-node` log of a green `main` run), which is why `main` was green with the test failing
    on a machine whose node ships npm 12. One job rather than an axis of the matrix: the
    cost is one `npm install -g` of a few seconds where a new axis is nine more jobs, and the
    behavior is the same on every platform the test runs on (it is skipped on Windows). It runs only
    where `runner.environment` is `github-hosted`, since a self-hosted machine's node is shared and
    a global install would change it for the next job.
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
  again, and says so. SIG-1059's: Yarn 1 was asked, not overridden, and was not run -- SIG-1075 ran it and overrides it instead.
- **The stubs the tests run are written by `writeExecutable()`, which is one
  definition (SIG-1046).** `writeStub()` here was a copy of it, because
  `packages/cli/test/executable.ts` could not be imported from a package whose tsconfig
  refuses a `.ts` specifier. It is in `packages/sigil/test/executable.ts` now, with its own
  test, and `@ttylabs/cli`'s tests import it by relative path -- the arrangement
  `bunPty()` already has, recorded under "Shell completion, printed from the tree the parser already holds" in
  `packages/sigil/src/completion/AGENTS.md`, with its reasons (`rootDir`, and a build
  input in `packages/cli/turbo.json`, which is there for this file as well).

- **The ref tests make one repository and install once per case (SIG-1069).**
  `should install a branch, a tag and a full commit hash` was one test of five installs,
  thirty-five `git` spawns in all, and it ran past vitest's 10 s on a Windows runner
  while the same test took 2.5 s on a healthy one. That runner was slow rather than the
  test stuck: the other tests in the file that spawn `git` took 1 s to 7 s on that run,
  against 0.1 s to 0.4 s on a healthy one. The cases are separate tests over a repository
  made in a `beforeAll`, so each is judged on its own five spawns, and a case that adds a
  ref adds a test and not another install to one.

- **The cases that only read a repository share one, and a case that writes to its own or
  has files of its own makes its own (SIG-1083).** The rest of the file still made a
  repository per test, and its slowest, 7.1 s on the slow run above, was the nearest to
  the limit. Fetching from a repository writes nothing to it, so nine cases that each
  made the same `built('ext', '1.0.0')` -- five `git` spawns apiece -- read one made in a
  `beforeAll`, and the GIT_DIR case reads a second, which only it touches. What stays
  per test is a repository the case changes (a commit, a line of its config) and one with
  files of its own (an unbuilt tree, a nested one, a text file for `autocrlf`, a tree past the
  size limit). `shared` is a scoped package with one file left out of its archive since
  SIG-1167, so the `export-ignore` case and the scoped-name case read it too. A new case that
  reads `shared` and then writes to it has changed what every case after it reads, so it makes
  its own.

  The archives the tests hand the installer are built in process by `tgz()`, which is
  in `packages/sigil/test/tar.ts` and not in `helpers.ts`: `@ttylabs/cli`'s
  `runtimes-integrity.test.ts`, `runtimes-target.test.ts` and `bun-cross.ts` build their runtime
  archives with it too, where each used to spawn `tar -czf` (SIG-1094), so the installer
  and every runtime archive a cli test serves share one tar writer. `unpack-build-output.test.ts`
  keeps its own header writer and its one `tar --format=ustar` spawn, because its subject is
  reading what a real `tar` writes. The writer is imported by
  relative path, the arrangement `executable.ts` has and for the same reasons, and is a
  build and type-check input of `packages/cli` in its `turbo.json`.

- **The upgrade tests make a repository per case, no case can share a live one, and the
  git cases are given 30 s (SIG-1095; 90 s since SIG-1206, below).** Asked after SIG-1083 whether `upgrade.test.ts` and
  `upgrade-options.test.ts` could read one repository the way nine cases of `git.test.ts` do.
  `upgrade.test.ts` makes none: its "GitHub record" cases answer `api.github.com` from an
  in-process route table and hand the installer a `tgz()` archive, so there is no `git` spawn in
  the file, and it took 0.97 s to 1.26 s on the three Windows jobs of `main`'s run 48718869146.
  The only real repository is the last `describe` of `upgrade-options.test.ts`: eight cases,
  of which seven run on Windows, the other being a `CAN_DENY` case. Every one but one **writes**
  to its repository -- a branch moved by `commit()`, a tag moved with `git tag --force`, a ref
  deleted with `update-ref -d` -- and a repository shared by writers is the failure the rule above
  names. The one that only reads, "should be current under --dry-run when the branch has not
  moved", is alone, so sharing for it would move its five `repositoryIn()` spawns into a
  `beforeAll` and save nothing. A template made once and `cpSync()`ed per case would take those
  five off every case -- 40 of the file's 127 `git` spawns -- and was not built: it is a
  mechanism the suite does not have, and it cuts a third of the work and not the cause below.

  **The cases are quick on an idle runner and not on a stalled one, and the time is not in the
  dry run.** On the Windows jobs of the idle runs the seven cases took 0.7 s to 1.9 s each
  (`main`'s runs 48718869146 and 48716120081, PR #1032's 48721095866, #1033's 48721538373), and
  a dry run was no slower than the upgrade it answers for: both spawn `init`, `config`,
  `fetch` and `rev-parse`, and only the real one adds an `archive`. A dry run takes no lock,
  and its scratch directory is removed by the same `rmSync` with `maxRetries: 5` that the real
  path uses, which would throw after about two seconds and not pass slowly. On two jobs of
  #1030's run 48716231642 every case took 1.4 s to 4.2 s together. And on #1035's run
  48722655021 (node 24, job 149772952694) the four cases before the dry runs took 1.4 s to
  1.7 s, the two dry runs 9.9 s and 10.0 s -- the second was stopped by vitest's limit, so its
  real length is not known -- and the case after them, which is no dry run, 4.8 s, though it
  ran beside the work the timed-out one left behind. In that same stretch, no test file
  finished for fifteen seconds, and the two file-system-heavy ones running beside the git cases
  took `install.test.ts` 14.9 s and `components/path.test.ts` 19.0 s, against 0.8 s to
  3.7 s and 1.6 s to 4.4 s on the idle jobs. The CLI's builds were not the cause, which an
  earlier version of this entry said: `build-command.test.ts` and `new-tui.test.ts` had finished
  six minutes before. It is a stall of the runner's file system or process creation, of about
  fifteen seconds, and what a case spawns cannot show it and no product code is making it
  worse. The `describe` is given `GIT_CASE`, 30 s, which is three times the limit the worst
  case hit and sixteen or more times an idle case (30 s was this entry's number; it is 90 s since
  SIG-1206). A case that is slow on an idle runner is a
  defect and this does not hide it: 30 s is a bound for a stalled one. `git.test.ts` has the
  same exposure and kept vitest's 10 s; its slowest case was 7.1 s in SIG-1083's own
  measurement and 5.1 s on an idle job, so the next stall that lands on it fails the same way.
  (It did, nine times, and SIG-1167 gave it 90 s: see the entry after this one.)
  A case added later that only reads should read a repository made in a `beforeAll`, and that
  hook is given the bound itself, `beforeAll(() => { ... }, GIT_CASE)`, the way `git.test.ts`
  gives its shared repositories `SETUP_TIMEOUT`: a `describe`'s `timeout` reaches its cases and
  not its hooks, which run under vitest's `hookTimeout` of 10 s, so a repository built in a hook
  would meet the same stall with a third of the room. Checked by a hook that outlives a small
  `hookTimeout` inside a `describe` given 5 s: it times out at the hook's limit either way.

- **A Windows case that runs `git` in `git.test.ts` or `scratch-removal.test.ts` is given 90 s,
  a hook that makes its repositories the same, and the number is the slowest one measured,
  tripled (SIG-1167).** Tests failed on Windows at vitest's
  10 s -- nine times in the 79 jobs read: five in `git.test.ts` (four cases and the hook),
  and one each in `scratch-removal.test.ts`, `mcp.test.ts`, `new-tui.test.ts` and
  `prompt-accessible.test.ts` -- and each passed on a rerun. The logs of those jobs are the measurement (vitest prints the time of a slow test), and
  three jobs of the PR that wrote this ran a temporary diagnostic that printed each `git` spawn,
  repository, install and hook: run 49186935484, one job per node version, removed before the PR
  was ready. What they say is one pattern and not nine:

  | case                                             | healthy, p50 and slowest         | stalled runner                |
  | ------------------------------------------------ | -------------------------------- | ----------------------------- |
  | `git.test.ts`, install the default branch        | 0.9 s, 4.6 s                     | 30.4 s on two jobs            |
  | `git.test.ts`, `export-ignore`; a tag            | 0.9 s and 0.5 s, 3.8 s and 3.7 s | at least 10 s on one job each |
  | `git.test.ts`, the shared repositories' hook     | 0.4 s to 0.7 s (three jobs)      | 31 s, ten spawns              |
  | `scratch-removal.test.ts`, a tree past the limit | 1.0 s, 2.6 s                     | at least 10 s                 |
  | `mcp.test.ts`, the copy of the runtime           | 0.4 s to 0.9 s (three jobs)      | at least 10 s                 |
  | `prompt-accessible.test.ts`, the 300-file hook   | 0.08 s to 0.18 s (three jobs)    | at least 10 s                 |
  | `new-tui.test.ts`, the menus against `--yes`     | 1.5 s, 2.2 s                     | at least 10 s                 |

  On a healthy job a `git` spawn is 25 to 150 ms, so a repository is 190 to 510 ms and an
  install 0.4 to 1 s. On a stalled one a spawn took about three seconds and the whole of
  `git.test.ts` 47 s to 73 s against a median of 14 s -- every case slow together, which is a
  runner and not a test. So a case is not slow for a reason a smaller test removes, and the fix is
  a budget that holds for the stall with the number written beside it: three times the slowest
  measured, which is 90 s where that was 30 s, and 30 s where all that is known is that vitest
  stopped it at 10 s (the hook's 31 s is taken as 30 s, which makes 90 s a little under three times
  it). A stall that ends is not a failure; a `git` that hangs still fails at
  90 s, short of the 180 s `git` is given by the installer.

  What was made smaller is only what was setup a case did not need. The two `git.test.ts`
  cases that made a repository each now read `shared`, which is scoped and has the file the
  one of them asks about left out of its archive, and `scratch-removal.test.ts` makes its two
  repositories in a `beforeAll` where three cases each made one, two of them the same. The
  copy of the runtime in `mcp.test.ts` was paid by whichever case reached it first and is a
  hook now. Nothing else could be removed: the 300 files are the subject of the case after them,
  and the two runs of the CLI in the `new-tui` case are what it compares.

  A `describe`'s `timeout` reaches its cases and not its hooks, as the entry above found, so
  each hook is given its number as well. The `afterAll` that removes the 300 files has
  `REMOVAL_TIMEOUT`, which is what `tempDir()` gives its own removal.

  **The four `@ttylabs/cli` tests that failed together on one job are not near their budgets
  on a healthy one.** One job (run 49152026759, node 24) stopped `completion-live`,
  `extension-build` twice and `extension-shared` at once, and a spawned `sigil.ts` "did not
  finish within 30s": one case ran 99.7 s and another 76 s, so the runner was gone for the
  better part of two minutes and no budget a test is given holds across that. On healthy jobs
  those cases take at most 2.5 s, 2.5 s, 0.75 s and 6.8 s against 60 s, 60 s, 10 s and 60 s,
  so none was changed.

  **`upgrade-options.test.ts` keeps its `GIT_CASE` of 30 s, and was not touched.** It is the same
  shape -- a repository made and then fetched from, per case -- but none of its cases was among the
  nine failures in these 79 jobs, and its cases take 0.7 s to 1.9 s on a healthy one, so 30 s is
  already sixteen times that (see the entry before this one). If one fails at 30 s, it has the
  evidence this entry has and should be read the same way. (SIG-1206 read the jobs since and
  gave it 90 s: see the entry after the next one.)

  Not a measurement of the stall itself: how long the runner stalls is not in any log, because
  vitest reports a timed-out case at its limit. If a case fails at 90 s, that is the first
  evidence of how long, and the number should be read again rather than raised.

- **`repositoryIn()` makes its repository with four `git` spawns, and the branch is `main`
  because the flag says so (SIG-1205).** It was `init`, `symbolic-ref HEAD refs/heads/main`,
  `add`, `commit` and `rev-parse`; `init --quiet --initial-branch=main` is the first two in
  one. The flag wins over `init.defaultBranch` from every source, which is what the
  `symbolic-ref` was there for, and it needs git 2.28 (2020), where the test's `GIT_CONFIG_COUNT` needs 2.31. The Test workflow's jobs on
  `main`'s run 49206500361 print `git version 2.56.1` on macOS and Ubuntu and
  `2.56.1.windows.2` on Windows, on every node. `repository-in.test.ts` pins both halves:
  the four commands are counted through the real `execFileSync`, and the branch is `main`
  with `init.defaultBranch=trunk` set, checked against a plain `init` (no flag) in the same environment
  so the test cannot pass because nothing set it. That is set through `GIT_CONFIG_COUNT` and
  its `KEY_0` and `VALUE_0`, because `git()` sets `GIT_CONFIG_GLOBAL` to nothing and a file
  named there would be ignored. Sabotaged both ways: the old two spawns fail the count and a
  bare `init` fails the branch.

  What the entries above say about `repositoryIn()`'s five spawns is the count at the time
  and is left as written: SIG-1095's "five `repositoryIn()` spawns" and "40 of the file's 127"
  were measured when it was five. With it at four the file is 119 spawns (eight repositories,
  one fewer each), and the saving a template would buy is 32 of them, a little over a quarter
  and not a third.
  `upgrade-options.test.ts`'s `GIT_CASE` docblock, which says what a case costs now, says
  fourteen and names the change; its value was left alone, because SIG-1206 is the ticket that decides it,
  and it did: see the next entry.

- **The git cases of `upgrade-options.test.ts` are given 90 s, because a stalled Windows job ran one
  for 21.5 s of its 30 (SIG-1206).** The ticket asked for two weeks of runs after SIG-1167 merged;
  it had not merged, so the history was read instead, which is a stronger test than waiting. Every Windows
  `Test on ...` job of the `Test` workflow from 2026-12-09 to 2026-12-14 04:31 UTC was listed,
  2,487 of them, from the job lists of 861 run attempts, and the log of every one that has one was read: 2,202
  distinct jobs once the copies a re-run keeps are counted once, 2,198 with a log (the rest were
  cancelled in the queue). The describe was added on 2026-12-10 (#1001), so 753 of them printed its
  cases, 5,271 in all, with vitest's own time for each. That is every job the logs hold that could
  have run it and not a sample: the first job to run it started 2026-12-10 17:00 UTC, on #1001's own branch, four hours before it merged.

  Exactly one case failed, and it is the one SIG-1095 was written for: run 48722655021, node 24,
  at the 10 s the describe had before it. None failed at 30 s: at least 569 of those jobs ran with it (560 by the ancestry of
  SIG-1095's merge, nine more on its own branch before the merge). What decides the ticket is how near one came.
  Of the 5,271 cases the median is 1.5 s, the 90th percentile 2.5 s and the 99th 6.7 s, and four,
  each on node 22, passed after more than 15 s: 21.5 s (run 49166991877), 20.5 s (49098205550),
  16.0 s (49036372628) and 15.6 s (49206500361). Another fifteen took 10 s to 15 s, on nodes 22,
  24 and 26. A whole file's time had a median of 12 s and a worst of 61 s.

  **The stalled jobs SIG-1167 found do not say whether 30 s held, and the four above are the better
  evidence.** On the eight Windows jobs of SIG-1167's failures (runs 49147245628, 49148271764, 49148278918,
  49148541123, 49152026759, 49152687909, 49167629757 and 49183018513, attempt 1), the describe's cases took 0.9 s to 4.7 s each
  and the file 10 s to 15 s, though `git.test.ts` ran 32 s to 73 s beside them on six: a stall lands
  on whichever file is running when it comes. And the four slowest cases of the describe came on
  jobs where `git.test.ts` took 11.8 s to 14.0 s, its usual, with this file taking 43 s to 61 s. So
  `upgrade-options.test.ts` has stalls of its own, and the worst one in these jobs spent 72% of the
  budget. A stall half as long again fails a case at 30 s, and SIG-1167 measured 30.4 s for one
  case of `git.test.ts`. So `GIT_CASE` is 90 s, the number the other two files have, three times the
  slowest measured with room to spare (64 s), and one budget for a Windows case that runs `git`.

  Nothing else was changed: the describe has no hook, so there is no second number to move, and no
  other file's timeout was touched. A case that fails at 90 s is the first evidence of how long this
  file's stall is, and `git` itself is given 180 s by the installer, so a hung `git` still fails
  here first. The figures are that read, and not a claim about later runs.

- **The 90 s is one constant, `GIT_TEST_TIMEOUT` in `test/extensions/install/helpers.ts`, and the
  installer's 180 s is not exported to be compared with it (SIG-1214).** The number had been written
  three times, as `GIT_TIMEOUT` in `git.test.ts` and in `scratch-removal.test.ts` and as `GIT_CASE`
  in `upgrade-options.test.ts`, each with its own docblock, so the next measurement would have
  moved one and left two. It is named `GIT_TEST_TIMEOUT` and not `GIT_TIMEOUT` because the
  installer's `GIT_TIMEOUT` in `src/extensions/install/git.ts` is a different number for a different
  reason -- how long one `git` command may run in production -- and two things of one name is how a
  reader sets the wrong one. The SIG-1167 measurement docblock moved to the helper beside `git()`;
  the three files say only what is theirs. The helper's `repositoryIn()` is how every one of them
  makes a repository, which is why it is there. Other 90 s in this directory are not this budget and were left:
  `real-busy.test.ts` writes `90_000` inline for the locker's cases, which have their own entries,
  `dependencies.test.ts` for one install-script case that runs a real package manager, and
  `upgrade.test.ts` has no `git` of its own. The guard below sees only a top-level `const`, so
  those inline ones pass it by design.

  `git-budget.test.ts` holds two things. The budget is below the installer's, read out of the
  source text of `git.ts` with the declaration and its use as the spawn's `timeout` both
  required, because exporting the production constant would put a name in the published package for
  this one comparison, and `test/config/readme.test.ts` already reads source for what it
  checks. And no other file in the directory declares `const NAME = 90_000;`, so the next copy fails there rather than
  in a review. Sabotaged: a budget of 180 s fails the first, a copy back in `upgrade-options.test.ts`
  fails the second, and renaming the installer's constant fails the first by naming it. The entries
  above say `GIT_CASE` and "its `GIT_TIMEOUT`" because those were the names when they were measured, and are
  left as written.

- **`repository-in.test.ts` and the scratch-repository case of `git.test.ts` are given
  `GIT_TEST_TIMEOUT`, though neither has failed (SIG-1215).** Two places that spawn a real `git`
  on Windows were left at the 10 s a test is given when SIG-1167 and SIG-1214 set the budget for
  the rest. The rule applied is SIG-1167's own, a budget of about three times the slowest measured,
  and it was read from the logs of the Windows `Test on ...` jobs SIG-1206 downloaded (2026-12-09 to
  2026-12-14 04:31 UTC) and of every Windows job after them, to 2026-12-14 10:19 UTC: 2,356 distinct
  jobs with a log, once the copies a re-run keeps are counted once. Vitest prints a case's time when
  it is 300 ms or more (and for every case of a file that failed), so a median is of the jobs that
  printed one and the rest ran in under 300 ms.

  | case                                                        | processes it starts          | jobs that ran it | printed a time | median | slowest         | failed |
  | ----------------------------------------------------------- | ---------------------------- | ---------------- | -------------- | ------ | --------------- | ------ |
  | `repository-in`, four spawns                                | 4 `git`                      | 63               | 43             | 0.35 s | 1.0 s (node 26) | 0      |
  | `repository-in`, on main whatever `init.defaultBranch` says | 8 `git`                      | 63               | 63             | 0.56 s | 4.1 s (node 26) | 0      |
  | `git.test.ts`, what git says of where it was run            | 3 `git`, then `sh` and `git` | 876              | 537            | 0.35 s | 3.4 s (node 26) | 0      |

  Per node, the second `repository-in` case has a median of 0.52 s, 0.56 s and 0.58 s on 22, 24 and
  26 (slowest 0.67 s, 0.71 s and 4.1 s, whose next-slowest is 1.6 s), and the `git.test.ts` case
  0.36 s, 0.35 s and 0.35 s (slowest 1.4 s, 2.4 s and 3.4 s). The `repository-in` file is in 63 jobs
  on 20 runs, from 2026-12-14 04:10 UTC, the first job on the branch of #1113 that added it; the
  `git.test.ts` case is in 876 jobs, which are the ones whose file line counts 63 or 106 tests: #1020
  added it on 2026-12-10 and the jobs before it merged, on branches without it, have 100 to 105.
  A percentile of 43 or 63 samples is its maximum, so none is given.

  `repository-in.test.ts` is given the budget on the whole `describe`: its slowest case is 4.1 s,
  three times that is 12 s, and its two cases have one shape (a `repositoryIn()`, then a few
  spawns), so a case-by-case budget would be two numbers for one decision. The 4.1 s was on a healthy
  job (`git.test.ts` took 12 s beside it), which is what makes it a margin and not a stall. The
  one job where this file ran beside a stalled `git.test.ts` (47 s) took 0.6 s for it.

  The `git.test.ts` case is given it too, and that was the closer call. Its slowest, 3.4 s, is
  10 s divided by 2.9, and its 99th percentile is 1.4 s, so by the numbers alone 10 s is as near
  three times as the rule asks. What decides it is where the 3.4 s came from: the job where the
  whole file took 140 s, which is a stall landing on this case, at about ten times its median. A
  stall lands where the runner stops, and this case is a few percent of the file's time, so across
  the 19 jobs that ran it with the file at 40 s or more (it ran 1.7 s at most on the other 18) one
  hit is what the exposure predicts and says nothing about the next one. A stalled spawn was
  three seconds, and it starts five processes. The budget costs a case nothing until a
  stall comes, so the cheaper error is to give it.

  Nothing else was changed, and `repository-in.test.ts`'s three `-c` pairs were left
  alone; the SIG-1207 entry below made them one array. The first case there is the count of
  spawns `repositoryIn()` makes (SIG-1205), so its
  budget is a tolerance for the stall and not a measurement of the count. The figures are the read,
  and not a claim about later runs.

- **A test file that runs `git` through `helpers.ts` has to carry `timeout: GIT_TEST_TIMEOUT`,
  and `git-budget.test.ts` fails the file that does not (SIG-1218).** `git.test.ts`,
  `scratch-removal.test.ts` and `repository-in.test.ts` each needed a ticket for one reason, a real
  `git` left at vitest's 10 s, and nothing stopped a fifth. The guard is per file: a test file that
  imports `git`, `repositoryIn` or `commit` from `./helpers.js` (`commit()` spawns three `git`s, and
  is named though the ticket named two) must contain `timeout: GIT_TEST_TIMEOUT` outside a comment.
  Per file and not per describe, because the narrowest check that still catches a new file is
  "imports a git helper, and says the budget somewhere", and which describe carries it is a parse
  of where each block ends and which of its cases reach a helper -- the brittle source pattern
  SIG-1215's builder declined. **What it cannot see is a file with two blocks, one given the budget
  and one not;** that is a review's to catch, and the rule above is why each block is measured. It
  reads `import` statements, so a test's own `execFileSync('git')` and a helper reached through a
  dynamic `import()` are outside it (`dependencies.test.ts` is the one such case: a real bun starts a real
  `git` against a server that never answers, under budgets of its own, and no helper is involved). A namespace import counts as a user, since it
  could reach any helper, and `import type` does not. Which helpers run `git` is a list in the test,
  checked against `helpers.ts` -- an exported function there that calls `git()`, `commit()`,
  `repositoryIn()`, `execFileSync()` or `spawnSync()`, or holds a string that starts with `git`, and
  is not on the list fails. The string is what `spawn('git')`, `execFile('git')` and `exec('git
  fetch')` share, so a helper that reaches for another API is caught without naming every one, which
  would also catch `stubManager()`, whose stub calls `spawn()` on node. So a new helper cannot be a
  way round, bar two: a private function that spawns `git`, called by an exported one, is read as
  part of the export above it, and a command held in a module-level constant (`spawn(GIT)`) is not
  seen. Only `*.test.ts` files are read, so a second module here that wraps a helper
  is outside it too, and there is none. Comments are taken out before either check, so a docblock that
  quotes `timeout: GIT_TEST_TIMEOUT` is not the budget and a comment in an import clause hides no name;
  what is left is the words and nothing more, so the property on a spawn, or in a string, would pass.
  The checks read the source with `\s` and `\r?\n`, and their own cases run the readers on CRLF text,
  because a Windows checkout may turn the files into it.

  Every `*.test.ts` in the directory, 26 of them, and whether the guard treats it as a git user:
  `git.test.ts`, `repository-in.test.ts`, `scratch-removal.test.ts` and `upgrade-options.test.ts` are,
  and each carries the budget. The other 22 -- `command`, `dependencies`, `dependencies-restore`,
  `dist`, `download`, `git-budget` (it imports the constant and no helper), `install`, `lock`,
  `lock-platform`, `lock-processes`, `lock-write`, `npmrc`, `order`, `range`, `real-busy`,
  `record-registry`, `registry`, `remote`, `scratch-advice`, `source`, `tar` and `upgrade` -- import
  none of the three. Exceptions are a named list in the
  test with a reason each, and it is empty: no file imports `git()` and spawns nothing. An entry
  whose file is gone, or no longer imports a git helper, fails, so the list cannot outlive its
  reason. Sabotaged: removing the budget from `repository-in.test.ts`, a new test file that imports
  `repositoryIn()` with none, one that has the words only in a comment, a namespace import, and a
  new exported helper that calls `git()` (a function, an `async` one, an arrow `const`, or a `spawnSync`),
  or `spawn('git')`, `execFile('git')` or `exec('git fetch')`, each fail it, and breaking the import reader to find
  nothing fails two.

- **The flags `git()` puts in front of a command are one array, and a count of spawns takes that
  array off the front (SIG-1207).** `repository-in.test.ts` dropped every `-c` and then sliced
  three arguments, which is the three pairs `git()` passes (`user.name`, `user.email`,
  `commit.gpgsign`) known a second time. A fourth pair failed the spawn count far from the
  change, and a `-c` the command itself passed was dropped along with them. `GIT_FLAGS` in
  `helpers.ts` is the array, `git()` spreads it, and `spawned()` requires that prefix and slices
  it off. A pair added to the array changes both, and a command's own `-c` stays. Pinned by
  `should make its repository with four git spawns` and `should keep a -c the command itself
  passed`. Sabotaged: the old filter and a slice of three, with a fourth pair
  (`-c test.sigil=1`, a key git accepts) on the array, fails the count -- each command comes
  back as `test.sigil=1` -- and fails the case that passes its own `-c`, which comes back as
  `test.sigil=1` and then the command, with the `-c` gone. With the three pairs and that
  filter, the count still passes and the `-c` case fails on the missing `-c` alone. Adding
  the pair and taking the prefix off leaves all three passing. `extra=1` was the first pair
  tried and is not a config key: git refuses it with `key does not contain a section`.

#### The installer does not add `@ttylabs/sigil` for an extension that uses an opt-in package (SIG-1116)

- **An extension that depends on `@ttylabs/mcp`, `config-xml`, `config-yaml`, `pty` or
  `screenshot` lists `@ttylabs/sigil` in its own `dependencies`, and the installer is not
  changed to do it for the author.** Each of those takes the runtime as a peer (SIG-1104),
  and the flags above leave peers out on purpose, so an extension that names only the
  opt-in package installs it with no runtime beside it and fails on first use with
  `ERR_MODULE_NOT_FOUND`. That failure is loud and names the missing module, and the fix is
  one `dependencies` line at the version the extension was written against. It is documented
  where the author reads it, under "An extension that uses an opt-in package" in
  `docs/extensions.md` (an excerpt there, so the replay writes and runs nothing of it), and in `packages/mcp/AGENTS.md`.
- **Refused: adding the runtime when a dependency's peer on it is missing.** The installer
  would walk the installed manifests, choose a version from a peer range (one version at
  `0.0.x`, any 1.x after, and two packages can want different ranges), and install it
  without turning peer installation back on. Getting the condition wrong puts a second
  `@ttylabs/sigil` in `node_modules` beside an extension that peers on it for the shared
  form, which is what the flags were measured to prevent, and the installer would own that
  heuristic for good. Turning the flags off instead nests a runtime beside every extension
  that peers on one. The installer's contract stays that a peer is the provider's to
  install and this installer is not that provider.
- **Not taken either: a warning after the install** when a dependency's peer on the runtime
  is not on disk. It changes nothing about what loads, and the error it would repeat is not
  opaque. It is the one to add if the raw `ERR_MODULE_NOT_FOUND` proves too unclear in
  practice.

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
  credentials. A call that carries a token is the exception, and does follow its
  redirects itself (SIG-1019, "A redirect is followed here" below).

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

`extensionsCommand({ dir })` is one command with five under it (`upgrade`, below), which an app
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
- **`.npmrc` files are read by the installer itself, and a package manager is not
  asked to fetch the extension's own package (SIG-1019).** An install of a tarball
  has to work with no package manager installed, so `npmrc.ts` reads the files: the
  **project's** (the nearest directory at or above the working directory with a
  `package.json`, and the working directory itself when none has one), the **user's** (`NPM_CONFIG_USERCONFIG`, else `~/.npmrc`), and the
  **global** file only when `NPM_CONFIG_GLOBALCONFIG` names one, because where npm's
  own default lives depends on how npm was installed and a guess would read the
  wrong file. Project over user over global, the **environment over all of them**,
  and the `registry` option over that. The project file is skipped when it is the
  user's (a home directory with a `package.json`). A scoped registry from **any**
  layer outranks the general one, since that is how npm looks a scope up, so a
  `.npmrc`'s `@acme:registry` beats `npm_config_registry` for `@acme/x`. A file that
  is not there is skipped; one that is there and cannot be read is a `CLIError` that
  names the file and the errno and never what it held, and only an **npm** install
  reads any, so a broken `.npmrc` cannot refuse a path or a URL. Only three
  settings are read -- `registry`, `@scope:registry` and `//host/path/:_authToken` --
  and the rest of a file is skipped unread. The dialect is `ini`'s as npm reads it:
  `;` and `#` comments, quotes, `[sections]` skipped, an empty value unset, and
  `${VAR}` expanded in the key and in the value as npm's `env-replace` does
  (`\${VAR}` is the text). An unset variable leaves the expression in place as in
  npm, and **a token that is still an expression is not sent** where npm would send
  the text: a placeholder is not a credential. `${VAR?}` is empty when the variable
  is not set, as in npm. An **empty value is kept** and replaces what a lower file
  said, as in npm -- a project file can blank the user's token -- and whatever reads
  it takes empty as unset. (A decision to confirm.) An empty **token** is passed over
  for a broader key, as npm passes it over: `//acme.test/npm/:_authToken=${NPM_TOKEN?}`
  with the variable unset leaves `//acme.test/:_authToken` to be sent, where returning
  at the first key sent nothing and blamed the empty one (found in #988's review).
- **A project `.npmrc` is trusted as npm trusts it, and that is a risk this
  records rather than removes.** The working directory had no say in an install
  before; now a checkout's `.npmrc` can name a registry and a token, and `${VAR}` in
  it reads **any** environment variable, so `//evil.test/:_authToken=${GITHUB_TOKEN}`
  with `registry=https://evil.test` sends that variable to `evil.test` -- and the
  registry also chooses what is mounted, unless `--integrity` pins it. That is
  npm's own behaviour in the same directory, and the planner's rule, and what is
  done about it is nothing in code: an app that installs on behalf of something it
  did not check out should pass the `cwd` of a directory it trusts. (A decision to
  confirm; the alternative is expansion in the project file limited to
  `npm_config_*` and `NPM_*` names, which npm does not do.) The project directory
  is the nearest `package.json`, which is **not** npm's local prefix: npm also stops
  at a `node_modules` and uses a workspace's root, so a workspace member does not
  read the root's `.npmrc` here, and the user's file is the answer for that.
- **A token goes in one header of one request, to an address its key covers, and
  nowhere else.** The key is npm's nerf-dart match, which is the URL's host and path
  with each trailing segment taken off in turn -- `//host/a/b.tgz`, `//host/a/`,
  `//host/a`, `//host/`, `//host` -- longest first, so `//acme.test/npm/` covers
  what is under `/npm/` and not `/npmx/`, a sibling path, another host or another port,
  and `//acme.test/` covers the host. It is asked of **the URL that is about to be
  fetched**, which is why a mirror's rewritten tarball address (SIG-1020) gets the
  mirror's token and never npm's, and a tarball on a CDN gets none unless its own
  host has a key. It is sent as `Authorization: Bearer`, and only over https. Only
  `_authToken` is read: `_auth`, `username` with `_password`, and certificates are
  follow-ups, and a URL source (`install https://...`) is given no credential at all,
  as SIG-1004's rule says. The token is in no other place: not the record, which has
  no field for it, not stdout or stderr, not an error message, and not `DEBUG`
  output, which this code never writes to -- every message names the **key** (a host
  and a path, which is an address and not a secret) and never the value, and one that
  is not something a header can carry (a space, a control character) is refused
  naming its key, because an engine's own "invalid header value" error quotes the
  value. Tests assert it of the record file and the whole store, stdout, stderr,
  `DEBUG=*`, and each error: a network failure, a bad digest, a refused redirect, an
  unusable token (`npmrc.test.ts`).
- **A redirect is followed here, and the token is asked for again at every hop.**
  `fetch` decides for itself what a header does at a redirect, and the rule to hold
  is that a token meant for one host never reaches another. So when a `.npmrc`
  holds any token at all, `timedFetch()` is given a `bearer` function and follows
  the redirect itself, `redirect: 'manual'`, up to twenty hops: each hop's header is
  built from **that hop's** address, so a redirect from the registry to a CDN gets
  the CDN's own token if it has a key and nothing otherwise, and the registry's
  token is never carried over. A hop to `http://` or to an address with userinfo is
  refused, naming the address redacted -- which is also why that refusal exists only
  when some file holds a token. With no token in any file the call is what it
  was, `fetch` following its own redirects, so an install that holds no credential
  asks exactly as it did before. (`redirect: 'error'` sends the token to the first
  address only.) A redirect that stays inside the registry's own path keeps its
  token, as it should, and one that leaves it for another path loses it, which is
  stricter than npm. npm strips the token across hosts and sends none; this
  asks the new host for its own, so a registry can have the client make one authenticated
  request to another host the user holds a token for -- which the registry never sees
  the answer to. (A decision to confirm.) A failure from `fetch` after a token was sent is
  rebuilt with the token replaced in its message and its cause's, and the original,
  which an engine may have made quote the header, is not attached.
- **A `401` or a `403` says which key would supply a token.** With none sent, the
  message names the `//host/path/:_authToken` key for the registry in use and says
  where it goes -- this project's `.npmrc`, `~/.npmrc`, or the file
  `NPM_CONFIG_USERCONFIG` names -- and that its value may be `${NPM_TOKEN}`. With one
  sent, it says the token under that key was not accepted, so a wrong or expired token
  is not mistaken for a missing one; with one configured as `${VAR}` for a variable
  that is not set -- the usual cause of a `401` in CI -- it names the key, the file and
  the variable. The key it names is the registry's only when the refused address is
  under the registry's path, and the host's otherwise: `//acme.test/npm/` does not cover
  a tarball at `//acme.test/blobs/`, so naming it was advice that could not work. And it is
  said of the address that **answered**, after any redirect, so a CDN's `403` for an
  expired signed link is not reported as the registry refusing the token the CDN was
  never sent (both found in #988's review). The same words follow a tarball host's refusal.
  Not done: a token from the environment as `npm_config_//host/:_authToken`, which
  npm reads through a rule that turns the `_` in `_authToken` into a dash, so a
  variable named that way is not the setting it looks like; a token is written in a
  file, as a `${VAR}` if it is to come from a variable.
- **A tarball on npm's host is fetched from the configured registry, and any
  other tarball host is fetched as given (SIG-1020).** Some mirrors answer a
  packument whose `dist.tarball` still names `registry.npmjs.org`, and a mirror
  that exists because npm is unreachable has to serve the bytes too. So when the
  registry is not on `registry.npmjs.org` and the tarball is, `mirrorTarball()`
  (`registry.ts`, called by `resolvePackage()`) replaces the tarball's origin with
  the registry's and keeps its path, **dropping the query** (as does npm, and a query there is not
  one a registry means). That is npm's own
  `replace-registry-host` at its default of `npmjs`, measured against pacote's
  `remote.js`: the host it compares is `URL.host`, so a port other than the
  default is not npm's, and the registry's **own path is not put in front**
  (`new URL(pathname, registry)`), so a mirror under `/artifactory/api/npm/npm`
  that returns npm's addresses is asked for `/thing/-/thing-1.0.0.tgz` at its
  origin, as npm asks. The other option -- refuse a tarball on a host that is not
  the registry's -- was refused: a registry that serves its tarballs from a CDN
  is ordinary, and the integrity is the registry's whichever host the bytes
  came from, so a tarball host chooses where bytes are fetched and cannot choose
  what they must be. The URL is built by **concatenation and then checked**, never
  by `new URL(path, origin)`: `https://registry.npmjs.org//evil.test/x.tgz` has the
  pathname `//evil.test/x.tgz`, which that form reads as a protocol-relative URL
  for another host. Userinfo on the npm URL is dropped by the rewrite, so it is
  never sent to a mirror. Nothing is rewritten when the registry is npm's (which npm's own code would do
  to the same effect, but would also normalize the spelling), or on
  any host but npm's (`registry.yarnpkg.com` included -- npm's default names
  one host). (A decision to confirm.)
- **A tarball address the registry gives that is refused is printed redacted.**
  "has no https tarball" quoted the address raw, so an `http://user:pass@host/x.tgz?sig=...`
  from a packument put both in an error; it goes through `redactUrl()` like every
  other URL here (SIG-1020's review found it, and it predates this change).
- **A registry holding a control, format or invisible character is refused before
  `new URL()` reads it (SIG-1020).** The parser removes a tab and a newline
  everywhere and a zero-width character, a soft hyphen and the rest of the
  ignorable ones from a host, so `https://npm.acme<U+200B>.test` was accepted as
  `https://npm.acme.test`: a value that means a different host from the one it
  appears to name, which a check on the parsed result cannot see. The test is
  `escapeControls(text) !== text`, the class the repository already defines for
  what may not be echoed raw (`\p{Cc}`, `\p{Cf}`, `\p{Zl}`, `\p{Zp}`,
  `\p{Default_Ignorable_Code_Point}` and U+2800), so there is one definition and
  no second pattern to drift. It is asked first, so a value with one in it says so
  rather than "is not a URL". The message names where the value came from and
  never what it was, as every refusal here does. An ordinary space is refused
  after parsing, as before; a visible non-ASCII host (`b\u00FCcher.test`) is a
  real host name and is accepted, in its punycode form. A **`%` anywhere in the value** is refused too,
  because `https://npm.acme%E2%80%8B.test` is `npm.acme.test` after the parser has
  decoded the host, the same stripping spelled with visible text; a registry path
  with a percent-encoded character is the cost, and it is not one anybody has. And
  the class is **wider than what the parser strips**: U+200C and U+200D inside a
  valid IDN (a Persian host, say) are kept by the parser and name a real host, and
  are refused all the same, because one definition of what may not be in a value
  was preferred to a second pattern; the punycode spelling of that host works.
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

### A record remembers the registry it was resolved from (SIG-1021)

- **An npm record holds `source.registry`, always, the default's included.** It is what
  `registryFor()` settled for the install -- the option, a scope's variable, a
  `.npmrc`, the general variable or npm's own, whichever won -- so it is the
  registry that actually answered, which is the one question a later resolution
  needs answered the same way. Origin and path only: `registryFor()`'s result has no
  trailing slash, no userinfo, no query and no fragment, because it refuses a
  registry that has any, so there is nothing further to take out. It is also a
  value `check()` accepts again on **every** node, which `href` alone is not, and
  that is the point: a record is read by whichever node runs next, which may not
  be the one that wrote it (`engines` is >=22.19, and an app is upgraded under a
  newer one). The parser percent-encodes `ü` or `{` in a path, and `^` on node 24
  but not on 22, while `check()` refuses a `%`; a registry recorded as `a^b` by 22
  would then have failed the upgrade it was made for on 24. So the **text's** path
  must be RFC 3986 `pchar`s and `/` -- unreserved, sub-delims, `:` and `@` -- or the
  registry is refused with one message on every version (`PATH_CHARS`), and the
  refusal of a `%` in the result stays as the backstop. A list of the characters
  some node encodes was refused: it is the runtime's to change. An ordinary space
  keeps its own earlier refusal, which is the same on every node. A review found
  it, and then found it again for the cross-version case. The default is
  recorded rather than left absent so that a record says what it did and an
  upgrade does not depend on the configuration of the day to find npm. A record an
  older installer wrote has none, and `recordedRegistry()` answers `undefined` for
  it, which means "ask the configuration", as it always did.
- **A recorded registry is resolved through `registryFor()`'s first parameter.**
  `recordedRegistry(record)` (`registry.ts`) returns it, read through the same
  `check()` as any registry -- a record is a file somebody may have edited -- and
  a record whose value fails it is a `CLIError` that says it is the record's and never
  what the value was. Handing it to `installExtension()` as `registry` is the whole of
  "an upgrade resolves against the recorded registry": it outranks the environment
  and the `.npmrc` files exactly as `--registry` does, and the token lookup keys
  on the address that is fetched, so a recorded registry is sent the credential
  `.npmrc` has for it **today**. The record never holds one. Whatever upgrades a
  record must call this function and not read `source.registry` itself, and
  `upgradeRegistry()` (SIG-1035) is the one that does. It is not exported from the
  subpath: the callers are in this directory, and a public name is a promise.
- **`list` shows a registry only when it is not npm's.** The table's source column
  reads `npm thing@^1` for the default and `npm thing@^1 (https://acme.test/npm)`
  for any other, which is what `install` announces too; `--json` has
  `registry` on every npm row that has one, the default's included, since data is
  not abbreviated. A trailing slash on the default is still the default. Both
  forms are redacted again, for the reason a URL's record is: the file may have
  been written by hand with a credential in it, and printing is where SIG-1004's
  rule is kept. A value that parses as a URL is printed from its parts (so
  `https:me:pw@host`, which `redactUrl()` does not read, is covered); one that
  does not goes through `redactUrl()`. An empty string is no registry. A `registry` that is not a string makes the record
  unusable, as a `desc` that is not one does.
- **Not done, and not an oversight:** a token written into a registry's **path** is
  recorded, as it is printed in the messages that name the registry (see "An
  accepted registry is printed" above): the rule cannot tell one from a path
  segment. A registry moved since the install is not followed; an upgrade asks the
  one on record, and installing again with `--registry` is how a record is moved.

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
  the message says to write `./` before it (it names `./~name`, not the typed text). A package genuinely called `~something` is installed as
  `npm:~something --name word` (SIG-1022, below): a bare one is still refused, and the message
  names the way.
- **`npm:foo@1` is `foo@1`; `alias@npm:foo@1` is refused.** The prefix was caught by
  the scheme rule and reported as an unsupported git source. A leading `npm:` is
  now taken off, which is what npm does for an argument with no alias, and the
  record's `spec` holds the text **without** it (`foo@1`), so `list` shows what
  was resolved. A spec with a `:` in it -- an alias, `name@github:u/r` -- is refused
  where it is parsed: a version, a tag and a range have no colon, so it was a
  guaranteed "No version matches" after a network round trip. An alias is not
  supported because the mount is the package's own name; `--name` is the way to
  another, and the message says so.

### What npm reads that this did not, and the three decided (SIG-1022)

SIG-1006 left three differences from npm, each a refusal or a guess. Each was
checked against `npm-package-arg` 13 and `semver` 7 as they ship with npm 11,
rather than against what they are documented to do.

- **`npm:~name` is a package, and a bare `~name` is still refused.** The
  refusal exists because a bare `~user` is overwhelmingly a shell's home
  directory typed where the shell did not expand it, and installing a package that
  happens to share the spelling is a wrong install nobody sees. `npm:` is the
  person saying the registry, so there the ambiguity is gone: `npm:~name` and
  `npm:~name@^1` are the registry's `~name`, which `npm-package-arg` also reads
  (`~foo` is a package there; only `~/` is a path). The refusal's message names
  `npm:~name --name word` beside `~/name` and `./~name`: **a mount cannot start
  with a `~`** (`MOUNT` in `store.ts` wants a letter or a number first, because a
  mount is a directory and a command), so the package is installed under a
  `--name` and without one is refused by `assertMount()` after the download, which
  is the same refusal any package with an unmountable name already got. It was
  found in review: the first version of this entry said `npm:~name` alone was the
  way, and it was not. A `~` has been allowed in the name
  pattern all along; what was in the way was the second check, now removed.
  Declined: reading a bare `~name` as a package as npm does, which gives up the
  guard for the sake of a name nobody has shown to exist.
- **A run of `v` and `=` in front of a version is read, because `npm install`
  reads a range loosely.** `vv1`, `v=1`, `=v=1` and `==1` are `1`, and so are
  `vv1.2.3`, `=v=1.2.3` and `>=v=1.2.3` what they would be without the run. The
  first version of this entry read the strict `semver.Range` as the oracle, which
  refuses a complete version with more than one `v` after a comparison operator,
  and tested its own rule against that -- and found by review that `npm install`
  does not use it: `npm-package-arg` calls `validRange(spec, true)`, loose, and
  `pkg@vv1.2.3` is a version there. Loose is the simpler rule as well: `readPartial()`
  strips `[v=]*` and reads what is left. A throwaway differential run of every
  operator, prefix and body in a 1,134-range grid (partials, wildcards, complete
  versions, pre-releases, build metadata) against `semver.validRange` and
  `maxSatisfying` with `loose = true` agreed on all of them; it is not kept as a
  test because it needs npm's own `semver`, which is not a dependency, and the
  table in `range.test.ts` carries the cases that matter. **A pre-release after an
  incomplete version** (`1.2-beta`, `vv1-beta`) is no range in npm, in either mode:
  it is read as a tag, and a tag nothing published is "no such tag". It was a range
  here -- `1-beta` was `>=1.0.0 <2.0.0` and installed 1.9.9 -- and the loose prefix
  would have widened that, so it is refused as a range now, and the install says
  "No version ... matches" as it does for any tag that is not there. A **wildcard
  before a number** (`1.x.3`) is read as `1.x` as it always was, though recent npm
  refuses it (but reads `^1.x.3`), and an invalid alternative makes the whole spec
  not a range here where npm drops it (`1.2-beta || 2`) -- both left. A pre-release
  is taken after a **written** patch (`1.2.x-beta`) and not after an omitted one,
  and build metadata has no empty identifier (`+a..b`). Not read:
  whitespace inside the run (`^= v1`, `vv 1`), because a term is split on whitespace
  first; npm reads both. `V1` and a bare `v` are refused, as in npm, and
  `isExactVersion()` stays strict. Left as they were, and listed in the PR:
  a pre-release bound's ceiling (`1 >=2.0.0-beta.1` is `<2.0.0` here and
  `<2.0.0-0` in npm), a numeric part past 2^53, and a hyphen range whose end is a
  pre-release on a partial.
- **An unscoped name ending in `.tgz` is a file, so `npm:foo.tgz` and
  `foo.tgz@1` are refused.** `npm:foo.tgz` was read as a package called
  `foo.tgz`; npm refuses it ("aliases only work for registry deps") because
  `foo.tgz` is a file spec, and the bare `foo.tgz` has always been a file here.
  The rule is on the **name**, so `foo.tgz@1` -- which npm calls an invalid tag --
  goes with it rather than leaving one spelling of the file as a package. A scoped
  `@acme/foo.tgz` is a package, as in npm -- bare as well, so the `.tgz`-is-a-file
  rule in the order above skips exactly `@scope/name` -- the first version skipped
  anything starting with `@`, which made `@archive.tgz`, `@local/sub/art.tgz` and
  `@acme\release.tgz`, files before, packages, and was narrowed by review -- which
  is why the test is on an unscoped name. A whole spec ending in `.tgz` and with no
  scheme (`pkg@b.tgz`) is still a path: npm reads that as the file `b.tgz`, and the
  difference is left (a file called `name@1.0.0.tgz` is not unlikely). A **spec** ending in `.tgz` (`npm:a@b.tgz`) is
  refused with the alias and source ones, as npm refuses it, rather than costing a
  round trip to "No version of a matches". The message for a bare name says a file takes no `npm:` and no
  version and names `./foo.tgz`; a spec is refused with the alias message.

### A git source: a tarball from GitHub, or an archive from `git` (SIG-996)

`github:owner/repo[#ref]`, a bare `owner/repo[#ref]`, `git+https://`, `git+ssh://`,
`git+file://` and the scp form `git@host:owner/repo.git`, each with an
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
  two of an unauthenticated 60 an hour, which a token lifts (the next entry).
- **`github:` sends `GITHUB_TOKEN`, then `GH_TOKEN`, to `api.github.com` and nowhere
  else, and says its name and never its value (SIG-1047).** It is what reads a
  private repository and what lifts the limit, and it is read from the environment
  when a fetch is made: nothing is recorded, so the record is the one an
  unauthenticated install writes, and `upgrade` finds the token again in the same
  place. A blank variable is none, and space or a line break around a value is
  trimmed, as a token read from a file has one. A value with a space, a control
  character or a non-ASCII character **inside** it is refused **by the variable's
  name** before anything is sent, because what an engine says about a bad header can
  quote it. **Where it
  may go is decided per address and not per request:** with a token the redirects
  are followed by `githubRequest()` one hop at a time (`redirect: 'manual'`, a
  policy `timedFetch()` gained for this), and the header is built from each hop's
  `origin`, which must be exactly `https://api.github.com`. So the tarball's redirect to
  `codeload.github.com`, which is a signed address that needs none, and a lookalike
  host or a port, get nothing; a same-origin redirect, which a renamed repository
  answers with, keeps it; and `timedFetch()` already refuses a hop that is not
  https before anything is sent. The alternative was `redirect: 'follow'` and the
  runtime's rule about stripping `Authorization` across an origin, which is the
  standard's and undici's today and is the one thing in the path of a secret this
  would then not have said itself. **Once a hop has left the API's origin the token is
  not put back** -- `api.github.com`, then elsewhere, then `api.github.com` again
  is an unauthenticated request, so a host that is not GitHub cannot steer an
  authenticated one. Six requests (five redirects) and then an error, under one
  deadline for the chain (on `performance.now()`) and not one per hop. A failure is said of the address that
  failed, redacted as any URL is, with a reason from a closed vocabulary -- the
  error's `code` (`ENOTFOUND`), a timeout, or only that it failed -- and **no
  `cause`**, with or without a token: what an engine says about a request is its
  own text, and it quoted a header, a signed query and a path in spellings no
  replacement of one address finds, which is why `githubRequest()` does not use
  `unreachable()` as the npm and URL downloads do. The messages below follow the
  request that was **answered**: an answer from the address a redirect led to is
  `GitHub answered <status> for <repo>` and nothing more, since a CDN's 404 says
  nothing about the repository and its 401 nothing about the token. An empty
  `Location` is a redirect to the same address, as it is to `fetch`. Every message that
  can follow a token names the variable (`the token in GITHUB_TOKEN`): 401 is "not
  accepted", 404 "private and the token cannot read it", 403 and 429 either the
  token's reach or its rate limit. Without a token the 404 and the rate limit say to
  set `GITHUB_TOKEN`. A `git+https://` address is still the caller's credential
  helper's to answer and is not given this token: it is GitHub's API token and
  the installer does not hand it to `git`. The environment is another matter
  and is left alone on purpose: `gitEnvironment()` starts from the caller's, so
  `git`, a credential helper (`gh auth git-credential` reads exactly these) and a
  package manager's install all inherit both variables, which is what a caller who
  set them for a helper expects. GitHub Enterprise is not a `github:` host, so there is no
  second origin to name. The tests assert the header on every request made and
  stub `GITHUB_TOKEN` and `GH_TOKEN` away first, so a developer's own token is
  neither sent by nor needed by the suite, and the one token in them is a fake.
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
  `git`, and the package manager, are looked up with `excludeCwd` (SIG-1407), so a
  `git.exe` or `npm.cmd` in the directory the command is run from is not the one run.
  This entry used to leave that to `which()`'s default, on the ground that the shell
  searches there first, which PowerShell does not.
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
  the repository's `.git/config`): measured with **git 2.54.0** (Apple Git-157), a hook
  in the source repository did not fire, and `should not run a hook in the source
  repository's own config` asserts it. That version is the limit of the claim and not
  a minimum the installer checks: an older git is untested and nothing here says it is
  safe. A machine whose git reads the key from a repository's own
  config would run that hook as the installing user, so the test is the thing to
  rerun on a git this has not seen. The test is skipped on Windows, where the hook is
  a shell command it cannot write.
- **The size limit is held while `git archive` writes (SIG-1047).** The archive is
  read from `git`'s standard output and not from a file: `execFile()` counts the
  bytes as they arrive (`encoding: 'buffer'`, `maxBuffer` the limit) and kills the
  child at the first byte over, so a repository of any size costs a small multiple of
  `limit` bytes of memory (the chunks, the buffer they are joined into, and the same
  for standard error) and the time to write them. It used to be `--output=<file>` and a
  `statSync()` afterwards, which is a disk as large as the tree and 180 seconds
  of waiting for a repository that would be refused. The limit is
  `DOWNLOAD_MAX`, exactly as for a download -- a tree of that many bytes is taken and one more is
  refused, tested at both -- and `fetchGit()` takes it as a third parameter
  so that a test need not write 128 MiB; `installExtension()` never passes one. Only
  an `archive` whose **standard output** overflowed is the size message: the same
  error code is raised for standard error, which is not the tree, and the cap on
  every other command's output is not a statement about one.
  One thing is **known and left:** `github:` resolves a short hash (GitHub's commits
  endpoint does) where `git` cannot.
- **The version is the full commit, and the package's own is not kept.** The
  record's `version` and its directory are the 40 (or 64) hex digits, which is
  what ticket SIG-996 asked for and what makes the same commit the same install.
  `list`'s table shows its first 12 digits and `--json` all of them (SIG-1047) -- the
  forty in a column were wider than the rest of the table, and a program asks for
  the commit in the JSON. A reinstall's `.1` is in the record's `path` and not its
  `version`, so the table shows the same commit for both; a record that is not
  git's, or whose version is not lowercase hex of a full commit, is shown as it is. What is typed after the `#` is the record's
  `source.ref`, so the record says both what was asked for and what it was. A
  reinstall of the same commit is `<sha>.1`, as for any version.
- **`--integrity` is refused for a git source.** A digest of an archive that `git`
  or GitHub built says nothing about the commit, and the same commit is not the
  same bytes across git versions. The pin is a full commit hash after the `#`, and
  the message says so. There is no `(unverified)` and no stderr warning for it
  either: a ref that is a branch is a moving target on purpose, and one that is a
  hash is pinned.
- **`git://` is refused as `git+http://` is, by the same `case` (SIG-1409).** It
  has no encryption and does not authenticate the server, so somebody on the
  network can send another repository, and only a source pinned to a full commit
  would notice. A pinned one is refused too: one rule rather than one that depends
  on what follows the `#`. A record an older installer wrote still mounts, and
  `upgrade` and its dry run refuse it in the same words before a full commit or a
  redacted query could answer `current` or `skipped`. Not covered: a `git://` or
  `git+http://` **dependency** in an extension's `package.json`, which the package
  manager reads and this does not; a `git+file://` path on a network share; and
  a caller's own `GIT_ALLOW_PROTOCOL`, which git ranks above the `-c protocol.*`
  pin, so that with a `url.<base>.insteadOf` of theirs it can still send a fetch
  over another transport.
- **Credentials follow SIG-1004's rule, and one thing differs.** `git+https://`
  refuses userinfo with `hasCredentials()`, and a query is used and shown as
  `?…`. An ssh address's **user** is kept, because `git@` is how every host is
  reached and `…@` over it would hide which one -- that is `redactGitUrl()` in
  `download.ts`, beside `redactUrl()` -- but a **password** in one is refused. What
  `git` prints is scrubbed too: it quotes the address, and for a `file:` URL it
  quotes the _path_, so the query is taken out of its output as text rather than
  by matching the address, which a test found leaking before this was written.
  It is taken out in the spelling git decodes it to as well, **every address in
  the output is redacted** (git prints where a redirect ended, and that is not
  what was typed), a line is cut at 500 characters, and a `GITHUB_TOKEN` or
  `GH_TOKEN` value a credential helper repeats is replaced (SIG-1047). **Not
  done:** `dependencies.ts` republishes a package manager's output the same way
  and does not take a token out of it; that is its own change.
- **A repository that needs a build is refused, with a sentence that says why.**
  A clone is unbuilt source, nothing in it is run, and there is no build step: a
  package whose manifest names `./dist/extension.mjs` that the repository does not
  commit fails `kindOf()`, and the refusal ends "This is a git source, installed as it
  is committed: nothing in it is built or run, so the repository has to commit the
  files the extension runs." (`UNBUILT`, said of that failure only.) A repository
  whose `dependencies` are not in it has them installed by SIG-997's dependency
  step, as any package does, with install scripts still off. **The docs recommend it, and the scaffold works against it
  (SIG-1047):** `docs/extensions.md` says to commit `dist/` for a repository meant to be
  installed from git, and `sigil new`'s own `.gitignore` lists `dist`, for an extension
  as for any app, so a scaffolded extension is refused from git until that line is
  taken out. Left alone, as the ticket said to unless it ignored `dist/`: it is
  a follow-up whether the `--extension` scaffold should leave `dist` out of its
  `.gitignore`, which weighs a committed build against a repository that
  is also an app.
- **Tested with `fetch` stubbed and `git` for real.** `timedFetch()` is https
  only, so a local HTTP server would have been a test of the stub rather than of
  the fetch; the GitHub half stubs `fetch` as the npm tests do. The `git` half runs
  the real thing against a repository made in the test's own directory and reached
  as `git+file:///...`, gated on `git` being on the `PATH`, and the symbolic link
  is written into the index with `update-index` so a platform that cannot make one
  can still test refusing one. The environment, the `GIT_DIR` strip and the ssh
  default are asserted on `gitEnvironment()` directly.

### `extensions upgrade`: what each kind of record can be asked again (SIG-1035)

`extensions upgrade [names...]` installs the newest version an installed extension's
source has, and `upgradeExtension(mount, { dir })` is the same thing from code. No
names means every installed record. It is **an install of the recorded source, under
the recorded mount**, and not a second pipeline: `installExtension()` and
`upgradeExtension()` share one body (`fetchAndInstall()`), so the checks, the
scratch directory, the lock for the move and the record, and the rule that nothing
is written until the new version is whole are the install's own. An upgrade that
fails therefore leaves the installed version exactly where it was, which is
asserted by reading the record and the mount's directory back.

- **Each record kind says what it can be asked.** The record keeps less than the
  install was given (SIG-1004: no credentials, no query), so what is possible
  follows from what was kept:
  - **npm**: the recorded `spec` is resolved again -- `foo@^1` finds the newest 1.x,
    `foo` the newest `latest`, `foo@1.2.3` finds itself. Which registry is asked is
    `upgradeRegistry()`'s, and it is the **one place** that chooses: it passes
    `recordedRegistry()`'s answer as `registry` (SIG-1021), and a record an older
    installer wrote, which names none, is `undefined` -- "today's configuration".
  - **url**: fetched again **only when the recorded address is the whole one**. A
    query is recorded as `?…` and a fragment as `#…`, and either (or any `…`) means
    the address that was fetched is not the one in the record, so it is **skipped
    with a line** telling the person to install it again from the address. Keeping
    the query somewhere safe was the other answer the ticket named and is refused:
    SIG-1004's rule is that nothing that carries a secret is on disk, and a second
    place for it is the same file by another name.
  - **git**: `parseSource(url + '#' + ref)`, so the address goes through the same
    refusals it did on the way in. A `github:` address is whole and is fetched again;
    a `git+…` address whose query was redacted cannot be, and is skipped like a URL.
    A ref that **is** the installed commit (a full hash was typed) is already
    current and nothing is asked of GitHub or git; a branch or a tag is resolved
    again and moves to the commit it names now.
  - **file**: the recorded absolute path is read again, as a tarball. A path that
    has become a directory is refused rather than linked: an upgrade never changes
    what kind of install a record is.
  - **link**: skipped with a line. A directory used where it is is already its own
    latest.
- **A source installed with `--integrity` is skipped, not re-fetched.** The digest
  names exact bytes, so asking again can only find the same bytes or a refusal, and
  neither is an upgrade. The line says to install it again with the digest of the
  version wanted. (An npm record has an integrity too, but it is the registry's, and
  is not a pin.)
- **"Current" is the version string being the same, asked as early as the source
  allows.** npm compares the resolved version with the record's before downloading;
  everything else compares after the manifest is read, which is the cheapest a URL
  or a file can say. A package with no `version` is named by a hash of its bytes, so
  for it a different version is different bytes. The same version with different
  bytes is the publisher's to avoid, as it is for npm, and is not seen.
- **The lock is taken for the move and the record, and the record is checked to be
  the one the upgrade started from.** The lock is not renewed, so nothing slow runs
  under it: the download, the extraction and the dependency step are all before it,
  exactly as for an install. What changes is the question asked inside it. An install
  asks whether the name is another package's (`assertFree()`); an upgrade asks
  whether `extension.json` is byte-for-byte the record it read (`assertUnchanged()`),
  because the alternative is an `uninstall` that finished while the bytes were
  arriving being undone by an upgrade that writes a fresh record. It is refused, and
  says so. Two upgrades of one mount race the same way and the second one loses.
- **A package that renamed itself is a different extension.** The mount is the
  record's and the new `package.json`'s `name` has to be the record's `name`; one
  that is not is refused with the instruction to remove the old one and install the
  new one, where an install would offer `--force`, which an upgrade has no flag for.
- **An npm upgrade asks the registry the record names.** A package installed with
  `--registry` or `registry` is upgraded from that registry and not from the configuration
  of the environment the upgrade runs in, so a public package of the same name cannot take
  the place of a private one. It was a known limit until SIG-1021 recorded the registry;
  the call is in `upgradeRegistry()` and nowhere else. A record whose registry fails the
  check is refused without the value. `should ask the registry the record names, and not
  the one the environment names now` in `upgrade.test.ts` holds it.
- **The recorded spec is read as `npm:<spec>`.** The prefix is always legal for an npm
  record and keeps a spec such as `~tilde` (installed as `npm:~tilde --name word`) from
  being read as a home directory on the way back in.
- **A record whose files are gone is skipped, named or not.** There is nothing installed
  to be current with; the line says to remove it and install it again.
- **A skip is an answer and a failure is an error.** `upgradeExtension()` returns
  `upgraded`, `current` or `skipped`, and throws a `CLIError` when the new version
  cannot be installed. The command goes through every name it was given even after
  one fails, prints `Could not upgrade <mount>: ...` on stderr for each, and ends with
  one `N of M extensions could not be upgraded` and exit 1: an all-extensions upgrade
  that stops at the first dead registry has upgraded nothing after it. A name that is
  not installed is one of those failures.
- **Not done.** `upgrade` has no `--registry`; a record whose files are gone is skipped
  rather than repaired; and a git record is fetched with `fetchGitHub()` and `fetchGit()` as
  the install does, so it has the limits an install has.

#### `--dry-run` and `--json` (SIG-1057)

- **`--dry-run` compares the version the source names now with the one installed, and
  nothing else.** (Amended by SIG-1068 and SIG-1073 below: a file and a URL are read for theirs and checked
  as an upgrade checks them, and a dry run writes a scratch directory for them.) That is the simpler of the two answers the
  ticket offered; the other was to download the package and compare an integrity digest, which is an install without the last
  step and would put every byte on the wire to say "yes". It is `upgradeExtension(mount,
  { dir, dryRun: true })` and takes the real upgrade's own path as far as the question is the
  same -- the missing-files, link, `--integrity`, query and full-commit answers come first and
  are identical -- and stops where the real one would install. It takes **no lock** (nothing shared is
  written, so there is nothing to protect), writes no record and puts nothing in the store.
  What each record is asked:
  - **npm**: `resolvePackage()`, the packument and no tarball; the version is compared with
    the record's, as the real upgrade compares it before it downloads. The same answer, by
    construction -- which includes the registry: the recorded one through `upgradeRegistry()`
    (SIG-1021), and for a record with none the `.npmrc` files, read as the real upgrade reads
    them, for the registry and for the token it is sent. It asked `registryFor()` without them
    when it was written, before SIG-1019 landed, and so would have asked a record from a
    `.npmrc` registry of npm instead.
  - **github**: `resolveGitHub()`, the first of the two requests `fetchGitHub()` makes (the
    commit the ref names) and not the tarball.
  - **git**: `resolveGit()`, which is `fetchGit()` up to its `rev-parse`: the scratch repository
    is made and the commit is fetched with `--depth 1`, and no archive is written. `git
    ls-remote` would be lighter and was refused, because it matches a name by its tail while
    a fetch resolves one in a fixed order, and a dry run that says "would upgrade" and then
    does something else is worse than a slow one. So this is **not** free of network: it is one
    shallow fetch into a `.partial-` directory under the extensions directory, removed in a
    `finally`, which is the one thing a git dry run writes and leaves nothing of.
  - **file** and **url** (SIG-1068): **read**, and not skipped. Neither names its version
    without its package -- it is in the `package.json` inside the archive -- so the file is read
    where it is and the URL's archive is downloaded into memory, and `archiveVersion()` asks
    the archive what an upgrade asks it (SIG-1073, which amended SIG-1068 here): `readTar()`,
    `extractTo()` into a scratch directory, and then `inspectUnpacked()` -- the manifest, the
    kind, the name and the mount, the version, and whether the name is still the record's -- which
    **is** the function `fromTarball()` calls, in the same order. So an archive an upgrade would
    refuse, for what is in it or for being a different package, is a **failure** here in the same
    words (`status: "failed"`, the dry run's own exit code 1), and a package that has renamed itself
    or no longer mounts is no longer `current`. A version-less package is the same `sha256-...`
    name for the same reason. The scratch directory is kept and the manifest is **not** read from
    the tar entries: `kindOf()` asks `inspectExtension()`, which asks the file system whether the
    module or the `bin` is there, so there is no reading of the kind that is not an unpack, and a
    second reading of it over the entries would be the second definition this file refuses. No new
    status: `failed` is what the command already says of a throw, so a `would-fail` would have
    been a second word for it, and `--json`'s set is unchanged. What is **not** asked is the
    dependencies, which an install fetches and a dry run never does, and for an npm, GitHub or git
    record the package itself: they are compared by version, so they can still say `would-upgrade`
    of one the real upgrade refuses.
  - **A store that cannot be written is a report, from `makeScratch()`.** The one function that
    makes a scratch directory -- an install, an upgrade, a dry run and `fetchedGit()` -- turns what
    `mkdir` and `mkdtemp` throw into a `CLIError` naming the extensions directory and the code
    (`EACCES`), and saying to make it writable. It was Node's `EACCES: permission denied, mkdtemp
    '<dir>/.partial-...'`, which names a directory nobody asked for and says nothing of what to do. An npm or GitHub dry run still needs no writable directory. Tested for a
    file dry run and a git one with a directory made `0o555` (skipped on Windows, which has no such
    bit, and as root, which ignores it), and portably for an install by a directory whose parent is a
    file.
  - **The advice follows the errno (SIG-1080).** "Make it writable" was said whatever `mkdir` threw,
    and it cannot help when a file sits where the directory or one of its parents should be.
    `scratchAdvice()` is a pure `switch` on the code: `EACCES` and `EPERM` say to make it writable,
    `EEXIST` and `ENOTDIR` that a file is in the way, `EROFS` that the file system is read-only, and
    anything else -- a full disk, an unexpected code -- the one thing true of all of them. Pure so
    every code is asked on every platform: a real directory gives `EEXIST` everywhere (the
    directory is a file), `EACCES` only off Windows and not as root, and `EROFS`, `EPERM` and
    `ENOTDIR` (which Windows reports differently for a parent that is a file) not at all.
    `scratch-advice.test.ts` holds both halves.
  - **Git for Windows' spelling is proved by making git print it (SIG-1080).** The forward-slash
    rule in `withoutScratch()` was only ever tested with a spelling written by hand, and the ssh
    tests that make real git print a path are POSIX scripts, skipped on win32. `git.test.ts`
    ("what git itself prints of the scratch repository") sets `GIT_SSH_COMMAND` to
    `echo "at=$(git rev-parse --show-toplevel)" >&2; exit 255 #`, a shell command to git on every
    platform, so git itself says where it was run, and asserts the message holds `at=the repository`
    -- a marker git's own "and the repository exists" cannot supply, so the test cannot pass for a
    git that printed nothing -- and not `.partial`. `withoutScratch()` also asks `realpathSync.native`,
    which expands the 8.3 short name a Windows temp directory is reached by (`RUNNER~1`) that
    `realpathSync` leaves, and git prints the long one. It runs on the Windows jobs. The
    `--dry-run` `desc` on `upgrade` is one short clause, the detail being the README's and
    `docs/installing-extensions.md`'s, and `command.test.ts` holds it to one help line at 80 columns.
  - **No error names `.partial-`.** `extractTo()` takes its `into` out of the fs message it quotes
    (`the package`, as `inArchive()` does for the reads that follow), and `fetchedGit()` takes its
    scratch directory and its repository out of what git printed or Node threw (`the repository`),
    since a transport or a hook can say where it ran. Both through `withoutScratch()`, with the
    real path, the made one and the forward-slashed spelling git for Windows prints, and
    `hideScratch()` rewrites any `Error`'s message and not only a `CLIError`'s, since the raw
    ones from `statSync(tar)` and `mkdirSync(repo)` quote the path. A `rename` that cannot move the
    finished package into its mount is a `CLIError` naming the mount, where an unwritable mount used
    to fail as Node's own `EACCES ... rename '.partial-...'`. `git.test.ts` holds the git half with
    an `ssh` that prints its working directory.
  - **A scratch directory that will not go never fails the operation, and is left for the sweep**
    (SIG-1124). `removeScratch()` in `remove-scratch.ts` is the one removal of a `makeScratch()` directory,
    for `fetchedGit()`, `fromTarball()` and `archiveVersion()`, each of which removed it in a
    `finally` and so lost whatever its `try` was throwing to the removal's own error. On Windows
    CI that was `EBUSY: resource busy or locked, rmdir '...\.partial-...\repo'` where an oversized
    repository's refusal belonged, after `rmSync`'s five retries -- the child is gone by the time
    node's callback fires, so the handle is the system's to release late (a scanner), and a longer
    retry would only have made it rarer. **A removal that fails is swallowed, whether or not an
    error is in flight**: the directory is a `.partial-*` one, which `sweepPartials()` already
    removes once it is an hour old at the start of any install that unpacks something, so there is
    no second sweep and no longer retry (`fromTarball()`'s removal gained the five retries; it had
    none). **This reverses the ticket's own rule** that a removal
    failure on success is still reported (without the path). The first version did that and the
    review's evidence went against it: a successful git install would then fail with a tidier
    `EBUSY` over a directory that is reclaimed anyway, which moves the Windows flake from the
    refusal to the success, and fails a working install over a temporary. Nothing in the installer
    has a debug logger in scope, so nothing is logged, and none was added. The sibling shapes were
    checked: `sweepMount()`, `sweepPartials()` and the uninstall's removal of its mount already
    catch and say nothing, and the removal of a version directory after a record that could not be
    written was the same defect inside a `catch` -- it is now a swallowed removal, swept by the next
    install under the name, as the comment above it already said. One more has the shape and was
    left for SIG-1125, which settled it below: `withDependenciesOnly()` in `dependencies.ts`. `scratch-removal.test.ts` replaces `node:fs`'s `rmSync` with one that
    refuses `.partial-*`, since nothing else makes a removal fail the same way on every platform;
    it holds the git, tarball, dry-run and record cases for the error kept and, all but the record,
    for the success kept, and a control that a fetch with nothing refusing asks for the removal
    -- and, off Windows only, that it leaves nothing, since on Windows the directory can still
    answer `EBUSY` after every retry, which is the leftover this rule excuses. That control is why
    `git.test.ts`'s `left()` leaves `.partial-*` out: Windows would fail its
    "nothing left" assertions on the very leftover this rule excuses. The record case is skipped
    on Windows, its forced failure being a rename onto a directory. It was first written without Windows, and SIG-1131's `real-busy.test.ts` has since run the
    same rule against a real refusal, which answered differently from the mock: see "A real refusal" below.
  - **The same defect in four other `finally` blocks, and what a failure means at each one
    (SIG-1125).** The rule is SIG-1124's -- a cleanup that fails never replaces the error in flight --
    and what it means with **no** error is decided by what the leftover costs, which differs:
    - `withDependenciesOnly()` (`dependencies.ts`) **fails the install**. Its `finally` put
      `package.json` back and took away the `bunfig.toml` the second run was given, and the staging
      directory is what `moveInto()` then makes the extension: a manifest left with no `scripts` is
      a different package from the one published, and a `bunfig.toml` with `ignoreScripts = false`
      in it turns scripts on for every later install in that directory. Nothing sweeps either, so
      `removeScratch()`'s rule does not fit. With an error in flight the directory is discarded whole
      by `install()`'s own `finally`, so the put-back is still attempted and its failure is dropped:
      the manager's error is what the user is told. Every step is tried whatever the one before it
      did (a manifest that would not go back does not leave the `bunfig.toml`), the first failure
      is the one reported, and the removal gained `removeScratch()`'s five retries. The
      message names the code and no path (`could not be put back as it was shipped ... (EBUSY), so
      nothing was installed`), and the write of the manifest has no retry, because `writeFileSync()`
      has none to give and a retry loop around it would be a mechanism of its own.
    - `runtimes.ts` (`@ttylabs/cli`), the `<version>.partial-*` download directory, **never fails
      and is left for `sweep()`**, which removes it once it is an hour old at the top of the next
      download into that cache: the same rule as a `.partial-*` of `makeScratch()`, for the same
      reason. A runtime that was verified and cached is not thrown away over its scratch directory.
    - `compile.ts` (`@ttylabs/cli`), `scratch()` and `compileWithNode()`'s `sigil-sea-*`
      directory, **never fail and have no sweep**: they are under the operating system's temporary
      directory (`sigil-compile-*` and `sigil-sea-*`), which is its to reclaim and not ours to
      guarantee, and the result is a binary that works. What is left is whatever the compile put
      there, which is the SEA config and a build's working files, and it stays until the operating
      system clears its temporary directory. Inventing a sweep for a directory
      the toolchain does not own was refused.
    - **One definition.** `removeScratch()` is the body all of them need -- `rmSync()` with the
      retries, swallowed -- so it is not copied into `packages/cli`: it moved out of `store.ts`
      into `remove-scratch.ts`, which imports `node:fs` and nothing else, and is exported from
      `@ttylabs/sigil/extensions/install` beside `digestOf()` and `timedFetch()`, which
      `runtimes.ts` already imports from there for the same reason (the one definition of the
      download). A file of its own rather than a re-export of `store.ts`, because the entry that
      mounts extensions pays for every module its static graph reaches and `store.ts` is
      seventeen kilobytes of the installer. A directory with no sweep that the toolchain **does**
      own and that matters should not use it unless something else makes what is left harmless:
      there is one, the cache entry below.
    - **A cached runtime that failed its check and could not be removed is unused, and the install
      carries on (SIG-1129).** `distrust()` in `runtimes.ts` removed the whole entry with a bare
      `rmSync`, and it has three callers: `resolve()`, `bunTargetRuntime()`, and the rename
      `catch` in `download()`. On Windows the removal is refused for an entry another build is
      running, so the `catch` -- which exists _because_ the rename was refused for that very reason --
      threw `EBUSY ... rmdir '<path>'` over the rename's error it was about to rethrow, and the two
      other callers failed a build with a raw fs error where the answer was to fetch again.
      **It answers "not usable" whether or not the removal worked, and never throws**: it
      returns `{ why, left }`, through `removeScratch()` (the one definition, retries included),
      and `left` is that function's own answer: whether the removal threw (SIG-1195). It was
      `existsSync()` of the entry afterwards, which is also true of an entry another build put
      back between the two. There is no sweep for it, which is what the entry above says rules
      `removeScratch()` out, and what makes it safe here is that **nothing can use what is left**:
      every use of a cached runtime -- the three callers, and `local()` only offers a version -- asks
      `distrust()` first and is told the same again, so a leftover fails the same check on every
      run until something replaces it. What replaces it is the next download, which renames the
      record in first and the executable second. If the executable rename is refused (the entry is
      still held open), the `catch` checks the leftover **against the new record**, so it is used
      only if it is the verified bytes, which is the one case where using it is right; otherwise
      the rename's own error is what the build ends with. A leftover cannot be used unverified, so
      the alternative -- failing with a `CLIError` naming the runtime and version -- was not needed.
      The note `sigil package` prints says so rather than claiming a removal that did not
      happen: `... has no verification record and could not be removed, so it was not used.`
      (`fetchNote()`'s `left`). `runtimes-integrity.test.ts` refuses the removal of the entry
      directory for each caller and asserts the error kept (the refusal, or the rename's `EPERM`,
      never `EBUSY`), that the leftover was not returned (twice running for the refusal, which is
      the case where a leftover is looked at again), and the success. With the bare `rmSync` put
      back all four fail.
    - **What a refused removal costs on Windows, measured per call site, and the one place the retries
      are cut (SIG-1161).** `removeScratch()` retries a refusal five times, and what that is depends on
      the node and on what refuses it. Measured on `windows-latest` with a real holder and nothing
      mocked (PR #1172, a probe since removed; node 22.23.5, 24.23.0 and 26.15.0). `rmSync()` straight
      over a directory a process has as its working directory, `maxRetries` 0 / 1 / 5 with a
      100 ms delay: node 22 refuses with `EBUSY` at **0 ms in all three** -- its `rmdir` is not
      retried -- while node 24 and 26 take **about 105 ms, 305 ms and 2,110 ms**. A refusal that is
      retried is therefore about **2.1 s** on 24 and later (the ticket's 1.5 s was an estimate),
      and nothing on 22. Per site: `compile.ts`'s `sigil-compile-*` directory 2.11 to 2.13 s on 24 and
      26, 0 ms on 22; `fromTarball()`'s staging directory 2.12 s on both and 0 ms on 22;
      `distrust()`'s entry, held by **a running executable** (a copy of `node.exe` that is running, which
      is what another build using that runtime is), **2.12 to 2.15 s on 24 and 26 and 6.07 s on 22** --
      the removal of a file in use is `EPERM`, which node 22 does retry, with a longer back-off than
      24's. `fetchedGit()`'s and the runtime download's `.partial-*` directory were not given a real
      holder (SIG-1163 is doing the git one) and are the same `rmSync()` over a directory, so they cost
      what the first two do. **Retries earn their cost for a holder that lets go.** A directory held
      for 250 ms is removed after about 0.3 to 0.6 s with the retries (302 to 607 ms over two runs) and not removed without them, and one
      held for 1,000 ms after 1.51 to 1.54 s, on 24 and 26. On node 22 neither is removed whatever the
      retries are. So a scanner, or a handle that outlives its child, is the case they serve, and
      there is no way to tell from the error whether it is the case in hand: `EPERM` reads the same
      for a scanner and for a program that will run for an hour.
      **Where they are cut: the second removal of the same entry in one build.** The Windows flow asks
      twice -- `resolve()` or `bunTargetRuntime()` at the check, and `download()`'s rename `catch`
      after the rename over the leftover executable is refused -- and measured end to end it was
      **13.4 s on node 22 and 5.4 to 5.6 s on 24 and 26** before this, of which the two removals were 12.2 s
      and 4.2 s. When this build was **just refused** the entry (`left` of `true` from the first),
      what refused it is the same thing the rename was refused by, so `download()` is told
      (`held`) and the `catch` asks `distrustOnce()` with `retry` false, which is
      `removeScratch(entry, { retry: false })`: the removal is **still tried, once** -- the holder may
      have gone in the seconds a download takes, which is why it is not skipped. After: **7.4 s on
      22 (the first removal's 6.1 s and about 1.3 s of the renames' own retries) and 3.5 s on 24 and
      26**, the second removal costing about 0.1 s where it cost 2.1 s. An entry this build has not been
      refused (the first removal worked, or there was none, and the rename was refused anyway) keeps the
      five retries, since nothing is known about what holds it. **What is not cut, and why.** The
      first removal of an entry keeps its retries for the reason above, though it is the larger half on node
      22: cutting it would put a one-shot removal in front of a scanner and leave an entry that
      the download then has to rename over. `compile.ts`, the staging directories and the runtime's
      `.partial-*` keep theirs too: each is paid only when the removal is refused, a leftover there is
      reclaimed by something else, and the 250 ms and 1 s holds above are what the retries are
      rescuing. The cost is **accepted** at those sites, and recorded here as 2.1 s on node 24 and later
      and nothing on 22, once per refusal. The `renameWithRetrySync()` calls in `download()` retry too and
      are about 1.3 s of the totals above; they are not `removeScratch()`'s and were left alone.
      `removeScratch()`'s `retry` is `remove-scratch-retry.test.ts` (asks `maxRetries` 5, 0, and swallows
      both ways) and `runtimes-integrity.test.ts` holds the flow: the entry's removals are
      `[5, 0]` for a refused entry that the rename then refuses, and `[5]` when the entry was not refused
      first. Sabotaged by ignoring `retry` in `removeScratch()` and by passing `true` where the `catch`
      passes `!held`: each fails its own test and nothing else. Not run against a real refusal in a
      test that stays: the numbers above are from a probe, and a test that held a real executable and
      asserted a time would be a timing test on a runner that stalls (see "A Windows runner stalls once" in
      `packages/sigil/src/testing/AGENTS.md`). SIG-1131's tests hold a scratch directory and a file, and not
      a cached runtime's entry, so that real answer (`EBUSY` on node 22, `EPERM` on 24 and 26 for a
      directory; `EPERM` on all three for a running executable) is the same removal's and is not this site's
      own.
    - Tests: `dependencies-restore.test.ts` replaces `node:fs`'s `writeFileSync` and `rmSync` for
      the manifest and the `bunfig.toml`; `runtimes-integrity.test.ts` and
      `compile-cleanup.test.ts` in `packages/cli` replace `rmSync` for the scratch directories, and
      the mock reaches `removeScratch()` through the built package (it is inlined). Each site has an
      error-kept case, a success case and a control that nothing refusing leaves nothing; with the
      plain `finally` put back each site's error-kept and success cases fail. The mock is the only
      thing those files hold: what Windows really answers is the next bullet.
    - **A real refusal, from something really held, on Windows (SIG-1131).** Every test above
      replaces `rmSync` or `writeFileSync` with a function that throws, which
      proves each decision on every platform and nothing about what Windows says. A removal
      throws `refusedRemoval()` (`packages/sigil/test/refused-removal.ts`, SIG-1160), the error
      this node gives for a directory that will not go: `EBUSY` from `rmdir` before node 24 and
      `EPERM` from `rm` from 24 on, the measurement below. A file was not measured. It is inferred
      to be the same code and errno, `unlink` before 24 -- what node 22's `rmSync` calls for a
      file -- and `rm` from then, which is the `bunfig.toml` removal in
      `dependencies-restore.test.ts` and is mock-only. The write stays
      `EBUSY` from `open`, which all three nodes answered. The cli tests import it by relative
      path and `packages/cli/turbo.json` names the file, as it does `executable.ts`. `real-busy.test.ts`
      here and `compile-real-busy.test.ts` in `packages/cli` hold a thing for real and mock nothing
      (`it.runIf`/`describe.runIf` `win32`; only the three Windows jobs run them, and they were run
      there on node 22, 24 and 26, which is the whole of their evidence). **What holds what.** A
      removal of a directory is refused by a process that has it as its working directory
      (`HOLD` in `test/executable.ts`, `node -e` with nothing to do, detached). A write to a file is
      refused by a handle opened with **no sharing**, which PowerShell can ask for
      (`[IO.FileShare]::None`) and node cannot: `openSync()` holds nothing, because node opens every file with
      `FILE_SHARE_DELETE`, which is why the ticket's own suggestion was not used. **What each
      answered**, measured on `windows-latest`: the removal is `EBUSY` from `rmdir` (errno -4082) on
      node 22 and **`EPERM` from `rm` (errno 1, `EPERM, Permission denied: '<path>'`) on node 24 and 26**,
      where `rmSync` moved into C++ -- a message that names neither the call nor a busy resource.
      `removeScratch()` reads neither the `code` nor the words: it swallows whatever was thrown and
      returns only whether it threw, which is what `distrust()` reads (SIG-1195). The put-back
      message in `withDependenciesOnly()` carries the `code` of whichever step failed first. A
      write's is `EBUSY` from `open` (errno -4082) on all three. The `bunfig.toml` removal's is
      `EBUSY` before node 24 and `EPERM` from 24 on, so that message reads `(EPERM)` on node 24 and
      later, and that removal of a file is mock-only. The premise tests assert the measured
      answers, so a node that changes them fails there and says so rather than in a decision.
      **What each site showed.** `fromTarball()`: a manager that outlives its install in the scratch
      directory, failing the install (exit 1), leaves the manager's error, one `.partial-*` in the
      extensions directory and no mount, and the real removal of that leftover is refused as above.
      `withDependenciesOnly()`: with `package.json` held, a successful second install fails with
      `... could not be put back as it was shipped ... (EBUSY), so nothing was installed` and the
      error's `cause` is the real `EBUSY` from `open`; a failing one reports the manager's error and
      nothing of the put-back. `compile.ts` (`compileWithBun()`, the `sigil-compile-*` directory): a
      `bun` that fails keeps its own error and leaves the directory, one that succeeds returns the
      binary (1000 bytes) and leaves it, and the real removal of the directory is refused.
      **What a test cannot reach.** The success path of `fromTarball()` with the removal refused:
      `moveInto()` renames the scratch directory itself, which a held working directory refuses
      too, so an install that works leaves nothing to remove and one that cannot move fails with the
      mount's `CLIError`. The decision is reachable only where nothing is moved -- an upgrade that
      finds nothing newer, and a dry run -- and neither runs a package manager to start a holder, so
      those two stay mock-only (`scratch-removal.test.ts`). `fetchedGit()` is the exception, and it
      was first left out: see "A `git` that leaves a process behind" below. **How a holder is
      kept honest.** A process has its working directory only once it has started, and Windows opens
      that handle after `spawn()` returns, so the first run saw the removal succeed on node 26: every
      holder writes `HOLD_READY` and its starter waits for it. PowerShell started detached with no
      output of its own wrote nothing on any of the three jobs, with `-Command` and `-File` both, and
      started not detached with its output in a file it worked on all three (the cause is recorded
      below, SIG-1162: it was `detached`, and the output file was never the difference); it
      is started by a small node program of its own so that `taskkill /T` ends the pair, which
      `releaseHolders()` does before the directory is removed.

      **A PowerShell started detached ends with status 0 before it runs a line, whatever its
      streams are (SIG-1162).** `detached: true` is `DETACHED_PROCESS` on Windows, a process with no
      console, and Windows PowerShell 5.1 (`5.1.26100.34029`) and PowerShell 7 both exit `0` 59 to
      151 ms after they start and run **nothing**: not the script, not a `-Command` that writes a
      file, not `-Command 'exit 7'` (which exits `0`, so the command was never evaluated), and not
      `-?`, which prints nothing. Nothing reaches an error stream, so a holder written that way
      holds nothing and says nothing, which is what the ticket saw. Measured on `windows-latest`
      (`windows-2025-vs2026`) with temporary probes on PR #1169. The first run was cancelled by the next push on two of its three
      jobs, so the rows down to `windowsHide` off (detached or not, the four `stdio` shapes, the
      controls) were measured on node 22, 24 and 26 and agree, and `-WindowStyle`, `-Command`, `pwsh.exe`, the cmdlet, the minimal
      environment and the child of a detached node on node 26 only; nothing measured disagrees:

      | how PowerShell was started (`powershell.exe -NoProfile -NonInteractive -File`)                  | answer                                     |
      | ----------------------------------------------------------------------------------------------- | ------------------------------------------ |
      | not detached, `stdio: 'ignore'`, `'file'` or `'pipe'`                                           | script ran, mark written in 130 to 310 ms  |
      | **detached**, `stdio: 'ignore'`, a file, a pipe or inherited                                    | exit 0 in 59 to 139 ms, mark never written |
      | detached, `windowsHide` off, `-WindowStyle Hidden`, `-Command`, a cmdlet, a minimal environment | the same                                   |
      | detached, `pwsh.exe` (PowerShell 7)                                                             | the same, exit 0 in 112 ms                 |
      | **not detached, but a child of a detached node with no streams**                                | script ran                                 |
      | the controls, detached: `node -e` and `cmd /c`                                                  | ran                                        |

      Which flag it is was isolated by calling `CreateProcess` from a PowerShell (itself attached) with
      each creation flag, once with its standard handles opened on `nul` and inherited and once with none: `0`,
      `CREATE_NO_WINDOW`, `CREATE_NEW_PROCESS_GROUP`, `CREATE_NEW_CONSOLE` and
      `CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP` all ran the script and were still running when
      the probe ended them at 4 s; `DETACHED_PROCESS` and `DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP`
      each exited `0` in 104 to 151 ms with no mark, with handles to `nul` and with none. So it is the
      missing console and nothing else, and that is what `stdio` could never change. **Why**
      PowerShell ends quietly rather than failing is PowerShell's and was not measured: no exit code
      other than `0`, no output and no event-log probe says. Runs: 49724535296 (jobs 153175880285,
      153175880177, 153175880327: the table above), 49728765401 (job 153191014886: `exit 7` and
      `-?`) and 49734565412 (jobs 153208885883, 153208885824: the flags).

      **What follows, and what does not.** The locker is the answer and was already the right shape:
      a detached node that starts PowerShell **not** detached with `windowsHide`, which is
      `CREATE_NO_WINDOW` and so a hidden console of its own. `PS_FLAGS` in `locker.ts` says so where
      the arguments are, and the file the locker gives PowerShell for its output is for reading what it
      printed, and not what makes it run (it was thought to be). The workaround is kept because it
      **is** the thing a holder needs: `detached` is the only way node has to ask for a process that
      outlives its parent without being its child, and for PowerShell it does not work.
      `should end a PowerShell started detached before it runs a line, and run one that is not` in
      `real-busy.test.ts` asserts the table's two halves on every Windows job, so a PowerShell or an
      image that changes the answer is a failure that says which half moved, and not a holder that
      holds nothing in silence. It **does not explain the stalls** below: a PowerShell that stalls is a
      running one that says nothing for 15 s, seen once in twelve jobs, with a console; the cause of that is
      still not known and this finding is not it.

      **A PowerShell that reports nothing is named and ended (SIG-1131).** On PR #1086's
      first attempt (run 49206822455, node 22) the premise "should refuse the write to a file opened
      with no sharing" waited its 60 s and read an empty `locked` file and an empty log: no `locked`,
      no `failed:`, no exit, no spawn `error`, on a runner that ran 217 other tests at their usual
      speed that minute, while the other eleven of the branch's twelve Windows jobs took the lock in
      0.5 to 1.8 s and two later tests in that same file did in about 1 s. Nothing in it said which
      of the three programs had not done its part, so `locker.ts` (one definition of the locker, the
      PowerShell script and the wrapper's marks, for both users) records each step in a file as it is
      reached: `started` (the locker's pid, its first act), `spawned` (each PowerShell's pid),
      `began` (a PowerShell's pid, from the script's **first statement**, written with .NET rather
      than a cmdlet so that it is not a module load that is waited for) and `said` (`locked`, or
      why not), and `ended` (a PowerShell the locker ended, once it was seen to be gone). A wait that ends prints them -- `the lock was not taken: nothing was said (steps:
      started 4120; spawned 4188, 5012; began never; said never; ended 4188; the last one reached: spawned)` --
      from the wrapper's message and from the premise test's assertion, so the next hang names its
      step. **The retry:** a PowerShell that has said nothing for `PS_WAIT` (15 s: eight times the
      slowest of the twelve measured starts, 1.8 s) is ended by its pid (`taskkill /T /F /PID`),
      waited for (up to five seconds, after which the second is started anyway), and started once more
      -- one retry, not a loop, `ATTEMPTS` in `locker.ts`, and the `taskkill` has a timeout of its own so
      that the locker is never the thing that hangs. A PowerShell that was **not** seen to go goes into
      `HOLD_PIDS`, so that `releaseHolders()` still ends it; one that was is left out, since its pid
      may be somebody else's by the time that runs. After the second the locker writes `failed: PowerShell said nothing for 15000 ms,
      2 times`. The waits above it are `lockWait()` of it, two attempts and 15 s over (45 s for `PS_WAIT`,
      half of `CASE_TIMEOUT`, 90 s: SIG-1216): two attempts and the ends between them fit in it, so the locker's own answer and the
      step report arrive before vitest's bare timeout does. **The retry is proved on every Windows
      job, not once:** "should end a PowerShell that reported nothing and take the lock with a
      second" sets `HOLD_STALL=1`, which makes the first PowerShell sleep before its script's first
      line (a hung one, as far as anything outside can tell), with a `wait` of 8 s, and asserts two
      were spawned, only the second `began`, the locker saw the first go and the write is refused. The
      locker's logic was also run on macOS against a stand-in that stalls, to see it end the first and
      give up after the second. **The cause of the stall is not known** and nothing here claims one (a detached PowerShell, SIG-1162
      above, ends rather than stalls and is not it): the first time a CI log carries `spawned` with no
      `began` it is PowerShell not reaching its script, and `began` with no `said` is the open
      itself. A holder of a
      directory that never writes `HOLD_READY` is named the same way: the wrapper and the compile
      preload stop with `the holder never started` and exit 5 rather than go on with nothing held,
      which would have failed later on an assertion about a leftover that was never there.
      **What stays mock-only:** a removal
      that is refused after a success of `fromTarball()`, for the two reasons above, and every
      platform that is not Windows.

      **A `git` that leaves a process behind, and what `fetchedGit()` does about it (SIG-1163).**
      `fetchedGit()` was the one site SIG-1131 did not give a real holder, on the reading that it is
      `removeScratch()` behind a `git` child and the shared removal's test covers it. It does not: the
      decision at this site is the `finally` that calls `removeScratch()` and what the error path
      throws around it, and a bare `rmSync()` put there passes every test of `removeScratch()`.
      `real-busy.test.ts` has two Windows cases (`describe.runIf(win32)`). The stand-in `git` is a
      copy of `node` named `git.exe` that a `--require` preload in `NODE_OPTIONS` turns into the
      stand-in when it was started with a word where a script would be, as `stubManager()`'s native
      manager is; a `git.cmd` is refused by node without a shell (`notAProgram()`), and `fetchedGit()`
      starts none. Its `init` starts the holder (`HOLD`, with the repository as its working directory)
      and waits for `HOLD_READY`, so the handle is the child's before git returns. One case makes
      `fetch` fail, and asserts that `fetchGit()` throws `git fetch failed ... the remote hung up`
      with nothing of the removal in it (`REMOVAL_LEAK` and the codes), that one `.partial-*` is left
      and nothing else, and that the removal of it is really refused. The other is a `resolveGit()`
      whose fetch worked: **this site can reach the success path with a real refusal, which
      `fromTarball()` cannot**, because no archive is moved, so the commit is answered and the
      directory is left for the sweep. What the real refusal answered, in the log of PR #1170's first
      run: `EBUSY` from `rmdir` on the `repo` directory (errno -4082) on node 22, and `EPERM` from
      `rm` (errno 1, `Permission denied`) on the scratch directory on node 24 and 26, which is
      the answer the section above records for the other sites. `fetch` starts with `-c`, which node
      reads as its own `--check`, so the preload looks for the word `fetch`, `init`, `rev-parse` or
      `config` among the arguments and not at a position; the stand-in was run on macOS, where only
      the assertions that need a held directory fail. With `removeScratch()` replaced by a bare
      `rmSync()` in `fetchedGit()`'s `finally` (the sabotage, run 49727535988, all three Windows jobs), both cases fail for the right reason: the
      first is handed the removal's error where it expects the `CLIError`, and the second
      rejects with it where it expects the commit (`EPERM, Permission denied` on node 24 and 26,
      `EBUSY ... rm` on node 22). The three mock cases of `scratch-removal.test.ts`
      that keep the error or the success fail with it too, which is what `removeScratch()` being
      one definition predicts and not a second proof. Measured per case in those two runs: as written, 0.8 to 0.9 s on node 22
      and 5.1 to 5.5 s on node 24 and 26; with the bare call, 1.0 s on node 22 and 3.0 to 3.1 s on
      node 24 and 26. The case as written pays two refused removals with their retries (the
      fetch's and the test's own `refusedRemoval()`), which is a guess at why node 24 and 26 take
      longer, and not measured. All are far inside `CASE_TIMEOUT`.

      **A PowerShell that says nothing is ended and started again by one helper, for the locker
      and the process listing alike (SIG-1213).** The locker's retry (above) and the listing's
      deadline (SIG-1126, SIG-1127) were two answers to one silence, and only the locker was started
      again: its PowerShell wrote nothing for 60 s on PR #1086's node 22 job (run 49206822455),
      while the listing's read printed nothing for 40 s twice on 13 December (PR #1085, run
      49147245628, node 22, and main, run 49150401552, node 24). The ticket put the listing's on
      #1086's job too; that job's log holds no listing timeout, and both of the 40 s ones were on
      runners that were slow besides (`git.test.ts` 72.8 s against 15.5 s and 11.8 s on the other
      two Windows jobs of its run, and 51.8 s against 33.8 s), so whether the listing's silence was
      PowerShell's or the machine's is not shown.
      `retryStalled()` (`test/extensions/install/retry-stalled.cjs`, typed by a sibling
      `.d.cts`) is the one definition: an attempt that has said nothing for `stall` ms is ended
      with its tree (`taskkill /T /F` on Windows, then a kill) and the next is started, up to
      `attempts`, and what it answers is how many were started and which ended, so a failure says
      whether a stall happened. It is a plain CommonJS file and not a TypeScript module because the
      locker is a program of its own, started by node with no transform, and `require()`s the very
      file the tests import (`HOLD_RETRY`); a copy in its source text would be the two definitions
      this replaces. What counts as saying something is the caller's `heard()` -- a pipe's first
      byte for the listing, a file for the locker -- and the locker's marks (`spawned`, `began`,
      `said`, `ended`) are made from the helper's `onStep` events, so none was lost.
      An attempt that **ends** on its own with nothing is not a stall and is not started again, and
      a window is for saying something, not for finishing: one that has begun to answer is never
      ended. `worstCase(stall, attempts)` is `attempts x (stall + END_WAIT)`, and `lockWait()` and the
      listing's deadline are both built from it.

      **The listing's numbers.** `LISTING_STALL` is 10 s and `LISTING_ATTEMPTS` 2, so
      `LISTING_DEADLINE` is 2 x (10 + 5) = 30 s (it was 20 s and 50 s in SIG-1213, while the listing was
      PowerShell's; SIG-1166 below). It is not 15 s as the locker's `PS_WAIT` is: that was set from
      twelve measured starts of 0.5 to 1.8 s, while a PowerShell **listing's** cold first read had
      been measured at 17.2 s on a slow machine (SIG-1127), and a Bun listing's slowest sample is
      0.34 s, 30 times under the window it has. A retry of a slow read waits on the same machine, so
      what the second attempt is worth to the listing is **not known**; it is known only for the
      locker, whose retry took the lock in the job where the first had said nothing.
      `TEST_TIMEOUT` went from 120 s to 130 s with the deadline (40 s to 50 s in SIG-1213), as it went
      from 90 s to 120 s in SIG-1127, and **stayed 130 s** when the deadline came down, so that the
      steps' sum (10 + 5 + 30 + 30 + 10 = 85 s) has 30 s under `BUDGET` where it had 10 s: the
      timeout bounds a failing test, costs a passing one nothing, and its lowering was not what
      SIG-1166 asked; `should leave the install its time...` holds each figure. The attempt count is printed when a read took more than one
      and is in the failure of one that did not answer. **Proved:** the helper has stand-ins that
      stall on the first attempt and answer on the second (`retry-stalled.test.ts`, on every
      platform, a real `taskkill` on Windows), the locker has the same over a shell script
      (`locker.test.ts`, POSIX only, since node cannot spawn a `.cmd` without a shell), and on
      Windows the real listing is made to stall by `LISTING_STALL`, the listing's own `HOLD_STALL`:
      the first listing sleeps before it reads, the second reads, and `readTable()` says it took
      two (for Bun's and for PowerShell's, SIG-1166).

      **The listing is read with Bun on Windows, and the slow first reads were not node 22's
      (SIG-1166).** SIG-1127's seven cold first reads had two that took 17.2 s and more than 20 s,
      both on node 22, and nobody knew what the machine was doing. Measured on `windows-latest`
      through this PR's own CI (runs 49729527475, 49735076543, 49739478965 and 49743467690, image
      20261207.335.1 but for one node 26 job on 20261213.340.1, the Storage Service already
      stopped by `test.yml` as SIG-1219 says, so the burst that entry describes was not there to
      be measured), three ways:

      1. **The first read with nothing before it, nine times.** Three jobs read it as the real-bun test
         does (a copy of bun and a listening server before it) and six as the first or second program a
         temporary sampler started at the beginning of the job (the first test file's setup), in
         the two orders there are of PowerShell and Bun first. PowerShell's cold
         `Get-CimInstance` took **3.9 s (node 24), 3.9 s (22), 4.2 s (26); 4.3 s (24), 4.1 s (22),
         10.2 s (26); 3.3 s (24), 4.3 s (22), 7.2 s (26)**: 3.3 to 10.2 s, the same on node 22 as on 24
         and slower on 26 twice, with the second read of a job taking 0.65 to 1.1 s and every later
         one 0.40 to 1.26 s (336 samples, once in 15 s for 14 minutes, six jobs). It is a cold start,
         which a PowerShell started first pays whatever else the job is starting, and not a property
         of node 22.
      2. **A cheaper listing, as the first program and as the third.** `tasklist` has no parent
         (0.19 to 0.37 s) and `wmic` is not on the image (`ENOENT`), so the one that is cheaper
         and has the parent is Bun's own FFI: `CreateToolhelp32Snapshot` for the pids, parents and
         names, and a limited handle for each path and creation time, which is every column
         `Get-CimInstance` gave and no WMI. It took **0.20 to 0.30 s as the first or the third program
         of a job, 32, 36 and 53 ms as the real-bun test's first read, and 0.12 to 0.34 s in every
         one of 336 samples**, in the same jobs as the PowerShell samples above (0.40 to 1.26 s), and
         a start of an empty `node` took about the same as it. The program is
         `test/fixtures/process-table.mjs`, and `systemListing()` uses it where a `bun` is on
         `PATH` and PowerShell where there is none, which is a developer's machine and never CI,
         where a missing bun fails the real-bun test.
      3. **The four slow reads, one by one, from the logs the earlier runs left.** Each was
         **9.5 to 12.9 minutes after its job's log began**, and each job had files that were slow in
         the same minutes, which the other two Windows jobs of its run did not: run 49103947300 (node
         22, 17.2 s, read at 9.6 minutes) had `completion-install.test.ts` take 27.8 s against 0.9 s and
         0.8 s and `git.test.ts` 20.9 s against 13.2 s and 12.9 s; run 49095445702 (node 22, past
         20 s, 12.9 minutes) had `git.test.ts` take 31.4 s against 11.5 s and 16.1 s; run 49147245628
         (node 22, silent for 40 s, 11.6 minutes), 72.8 s against 15.5 s and 11.8 s; run
         49150401552 (**node 24**, silent for 40 s, 9.5 minutes), 51.8 s against 36.7 s (node 22) and
         33.8 s. Those are SIG-1219's victim files in SIG-1219's window, and two of the four start inside
         the 3 to 11 minutes that entry found for a stall; the other two are later than any it
         found and are **unattributed**, like its longer windows. One of the four was on node 24, and
         SIG-1219 counted stalls in 3.7%, 5.5% and 4.3% of 1,019 jobs on 22, 24 and 26.

      **Explained, as far as it goes:** a cold PowerShell first read is 3 to 10 s on a healthy
      runner, and the 17 s and more were reads inside a window in which the whole VM was slow, which
      is not node 22's. **Not shown:** what the VM was doing in the two windows that do not fit
      SIG-1219's, and whether Bun's listing is as much slower than its 0.34 s as PowerShell's was
      than its 0.5 s when the VM is in one -- none of the nine jobs measured here had a slow
      window (no sample was over 1.3 s), because the Storage Service is stopped now, so Bun's is
      measured warm and cold and not under the conditions that made the first one slow. That is what
      the window of 10 s is for: 30 times Bun's slowest sample and a little over half the
      slowest PowerShell read, with `LISTING_DEADLINE` of 30 s in place of 50 s, and the retry
      still there for a listing that says nothing. The sampler is not kept: it was a second reader
      of the same table, started by `setup.ts` in the first worker of a Windows job and read by a
      test at the end, and every figure above is from the log of that run. **Pinned by**
      `should read this process out of the real table`, which on Windows asks the row of its own
      process for the name, the path it was started as, a creation time and a parent -- each of
      which the real-bun test's matching and its pid-reuse check read, and the second of which
      `Get-CimInstance` gave for free -- and by the Windows case that ends a stalled listing, which
      now runs for Bun's and for PowerShell's. A table does not hold the listing's own row
      (`readTable()` drops the pid of every listing it started, one that was ended included): bun is named `bun.exe` on both
      sides, and the box's bun is found by name when its path is not matched. Sabotaged: the
      window put back to 20 s fails `should leave the install its time...`, and the filter taken
      out fails `should leave the listing's own row out of the table`.

      **What PR #1111's failed attempt was, and it was not this.** Run 49238053891, node 22 Windows,
      attempt 1: one test hit its 10 s timeout (`npm.EXE` had run 0.1 s of the 10), and two
      process-tree stop tests took 12.9 s and 20.5 s against 11 s. No PowerShell is started by any
      of them -- the manager is a stand-in, the stop is `taskkill` -- and every file that ran in the
      same minutes was stretched by 20 to 50 times: `config/write.test.ts` took 45.9 s against 0.9 s
      and 0.8 s on the other two Windows jobs of the same run, `completion-install.test.ts` 44.8 s
      against 1.8 s and 1.1 s, the file itself 241.6 s against 86.4 s and 88.1 s. That is the
      whole runner slowing down, whatever slowed it (not found), and it is SIG-1198's and not a stall
      to retry; no bound was widened for it.

      **`trash()`'s retry is the other shape and was left alone** (SIG-598, SIG-628). It starts
      a second PowerShell when the first one **ended** without printing JSON, with a different
      script, and only while the item is still where it was; it has no window and ends nothing, so
      a PowerShell that never ends hangs it. A test helper's retry of silence and a production
      retry of an end are not one mechanism, and merging runtime and test code was not asked for.

      **The 90 s budgets that were written inline have names, and they are two budgets and not
      one (SIG-1216).** `real-busy.test.ts` wrote `90_000` six times and `dependencies.test.ts` once,
      none with its source, and SIG-1214's `GIT_TEST_TIMEOUT` is a third, for `git`, that they must
      not share a name with. **`CASE_TIMEOUT`** (`real-busy.test.ts`, SIG-1131's number) is
      `2 * LOCK_WAIT`, which is 2 x 45 s: the longest any case waits for a PowerShell it
      started is `LOCK_WAIT` (45 s = 2 x (`PS_WAIT` 15 s + `END_WAIT` 5 s) + 5 s), the stall case's
      `lockWait(8 s)` is 31 s, and the removal case's wait for a plain `node` is `told()`'s 60 s (its own default, not derived
      from `LOCK_WAIT`, and the one case with 28 s over rather than 45 s), so each
      ends, and names its step, before vitest's bare timeout does. They share one reason, so one
      name; it is derived, so a change to `PS_WAIT` or `ATTEMPTS` moves it, and `should be twice what
      the locker is waited for` pins 45 s, 90 s and the factor so that the move is a decision.
      **`REAL_MANAGER_TIMEOUT`** (`dependencies.test.ts`, in the budget block, after `BUDGET`) is the other: the
      real npm, pnpm and bun install-script cases, SIG-1045's 90 s, which had no measurement. Measured
      now: 1.1 to 1.8 s for npm (1.806 s the slowest) and under 0.3 s to 1.3 s for pnpm on the six ubuntu and macOS jobs of run
      49263658508 (bun under vitest's 0.3 s print threshold), and 0.54, 0.22 and 0.12 s locally. It is
      50 x the slowest taken as 1.8 s, which is back-solved to 90 s and not derived from anything else, so it is still 90 s: a bound on a manager that hangs (the installer's own
      timeout is ten minutes, so vitest's is what ends one), not a prediction, which is why the
      factor is large. It is **not** part of `BUDGET`'s sum, because nothing else waits beside it, so
      there is no sum to check; `should stay 90 s...` pins the product instead. **No value changed.**
      Neither is written as `const NAME = 90_000;`, which `git-budget.test.ts` refuses outside
      `helpers.ts` for being how the git budget got written in several files: a derived value
      is not that, and the guard stays purely syntactic, so a budget written as a product also passes it, and extending
      it is SIG-1218's.
  - **The URL decision, and the wording it moved.** Keeping the skip was the other answer, and
    it was refused: a URL record is the one kind a dry run could say nothing about, and an
    answer that costs one download -- which the upgrade it predicts makes anyway -- is better
    than none. So "no package is downloaded" is **no longer true of `--dry-run`** and is not
    said: it is "nothing is installed", with a registry and GitHub not asked for the package,
    a git address fetched into a scratch directory, and a URL downloaded into memory. That is
    in `upgradeExtension()`'s and `UpgradeOptions.dryRun`'s docs, the
    README and `docs/installing-extensions.md`. The download goes through `download()`, with
    its size cap and timeout, and a URL whose address a record did not keep is still skipped
    before any of this, so no query or credential is fetched.
  - **`fetchedGit()` is typed by overload and not by a cast** (SIG-1068): `archive: true` returns
    a `Fetched` and `archive: false` a bare `{ commit }`, so `fetchGit()` and `resolveGit()` each
    say what they return without `as Fetched`.
- **`--json` is `format: true`, as `list` is, and the answer is one array.** One result
  per name, in the order they were asked (or `list`'s order for none), each
  `{ name, from, to, status, reason? }`: `name` is the mount, `from` the version that was
  installed, `to` the one installed now (with `--dry-run`, the one it would be), and
  `status` one of `upgraded`, `current`, `skipped`, `failed` -- `would-upgrade` in place of
  `upgraded` under `--dry-run`. `from` and `to` are **absent** rather than null where there
  is none: a skip or a failure has no `to`, and a name that is not installed has neither.
  `reason` is a skip's reason or a failure's message, and is absent otherwise. `list` wraps
  its rows in `{ "extensions": [...] }`; this does not, because the planner asked for an array
  and a result is not an inventory. An empty store is `[]`, not the sentence.
- **A failure under `--json` is in the array, and the exit code is still 1.** The error
  that ends a human run is a `CLIError`, and `main()` serializes a thrown error **instead
  of** the returned value, so with a format selected the same throw would have replaced the
  results with an error object -- the one thing a script asking for the results cannot use.
  So with a format the summary line goes to stderr and the code is set with
  `setRunExitCode(1)`, and the array is returned whole. Per-name `Could not upgrade ...` lines
  still go to stderr in both modes, and so does the `warning:` for a skipped install script.
- **No credential reaches it, by what is already true.** A `reason` is a message that was
  written to be printed: a URL in one went through `redactUrl()`, a record's address is
  checked for credentials and a query before anything uses it, and a skip's reason does not
  repeat the address. `upgrade.test` and `upgrade-options.test` hold it from a record
  installed with a query and from one written by hand with userinfo.
- **A git record is tested against a real repository.** `upgrade-options.test.ts` makes one with
  `git init`, installs it as `git+file:///...`, and moves a branch, moves a tag, follows the
  default branch, and leaves a commit pin alone, reading the installed files and the record
  back; skipped where `git` is not on the `PATH`. Its helpers (`repositoryIn()`, `commit()`,
  `git()`, `built()`) are in `helpers.ts`, where `git.test.ts` uses the same ones.

### A `--registry` flag on `extensions install` is the API option, and nothing more (SIG-1018)

`--registry [url]` on `install` passes straight to `installExtension({ registry })`.
Nothing about it is the flag's own: the ranking, the validation and the refusal text
are `registryFor()`'s, so the command has no second rule to keep in step.

- **It outranks the scoped variable, as the option does.** npm lets a scoped setting
  beat `--registry`; SIG-1005 put the option first and a flag is the option said at
  a prompt. Somebody who typed where to look has said where, and a variable left in
  their shell by something else is the worse surprise. (A decision to confirm.)
- **It is the registry for the package being installed and for its dependencies**
  (SIG-1051), which is the `registry` option's own rule and not the flag's: see the
  section below.
- **A path or a URL is never asked of a registry, so the flag is not read for the package
  itself**, the rule a bad `npm_config_registry` already follows: it is not read where
  nothing would use it. It is read where something does, and since SIG-1051 that includes
  the dependency install of **any** source: a bad one is refused there, so for a path or a
  URL its validity depends on whether the package has dependencies to install -- the one
  place it is not read is a package with none, which is accepted and ignored.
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

### A registry the caller named reaches the dependency install, and one the environment holds does not (SIG-1051)

`installExtension({ registry })`, and so `--registry`, is handed on to
`installDependencies()`, which puts it in the package manager's **environment**:
`npm_config_registry` and `pnpm_config_registry`, with a trailing slash, for a package
from **any** source -- a tarball, a URL or a git repository can depend on a private
package as well as an npm name can.

- **Only an explicit one.** A registry from `npm_config_registry`, `NPM_CONFIG_REGISTRY`
  or a `.npmrc` is the manager's to read already, so nothing is passed for it and the
  manager's own ranking (scoped settings, `.npmrc` layers) is untouched. What an explicit
  one changes is the manager's `registry`, which is the general setting: a **scope's** own
  `npm_config_@scope:registry` still decides that scope's dependencies **in npm**, where
  `registryFor()` ranks the option above it for the package itself. That is npm's rule
  said inside the child and not ours to override. (A decision to confirm.) pnpm 12 and bun
  were found, in review, not to read a scoped registry from the environment at all, so
  for them the explicit registry reaches the scope's dependencies too, unless a `.npmrc`
  names one.
- **Both spellings, because they were measured.** npm 11 and bun 1.4 read
  `npm_config_registry`; **pnpm 12 ignores it** and reads `pnpm_config_registry` (and
  `--registry`), against a local server that logged what it was asked. The caller's `BUN_CONFIG_REGISTRY`, which bun reads and which beat
  the explicit one when left in place (found in review), is removed too, and so are yarn's
  `YARN_REGISTRY` and `YARN_NPM_REGISTRY_SERVER`. Yarn classic was not
  installed and is not measured: the ticket's premise that all four read
  `npm_config_registry` held for three. The ones the caller's environment already has
  under either name, in any case, are removed first, so which of two spellings wins is
  not left to a manager.
- **The environment and not an argument**, which would have been the same
  `--registry=` for each. A `.cmd` is run through `cmd.exe` with the arguments joined
  into one string, and a registry is a user's: `&` and `;` are legal in a URL path and are
  not inert there. An environment value is not parsed by a shell.
- **It is read only when a manager is going to run**, so `--registry` on a source with no
  dependencies to install is still accepted and ignored, as the section above says.
  A bad one fails there with `registryFor()`'s message, before the manager is started.
- **The value carries no credential**, being `registryFor()`'s output: https, no userinfo, no
  query. What the manager adds is its own: a token from a `.npmrc` for the host it keys (npm,
  pnpm), or from `NPM_CONFIG_TOKEN` in the environment, which bun sends to whatever registry
  it was told (measured, in review) -- and that last one is as true of a registry the
  environment names. A path is kept, so a token **in a path** is echoed in the manager's
  error output, which is what the docs' 'keep a token out of it' is about.
- Covered by `should tell the package manager the registry that was named` and its siblings in
  `test/extensions/install/dependencies.test.ts`.
