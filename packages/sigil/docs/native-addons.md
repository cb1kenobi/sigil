# Native addons: what `sigil build` and `sigil package` do with them

A native addon is a compiled file with a `.node` extension. A package ships one when it
needs speed or a system library, and loads it with `require()`. A bundler cannot read a
`.node` file, so an app that depends on a package with an addon needs more than
`sigil build`'s defaults. This guide says what `sigil build` and `sigil package` each do
about it, how to choose between them, and what each note, warning and error they print
means. The few that are the same sentence in other words, on a platform or at a step this page
cannot name, are not listed.

The messages on this page are the ones the toolchain prints, and so are its flags:
`packages/cli/test/native-addons-guide.test.ts` produces each message it can, builds a real
`@node-rs/xxhash` app for the two notes `sigil build` writes, holds the four it cannot
produce to words the page and the source both say, and fails when the page and the code come
apart.

## Which do I use

| You want                                                               | Use                                                                                                                   |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| One file to hand out, with nothing installed where it runs             | [`sigil package`](#what-goes-in-the-binary), once per target                                                          |
| An app people install with their package manager                       | [`sigil build`](#what-sigil-build-does-by-default), and leave the addon package to be installed                       |
| A build that runs on the machine that built it, with no `node_modules` | [`sigil build` with `build.addons`](#carry-the-addon-with-buildaddons)                                                |
| A package that finds its addon with `node-gyp-build` or `bindings`     | `sigil package`, which answers both from the binary; for `sigil build`, [`--external`](#leave-it-out-with---external) |

One rule sits under all four: **an addon is built for one operating system, one processor
architecture and, on Linux, one C library.** Whatever carries it carries that one. Both
commands tell you which, and the sections below say what to do when you need another.

## How a package loads its addon

Look in the package you depend on, in its `package.json` and in the file it loads the
addon from. There are four shapes, and each command treats them differently.

| Shape                          | What the package does                                                                                                                                                                                | `sigil build`                                                                   | `sigil package`                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| A literal path                 | `require('./build/Release/addon.node')`, or `require('../prebuilds/darwin-arm64/addon.node')`                                                                                                        | Left as an import, or carried with `build.addons`                               | Carried                                                                     |
| A platform package             | Lists one package per platform in `optionalDependencies` (`pkg-darwin-arm64`, `pkg-linux-x64-gnu`) and `require()`s the one for this machine. This is napi-rs's layout, and `@node-rs/xxhash` is one | Left as an import, or carried with `build.addons`                               | Carried for the target. Refused when the target's package is not installed  |
| `node-gyp-build` or `bindings` | Calls `require('node-gyp-build')(__dirname)` or `require('bindings')('addon')`, which list a directory such as `prebuilds/` or `build/Release/` on disk                                              | Do not inline it: use `--external`                                              | Both loaders are replaced in the bundle by one that answers from the binary |
| A name built at run time       | Resolves `'<name>-' + process.platform + '-' + process.arch`, with `createRequire()`, and loads what it finds                                                                                        | Inlined. A hook finds the package at run time; `build.addons` carries the addon | Carried                                                                     |

The first two are the ones a bundler can see: the `.node` file is in the module graph. The
last two are not, and the sections below say what that costs.

## `sigil build`

`sigil build` writes a directory of modules, and an app that runs from it expects
`node_modules` beside it. An addon has nowhere to go in a directory of modules except
beside them, and it is yours to say whether it should go there.

### What `sigil build` does by default

Nothing is guessed from your source. When a package reaches a `.node` file and you have
said nothing about it, the build leaves **that package** as an import, as if you had passed
`--external`, and says so:

```text
@node-rs/xxhash is left as an import: it reaches the native addon
xxhash.darwin-arm64.node (darwin-arm64), which no bundle can inline, so it has
to be installed where the built app runs -- and installing it gets the addon for
that machine. To carry the addon in the build instead, list "@node-rs/xxhash" in
"build.addons" in sigil.json; the copy is this machine's own, so the build then
runs on darwin-arm64 only.
```

If there is no package to leave out, because the addon is loaded by your own code, by a
package you import by a path or through an alias, or from outside the app's root, the build
is refused instead, and says what to do: list the package that loads it in `build.addons`,
or run `sigil package`. [The message is below.](#sigil-build-the-addon-is-loaded-by-the-apps-own-code)

The package left out is the one your own code imports, which is the one your `package.json`
already names. Put it in `dependencies`, and a package manager on each machine installs
the addon for that machine. That is the right answer for an app people install, and
nothing more has to be done.

### Carry the addon with `build.addons`

When the build has to run where `node_modules` is not, list the package in `sigil.json`:

```jsonc title="sigil.json"
{
  "build": {
    "addons": ["@node-rs/xxhash"],
  },
}
```

List the package **your app depends on**, which is `@node-rs/xxhash`, and not the platform
package it picks at run time, which is a different package on every machine. There is no
flag for it: which addons an app ships is a fact about the app, and a file can say
"none" by leaving the name out.

The package is then inlined like any other. Every `.node` file it reaches, and every
`.node` file in its installed dependency tree that is for this machine, is copied to
`addons/` beside the entry, named for a hash of its bytes, and loaded from there by Node's
own `require()`:

```text
Carried a native addon (xxhash.darwin-arm64.node) in addons/ beside the entry.
It is this machine's own, so the build runs on darwin-arm64 only.
```

Nothing is written to a cache and nothing is checked on the way: the file is part of your
build, installed with the chunks beside it. The built app runs copied away from every
`node_modules`.

A name in `build.addons` and in `build.external` at once is an error, from `sigil check`
too, because one of the two would claim to do something and do nothing. `sigil check` reads
the key and the overlap and nothing else. Which package reaches an addon is a fact about the
module graph, and only a build makes one.

### Leave it out with `--external`

`--external <package>` (repeatable), or `build.external` in `sigil.json`, leaves a package
as an import whether it holds an addon or not. For an addon it is the same as the default,
without the note. Use it when you want to say so up front, and for a package that finds its
addon by listing a directory, since no copy beside the build can answer that.

### What a built app does at run time

An app that carries addons, or that inlines a package which declares a dependency the bundle
did not inline (a package that finds its platform package by a name it builds at run time is one
of them), installs a small hook on the module loader before anything else runs
(Node's, or Bun's when it runs the app). It answers a lookup that **failed**, and nothing else:

- A package you listed in `build.addons` finds its addon in `addons/`, including a platform
  package that nothing imports and the loader names at run time.
- Any other inlined package that asks for a package it declares in `dependencies` or
  `optionalDependencies`, which the bundle did not inline, is looked for again from the
  installed directory of the package that declares it. Under pnpm that directory is where
  the platform package is. This needs the package installed where the app runs, which an
  app that lists it in `dependencies` already has. It is not only about addons.

An app that needs neither gets no hook and pays for none.

### What a carried addon is

**What `build.addons` carries is the addon of the machine that built it:** its operating
system, its architecture and, on Linux, its C library. The build says so when it finishes,
and the copy runs there and nowhere else. A build that has to run on several platforms
should leave the package out of `build.addons`, so a package manager installs each
machine's own, or should be packaged for each target with `sigil package`.

## `sigil package`

`sigil package` makes one executable that embeds a runtime. Nothing is installed where it
runs, so an addon has to be inside it. [Getting started](getting-started.md) builds an app;
the toolchain's README covers
[the binary itself](https://github.com/cb1kenobi/sigil/blob/main/packages/cli/README.md#packaging-a-binary):
the runtimes, the targets and signing.

### What goes in the binary

For each target, `sigil package` carries **every `.node` file** in the packages your app
depends on: `dependencies` and `optionalDependencies`, never `devDependencies`. It reads
them off disk from your `node_modules`, in whatever layout your package manager used, and
keeps the files for the target:

- A package whose manifest says `os`, `cpu` or `libc` has to fit the target. A field it does
  not have matches everything.
- A file whose own header says another platform, architecture or C library is dropped,
  because a package that ships every platform in one directory fits every target by its
  manifest and not by its files.

`sigil package` does not read `build.addons`, which is `sigil build`'s. An app can list its
addons for one and package with the other.

**Pin the package's version exactly.** What ships is the addon installed on the machine that
packages.

### How the binary loads it

A `require()` of a `.node` file in the binary is answered from the binary, whether the
package wrote the path as a literal, picked a platform package, or built the name at run
time. A package that imports `node-gyp-build` or `bindings` is given a module in their
place that makes the same choice they would, over what the binary carries. When nothing fits
it throws what they throw, with the package and what the binary carries added, and it never
falls back silently.

The first time the binary runs it writes each addon it loads to your cache directory, as
`<cache>/sigil/addons/<name>-<hash>.node`. `<cache>` is `XDG_CACHE_HOME`, or `~/.cache` on
Linux, `~/Library/Caches` on macOS and `%LOCALAPPDATA%` on Windows. Every start checks the
file against its SHA-256, and a truncated or changed file is written again, not loaded. The
bytes are copied as they are and never signed again, so an addon keeps whatever signature it
shipped with. The cache is never cleaned: the files are small, and removing one that another
copy of your app is loading is the worse bug.

### Running as root over another user's cache

The hash is checked first and the file is loaded by its path afterwards, so whoever can write
to the cache directory can swap the file in between. Normally that is the user running the
binary, who could change the program's behavior anyway. It matters when one user runs the
binary over another's cache, such as `root` with that user's `HOME`: **doing that trusts
that user**, who can get their own code loaded as root.

`sudo` can keep your `HOME`, as the default setup on macOS does, and the binary then uses
your cache. To keep it out, set `XDG_CACHE_HOME` to a directory that only root can write
to, which wins over `HOME`:

```sh
sudo env XDG_CACHE_HOME=/var/cache/mycli mycli
```

It has to be an absolute path, since a relative one is ignored. `sudo -H` sets `HOME` to
root's own, which is enough only when `XDG_CACHE_HOME` is not also carried into the root
environment, as `sudo -E` carries it.

On Windows an elevated run by your own account uses the same `%LOCALAPPDATA%` as the rest of
your programs, so any of them can reach the file it loads. Setting `XDG_CACHE_HOME` to a
directory that only administrators can write to avoids that too.

### Package for another target

A package manager installs the optional dependencies of the machine it runs on and skips the
rest. So `--target linux-x64` from a Mac finds a platform package for macOS and none for
Linux, and `sigil package` refuses rather than building a binary that fails the first time it
is used. **Nothing is downloaded.** Install the other platform's package yourself, then run
the command again.

With pnpm, say which platforms to install in `pnpm-workspace.yaml`:

```yaml title="pnpm-workspace.yaml"
supportedArchitectures:
  os: [current, linux]
  cpu: [current, x64]
  libc: [glibc]
```

`current` keeps this machine's own package installed too. With npm, each of `--os`, `--cpu`
and `--libc` takes one value, so install for the target you are about to package:

```sh
npm install --os=linux --cpu=x64 --libc=glibc
sigil package --runtime bun --target linux-x64
```

The refusal prints the exact values for the target you named. Bun can build a binary for every target but
`windows-arm64` from one machine. Node builds only for the machine it runs on, so
`--runtime node` has no other target to install for.

### Linux and the C library

A musl addon fails to load under glibc and the reverse, so the C library an addon was linked
against is held to the target's. The binary for a Linux target other than the machine's own
is a glibc one, and `--target` has no `-musl` spelling. A binary made on a musl machine, such
as Alpine, is musl. To get one for each, package on a machine of that kind.

### Not everything a binary can do

- `--external`, or `build.external`, is refused: an external has to be installed where the
  app runs, and a binary promises nothing is. A package that loads an addon needs no
  external here, so leave it out.
- A package that looks for its file on disk through a loader other than `node-gyp-build` and
  `bindings` (`prebuild-install`, `node-gyp-build-optional-packages` and
  `@mapbox/node-pre-gyp` are the ones sigil recognizes) cannot find a directory in a binary.
  The binary still carries the file, and a `require()` of its path is answered, but the
  package's own fallback is what runs when its search fails. `sigil package` warns.
- A dependency can say for itself that it cannot be inlined under one runtime, with
  `"sigil": { "external": ["node"] }` in its own `package.json`, as `@ttylabs/pty` does for
  Node. [The README covers it](https://github.com/cb1kenobi/sigil/blob/main/packages/cli/README.md#packaging-a-binary).

## Limits

- **A lookup that goes through the file system.** A package that does `readdirSync()` of a
  directory beside its own file, to find its addon, looks beside the file that moved. No
  loader sees a directory listing, so the hook in a built app cannot answer one. Listing such
  a package in `build.addons` copies its addon and does not make it findable. `sigil build`
  has no replacement for `node-gyp-build` and `bindings` the way `sigil package` does, so
  leave a package that uses either as an import with `--external`, and install it where the
  app runs.
- **Dynamic `import()` under Bun.** Bun gives a hook what `require()` and `createRequire()`
  ask for and not `import()`. The same app answers both under Node. A built app that inlines
  an ES module package which `import()`s a name it builds at run time finds its package under
  Node and not under Bun.
- **The shared form of an extension.** `extension.shared.mjs` imports its runtime from the host
  and gets no hook. [Extensions](extensions.md) say what that form is.
- **A package that is not installed where the app runs.** A package left as an import, and a
  name the hook looks for again, both need the package there. `sigil build` warns when a package
  it left as an import is not in `dependencies`.

## What each message means

### A package is left as an import

```text
@node-rs/xxhash is left as an import: it reaches the native addon
xxhash.darwin-arm64.node (darwin-arm64), which no bundle can inline, so it has
to be installed where the built app runs -- and installing it gets the addon for
that machine. ...
```

This is the default, and it is a note, not a problem. Make sure the package is in
`dependencies` so it is installed with the app, or list it in `build.addons` to carry its
addon. The sentence also names the package to list, which is the one that loads the file.

### A native addon was carried

```text
Carried a native addon (xxhash.darwin-arm64.node) in addons/ beside the entry. It is this
machine's own, so the build runs on darwin-arm64 only.
```

`build.addons` did its work. Keep the build where it was made, or on a machine of the same
operating system, architecture and C library.

### The package is left as an import but is not installed with the app

```text
"@node-rs/xxhash" is left as an import because it reaches a native addon, and it is not in
"dependencies", so it is not installed with the app. Add it, or list "@node-rs/xxhash" in
"build.addons" in sigil.json to carry the addon instead.
```

A `devDependency` is not installed for whoever installs your app, so the build works on the
machine that made it and nowhere else. Move the package to `dependencies`.

### `build.addons` lists a name that carries nothing

```text
"build.addons" lists "nope", but no native addon is reached from it, so it carries nothing.
Remove it, or check the name -- ...
```

The name is misspelled, the package is no longer used, or it is also in `build.external`. It
has to be the package your app depends on.

### A name is in both lists

```text
"@node-rs/xxhash" is in both "build.addons" and "build.external"; it is carried or it is
left as an import, not both
```

Keep one. `sigil check` says the same.

### `sigil build`: the addon is loaded by the app's own code

```text
Cannot build: the native addon vendor/thing/native.node is loaded by the app's own code, by a
package the app imports by a path or through an alias, or from outside the app's root, so
there is no package name to leave as an import for it.
  List "thing" in "build.addons" in sigil.json to carry the addon, or run "sigil package", which
carries the addon inside the binary.
```

The default answer is to leave a package as an import, and there is no package here: the
`.node` file is one your own source loads, or a package you imported as `../vendor/thing`,
or a file outside the app's root. Do what the message says. Listing the package it names
in `build.addons` carries the addon, and `sigil package` carries it in the binary. A package
that finds its addon by listing a directory is not helped by the first, as the
[limits](#limits) say.

### `sigil package`: the target's platform package is not installed

```text
Cannot package for linux-x64 (glibc): @node-rs/xxhash loads a native addon for the platform
it runs on, and none of its optional dependencies that are installed is for linux-x64
(glibc) (installed: @node-rs/xxhash-darwin-arm64). The one for linux-x64 is
@node-rs/xxhash-linux-x64-gnu, and it is not installed.
  A package manager installs the optional dependencies for the machine it runs on and skips
  the rest, so ask it for linux-x64's and run this again: ...
```

Install the named package for the target, as [above](#package-for-another-target). The same
refusal appears when an install skipped optional dependencies altogether.

### `sigil package`: an addon is for another platform

```text
Cannot package for linux-x64: the native addon keytar loads is for another platform. The
bundle has keytar.node (darwin-arm64).
  A binary carries the addons installed on the machine that packages it, and an addon for
  linux-x64 is not one of them. ...
```

A package that loads one file by a literal path has no other platform to install. Package on
a machine of the target's kind, or install the package's build for it if it publishes one.

### `sigil package`: an addon is for another C library

```text
Cannot package for linux-x64 (glibc): the native addon keytar loads is for another C
library. The bundle has keytar.node (linux-x64-musl).
  A binary for linux-x64 is a glibc one: ...
```

Install the package's build for the C library the message names, or package on a machine
that has it.

### `sigil package`: there is no musl target

```text
"linux-x64-musl" is not a target. Targets are <platform>-<arch>: ...
  There is no musl target: a Linux target other than the host carries the glibc Bun runtime, and
a musl binary is what packaging on a musl machine makes.
```

`--target` takes `<platform>-<arch>` and nothing about the C library. [Linux and the C
library](#linux-and-the-c-library) says which one a binary gets.

### `sigil package`: a package may be absent

```text
chokidar lists fsevents as an optional dependency, and it is not for linux-x64 (glibc). The
binary cannot load it there, so what imports the package must cope with its absence.
```

A package with one platform package among its optional dependencies, such as `fsevents`
under a file watcher, may be missing, and there is no build for the target to install. It is
a warning because whatever imports the package has to work without it.

### `sigil package`: an optional dependency's addon is for another platform

```text
fsevents is an optional dependency and its native addon is for another platform than
linux-x64 (glibc): the bundle has fsevents.node (darwin-arm64). It cannot load on that
target, so on it what imports the package must cope with its absence.
```

The same case seen from the addon: every package that imports `fsevents` lists it in
`optionalDependencies`, so it may be missing, and it is a warning and not a refusal.

### `sigil package`: a package holds an addon and none is for the target

```text
acme-native holds a native addon, and none is for linux-x64 (glibc): build/Release/native.node. The
binary carries none of them, so a load of one there fails as it does on any machine that has
no build for it.
```

The package fits the target by its manifest, and every `.node` file in it was built for
another platform, usually a `node-gyp` build made on the machine that packages. Package on a
machine of the target's kind.

### `sigil package`: an addon the bundle does not reach

```text
@acme/native holds a native addon file the bundle does not reach -- prebuilds/linux-x64/n.node.
The binary carries it, and a require() of its path is answered from the binary. But the bundle
holds a loader that looks for the file on disk first (node-gyp-build-optional-packages,
prebuild-install, @mapbox/node-pre-gyp), and a binary has no directory to find it in, so if
that is how the package loads it the load fails and whatever fallback the package has is what
runs.
```

Only the three loaders in the message are affected. Check what the package does when its
addon is missing, or use `sigil build` with `--external` for this app.

### `sigil package`: the app has externals

```text
Cannot package an app with external packages: "@node-rs/xxhash".
  An external is the app saying that package must be installed where it runs, and a single
  binary is the app saying nothing has to be installed -- so the binary could not work. ...
```

Take the package out of `--external` and `build.external`. A package that loads an addon
does not need one for `sigil package`.

### The binary: there is no cache directory

```text
Cannot load the native addon xxhash: there is no cache directory to write it to. Set
XDG_CACHE_HOME to a directory that can be written to.
```

A machine with no cache directory gets this and not a temporary directory, because a fresh
temporary directory on every run is a cost the user did not choose, and a shared one is a
place another user can plant a file. Set `XDG_CACHE_HOME`.

### The binary: it could not write the addon

```text
Cannot load the native addon x: it could not be written to ... (...). Set XDG_CACHE_HOME to a
directory that can be written to.
```

The cache directory exists as a name but the binary cannot create it or write there: it is a
file, the disk is full, or the user may not write to it. The message names the directory and
the error. Point `XDG_CACHE_HOME` at a directory that can be written to.

### The binary: the copy inside it is damaged

```text
Cannot load the native addon x: the copy inside this program is not the one it was built
with. It is damaged, so install it again.
```

The bytes in the binary do not match the hash it was built with, so nothing is written.
Download or build the binary again.

### The binary: it was not packaged with the addon

```text
Cannot find module '@scope/pkg/x.node': this binary was not packaged with the native addon,
which is for another platform
```

A platform switch that tries every platform's file in turn gets this for each platform it
does not carry, and moves on. It is a failure when nothing in the chain succeeds, which
means the binary has no addon for the machine it runs on.

### The binary: no native build was found

```text
No native build was found for platform=darwin arch=arm64 runtime=node abi=137 uv=1 libc=glibc node=26.15.1
    in: @scope/pkg, which carries ...
    loaded from: ...
```

What `node-gyp-build` throws when nothing fits, thrown by the module the binary gives a
package in its place, with the package and what the binary carries added. The binary has no
addon for the machine it runs on: it was packaged for another target, or the package did not
ship one for it. Package again on, or for, a machine of this kind.

### The binary: the bindings file was not found

```text
Could not locate the bindings file. Tried:
 → @scope/pkg/...
  This program carries: ...
```

The same, for a package that loads its addon with `bindings`. It lists each place the
replacement looked inside the packages whose addons the binary carries.

## A complete example

`examples/xxhash` is a command that hashes files with `@node-rs/xxhash`, a napi-rs package.
[Its source](https://github.com/cb1kenobi/sigil/tree/main/examples/xxhash) is a schema and
two scripts:

```sh
sigil package --runtime bun
sigil package --runtime bun --target linux-x64
```

The first makes a binary for this machine, and running it from an empty directory writes the
addon to your cache and prints the hash. The second needs
`@node-rs/xxhash-linux-x64-gnu` installed, and is refused with the message above when it is
not.

To run it from `sigil build` instead, add `"build": { "addons": ["@node-rs/xxhash"] }` to
`sigil.json`. Without the key the build leaves `@node-rs/xxhash` as an import, which is the
note above.
