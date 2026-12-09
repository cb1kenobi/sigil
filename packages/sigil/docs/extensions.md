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
that. A **sigil** extension declared with a literal path is the exception, and is
[bundled](#a-sigil-extension-with-a-literal-path-is-bundled).

**`sigil check`, `sigil build` and `sigil package` warn about it.** They read the schema's `extensions`
without running it, as they read `commands`, and say so for each entry whose path is
written down and starts with `./` or `../` (or is `.` or `..`), as a string or as the
`path` of an object, unless the build bundles it (below):

```console
src/index.ts:12:5: warning: the "shout" extension is the relative path "./extensions/shout.mjs", which is resolved when the app runs ...
```

A path the app computes is never reported -- `resolve(...)`, a variable, a template with a
substitution -- since writing one is saying you meant it. Neither is a bare word such as
`extensions/shout.mjs`, which a loader may read as a package name. It is resolved relative to
`baseDir` today and fails built in the same way, so make it absolute. It is a warning and not an error:
a tool that really is run beside its extensions is right to use a relative path.

### A sigil extension with a literal path is bundled

`sigil build` reads `extensions` statically, the way it reads `commands`. A **sigil**
extension -- one whose `package.json` has the `sigil` key -- that the schema declares
with a literal path is read when the app is built: its manifest, its description, and the
module the manifest names. The module goes into the bundle as a chunk and is imported
when argv names the extension, so the built app and the binary `sigil package` makes of
it need nothing on disk to mount it. Everything a mount does still applies: the key names
it, the host's `desc`, `alias` and `hidden` win, `formats` is scoped to its subtree, and
help lists it without importing it.

A literal is a string or an object with a string `path`, and the path is either:

- **absolute** (on Windows, with a drive or a share: `/x` names the current drive of whoever
  runs the app, so it is treated as relative), which is the same directory on the machine
  that builds and is read there. An absolute path that is not on disk when the app is built
  is a warning, and the way to keep a path out of the bundle is to compute it;
- **relative, beside a `baseDir` the build can read**: `baseDir: import.meta.dirname`, or an
  absolute string. The path is resolved against it **when the app is built**, so
  `'./extensions/greeter'` means the directory it meant from source, and `dist/chunks/` has
  nothing to do with it.

What is bundled is the extension's **built** module -- what `sigil build` wrote for the
`sigil.extension` key -- which carries a copy of the runtime of its own. So the app holds
two, which is what a host and an extension are built for, and it is the larger for it.
An extension that is a module written by hand and relies on `import.meta.dirname` or on
files beside it has those where the bundle is and not where it was; build it first.

What is **not** bundled stays a mount made when the app runs, exactly as before:

- an entry the app computes -- a call, a name, a spread such as
  `...installedExtensions(dir)`, a template with a substitution;
- a relative path when the schema sets no `baseDir` the build can read, since the
  directory it means is the working directory of whoever runs the app. The build warns, and
  says to add `baseDir: import.meta.dirname`;
- a bare word such as `'extensions/greeter'`;
- a **Node program** or an **executable**, which are run from disk whatever the path is;
- a path the build cannot read a sigil extension at. The build warns that it is not
  bundled and why, and it is mounted from the path when the app runs.

`sigil build --bin` is the app's own executable, which calls `main()` itself with the
schema it has, so nothing is bundled for it, and the build warns about a relative path as
it would for any entry it does not bundle. `sigil check` has no `--bin` and reports an app
as it would be built without one.

No path of the machine that built the app is written into its code. A source map, if the
build writes one, names the extension's files as relative to the app's, as it does any
module outside it.

A bundled extension that mounts itself is refused one level later than one read from disk,
which is caught at once: the bundle knows the extension by a digest of its module and not by
a directory it can ask the file system about, so the cycle is seen when the same module is
mounted inside itself.

### An extension that ships as a dependency

An extension can be one of the app's own npm dependencies, and then its path is neither
the app's nor the working directory's: it is wherever the package manager put it. Ask
node, which is what resolved the import in the first place:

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
is not a place to find one. Three limits, because the expression runs when the schema module loads and not when
the extension is named:

- A dependency that is not installed, or whose `exports` map does not list
  `./package.json`, throws (`ERR_MODULE_NOT_FOUND`, `ERR_PACKAGE_PATH_NOT_EXPORTED`) as the
  app starts, and that takes every command down with it, `--help` included. This is the one
  way an extension can break the app that mounts it, and it is the app's own line that does.
- A packaged binary cannot use it. `sigil package` bundles the schema into a file with no
  `node_modules` beside it, so the call fails at startup whatever the extension is.
- A packaged binary does not mount a `sigil` extension at all (see below), whatever the path.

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

A **bare word is not looked up** on `PATH`. `process.execPath` is a path and `node` is
a word, and where a program is is the app's to say: a mount that depended on whichever
`node` came first would be a different mount on every machine.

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
my-cli (src/index.ts): 1 command into dist/my-cli.mjs and dist/extension.mjs
```

What the module exports is the same plain object the app's schema always was: a
`default` (or a `schema`) that is an object, a function returning one, or a promise of
one. That is the shape cli-kit's extensions had, so the module carries over; a package
still needs the `sigil.extension` key to be found. It also has no `main()` call in it. A hand-written extension is the module
above, `extensions/greeter/extension.mjs`.

The build bundles what the module needs, the runtime included, so an extension
**depends on nothing** and an installer has no install step to run. That is also why it
is a directory and not a single file: `dist/extension.mjs` imports the chunks beside it
in `dist/chunks/`, so what is published is the directory, and a host mounts the package
that holds it.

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

## What a mounted schema keeps, and what it drops

A schema mounted as a command is a root program's declaration being used as somebody
else's subcommand, and some of what it says is the root's alone. Nothing is refused:
a working app does not become unmountable for carrying a `version`.

- **Kept:** `run`, `args`, `options`, `commands`, `extensions`, `desc`, the
  annotations (`readOnly`, `destructive`, `idempotent`), the command hooks, `baseDir`,
  and `formats`, scoped to the extension.
- **Dropped:** `settings`, `version`, `updateCheck`, `topicSeparator`, `defaultLocale`,
  `locales`, the `quiet`, `completion` and `schema` booleans, a `help` that is a boolean,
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
`options.add(declaration)` and never one it built itself. Its strings stay English: its
`__` has no catalog, and the host's catalog keys the host's sentences.

## Packaged binaries

A host packaged with `sigil package` can mount a **Node program** and an **executable**,
as it can anywhere: a Node program needs a `node` on `PATH`, since `process.execPath`
is the app and not an interpreter there.

It can mount a **sigil app** that the schema declares with a literal path, because
`sigil build` bundled it ([above](#a-sigil-extension-with-a-literal-path-is-bundled)).

It cannot mount one the app **computes or installs**, such as
`...installedExtensions(dir)`: there is no module loader for a file outside the binary, so
naming one prints that and exits `1`; it is still listed in help. A `node` or `executable`
extension works either way.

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

The one place a broken extension can still reach the host is the shell completion
script, which walks the tree and imports every sigil extension when it is printed.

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
terminal and is printed alone.
