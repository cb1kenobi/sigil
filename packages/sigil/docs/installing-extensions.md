# Letting users install extensions

An extension is another CLI that your app mounts as one of its own commands, so
`mycli deploy ...` runs the `deploy` extension. Mounting what is installed is
`@ttylabs/sigil/extensions` and has [its own guide](extensions.md), which covers the
three kinds, writing an extension, and what happens when one is missing; this page is
the other half, which is putting extensions where the mount looks, with
`@ttylabs/sigil/extensions/install`.

Nothing here happens on its own. Your app says where its extensions live and
mounts the commands that manage them.

## Mount the commands

```js
import { main } from '@ttylabs/sigil';
import { installedExtensions } from '@ttylabs/sigil/extensions';
import { extensionsCommand } from '@ttylabs/sigil/extensions/install';
import { data } from '@ttylabs/sigil/paths';

// a directory of your app's own: the one the commands install into, and the one
// the mount reads
const dir = data('mycli', 'extensions');

await main({
  schema: {
    commands: {
      extensions: extensionsCommand({ dir }),
    },
    // what is installed, each under its mount name
    extensions: installedExtensions(dir),
  },
});
```

That gives the app five commands:

```
mycli extensions install <source> [--name <name>] [--integrity <sri>] [--registry <url>] [--allow-scripts] [--force]
mycli extensions link <path> [--name <name>]
mycli extensions list [--json | --format <name>]
mycli extensions upgrade [name...] [--dry-run] [--json | --format <name>]
mycli extensions uninstall <name>
```

The commands load the installer when one of them runs, so an app that mounts
them and is never asked to install anything has not loaded a download, a tar
reader or zlib.

`list` shows every record, and under `Not usable:` what it cannot use and why:
a record that is broken, files that are gone, and an extension the mount left
out of this run -- one whose name a command of the app already has, or one the
app declared that cannot be read.

The table has the columns `NAME`, `PACKAGE`, `VERSION`, `KIND` and `SOURCE`. `list --json`
(or `--format <name>`) prints the same rows as data, under one key, and leaves the table out:

```json
{
  "extensions": [
    {
      "kind": "node",
      "linked": false,
      "mount": "deploy",
      "package": "@acme/deploy",
      "source": "npm @acme/deploy@^1",
      "version": "1.4.0",
      "desc": "Deploy it"
    }
  ]
}
```

`desc` and `registry` are left out where the record has none, and `problem` is there on a
row that is not usable, with the reason `Not usable:` would print.

## What can be installed from

The text after `install` is read in this order, and the first match decides.

| It looks like                                                                | It is                                                  |
| ---------------------------------------------------------------------------- | ------------------------------------------------------ |
| `C:\x`, `\\server\share`, `./x`, `../x`, `/x`, `~/x`                         | a path                                                 |
| `file:///opt/x`, `file:///C:/x`                                              | a path, through `fileURLToPath()`                      |
| `x.tgz`, not `@acme/x.tgz` (a scoped package)                                | a file                                                 |
| `https://example.com/x.tgz`                                                  | a download                                             |
| `github:acme/deploy#v1`, `acme/deploy`                                       | a GitHub repository, as a tarball, with no `git`       |
| `git+https://host/a/b.git`, `git+ssh://git@host/a/b.git`, `git@host:a/b.git` | a git repository, fetched with `git`                   |
| `deploy`, `@acme/deploy@^1.2`, `deploy@next`                                 | an npm package, with an optional version, tag or range |

A path to a **directory** is _linked_: the record holds its absolute path and the
mount reads it from there, with no copy and no symbolic link, so an edit is live.
A path to a **file** is read as a tarball, gzipped or not. Bare `foo` is always
an npm name and never a relative directory; `./foo` is how one is named, which is
npm's rule. `npm:deploy@1` is `deploy@1`. `http://`, `~user` (write `~/x` for your
own home, or `npm:~user --name word` for a package called that, since a mount cannot
start with a `~`), an alias such as `name@npm:other@1`, and an unscoped name ending in
`.tgz` that carries an `npm:` or a version (it is a file) are refused.

## Installing from git

`github:owner/repo` and a bare `owner/repo` -- which is GitHub, as it is for npm;
write `./owner/repo` for a directory -- are downloaded as GitHub's tarball and
need no `git`. `git+https://`, `git+ssh://`, `git+file:///path` and the
scp form `git@host:owner/repo.git` are fetched with `git`, which has to be on the
`PATH`. Each takes a `#ref` after it: a branch, a tag or a full commit hash.

```
mycli extensions install github:acme/deploy
mycli extensions install git+ssh://git@git.example.com/acme/deploy.git#main
mycli extensions install git@git.example.com:acme/deploy.git#3f2a...
```

`git://` and `git+http://` are refused, a full commit hash or not: neither encrypts or
says who answered, so whoever is on the network chooses what is installed. Use
`git+https://` or `git+ssh://`. An extension that an older version installed from
`git://` keeps working, and `upgrade` of it is refused; install it again from its
`git+https://` or `git+ssh://` address. This is about the extension's own address: a
`git://` or `git+http://` dependency in its `package.json` is the package manager's to
fetch.

The record's `version` is the **full commit** installed, and `source` keeps the
address and the ref you typed.

- **It is installed as committed.** Nothing is built or run, so the repository has
  to commit the files the extension runs (for a sigil extension, the built
  `dist/extension.mjs` its `package.json` names, and the `dist/chunks/` beside it),
  or it is refused, saying so; the entry is what is checked, so a chunk left out of
  the commit fails when it is first imported. A project that ignores `dist/`, as `sigil new` writes
  it to, has to stop doing so for a repository meant to be installed this way, or
  publish to npm instead. Its `dependencies` are installed as for any package
  ([Dependencies](#dependencies)).
- **`git` never asks.** It has no terminal prompt and ssh runs in batch mode (after your
  `core.sshCommand`, if you set one), so a
  private repository works through a credential helper or an ssh agent that is set
  up, and fails rather than waits when it is not.
- **`github:` sends a token if you have one.** `GITHUB_TOKEN`, or `GH_TOKEN` when that is
  not set, goes to `api.github.com` -- never to another origin, the host a download is redirected to included,
  and never over anything but https -- which is what reads a private repository and what
  lifts the limit of 60 requests an hour. It is not recorded, printed or put in an error;
  a message names the variable and not its value. The commit it installed is shown as
  its first 12 digits by `extensions list`, and whole by `list --json`.
- **No credentials in the address** (a `user:password@`, a token before an `@`, a
  password in an ssh address, a backslash). The `git@` of ssh is a name. A query is
  used and shown as `?…`.
- **A ref is a name:** `#main`, `#v1.2.0`, `#feature/x`. `#semver:^1`, `#HEAD~1` and,
  for `git`, a short hash are not; pin a commit by its full hash. `--integrity` is
  refused here for that reason.

## Which registry an npm name is looked up in

`https://registry.npmjs.org`, unless something says otherwise. In this order:

| Where                                                        | What it says                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------ |
| `--registry <url>`, or `installExtension(..., { registry })` | The registry for the package being installed, and its dependencies |
| `npm_config_@acme:registry`                                  | The registry for packages in the `@acme` scope                     |
| `@acme:registry` in a [`.npmrc`](#private-registries)        | The same, from the project's file, then yours, then a global one   |
| `npm_config_registry`                                        | The registry for every other package (`NPM_CONFIG_REGISTRY` too)   |
| `registry` in a [`.npmrc`](#private-registries)              | The same, from the project's file, then yours, then a global one   |

So a company's private extensions can be installed by name by saying where they are:

`mycli extensions install @acme/deploy --registry https://npm.acme.example`

The flag is the `registry` option, so it is the registry for the package being installed and
for its [dependencies](#dependencies) too, and
**outranks** the variables below it, a scoped one included. That is the reverse of
npm, where a scoped setting beats `--registry`: a person who typed where to look has
said where. (npm's own resolver still sends a scope's **dependencies** to that scope's
variable, and pnpm and bun do not read one.) A path or a URL is never asked of a
registry, so the flag is not used for the package itself, but it is still used for its
dependencies, and a value that is not a registry is refused there: a package with no
dependencies to install ignores it. A scope's variable is the way to set it
once for every install. `@` and `:` are not legal in a shell's variable names, so in
bash or zsh that one is set with `env`:

`env 'npm_config_@acme:registry=https://npm.acme.example' mycli extensions install @acme/deploy`

`npm run` passes on the general `registry` of a `.npmrc` but never a scoped one, and
`pnpm run` passes neither; the install reads the `.npmrc` files itself, so it does not
need them to.
From code, the `registry` option needs no shell, and neither does the flag. An empty variable is the same as none.
Whatever registry is in use is named in the errors about it, path included, so keep a
token out of it.

A registry is an `https://` URL, which may have a path
(`https://acme.example/artifactory/api/npm/npm`) and may not have a user name, a
password, a query or a fragment. An error about one names where it was set and never
what it was. A value with a control, format or otherwise invisible character in it
(a zero-width space in a host, say) is refused as well, because a URL parser quietly
removes some of them and the registry it then asks would not be the one that was written.

A mirror may answer with tarball addresses that still name `registry.npmjs.org`. When
the registry is not npm's, a tarball on npm's host is fetched from the registry's host
instead, as npm's own `replace-registry-host` does by default; a tarball on any other
host is fetched from there, as given. What a tarball must hash to is the registry's
`dist.integrity` either way.

### The registry is remembered

An npm install's record keeps the registry the package was resolved from, as its address
without a trailing slash and with no credentials (`source.registry`), so that asking the
registry about that package again -- an upgrade -- asks the same one, whatever the
environment says by then. `list --json` shows it on every npm extension, and `list` shows it
beside the package only when it is not `https://registry.npmjs.org`. A record an older
version wrote has none, and is resolved against the configuration as it was. The token is
never in the record: it is looked up again, by the registry's address, when it is needed.

### Private registries

An npm install reads `.npmrc` files itself, since a package manager may not be installed
to ask. In npm's order, highest first: this project's (the nearest directory at or above
the working directory that has a `package.json`), your user file (`NPM_CONFIG_USERCONFIG`,
else `~/.npmrc`), and a global file only when `NPM_CONFIG_GLOBALCONFIG` names one. A
variable outranks the same setting in every file, and a scope's setting outranks the general
one wherever each is, as in npm: `@acme:registry` in a `.npmrc` beats `npm_config_registry`
for a package in `@acme`. The `registry` option outranks them all. Three
settings are read: `registry`, `@scope:registry` and a token, written
`//host/path/:_authToken=<token>`. `${NPM_TOKEN}` in a file is the variable's value, as in npm,
so the token itself need not be in the file.

A token is sent as `Authorization: Bearer` to a request whose address falls under its key
(npm's rule: `//acme.example/npm/` covers what is under `/npm/`, and `//acme.example/` covers
the host), and to nothing else. A mirror's tarball is asked with the mirror's token, a
tarball on another host with that host's own, and a redirect to another host never carries
the first host's token: the new host is asked for its own. It is never written to the
record, printed, or put in an error. A registry that answers `401` or `403` is told by name
which key would supply a token, or that the one that was sent was not accepted.

The project's `.npmrc` is trusted as npm trusts it: one in a directory you do not control can
name a registry and read any environment variable into a token, so an app that installs for
somebody else's checkout should pass `cwd` for a directory it does. A `.npmrc` that blanks a
token (`//host/:_authToken=`) blanks the user file's, as in npm.

Not read yet: `_auth`, `username` with `_password`, and client certificates. Download the package
and install the file for a registry that needs one of those. A source that is a URL is never
sent a credential.

## What is checked

An **npm** install is verified against the registry's `dist.integrity` every
time, and a version that publishes none is refused.

An **https URL** is installed with nothing verified unless you pass
`--integrity sha512-<base64>`, in which case the download has to match it before
the archive is read. Without one, the command warns on stderr and the record has
no `source.integrity`, which `list` shows as `(unverified)`.

An https URL has no space or control character in it (write a space as `%20`). A URL may not carry credentials in it (`https://user:password@host/x.tgz`): it is
refused, because the address is kept in the record and printed. A signed address
may carry its token in the query string, which is used to download and is never
printed or recorded -- `list` and the install line show `https://host/x.tgz?…`.

The archive is read by a tar reader that refuses, before it writes anything, a
symbolic link, a hard link, a device or a pipe, an absolute path, a `..`, a
backslash, a `:` in a name, a control character, and a name Windows will not
write (`con`, `nul`, a trailing dot). Install scripts are never run unless
`--allow-scripts` is passed (see Dependencies).

## Dependencies

A package whose `dependencies` are not already inside it has them installed.
`sigil build` bundles an app's dependencies in, which is why a built extension
has none and installs nothing; an ordinary npm package with a `bin` has some.

The installer finds a package manager on `PATH` -- npm first, because it ships
with Node, then pnpm, bun and Yarn 1 (Yarn 2 and later is refused) -- and runs it in the extension's own
directory, asking for production dependencies only, with install scripts off and
no lockfile written. Every extension keeps its own `node_modules`, so two
extensions that need different versions of one package never meet. With none on
`PATH` the install stops and says to install npm. If the manager fails, you see
what it printed, and nothing is installed.

While it runs, a spinner on stderr says so, **when stderr is a terminal**. Piped or
redirected, nothing is drawn, and nothing the manager prints is shown unless it fails.
`extensionsCommand()` asks for the spinner; a call to `installExtension()` draws nothing
unless it is given `progress: true`.

Your `.npmrc` is the manager's to read, so a private registry or a token you
already use for `npm install` works for an extension's dependencies. (The
extension **itself**, installed by name, is fetched by sigil directly, which reads
the registry and the token from your `.npmrc` files too: see
[private registries](#private-registries).)

Where they are fetched from is the manager's own setting, with one exception: a
`--registry` you gave is passed to it, as `npm_config_registry` and `pnpm_config_registry`
in its environment, for a package from any source. A registry from the environment
or a `.npmrc` is not passed on, because the manager reads those itself, and a
scope's own setting still decides that scope's dependencies. (npm and bun read
the first and pnpm 12 the second; yarn was not measured.)

**Install scripts are never run, unless you ask.** A dependency that needs one -- a
native addon, say -- is installed unbuilt, and the command prints a warning on stderr
naming (up to eight of) the packages it installed that declare a `preinstall`, `install` or `postinstall`
script or a `binding.gyp`:

```
warning: install scripts were not run, and this dependency declares one: sharp@0.33.5. The extension may not load. Install it again with --allow-scripts to run it.
```

The warning is a warning because a package often lists a script for a part the
extension never loads. If it does not load, install it again with `--allow-scripts`,
or have the extension bundle that dependency, or avoid it.

`--allow-scripts` is the opt-in, and it is code from packages somebody else wrote,
run as you. So it installs in two steps: the first is the one above, with the scripts
off, and only then does the command print one line on stderr naming every package
whose script is about to run --

```
running install scripts (--allow-scripts): sharp@0.33.5
```

-- before it installs again with them on. There is no prompt: the flag is the consent,
and the line is what you consented to. It is the dependencies' scripts that run, and
not the extension's own (`prepare` in its `package.json`, say, which its publisher meant
for their own checkout). A package none of whose dependencies declares a script is
installed once, flag or no flag.

`--allow-scripts` is refused, with a message that names them, when the package's tree
holds a **git or URL dependency** (`github:user/repo`, `git+https://…`, an `https://`
tarball, an `overrides` entry that points at one). npm, pnpm and yarn also run such a
dependency's `prepare` script, and those of its `devDependencies`, and none of that can be
named before it runs. Install without the flag, or depend on published versions.

The line is a list of what was found, and says so when it may not be all of it: the scan
reads up to 20,000 packages, 12 `node_modules` deep, and when it stops it says `the list is
incomplete` on the line (and on the warning, when the scripts are off) rather than going quiet
about the rest.

Your own `ignore-scripts` setting does not undo the flag, whichever manager runs: the second
install overrides it for npm, pnpm, bun and Yarn 1. Nor does npm's own install-script policy
(`allow-scripts` and `strict-allow-scripts`, npm 11.16 and later, and on by default in npm 12):
the second install passes `--dangerously-allow-all-scripts`, so every dependency's script runs,
including one your npm configuration or the package's `allowScripts` would block.

A `.npmrc`, `.pnpmfile.cjs`, `.pnpmfile.mjs`, `.yarnrc`, `.yarnrc.yml`, `bunfig.toml` or
`pnpm-workspace.yaml` inside the package is removed before the manager runs: it is the publisher's configuration,
not yours. A link to a directory outside the package, in `node_modules` -- `file:../x`, or a
workspace -- is refused, since the installed copy is moved and the link would not
follow it.

## Where it goes

```
<dir>/
  deploy/extension.json   the record: name (the package's), version, kind, source, whether linked
  deploy/1.4.0/           one complete install
```

One record per extension and no shared index, so two installs never write the same
file. The mount name is the package's name with its scope removed (`@acme/deploy`
is `deploy`), unless `--name` gives another. It has to be a plain word -- letters,
numbers and `. _ ~ -` -- because it is a directory and a command.

A name held by a **different** package is refused unless `--force` is passed. The
same package is an upgrade: the new version is extracted beside the old one, the
record is rewritten atomically, and then the old version is removed. If it cannot
be -- on Windows, while one of its programs is running -- it is left, and swept by
the next install of that name.

A package from **npm** is installed only under the name it was asked for. The name is
what says which installed extension this is, and a registry does not hold the
`package.json` inside an archive to the name the archive was published under, so
`install cool-ext` that sends a package calling itself `deploy` is refused, `--force`
or not, and nothing is installed.

A URL, a git repository, a file and a linked directory have no second name to compare
with: the package's own name is the only one there is, so one that calls itself
`deploy` replaces an installed `deploy` as an upgrade. When an install or a link
writes over an extension whose record can be read, it says so, and where that one had
come from:

```
Installed deploy 9.0.0 (sigil) from https://example.com/x.tgz (unverified)
It replaced deploy 1.4.0, from npm deploy
```

Read that line before running an extension you installed from an address you do not
control.

## Upgrading

`mycli extensions upgrade` installs the newest version of every installed extension,
and `mycli extensions upgrade deploy tools` of the ones it names. It is an install of
what the record says the extension came from, into the same mount; the old version is
swept as for any upgrade. One that fails -- a registry that does not answer, a package
that no longer installs -- is reported and left as it was, and the rest still go.

| The record is                              | `upgrade`                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------- |
| npm                                        | resolves the recorded spec again: `deploy@^1` stays in 1.x                      |
| GitHub or git, a branch or a tag           | resolves the ref again, and moves to the commit it names now                    |
| git, a full commit                         | is already that commit                                                          |
| an https URL, or a `.tgz` file             | fetches or reads it again                                                       |
| a URL or git address that had a query      | **skipped**: a record never keeps a query, so install it again from the address |
| a URL or file installed with `--integrity` | **skipped**: the digest names exact bytes. Install it again with the new digest |
| a linked directory                         | **skipped**: it is used where it is, so it is always its own latest             |

A package that has renamed itself is a different extension and is refused. An npm one is
refused as any package under another name is; for a URL, a file or a repository, remove the
old one and install the new one.

`--dry-run` says what would change and changes nothing: it asks each record's source which
version it names now and compares that with the one installed, and installs nothing. A registry
and GitHub name a version without their package, so none is downloaded. A git address costs one
shallow fetch into a scratch directory, a URL costs its archive, downloaded into memory, and a
file is read where it is, because the version is in the package's own `package.json`. The
scratch directory is the one thing written, and it is removed. A file or a URL is checked as the real upgrade checks it: a package that has renamed itself, or no longer mounts, is reported as failed rather than as `would upgrade` or `up to date`. A registry, GitHub or a git address is asked for its version and nothing else, so it can still say `would upgrade` for a package the real upgrade then refuses, and no dry run installs dependencies, so one whose dependencies will not install is not found. A file, a URL or a git address needs the extensions directory to be writable, because the archive or the fetch is unpacked in a scratch directory there; when it is not, the answer names the directory. `--json` prints one
array, a result per extension, for a script:

```json
[
  { "name": "deploy", "from": "1.0.0", "to": "1.1.0", "status": "upgraded" },
  { "name": "tools", "from": "2.0.0", "to": "2.0.0", "status": "current" },
  { "name": "dev", "from": "1.0.0", "reason": "it is linked to ...", "status": "skipped" },
  {
    "name": "old",
    "from": "1.0.0",
    "reason": "The npm registry has no package ...",
    "status": "failed"
  }
]
```

`status` is `upgraded`, `current`, `skipped` or `failed`, and `would-upgrade` in place of
`upgraded` with `--dry-run`. `from`, `to` and `reason` are left out where there is none. A
failure is in the array and the command still exits 1.

An npm extension is upgraded from the registry its record names -- the one it was installed
from, `--registry` included -- and not from whatever the environment names by then. A record
an older version wrote names none, and is upgraded from the configuration of the moment.

## From code

```js
import {
  installExtension,
  linkExtension,
  uninstallExtension,
  upgradeExtension,
} from '@ttylabs/sigil/extensions/install';

const installed = await installExtension('@acme/deploy@^1', { dir });
// { mount: 'deploy', record: { name: '@acme/deploy', version: '1.4.0', kind: 'sigil', ... }, dir: '.../deploy/1.4.0' }

await linkExtension('./my-extension', { dir, name: 'dev' });
await upgradeExtension('deploy', { dir }); // { status: 'upgraded' | 'current' | 'skipped' }
await upgradeExtension('deploy', { dir, dryRun: true }); // 'would-upgrade' where it would be 'upgraded'
await uninstallExtension('deploy', { dir }); // a linked directory is never touched
```

`installExtension()` takes `{ dir }` and, optionally, `name`, `integrity`, `force`, `registry`,
`allowScripts` with `onScripts` (called with the packages whose scripts are about to run, before
any of them does), `progress`, and `cwd`, the directory a project `.npmrc` is looked for from
(the working directory by default). It resolves to `{ mount, record, dir, warnings? }`, where
`warnings` holds what the command prints as `warning: ...` on stderr. `upgradeExtension()` takes
`{ dir, dryRun? }` and resolves to `{ mount, status: 'upgraded', from, installed }`,
`{ mount, status: 'current', version }`, `{ mount, status: 'would-upgrade', from, to }` or
`{ mount, status: 'skipped', reason }`.

Every refusal is a `CLIError`, whose message is written for the person at the
terminal.
