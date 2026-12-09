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
mycli extensions install <source> [--name <name>] [--integrity <sri>] [--registry <url>] [--force]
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

| It looks like                                        | It is                                                  |
| ---------------------------------------------------- | ------------------------------------------------------ |
| `C:\x`, `\\server\share`, `./x`, `../x`, `/x`, `~/x` | a path                                                 |
| `file:///opt/x`, `file:///C:/x`                      | a path, through `fileURLToPath()`                      |
| `x.tgz`                                              | a file                                                 |
| `https://example.com/x.tgz`                          | a download                                             |
| `deploy`, `@acme/deploy@^1.2`, `deploy@next`         | an npm package, with an optional version, tag or range |

A path to a **directory** is _linked_: the record holds its absolute path and the
mount reads it from there, with no copy and no symbolic link, so an edit is live.
A path to a **file** is read as a tarball, gzipped or not. Bare `foo` is always
an npm name and never a relative directory; `./foo` is how one is named, which is
npm's rule. `http://` and git sources (`git+https://`, `github:user/repo`) are
refused.

## Which registry an npm name is looked up in

`https://registry.npmjs.org`, unless something says otherwise. In this order:

| Where                                                        | What it says                                                     |
| ------------------------------------------------------------ | ---------------------------------------------------------------- |
| `--registry <url>`, or `installExtension(..., { registry })` | The registry for the package being installed                     |
| `npm_config_@acme:registry`                                  | The registry for packages in the `@acme` scope                   |
| `npm_config_registry`                                        | The registry for every other package (`NPM_CONFIG_REGISTRY` too) |

So a company's private extensions can be installed by name by saying where they are:

`mycli extensions install @acme/deploy --registry https://npm.acme.example`

The flag is the `registry` option, so it applies to the package being installed and
**outranks** the variables below it, a scoped one included. That is the reverse of
npm, where a scoped setting beats `--registry`: a person who typed where to look has
said where. It is for an npm package, and a path or a URL is never asked of a
registry, so the flag does nothing for one. A scope's variable is the way to set it
once for every install. `@` and `:` are not legal in a shell's variable names, so in
bash or zsh that one is set with `env`:

`env 'npm_config_@acme:registry=https://npm.acme.example' mycli extensions install @acme/deploy`

`npm run` passes on the general `registry` of a `.npmrc` but never a scoped one, and
`pnpm run` passes neither, so do not count on a `.npmrc` reaching an app this way.
From code, the `registry` option needs no shell, and neither does the flag. An empty variable is the same as none.
Whatever registry is in use is named in the errors about it, path included, so keep a
token out of it.

A registry is an `https://` URL, which may have a path
(`https://acme.example/artifactory/api/npm/npm`) and may not have a user name, a
password, a query or a fragment. An error about one names where it was set and never
what it was.

`.npmrc` files are **not** read, and neither is anything that authenticates: no auth
token is sent, so a registry that wants one answers `401` and the install says so.
Download the package and install the file instead.

## What is checked

An **npm** install is verified against the registry's `dist.integrity` every
time, and a version that publishes none is refused.

An **https URL** is installed with nothing verified unless you pass
`--integrity sha512-<base64>`, in which case the download has to match it before
the archive is read. Without one, the command warns on stderr and the record has
no `source.integrity`, which `list` shows as `(unverified)`.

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
