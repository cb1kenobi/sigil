# Extensions: mounting other programs as commands

An extension is another program that your app lists as one of its own commands.
`mycli deploy --env prod` can run a `deploy` program that somebody else wrote, that
you do not ship, and that you did not have to import: the app says where it is, and
sigil works out what it is from what is on disk.

This guide is the whole of it: mounting, the three kinds, where a description comes
from, writing and building an extension of your own, and what happens when one is
missing. [Letting users install extensions](installing-extensions.md) is the other
half, which is putting extensions where a mount looks.

Like [Getting started](getting-started.md), it grows the app `sigil new` writes. The
files are the ones shown, and `packages/cli/test/guides.test.ts` runs every `my-cli`
command against them, so the output below is what they print.

## Mount a program

An `extensions` map on the schema mounts programs. **The key is the name the program
is mounted as**, and the value is where it is: a path, or an object with the path and
what to say about it.

A program that is a Node script is the simplest one to start with:

```js
// extensions/shout.mjs
console.log(process.argv.slice(2).join(' ').toUpperCase());
```

```ts
// src/index.ts
import { resolve } from 'node:path';

export default {
  name: 'my-cli',
  desc: 'What my-cli does',
  options: {
    '-v, --verbose': { desc: 'Say more', type: 'bool' },
  },
  baseDir: import.meta.dirname,
  commands: './commands',
  extensions: {
    shout: { path: resolve('extensions/shout.mjs'), desc: 'Say it louder' },
  },
};
```

The program is listed in help and run when its name is typed:

```console
$ my-cli --help
Usage: my-cli [options] <command>

What my-cli does

Commands:
  completion  Print a shell completion script
  hello
  help        Show help for a command
  schema      Print each command's input as JSON Schema
  shout       Say it louder

Options:
  -v, --verbose  Say more
  -h, --help     Show help for a command
  -q, --quiet    Suppress progress, not results
$ my-cli shout hello there
HELLO THERE
```

Nothing was imported to list it. Mounting reads a manifest or a `stat` and nothing
more, which is what lets an app mount a hundred extensions and pay for the one argv
names.

A mounted program is not the app's to parse. It gets everything after its name
**exactly as it was typed**, `--help` and `--verbose` included, and the app exits with
what the program exits with:

```console
$ my-cli shout --help
--HELP
```

That is `--help` going to the program, which is the point: the program's own help is
the program's. The arguments are an array handed to the process and no shell reads
them, so `$HOME` and `*` arrive as those characters.

### Where the path comes from

**A relative path in `extensions` is resolved when the app runs**, against `baseDir` when
the schema sets one and the working directory when it does not. That is unlike
`commands`, which `sigil build` reads and bakes into the bundle, so `commands: './commands'`
beside `baseDir: import.meta.dirname` works built. Nothing copies an extension into
`dist/`, and in a built app `import.meta.dirname` is `dist/chunks/`, so
`'./extensions/shout.mjs'` beside it works from source and fails once built, with
`was not found at .../dist/chunks/extensions/shout.mjs`.

So the path is one the app works out for itself, and which one is the app's business. The
example above resolves it against the working directory with `resolve()`, which is right
for a tool that mounts the extensions of the project it is run in and is the same path
from source and built. An app installed once for a user keeps its extensions somewhere
that belongs to it, and reads them with `installedExtensions(dir)`, which holds an
absolute path for each; [Letting users install extensions](installing-extensions.md) is
that, except a sigil extension with a literal path, which is
[bundled](#a-sigil-extension-with-a-literal-path-is-bundled).

**`sigil check`, `sigil build` and `sigil package` warn about it.** They read the schema's `extensions`,
and those a command module declares, without running it, as they read `commands`, and say so for each entry whose path is
written down and starts with `./` or `../` (or is `.` or `..`), as a string or as the
`path` of an object, unless it is bundled (below):

```console
src/index.ts:12:5: warning: the "shout" extension is the relative path "./extensions/shout.mjs", which is resolved when the app runs ...
```

They also warn about a [package name](#a-package-name) where no `baseDir` is set.

A path the app computes is never reported -- `resolve(...)`, a variable, a template with a
substitution -- since writing one is saying you meant it. Neither is a bare word such as
`extensions/shout.mjs`, which is not a path and not a package name, and is refused when the
app runs (see [A package name](#a-package-name)). It is a warning and not an error:
a tool that really is run beside its extensions is right to use a relative path.

### A sigil extension with a literal path is bundled

`sigil build` bundles one whose path is absolute or relative beside `baseDir:
import.meta.dirname` (or a `join()` or `resolve()` from `node:path` of it and strings), or whose [package name](#a-package-name) is found in `node_modules` from
that `baseDir`. The rest, and `--bin`, mount when the app runs. A bundled extension shares the
app's runtime when it can: see [Sharing the host's runtime](#sharing-the-hosts-runtime).

A command can declare `extensions` of its own, in its module or in a command written inline in
that module, and the build reads those too. A relative path there means the directory the
module is in, which is what it means from source, so it is bundled with no `baseDir` to say so.
A command written inline in the schema's `commands` has its `extensions` left out of a built app,
and `sigil build` says so; declare `extensions` in the command's module. A module that
`load: () => import(...)` imports has no directory: a relative path there is resolved against
the `baseDir` it sets, and bundled when that is `import.meta.dirname` or absolute.

### A package name

A value that is not a path is a **package name**, and is looked for the way `require()` looks:
through Yarn Plug'n'Play when it is what is running, then in the `node_modules` beside
`baseDir` (the working directory when there is none) and in every directory above it, then in
the directories of `NODE_PATH`. An app that ships an extension as a
dependency names it and needs no path, and the name means the same from source and built,
since `dist/chunks/` is inside the app that has the dependency:

```ts
export default {
  name: 'my-cli',
  baseDir: import.meta.dirname,
  extensions: {
    auth: '@acme/cli-auth',
  },
};
```

**Keep the `baseDir`.** Without one the name is looked for from the directory the app is
**run** in, so an app run inside a cloned repository runs whatever package of that name the
repository holds, and pressing Tab there imports it if the completion script was made
somewhere the name resolved. `sigil check`, `sigil build` and `sigil package` warn about a
package name with no `baseDir`, on the schema or on a command's own `extensions`, unless the
build bundles that entry. A command in a module of its own is looked for from the module's
directory when run from source, but a built module has no directory: set `baseDir:
import.meta.dirname` on the module's export too. A `baseDir` the app computes is taken as
meant, and so is one that names the working directory.

What is a path is what `extensions install` says is one, because the two read one value one
way: a drive letter or a UNC path, anything starting with `.`, `/`, `\` or `~`, a `file:` URL,
or a name ending in `.tgz` (not a scoped package name, `@acme/x.tgz`). **`./extensions/shout.mjs` is a path and `extensions/shout.mjs`
is neither**: a slash in a name that is not scoped cannot be a package name (`extensions
install` reads it as a GitHub repository), so it is refused with a message that says to
write `./`. A name with a version (`cli-auth@1.0.0`), a git source and an `https://` URL
are refused too -- the version mounted is the one that is installed, and a mount
reads what is on disk.

The object form takes the same value: `{ path: '@acme/cli-auth', desc: 'Sign in' }` is a
package name in a property called `path`, which is its older name and is kept so that one
spelling of an entry stays one spelling. A value is read exactly as written, so a path that
starts with `.`, `/`, `\`, `~/` or a drive letter may end in whitespace, which is part of its
name (Windows drops a trailing space when it opens a file); any other value with whitespace
at either end, and any value with a control character at one, is refused.

The package is read like any directory: its `"sigil"` key, or its `bin`. It is found by
looking at those places and not by `require.resolve()`, so a package whose `exports`
leaves out `./package.json` is still one. What the mount holds is the package's real
directory, so what a package manager links is followed to where its own dependencies are.
A package that is not found is skipped like any other that cannot be mounted, with the
directory it was looked for from in the reason.

Under Yarn Plug'n'Play there is no `node_modules`, and Yarn is asked where the package is, by
the `pnpapi` module its runtime provides: Yarn answers only for a package the app declares as
a dependency, as it does for `require()`, and says so in the reason when it refuses one. A
name Yarn does not answer is still looked for in `node_modules` and `NODE_PATH`. `NODE_PATH`
is read as `require()` reads it (at the call and not once at startup), after the walk, and the `.node_modules` and `.node_libraries`
directories of the home directory that `require()` also reads are not.
A node or executable extension is started as a child, and a child gets Yarn's hook from `NODE_OPTIONS`, which `yarn node` sets and `node -r ./.pnp.cjs` does not.

**A package that is a sigil extension is [bundled](#a-sigil-extension-with-a-literal-path-is-bundled)**
when the schema sets a `baseDir` the build can read (`import.meta.dirname`, an absolute path, or a
`join()` or `resolve()` of one) -- a command's module
needs none, and is looked from the directory it is in -- `sigil build` looks for it exactly as
above, from that directory, and puts its module in the app, so a
packaged binary mounts it with no `node_modules` beside it. With no `baseDir` the name is
looked for from the working directory of whoever runs the app, which the build cannot know,
and it stays a mount made then. A package the build cannot find is a warning, and is left to
the app; a package that is a Node program is run from disk, as a path to one is.

### A dependency's directory, from `import.meta.resolve()`

Naming the package, as above, is the way to mount one of the app's own npm dependencies.
The other is to ask node for the directory, which is what resolved the import in the
first place:

```js
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export default {
  name: 'my-cli',
  extensions: {
    greeter: dirname(fileURLToPath(import.meta.resolve('@acme/greeter/package.json'))),
  },
};
```

That is the directory of the package, which is what a `sigil` extension is, and it is the
same path from source and built: the build leaves `import.meta.resolve()` alone, and node
resolves it from `dist/` up to the app's own `node_modules`. So `@acme/greeter` has to
stay in the app's `dependencies`, and the app has to be installed with them -- a bundle
is not a place to find one. Two limits, because the expression runs when the schema module loads and not when
the extension is named:

- A dependency that is not installed, or whose `exports` map does not list
  `./package.json`, throws (`ERR_MODULE_NOT_FOUND`, `ERR_PACKAGE_PATH_NOT_EXPORTED`) as the
  app starts, and that takes every command down with it, `--help` included. This is the one
  way an extension can break the app that mounts it, and it is the app's own line that does.
- A packaged binary cannot use it. `sigil package` bundles the schema into a file with no
  `node_modules` beside it, so the call fails at startup whatever the extension is.

## The three kinds

What an extension is, is decided from what is on disk, in this order, and none of it
is imported to find out:

- A **directory whose `package.json` has `"sigil": { "extension": "<module>" }`** is a
  `sigil` extension: a sigil app, mounted in this process as part of the app.
- With no `sigil` key, the program is the manifest's `bin`, or the path itself when it is a
  file. (A `sigil` key that does not name a module is refused, and does not fall through to
  `bin`.) A `.js`, `.mjs`, `.cjs`, `.ts`, `.mts` or `.cts` file is a `node` extension, run as
  `node <file> ...` in a child. A declaration file is not one.
- Anything else is an `executable`, a native binary run as it is, in a child.

A `bin` that is a string is the program, and one that is a map is read the way npm
reads it: the entry named for the package with its scope off, or the only one. Two
with neither is an error, since picking the first would be picking by key order. A
`.cmd` or `.bat` file is refused on every platform: Windows cannot start one without a
shell, and a shell would read the arguments again.

A **bare word is not looked up** on `PATH`: it is a package name, and is looked for in
`node_modules`. `process.execPath` is a path and `node` is a word, and where a program is
is the app's to say: a mount that depended on whichever `node` came first would be a
different mount on every machine.

A native binary is the third kind. `process.execPath` is one every machine has, so it
makes a short example:

```ts
// src/index.ts
import { resolve } from 'node:path';

export default {
  name: 'my-cli',
  desc: 'What my-cli does',
  options: {
    '-v, --verbose': { desc: 'Say more', type: 'bool' },
  },
  baseDir: import.meta.dirname,
  commands: './commands',
  extensions: {
    greeter: resolve('extensions/greeter'),
    runtime: { path: process.execPath, desc: 'A native executable' },
    shout: { path: resolve('extensions/shout.mjs'), desc: 'Say it louder' },
  },
};
```

and the third is the one that is a sigil app, which is a directory with a manifest:

```json title="extensions/greeter/package.json"
{
  "name": "@acme/greeter",
  "version": "1.0.0",
  "description": "Greet somebody, from an extension",
  "type": "module",
  "sigil": { "extension": "./extension.mjs" }
}
```

```js
// extensions/greeter/extension.mjs
export default {
  name: 'greeter-program',
  commands: {
    hello: {
      desc: 'Say hello to somebody',
      args: ['[who]'],
      run({ argv }) {
        console.log(`Hello, ${argv.who ?? 'extension'}!`);
      },
    },
  },
};
```

The two spawned kinds are `my-cli shout ...` above and `my-cli runtime ...`, which is
the Node binary run as it is. The sigil app is not run as a child at all: its commands
become commands of this app, its `--help` is part of this one's, and a subcommand of it
is typed after its name.

```console
$ my-cli greeter hello Ada
Hello, Ada!
$ my-cli greeter hello --help
Usage: my-cli greeter hello [options] [who]

Say hello to somebody

Arguments:
  [who]

Global options:
  -v, --verbose  Say more
  -h, --help     Show help for a command
  -q, --quiet    Suppress progress, not results
$ my-cli runtime -p 6+7
13
```

A spawned extension runs with the app's own stdin, stdout and stderr (`stdio: 'inherit'`),
so it has the terminal while it runs, and its exit code becomes the app's. A stdin that is
a pipe is shared the same way, which matters to a REPL reading that pipe: see
[A REPL over the app's own commands](../README.md#a-repl-over-the-apps-own-commands).

## The name, and where the description comes from

**The key is the name, always.** That is the opposite of `commands`, where a key over
a path to a package registers whatever the package calls itself. A mount is somebody
else's program and its name in your app is yours to choose: a package that renames
itself, or a new version that does, must not move a command of an app that did not
change. So the key wins over the package's name and over a sigil app's own `name`, and
a declaration with a `name` of its own is refused rather than ignored.

A key is read the way a route's name is, literally, with no name-string syntax: `'deploy, d'`
is an error and not an alias. `alias` and `hidden` are declared on the entry, and mean
what they mean on a command:

```js
extensions: {
  deploy: { path: resolve('extensions/deploy'), alias: ['d'], desc: 'Ship it', hidden: false },
}
```

**A description comes from the first of these that exists:**

1. The declaration's `desc`. It is your app describing its own mount, and it wins.
2. The schema's own `desc`, once the extension has loaded.
3. The manifest's `description`, which is what help lists before anything loads. It is
   why a sigil app that says nothing in its manifest is a blank line in its host's help.

An installed extension's `desc` is its record's, which is the manifest's description
cached by the installer, and counts as the declaration's.

`installedExtensions(dir)` reads what an installer wrote and hands it back as a map,
so an app spreads it in, and an entry written after the spread wins a name it shares:

```js
import { installedExtensions } from '@ttylabs/sigil/extensions';

export default {
  name: 'my-cli',
  baseDir: import.meta.dirname,
  extensions: {
    ...installedExtensions(dir),
    deploy: './extensions/deploy',
  },
};
```

## Writing an extension of your own

Any app made with `sigil new` is already one. It does two things, and both are
needed:

- `package.json` says where the module is:

  ```json title="package.json, the relevant part"
  {
    "description": "What my-cli does",
    "sigil": { "extension": "./dist/extension.mjs" }
  }
  ```

- `sigil build` writes that module, beside the executable it always writes. It is the
  app's schema resolved and composed with the command tree the build baked in, and
  **importing it runs nothing**: the executable calls `main()` at the top of the file
  and so cannot be imported to ask what it is, which is why a mountable app has a
  module of its own.

```console
$ npm run build
...
my-cli (src/index.ts): 1 command into dist/my-cli.mjs, dist/extension.mjs and dist/extension.shared.mjs
```

What the module exports is the same plain object the app's schema always was: a
`default` (or a `schema`) that is an object, a function returning one, or a promise of
one. That is the shape cli-kit's extensions had, so the module carries over; a package
still needs the `sigil.extension` key to be found. It also has no `main()` call in it. A hand-written extension is the module
above, `extensions/greeter/extension.mjs`.

The build bundles what the module needs, the runtime included, so an extension
**depends on nothing** and an installer has no dependency step to run. That is also why it
is a directory and not a single file: `dist/extension.mjs` imports the chunks beside it
in `dist/chunks/`, so what is published is the directory, and a host mounts the package
that holds it.

### Sharing the host's runtime

`extension.mjs` carries its own copy of the runtime, so an app that bundles it holds two.
`sigil new` also writes `"shared": "./dist/extension.shared.mjs"` beside the key, and a
`peerDependencies` range for `@ttylabs/sigil`, and `sigil build` writes that second module: the
same schema with the runtime left as an import. A host whose own runtime satisfies the range
bundles it in place of `extension.mjs` and resolves that import to its own copy, so it holds
one. Otherwise it bundles `extension.mjs`: a mismatch costs a second runtime and is never an
error, and an extension with only `extension` works as before. The host's copy needs every
subpath the extension imports, which the range is there to promise. A host that
mounts an extension from disk, as an installed one is, does the same at run time when it is a
`@ttylabs/sigil` package on disk -- an app run from source, or one that depends on the package
and is not bundled -- and its version satisfies the range: the extension's `@ttylabs/sigil`
imports resolve to the host's copy, and nothing else of the host's resolution changes. A host
built by `sigil build` has the runtime bundled into its own files and nothing to point an
import at, so it loads `extension.mjs`, as a runtime without `module.registerHooks()` (Bun)
does. A shared form that fails to load falls back to `extension.mjs` rather than failing the
extension. One runtime
also means one catalog: an extension mounted this way is translated by the host's catalog
alone, as one run from source that shares the host's copy is, so a catalog the extension ships
is never loaded beside it and a sentence the host's catalog lacks stays in English. `sigil build`
and `sigil check` warn when a schema that declares `locales` has a `shared` form, and when
`shared` names a file the build does not write or has no peer range.

### An extension that uses an opt-in package

An extension that imports `@ttylabs/mcp`, `@ttylabs/config-xml`, `@ttylabs/config-yaml`,
`@ttylabs/pty` or `@ttylabs/screenshot` lists `@ttylabs/sigil` in its own `dependencies` as
well as the package. Each of those takes the runtime as a peer, and `extensions install` does
not install peers: it installs an extension's `dependencies` with npm's `--legacy-peer-deps`, pnpm's
`auto-install-peers` off and bun's `--omit=peer`, so that a peer on the runtime never becomes a
second copy beside the extension. An extension that names only the opt-in package gets the
package and no runtime for it to import, and fails when the extension is loaded with `ERR_MODULE_NOT_FOUND`.

```json title="package.json, the relevant part"
{
  "dependencies": {
    "@ttylabs/mcp": "0.0.1",
    "@ttylabs/sigil": "0.0.1"
  }
}
```

A built extension carries what it imports inside it, as above, so this is for one that is
not built, or one built with a package left external (`sigil.json`'s `external`, or the
`--external` that `sigil build` suggests for `@ttylabs/pty`).

### The description

A host lists an extension by the manifest's `description` without importing the module,
so one with none is a blank line in the host's help. `sigil new` writes the same
sentence into the manifest's `description` and the schema's `desc`, and `sigil check`
and `sigil build` warn when it is gone:

```console
$ npm run check
package.json: warning: the "description" in package.json is missing, empty or not a string, and a host lists a mounted extension by it without importing the module, so its help would show none. Say what the app does in "description"

my-cli (src/index.ts): 1 command, 1 warning
```

They also warn when the `sigil.extension` key names a file the build does not write,
and say which file it does.

### What the build leaves alone

The build never rewrites `package.json`, so the key is yours: delete it to opt out, and
keep it pointing at `./dist/extension.mjs` otherwise.

`--bin` is refused with the key present, because an executable of your own calls `main()`
itself and there is then no schema for a host to mount. Nor can an extension be
CommonJS, since a mountable extension is an ES module. `sigil package` ignores the key.

### Installing it from a git repository

`extensions install github:you/my-cli` and `git+https://` install the repository **as
committed**: nothing is built or run, so `dist/extension.mjs` and the `dist/chunks/`
beside it have to be in it. A repository without the entry is refused with a sentence
that says so; a chunk left out is not looked for, and fails when it is first imported. If the extension is meant to be installed from git, commit `dist/` --
the `.gitignore` that `sigil new` writes lists it, so take that line out and rebuild
before each tag -- or publish it to npm and install it from there. See
[installing extensions](./installing-extensions.md#installing-from-git).

## What a mounted schema keeps, and what it drops

A schema mounted as a command is a root program's declaration being used as somebody
else's subcommand, and some of what it says is the root's alone. Nothing is refused:
a working app does not become unmountable for carrying a `version`.

- **Kept:** `run`, `args`, `options`, `commands`, `extensions`, `desc`, the
  annotations (`readOnly`, `destructive`, `idempotent`), the command hooks, `baseDir`,
  and `formats`, scoped to the extension.
- **Dropped:** `settings`, `version`, `updateCheck`, `topicSeparator`, `defaultLocale`,
  `locales` (from the mounted command; the extension's own runtime reads them, below), the `quiet`, `completion` and `schema` booleans, a `help` that is a boolean,
  `beforeParse` and `afterParse` (which fire from the schema of the run, so are the
  host's), and `alias`, `hidden` and `default`, which are the host's declaration's to say.

**`formats` is scoped to the extension.** An extension's `yaml` serializer is offered to
`--format` under that extension and nowhere else, and wins its name there over the
host's. A process-wide registry would be one two extensions could not both have a
`yaml` in.

**An extension is built against a copy of `@ttylabs/sigil` of its own**, so the host
and the extension have two. They share what is the process's: one terminal, one
`--quiet`, one exit code, and a `CLIError` an extension throws is reported as one by the
host. They do not share an `Internal`, so an extension adds an option with
`options.add(declaration)` and never one it built itself.

**An extension's strings are translated by its own catalog**, picked by the host's locale.
Declare `locales` on the extension's schema as an app does, and `sigil build` writes the
call that loads the one the host asked for -- `SIGIL_LOCALE=de my-cli greeter` says
it in German when the extension ships `de`, and `de_AT` reaches a `de` catalog as it does
for the host. The host's catalog never translates the extension's sentences, nor the
extension's the host's -- where the extension carries its own runtime, as `extension.mjs`
does. A hand-written extension run from source that resolves the host's own copy of the
package shares one runtime with it, and is translated by the host's catalog alone. The
extension's own `defaultLocale` is ignored; the host's locale decides. An extension that exports a function (the built module does) is
called with `{ copy, locale }`, and the built module hands that same context to the app's own
schema function, so `export default (context) => ...` reads the host's locale; one that writes its own module passes it to
`loadMountedCatalog(context, locales)` from `@ttylabs/sigil/i18n`, and one that exports
an object keeps its strings in English. The catalog is chosen each time the extension loads, so a
locale an app sets after that does not reach it until the next parse.

## Packaged binaries

A host packaged with `sigil package` can mount a **Node program** and an **executable**,
as it can anywhere: a Node program needs a `node` on `PATH`, since `process.execPath`
is the app and not an interpreter there.

It can mount a **sigil app**, [bundled](#a-sigil-extension-with-a-literal-path-is-bundled) or
loaded from disk. A Node binary loads it with `require()`, so it can have no top-level `await`.

## When one is missing or broken

An extension is whatever happens to be installed, so it is the part of the app's tree
that the app does not control, and the rule is that it can only ever be absent. One
that cannot be mounted -- a path that does not exist, a manifest that does not parse, a
name an app's own command already has, one that mounts something it is inside -- is
left out, and the rest of the app works.

A name the app's own commands have is theirs, and so does the first of two extensions
that claim one. `help`, `completion` and `schema` are refused as names, since the parser
adds them to every app.

The reason is not lost:

- `DEBUG=sigil:extensions` logs each one as the tree is built.
- `skippedExtensions(state)` from `@ttylabs/sigil/extensions` returns them, with the path
  as it was declared. It is what `extensions list` reads, so the person who installed an
  extension is told why it is not there.
- **Naming one says why**, which is the next part.

### Naming one that is not there

The extension is declared, so a person who types its name typed what the app says
exists:

```json title="extensions/stub/package.json"
{ "name": "stub", "version": "1.0.0" }
```

```ts
// src/index.ts
import { resolve } from 'node:path';

export default {
  name: 'my-cli',
  desc: 'What my-cli does',
  options: {
    '-v, --verbose': { desc: 'Say more', type: 'bool' },
  },
  baseDir: import.meta.dirname,
  commands: './commands',
  extensions: {
    greeter: resolve('extensions/greeter'),
    runtime: { path: process.execPath, desc: 'A native executable' },
    shout: { path: resolve('extensions/shout.mjs'), desc: 'Say it louder' },
    stub: resolve('extensions/stub'),
  },
};
```

Built, and run with the path the person's machine has:

```console
$ node dist/my-cli.mjs stub hi
Error: The "stub" extension cannot be used: The extension "/home/you/my-cli/extensions/stub" has no "sigil.extension" and no "bin" in its package.json, so there is nothing to mount
```

That is an error that exits `1`, not a usage error that exits `2`: the person typed
the name correctly, and what is wrong is the program behind it. `my-cli help stub` says
the same, and so does typing an `alias` declared for the extension.

**What this covers, and what it does not.** It is asked where `Unexpected argument` would
have been, so it covers a name that nothing else took:

- `my-cli stub build` is not covered. `build` is one of the app's commands, so the context
  moves to it, and `stub` is then a word for `build` -- its argument, or an unexpected one
  of its own.
- The topic-separator form, `my-cli stub:x`, is not looked up.
- An argument of the command that was reached takes the word first, and so does
  `allowUnexpectedArguments`. A default command is the exception: nobody typed its name, so
  `stub` would have matched in its parent, and the parent's extension wins over the default
  command's own argument.
- It is the extension that is declared where the word is typed: one declared by a
  subcommand is named under that subcommand, and not at the top.

The error is the kind an extension gives when it fails once argv has named it, whether the module
throws, exports no schema, or was removed after the app started; a program that was
removed before it was spawned is `The "deploy" extension could not be started`, with
the system's own reason.

An extension that fails while it is loading is not recorded as done, so a later parse in the
same process tries again -- every process starts afresh anyway -- and the app's own `--help` never imports one, so it works whatever is
installed.

The shell completion script does not import one either: it lists each mounted sigil app by
name and description, which the declaration and the manifest already say, so a broken one cannot
break the script. Below the name a tab runs your app, which loads the extension and answers for it
-- its commands, options and values, at every level -- and one that cannot be loaded completes
nothing. A node program or an executable offers nothing below its name. The name and description
are still written into the script, so print it again after installing or removing one.

## Asking from code

`@ttylabs/sigil/extensions` is what mounting is made of, and three of its exports are for
an app that wants to say more than the mount does:

```js
import { ExtensionError, inspectExtension, skippedExtensions } from '@ttylabs/sigil/extensions';

// what a path is, read off disk and never imported: its kind, and what it would run
try {
  const { kind, program } = inspectExtension('./extensions/shout.mjs');
  console.log(kind, program);
} catch (error) {
  // there is nothing at that path that can be mounted
  if (!(error instanceof ExtensionError)) {
    throw error;
  }
  console.log(error.message);
}

export default {
  name: 'my-cli',
  commands: {
    problems: {
      desc: 'Say which extensions could not be mounted',
      run(state) {
        for (const { name, path, reason } of skippedExtensions(state)) {
          console.log(`${name} (${path}): ${reason}`);
        }
      },
    },
  },
};
```

`inspectExtension()` throws an `ExtensionError` when there is nothing to mount. A mount does
not: it skips the extension and records why, which is what `skippedExtensions()` reads.
An `ExtensionError` is a `CLIError`, so its message is written for the person at the
terminal and is printed alone; its `code` is `extension-unusable`.

Two more exports are the rules a mount reads a value by, for a tool that has to agree with it.
`extensionPackageName(value)` answers the package name when a declared value is one, by the
rule [A package name](#a-package-name) describes, and `undefined` for a path, a URL or a name
with a version in it. `programKind(path)` answers `'node'` or `'executable'` for a file, and
`undefined` for a `.cmd` or `.bat`.
