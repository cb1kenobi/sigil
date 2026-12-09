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

That gives the app four commands:

```
mycli extensions install <source> [--name <name>] [--integrity <sri>] [--force]
mycli extensions link <path> [--name <name>]
mycli extensions list [--json]
mycli extensions uninstall <name>
```

The commands load the installer when one of them runs, so an app that mounts
them and is never asked to install anything has not loaded a download, a tar
reader or zlib.

`list` shows every record, and under `Not usable:` what it cannot use and why:
a record that is broken, files that are gone, and an extension the mount left
out of this run -- one whose name a command of the app already has, or one the
app declared that cannot be read.

## What can be installed from

The text after `install` is read in this order, and the first match decides.

| It looks like                                                                | It is                                                  |
| ---------------------------------------------------------------------------- | ------------------------------------------------------ |
| `C:\x`, `\\server\share`, `./x`, `../x`, `/x`, `~/x`                         | a path                                                 |
| `file:///opt/x`, `file:///C:/x`                                              | a path, through `fileURLToPath()`                      |
| `x.tgz`                                                                      | a file                                                 |
| `https://example.com/x.tgz`                                                  | a download                                             |
| `github:acme/deploy#v1`, `acme/deploy`                                       | a GitHub repository, as a tarball, with no `git`       |
| `git+https://host/a/b.git`, `git+ssh://git@host/a/b.git`, `git@host:a/b.git` | a git repository, fetched with `git`                   |
| `deploy`, `@acme/deploy@^1.2`, `deploy@next`                                 | an npm package, with an optional version, tag or range |

A path to a **directory** is _linked_: the record holds its absolute path and the
mount reads it from there, with no copy and no symbolic link, so an edit is live.
A path to a **file** is read as a tarball, gzipped or not. Bare `foo` is always
an npm name and never a relative directory; `./foo` is how one is named, which is
npm's rule. `npm:deploy@1` is `deploy@1`. `http://`, `~user` (write `~/x` for your
own home), and an alias such as `name@npm:other@1` are refused.

## Installing from git

`github:owner/repo` and a bare `owner/repo` -- which is GitHub, as it is for npm;
write `./owner/repo` for a directory -- are downloaded as GitHub's tarball and
need no `git`. `git+https://`, `git+ssh://`, `git://`, `git+file:///path` and the
scp form `git@host:owner/repo.git` are fetched with `git`, which has to be on the
`PATH`. Each takes a `#ref` after it: a branch, a tag or a full commit hash.

```
mycli extensions install github:acme/deploy
mycli extensions install acme/deploy#v1.4.0
mycli extensions install git+ssh://git@git.example.com/acme/deploy.git#main
mycli extensions install git@git.example.com:acme/deploy.git#3f2a...
```

The record's `version` is the **full commit** that was installed, and its
`source` says the address and the ref you typed, so `list` shows both. Installing
the default branch again later is an upgrade to whatever commit it is then.

- **It is installed as committed.** Nothing is built and nothing is run, so the
  repository has to commit the files the extension runs -- for a sigil extension
  the built `dist/extension.mjs` its `package.json` names -- and a repository that
  does not is refused, saying so. `export-ignore` in `.gitattributes` is honoured.
- **`git` never asks.** It runs with no terminal prompt and with ssh in batch
  mode, so a private repository works through a credential helper or an ssh agent
  that is already set up and fails, rather than waiting, when it is not. A
  private repository cannot be read through `github:`, which sends no token.
- **No credentials in the address.** `git+https://user:password@host/...` and a
  token before an `@` are refused, and a password in an ssh address; the `git@`
  of an ssh address is a name and is kept. A query string is used and shown as
  `?…`, as for a URL.
- **A ref is a name, not an expression.** `#main`, `#v1.2.0` and `#feature/x` are
  refs; `#semver:^1` and `#HEAD~1` are not, and neither is a short commit hash for
  an address `git` fetches (`github:` resolves one). Pin a commit by its full
  hash.
- **`--integrity` is for downloads** and is refused here: the full commit hash is
  the pin.
- `github:` asks GitHub's API twice, which allows 60 requests an hour with no
  token. A rate limit says so and names `git+https://github.com/owner/repo.git`,
  which does not have it.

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
write (`con`, `nul`, a trailing dot). Install scripts are never run.

A package whose `dependencies` are not already inside it is refused, with a
message that says so: version 1 installs only what needs no install step.
`sigil build` bundles an app's dependencies in, which is why a built extension
has none.

## Where it goes

```
<dir>/
  deploy/extension.json   the record: package, version, kind, source, whether linked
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

## From code

```js
import {
  installExtension,
  linkExtension,
  uninstallExtension,
} from '@ttylabs/sigil/extensions/install';

const installed = await installExtension('@acme/deploy@^1', { dir });
// { mount: 'deploy', record: { name: '@acme/deploy', version: '1.4.0', kind: 'sigil', ... }, dir: '.../deploy/1.4.0' }

await linkExtension('./my-extension', { dir, name: 'dev' });
await uninstallExtension('deploy', { dir }); // a linked directory is never touched
```

Every refusal is a `CLIError`, whose message is written for the person at the
terminal.
